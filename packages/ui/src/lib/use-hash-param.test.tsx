import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useHashParam } from "./use-hash-param";

const routerState = { usr: null, key: "abc", idx: 3 };

function setUrl(url: string) {
  window.history.replaceState(routerState, "", url);
}

function changeHashFromOutside(hash: string) {
  const oldURL = window.location.href;
  window.history.replaceState(routerState, "", `${window.location.pathname}${hash}`);
  window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: window.location.href }));
}

beforeEach(() => setUrl("/login?next=%2Fmap"));
afterEach(() => setUrl("/"));

describe("useHashParam", () => {
  it("reads its key from the hash", () => {
    setUrl("/login#email=noor%40example.test&step=code");
    const { result } = renderHook(() => useHashParam("email"));
    expect(result.current[0]).toBe("noor@example.test");
  });

  it("reads null for a missing key and for an empty hash", () => {
    const { result } = renderHook(() => useHashParam("email"));
    expect(result.current[0]).toBeNull();
    act(() => changeHashFromOutside("#step=code"));
    expect(result.current[0]).toBeNull();
  });

  it("sets its key and keeps path and query", () => {
    const { result } = renderHook(() => useHashParam("email"));
    act(() => result.current[1]("noor@example.test"));
    expect(result.current[0]).toBe("noor@example.test");
    expect(window.location.pathname).toBe("/login");
    expect(window.location.search).toBe("?next=%2Fmap");
    expect(window.location.hash).toBe("#email=noor%40example.test");
  });

  it("removes its key with null and leaves no # behind", () => {
    setUrl("/login?next=%2Fmap#email=noor%40example.test");
    const { result } = renderHook(() => useHashParam("email"));
    act(() => result.current[1](null));
    expect(result.current[0]).toBeNull();
    expect(window.location.href).toBe(`${window.location.origin}/login?next=%2Fmap`);
  });

  it("leaves the other keys untouched", () => {
    setUrl("/login#step=code&email=a%40example.test&x=1+2");
    const { result } = renderHook(() => useHashParam("email"));
    act(() => result.current[1]("b@example.test"));
    expect(window.location.hash).toBe("#step=code&email=b%40example.test&x=1+2");
    act(() => result.current[1](null));
    expect(window.location.hash).toBe("#step=code&x=1+2");
  });

  it("reads null for a plain anchor and leaves it alone when set", () => {
    setUrl("/help#section");
    const { result } = renderHook(() => useHashParam("section"));
    expect(result.current[0]).toBeNull();
    act(() => result.current[1]("1"));
    act(() => result.current[1](null));
    expect(window.location.hash).toBe("#section");
    expect(result.current[0]).toBeNull();
  });

  it("keeps history.state and adds no history entry", () => {
    const length = window.history.length;
    const { result } = renderHook(() => useHashParam("email"));
    act(() => result.current[1]("n"));
    act(() => result.current[1]("no"));
    act(() => result.current[1](null));
    expect(window.history.state).toEqual(routerState);
    expect(window.history.length).toBe(length);
  });

  it("keeps two hooks on the same key in sync", () => {
    const first = renderHook(() => useHashParam("email"));
    const second = renderHook(() => useHashParam("email"));
    act(() => first.result.current[1]("noor@example.test"));
    expect(second.result.current[0]).toBe("noor@example.test");
    act(() => second.result.current[1](null));
    expect(first.result.current[0]).toBeNull();
  });

  it("follows a hash changed from outside, such as Back or an edited URL", () => {
    const { result } = renderHook(() => useHashParam("step"));
    act(() => changeHashFromOutside("#step=code"));
    expect(result.current[0]).toBe("code");
    act(() => {
      window.history.replaceState(routerState, "", "/login");
      window.dispatchEvent(new PopStateEvent("popstate", { state: routerState }));
    });
    expect(result.current[0]).toBeNull();
  });

  it("gives a setter that stays the same across renders", () => {
    const { result, rerender } = renderHook(() => useHashParam("email"));
    const setter = result.current[1];
    act(() => setter("x"));
    rerender();
    expect(result.current[1]).toBe(setter);
  });
});
