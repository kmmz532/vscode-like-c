import * as vscode from "vscode";
import { createYoWaspCompiler } from "../yowasp";
import { createWorker, request, type Result } from "../worker";

// 入力が空のWashプロンプト。行の書き直しでは「$ 」の後に入力中の文字が続くため区別できる。
const emptyPrompt = /\$ (?:\r\x1b\[\d+C)?$/;

export async function runStandalone(): Promise<void> {
  if (vscode.extensions.getExtension("kmmz1127.vscode-wash")) {
    throw new Error("The standalone test must run without Wash.");
  }
  const likeC = vscode.extensions.getExtension("kmmz1127.vscode-like-c");
  if (!likeC) throw new Error("Like-C was not loaded.");
  await likeC.activate();
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) throw new Error("The test needs a mounted workspace.");
  const prefix = `likec-standalone-${Date.now()}`;
  const c = vscode.Uri.joinPath(folder.uri, `${prefix}.c`);
  const cpp = vscode.Uri.joinPath(folder.uri, `${prefix}.cpp`);
  const loop = vscode.Uri.joinPath(folder.uri, `${prefix}-loop.c`);
  const encode = (source: string) => new TextEncoder().encode(source);
  try {
    await vscode.workspace.fs.writeFile(c, encode('#include <stdio.h>\nint main(void) { puts("Standalone C"); return 0; }'));
    await checkEditorRun(c, "Standalone C");
    await vscode.workspace.fs.writeFile(cpp, encode([
      "#include <cstdio>",
      'int main() { int number; std::printf("Number: "); std::fflush(stdout);',
      'if (std::scanf("%d", &number) != 1) return 1; std::printf("C++: %d\\n", number); }',
    ].join("\n")));
    await checkEditorRun(cpp, "C++: 53");
    await vscode.workspace.fs.writeFile(loop, encode(
      '#include <stdio.h>\nint main(void) { puts("Loop started"); fflush(stdout); for (;;) {} }',
    ));
    await checkEditorStop(loop, "Loop started");
    console.log("LIKE_C_STANDALONE_OK");
  } finally {
    await Promise.allSettled([c, cpp, loop].map((file) => vscode.workspace.fs.delete(file)));
  }
}

