export interface BuildArgs {
  inputs: string[];
  include: string[];
  output: string;
  /** `likec cc -c`：1つのソースからオブジェクトを作る。 */
  emitObject?: true;
  /** `likec cc`（`-c` なし）：オブジェクトをリンクする。 */
  link?: { language: "c" | "cpp" };
}

/** `likec build` と `likec cc` の引数を解析する。使い方に合わないときはエラーメッセージを返す。 */
export function parseBuildArgs(args: string[], cc: boolean): BuildArgs | { error: string } {
  const inputs: string[] = [];
  const include: string[] = [];
  let output: string | undefined;
  let emitObject: true | undefined;
  let linkCpp = false;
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
    } else if (arg.startsWith("-")) {
      return { error: `likec: unsupported option: ${arg}\n` };
    } else {
      inputs.push(arg);
    }
  }
  const linking = cc && !emitObject;
  const isObject = (path: string) => /\.o$/i.test(path);
  if (!inputs.length || !output?.toLowerCase().endsWith(emitObject ? ".o" : ".wasm") ||
      (emitObject && (inputs.length !== 1 || linkCpp || isObject(inputs[0]))) ||
      (linking && (include.length || inputs.some((input) => !isObject(input))))) {
    return { error: "" };
  }
  return {
    inputs,
    include,
    output,
    ...(emitObject ? { emitObject } : {}),
    ...(linking ? { link: { language: linkCpp ? "cpp" : "c" } } : {}),
  };
}
