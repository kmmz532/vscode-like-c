import * as vscode from "vscode";

export async function run(): Promise<void> {
  const likeC = vscode.extensions.all.find((extension) =>
    extension.packageJSON.name === "vscode-like-c"
  );
  if (!likeC) throw new Error("Like-C was not loaded.");
  await likeC.activate();

  const opened = new Promise<vscode.Terminal>((resolve, reject) => {
    const timeout = setTimeout(() => {
      listener.dispose();
      reject(new Error("Wash did not open a terminal."));
    }, 5000);
    const listener = vscode.window.onDidOpenTerminal((terminal) => {
      if (terminal.name !== "Wash") return;
      clearTimeout(timeout);
      listener.dispose();
      resolve(terminal);
    });
  });
  const [terminal] = await Promise.all([opened, vscode.commands.executeCommand("wash.openTerminal")]);
  terminal.dispose();
}