export async function run(): Promise<void> {
  const likeC = vscode.extensions.all.find((extension) => extension.packageJSON.name === "vscode-like-c");
  if (!likeC) throw new Error("Like-C was not loaded.");
  await likeC.activate();
  const wash = vscode.extensions.getExtension<{ registerAlias?: unknown }>("kmmz1127.vscode-wash");
  if (!(await wash?.activate())?.registerAlias) throw new Error("Wash alias registration API was not loaded.");

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) throw new Error("The test needs a mounted workspace.");
  const unavailableCompiler = createYoWaspCompiler(async (asset) => {
    if (asset === "llvm-resources.tar") throw new Error("Missing archive");
    return new Uint8Array();
  });
  try {
    await unavailableCompiler.build({ sources: [{ path: "main.c", language: "c", contents: new Uint8Array() }], files: {}, includeDirectories: [] });
    throw new Error("Compilation unexpectedly loaded the missing compiler asset.");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("Could not load Like-C compiler asset 'llvm-resources.tar'")) {
      throw error;
    }
  } finally {
    unavailableCompiler.dispose();
  }
  const name = `likec-test-${Date.now()}.c`;
  const file = vscode.Uri.joinPath(folder.uri, name);
  const outputName = name.replace(/\.c$/, ".wasm");
  const artifact = vscode.Uri.joinPath(folder.uri, outputName);
  const invalidName = name.replace(/\.c$/, "-invalid.c");
  const invalidFile = vscode.Uri.joinPath(folder.uri, invalidName);
  const missingOutput = invalidName.replace(/\.c$/, ".wasm");
  const projectName = name.replace(/\.c$/, "-project");
  const projectDir = vscode.Uri.joinPath(folder.uri, projectName);
  const emptyName = name.replace(/\.c$/, "-empty.txt");
  const emptyFile = vscode.Uri.joinPath(folder.uri, emptyName);
  const loopFile = vscode.Uri.joinPath(folder.uri, name.replace(/\.c$/, "-loop.c"));
  await vscode.workspace.fs.writeFile(file, new TextEncoder().encode([
    "#include <stdio.h>",
    "#if __STDC_VERSION__ != 201112L || !defined(__OPTIMIZE__)",
    '#error "The C standard and optimization settings were not applied."',
    "#endif",
    "int main(int argc, char **argv) {",
    "  if (argc == 1) {",
    '    int first, second;',
    '    printf("First: "); fflush(stdout);',
    '    if (scanf("%d", &first) != 1) return 2;',
    '    printf("Second: "); fflush(stdout);',
    '    if (scanf("%d", &second) != 1) return 3;',
    '    printf("Editor: %d\\n", first + second);',
    '    return scanf("%d", &first) == EOF ? 0 : 4;',
    "  }",
    "  int value;",
    "  if (argc != 2 || scanf(\"%d\", &value) != 1) return 1;",
    '  printf("%s: %d\\n", argv[1], value);',
    "  return 0;",
    "}",
  ].join("\n")));
  const cppName = name.replace(/\.c$/, ".cpp");
  const cppFile = vscode.Uri.joinPath(folder.uri, cppName);
  const cppOutputName = cppName.replace(/\.cpp$/, "-cpp.wasm");
  const cppArtifact = vscode.Uri.joinPath(folder.uri, cppOutputName);
  let terminal: vscode.Terminal | undefined;
  let terminalListener: vscode.Disposable | undefined;
  let outputListener: vscode.Disposable | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let output = "";
  let originalArtifact: Promise<Uint8Array> | undefined;
  const config = vscode.workspace.getConfiguration("likec", file);
  const settings = { cStandard: "c11", cppStandard: "c++20", optimization: "1", warnings: "extra", warningsAsErrors: true, debugInfo: true };
  const previous = Object.keys(settings).map((key) => [key, config.inspect(key)?.globalValue] as const);
  try {
    for (const [key, value] of Object.entries(settings)) {
      await config.update(key, value, vscode.ConfigurationTarget.Global);
    }
    await vscode.workspace.fs.writeFile(cppFile, new TextEncoder().encode([
      "#include <iostream>",
      "#if __cplusplus != 202002L || !defined(__OPTIMIZE__)",
      '#error "The C++ standard and optimization settings were not applied."',
      "#endif",
      "int main() {",
      "  int value;",
      '  std::cout << "Number: ";',
      "  if (!(std::cin >> value)) return 1;",
      '  std::cout << "C++: " << value << std::endl;',
      "}",
    ].join("\n")));
    await vscode.workspace.fs.writeFile(invalidFile, new TextEncoder().encode("int main(void) { invalid_identifier; }"));
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(projectDir, "src"));
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(projectDir, "include", "nested"));
    const encode = (value: string) => new TextEncoder().encode(value);
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(projectDir, "src", "main.c"), encode('#include "answer.h"\nint answer(void); int main(void) { return answer() != ANSWER; }'));
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(projectDir, "src", "helper.cpp"), encode('extern "C" int answer(void) { return 42; }'));
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(projectDir, "include", "answer.h"), encode('#include "nested/value.h"\n#define ANSWER VALUE\n'));
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(projectDir, "include", "nested", "value.h"), encode("#define VALUE 42\n"));
    // vscode-washのmakeから、cc・g++の別名でC/C++の分割コンパイルとリンクを行う。
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(projectDir, "Makefile"), encode(
      "CFLAGS = -Iinclude\nOBJS = src/main.o src/helper.o\n\nmade.wasm: $(OBJS)\n\t$(CXX) $^ -o $@\n",
    ));
    // 1ファイルの実行でも、同じフォルダー以下のヘッダーを読み込む。
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(projectDir, "single", "lib"));
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(projectDir, "single", "main.c"), encode('#include <stdio.h>\n#include "greet.h"\n#include "lib/value.hpp"\nint main(void) { printf("%s: %d\\n", GREETING, VALUE); return 0; }'));
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(projectDir, "single", "greet.h"), encode('#define GREETING "Header"\n'));
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(projectDir, "single", "lib", "value.hpp"), encode("#define VALUE 7\n"));
    await vscode.workspace.fs.writeFile(emptyFile, new Uint8Array());
    await vscode.workspace.fs.writeFile(loopFile, new TextEncoder().encode(
      '#include <stdio.h>\nint main(void) { puts("Loop started"); fflush(stdout); for (;;) {} }'
    ));
    const executed = new Promise<void>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error(`Like-C did not print the expected output: ${output}`)), 75_000);
      terminalListener = vscode.window.onDidOpenTerminal((candidate) => {
        if (candidate.name !== "Wash") return;
        terminal = candidate;
        terminalListener?.dispose();
        const pty = (candidate.creationOptions as vscode.ExtensionTerminalOptions).pty;
        const steps: Array<{ command: string; expected: string; input?: Array<[string, string]> }> = [
          { command: `echo 50 | likec ${name} Hello`, expected: "Hello: 50\r\n" },
          { command: `echo 51 | likec ${name} Hello`, expected: "Hello: 51\r\n" },
          { command: `likec build ${name} -o ${outputName}`, expected: `Wrote ${outputName}\r\n` },
          { command: `likec build ${invalidName} -o ${outputName}; echo BUILD:$?`, expected: "error:" },
          { command: `likec build ${invalidName} -o ${missingOutput}`, expected: "error:" },
          // gccと同様に、成功したビルドは既存の出力を上書きする。
          { command: `likec build ${name} -o ${outputName}`, expected: `Wrote ${outputName}\r\n` },
          { command: "likec bu\t--help", expected: "Usage: likec build" },
          { command: "cc --version", expected: "YoWASP Clang/LLD, wasm32-wasi" },
          { command: "echo build-check", expected: "\r\nbuild-check\r\n" },
          { command: `echo 54 | likec run ${outputName} Saved`, expected: "Saved: 54\r\n" },
          { command: `likec run ${outputName}`, expected: "Editor: 52\r\n", input: [["First: ", "20\r"], ["Second: ", "32\r"], ["Editor: 52\r\n", "\x04"]] },
          { command: `printf '' | likec run ${outputName} Saved; echo EXIT:$?`, expected: "\r\nEXIT:1\r\n" },
          { command: `likec ${cppName}`, expected: "C++: 53\r\n", input: [["Number: ", "53\r"]] },
          { command: `likec build ${cppName} -o ${cppOutputName}`, expected: `Wrote ${cppOutputName}\r\n` },
          { command: `likec ${name}`, expected: "Editor: 52\r\n", input: [["First: ", "20\r"], ["Second: ", "32\r"], ["Editor: 52\r\n", "\x04"]] },
          { command: `printf '' | likec ${name} Hello; echo EOF:$?`, expected: "\r\nEOF:1\r\n" },
          { command: `likec ${name} Hello < ${emptyName}; echo EOF:$?`, expected: "\r\nEOF:1\r\n" },
          { command: `likec ${name}`, expected: "execution aborted", input: [["First: ", "\x03"]] },
          { command: "echo shell-ready", expected: "\r\nshell-ready\r\n" },
          { command: `likec build ${projectName}/src/main.c ${projectName}/src/helper.cpp -I ${projectName}/include -o ${projectName}/app.wasm`, expected: `Wrote ${projectName}/app.wasm\r\n` },
          { command: `likec run ${projectName}/app.wasm; echo PROJECT:$?`, expected: "\r\nPROJECT:0\r\n" },
          { command: `likec ${projectName}/single/main.c`, expected: "Header: 7\r\n" },
          { command: `likec cc -c ${projectName}/src/main.c -I${projectName}/include -o ${projectName}/main.o`, expected: "Wrote " },
          { command: `likec cc -c ${projectName}/src/helper.cpp -o ${projectName}/helper.o`, expected: "Wrote " },
          { command: `likec cc --driver=c++ ${projectName}/main.o ${projectName}/helper.o -o ${projectName}/linked.wasm`, expected: "Wrote " },
          { command: `likec run ${projectName}/linked.wasm; echo LINK:$?`, expected: "\r\nLINK:0\r\n" },
          { command: "gcc --version", expected: "YoWASP Clang/LLD, wasm32-wasi" },
          { command: `gcc -Wall -O2 -std=c11 ${projectName}/single/main.c -o ${projectName}/single/app.wasm -lm && likec run ${projectName}/single/app.wasm`, expected: "Header: 7\r\n" },
          { command: `cd ${projectName}/single && gcc main.c && likec run a.out.wasm; cd /workspace`, expected: "Header: 7\r\n" },
          { command: `gcc ${projectName}/src/main.c ${projectName}/helper.o -I ${projectName}/include -o ${projectName}/mixed.wasm && likec run ${projectName}/mixed.wasm; echo MIXED:$?`, expected: "\r\nMIXED:0\r\n" },
          { command: `g++ -c ${projectName}/src/helper.cpp -o ${projectName}/gxx.o && g++ ${projectName}/src/main.c ${projectName}/gxx.o -I ${projectName}/include -o ${projectName}/gxx.wasm && likec run ${projectName}/gxx.wasm; echo GXX:$?`, expected: "\r\nGXX:0\r\n" },
          { command: `cd ${projectName} && make && likec run made.wasm; echo MAKE:$?; cd /workspace`, expected: "\r\nMAKE:0\r\n" },
          { command: `make -C ${projectName}`, expected: "make: 'made.wasm' is up to date.\r\n" },
          { command: "unalias gcc; gcc --version", expected: "gcc: command not found" },
        ];
        let step = -1;
        let sent = 0;
        let received = "";
        outputListener = pty.onDidWrite((data) => {
          output += data;
          received += data;
          const input = steps[step]?.input?.[sent];
          if (input && received.includes(input[0])) {
            sent++;
            pty.handleInput?.(input[1]);
          }
          if (!emptyPrompt.test(data) || step >= steps.length) return;
          if (step >= 0 && !received.includes(steps[step].expected)) {
            reject(new Error(`Like-C execution failed: ${output}`));
            return;
          }
          step++;
          if (step === steps.length) {
            resolve();
            return;
          }
          received = "";
          sent = 0;
          const send = () => {
            pty.handleInput?.(steps[step].command);
            pty.handleInput?.("\r");
          };
          if (step === 3) {
            const snapshot = Promise.resolve(vscode.workspace.fs.readFile(artifact));
            originalArtifact = snapshot;
            void snapshot.then(send, reject);
          } else {
            send();
          }
        });
      });
    });
    await Promise.all([executed, vscode.commands.executeCommand("wash.openTerminal")]);
    await checkDisabledAlias();
    if (!output.includes("BUILD:1")) throw new Error("Failed build returned success.");
    const before = await originalArtifact;
    const after = await vscode.workspace.fs.readFile(artifact);
    if (!before || after.length !== before.length || after.some((byte, index) => byte !== before[index])) {
      throw new Error("A failed build changed the existing output.");
    }
    const runnerScript = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(likeC.extensionUri, "dist/web/runner.js"));
    const disableJspi = new TextEncoder().encode("WebAssembly.Suspending = WebAssembly.promising = undefined;\n");
    const script = new Uint8Array(disableJspi.length + runnerScript.length);
    script.set(disableJspi);
    script.set(runnerScript, disableJspi.length);
    const noJspi = createWorker(script);
    try {
      const interactive = await request<Result | { type: string }>(noJspi.worker, { wasm: after, argv: [name, "Fallback"], stdin: "", interactive: true });
      if (!("exitCode" in interactive) || interactive.exitCode === 0 || !interactive.stderr.includes("Pipe or redirect input")) {
        throw new Error(`Missing JSPI fallback guidance: ${JSON.stringify(interactive)}`);
      }
      const redirected = await request<Result>(noJspi.worker, { wasm: after, argv: [name, "Fallback"], stdin: "57\n" });
      if (redirected.exitCode !== 0 || redirected.stdout !== "Fallback: 57\n") {
        throw new Error(`WASI input with JSPI disabled failed: ${JSON.stringify(redirected)}`);
      }
    } finally {
      noJspi.dispose();
    }
    const entries = await vscode.workspace.fs.readDirectory(folder.uri);
    if (entries.some(([entry]) => entry === missingOutput || /^\.likec-.*\.tmp$/.test(entry))) {
      throw new Error("A failed build left an output file.");
    }
    if (output.split("Editor: 52").length !== 3) throw new Error("Build executed the program or saved WASM output was incorrect.");
    for (const outputFile of [artifact, cppArtifact]) {
      const wasm = await WebAssembly.compile(Uint8Array.from(await vscode.workspace.fs.readFile(outputFile)));
      if (!WebAssembly.Module.exports(wasm).some((item) => item.name === "_start")) {
        throw new Error(`Build did not save a WASI executable: ${outputFile.path}`);
      }
      if (WebAssembly.Module.customSections(wasm, ".debug_info").length === 0) {
        throw new Error(`Debug information was not saved: ${outputFile.path}`);
      }
    }
    await checkEditorStop(file, "Running ");
    await checkEditorStop(loopFile, "Loop started");
    await checkEditorStop(file, "First: ");
    await checkEditorRun(file, "Editor: 52");
    await checkEditorRun(cppFile, "C++: 53");
    await checkTerminalReuse(vscode.Uri.joinPath(projectDir, "single", "main.c"));
    const main = vscode.Uri.joinPath(projectDir, "src", "main.c");
    const header = vscode.Uri.joinPath(projectDir, "include", "nested", "value.h");
    const projectSetting = config.inspect("project")?.workspaceValue;
    const changeDocument = async (uri: vscode.Uri, text: string) => {
      const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
      if (!await editor.edit((edits) => edits.replace(new vscode.Range(0, 0, editor.document.lineCount, 0), text))) {
        throw new Error(`Could not edit ${uri.path}.`);
      }
      return editor.document;
    };
    const dirtyDocuments: vscode.TextDocument[] = [];
    try {
      await config.update("project", {
        sources: [`${projectName}/src/main.c`, `${projectName}/src/helper.cpp`],
        includeDirectories: [`${projectName}/include`],
        args: ["Project"],
      }, vscode.ConfigurationTarget.Workspace);
      dirtyDocuments.push(await changeDocument(header, '#include "missing.h"\n#define VALUE 42\n'));
      dirtyDocuments.push(await changeDocument(main,
        '#include <stdio.h>\n#include "answer.h"\nint answer(void); int main(int argc, char **argv) { if (argc != 2 || answer() + 1 != ANSWER) return 1; puts(argv[1]); return 0; }'));
      await checkEditorRun(main, "'missing.h' file not found", undefined, 1);
      const problem = vscode.languages.getDiagnostics(header).find((item) => item.source === "Like-C");
      if (!problem || problem.range.start.line !== 0 || problem.range.start.character !== 9) {
        throw new Error(`Missing or incorrect header diagnostic: ${JSON.stringify(problem)}`);
      }
      await changeDocument(header, "#define VALUE 43\n");
      await checkEditorRun(main, "Project");
      if (vscode.languages.getDiagnostics(header).some((item) => item.source === "Like-C")) {
        throw new Error("Rebuilding did not clear the header diagnostic.");
      }
    } finally {
      await config.update("project", projectSetting, vscode.ConfigurationTarget.Workspace);
      for (const doc of dirtyDocuments) {
        await vscode.window.showTextDocument(doc);
        await vscode.commands.executeCommand("workbench.action.files.revert");
      }
    }
    if (!terminal) throw new Error("Wash terminal was not opened.");
    const washPty = (terminal.creationOptions as vscode.ExtensionTerminalOptions).pty;
    await checkEditorRun(file, "Editor: 52", () => {
      washPty.handleInput?.(`likec --interactive ${name}`);
      washPty.handleInput?.("\r");
    });
    const legacyCompiler = createYoWaspCompiler((name) =>
      vscode.workspace.fs.readFile(vscode.Uri.joinPath(likeC.extensionUri, "dist/web", name))
    );
    try {
      const legacy = await legacyCompiler.build({
        sources: [{
          path: "main.c",
          contents: new TextEncoder().encode("#if __STDC_VERSION__ != 201710L\n#error Expected default GNU17\n#endif\nint main(void) { return 0; }"),
          language: "c",
        }],
        files: {},
        includeDirectories: [],
      });
      if ("exitCode" in legacy || !WebAssembly.validate(legacy.wasm)) {
        throw new Error(`Compiler request without options failed: ${legacy.diagnostics}`);
      }
    } finally {
      legacyCompiler.dispose();
    }
    const projectCompiler = createYoWaspCompiler((name) =>
      vscode.workspace.fs.readFile(vscode.Uri.joinPath(likeC.extensionUri, "dist/web", name))
    );
    try {
      const encode = (value: string) => new TextEncoder().encode(value);
      const project = await projectCompiler.build({
        sources: [
          { path: "src/main.c", language: "c", contents: encode('#include "answer.h"\nint answer(void); int main(void) { return answer() != ANSWER; }') },
          { path: "src/helper.cpp", language: "cpp", contents: encode('extern "C" int answer(void) { return 42; }') },
        ],
        files: { "include/answer.h": encode('#include "nested/value.h"\n#define ANSWER VALUE\n'), "include/nested/value.h": encode("#define VALUE 42\n") },
        includeDirectories: ["include"],
      });
      if ("exitCode" in project || !WebAssembly.validate(project.wasm)) {
        throw new Error(`Mixed C/C++ build failed: ${project.diagnostics}`);
      }
      for (const language of ["c", "cpp"] as const) {
        const result = await projectCompiler.build({
          sources: [
            { path: `main.${language}`, language, contents: encode('int answer(void); int main(void) { return answer() != 42; }') },
            { path: `helper.${language}`, language, contents: encode("int answer(void) { return 42; }") },
          ],
          files: {},
          includeDirectories: [],
        });
        if ("exitCode" in result || !WebAssembly.validate(result.wasm)) {
          throw new Error(`Multi-source ${language} build failed: ${result.diagnostics}`);
        }
      }
    } finally {
      projectCompiler.dispose();
    }
    console.log("LIKE_C_WEB_OK");
  } finally {
    clearTimeout(timeout);
    terminalListener?.dispose();
    outputListener?.dispose();
    terminal?.dispose();
    for (const [key, value] of previous) {
      await config.update(key, value, vscode.ConfigurationTarget.Global);
    }
    await vscode.workspace.fs.delete(projectDir, { recursive: true });
    for (const fixture of [file, artifact, cppFile, cppArtifact, emptyFile, loopFile, invalidFile]) {
      try {
        await vscode.workspace.fs.delete(fixture);
      } catch (error) {
        if (!(error instanceof vscode.FileSystemError) || error.code !== "FileNotFound") throw error;
      }
    }
  }
}

