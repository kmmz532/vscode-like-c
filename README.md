# Like-C

Web版VS Code上でC/C++のソースコードをコンパイル・実行するための拡張機能。

## 目的

ブラウザ上のVS CodeでC言語を書き、コンパイルして実行結果をVS Code内で確認できる環境を提供する。まずは次のプログラムが動作することを最低限の目標とする。

```c
#include <stdio.h>

int main() {
    int a = 50;
    printf("Hello: %d\n", a);
    return 0;
}
```

実行結果:

```text
Hello: 50
```

## 想定する実行環境

- VS Code for the Web（ブラウザ上で動作するVS Code）を対象とする。
- ブラウザ拡張機能として実装する。Node.jsやOSのネイティブな子プロセス実行には依存しない。
- WASMで動作するCコンパイラ・実行環境を利用し、ブラウザ内でコンパイルと実行を行う。
- コンパイルなどの重い処理は、必要に応じてWeb Workerへ分離する。

## ターミナルとシェル

シェル本体は [wash](https://github.com/kmmz532/wash)、VS Codeとの接続は [vscode-wash](https://github.com/kmmz532/vscode-wash) が提供する。
Like-Cは起動時にWashの `registerCommand` APIで `likec` を登録する。
「Wash: Open Terminal」で新しいターミナルを開き、`likec main.c` でワークスペース内のCソースをコンパイルして実行する。`likec main.c arg` のように引数を渡せる。標準入力は `echo 50 | likec main.c` や `likec main.c < input.txt` で渡せる。

エディターでワークスペース内のC/C++ファイルを開き、右上の ▶（**Like-C: Run C/C++ File**）を押して実行することもできる。ボタンは編集中の内容を使い、標準出力・診断・終了コードを「Like-C」ターミナルに表示する。引数や標準入力を渡す場合はWashの `likec` を使う。

エディターから実行中は ▶ が ■（**Like-C: Stop C/C++ Run**）に切り替わる。停止後は▶で同じフォルダーの実行を再開できる。

WASI向けの成果物を保存するには、Washで `likec build main.c -o main.wasm` を実行する。コンパイルに成功すると、ワークスペース内の指定先へ `.wasm` ファイルを書き出す。実行する場合は別途WASIランタイムを使う。指定先に同名ファイルがあれば上書きする。

Washでは `likec main.cpp` でC++を実行し、`likec build main.cpp -o main.wasm` で成果物を保存できる。`.cpp`、`.cc`、`.cxx`、`.c++`、`.cp`、`.C` はC++として判定する。エディターから実行する場合は、VS Codeの言語モードでCかC++かを判定する。

YoWASPのClang/LLDでコンパイルし、WASIランタイムで実行する。コンパイラ用Workerは再利用し、実行用Workerはコマンドごとに起動する。ツールチェーン（展開後約104 MB）はビルド時に `dist/web/` にコピーし、最初のコンパイル時に読み込む。現在の対象はCまたはC++のソース1ファイル。

コンパイラを変更する場合は `src/web/compiler.ts` の `Compiler` インターフェースを実装し、`src/web/extension.ts` で使用する実装と `scripts/build-runner.mjs` のコンパイラ用ビルドを変更する。Washコマンドの入出力とWASIランナーは共通で使う。

現在のWASIツールチェーンではC++例外処理を無効にしているため、`throw` や `try` / `catch` を使うコードは対象外です。

### 対話入力

エディターの ▶、またはWashの `likec --interactive main.c` で「Like-C」ターミナルを開く。`scanf` や `std::cin` で入力を待つプログラムには、このターミナルで値を入力してEnterを押す。Ctrl+Dで入力を終了し、Ctrl+Cで実行を中断できる。対話入力にはWebAssembly JSPIに対応するブラウザが必要。

サブモジュールで固定したvscode-washでは、`likec main.c` のように単独で実行すると、同じWashターミナルで入力できる。パイプやリダイレクトを指定した場合は、指定した入力元を使う。古いvscode-washでは、▶または `likec --interactive` で専用ターミナルを開く。

保存済みの成果物は `likec run main.wasm` でそのまま実行できる。たとえば `echo 50 | likec run main.wasm hello` で標準入力と実行時引数を渡す。

このリポジトリをワークスペースとして開いた場合は、Washで `likec sample/scanf.c` または `likec sample/stdin.cpp` を実行する。`Number:` と表示されたら整数を入力してEnterを押す。

### コンパイル設定

VS Codeの設定で `Like-C` を検索するか、ワークスペースの `.vscode/settings.json` に設定する。複数フォルダーを開いている場合は、ソースファイルが属するフォルダーの設定を使う。設定はWashでの実行、エディターの ▶、WASM保存に共通で適用される。

| 設定 | 既定値 | 選べる値 |
|---|---|---|
| `likec.cStandard` | `gnu17` | C89、C99、C11、C17、C23。各規格にISOモードとGNU拡張付きモードがある。 |
| `likec.cppStandard` | `gnu++23` | C++98、11、14、17、20、23。各規格にISOモードとGNU拡張付きモードがある。 |
| `likec.optimization` | `"0"` | `"0"`、`"1"`、`"2"`、`"3"`、`"s"`、`"z"`。最後の2つはサイズを優先する。 |
| `likec.warnings` | `default` | `default`、`all`（`-Wall`）、`extra`（`-Wextra`も有効）、`pedantic`（`-Wpedantic`も有効） |
| `likec.warningsAsErrors` | `false` | `true` で警告をエラーにする。 |
| `likec.debugInfo` | `false` | `true` でWASMにデバッグ情報を含める。 |

```json
{
    "likec.cStandard": "c11",
    "likec.cppStandard": "c++20",
    "likec.optimization": "2",
    "likec.warnings": "extra",
    "likec.debugInfo": true
}
```

### ローカル開発

初回は `git submodule update --init` で `vscode-wash/` を取得し、そのディレクトリで `npm ci` と `npm run build` を実行する。
Like-C側で `npm ci` を実行した後、`npm run web` で両方の拡張機能を読み込める。
`npm run test:web` はWashターミナルからCをコンパイル・実行し、引数とパイプ入力を渡して出力を確認する。エディターの実行コマンドも呼び出し、Like-Cターミナルで結果を確認する。

## 最初の目標

1. VS Code for the Web上で拡張機能を起動できる。
2. ブラウザ内のシェルから基本的なファイル操作ができる。
3. WASMコンパイラでC言語をコンパイル・実行できる。
4. 実行結果をターミナルに表示できる。
5. 標準入力を含む対話的なプログラムを実行できる。

## 開発ドキュメント

- [要件定義](docs/requirements.md)
- [基本設計](docs/design.md)
- [タスク一覧](TASK.md)
