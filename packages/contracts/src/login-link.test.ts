import { expect, test } from "vitest";
import { withLoginEmail } from "./login-link";

test("a link gets the address in its fragment", () => {
  expect(withLoginEmail("https://padvinder.test/app/", "noor+toad@example.test")).toBe(
    "https://padvinder.test/app/#email=noor%2Btoad%40example.test",
  );
});

test("the address comes back from the fragment as a parameter list", () => {
  const link = new URL(withLoginEmail("https://padvinder.test/", "noor+toad@example.test"));
  expect(new URLSearchParams(link.hash.slice(1)).get("email")).toBe("noor+toad@example.test");
});