async function checkDisabledAlias(): Promise<void> {
  const config = vscode.workspace.getConfiguration("likec");
  const previous = config.inspect("gccAlias")?.globalValue;
  let terminal: vscode.Terminal | undefined;
  let opened: vscode.Disposable | undefined;
  let listener: vscode.Disposable | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await config.update("gccAlias", false, vscode.ConfigurationTarget.Global);
    const result = new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Could not verify the disabled gcc alias.")), 10_000);
      opened = vscode.window.onDidOpenTerminal((candidate) => {
        if (candidate.name !== "Wash") return;
        terminal = candidate;
        opened?.dispose();
        const pty = (candidate.creationOptions as vscode.ExtensionTerminalOptions).pty;
        let submitted = false;
        listener = pty.onDidWrite((text) => {
          if (!submitted && emptyPrompt.test(text)) {
            submitted = true;
            pty.handleInput?.("gcc --version");
            pty.handleInput?.("\r");
          }
          if (text.includes("gcc: command not found")) resolve();
          if (text.includes("YoWASP Clang/LLD")) reject(new Error("Wash registered gcc with likec.gccAlias disabled."));
        });
      });
    });
    await Promise.all([result, vscode.commands.executeCommand("wash.openTerminal")]);
  } finally {
    clearTimeout(timer);
    opened?.dispose();
    listener?.dispose();
    terminal?.dispose();
    await config.update("gccAlias", previous, vscode.ConfigurationTarget.Global);
  }
}

