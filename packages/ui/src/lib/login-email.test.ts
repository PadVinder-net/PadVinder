import { renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { takeLoginEmail, useLoginEmail } from "./login-email";

afterEach(() => window.history.replaceState(null, "", "/"));

test("takes the address from the fragment and removes the fragment", () => {
  window.history.replaceState({ key: "kept" }, "", "/app/?x=1#email=noor%40example.test");
  expect(takeLoginEmail()).toBe("noor@example.test");
  expect(window.location.pathname + window.location.search + window.location.hash).toBe(
    "/app/?x=1",
  );
  expect(window.history.state).toEqual({ key: "kept" });
});

test("an invalid address is removed too, and gives nothing", () => {
  window.history.replaceState(null, "", "/#email=noor");
  expect(takeLoginEmail()).toBeUndefined();
  expect(window.location.hash).toBe("");
});

test("another fragment stays", () => {
  window.history.replaceState(null, "", "/#section");
  expect(takeLoginEmail()).toBeUndefined();
  expect(window.location.hash).toBe("#section");
});

test("the address is given until someone is logged in, and not after logging out", () => {
  const { result, rerender } = renderHook(
    ({ state }) => useLoginEmail("noor@example.test", state),
    {
      initialProps: { state: "loading" },
    },
  );
  expect(result.current).toBe("noor@example.test");
  rerender({ state: "login" });
  expect(result.current).toBe("noor@example.test");
  rerender({ state: "app" });
  rerender({ state: "login" });
  expect(result.current).toBeUndefined();
});
