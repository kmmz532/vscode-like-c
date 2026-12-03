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

WASI向けの成果物を保存するには、Washで `likec build main.c -o main.wasm` を実行する。コンパイルに成功すると、ワークスペース内の指定先へ `.wasm` ファイルを書き出す。実行する場合は別途WASIランタイムを使う。指定先に同名ファイルがあれば上書きする。

Washでは `likec main.cpp` でC++を実行し、`likec build main.cpp -o main.wasm` で成果物を保存できる。`.cpp`、`.cc`、`.cxx`、`.c++`、`.cp`、`.C` はC++23（GNU拡張あり）としてコンパイルする。エディターから実行する場合は、VS Codeの言語モードでCかC++かを判定する。

YoWASPのClang/LLDでコンパイルし、WASIランタイムで実行する。コンパイラ用Workerは再利用し、実行用Workerはコマンドごとに起動する。ツールチェーン（展開後約104 MB）はビルド時に `dist/web/` にコピーし、最初のコンパイル時に読み込む。現在の対象はCまたはC++のソース1ファイルで、実行中の対話入力には未対応。

コンパイラを変更する場合は `src/web/compiler.ts` の `Compiler` インターフェースを実装し、`src/web/extension.ts` で使用する実装と `scripts/build-runner.mjs` のコンパイラ用ビルドを変更する。Washコマンドの入出力とWASIランナーは共通で使う。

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