async function checkEditorRun(
  file: vscode.Uri,
  expected: string,
  launch = (): Thenable<unknown> | void => vscode.commands.executeCommand("likec.runActiveFile"),
  exitCode = 0,
): Promise<void> {
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
  let terminal: vscode.Terminal | undefined;
  let terminalListener: vscode.Disposable | undefined;
  let outputListener: vscode.Disposable | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let output = "";
  try {
    const executed = new Promise<void>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error(`Editor run timed out: ${output}`)), 75_000);
      terminalListener = vscode.window.onDidOpenTerminal((candidate) => {
        if (candidate.name !== "Like-C") return;
        terminal = candidate;
        terminalListener?.dispose();
        const pty = (candidate.creationOptions as vscode.ExtensionTerminalOptions).pty;
        let inputStep = 0;
        outputListener = pty.onDidWrite((data) => {
          output += data;
          if (expected === "Editor: 52") {
            const inputs = ["First: ", "Second: ", "Editor: 52\r\n"];
            const values = ["20\r", "32\r", "\x04"];
            if (inputStep < inputs.length && output.includes(inputs[inputStep])) {
              pty.handleInput?.(values[inputStep++]);
            }
          }
          if (expected === "C++: 53" && inputStep === 0 && output.includes("Number: ")) {
            inputStep++;
            pty.handleInput?.("53\r");
          }
          if (!data.includes("Exit code:")) return;
          if (output.includes(expected + "\r\n") && data.includes(`Exit code: ${exitCode}\r\n`)) resolve();
          else reject(new Error(`Editor run failed: ${output}`));
        });
      });
    });
    await Promise.all([executed, launch()]);
  } finally {
    clearTimeout(timeout);
    terminalListener?.dispose();
    outputListener?.dispose();
    terminal?.dispose();
  }
}

