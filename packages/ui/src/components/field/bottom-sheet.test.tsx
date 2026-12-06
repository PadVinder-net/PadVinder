import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { BottomSheet, SHEET_TOP_GAP_PX } from "./bottom-sheet";
import { installFakeVisualViewport } from "./fake-visual-viewport";

test("shows its title and content, and closes with Sluit and Escape", async () => {
  const onClose = vi.fn();
  render(
    <BottomSheet title="Niet bewaard" onClose={onClose}>
      <p>inhoud</p>
    </BottomSheet>,
  );
  expect(screen.getByRole("dialog", { name: "Niet bewaard" })).toBeVisible();
  expect(screen.getByText("inhoud")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Sluit" }));
  expect(onClose).toHaveBeenCalledOnce();
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(2);
});

test("a filling sheet hangs above the keyboard, with its header outside the scrolling part", () => {
  const fake = installFakeVisualViewport();
  try {
    render(
      <BottomSheet
        title="Ander dier"
        onClose={vi.fn()}
        fill
        header={<input type="search" aria-label="Zoek" />}
      >
        <p>lijst</p>
      </BottomSheet>,
    );
    const sheet = screen.getByRole("dialog", { name: "Ander dier" });
    expect(sheet.style.top).toBe("844px");
    expect(sheet.style.height).toBe(`min(85dvh, ${844 - SHEET_TOP_GAP_PX}px)`);
    expect(sheet.style.transform).toBe("translateY(-100%)");

    act(() => fake.viewport.move({ offsetTop: 100, height: 400 }));
    expect(sheet.style.top).toBe("500px");
    expect(sheet.style.height).toBe(`min(85dvh, ${400 - SHEET_TOP_GAP_PX}px)`);

    const scroller = screen.getByText("lijst").parentElement!;
    expect(scroller).not.toContainElement(screen.getByRole("searchbox", { name: "Zoek" }));
  } finally {
    fake.restore();
  }
});

test("a sheet that does not fill follows its content and ignores the visible box", () => {
  const fake = installFakeVisualViewport();
  try {
    render(
      <BottomSheet title="Niet bewaard" onClose={vi.fn()}>
        <p>inhoud</p>
      </BottomSheet>,
    );
    const sheet = screen.getByRole("dialog", { name: "Niet bewaard" });
    expect(sheet.style.top).toBe("");
    expect(sheet.style.height).toBe("");
    expect(sheet).toHaveClass("bottom-0");
  } finally {
    fake.restore();
  }
});

test("the scroll shadows start hidden when everything fits", () => {
  render(
    <BottomSheet title="Ander dier" onClose={vi.fn()}>
      <p>lijst</p>
    </BottomSheet>,
  );
  const sheet = screen.getByRole("dialog", { name: "Ander dier" });
  // Radix mounts the content a render later: the shadows must still be measured.
  expect(sheet.querySelector<HTMLElement>(".scroll-shadow-down")!.style.transform).toBe(
    "scaleY(0)",
  );
  expect(sheet.querySelector<HTMLElement>(".scroll-shadow-up")!.style.transform).toBe("scaleY(0)");
});
