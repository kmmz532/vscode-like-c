import * as vscode from "vscode";
import type { Result } from "./worker";

export function showRunTerminal(name: string, run: (signal: AbortSignal) => Promise<Result>): void {
  const output = new vscode.EventEmitter<string>();
  const controller = new AbortController();
  const write = (text: string) => output.fire(text.replace(/\r?\n/g, "\r\n"));
  let running = true;
  const terminal = vscode.window.createTerminal({
    name: "Like-C",
    pty: {
      onDidWrite: output.event,
      async open() {
        write(`Running ${name}\n`);
        try {
          const result = await run(controller.signal);
          if (controller.signal.aborted) {
            write("\nInterrupted.\n");
            return;
          }
          write(result.stdout);
          write(result.stderr);
          write(`\nExit code: ${result.exitCode}\n`);
        } finally {
          running = false;
        }
      },
      handleInput(data: string) {
        if (data === "\x03" && running) controller.abort();
      },
      close() {
        controller.abort();
        output.dispose();
      },
    },
  });
  terminal.show(true);
}
