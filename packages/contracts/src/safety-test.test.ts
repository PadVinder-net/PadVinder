import { expect, test } from "vitest";
import { gradeSafetyTest, isClearanceCurrent, SAFETY_TEST } from "./safety-test";

const allRight = SAFETY_TEST.questions.map((q) => ({
  questionId: q.id,
  answerId: q.correctAnswerId,
}));

test("every question has its right answer among its answers", () => {
  expect(SAFETY_TEST.questions).toHaveLength(6);
  for (const q of SAFETY_TEST.questions) {
    expect(q.answers.map((a) => a.id)).toContain(q.correctAnswerId);
    expect(q.aboutStep).toBeLessThanOrEqual(SAFETY_TEST.explanation.steps.length);
  }
});

test("gradeSafetyTest passes only all six right, and names the wrong ones", () => {
  expect(gradeSafetyTest(allRight)).toEqual({ passed: true, wrongQuestionIds: [] });
  const oneWrong = allRight.map((a) =>
    a.questionId === "car" ? { ...a, answerId: "pullGrate" } : a,
  );
  expect(gradeSafetyTest(oneWrong)).toEqual({ passed: false, wrongQuestionIds: ["car"] });
  expect(gradeSafetyTest(allRight.slice(1))).toEqual({ passed: false, wrongQuestionIds: ["pair"] });
  expect(gradeSafetyTest([])).toMatchObject({ passed: false });
  expect(gradeSafetyTest([...allRight, allRight[0]!]).passed).toBe(false);
  expect(gradeSafetyTest([...allRight, { questionId: "nope", answerId: "x" }]).passed).toBe(false);
});

test("isClearanceCurrent needs this season and at least minimumVersion", () => {
  const now = new Date("2027-03-10T12:00:00Z");
  expect(isClearanceCurrent({ season: 2027, testVersion: SAFETY_TEST.minimumVersion }, now)).toBe(
    true,
  );
  expect(isClearanceCurrent({ season: 2026, testVersion: SAFETY_TEST.version }, now)).toBe(false);
  expect(isClearanceCurrent({ season: 2028, testVersion: SAFETY_TEST.version }, now)).toBe(false);
  expect(
    isClearanceCurrent({ season: 2027, testVersion: SAFETY_TEST.minimumVersion - 1 }, now),
  ).toBe(false);
});
