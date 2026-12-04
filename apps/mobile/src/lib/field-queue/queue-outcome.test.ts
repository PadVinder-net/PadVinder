import { describe, expect, it } from "vitest";
import { classifyAnswer, type SendResult } from "./queue-outcome";

describe("classifyAnswer", () => {
  const cases: [number, string | null, SendResult][] = [
    [200, null, "done"],
    [201, null, "done"],
    [204, null, "done"],
    [401, "not_logged_in", "loggedOut"],
    [403, "safety_test_required", "refused"],
    [404, "not_found", "refused"],
    [408, null, "retry"],
    [409, "round_unknown", "retry"],
    [409, "check_locked", "refused"],
    [409, "id_in_use", "refused"],
    [429, null, "retry"],
    [500, null, "retry"],
    [503, null, "retry"],
  ];

  it.each(cases)("status %i code %s gives %s", (status, code, expected) => {
    expect(classifyAnswer(status, code)).toBe(expected);
  });
});
