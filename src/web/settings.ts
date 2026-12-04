import * as vscode from "vscode";
import { defaultCompilerOptions, type CompilerOptions, type SourceLanguage } from "./compiler";

export function compilerOptions(uri: vscode.Uri, language: SourceLanguage): CompilerOptions {
  const configuration = vscode.workspace.getConfiguration("likec", uri);
  const defaults = defaultCompilerOptions(language);
  const key = language === "cpp" ? "cppStandard" : "cStandard";

  return {
    standard: configuration.get(key, defaults.standard),
    optimization: configuration.get("optimization", defaults.optimization),
    warnings: configuration.get("warnings", defaults.warnings),
    warningsAsErrors: configuration.get("warningsAsErrors", defaults.warningsAsErrors),
    debugInfo: configuration.get("debugInfo", defaults.debugInfo),
  };
}

/** プログラムの実行時間の上限（ミリ秒）。0は上限なし。入力待ちの時間は含めない。 */
export function timeLimit(): number {
  const seconds = vscode.workspace.getConfiguration("likec").get<number>("timeLimit", 0);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}
