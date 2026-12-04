import type { WashFileSystem } from "../../vscode-wash/src/api";

/**
 * ビルドの成果物を保存する。同じフォルダーに一時ファイルを書いてから名前を変えるため、
 * 途中で失敗しても既存の出力ファイルは壊れない。gccと同様に、既存の出力は上書きする。
 * Washのファイルシステムを使うため、読み取り専用のマウントへの書き込みは拒否される。
 */
export async function saveArtifact(fs: WashFileSystem, path: string, contents: Uint8Array, signal?: AbortSignal): Promise<void> {
  const slash = path.lastIndexOf("/");
  const temporary = `${path.slice(0, slash + 1)}.likec-${crypto.randomUUID()}.tmp`;
  signal?.throwIfAborted();
  try {
    await fs.writeFile(temporary, contents);
    signal?.throwIfAborted();
    await fs.rename(temporary, path);
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    try {
      await fs.delete(temporary, { recursive: false });
    } catch (cleanupError) {
      if ((cleanupError as { code?: string }).code !== "ENOENT") {
        message += `\nCould not remove temporary output: ${temporary}`;
      }
    }
    throw new Error(message);
  }
}
