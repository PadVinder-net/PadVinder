import { expect, test } from "vitest";
import { describeUnexpectedError, unexpectedErrorKind } from "./unexpected-error";

const SECRET = "postgres://user:secret-test-value@db.example.test/padvinder";

function systemError(): Error {
  const error = new Error(`ENOSPC: no space left on device, mkdtemp '${SECRET}'`) as Error & {
    code: string;
    syscall: string;
  };
  error.code = "ENOSPC";
  error.syscall = "mkdtemp";
  error.stack = [
    `Error: ${error.message}`,
    "    at async mkdtemp (node:internal/fs/promises:1234:11)",
    "    at async runBackup (file:///home/test/releases/r1/worker/dist/main.js:812:15)",
    "    at /home/test/releases/r1/worker/dist/main.js:900:3",
    "    at more (/home/test/x.js:1:1)",
  ].join("\n");
  return error;
}

test("a system error gives its name, code, system call and top frames without directories", () => {
  expect(unexpectedErrorKind(systemError())).toEqual({
    errorName: "Error",
    errorCode: "ENOSPC",
    errorSyscall: "mkdtemp",
    errorFrames: ["node:internal/fs/promises:1234:11", "main.js:812:15", "main.js:900:3"],
  });
});

test("never the message", () => {
  const kind = unexpectedErrorKind(systemError());
  expect(JSON.stringify(kind)).not.toContain("secret-test-value");
  expect(JSON.stringify(kind)).not.toContain("no space left");
});

test("a code or name that is not an identifier is dropped", () => {
  const error = new TypeError("x") as TypeError & { code: string; syscall: string };
  error.code = SECRET;
  error.syscall = "open /etc";
  error.name = `Bad ${SECRET}`;
  const kind = unexpectedErrorKind(error);
  expect(kind).toMatchObject({ errorName: "Error" });
  expect(kind).not.toHaveProperty("errorCode");
  expect(kind).not.toHaveProperty("errorSyscall");
});

test("a thrown value that is not an Error", () => {
  expect(unexpectedErrorKind(SECRET)).toEqual({ errorName: "not an Error", errorFrames: [] });
});

test("describes the kind in one line", () => {
  expect(describeUnexpectedError(unexpectedErrorKind(systemError()))).toBe(
    "Error ENOSPC mkdtemp at node:internal/fs/promises:1234:11",
  );
  expect(describeUnexpectedError({ errorName: "TypeError", errorFrames: [] })).toBe("TypeError");
});
