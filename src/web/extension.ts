import * as vscode from "vscode";
import { saveArtifact } from "./artifact";
import { parseBuildArgs } from "./build-args";
import type { ProjectBuild } from "./compiler";
import { buildDiagnostics } from "./diagnostics";
import { collectObjects, collectProject, projectConfiguration } from "./project";
import { timeLimit } from "./settings";
import { runInteractive, type TerminalIO } from "./terminal-io";
import { disposeRunTerminals, showRunTerminal } from "./run-terminal";
import { createYoWaspCompiler } from "./yowasp";
import { createWorker, request, type Result } from "./worker";
// 型だけを参照するため、ビルド結果にはvscode-washのコードを含まない。
import type { WashApi, WashCommand, WashCommandContext } from "../../vscode-wash/src/api";

const runUsage = "Usage: likec <source.c|source.cpp> [program arguments...]\n";
const interactiveUsage = "Usage: likec --interactive <source.c|source.cpp> [program arguments...]\n";
const wasmUsage = "Usage: likec run <program.wasm> [program arguments...]\n";
const buildUsage = "Usage: likec build <source.c|source.cpp>... [-I <directory>] -o <output.wasm>\n";
const ccUsage = "Usage: likec cc [options] <source.c|source.cpp|object.o>... [-o <output.wasm>]\n"
  + "Usage: likec cc -c [options] <source.c|source.cpp> [-o <object.o>]\n"
  + "Options: -I <directory>, -std=<standard>, -O0|-O1|-O2|-O3|-Os|-Oz, -Wall, -Wextra, -Wpedantic, -Werror, -g, -lm, --driver=c++\n";


