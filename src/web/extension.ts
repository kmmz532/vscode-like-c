import * as vscode from "vscode";
import { saveArtifact } from "./artifact";
import type { ProjectBuild, SourceFile, SourceLanguage } from "./compiler";
import { buildDiagnostics } from "./diagnostics";
import { collectObjects, collectProject, projectConfiguration } from "./project";
import { compilerOptions } from "./settings";
import { runInteractive, type TerminalIO } from "./terminal-io";
import { showRunTerminal } from "./run-terminal";
import { createYoWaspCompiler } from "./yowasp";
import { createWorker, request, type Result } from "./worker";

const runUsage = "Usage: likec <source.c|source.cpp> [program arguments...]\n";
const interactiveUsage = "Usage: likec --interactive <source.c|source.cpp> [program arguments...]\n";
const wasmUsage = "Usage: likec run <program.wasm> [program arguments...]\n";
const buildUsage = "Usage: likec build <source.c|source.cpp>... [-I <directory>] -o <output.wasm>\n";
const ccUsage = "Usage: likec cc -c <source.c|source.cpp> [-I <directory>] -o <object.o>\n"
  + "Usage: likec cc [--driver=c++] <object.o>... -o <output.wasm>\n";

interface CommandContext {
  cwd: string;
  stdin: string;
  terminal?: TerminalIO;
  signal?: AbortSignal;
}

interface WashApi {
  registerAlias?(name: string, expansion: () => string | undefined): vscode.Disposable;
  registerCommand(command: {
    name: string;
    run(args: string[], context: CommandContext): Promise<Result>;
  }): vscode.Disposable;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const wash = vscode.extensions.getExtension<WashApi>("kmmz1127.vscode-wash");
  if (!wash) throw new Error("Like-C requires the Wash extension (kmmz1127.vscode-wash).");

  const asset = (name: string) => vscode.workspace.fs.readFile(vscode.Uri.joinPath(context.extensionUri, "dist/web", name));
  const compiler = createYoWaspCompiler(asset);
  const problems = vscode.languages.createDiagnosticCollection("likec");
  const diagnostics = buildDiagnostics(problems);
  context.subscriptions.push(compiler, problems);
  async function compileProject(project: ProjectBuild, folder: vscode.WorkspaceFolder, signal?: AbortSignal) {
    const files = new Map([...project.sources.map((source) => source.path), ...Object.keys(project.files)]
      .map((path) => [path, vscode.Uri.joinPath(folder.uri, path)]));
    const publish = diagnostics.start(folder.uri.toString(), files, signal);
    try {
      const compiled = await compiler.build(project, signal);
      publish.publish(compiled.diagnostics);
      return compiled;
    } finally {
      publish.dispose();
    }
  }
  const runWasm = async (wasm: Uint8Array, argv: string[], stdin: string, signal?: AbortSignal, io?: TerminalIO): Promise<Result> => {
    const script = await asset("runner.js");
    signal?.throwIfAborted();
    const worker = createWorker(script);
    try {
      const input = { wasm, argv, stdin };
      return await (io && signal
        ? runInteractive(worker.worker, input, io, signal)
        : request<Result>(worker.worker, input, signal));
    } finally {
      worker.dispose();
    }
  };

  const execute = async (uri: vscode.Uri, source: SourceFile, argv: string[], stdin: string, signal?: AbortSignal, io?: TerminalIO): Promise<Result> => {
    const path = source.language === "cpp" ? "main.cpp" : "main.c";
    const publish = diagnostics.start(uri.toString(), new Map([[path, uri]]), signal);
    try {
      const compiled = await compiler.compile(source, signal);
      publish.publish(compiled.diagnostics);
      if ("exitCode" in compiled) {
        return { stdout: "", stderr: compiled.diagnostics, exitCode: compiled.exitCode };
      }
      const result = await runWasm(compiled.wasm, argv, stdin, signal, io);
      return { ...result, stderr: compiled.diagnostics + result.stderr };
    } catch (error) {
      return failure(error);
    } finally {
      publish.dispose();
    }
  };

