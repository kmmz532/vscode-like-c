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

export interface ProjectSource extends SourceFile {
  path: string;
}

export interface ProjectBuild {
  sources: ProjectSource[];
  files: Record<string, Uint8Array>;
  includeDirectories: string[];
  emitObject?: true;
  link?: { objects: string[]; language: SourceLanguage };
}

export type Compilation =
  | { wasm: Uint8Array<ArrayBuffer>; diagnostics: string }
  | { exitCode: number; diagnostics: string };

export interface Compiler {
  compile(source: SourceFile, signal?: AbortSignal): Promise<Compilation>;
  build(project: ProjectBuild, signal?: AbortSignal): Promise<Compilation>;
  dispose(): void;
}