export async function activate(context: vscode.ExtensionContext): Promise<void> {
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
        ? runInteractive(worker.worker, input, io, signal, timeLimit())
        : request<Result>(worker.worker, input, signal, timeLimit()));
    } finally {
      worker.dispose();
    }
  };

  /** 1つのソースを、同じフォルダー以下のヘッダーと一緒にビルドして実行する。 */
  const execute = async (
    uri: vscode.Uri,
    argv: string[],
    stdin: string,
    signal?: AbortSignal,
    io?: TerminalIO,
    useUnsavedEdits = false,
  ): Promise<Result> => {
    try {
      const folder = vscode.workspace.getWorkspaceFolder(uri);
      if (!folder) throw new Error("Source must be in a workspace folder.");
      const project = await collectProject([uri], [], signal, { useUnsavedEdits, headersOnly: true });
      const compiled = await compileProject(project, folder, signal);
      if ("exitCode" in compiled) {
        return { stdout: "", stderr: compiled.diagnostics, exitCode: compiled.exitCode };
      }
      const result = await runWasm(compiled.wasm, argv, stdin, signal, io);
      return { ...result, stderr: compiled.diagnostics + result.stderr };
    } catch (error) {
      return failure(error);
    }
  };

  const editorRuns = new Map<string, AbortController>();
  const activeFolder = () => {
    const document = vscode.window.activeTextEditor?.document;
    return document && vscode.workspace.getWorkspaceFolder(document.uri);
  };
  // 構成があるフォルダーは構成全体を、構成がなければファイルを1つの実行対象とする。
  const runKey = (document: vscode.TextDocument, folder: vscode.WorkspaceFolder) =>
    vscode.workspace.getConfiguration("likec", folder.uri).get("project") == null ? document.uri.toString() : folder.uri.toString();
  const activeRunKey = () => {
    const document = vscode.window.activeTextEditor?.document;
    const folder = activeFolder();
    return document && folder ? runKey(document, folder) : undefined;
  };
  const updateRunContext = () => {
    const key = activeRunKey();
    void vscode.commands.executeCommand("setContext", "likec.editorRunActive", key !== undefined && editorRuns.has(key));
  };
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(updateRunContext),
    vscode.commands.registerCommand("likec.stopRun", () => {
      const key = activeRunKey();
      if (key !== undefined) editorRuns.get(key)?.abort();
    }),
    { dispose() { disposeRunTerminals(); } },
  );
  updateRunContext();

  context.subscriptions.push(vscode.commands.registerCommand("likec.runActiveFile", () => {
    const document = vscode.window.activeTextEditor?.document;
    const folder = activeFolder();
    if (!document || (document.languageId !== "c" && document.languageId !== "cpp") || document.isUntitled || !folder) {
      void vscode.window.showWarningMessage("Open a C or C++ file in the workspace to run it with Like-C.");
      return;
    }
    // 同じ対象の実行中に押したときは、止めて最新の内容で実行し直す。
    const key = runKey(document, folder);
    editorRuns.get(key)?.abort();
    const name = document.uri.path.split("/").pop() ?? "main.c";
    const controller = new AbortController();
    editorRuns.set(key, controller);
    updateRunContext();
    const complete = () => {
      if (editorRuns.get(key) === controller) editorRuns.delete(key);
      updateRunContext();
    };
    try {
      void showRunTerminal(name, async (signal, io) => {
        try {
          const configuration = projectConfiguration(folder);
          if (!configuration) return execute(document.uri, [name], "", signal, io, true);
          const project = await collectProject(configuration.inputs, configuration.include, signal, { useUnsavedEdits: true });
          const compiled = await compileProject(project, folder, signal);
          if ("exitCode" in compiled) {
            return { stdout: "", stderr: compiled.diagnostics, exitCode: compiled.exitCode };
          }
          const result = await runWasm(compiled.wasm, [project.sources[0].path, ...configuration.args], "", signal, io);
          return { ...result, stderr: compiled.diagnostics + result.stderr };
        } catch (error) {
          return failure(error);
        }
      }, controller, key).then(complete);
    } catch (error) {
      complete();
      throw error;
    }
  }));

  const command: WashCommand = {
    name: "likec",
    description: "Compile and run C/C++ with Like-C",
    complete: (args, ctx) => completeLikec(args, ctx),
    async run([file, ...args], ctx) {
      const { stdin, signal, terminal } = ctx;
      /** ワークスペースのフォルダー内のパスを、VS CodeのURIに変換する。 */
      const workspaceUri = (path: string) => {
        const uri = ctx.toUri(path);
        if (!uri || !vscode.workspace.getWorkspaceFolder(uri)) throw new Error(`Specify a path in a workspace folder: ${path}`);
        return uri;
      };
      if (!file || file === "--help") {
        return { stdout: runUsage + interactiveUsage + buildUsage + ccUsage + wasmUsage, stderr: "", exitCode: file ? 0 : 2 };
      }
      try {
        if (file === "--interactive") {
          const [input, ...programArgs] = args;
          if (!input || input === "--help") {
            return { stdout: interactiveUsage, stderr: "", exitCode: input ? 0 : 2 };
          }
          const uri = workspaceUri(input);
          await vscode.workspace.fs.stat(uri);
          showRunTerminal(input, (runSignal, io) => execute(uri, [input, ...programArgs], "", runSignal, io), undefined, uri.toString());
          return { stdout: "", stderr: "", exitCode: 0 };
        }
        if (file === "run") {
          const [input, ...programArgs] = args;
          if (!input || input === "--help") {
            return { stdout: wasmUsage, stderr: "", exitCode: input ? 0 : 2 };
          }
          const wasm = await ctx.fs.readFile(input);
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
          const parsed = parseBuildArgs(args, cc);
          if ("error" in parsed) return { stdout: "", stderr: parsed.error || usage, exitCode: 2 };
          const { sources, objects, include, output, emitObject, linkCpp, options } = parsed;
          const sourceUris = sources.map(workspaceUri);
          const objectUris = objects.map(workspaceUri);
          const inputUris = [...sourceUris, ...objectUris];
          const outputUri = ctx.toUri(output)?.toString();
          if (inputUris.some((uri) => uri.toString() === outputUri)) throw new Error("Use a different output file.");
          const includeUris = include.map(workspaceUri);
          const folder = vscode.workspace.getWorkspaceFolder(inputUris[0])!;
          const language = linkCpp ? "cpp" : "c";
          const linked = objectUris.length ? await collectObjects(folder, objectUris, language, signal) : undefined;
          const project = sourceUris.length ? await collectProject(sourceUris, includeUris, signal) : linked!;
          for (const source of project.sources) source.options = { ...source.options!, ...options };
          if (linked && project !== linked) {
            for (const [path, bytes] of Object.entries(linked.files)) {
              if (path in project.files) throw new Error(`Duplicate input: ${path}`);
              project.files[path] = bytes;
            }
          }
          if (linked) project.link = linked.link;
          else if (linkCpp) project.link = { objects: [], language };
          project.emitObject = emitObject;
          const compiled = await compileProject(project, folder, signal);
          if ("exitCode" in compiled) {
            return { stdout: "", stderr: compiled.diagnostics, exitCode: compiled.exitCode };
          }
          await saveArtifact(ctx.fs, output, compiled.wasm, signal);
          return { stdout: `Wrote ${output}\n`, stderr: compiled.diagnostics, exitCode: 0 };
        }
        return await execute(workspaceUri(file), [file, ...args], stdin, signal, terminal);
      } catch (error) {
        return failure(error);
      }
    },
  };

  let washCommands: vscode.Disposable[] | undefined;
  const unregisterWash = () => {
    for (const command of washCommands ?? []) command.dispose();
    washCommands = undefined;
  };
  const syncWash = async () => {
    const wash = vscode.extensions.getExtension<WashApi>("kmmz1127.vscode-wash");
    if (!wash) {
      unregisterWash();
      return;
    }
    if (washCommands) return;
    const registrations: vscode.Disposable[] = [];
    washCommands = registrations;
    try {
      const api = await wash.activate();
      if (washCommands !== registrations) return;
      registrations.push(api.registerCommand(command));
      // cc は一般的なMakefileの $(CC) の既定値。
      const compilerAliases = { gcc: "likec cc", cc: "likec cc", "g++": "likec cc --driver=c++" };
      for (const [name, expansion] of Object.entries(compilerAliases)) {
        try {
          registrations.push(api.registerAlias(name, () =>
            vscode.workspace.getConfiguration("likec").get("gccAlias", true) ? expansion : undefined,
          ));
        } catch {
          // 既存の別名や、+ を使えない古いWashの制限を尊重する。
        }
      }
    } catch (error) {
      if (washCommands !== registrations) return;
      unregisterWash();
      console.warn("Like-C could not register its Wash commands.", error);
    }
  };
  context.subscriptions.push(vscode.extensions.onDidChange(() => { void syncWash(); }), { dispose: unregisterWash });
  await syncWash();
}

