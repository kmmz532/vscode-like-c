# Like-Cの配布ライセンス監査

配布物の対象は、エディター拡張、`compiler.js`、`runner.js`、`llvm.core*.wasm`、`llvm-resources.tar`。vscode-washは独立した拡張として配布し、vscode-washのバンドルの通知は同リポジトリの `THIRD_PARTY_NOTICES` で管理する。

| 資材 | 確認できた資料 | 配布前に必要な確認 |
| --- | --- | --- |
| Like-Cのソースと生成コード | リポジトリのMITライセンス | 配布物に `LICENSE` を含める。 |
| `@bjorn3/browser_wasi_shim@0.4.2` | npm配布物に `LICENSE-MIT` と `LICENSE-APACHE` がある | 両方の本文を `THIRD_PARTY_NOTICES` に収録済み。VSIX同梱を確認する。 |
| `@yowasp/clang@22.0.0-git20695-13` のJavaScriptとWASM | `clang --version` がLLVMリビジョン `a8982d303` を報告する。YoWASPのビルド定義 `36ccffb` は同じLLVMを参照し、npmパッケージと一致するバージョンのYoWASP runtimeとjcoを指定している。 | ラッパー、LLVM、YoWASP runtime、jcoの本文を `licenses/` に収録した。 |
| `llvm-resources.tar` 内のClangヘッダー、C/C++標準ライブラリ、WASI資材 | YoWASPのビルド定義はWASI SDK 32とwasi-libc `2fc32bc8` を参照する。SDK 32も同じwasi-libcを使用する。 | SDK、wasi-libcと派生コードのライセンスと通知を `licenses/` に収録した。 |

公開npmマニフェストは `ISC` を記載しており、`gitHead` を含まない。ラッパーにはビルド定義のApache 2.0を記載し、同梱ランタイムにはnpm配布物に付属するISC本文を使った。npmアーカイブの整合性ハッシュは `package-lock.json` で追跡する。[YoWASPのビルド定義](https://codeberg.org/YoWASP/clang/src/commit/36ccffbca647c590fe607a5221cfd8a9b0127aa4) · [WASI SDK 32](https://github.com/WebAssembly/wasi-sdk/tree/wasi-sdk-32)
