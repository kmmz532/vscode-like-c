export type Compilation =
  | { wasm: Uint8Array<ArrayBuffer>; diagnostics: string }
  | { exitCode: number; diagnostics: string };

export interface Compiler {
  compile(source: Uint8Array, signal?: AbortSignal): Promise<Compilation>;
  dispose(): void;
}