const SUBCOMMANDS = ["build", "cc", "run", "--interactive", "--help"];

/** likec の引数の補完。最初の引数ではサブコマンドとソース、run の後ではWASM、それ以外ではソースを候補にする。 */
async function completeLikec(args: string[], ctx: WashCommandContext): Promise<string[]> {
  const word = args.at(-1) ?? "";
  const first = args.length === 1;
  const subcommands = first ? SUBCOMMANDS.filter((name) => name.startsWith(word)) : [];
  if (word.startsWith("-")) return subcommands;
  const extensions = args[0] === "run" && args.length === 2 ? /\.wasm$/i : /\.(c|cc|cpp|cxx|c\+\+|cp|h|hpp|o)$/i;
  const slash = word.lastIndexOf("/");
  const directory = word.slice(0, slash + 1);
  const prefix = word.slice(slash + 1);
  try {
    const entries = await ctx.fs.readDirectory(directory || ".");
    const files = entries
      .filter(([name, type]) => name.startsWith(prefix) && !name.startsWith(".") && (type === "directory" || extensions.test(name)))
      .map(([name, type]) => directory + name + (type === "directory" ? "/" : ""));
    return [...subcommands, ...files];
  } catch {
    return subcommands;
  }
}

function failure(error: unknown): Result {
  return { stdout: "", stderr: `likec: ${error instanceof Error ? error.message : String(error)}\n`, exitCode: 1 };
}
