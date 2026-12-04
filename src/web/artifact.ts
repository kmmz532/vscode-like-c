import * as vscode from "vscode";

export async function saveArtifact(uri: vscode.Uri, contents: Uint8Array, signal?: AbortSignal): Promise<void> {
  const fs = vscode.workspace.fs;
  const parent = vscode.Uri.joinPath(uri, "..");
  const temporary = vscode.Uri.joinPath(parent, `.likec-${crypto.randomUUID()}.tmp`);
  signal?.throwIfAborted();
  try {
    await fs.writeFile(temporary, contents);
    signal?.throwIfAborted();
    // VS Code does not expose a provider capability for safe replacement.
    await fs.rename(temporary, uri, { overwrite: false });
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    if (error instanceof vscode.FileSystemError && error.code === "FileExists") {
      message = `Output already exists: ${uri.path}. Choose a new output name.`;
    }
    try {
      await fs.delete(temporary);
    } catch (cleanupError) {
      if (!(cleanupError instanceof vscode.FileSystemError && cleanupError.code === "FileNotFound")) {
        message += `\nCould not remove temporary output: ${temporary.path}`;
      }
    }
    throw new Error(message);
  }
}
