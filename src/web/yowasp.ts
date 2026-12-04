import type { Compilation, Compiler, ProjectBuild } from "./compiler";
import { createWorker, request, type WorkerHandle } from "./worker";

type ReadAsset = (name: string) => Thenable<Uint8Array>;

// 初回はLLVMの読み込みを含むため、遅い環境でも収まる長さにする。
const COMPILE_TIMEOUT = 5 * 60_000;

const assets = ["llvm.core.wasm", "llvm.core2.wasm", "llvm.core3.wasm", "llvm.core4.wasm", "llvm-resources.tar"];

export function createYoWaspCompiler(readAsset: ReadAsset): Compiler {
  let worker: WorkerHandle | undefined;
  let pending: Promise<unknown> = Promise.resolve();
  const lifetime = new AbortController();

  async function load(name: string): Promise<Uint8Array> {
    try {
      return await readAsset(name);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not load Like-C compiler asset '${name}': ${reason}`);
    }
  }

  async function compile(source: ProjectBuild, signal: AbortSignal): Promise<Compilation> {
    signal.throwIfAborted();
    try {
      let result: Compilation | { error: string };
      if (!worker) {
        const [script, resources] = await Promise.all([
          load("compiler.js"),
          Promise.all(assets.map(async (name) => [name, Uint8Array.from(await load(name)).buffer] as const)),
        ]);
        signal.throwIfAborted();
        worker = createWorker(script);
        result = await request<Compilation | { error: string }>(worker.worker, { source, resources }, signal, COMPILE_TIMEOUT, resources.map(([, bytes]) => bytes));
      } else {
        result = await request<Compilation | { error: string }>(worker.worker, { source }, signal, COMPILE_TIMEOUT);
      }
      if ("error" in result) throw new Error(result.error);
      return result;
    } catch (error) {
      worker?.dispose();
      worker = undefined;
      throw error;
    }
  }

  return {
    build(project, signal) {
      return enqueue(project, signal);
    },
    dispose() {
      lifetime.abort();
      worker?.dispose();
      worker = undefined;
    },
  };

  function enqueue(source: ProjectBuild, signal?: AbortSignal) {
      const cancellation = signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
      const result = pending.then(() => compile(source, cancellation));
      pending = result.catch(() => {});
      return result;
  }
}
