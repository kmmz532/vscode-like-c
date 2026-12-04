# Like-C

[English](README.md) | [日本語](README.ja.md)

VSCode for WebでC/C++をコンパイル・実行する拡張機能です。エディターの実行ボタンとWashターミナルから使えます。ローカルのC/C++コンパイラをインストールする必要はありません。

- https://marketplace.visualstudio.com/items?itemName=kmmz1127.vscode-like-c
- https://open-vsx.org/extension/kmmz1127/vscode-like-c

<img width="1074" height="861" alt="image" src="https://github.com/user-attachments/assets/33b3df17-4ece-43ed-95d9-aa2c6f6fdaf8" />

## 使い方

Like-Cは [vscode-wash](https://github.com/kmmz532/vscode-wash)（`kmmz1127.vscode-wash`）を使用します。初回リリースを準備中です。手元で試す場合は、[開発環境での起動](#開発環境での起動)で両方の拡張機能を起動してください。

1. ワークスペースを開き、[sample/scanf.c](sample/scanf.c) や [sample/stdin.cpp](sample/stdin.cpp) をエディターで開きます。
2. エディター右上の ▶ **Like-C: Run C/C++ File** を選びます。Washから使う場合は **Wash: Open Terminal** でターミナルを開き、`likec sample/scanf.c` を実行します。
3. `Number:` と表示されたら整数を入力してEnterを押します。プログラムが入力した値を表示します。

▶は、既存のワークスペースファイルを編集中であれば、未保存の内容も実行します。■ **Like-C: Stop C/C++ Run** で中断できます。対話端末ではCtrl+Cで中断、Ctrl+Dで入力を終了します。

## Washのコマンド

| コマンド | 動作 |
| --- | --- |
| `likec main.c hello` | コンパイルして実行し、`hello` をプログラム引数として渡す。 |
| `echo 50 \| likec main.c` | パイプから標準入力を渡す。ファイルからのリダイレクトも利用できる。 |
| `likec --interactive main.c` | 対話入力用のLike-Cターミナルを別に開く。 |
| `likec build src/main.c src/helper.cpp -I include -o app.wasm` | 複数のソースをコンパイル・リンクし、WASI成果物として保存する。保存先には新しいファイル名を指定する。 |
| `likec run main.wasm` | 保存済みWASMを再コンパイルせずに実行する。 |
| `likec cc main.c helper.c -o app.wasm` | `gcc` と同様に、コンパイルとリンクを一度に行う。既存の出力ファイルは上書きする。`-o` を省略すると `a.out.wasm` を作る。ソースとオブジェクトを混在できる。 |
| `likec cc -c main.c -Iinclude -o main.o` | ソース1ファイルをWASMオブジェクトへコンパイルする。 |
| `likec cc main.o helper.o -o app.wasm` | オブジェクトをリンクする。C++標準ライブラリを使う場合は `--driver=c++` を指定する。 |

[サンプルのMakefile](sample/Makefile) には、Cソース2ファイルをビルドするコマンドがあります。レシピ内のコマンドはWashから実行できます。同じ出力名で再ビルドする場合は、先にクリーンアップのレシピを実行します。

別名登録APIに対応したWashでは、`gcc`・`cc` と `g++` が未使用の場合に、それぞれ `likec cc` と `likec cc --driver=c++` の別名として登録されます。`unalias gcc` で現在の端末から解除できます。`likec.gccAlias` を `false` にすると新規端末で無効になります。`likec cc` は `-std=`、`-O0`〜`-O3`、`-Os`、`-Oz`、`-Wall`、`-Wextra`、`-Wpedantic`、`-Werror`、`-g`、`-lm` を受け付けます。これらは、そのコマンドに限り下記の設定より優先されます。

`likec main.c` を単独で実行すると同じWashターミナルで入力できます。パイプやリダイレクトが指定された場合は、その入力元を使います。

## 設定

VS Codeの設定で **Like-C** を検索するか、`.vscode/settings.json` を編集します。複数フォルダーを開いている場合は、ソースファイルの所属フォルダーの設定が使われます。

| 設定 | 既定値 | 内容 |
| --- | --- | --- |
| `likec.cStandard` | `gnu17` | Cの言語規格。ISOモードとGNU拡張付きモードを選べる。 |
| `likec.cppStandard` | `gnu++23` | C++の言語規格。ISOモードとGNU拡張付きモードを選べる。 |
| `likec.optimization` | `"0"` | 最適化レベル。速度重視は `"1"`、`"2"`、`"3"`、サイズ重視は `"s"`、`"z"`。 |
| `likec.warnings` | `default` | 警告レベル。`default`、`all`、`extra`、`pedantic` を選べる。 |
| `likec.warningsAsErrors` | `false` | 警告をエラーとして扱う。 |
| `likec.debugInfo` | `false` | 保存したWASMにデバッグ情報を含める。 |
| `likec.runTerminal` | `shared` | `shared` はLike-Cターミナルを1つ使い回し、すべて実行中のときだけ新しく開く。`perFile` はファイルまたはプロジェクトごとにターミナルを使う。 |
| `likec.clearPreviousOutput` | `true` | ▶ でターミナルを使い回すとき、前回の出力を消去する。 |
| `likec.preserveFocus` | `false` | ▶ の後もエディターにフォーカスを残す。既定ではすぐに入力できるよう、ターミナルにフォーカスを移す。 |
| `likec.timeLimit` | `0` | 指定した秒数でプログラムを停止する。入力待ちの時間は含めない。`0` は上限なし。 |

フォルダー全体を ▶ で実行するには、対象フォルダーの `.vscode/settings.json` に構成を追加します。

```json
{
  "likec.project": {
    "sources": ["src/main.c", "src/helper.cpp"],
    "includeDirectories": ["include"],
    "args": ["hello"]
  }
}
```

▶ は構成内のソースやヘッダーの未保存編集を使います。Washのビルドは保存済みファイルを使います。コンパイラの診断はターミナルに表示され、ワークスペース内のファイルを指す診断は「問題」にも表示されます。構成を指定しない場合は、▶ で開いているファイルを実行できます。1ファイルの実行（▶ または `likec main.c`）でも、同じフォルダー以下のヘッダー（`.h`、`.hpp` など）を `#include` で読み込めます。

## 制約

- 対話入力にはWebAssembly JSPI対応ブラウザが必要です。パイプとリダイレクトはJSPIが利用できないブラウザでも使えます。
- 現在のWASIツールチェーンはC++例外処理を無効にしています。
- コンパイラ資材は展開後約104 MBで、最初のコンパイル時に読み込みます。

## 開発環境での起動

Like-Cリポジトリのルートで実行します。

```sh
git submodule update --init
npm --prefix vscode-wash ci
npm --prefix vscode-wash run build
npm ci
npm run web
```

`npm run typecheck` と `npm run test:web` で確認できます。[要件定義](docs/requirements.md)・[基本設計](docs/design.md)・[リリースタスク](TASK.md)も参照してください。

## 不具合報告と機能リクエスト

ブラウザのバージョン、実行したコマンドまたは操作、再現できる短いC/C++コードを添えて報告してください。[Like-C Issues](https://github.com/kmmz532/vscode-like-c/issues)

## ライセンス

[MIT](LICENSE)。コンパイラとランタイム資材には、各上流プロジェクトのライセンスが適用されます。

[配布ライセンスの確認状況](docs/third-party-licenses.md)
