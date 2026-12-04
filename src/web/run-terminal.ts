import * as vscode from "vscode";
import type { TerminalIO } from "./terminal-io";
import { charWidth, splitKeys } from "./terminal-keys";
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
  const erase = (width: number) => {
    if (width > 0) write("\b".repeat(width) + " ".repeat(width) + "\b".repeat(width));
  };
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
        if (data.includes("\x03")) {
          controller.abort();
          submit(null);
          return;
        }
        for (const key of splitKeys(data)) {
          if (eof) return;
          if (key.startsWith("\x1b")) continue;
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
          } else if (key === "\x7f" || key === "\b") {
            const chars = Array.from(line);
            const removed = chars.pop();
            line = chars.join("");
            if (removed) erase(charWidth(removed));
          } else if (key === "\x15") {
            erase(Array.from(line).reduce((width, char) => width + charWidth(char), 0));
            line = "";
          } else if (key >= " ") {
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
