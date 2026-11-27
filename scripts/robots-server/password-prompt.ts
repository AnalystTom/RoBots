import { readFileSync, statSync } from "node:fs";

const CONTROL_C = "\u0003";
const CONTROL_D = "\u0004";
const BACKSPACE = new Set(["\u007f", "\b"]);
const ENTER = new Set(["\r", "\n"]);

export function readPasswordFile(path: string): string {
  if ((statSync(path).mode & 0o077) !== 0) {
    throw new Error(`${path} can be read by other users. Run \`chmod 600 ${path}\` first.`);
  }
  const password = readFileSync(path, "utf8").replace(/\r?\n$/u, "");
  if (!password) throw new Error(`${path} is empty.`);
  return password;
}

function promptHidden(prompt: string): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY) {
    return Promise.reject(new Error("No terminal to ask for the password. Pass --password-file=<path> instead."));
  }
  process.stderr.write(prompt);
  input.setRawMode(true);
  input.resume();
  input.setEncoding("utf8");
  return new Promise((resolvePassword, rejectPassword) => {
    let password = "";
    const finish = (outcome: () => void) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stderr.write("\n");
      outcome();
    };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === CONTROL_C || character === CONTROL_D) {
          finish(() => rejectPassword(new Error("Sign-in cancelled.")));
          return;
        }
        if (ENTER.has(character)) {
          finish(() => (password ? resolvePassword(password) : rejectPassword(new Error("The password is empty."))));
          return;
        }
        if (BACKSPACE.has(character)) password = password.slice(0, -1);
        else password += character;
      }
    };
    input.on("data", onData);
  });
}

export function readPassword(input: { file: string | null; prompt: string }): Promise<string> {
  return input.file ? Promise.resolve(readPasswordFile(input.file)) : promptHidden(input.prompt);
}
