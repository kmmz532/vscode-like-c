import * as vscode from "vscode";

interface WashApi {
  registerCommand(command: {
    name: string;
    run(args: string[]): Promise<{ stdout: string; stderr: string; exitCode: number }>;
  }): vscode.Disposable;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const wash = vscode.extensions.getExtension<WashApi>("kmmz532.vscode-wash");
  if (!wash) throw new Error("Like-C requires the Wash extension (kmmz532.vscode-wash).");

  const api = await wash.activate();
  context.subscriptions.push(api.registerCommand({
    name: "likec",
    async run(args) {
      return { stdout: `likec: not implemented yet (${args.join(" ")})\n`, stderr: "", exitCode: 1 };
    },
  }));
}
