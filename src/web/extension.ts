import * as vscode from "vscode";
import { createJustBashShell, type WashShell } from "../../wash/src";
import { WashPty } from "./wash-pty";
import { workspaceMounts } from "./workspace-fs";

export function activate(context: vscode.ExtensionContext) {
  const ptys = new WeakSet<vscode.Pseudoterminal>();
  const createTerminal = () => {
    const pty = new WashPty(createShell);
    ptys.add(pty);
    return new vscode.TerminalProfile({ name: "Wash", pty });
  };

  context.subscriptions.push(
    vscode.window.registerTerminalProfileProvider("likec.wash", { provideTerminalProfile: createTerminal }),
    // プロファイルから作成したターミナルはパネルが自動で表示されない場合があるため、明示的に表示する。
    vscode.window.onDidOpenTerminal((terminal) => {
      const options = terminal.creationOptions as vscode.ExtensionTerminalOptions;
      if (options.pty && ptys.has(options.pty)) terminal.show();
    }),
    vscode.commands.registerCommand("likec.openWash", () => {
      vscode.window.createTerminal(createTerminal().options).show();
    }),
  );
}

function createShell(): Promise<WashShell> {
  const mounts = workspaceMounts();
  return createJustBashShell({
    mounts,
    cwd: Object.keys(mounts).length > 0 ? "/workspace" : undefined,
    commands: [
      {
        name: "likec",
        async run(args) {
          return { stdout: `likec: not implemented yet (${args.join(" ")})\n`, stderr: "", exitCode: 1 };
        },
      },
    ],
  });
}

export function deactivate() {}
