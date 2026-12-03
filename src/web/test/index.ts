import * as vscode from "vscode";

export async function run(): Promise<void> {
  const likeC = vscode.extensions.all.find((extension) => extension.packageJSON.name === "vscode-like-c");
  if (!likeC) throw new Error("Like-C was not loaded.");
  await likeC.activate();

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) throw new Error("The test needs a mounted workspace.");
  const name = `likec-test-${Date.now()}.c`;
  const file = vscode.Uri.joinPath(folder.uri, name);
  await vscode.workspace.fs.writeFile(file, new TextEncoder().encode([
    "#include <stdio.h>",
    "int main(int argc, char **argv) {",
    "  int value;",
    "  if (argc != 2 || scanf(\"%d\", &value) != 1) return 1;",
    '  printf("%s: %d\\n", argv[1], value);',
    "  return 0;",
    "}",
  ].join("\n")));
  let terminal: vscode.Terminal | undefined;
  let terminalListener: vscode.Disposable | undefined;
  let outputListener: vscode.Disposable | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let output = "";
  try {
    const executed = new Promise<void>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error(`Like-C did not print the expected output: ${output}`)), 75_000);
      terminalListener = vscode.window.onDidOpenTerminal((candidate) => {
        if (candidate.name !== "Wash") return;
        terminal = candidate;
        terminalListener?.dispose();
        const pty = (candidate.creationOptions as vscode.ExtensionTerminalOptions).pty;
        const inputs = [50, 51];
        let completed = 0;
        let running = false;
        outputListener = pty.onDidWrite((data) => {
          output += data;
          if (running && data === `Hello: ${inputs[completed]}\r\n`) {
            completed++;
            running = false;
            if (completed === inputs.length) resolve();
          } else if (data.endsWith("$ ")) {
            if (running) {
              reject(new Error(`Like-C execution failed: ${output}`));
            } else if (completed < inputs.length) {
              running = true;
              pty.handleInput?.(`echo ${inputs[completed]} | likec ${name} Hello`);
              pty.handleInput?.("\r");
            }
          }
        });
      });
    });
    await Promise.all([executed, vscode.commands.executeCommand("wash.openTerminal")]);
    console.log("LIKE_C_WEB_OK");
  } finally {
    clearTimeout(timeout);
    terminalListener?.dispose();
    outputListener?.dispose();
    terminal?.dispose();
    await vscode.workspace.fs.delete(file);
  }
}
