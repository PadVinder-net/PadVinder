import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { lineDrainsFixture } from "./fixtures";
import { TransectDrainList } from "./transect-drain-list";

test("the list marks a drain that is no longer along the line, and ✕ takes it off", async () => {
  const onRemove = vi.fn();
  const drains = lineDrainsFixture
    .slice(0, 3)
    .map((drain, i) => ({ ...drain, alongLine: i !== 1 }));
  render(
    <TransectDrainList
      heading="Putten op dit traject (3), in loopvolgorde"
      drains={drains}
      mode="onTransect"
      onRemove={onRemove}
    />,
  );
  const list = screen.getByRole("list", { name: "Putten op dit traject (3), in loopvolgorde" });
  const items = within(list).getAllByRole("listitem");
  expect(items).toHaveLength(3);
  expect(within(items[1]!).getByText("ligt niet meer langs het traject")).toBeTruthy();
  expect(within(items[0]!).queryByText("ligt niet meer langs het traject")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Haal VBS-002 van het traject" }));
  expect(onRemove).toHaveBeenCalledWith(drains[1]!.id);
});

test("Voeg toe reports the drain", async () => {
  const onAdd = vi.fn();
  render(
    <TransectDrainList
      heading="Langs dit traject, niet erop (2)"
      drains={lineDrainsFixture.slice(4, 6)}
      mode="along"
      onAdd={onAdd}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Voeg VBS-011 toe" }));
  expect(onAdd).toHaveBeenCalledWith(lineDrainsFixture[5]!.id);
});

test("an empty list shows nothing, not even its heading", () => {
  const { container } = render(<TransectDrainList heading="Leeg" drains={[]} mode="view" />);
  expect(container.textContent).toBe("");
});

test("view mode is an ordered list without buttons", () => {
  render(<TransectDrainList heading="Putten" drains={lineDrainsFixture.slice(0, 2)} mode="view" />);
  expect(screen.getByRole("list", { name: "Putten" }).tagName).toBe("OL");
  expect(screen.queryByRole("button")).toBeNull();
});

test("ordered modes show the position from 1 before the putnummer; along stays unnumbered", () => {
  const { unmount } = render(
    <TransectDrainList heading="Putten" drains={lineDrainsFixture.slice(0, 3)} mode="view" />,
  );
  const items = screen.getAllByRole("listitem");
  expect(items.map((item) => item.textContent)).toEqual([
    expect.stringMatching(/^1\.VBS-001/),
    expect.stringMatching(/^2\.VBS-002/),
    expect.stringMatching(/^3\.VBS-003/),
  ]);
  unmount();
  render(<TransectDrainList heading="Langs" drains={lineDrainsFixture.slice(4, 6)} mode="along" />);
  expect(screen.queryByTestId("position")).toBeNull();
  expect(screen.getByRole("list", { name: "Langs" }).tagName).toBe("UL");
  for (const item of screen.getAllByRole("listitem")) {
    expect(item.textContent).not.toMatch(/^\d+\./);
  }
});
