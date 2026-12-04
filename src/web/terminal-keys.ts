// vscode-wash の src/line-editor.ts と同じ処理。Like-Cの実行用ターミナルで使う。
/** 端末に表示したときの文字の幅。全角文字は2、結合文字は0とする。 */
export function charWidth(char: string): number {
  const code = char.codePointAt(0)!;
  if (code < 0x20 || (code >= 0x7f && code < 0xa0)) return 0;
  if ((code >= 0x300 && code <= 0x36f) || (code >= 0x200b && code <= 0x200f) || (code >= 0xfe00 && code <= 0xfe0f)) return 0;
  if (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x1f900 && code <= 0x1f9ff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

const escapeSequence = /^\x1b(?:\[[0-9;]*[~A-Za-z]|O[A-Za-z]|.)?/;

/** 端末からの入力を、エスケープシーケンスと1文字ずつのキーに分ける。 */
export function splitKeys(data: string): string[] {
  const keys: string[] = [];
  let rest = data.replace(/\r\n/g, "\r");
  while (rest) {
    const escape = rest.startsWith("\x1b") ? escapeSequence.exec(rest)![0] : undefined;
    const key = escape ?? String.fromCodePoint(rest.codePointAt(0)!);
    keys.push(key);
    rest = rest.slice(key.length);
  }
  return keys;
}
