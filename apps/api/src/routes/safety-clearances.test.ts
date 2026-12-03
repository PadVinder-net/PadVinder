import { SAFETY_TEST } from "@padvinder/contracts";
import { safetyClearances } from "@padvinder/db";
import { eq, inArray } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createCast, expectStatuses, type Cast } from "../testing/cast";
import { createTestApp, loginAs, type TestApp } from "../testing/login";

let ctx: TestApp;
let cast: Cast;
beforeAll(async () => {
  ctx = await createTestApp();
  cast = await createCast(ctx);
});
afterAll(() => ctx.close());

const rightAnswers = SAFETY_TEST.questions.map((question) => ({
  questionId: question.id,
  answerId: question.correctAnswerId,
}));

/** A new request body: a fresh ID, the current version, every answer right, passed just now. */
const fresh = (overrides: Record<string, unknown> = {}) => ({
  id: uuidv7(),
  testVersion: SAFETY_TEST.version,
  passedAt: new Date().toISOString(),
  answers: rightAnswers,
  ...overrides,
});

const post = (payload: object, headers: Record<string, string>) =>
  ctx.app.inject({ method: "POST", url: "/api/safety-clearances", headers, payload });

let people = 0;
const newPerson = () => loginAs(ctx, `toets-${people++}@example.test`, { name: "Toetser" });

const rowsOf = (userId: string) =>
  ctx.t.db.select().from(safetyClearances).where(eq(safetyClearances.userId, userId));

test("everyone logged in may pass", async () => {
  try {
    await expectStatuses(
      cast,
      {
        platformAdmin: 201,
        platformAdminUnconfirmed: 201,
        organizationAdmin: 201,
        organizationAdminUnconfirmed: 201,
        coordinator: 201,
        volunteer: 201,
        volunteerOtherGroup: 201,
        coordinatorOtherOrganization: 201,
        organizationAdminOtherOrganization: 201,
        applicant: 201,
        anonymous: 401,
      },
      (headers) => post(fresh(), headers),
    );
  } finally {
    // Clean up the cast's clearances, so the other tests start without them, also after a failure.
    const castIds = Object.values(cast.members).map((member) => member.userId);
    await ctx.t.db.delete(safetyClearances).where(inArray(safetyClearances.userId, castIds));
  }
});

test("passing stores the clearance for the season of passedAt", async () => {
  const person = await newPerson();
  const body = fresh({ passedAt: "2026-10-31T23:55:00+01:00" });
  const res = await post(body, person.headers);
  expect(res.statusCode).toBe(201);
  expect(res.json()).toEqual({
    id: body.id,
    season: 2026,
    testVersion: SAFETY_TEST.version,
    passedAt: "2026-10-31T22:55:00.000Z",
  });
  const rows = await rowsOf(person.userId);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: body.id, season: 2026, testVersion: SAFETY_TEST.version });
  expect(rows[0]!.passedAt.toISOString()).toBe("2026-10-31T22:55:00.000Z");
});

test("the same ID twice stores one clearance and answers 200 the second time", async () => {
  const person = await newPerson();
  const body = fresh();
  const first = await post(body, person.headers);
  expect(first.statusCode).toBe(201);
  const second = await post(body, person.headers);
  expect(second.statusCode).toBe(200);
  expect(second.json()).toEqual(first.json());
  expect(await rowsOf(person.userId)).toHaveLength(1);
});

test("a resend of a stored ID answers the stored record before the body is checked", async () => {
  const person = await newPerson();
  const body = fresh();
  const first = await post(body, person.headers);
  expect(first.statusCode).toBe(201);
  const [question] = SAFETY_TEST.questions;
  const wrongAnswer = question!.answers.find((answer) => answer.id !== question!.correctAnswerId)!;
  const resend = await post(
    {
      ...body,
      testVersion: SAFETY_TEST.version + 1,
      answers: [{ questionId: question!.id, answerId: wrongAnswer.id }],
    },
    person.headers,
  );
  expect(resend.statusCode).toBe(200);
  expect(resend.json()).toEqual(first.json());
  expect(await rowsOf(person.userId)).toHaveLength(1);

  // Someone else's stored ID is 409, whatever the body says.
  const other = await newPerson();
  const taken = await post({ ...body, answers: [] }, other.headers);
  expect(taken.statusCode).toBe(409);
  expect(taken.json()).toMatchObject({ code: "id_in_use" });
});

test("someone else's ID is 409 id_in_use", async () => {
  const owner = await newPerson();
  const other = await newPerson();
  const body = fresh();
  expect((await post(body, owner.headers)).statusCode).toBe(201);
  const res = await post(body, other.headers);
  expect(res.statusCode).toBe(409);
  expect(res.json()).toMatchObject({ code: "id_in_use" });
  expect(await rowsOf(other.userId)).toHaveLength(0);
});

test("a wrong answer is 400 at answers; an old testVersion is 400 at testVersion", async () => {
  const person = await newPerson();
  const [first, ...rest] = rightAnswers;
  const wrongAnswer = SAFETY_TEST.questions[0]!.answers.find(
    (answer) => answer.id !== first!.answerId,
  )!;
  const wrong = await post(
    fresh({ answers: [{ questionId: first!.questionId, answerId: wrongAnswer.id }, ...rest] }),
    person.headers,
  );
  expect(wrong.statusCode).toBe(400);
  expect(wrong.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "answers" }] });

  const missing = await post(fresh({ answers: rest }), person.headers);
  expect(missing.statusCode).toBe(400);
  expect(missing.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "answers" }] });

  const old = await post(fresh({ testVersion: SAFETY_TEST.version - 1 }), person.headers);
  expect(old.statusCode).toBe(400);
  expect(old.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "testVersion" }] });
  expect(await rowsOf(person.userId)).toHaveLength(0);
});

test("passedAt 6 minutes ahead is 400 at passedAt; 4 minutes ahead is fine", async () => {
  const person = await newPerson();
  const ahead = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  const res = await post(fresh({ passedAt: ahead(6) }), person.headers);
  expect(res.statusCode).toBe(400);
  expect(res.json()).toMatchObject({ code: "invalid_request", issues: [{ path: "passedAt" }] });
  expect(await rowsOf(person.userId)).toHaveLength(0);
  expect((await post(fresh({ passedAt: ahead(4) }), person.headers)).statusCode).toBe(201);
});

test("an ID that is no UUIDv7 is 400", async () => {
  const person = await newPerson();
  const res = await post(fresh({ id: "not-an-id" }), person.headers);
  expect(res.statusCode).toBe(400);
  expect(res.json()).toMatchObject({ code: "invalid_request" });
});
