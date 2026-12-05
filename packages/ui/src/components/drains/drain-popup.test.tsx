import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test, vi } from "vitest";
import { checkFixtureNow } from "../drain-check/fixtures";
import { MAP_LOCALE } from "../map/base-map";
import { DrainPopup, type DrainPopupProps } from "./drain-popup";
import { drainTableFixture } from "./fixtures";

// A MapLibre popup needs a map. The stand-in draws the close button as MapLibre does, named
// from the map's locale.
// Like react-map-gl, it also fires `onClose` when it is removed on unmount.
vi.mock("react-map-gl/maplibre", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    Popup: (props: {
      children: ReactNode;
      className?: string;
      closeButton?: boolean;
      onClose?(): void;
    }) => {
      const onClose = useRef(props.onClose);
      onClose.current = props.onClose;
      useEffect(() => () => onClose.current?.(), []);
      return (
        <div data-testid="popup" className={props.className}>
          {props.closeButton && (
            <button
              type="button"
              aria-label={MAP_LOCALE["Popup.Close"]}
              onClick={() => props.onClose?.()}
            />
          )}
          {props.children}
        </div>
      );
    },
  };
});

function fixtureDrain(municipalId: string): DrainPopupProps["drain"] {
  const row = drainTableFixture.find((drain) => drain.municipalId === municipalId);
  if (!row) throw new Error(`No fixture drain ${municipalId}.`);
  return {
    municipalId,
    street: "Esdoornlaan",
    houseNumber: "14",
    type: "kolk rond",
    transectNames: ["Rondje Noord"],
    position: { longitude: 5.174208, latitude: 52.031139 },
    checkStatus: row.checkStatus,
  };
}

test("the header shows the number with the address beside it", () => {
  render(<DrainPopup drain={fixtureDrain("VBS-001")} now={checkFixtureNow} onClose={() => {}} />);
  const header = screen.getByText("VBS-001").parentElement;
  expect(header?.textContent).toBe("VBS-001Esdoornlaan, bij 14");
});

test("the details sit under the header, and the link under them", () => {
  render(
    <DrainPopup
      drain={fixtureDrain("VBS-001")}
      now={checkFixtureNow}
      link={<a href="/drains/d1">Bekijk put</a>}
      onClose={() => {}}
    />,
  );
  expect(
    within(document.querySelector("dl") as HTMLElement)
      .getAllByRole("term")
      .map((term) => term.textContent),
  ).toEqual(["Type", "Trajecten", "Status", "Laatste controle"]);
  expect(screen.getByRole("link", { name: "Bekijk put" })).toHaveAttribute("href", "/drains/d1");
});

test("the close button keeps its name and gets the popup's own style", () => {
  render(<DrainPopup drain={fixtureDrain("VBS-001")} now={checkFixtureNow} onClose={() => {}} />);
  expect(screen.getByRole("button", { name: "Sluit" })).toBeInTheDocument();
  expect(screen.getByTestId("popup")).toHaveClass("drain-popup");
});

test("the close button closes; unmounting, as when the link leaves the page, does not", async () => {
  const onClose = vi.fn();
  const { unmount } = render(
    <DrainPopup drain={fixtureDrain("VBS-001")} now={checkFixtureNow} onClose={onClose} />,
  );
  screen.getByRole("button", { name: "Sluit" }).click();
  expect(onClose).toHaveBeenCalledOnce();
  unmount();
  expect(onClose).toHaveBeenCalledOnce();
});
