import * as vscode from "vscode";
import type { TerminalIO } from "./terminal-io";
import { charWidth, splitKeys } from "./terminal-keys";
import type { Result } from "./worker";

type Run = (signal: AbortSignal, io: TerminalIO) => Promise<Result>;

/** 実行用ターミナル1つ分。実行が終わった後も残し、次の実行で使い回す。 */
class RunSession {
  private readonly output = new vscode.EventEmitter<string>();
  readonly terminal: vscode.Terminal;
  /** 最後に実行した対象。同じ対象を再実行するときに、このターミナルを選ぶ。 */
  key?: string;
  controller?: AbortController;
  finished: Promise<void> = Promise.resolve();
  closed = false;
  private readonly ready: Promise<void>;
  private used = false;
  private line = "";
  private eof = false;
  private queued: string[] = [];
  private pending?: (line: string | null) => void;
  private readonly io: TerminalIO = {
    write: (text) => this.write(text),
    readLine: async () => {
      const next = this.queued.shift();
      if (next !== undefined) return next;
      if (this.eof || this.controller?.signal.aborted !== false) return null;
      return new Promise((resolve) => { this.pending = resolve; });
    },
  };

  constructor(name: string, onClose: (session: RunSession) => void) {
    let opened!: () => void;
    this.ready = new Promise((resolve) => { opened = resolve; });
    this.terminal = vscode.window.createTerminal({
      name,
      pty: {
        onDidWrite: this.output.event,
        open: () => opened(),
        close: () => {
          this.closed = true;
          this.controller?.abort();
          this.submit(null);
          this.output.dispose();
          opened();
          onClose(this);
        },
        handleInput: (data: string) => this.input(data),
      },
    });
  }

  get running(): boolean {
    return this.controller !== undefined;
  }

  /** 前の実行が終わるのを待ってから実行する。 */
  start(name: string, run: Run, controller: AbortController, clear: boolean): Promise<void> {
    const previous = this.finished;
    this.controller = controller;
    this.finished = (async () => {
      await previous;
      await this.ready;
      if (this.closed) return;
      this.line = "";
      this.eof = false;
      this.queued = [];
      this.pending = undefined;
      try {
        if (this.used) this.write(clear ? "\x1b[2J\x1b[3J\x1b[H" : "\n");
        this.used = true;
        this.write(`Running ${name}\n`);
        const result = await run(controller.signal, this.io);
        if (this.closed) return;
        if (controller.signal.aborted) {
          this.write("\nInterrupted.\n");
          return;
        }
        this.write(result.stdout);
        this.write(result.stderr);
        this.write(`\nExit code: ${result.exitCode}\n`);
      } finally {
        if (this.controller === controller) this.controller = undefined;
        this.submit(null);
      }
    })();
    return this.finished;
  }

  private write(text: string): void {
    if (text && !this.closed) this.output.fire(text.replace(/\r?\n/g, "\r\n"));
  }

  private erase(width: number): void {
    if (width > 0) this.write("\b".repeat(width) + " ".repeat(width) + "\b".repeat(width));
  }

  private submit(value: string | null): void {
    if (value === null) this.eof = true;
    const resolve = this.pending;
    this.pending = undefined;
    if (resolve) resolve(value);
    else if (value !== null) this.queued.push(value);
  }

  private input(data: string): void {
    if (!this.controller || this.closed) return;
    if (data.includes("\x03")) {
      this.controller.abort();
      this.submit(null);
      return;
    }
    for (const key of splitKeys(data)) {
      if (this.eof) return;
      if (key.startsWith("\x1b")) continue;
      if (key === "\r" || key === "\n") {
        const submitted = this.line + "\n";
        this.line = "";
        this.write("\n");
        this.submit(submitted);
      } else if (key === "\x04") {
        if (!this.line) {
          this.submit(null);
          return;
        }
        const submitted = this.line;
        this.line = "";
        this.submit(submitted);
      } else if (key === "\x7f" || key === "\b") {
        const chars = Array.from(this.line);
        const removed = chars.pop();
        this.line = chars.join("");
        if (removed) this.erase(charWidth(removed));
      } else if (key === "\x15") {
        this.erase(Array.from(this.line).reduce((width, char) => width + charWidth(char), 0));
        this.line = "";
      } else if (key >= " ") {
        this.line += key;
        this.write(key);
      }
    }
  }
}

const sessions = new Set<RunSession>();

/**
 * 実行用ターミナルでプログラムを実行する。
 * 同じ対象（key）の実行中なら止めて再実行する。`likec.runTerminal` が `shared` なら空いているターミナルを使い回し、
 * すべて実行中のときだけ新しく作る。`perFile` なら対象ごとに専用のターミナルを使う。
 */
export function showRunTerminal(name: string, run: Run, controller = new AbortController(), key = name): Promise<void> {
  const configuration = vscode.workspace.getConfiguration("likec");
  const perFile = configuration.get<string>("runTerminal", "shared") === "perFile";
  const clear = configuration.get<boolean>("clearPreviousOutput", true);
  const preserveFocus = configuration.get<boolean>("preserveFocus", false);

  const open = [...sessions].filter((session) => !session.closed);
  const same = open.find((session) => session.key === key);
  let session = same?.running || perFile ? same : same ?? open.find((session) => !session.running);
  same?.controller?.abort();
  if (!session) {
    session = new RunSession(perFile ? `Like-C: ${name}` : "Like-C", (closed) => sessions.delete(closed));
    sessions.add(session);
  }
  session.key = key;
  const finished = session.start(name, run, controller, clear);
  session.terminal.show(preserveFocus);
  return finished;
}

/** 拡張機能の終了時に、実行中のプログラムを止める。 */
export function disposeRunTerminals(): void {
  for (const session of sessions) session.controller?.abort();
}
