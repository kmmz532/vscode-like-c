# Like-Cの配布ライセンス監査

配布物の対象は、エディター拡張、`compiler.js`、`runner.js`、`llvm.core*.wasm`、`llvm-resources.tar`。vscode-washは独立した拡張として配布し、vscode-washのバンドルの通知は同リポジトリの `THIRD_PARTY_NOTICES` で管理する。

| 資材 | 確認できた資料 | 配布前に必要な確認 |
| --- | --- | --- |
| Like-Cのソースと生成コード | リポジトリのMITライセンス | 配布物に `LICENSE` を含める。 |
| `@bjorn3/browser_wasi_shim@0.4.2` | npm配布物に `LICENSE-MIT` と `LICENSE-APACHE` がある | 両方の本文を `THIRD_PARTY_NOTICES` に収録済み。VSIX同梱を確認する。 |
| `@yowasp/clang@22.0.0-git20695-13` のJavaScriptとWASM | npmマニフェストは `ISC`、同じパッケージのREADMEはApache 2.0を案内している。npm配布物のルートにライセンス本文はない。 | 公開パッケージに対応する正確な上流リビジョンと、JavaScriptバンドルに含まれる依存の帰属を確認し、適用される本文と通知を収録する。 |
| `llvm-resources.tar` 内のClangヘッダー、C/C++標準ライブラリ、WASI資材 | アーカイブ内に `libc.a` と `libc++.a` がある。npm公開メタデータに `gitHead` がなく、対象リビジョンを確定できていない。 | [LLVMのライセンス](https://github.com/llvm/llvm-project/blob/main/LICENSE.TXT) と [wasi-libcのライセンス](https://github.com/WebAssembly/wasi-libc/blob/main/LICENSE) を出発点にし、今回ビルドされたリビジョンに対応するライセンス本文と帰属表示を確定する。 |

依存のnpmバージョンとアーカイブの整合性ハッシュは `package-lock.json` で追跡する。[YoWASPの上流リポジトリ](https://github.com/YoWASP/clang) にあるライセンス表記と、npmマニフェストだけの情報を区別して扱う。この確認が済むまで、Like-Cの配布ライセンスのタスクは未完了とする。
