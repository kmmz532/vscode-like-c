export type SourceLanguage = "c" | "cpp";

export function languageForPath(path: string): SourceLanguage {
  return /\.(cc|cpp|cxx|c\+\+|cp)$/i.test(path) || path.endsWith(".C") ? "cpp" : "c";
}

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

export interface ProjectSource {
  path: string;
  contents: Uint8Array;
  language: SourceLanguage;
  options?: CompilerOptions;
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
  build(project: ProjectBuild, signal?: AbortSignal): Promise<Compilation>;
  dispose(): void;
}
