import * as vscode from "vscode";
import { createYoWaspCompiler } from "./yowasp";
import { createWorker, request, type Result } from "./worker";

interface CommandContext {
  cwd: string;
  stdin: string;
  signal?: AbortSignal;
}

interface WashApi {
  registerCommand(command: {
    name: string;
    run(args: string[], context: CommandContext): Promise<Result>;
  }): vscode.Disposable;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const wash = vscode.extensions.getExtension<WashApi>("kmmz532.vscode-wash");
  if (!wash) throw new Error("Like-C requires the Wash extension (kmmz532.vscode-wash).");

  const asset = (name: string) => vscode.workspace.fs.readFile(vscode.Uri.joinPath(context.extensionUri, "dist/web", name));
  const compiler = createYoWaspCompiler(asset);
  context.subscriptions.push(compiler);
  const api = await wash.activate();
  context.subscriptions.push(api.registerCommand({
    name: "likec",
    async run([file, ...args], { cwd, stdin, signal }) {
      if (!file || file === "--help") {
        return { stdout: "Usage: likec <source.c> [program arguments...]\n", stderr: "", exitCode: file ? 0 : 2 };
      }
      try {
        const source = await vscode.workspace.fs.readFile(sourceUri(cwd, file));
        const compiled = await compiler.compile(source, signal);
        if ("exitCode" in compiled) {
          return { stdout: "", stderr: compiled.diagnostics, exitCode: compiled.exitCode };
        }
        const script = await asset("runner.js");
        signal?.throwIfAborted();
        const worker = createWorker(script);
        try {
          const result = await request<Result>(worker.worker, { module: compiled.module, argv: [file, ...args], stdin }, signal);
          return { ...result, stderr: compiled.diagnostics + result.stderr };
        } finally {
          worker.dispose();
        }
      } catch (error) {
        return { stdout: "", stderr: `likec: ${error instanceof Error ? error.message : String(error)}\n`, exitCode: 1 };
      }
    },
  }));
}

function sourceUri(cwd: string, file: string): vscode.Uri {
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
  if (mount !== "workspace" || !folder || relative.length === 0) {
    throw new Error("Specify a C source file under /workspace.");
  }
  return vscode.Uri.joinPath(folder.uri, ...relative);
}
