import { sessions, users } from "@padvinder/db";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../testing/login";
import { testEnv } from "../test-env";
import { signSessionCookie } from "./sign-session-cookie";

let ctx: TestApp;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

test("a signed cookie is accepted by the API", async () => {
  const [user] = await ctx.t.db
    .insert(users)
    .values({ email: "signed@example.test", name: "Getekend", emailVerified: true })
    .returning({ id: users.id });
  const token = "load-test-token-0123456789abcdef";
  await ctx.t.db.insert(sessions).values({
    userId: user!.id,
    token,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });
  const cookie = signSessionCookie({ token, secret: testEnv.AUTH_SECRET, secure: false });
  expect(cookie.name).toBe("padvinder.session_token");

  const signed = await ctx.app.inject({
    method: "GET",
    url: "/api/me",
    headers: { cookie: `${cookie.name}=${cookie.value}` },
  });
  expect(signed.statusCode).toBe(200);

  const unsigned = await ctx.app.inject({
    method: "GET",
    url: "/api/me",
    headers: { cookie: `${cookie.name}=${token}` },
  });
  expect(unsigned.statusCode).toBe(401);
});

test("a secure cookie has the __Secure- prefix", () => {
  const cookie = signSessionCookie({ token: "token", secret: testEnv.AUTH_SECRET, secure: true });
  expect(cookie.name).toBe("__Secure-padvinder.session_token");
});
