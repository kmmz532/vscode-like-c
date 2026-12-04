import * as vscode from "vscode";
import { languageForPath, type ProjectBuild, type ProjectSource, type SourceLanguage } from "./compiler";
import { compilerOptions } from "./settings";

const HEADER = /\.(h|hh|hpp|hxx|h\+\+|inc|inl|ipp|tpp)$/i;

export interface CollectOptions {
  /** 保存していないエディターの内容を使う。 */
  useUnsavedEdits?: boolean;
  /** ソースと同じフォルダー以下から、ヘッダーの拡張子を持つファイルだけを集める。 */
  headersOnly?: boolean;
}

function workspacePath(folder: vscode.WorkspaceFolder, uri: vscode.Uri): string {
  const base = folder.uri.path.endsWith("/") ? folder.uri.path : folder.uri.path + "/";
  if (uri.scheme !== folder.uri.scheme || uri.authority !== folder.uri.authority ||
      (uri.path !== folder.uri.path && !uri.path.startsWith(base))) {
    throw new Error("All inputs must be in the same workspace folder.");
  }
  return uri.path === folder.uri.path ? "" : uri.path.slice(base.length);
}

export async function collectObjects(
  folder: vscode.WorkspaceFolder,
  inputs: vscode.Uri[],
  language: SourceLanguage,
  signal?: AbortSignal,
): Promise<ProjectBuild> {
  const files: Record<string, Uint8Array> = Object.create(null);
  const objects: string[] = [];
  let total = 0;
  for (const uri of inputs) {
    signal?.throwIfAborted();
    const path = workspacePath(folder, uri);
    if (!path || path in files) throw new Error(`Duplicate or invalid object: ${uri.path}`);
    if ((await vscode.workspace.fs.stat(uri)).type !== vscode.FileType.File) {
      throw new Error(`Object must be a regular file: ${uri.path}`);
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    total += bytes.byteLength;
    if (total > 32 * 1024 * 1024) throw new Error("Project inputs exceed 32 MiB.");
    files[path] = bytes;
    objects.push(path);
  }
  return { sources: [], files, includeDirectories: [], link: { objects, language } };
}

export function projectConfiguration(folder: vscode.WorkspaceFolder) {
  const project = vscode.workspace.getConfiguration("likec", folder.uri).get<Record<string, unknown> | null>("project");
  if (project == null) return undefined;
  if (typeof project !== "object" || Array.isArray(project)) throw new Error("likec.project must be an object.");

  function strings(value: unknown, key: string): string[] {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      throw new Error(`likec.project.${key} must be an array of strings.`);
    }
    return value;
  }
  function paths(values: string[], key: string): vscode.Uri[] {
    return values.map((path) => {
      if (!path.trim() || /^(?:[\\/]|[a-z]:)/i.test(path) || path.includes("\\")) {
        throw new Error(`likec.project.${key} requires a relative workspace path: ${path}`);
      }
      return vscode.Uri.joinPath(folder.uri, path);
    });
  }
  const sources = strings(project.sources, "sources");
  if (!sources.length) throw new Error("likec.project.sources must contain at least one source.");
  return {
    inputs: paths(sources, "sources"),
    include: paths(strings(project.includeDirectories ?? [], "includeDirectories"), "includeDirectories"),
    args: strings(project.args ?? [], "args"),
  };
}

export async function collectProject(
  inputs: vscode.Uri[],
  include: vscode.Uri[],
  signal?: AbortSignal,
  { useUnsavedEdits = false, headersOnly = false }: CollectOptions = {},
): Promise<ProjectBuild> {
  const folder = vscode.workspace.getWorkspaceFolder(inputs[0]);
  if (!folder) throw new Error("Source must be in a workspace folder.");
  const relative = (uri: vscode.Uri) => workspacePath(folder, uri);
  const edits = new Map(useUnsavedEdits
    ? vscode.workspace.textDocuments.filter((doc) => doc.isDirty && !doc.isUntitled)
      .map((doc) => [doc.uri.toString(), doc.getText()] as const)
    : []);
  let total = 0;
  let entriesSeen = 0;
  async function read(uri: vscode.Uri): Promise<Uint8Array> {
    signal?.throwIfAborted();
    const edit = edits.get(uri.toString());
    const bytes = edit === undefined ? await vscode.workspace.fs.readFile(uri) : new TextEncoder().encode(edit);
    total += bytes.byteLength;
    if (total > 32 * 1024 * 1024) throw new Error("Project inputs exceed 32 MiB.");
    return bytes;
  }
  const sources: ProjectSource[] = [];
  const sourcePaths = new Set<string>();
  for (const uri of inputs) {
    signal?.throwIfAborted();
    const path = relative(uri);
    if (!path || sourcePaths.has(path)) throw new Error(`Duplicate or invalid source: ${uri.path}`);
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type !== vscode.FileType.File) throw new Error(`Source must be a regular file: ${uri.path}`);
    const kind = languageForPath(path);
    sources.push({ path, language: kind, contents: await read(uri), options: compilerOptions(uri, kind) });
    sourcePaths.add(path);
  }
  const files: Record<string, Uint8Array> = Object.create(null);
  const visited = new Set<string>();
  async function collect(uri: vscode.Uri): Promise<void> {
    signal?.throwIfAborted();
    const path = relative(uri);
    if (visited.has(path)) return;
    visited.add(path);
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type !== vscode.FileType.Directory) throw new Error(`Include path must be a directory: ${uri.path}`);
    const entries = await vscode.workspace.fs.readDirectory(uri);
    entriesSeen += entries.length;
    if (entriesSeen > 20000) throw new Error("Project contains too many files.");
    for (const [name, type] of entries) {
      if ([".git", "node_modules", ".vscode-test-web"].includes(name)) continue;
      const child = vscode.Uri.joinPath(uri, name);
      const childPath = relative(child);
      if (type === vscode.FileType.Directory) await collect(child);
      else if (type === vscode.FileType.File && !sourcePaths.has(childPath) &&
          (headersOnly ? HEADER.test(name) : !/\.(wasm|o)$/i.test(name))) {
        files[childPath] = await read(child);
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
