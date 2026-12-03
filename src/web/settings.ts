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
