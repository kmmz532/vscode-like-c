import * as vscode from "vscode";
import type { CompilerOptions, SourceLanguage } from "./compiler";

export function compilerOptions(uri: vscode.Uri, language: SourceLanguage): CompilerOptions {
  const configuration = vscode.workspace.getConfiguration("likec", uri);
  const standard = language === "cpp"
    ? configuration.get<string>("cppStandard", "gnu++23")
    : configuration.get<string>("cStandard", "gnu17");

  return {
    standard,
    optimization: configuration.get<string>("optimization", "0"),
    warnings: configuration.get<CompilerOptions["warnings"]>("warnings", "default"),
    warningsAsErrors: configuration.get<boolean>("warningsAsErrors", false),
    debugInfo: configuration.get<boolean>("debugInfo", false),
  };
}
