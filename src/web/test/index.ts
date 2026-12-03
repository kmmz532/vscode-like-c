import * as vscode from "vscode";
import { createJustBashShell } from "../../../wash/src";

// VS Code for Webの拡張機能ホスト上で、Washのシェルが動くことを確認する。
export async function run(): Promise<void> {
  const shell = await createJustBashShell();
  const checks: [string, string][] = [
    ["echo hello | tr a-z A-Z", "HELLO\n"],
    ["mkdir -p /tmp/a && cd /tmp/a", ""],
    ["pwd", "/tmp/a\n"],
    ["printf 'b\na\n' | sort | head -1", "a\n"],
  ];
  for (const [line, expected] of checks) {
    const result = await shell.exec(line);
    if (result.stdout !== expected || result.exitCode !== 0) {
      throw new Error(`${line}: ${JSON.stringify(result)}`);
    }
  }
  await vscode.commands.executeCommand("likec.openWash");
  console.log("WASH_WEB_OK");
}
