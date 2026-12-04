# gitサブモジュールの手作業をなくす：フックとgitの設定による自動化

複数のリポジトリを同時に開発すると、依存の更新が負担になる。ライブラリを1行直すたびに、利用側の依存をコミットのハッシュやタグで固定し直し、`npm install` を実行し、さらにその利用側を使うリポジトリも更新する、という作業が必要になる。

本書は、gitのサブモジュールと、標準のgitフック、gitの設定、npmの `prepare` スクリプトを組み合わせ、この作業をほぼなくす方法を説明する。追加のツールは使用しない。

## 想定する構成

3つのリポジトリが、次のように依存しているとする。

```
app/                ← 普段はここだけを開いて作業する
└─ host/            （app のサブモジュール）
   └─ core/         （host のサブモジュール）
```

- `core`：ライブラリ
- `host`：`core` を使用するパッケージ
- `app`：`host` と `core` を使用するパッケージ

各リポジトリはGitHub上で独立しており、単独でもビルド・テストできる。

## 解決する問題

| 問題 | 自動化の方法 |
| --- | --- |
| ライブラリの変更を利用側へ反映するたびに、依存のハッシュやタグを更新し、`npm install` を実行する | 依存をnpmで取得せず、サブモジュールのソースを直接参照する |
| 子に新しいコミットを作るたびに、親のコミットへ子の記録を含める必要がある | `pre-commit` フックで自動的に含める |
| 親より先に子をpushしないと、親が存在しないコミットを指してしまう | `push.recurseSubmodules=on-demand` で、親のpush時に子を先にpushする |
| pullやブランチの切り替えで、子が記録と食い違う | `submodule.recurse=true` で子も合わせる |
| 親のcheckoutやpullのたびに、子がブランチのない状態になる | `post-checkout`・`post-merge` フックで子を `main` に戻す |
| 上記の設定を、clone直後に各リポジトリで行う必要がある | `npm install` の `prepare` で自動的に設定する |

## 1. サブモジュールのソースを直接参照する

依存を `"core": "file:./core"` とすれば、npmが `node_modules/core` からサブモジュールへのリンクを作る。しかし、環境によってはリンクを作成できない（Windowsで `EISDIR: illegal operation on a directory, symlink` が発生する場合がある）。

そのため、npmを介さずに、型チェックとバンドラーの設定でソースを直接参照する。

```jsonc
// tsconfig.json
{
  "compilerOptions": {
    "paths": {
      "core": ["./core/src/index.ts"],
      "core/*": ["./core/src/*.ts"]
    }
  }
}
```

```jsonc
// package.json（esbuildの場合）
{
  "scripts": {
    "build": "esbuild --alias:core=./core/src src/main.ts --bundle --outfile=dist/main.js"
  }
}
```

`core` が依存するパッケージは、`core` のディレクトリで `npm ci` を実行して取得する。モジュールの解決は `core/src` から上位へ向かって `node_modules` を探すため、`core/node_modules` が使用される。この取得は後述の `prepare` で自動化する。

`app` から `core` を参照する場合は、`./host/core/src` を指定する。これで、`core` のソースを編集すると、`npm install` を実行しなくても `host` と `app` のビルドに反映される。

## 2. 子の記録をコミットへ自動的に含める

フックはリポジトリに含めて管理し、`core.hooksPath` で有効にする。`.githooks/pre-commit` を次の内容で作成する。

```sh
#!/bin/sh
# サブモジュールに新しいコミットがあれば、このコミットにその記録を含める。
# サブモジュールにコミットしていない変更がある場合は、記録がずれないようにコミットを止める。
[ -f .gitmodules ] || exit 0
# フックの実行中はgitが親リポジトリのインデックスなどを環境変数で指定するため、
# サブモジュールに対するコマンドではそれらを外して、サブモジュール自身の状態を読む。
in_submodule() {
  (unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE GIT_PREFIX; git -C "$@")
}
status=0
for path in $(git config --file .gitmodules --get-regexp '\.path$' | awk '{ print $2 }'); do
  [ -e "$path/.git" ] || continue
  if [ -n "$(in_submodule "$path" status --porcelain)" ]; then
    echo "pre-commit: $path has uncommitted changes. Commit them in $path first." >&2
    status=1
    continue
  fi
  git add "$path"
done
exit $status
```

