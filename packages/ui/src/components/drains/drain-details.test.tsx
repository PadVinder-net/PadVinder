import { render, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { checkFixtureNow } from "../drain-check/fixtures";
import { DrainDetails, type DrainDetailsProps } from "./drain-details";
import { drainTableFixture } from "./fixtures";

function fixtureDrain(municipalId: string): DrainDetailsProps["drain"] {
  const row = drainTableFixture.find((drain) => drain.municipalId === municipalId);
  if (!row) throw new Error(`No fixture drain ${municipalId}.`);
  return { type: "kolk rond", transectNames: ["Rondje Noord"], checkStatus: row.checkStatus };
}

function rows(): [string, string][] {
  const list = document.querySelector("dl");
  if (!list) throw new Error("No list of details.");
  return within(list as HTMLElement)
    .getAllByRole("term")
    .map((term) => [term.textContent ?? "", term.nextElementSibling?.textContent ?? ""]);
}

test("the details are rows of a name and a value; Laatste poging only when it failed later", () => {
  render(<DrainDetails drain={fixtureDrain("VBS-001")} now={checkFixtureNow} />);
  expect(rows()).toEqual([
    ["Type", "kolk rond"],
    ["Trajecten", "Rondje Noord"],
    ["Status", "Net gecontroleerd"],
    ["Laatste controle", "gisteren"],
  ]);
});

test("a newer failed attempt adds the row Laatste poging", () => {
  render(<DrainDetails drain={fixtureDrain("VBS-002")} now={checkFixtureNow} />);
  expect(rows().at(-1)).toEqual(["Laatste poging", "Niet gelukt (rooster zit vast), gisteren"]);
});

test("without a type there is no row Type", () => {
  render(<DrainDetails drain={{ ...fixtureDrain("VBS-001"), type: null }} now={checkFixtureNow} />);
  expect(rows().map(([name]) => name)).not.toContain("Type");
});

test("the page adds the season's checks, and Ver van een straat only when it applies", () => {
  const { rerender } = render(
    <DrainDetails
      drain={{ ...fixtureDrain("VBS-002"), seasonCheckCount: 3, farFromStreet: true }}
      now={checkFixtureNow}
    />,
  );
  expect(rows().slice(-2)).toEqual([
    ["Controles dit seizoen", "3"],
    ["Ver van een straat", "Ja"],
  ]);
  rerender(
    <DrainDetails
      drain={{ ...fixtureDrain("VBS-002"), seasonCheckCount: 0, farFromStreet: false }}
      now={checkFixtureNow}
    />,
  );
  expect(rows().at(-1)).toEqual(["Controles dit seizoen", "0"]);
});
