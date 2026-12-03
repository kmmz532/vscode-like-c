export type SourceLanguage = "c" | "cpp";

export interface CompilerOptions {
  standard: string;
  optimization: string;
  warnings: "default" | "all" | "extra" | "pedantic";
  warningsAsErrors: boolean;
  debugInfo: boolean;
}

export function defaultCompilerOptions(language: SourceLanguage): CompilerOptions {
  return {
    standard: language === "cpp" ? "gnu++23" : "gnu17",
    optimization: "0",
    warnings: "default",
    warningsAsErrors: false,
    debugInfo: false,
  };
}

export interface SourceFile {
  contents: Uint8Array;
  language: SourceLanguage;
  options?: CompilerOptions;
}

export type Compilation =
  | { wasm: Uint8Array<ArrayBuffer>; diagnostics: string }
  | { exitCode: number; diagnostics: string };

export interface Compiler {
  compile(source: SourceFile, signal?: AbortSignal): Promise<Compilation>;
  dispose(): void;
}
