import { loadResources } from "./yowasp-assets";
import { commands, Exit, type Tree } from "@yowasp/clang";
import { defaultCompilerOptions, type ProjectBuild, type SourceFile } from "./compiler";

interface CompileRequest {
  source: SourceFile | ProjectBuild;
  resources?: [string, ArrayBuffer][];
}

self.onmessage = async ({ data }: MessageEvent<CompileRequest>) => {
  if (data.resources) loadResources(data.resources);
  let diagnostics = "";
  const decoder = new TextDecoder();
  try {
    const project = "sources" in data.source ? data.source : undefined;
    const sources = project?.sources ?? [{ ...data.source as SourceFile, path: (data.source as SourceFile).language === "cpp" ? "main.cpp" : "main.c" }];
    let files: Tree = Object.create(null);
    if (project) {
      for (const [path, contents] of Object.entries(project.files)) addFile(files, path, contents);
      for (const source of sources) addFile(files, source.path, source.contents);
    }
    const objects: string[] = [...project?.link?.objects ?? []];
    const outputOptions = {
      stdout: null,
      stderr: (bytes: Uint8Array | null) => { if (bytes) diagnostics += decoder.decode(bytes, { stream: true }); },
      fetchProgress: () => {},
    };
    if (project) {
      for (const [index, source] of sources.entries()) {
        const options = source.options ?? defaultCompilerOptions(source.language);
        const flags = compilerFlags(options, source.language === "cpp");
        let object = `likec-object-${index}.o`;
        while (Object.prototype.hasOwnProperty.call(files, object)) object = "_" + object;
        const compile = source.language === "cpp" ? commands["clang++"] : commands.clang;
        const output = await compile(["./" + source.path, ...flags, ...project.includeDirectories.flatMap((dir) => ["-I", "./" + dir]), "-c", "-o", object], files, outputOptions);
        if (!output) throw new Error("Compiler returned no files.");
        files = output;
        objects.push(object);
      }
      if (project.emitObject) {
        files = { "main.wasm": files[objects[0]] };
      } else {
        const cpp = project.link?.language === "cpp" || sources.some((source) => source.language === "cpp");
        const linker = cpp ? commands["clang++"] : commands.clang;
        let outputName = "likec-linked.wasm";
        while (Object.prototype.hasOwnProperty.call(files, outputName)) outputName = "_" + outputName;
        const output = await linker([...objects.map((object) => "./" + object), "-o", outputName], files, outputOptions);
        if (!output) throw new Error("Linker returned no files.");
        files = { "main.wasm": output[outputName] };
      }
    } else {
      const source = data.source as SourceFile;
      const cpp = source.language === "cpp";
      const input = cpp ? "main.cpp" : "main.c";
      const compile = cpp ? commands["clang++"] : commands.clang;
      const output = await compile([input, ...compilerFlags(source.options ?? defaultCompilerOptions(source.language), cpp), "-o", "main.wasm"], { [input]: source.contents }, outputOptions);
      if (!output) throw new Error("Compiler returned no files.");
      files = output;
    }
    const wasm = files["main.wasm"];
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

function compilerFlags(options: NonNullable<SourceFile["options"]>, cpp: boolean): string[] {
  const { standard, optimization, warnings, warningsAsErrors, debugInfo } = options;
  const flags = [`-std=${standard}`, `-O${optimization}`];
  if (warnings === "all" || warnings === "extra" || warnings === "pedantic") flags.push("-Wall");
  if (warnings === "extra" || warnings === "pedantic") flags.push("-Wextra");
  if (warnings === "pedantic") flags.push("-Wpedantic");
  if (warningsAsErrors) flags.push("-Werror");
  if (cpp) flags.push("-fno-exceptions");
  if (debugInfo) flags.push("-g");
  return flags;
}

function addFile(tree: Tree, path: string, contents: Uint8Array): void {
  const parts = path.split("/");
  const name = parts.pop();
  if (!name || name === "." || name === ".." || parts.some((part) => !part || part === "." || part === "..")) {
    throw new Error(`Invalid project path: ${path}`);
  }
  let directory = tree;
  for (const part of parts) {
    if (directory[part] === undefined) directory[part] = Object.create(null);
    const next = directory[part];
    if (typeof next !== "object" || next instanceof Uint8Array) throw new Error(`Conflicting project path: ${path}`);
    directory = next;
  }
  if (directory[name] !== undefined) throw new Error(`Duplicate project path: ${path}`);
  directory[name] = contents;
}
