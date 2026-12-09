import { expect, test } from "vitest";
import { answeredAtOf } from "./sent-copies";

const answer = (headers: Record<string, string>) => new Response(null, { headers });

test("the answer's Date header becomes an ISO moment; missing or unreadable gives null", () => {
  expect(answeredAtOf(answer({ date: "Mon, 01 Mar 2027 20:05:09 GMT" }))).toBe(
    "2027-03-01T20:05:09.000Z",
  );
  expect(answeredAtOf(answer({}))).toBeNull();
  expect(answeredAtOf(answer({ date: "not a date" }))).toBeNull();
});
