export type SourceLanguage = "c" | "cpp";

export interface SourceFile {
  contents: Uint8Array;
  language: SourceLanguage;
}

export type Compilation =
  | { wasm: Uint8Array<ArrayBuffer>; diagnostics: string }
  | { exitCode: number; diagnostics: string };

export interface Compiler {
  compile(source: SourceFile, signal?: AbortSignal): Promise<Compilation>;
  dispose(): void;
}
