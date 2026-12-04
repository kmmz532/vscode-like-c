import type { Result } from "./worker";

export interface TerminalIO {
  readLine(): Promise<string | null>;
  write(text: string): void;
}

export type RunnerMessage = Result | { type: "read" } | { type: "output"; text: string };

export async function runInteractive(worker: Worker, input: object, io: TerminalIO, signal: AbortSignal, timeLimit?: number): Promise<Result> {
  signal.throwIfAborted();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let interrupt: (() => void) | undefined;
  let finished = false;
  try {
    return await new Promise<Result>((resolve, reject) => {
      const watchExecution = () => {
        if (timeLimit) timeout = setTimeout(() => reject(new Error(`Timed out after ${timeLimit / 1000} seconds.`)), timeLimit);
      };
      interrupt = () => reject(signal.reason ?? new Error("Interrupted."));
      signal.addEventListener("abort", interrupt, { once: true });
      worker.onmessage = ({ data }: MessageEvent<RunnerMessage>) => {
        if (!("type" in data)) {
          resolve(data);
        } else if (data.type === "output") {
          io.write(data.text);
        } else {
          clearTimeout(timeout);
          void io.readLine().then((line) => {
            if (finished || signal.aborted) return;
            watchExecution();
            worker.postMessage({ line });
          }).catch(reject);
        }
      };
      worker.onmessageerror = () => reject(new Error("Could not read the runner response."));
      worker.onerror = (event) => reject(new Error(event.message || "Could not start the runner."));
      watchExecution();
      worker.postMessage({ ...input, interactive: true });
    });
  } finally {
    finished = true;
    clearTimeout(timeout);
    if (interrupt) signal.removeEventListener("abort", interrupt);
    worker.onmessage = null;
    worker.onmessageerror = null;
    worker.onerror = null;
  }
}
