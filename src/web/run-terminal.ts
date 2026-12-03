import * as vscode from "vscode";
import type { TerminalIO } from "./terminal-io";
import type { Result } from "./worker";

export function showRunTerminal(
  name: string,
  run: (signal: AbortSignal, io: TerminalIO) => Promise<Result>,
  controller = new AbortController(),
): Promise<void> {
  const output = new vscode.EventEmitter<string>();
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  let started = false;
  const write = (text: string) => { if (text) output.fire(text.replace(/\r?\n/g, "\r\n")); };
  let running = true;
  let line = "";
  let eof = false;
  let closed = false;
  const queued: string[] = [];
  let pending: ((line: string | null) => void) | undefined;
  const submit = (value: string | null) => {
    if (value === null) eof = true;
    const resolve = pending;
    pending = undefined;
    if (resolve) resolve(value);
    else if (value !== null) queued.push(value);
  };
  const io: TerminalIO = {
    write,
    async readLine() {
      const next = queued.shift();
      if (next !== undefined) return next;
      if (eof || controller.signal.aborted) return null;
      return new Promise((resolve) => { pending = resolve; });
    },
  };
  const terminal = vscode.window.createTerminal({
    name: "Like-C",
    pty: {
      onDidWrite: output.event,
      async open() {
        if (closed) return;
        started = true;
        write(`Running ${name}\n`);
        try {
          const result = await run(controller.signal, io);
          if (closed) return;
          if (controller.signal.aborted) {
            write("\nInterrupted.\n");
            return;
          }
          write(result.stdout);
          write(result.stderr);
          write(`\nExit code: ${result.exitCode}\n`);
        } finally {
          running = false;
          submit(null);
          finish();
        }
      },
      handleInput(data: string) {
        if (!running || closed) return;
        if (data === "\x03") {
          controller.abort();
          submit(null);
          return;
        }
        if (eof || data.startsWith("\x1b")) return;
        for (const key of data.replace(/\r\n/g, "\n")) {
          if (key === "\r" || key === "\n") {
            const submitted = line + "\n";
            line = "";
            write("\n");
            submit(submitted);
          } else if (key === "\x04") {
            if (line) {
              const submitted = line;
              line = "";
              submit(submitted);
            } else {
              submit(null);
              return;
            }
          } else if (key === "\x7f" && line) {
            line = Array.from(line).slice(0, -1).join("");
            write("\b \b");
          } else if (key >= " " && key !== "\x7f") {
            line += key;
            write(key);
          }
        }
      },
      close() {
        closed = true;
        controller.abort();
        submit(null);
        output.dispose();
        if (!started) finish();
      },
    },
  });
  terminal.show(false);
  return finished;
}