子にコミットしていない変更がある場合は、コミットを止める。止めない場合、親は子の古いコミットを記録し、手元の動作とリポジトリの内容が食い違う。

フックはシェルスクリプトのため、改行と実行権限を固定する。

```sh
echo '.githooks/* text eol=lf' >> .gitattributes
git update-index --chmod=+x .githooks/pre-commit
```

改行を固定しない場合、Windowsでチェックアウトした際にCRLFへ変換され、フックが動作しなくなる。

## 3. `prepare` で設定を自動化する

`package.json` に `"prepare": "node scripts/setup.mjs"` を追加する。`prepare` は `npm install` と `npm ci` の後に実行されるため、cloneした後に `npm install` を1回実行するだけで、次の準備が完了する。

```js
// scripts/setup.mjs
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

// フックから実行された場合に親を指す環境変数を、子に対するgitコマンドへ引き継がない。
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_(DIR|INDEX_FILE|WORK_TREE|PREFIX)$/.test(name)));
const run = (command, cwd = ".") => execSync(command, { cwd, env, stdio: "inherit" });
const read = (command, cwd = ".") => execSync(command, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

// gitの管理下にない場合（配布物の展開先など）は何もしない。
try {
  read("git rev-parse --git-dir");
} catch {
  process.exit(0);
}

const repositories = ["."];
collectSubmodules(".");

for (const directory of repositories) {
  if (existsSync(join(directory, ".githooks"))) run("git config core.hooksPath .githooks", directory);
  run("git config push.recurseSubmodules on-demand", directory);
  run("git config submodule.recurse true", directory);
  if (directory !== ".") usePushProtocolOf(".", directory);
  if (directory !== "." && existsSync(join(directory, "package-lock.json")) && !existsSync(join(directory, "node_modules"))) {
    run("npm ci --no-audit --no-fund", directory);
  }
}

// サブモジュールを入れ子まで辿る。取得していないものだけを初期化する。
function collectSubmodules(directory) {
  if (!existsSync(join(directory, ".gitmodules"))) return;
  for (const line of read("git submodule status", directory).split("\n")) {
    const path = /^[-+ U][0-9a-f]+ (\S+)/.exec(line.trim() ? line : "")?.[1];
    if (!path) continue;
    if (line.startsWith("-")) run(`git submodule update --init -- "${path}"`, directory);
    const child = join(directory, path);
    attachToMain(child);
    repositories.push(child);
    collectSubmodules(child);
  }
}

// 親をSSHで取得している場合は、HTTPSで登録された子のpush先もSSHにする。
function usePushProtocolOf(parent, directory) {
  const url = (cwd) => {
    try {
      return read("git remote get-url origin", cwd).trim();
    } catch {
      return "";
    }
  };
  const child = /^https:\/\/github\.com\/(.+)$/.exec(url(directory));
  if (url(parent).startsWith("git@github.com:") && child) {
    run(`git config remote.origin.pushurl git@github.com:${child[1]}`, directory);
  }
}

// ブランチのない状態の子を main へ戻す。main がない、または main が現在のコミットの祖先である場合だけ、
// main を現在のコミットまで進めて切り替える。main に独自のコミットがある場合は何もしない。
function attachToMain(directory) {
  const git = (command) => {
    try {
      return read(`git ${command}`, directory).trim();
    } catch {
      return undefined;
    }
  };
  if (git("symbolic-ref -q HEAD") !== undefined) return;
  const head = git("rev-parse HEAD");
  if (!head) return;
  const local = git("rev-parse --verify -q refs/heads/main");
  if (local !== undefined && git(`merge-base --is-ancestor ${local} ${head}`) === undefined) return;
  run("git checkout -q -B main HEAD", directory);
  if (git("rev-parse --verify -q refs/remotes/origin/main") !== undefined) {
    run("git branch -q --set-upstream-to=origin/main main", directory);
  }
}
```

`host` と `app` の両方に同じスクリプトを置く。`app` の `npm install` は、入れ子の `core` まで設定する。

## 4. checkoutとpullの後に子をブランチへ戻す

`submodule.recurse=true` では、親のcheckoutやpullのたびに、子が記録されたコミットへブランチなしで切り替わる。`.githooks/post-checkout` と `.githooks/post-merge` を次の内容で作成し、セットアップのスクリプトを再実行して子を `main` に戻す。

