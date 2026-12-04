import type { CompilerOptions } from "./compiler";

export interface BuildArgs {
  /** コンパイルするソース。 */
  sources: string[];
  /** リンクするオブジェクト（`.o`）。 */
  objects: string[];
  include: string[];
  output: string;
  /** `-c`：1つのソースからオブジェクトを作る。 */
  emitObject?: true;
  /** `--driver=c++`：C++の標準ライブラリとリンクする。 */
  linkCpp?: true;
  /** `-std=`、`-O`、`-W`、`-g` で指定された、設定より優先するコンパイラオプション。 */
  options: Partial<CompilerOptions>;
}

const warningLevels = ["default", "all", "extra", "pedantic"] as const;

/**
 * `likec build` と `likec cc` の引数を解析する。使い方に合わないときは error を返し、
 * error が空文字列なら使い方を表示する。
 */
export function parseBuildArgs(args: string[], cc: boolean): BuildArgs | { error: string } {
  const inputs: string[] = [];
  const include: string[] = [];
  const options: Partial<CompilerOptions> = {};
  let output: string | undefined;
  let emitObject: true | undefined;
  let linkCpp: true | undefined;
  const raiseWarnings = (level: CompilerOptions["warnings"]) => {
    const current = warningLevels.indexOf(options.warnings ?? "default");
    if (warningLevels.indexOf(level) > current) options.warnings = level;
  };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "-I" || arg === "-o") {
      const value = args[++index];
      if (!value) return { error: "" };
      if (arg === "-I") include.push(value);
      else if (output === undefined) output = value;
      else return { error: "" };
    } else if (arg.startsWith("-I") && arg.length > 2) {
      include.push(arg.slice(2));
    } else if (cc && arg === "-c") {
      emitObject = true;
    } else if (cc && arg === "--driver=c++") {
      linkCpp = true;
    } else if (cc && arg.startsWith("-std=") && arg.length > 5) {
      options.standard = arg.slice(5);
    } else if (cc && /^-O[0-3sz]?$/.test(arg)) {
      options.optimization = arg.length === 2 ? "1" : arg.slice(2);
    } else if (cc && arg === "-Wall") {
      raiseWarnings("all");
    } else if (cc && arg === "-Wextra") {
      raiseWarnings("extra");
    } else if (cc && (arg === "-Wpedantic" || arg === "-pedantic")) {
      raiseWarnings("pedantic");
    } else if (cc && arg === "-Werror") {
      options.warningsAsErrors = true;
    } else if (cc && arg === "-g") {
      options.debugInfo = true;
    } else if (cc && arg === "-lm") {
      // WASIのlibcは数学関数を含むため、指定がなくてもリンクできる。
    } else if (arg.startsWith("-")) {
      return { error: `likec: unsupported option: ${arg}\n` };
    } else {
      inputs.push(arg);
    }
  }
  const isObject = (path: string) => /\.o$/i.test(path);
  const sources = inputs.filter((input) => !isObject(input));
  const objects = inputs.filter(isObject);
  if (!inputs.length) return { error: "" };
  if (emitObject) {
    // g++ -c のように --driver=c++ が付いていても、オブジェクトの生成には影響しない。
    if (inputs.length !== 1 || objects.length) return { error: "" };
    // gccと同様に、出力名を省略したときは作業ディレクトリに <ソース名>.o を作る。
    output ??= sources[0].replace(/^.*\//, "").replace(/\.[^.]*$/, "") + ".o";
    if (!/\.o$/i.test(output)) return { error: "" };
  } else {
    if (!cc && objects.length) return { error: "" };
    if (!sources.length && include.length) return { error: "" };
    // gccの既定の a.out に合わせ、WASMだと分かる名前にする。
    if (cc) output ??= "a.out.wasm";
    if (!output?.toLowerCase().endsWith(".wasm")) return { error: "" };
  }
  return { sources, objects, include, output, options, ...(emitObject ? { emitObject } : {}), ...(linkCpp ? { linkCpp } : {}) };
}