/** 実行が終わった後の▶は同じターミナルを使い回し、前回の出力を消してから実行する。 */
async function checkTerminalReuse(file: vscode.Uri): Promise<void> {
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
  const terminals: vscode.Terminal[] = [];
  let output = "";
  let finished: (() => void) | undefined;
  const listeners: vscode.Disposable[] = [];
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const waitForExit = () => new Promise<void>((resolve, reject) => {
    finished = resolve;
    timeout = setTimeout(() => reject(new Error(`Reused run timed out: ${output}`)), 75_000);
  });
  try {
    listeners.push(vscode.window.onDidOpenTerminal((candidate) => {
      if (!candidate.name.startsWith("Like-C")) return;
      terminals.push(candidate);
      const pty = (candidate.creationOptions as vscode.ExtensionTerminalOptions).pty;
      listeners.push(pty.onDidWrite((data) => {
        output += data;
        if (data.includes("Exit code: 0")) finished?.();
      }));
    }));
    for (let run = 0; run < 2; run++) {
      const exited = waitForExit();
      await vscode.commands.executeCommand("likec.runActiveFile");
      await exited;
      clearTimeout(timeout);
    }
    if (terminals.length !== 1) throw new Error(`Expected one reused Like-C terminal, got ${terminals.length}.`);
    if (!output.includes("\x1b[2J") || output.split("Header: 7").length !== 3) {
      throw new Error(`Reused terminal did not clear and rerun: ${JSON.stringify(output)}`);
    }
  } finally {
    clearTimeout(timeout);
    for (const listener of listeners) listener.dispose();
    for (const terminal of terminals) terminal.dispose();
  }
}