  const editorRuns = new Map<string, AbortController>();
  const activeFolder = () => {
    const document = vscode.window.activeTextEditor?.document;
    return document && vscode.workspace.getWorkspaceFolder(document.uri);
  };
  const updateRunContext = () => {
    const key = activeFolder()?.uri.toString();
    void vscode.commands.executeCommand("setContext", "likec.editorRunActive", key !== undefined && editorRuns.has(key));
  };
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(updateRunContext),
    vscode.commands.registerCommand("likec.stopRun", () => {
      const key = activeFolder()?.uri.toString();
      if (key !== undefined) editorRuns.get(key)?.abort();
    }),
    { dispose() { for (const controller of editorRuns.values()) controller.abort(); } },
  );
  updateRunContext();

  context.subscriptions.push(vscode.commands.registerCommand("likec.runActiveFile", () => {
    const document = vscode.window.activeTextEditor?.document;
    const folder = activeFolder();
    if (!document || (document.languageId !== "c" && document.languageId !== "cpp") || document.isUntitled || !folder) {
      void vscode.window.showWarningMessage("Open a C or C++ file in the workspace to run it with Like-C.");
      return;
    }
    const key = folder.uri.toString();
    if (editorRuns.has(key)) return;
    const name = document.uri.path.split("/").pop() ?? "main.c";
    const source: SourceFile = {
      contents: new TextEncoder().encode(document.getText()),
      language: document.languageId,
      options: compilerOptions(document.uri, document.languageId),
    };
    const controller = new AbortController();
    editorRuns.set(key, controller);
    updateRunContext();
    const complete = () => {
      editorRuns.delete(key);
      updateRunContext();
    };
    try {
      void showRunTerminal(name, async (signal, io) => {
        try {
          const configuration = projectConfiguration(folder);
          if (!configuration) return execute(document.uri, source, [name], "", signal, io);
          const project = await collectProject(configuration.inputs, configuration.include, signal, true);
          const compiled = await compileProject(project, folder, signal);
          if ("exitCode" in compiled) {
            return { stdout: "", stderr: compiled.diagnostics, exitCode: compiled.exitCode };
          }
          const result = await runWasm(compiled.wasm, [project.sources[0].path, ...configuration.args], "", signal, io);
          return { ...result, stderr: compiled.diagnostics + result.stderr };
        } catch (error) {
          return failure(error);
        }
      }, controller).then(complete);
    } catch (error) {
      complete();
      throw error;
    }
  }));

  const api = await wash.activate();
  if (api.registerAlias) {
    context.subscriptions.push(api.registerAlias("gcc", () =>
      vscode.workspace.getConfiguration("likec").get("gccAlias", true) ? "likec cc" : undefined,
    ));
  }
  context.subscriptions.push(api.registerCommand({
    name: "likec",
    async run([file, ...args], { cwd, stdin, signal, terminal }) {
      if (!file || file === "--help") {
        return { stdout: runUsage + interactiveUsage + buildUsage + ccUsage + wasmUsage, stderr: "", exitCode: file ? 0 : 2 };
      }
      try {
        if (file === "--interactive") {
          const [input, ...programArgs] = args;
          if (!input || input === "--help") {
            return { stdout: interactiveUsage, stderr: "", exitCode: input ? 0 : 2 };
          }
          const uri = workspaceUri(cwd, input);
          const source = await readSource(uri, languageForPath(input));
          showRunTerminal(input, (runSignal, io) => execute(uri, source, [input, ...programArgs], "", runSignal, io));
          return { stdout: "", stderr: "", exitCode: 0 };
        }
        if (file === "run") {
          const [input, ...programArgs] = args;
          if (!input || input === "--help") {
            return { stdout: wasmUsage, stderr: "", exitCode: input ? 0 : 2 };
          }
          const wasm = await vscode.workspace.fs.readFile(workspaceUri(cwd, input));
          return await runWasm(wasm, [input, ...programArgs], stdin, signal, terminal);
        }
        if (file === "build" || file === "cc") {
          const cc = file === "cc";
          const usage = cc ? ccUsage : buildUsage;
          if (args.length === 1 && args[0] === "--help") {
            return { stdout: usage, stderr: "", exitCode: 0 };
          }
          if (cc && args.length === 1 && args[0] === "--version") {
            return { stdout: "Like-C compiler driver (YoWASP Clang/LLD, wasm32-wasi)\n", stderr: "", exitCode: 0 };
          }
          const inputs: string[] = [];
          const include: string[] = [];
          let output: string | undefined;
          let emitObject: true | undefined;
          let linkCpp = false;
          for (let index = 0; index < args.length; index++) {
            const arg = args[index];
            if (arg === "-I" || arg === "-o") {
              const value = args[++index];
              if (!value) return { stdout: "", stderr: usage, exitCode: 2 };
              if (arg === "-I") include.push(value);
              else if (output === undefined) output = value;
              else return { stdout: "", stderr: usage, exitCode: 2 };
            } else if (arg.startsWith("-I") && arg.length > 2) {
              include.push(arg.slice(2));
            } else if (cc && arg === "-c") {
              emitObject = true;
            } else if (cc && arg === "--driver=c++") {
              linkCpp = true;
            } else if (arg.startsWith("-")) {
              return { stdout: "", stderr: `likec: unsupported option: ${arg}\n`, exitCode: 2 };
            } else {
              inputs.push(arg);
            }
          }
          const linking = cc && !emitObject;
          if (!inputs.length || !output?.toLowerCase().endsWith(emitObject ? ".o" : ".wasm") ||
              (emitObject && (inputs.length !== 1 || linkCpp || /\.o$/i.test(inputs[0]))) ||
              (linking && (include.length || inputs.some((input) => !/\.o$/i.test(input))))) {
            return { stdout: "", stderr: usage, exitCode: 2 };
          }
          if (vscode.workspace.getConfiguration("wash").get("workspaceMount") === "readOnly") {
            throw new Error("The Wash workspace mount is read-only.");
          }
          const inputUris = inputs.map((input) => workspaceUri(cwd, input));
          const outputUri = workspaceUri(cwd, output);
          if (inputUris.some((uri) => uri.toString() === outputUri.toString())) throw new Error("Use a different output file.");
          const includeUris = include.map((dir) => workspaceUri(cwd, dir, true));
          const folder = vscode.workspace.getWorkspaceFolder(inputUris[0]);
          if (!folder || vscode.workspace.getWorkspaceFolder(outputUri)?.uri.toString() !== folder.uri.toString()) {
            throw new Error("Build inputs and output must be in the same workspace folder.");
          }
          const project = linking
            ? await collectObjects(folder, inputUris, linkCpp ? "cpp" : "c", signal)
            : await collectProject(inputUris, includeUris, signal);
          project.emitObject = emitObject;
          const compiled = await compileProject(project, folder, signal);
          if ("exitCode" in compiled) {
            return { stdout: "", stderr: compiled.diagnostics, exitCode: compiled.exitCode };
          }
          await saveArtifact(outputUri, compiled.wasm, signal);
          return { stdout: `Wrote ${output}\n`, stderr: compiled.diagnostics, exitCode: 0 };
        }
        const uri = workspaceUri(cwd, file);
        const source = await readSource(uri, languageForPath(file));
        return await execute(uri, source, [file, ...args], stdin, signal, terminal);
      } catch (error) {
        return failure(error);
      }
    },
  }));
}

