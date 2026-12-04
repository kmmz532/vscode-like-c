import { WASI, WASIProcExit, File, OpenFile, ConsoleStdout } from "@bjorn3/browser_wasi_shim";

interface RunRequest {
  wasm: Uint8Array<ArrayBuffer>;
  argv: string[];
  stdin: string;
  interactive?: boolean;
}

const jspi = WebAssembly as typeof WebAssembly & {
  Suspending?: new (callback: (...args: number[]) => unknown) => WebAssembly.ImportValue;
  promising?: (entry: () => unknown) => () => Promise<unknown>;
};

self.onmessage = async ({ data }: MessageEvent<RunRequest>) => {
  const { wasm, argv, stdin, interactive } = data;
  let stdout = "";
  let stderr = "";
  const stdoutDecoder = new TextDecoder();
  const stderrDecoder = new TextDecoder();
  let exitCode = 1;
  const encoder = new TextEncoder();
  const emit = (channel: "stdout" | "stderr", text: string) => {
    if (interactive && text) self.postMessage({ type: "output", text });
    else if (channel === "stdout") stdout += text;
    else stderr += text;
  };
  try {
    const input = new OpenFile(new File(encoder.encode(stdin)));
    const wasi = new WASI(argv, [], [
      input,
      new ConsoleStdout((chunk) => emit("stdout", stdoutDecoder.decode(chunk, { stream: true }))),
      new ConsoleStdout((chunk) => emit("stderr", stderrDecoder.decode(chunk, { stream: true }))),
    ]);
    const imports: WebAssembly.ModuleImports = { ...wasi.wasiImport };
    if (interactive && jspi.Suspending && jspi.promising) {
      const read = wasi.wasiImport.fd_read;
      let eof = false;
      imports.fd_read = new jspi.Suspending((fd, iovs, count, size) => {
        if (fd !== 0 || count === 0 || eof || input.file_pos < input.file.data.length) {
          return read(fd, iovs, count, size);
        }
        return new Promise<string | null>((resolve) => {
          self.onmessage = ({ data }: MessageEvent<{ line: string | null }>) => resolve(data.line);
          self.postMessage({ type: "read" });
        }).then((line) => {
          eof = line === null;
          input.file = new File(encoder.encode(line ?? ""));
          input.file_pos = 0n;
          return read(fd, iovs, count, size);
        });
      });
    }
    if (interactive && (!jspi.Suspending || !jspi.promising)) {
      imports.fd_read = (fd: number, iovs: number, count: number, size: number) => {
        if (fd === 0) {
          throw new Error("Interactive input requires WebAssembly JSPI. Pipe or redirect input to likec in this browser.");
        }
        return wasi.wasiImport.fd_read(fd, iovs, count, size);
      };
    }
    const { instance } = await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: imports });
    const exports = (instance as Parameters<WASI["start"]>[0]).exports;
    if (!(exports.memory instanceof WebAssembly.Memory) || typeof exports._start !== "function") {
      throw new Error("Expected a WASI executable exporting memory and _start.");
    }
    if (interactive && jspi.Suspending && jspi.promising) {
      wasi.inst = { exports };
      await jspi.promising(exports._start)();
      exitCode = 0;
    } else {
      exitCode = wasi.start({ exports });
    }
  } catch (error) {
    if (error instanceof WASIProcExit) exitCode = error.code;
    else stderr += `likec: ${String(error)}\n`;
  }
  emit("stdout", stdoutDecoder.decode());
  emit("stderr", stderrDecoder.decode());
  self.postMessage({ stdout, stderr, exitCode });
};
