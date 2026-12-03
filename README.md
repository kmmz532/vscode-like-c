# Like-C

Web版VS Code上でC言語のソースコードをコンパイル・実行するための拡張機能。

## 目的

ブラウザ上のVS CodeでC言語を書き、コンパイルして実行結果をVS Code内で確認できる環境を提供する。まずは次のプログラムが動作することを最低限の目標とする。

```c
#include <stdio.h>

int main() {
    int a = 50;
    printf("Hello: %d\\n", a);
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

#シェル本体は [wash](https://github.com/kmmz532/wash)、VS Codeとの接続は [vscode-wash](https://github.com/kmmz532/vscode-wash) が提供する。
Like-Cは起動時にWashの `registerCommand` APIで `likec` を登録する。
「Wash: Open Terminal」で新しいターミナルを開き、`likec` を入力する。現在は引数を表示する仮実装。

### ローカル開発

初回は `git submodule update --init` で `vscode-wash/` を取得し、そのディレクトリで `npm ci` と `npm run build` を実行する。
Like-C側で `npm ci` を実行した後、`npm run web` で両方の拡張機能を読み込める。
`npm run test:web` はLike-Cの起動とWashターミナルの作成を確認する。

## 最初の目標

1. VS Code for the Web上で拡張機能を起動できる。
2. ブラウザ内のシェルから基本的なファイル操作ができる。
3. WASMコンパイラでC言語をコンパイル・実行できる。
4. 実行結果をターミナルに表示できる。
5. 標準入力を含む対話的なプログラムを実行できる。
