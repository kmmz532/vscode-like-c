# Like-C 基本設計

[要件定義](requirements.md)

## 組み込みと実行経路

`src/web/extension.ts` は `extensionDependencies` で宣言したvscode-washを有効化し、`registerCommand` で `likec` を登録する。ワークスペースに属する入力ソースを `workspace.fs` で読み、コマンド引数と標準入力を受け取る。エディターの `likec.runActiveFile` は開いているC/C++ファイルの編集中のテキストを取り、同じコンパイル・実行処理を呼び出す。結果は `src/web/run-terminal.ts` がLike-Cターミナルへ表示する。

1. `Compiler` がソースと対象言語を受け取ってコンパイルし、WASMバイナリと診断、または失敗の終了コードと診断を返す。
2. コンパイルが成功したら、モジュール・引数・標準入力を実行用Workerへ渡す。
3. `src/web/runner.ts` がWASMをインスタンス化してWASIで実行する。通常は標準出力・標準エラー・終了コードをWashへ返す。対話モードでは出力をLike-Cターミナルへ逐次転送し、JSPIで標準入力の読み取りを一時停止して、端末から行またはEOFが届いたときに再開する。

`likec build` は同じ `Compiler` を使う。コンパイルが成功したら実行用Workerを起動せず、WASMバイナリを `workspace.fs` で指定先に保存する。

## コンパイラ交換とWorkerの寿命

`src/web/compiler.ts` にコンパイラ契約を置く。Washではファイル名の拡張子、エディターでは言語モードから対象言語を決める。ソースのURIでVS Codeの設定を解決し、対象言語と一緒に規格、最適化、警告、デバッグ情報の指定をコンパイラへ渡す。YoWASPはCに `clang`、C++に `clang++` を用いる。YoWASP固有の実装は `src/web/yowasp.ts`、`yowasp-worker.ts`、`yowasp-assets.ts` が担当する。browserccなどに切り替える場合は、同じ契約を実装し、拡張の起動時に選ぶ実装と `scripts/build-runner.mjs` の資材を変更する。Washへの登録とWASI実行処理は共通とする。

コンパイラ用Workerは最初のコンパイルで起動し、複数依頼を順に処理して再利用する。実行用Workerはコマンドごとに起動・破棄する。中断シグナルを受けたときは対象Workerの待機を打ち切る。実行中断と次回コンパイルの結合検証には、シグナルを転送するWashを参照したvscode-washが必要。

## ビルドと検証

`npm run build` は拡張本体とWorkerをビルドし、YoWASPの資材を `dist/web/` に配置する。ツールチェーンは拡張起動時に読み込まず、初回コンパイルで読み込む。開発時はGitサブモジュールのvscode-washをビルドして一緒に読み込む。

`npm run typecheck` と `npm run test:web` を実行する。WebテストではWashターミナルから同じCプログラムを連続して実行し、引数と入力に応じた結果を確認する。
