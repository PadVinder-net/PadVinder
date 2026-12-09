import { expect, test } from "vitest";
import { loginEmailFromHash, withLoginEmail } from "./login-link";

test("a link gets the address in its fragment", () => {
  expect(withLoginEmail("https://padvinder.test/app/", "noor+toad@example.test")).toBe(
    "https://padvinder.test/app/#email=noor%2Btoad%40example.test",
  );
});

test("the address comes back from the fragment the link got", () => {
  const link = new URL(withLoginEmail("https://padvinder.test/", "noor+toad@example.test"));
  expect(loginEmailFromHash(link.hash)).toBe("noor+toad@example.test");
});

test.each([
  { hash: "#email=Noor%40Example.test", email: "noor@example.test" },
  { hash: "#email=noor@example.test", email: "noor@example.test" },
  { hash: "", email: null },
  { hash: "#", email: null },
  { hash: "#email=", email: null },
  { hash: "#email=noor", email: null },
  { hash: "#other=noor%40example.test", email: null },
  { hash: "#email=noor%40deleted.invalid", email: null },
  { hash: "#email=%E0%A4%A", email: null },
])("$hash gives $email", ({ hash, email }) => {
  expect(loginEmailFromHash(hash)).toBe(email);
});
