import * as vscode from "vscode";
import type { ProjectBuild, ProjectSource, SourceLanguage } from "./compiler";
import { compilerOptions } from "./settings";

function language(path: string): SourceLanguage {
  return /\.(cc|cpp|cxx|c\+\+|cp)$/i.test(path) || path.endsWith(".C") ? "cpp" : "c";
}

export async function collectProject(inputs: vscode.Uri[], include: vscode.Uri[], signal?: AbortSignal): Promise<ProjectBuild> {
  const folder = vscode.workspace.getWorkspaceFolder(inputs[0]);
  if (!folder) throw new Error("Source must be in a workspace folder.");
  const base = folder.uri.path.endsWith("/") ? folder.uri.path : folder.uri.path + "/";
  function relative(uri: vscode.Uri): string {
    if (uri.scheme !== folder!.uri.scheme || uri.authority !== folder!.uri.authority ||
        (uri.path !== folder!.uri.path && !uri.path.startsWith(base))) {
      throw new Error("All inputs must be in the same workspace folder.");
    }
    return uri.path === folder!.uri.path ? "" : uri.path.slice(base.length);
  }
  const sources: ProjectSource[] = [];
  const sourcePaths = new Set<string>();
  for (const uri of inputs) {
    signal?.throwIfAborted();
    const path = relative(uri);
    if (!path || sourcePaths.has(path)) throw new Error(`Duplicate or invalid source: ${uri.path}`);
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type !== vscode.FileType.File) throw new Error(`Source must be a regular file: ${uri.path}`);
    const kind = language(path);
    sources.push({ path, language: kind, contents: await vscode.workspace.fs.readFile(uri), options: compilerOptions(uri, kind) });
    sourcePaths.add(path);
  }
  const files: Record<string, Uint8Array> = Object.create(null);
  const visited = new Set<string>();
  let total = 0;
  async function collect(uri: vscode.Uri): Promise<void> {
    signal?.throwIfAborted();
    const path = relative(uri);
    if (visited.has(path)) return;
    visited.add(path);
    if (visited.size > 20000) throw new Error("Project contains too many files.");
    const entries = await vscode.workspace.fs.readDirectory(uri);
    for (const [name, type] of entries) {
      if ([".git", "node_modules", ".vscode-test-web"].includes(name)) continue;
      const child = vscode.Uri.joinPath(uri, name);
      const childPath = relative(child);
      if (type === vscode.FileType.Directory) await collect(child);
      else if (type === vscode.FileType.File && !sourcePaths.has(childPath) && !/\.(wasm|o)$/i.test(name)) {
        const bytes = await vscode.workspace.fs.readFile(child);
        total += bytes.byteLength;
        if (total > 32 * 1024 * 1024) throw new Error("Project inputs exceed 32 MiB.");
        files[childPath] = bytes;
      }
    }
  }
  const dirs = [...include];
  for (const uri of inputs) {
    const path = relative(uri);
    const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    dirs.push(parent ? vscode.Uri.joinPath(folder.uri, parent) : folder.uri);
  }
  for (const dir of dirs) await collect(dir);
  return { sources, files, includeDirectories: include.map((uri) => relative(uri) || ".") };
}
