export interface Result {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface WorkerHandle {
  worker: Worker;
  dispose(): void;
}

export function createWorker(source: Uint8Array): WorkerHandle {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(source)], { type: "text/javascript" }));
  try {
    const worker = new Worker(url);
    return {
      worker,
      dispose() {
        worker.terminate();
        URL.revokeObjectURL(url);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export async function request<T>(worker: Worker, input: object, signal?: AbortSignal, transfer: Transferable[] = []): Promise<T> {
  signal?.throwIfAborted();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      abort = () => reject(signal?.reason ?? new Error("Interrupted."));
      signal?.addEventListener("abort", abort, { once: true });
      timeout = setTimeout(() => reject(new Error("Compilation or execution timed out.")), 60_000);
      worker.onmessage = ({ data }: MessageEvent<T>) => resolve(data);
      worker.onmessageerror = () => reject(new Error("Could not read the worker response."));
      worker.onerror = (event) => reject(new Error(event.message || "Could not start the worker."));
      worker.postMessage(input, transfer);
    });
  } finally {
    if (abort) signal?.removeEventListener("abort", abort);
    clearTimeout(timeout);
    worker.onmessage = null;
    worker.onmessageerror = null;
    worker.onerror = null;
  }
}