async function checkEditorStop(file: vscode.Uri, when: string): Promise<void> {
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
  let terminal: vscode.Terminal | undefined;
  let opened: vscode.Disposable | undefined;
  let listener: vscode.Disposable | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let output = "";
  let stopping = false;
  try {
    const stopped = new Promise<void>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error(`Editor stop timed out: ${output}`)), 75_000);
      opened = vscode.window.onDidOpenTerminal((candidate) => {
        if (candidate.name !== "Like-C") return;
        if (terminal) {
          candidate.dispose();
          reject(new Error("Like-C opened a duplicate run."));
          return;
        }
        terminal = candidate;
        const pty = (candidate.creationOptions as vscode.ExtensionTerminalOptions).pty;
        listener = pty.onDidWrite((chunk) => {
          output += chunk;
          if (!stopping && output.includes(when)) {
            stopping = true;
            void vscode.commands.executeCommand("likec.stopRun").then(undefined, reject);
          }
          if (output.includes("Interrupted.")) resolve();
          else if (output.includes("Exit code:")) reject(new Error(`Run finished instead of stopping: ${output}`));
        });
      });
    });
    await Promise.all([stopped, vscode.commands.executeCommand("likec.runActiveFile")]);
  } finally {
    clearTimeout(timeout);
    opened?.dispose();
    listener?.dispose();
    terminal?.dispose();
  }
}
