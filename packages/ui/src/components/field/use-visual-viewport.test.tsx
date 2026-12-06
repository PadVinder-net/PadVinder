import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { installFakeVisualViewport } from "./fake-visual-viewport";
import { useVisualViewport } from "./use-visual-viewport";

let restore = () => {};
afterEach(() => restore());

function Box({ active }: { active?: boolean }) {
  const box = useVisualViewport(active);
  return <p data-testid="box">{box === null ? "none" : `${box.offsetTop} ${box.height}`}</p>;
}

test("follows the visible box when the keyboard opens and the page scrolls under it", () => {
  const fake = installFakeVisualViewport();
  restore = fake.restore;
  render(<Box />);
  expect(screen.getByTestId("box")).toHaveTextContent("0 844");
  act(() => fake.viewport.move({ height: 480 }));
  expect(screen.getByTestId("box")).toHaveTextContent("0 480");
  act(() => fake.viewport.move({ offsetTop: 120 }, "scroll"));
  expect(screen.getByTestId("box")).toHaveTextContent("120 480");
});

test("is null while not active, and stops listening when unmounted", () => {
  const fake = installFakeVisualViewport();
  restore = fake.restore;
  const remove = vi.spyOn(fake.viewport, "removeEventListener");
  const { rerender, unmount } = render(<Box active={false} />);
  expect(screen.getByTestId("box")).toHaveTextContent("none");
  rerender(<Box active />);
  expect(screen.getByTestId("box")).toHaveTextContent("0 844");
  unmount();
  expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
  expect(remove).toHaveBeenCalledWith("scroll", expect.any(Function));
});

test("is null where the browser has no visualViewport", () => {
  render(<Box />);
  expect(screen.getByTestId("box")).toHaveTextContent("none");
});