async function readSource(uri: vscode.Uri, language: SourceLanguage): Promise<SourceFile> {
  return { contents: await vscode.workspace.fs.readFile(uri), language, options: compilerOptions(uri, language) };
}

function languageForPath(file: string): SourceLanguage {
  return /\.(cc|cpp|cxx|c\+\+|cp)$/i.test(file) || file.endsWith(".C") ? "cpp" : "c";
}

function workspaceUri(cwd: string, file: string, allowFolderRoot = false): vscode.Uri {
  if (vscode.workspace.getConfiguration("wash").get("workspaceMount") === "disabled") {
    throw new Error("The Wash workspace mount is disabled.");
  }
  const parts: string[] = [];
  for (const part of (file.startsWith("/") ? file : `${cwd}/${file}`).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  const folders = vscode.workspace.workspaceFolders ?? [];
  const [mount, ...relative] = parts;
  const folder = folders.length === 1 ? folders[0] : folders.find((entry) => entry.name === relative[0]);
  if (folders.length > 1) relative.shift();
  if (mount !== "workspace" || !folder || (!allowFolderRoot && relative.length === 0)) {
    throw new Error("Specify a path under /workspace.");
  }
  return vscode.Uri.joinPath(folder.uri, ...relative);
}

function failure(error: unknown): Result {
  return { stdout: "", stderr: `likec: ${error instanceof Error ? error.message : String(error)}\n`, exitCode: 1 };
}