```sh
#!/bin/sh
[ -f scripts/setup.mjs ] && node scripts/setup.mjs >/dev/null 2>&1
exit 0
```

`git reset` はフックを実行しないため、resetの後は `npm run prepare` を実行する。

## 開発の流れ

1. `app` を開き、`app`・`host`・`core` のどれでも直接編集する。変更はすぐにビルドへ反映される。
2. 変更したリポジトリを、内側から順にコミットする（`core` → `host` → `app`）。親のコミットには、子の記録がフックによって自動的に含まれる。
3. `app` で `git push` を実行する。`host` と `core` の未pushのコミットが先にpushされる。

依存のハッシュやタグの更新、`npm install` の再実行は不要である。

## CI

CIでは、サブモジュールを再帰的に取得し、`npm ci` を実行する。`prepare` が子の依存を取得する。

```yaml
- uses: actions/checkout@v6
  with:
    submodules: recursive
- uses: actions/setup-node@v6
  with:
    node-version: 22
    cache: npm
    cache-dependency-path: |
      package-lock.json
      host/package-lock.json
      host/core/package-lock.json
- run: npm ci
```

## 実装時の注意点

構築の過程で発生した問題と対処を示す。

### フックの中では、子のgitコマンドが親のインデックスを読む

gitはフックの実行中、`GIT_INDEX_FILE` や `GIT_DIR` などの環境変数で親リポジトリの状態を指定する。そのため、フックから `git -C <子> status` を実行すると、子ではなく親のインデックスを読む。症状は「子に変更がある」という誤検出で、親に変更をステージしている場合に限りコミットが常に止まる。

子に対するコマンドは、サブシェルでこれらの環境変数を外して実行する。

```sh
(unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE GIT_PREFIX; git -C "$path" status --porcelain)
```

### `git submodule update` は子を記録されたコミットへ戻す

`git submodule update --init --recursive` は、取得済みの子も、親が記録しているコミットへ戻す。開発中は子を記録より先へ進めているため、セットアップのたびに作業位置が巻き戻る。コミットは失われないが、気づかずに古いコードで作業する危険がある。

セットアップでは、`git submodule status` の行頭が `-`（未取得）の子だけを初期化する。

### 子はブランチのない状態で取得される

サブモジュールは、特定のコミットをブランチなしで（detached HEAD）チェックアウトする。この状態でコミットすると、どのブランチにも属さず、pushできない。取得時だけでなく、`submodule.recurse=true` のもとでは親のcheckoutやpullのたびに同じ状態になる。

`submodule.recurse` を無効にすると、pullしても子が古いコミットのまま残り、`pre-commit` フックがその古い記録を親のコミットに含めてしまう。こちらの方が危険なため、`submodule.recurse` は有効のまま、`post-checkout`・`post-merge` フックで子を `main` に戻す。

戻す条件は、ローカルの `main` がないか、`main` が現在のコミットの祖先であることとする。この場合は `main` を早送りするだけで、コミットは失われない。`main` に現在のコミットに含まれないコミットがある場合は、何もしない。

フックから実行するスクリプトは、親を指す環境変数（`GIT_DIR`、`GIT_INDEX_FILE` など）を取り除いてから子のgitコマンドを実行する。

### 子のpushで認証に失敗する

`.gitmodules` には、誰でも取得できるようHTTPSのURLを記録するのが一般的である。しかし、手元ではSSHでpushしている場合、子のpushはHTTPSの認証情報で行われ、権限のない別のアカウントの情報が使われて拒否されることがある。

セットアップでは、親がSSHで接続している場合に限り、子の `remote.origin.pushurl` をSSHのURLにする。取得はHTTPSのままのため、CIやSSHを設定していない環境には影響しない。

## 制約

- 子のリポジトリが、単独のフォルダーと親の中のフォルダーの2か所に存在する場合がある。作業は親の中のフォルダーに統一する。
- 各リポジトリの公開時にタグを使用する場合、タグはリリース時に一度だけ作成し、作成後は付け直さない。開発中は親が記録するコミットで版が固定されるため、タグは不要である。
- `prepare` は `npm install` を実行しない限り動作しない。clone後は必ず1回 `npm install` を実行する。
