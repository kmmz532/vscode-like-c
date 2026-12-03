import { WASI, File, OpenFile, ConsoleStdout } from "@bjorn3/browser_wasi_shim";

interface RunRequest {
  wasm: Uint8Array<ArrayBuffer>;
  argv: string[];
  stdin: string;
}

self.onmessage = async ({ data }: MessageEvent<RunRequest>) => {
  const { wasm, argv, stdin } = data;
  let stdout = "";
  let stderr = "";
  const stdoutDecoder = new TextDecoder();
  const stderrDecoder = new TextDecoder();
  let exitCode = 1;
  try {
    const wasi = new WASI(argv, [], [
      new OpenFile(new File(new TextEncoder().encode(stdin))),
      new ConsoleStdout((chunk) => { stdout += stdoutDecoder.decode(chunk, { stream: true }); }),
      new ConsoleStdout((chunk) => { stderr += stderrDecoder.decode(chunk, { stream: true }); }),
    ]);
    const { instance } = await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: wasi.wasiImport });
    exitCode = wasi.start(instance as Parameters<WASI["start"]>[0]);
  } catch (error) {
    stderr += stderrDecoder.decode() + `likec: ${String(error)}\n`;
  }
  self.postMessage({ stdout: stdout + stdoutDecoder.decode(), stderr: stderr + stderrDecoder.decode(), exitCode });
};
