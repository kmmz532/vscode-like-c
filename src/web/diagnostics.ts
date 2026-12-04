import * as vscode from "vscode";

const severity = {
  "fatal error": vscode.DiagnosticSeverity.Error,
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  note: vscode.DiagnosticSeverity.Information,
} as const;

export function buildDiagnostics(collection: vscode.DiagnosticCollection) {
  const builds = new Map<string, Map<string, vscode.Diagnostic[]>>();
  const pending = new Map<string, symbol>();

  return {
    start(scope: string, files: Map<string, vscode.Uri>, signal?: AbortSignal) {
      const token = Symbol();
      pending.set(scope, token);
      return {
        publish(output: string) {
          if (signal?.aborted || pending.get(scope) !== token) return;
          const current = new Map<string, vscode.Diagnostic[]>();
          for (const line of output.split(/\r?\n/)) {
            const match = /^(.*?):(\d+):(\d+): (fatal error|error|warning|note): (.*)$/.exec(line);
            if (!match) continue;
            const [, path, row, column, level, message] = match;
            const uri = files.get(path.replace(/^(?:\.\/|\/)/, ""));
            if (!uri || Number(row) < 1 || Number(column) < 1) continue;
            const position = new vscode.Position(Number(row) - 1, Number(column) - 1);
            const diagnostic = new vscode.Diagnostic(new vscode.Range(position, position), message, severity[level as keyof typeof severity]);
            diagnostic.source = "Like-C";
            const key = uri.toString();
            const list = current.get(key) ?? [];
            list.push(diagnostic);
            current.set(key, list);
          }
          const changed = new Set([...(builds.get(scope)?.keys() ?? []), ...current.keys()]);
          if (current.size) builds.set(scope, current);
          else builds.delete(scope);
          for (const key of changed) {
            const combined = [...builds.values()].flatMap((result) => result.get(key) ?? []);
            collection.set(vscode.Uri.parse(key), combined.length ? combined : undefined);
          }
        },
        dispose() {
          if (pending.get(scope) === token) pending.delete(scope);
        },
      };
    },
  };
}
