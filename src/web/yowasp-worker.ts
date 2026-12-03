import { loadResources } from "./yowasp-assets";
import { commands, Exit } from "@yowasp/clang";
import { defaultCompilerOptions, type SourceFile } from "./compiler";

interface CompileRequest {
  source: SourceFile;
  resources?: [string, ArrayBuffer][];
}

self.onmessage = async ({ data }: MessageEvent<CompileRequest>) => {
  if (data.resources) loadResources(data.resources);
  let diagnostics = "";
  const decoder = new TextDecoder();
  try {
    const cpp = data.source.language === "cpp";
    const input = cpp ? "main.cpp" : "main.c";
    const compile = cpp ? commands["clang++"] : commands.clang;
    const { standard, optimization, warnings, warningsAsErrors, debugInfo } = data.source.options ?? defaultCompilerOptions(data.source.language);
    const flags = [`-std=${standard}`, `-O${optimization}`];
    if (warnings === "all" || warnings === "extra" || warnings === "pedantic") flags.push("-Wall");
    if (warnings === "extra" || warnings === "pedantic") flags.push("-Wextra");
    if (warnings === "pedantic") flags.push("-Wpedantic");
    if (warningsAsErrors) flags.push("-Werror");
    if (cpp) flags.push("-fno-exceptions");
    if (debugInfo) flags.push("-g");
    const output = await compile(
      [input, ...flags, "-o", "main.wasm"],
      { [input]: data.source.contents },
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
