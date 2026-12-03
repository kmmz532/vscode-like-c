export type SourceLanguage = "c" | "cpp";

export interface CompilerOptions {
  standard: string;
  optimization: string;
  warnings: "default" | "all" | "extra" | "pedantic";
  warningsAsErrors: boolean;
  debugInfo: boolean;
}

export interface SourceFile {
  contents: Uint8Array;
  language: SourceLanguage;
  options: CompilerOptions;
}

export type Compilation =
  | { wasm: Uint8Array<ArrayBuffer>; diagnostics: string }
  | { exitCode: number; diagnostics: string };

export interface Compiler {
  compile(source: SourceFile, signal?: AbortSignal): Promise<Compilation>;
  dispose(): void;
}
