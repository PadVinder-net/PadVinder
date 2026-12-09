import { speciesFixture } from "@padvinder/contracts/fixtures";
import type { KnownCheck } from "@padvinder/ui";
import { expect, test } from "vitest";
import {
  checkDraft,
  fromCheck,
  isComplete,
  newCheckDraft,
  otherTile,
  speciesTile,
  speciesWithoutTile,
  toContent,
  unknownTile,
} from "./check-draft";

const [first] = speciesFixture.filter((species) => species.active);

const kamsalamander = speciesFixture.find((species) => species.dutchName === "kamsalamander")!;

test("tiles are the active species with a default tile, by Dutch name", () => {
  expect(newCheckDraft(speciesFixture).tiles.map((tile) => tile.name)).toEqual([
    "bruine kikker",
    "gewone pad",
    "groene kikker",
  ]);
});

test("the species without a tile are offered until they are on the screen", () => {
  const draft = newCheckDraft(speciesFixture);
  expect(speciesWithoutTile(speciesFixture, draft.tiles).map((s) => s.dutchName)).toEqual([
    "kamsalamander",
    "kleine watersalamander",
  ]);
  const added = checkDraft(draft, {
    type: "addTile",
    tile: speciesTile(kamsalamander.id, kamsalamander.dutchName),
  });
  expect(added.tiles.at(-1)).toMatchObject({
    key: `species:${kamsalamander.id}`,
    kind: "species",
    speciesId: kamsalamander.id,
    name: "kamsalamander",
  });
  expect(speciesWithoutTile(speciesFixture, added.tiles).map((s) => s.dutchName)).toEqual([
    "kleine watersalamander",
  ]);
});

test("toContent makes alive and dead separate rows and leaves out zero counts", () => {
  let draft = newCheckDraft(speciesFixture);
  const key = draft.tiles[0]!.key;
  draft = checkDraft(draft, { type: "count", key, alive: 2, dead: 1 });
  draft = checkDraft(draft, { type: "addTile", tile: otherTile("  Muis ") });
  draft = checkDraft(draft, { type: "count", key: "other:muis", alive: 0, dead: 3 });
  draft = checkDraft(draft, { type: "note", note: " let op " });
  expect(toContent(draft, "animals")).toEqual({
    outcome: "animals",
    animals: [
      { kind: "species", speciesId: draft.tiles[0]!.speciesId, condition: "alive", count: 2 },
      { kind: "species", speciesId: draft.tiles[0]!.speciesId, condition: "dead", count: 1 },
      { kind: "other", otherName: "muis", condition: "dead", count: 3 },
    ],
    failureReason: null,
    failureText: null,
    note: "let op",
  });
  expect(toContent(draft, "empty")).toMatchObject({ outcome: "empty", animals: [] });
});

test("choosing Leeg or Niet gelukt drops the counts, Dieren keeps them", () => {
  let draft = newCheckDraft(speciesFixture);
  draft = checkDraft(draft, { type: "count", key: draft.tiles[0]!.key, alive: 1, dead: 0 });
  expect(checkDraft(draft, { type: "choose", outcome: "animals" }).tiles[0]!.alive).toBe(1);
  expect(checkDraft(draft, { type: "choose", outcome: "failed" }).tiles[0]!.alive).toBe(0);
  expect(checkDraft(draft, { type: "choose", outcome: "empty" }).tiles[0]!.alive).toBe(0);
});

test("a failed check needs a reason, and for Anders a text", () => {
  let draft = newCheckDraft(speciesFixture);
  expect(isComplete(draft, "failed")).toBe(false);
  draft = checkDraft(draft, { type: "reason", reason: "other", text: "  " });
  expect(isComplete(draft, "failed")).toBe(false);
  draft = checkDraft(draft, { type: "reason", reason: "other", text: " hond " });
  expect(isComplete(draft, "failed")).toBe(true);
  expect(toContent(draft, "failed")).toMatchObject({
    failureReason: "other",
    failureText: "hond",
    animals: [],
  });
  draft = checkDraft(draft, { type: "reason", reason: "traffic", text: "hond" });
  expect(toContent(draft, "failed").failureText).toBeNull();
});

test("fromCheck counts the animals, also those without a tile", () => {
  const check: KnownCheck = {
    id: "c",
    drainId: "d",
    roundId: null,
    observedAt: "2027-03-12T20:05:00+01:00",
    outcome: "animals",
    failureReason: null,
    failureText: null,
    note: "n",
    animals: [
      { kind: "species", speciesId: first!.id, condition: "alive", count: 4 },
      { kind: "species", speciesId: kamsalamander.id, condition: "dead", count: 2 },
      { kind: "unknown", condition: "dead", count: 1 },
      { kind: "other", otherName: "muis", condition: "alive", count: 2 },
    ],
    mayChangeUntil: "2027-03-13T20:05:00+01:00",
    pending: false,
  };
  const draft = fromCheck(check, speciesFixture);
  expect(draft.note).toBe("n");
  expect(draft.tiles.find((tile) => tile.speciesId === first!.id)!.alive).toBe(4);
  expect(draft.tiles.find((tile) => tile.speciesId === kamsalamander.id)).toMatchObject({
    name: "kamsalamander",
    dead: 2,
  });
  expect(draft.tiles.find((tile) => tile.key === unknownTile().key)!.dead).toBe(1);
  expect(draft.tiles.find((tile) => tile.key === "other:muis")!.alive).toBe(2);
  expect(toContent(draft, "animals").animals).toHaveLength(4);
});
