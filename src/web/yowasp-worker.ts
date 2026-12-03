import { loadResources } from "./yowasp-assets";
import { commands, Exit } from "@yowasp/clang";

interface CompileRequest {
  source: Uint8Array;
  resources?: [string, ArrayBuffer][];
}

self.onmessage = async ({ data }: MessageEvent<CompileRequest>) => {
  if (data.resources) loadResources(data.resources);
  let diagnostics = "";
  const decoder = new TextDecoder();
  try {
    const output = await commands.clang(
      ["main.c", "-std=gnu17", "-o", "main.wasm"],
      { "main.c": data.source },
      {
        stdout: null,
        stderr: (bytes) => { if (bytes) diagnostics += decoder.decode(bytes, { stream: true }); },
        fetchProgress: () => {},
      },
    );
    const wasm = output?.["main.wasm"];
    if (!(wasm instanceof Uint8Array)) throw new Error("Clang did not produce a WASM executable.");
    const executable = Uint8Array.from(wasm);
    self.postMessage({ wasm: executable, diagnostics: diagnostics + decoder.decode() }, [executable.buffer]);
  } catch (error) {
    diagnostics += decoder.decode();
    if (error instanceof Exit) {
      self.postMessage({ exitCode: error.code || 1, diagnostics: diagnostics || error.message + "\n" });
    } else {
      self.postMessage({ error: diagnostics.trimEnd() || String(error) });
    }
  }
};
