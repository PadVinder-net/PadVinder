// Clicks through every check of the proof in Chromium and records the results.
// Usage: node scripts/check-editor.ts [--editor snap|own] [--only id,id]
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { chromium } from "playwright";
import type { Page } from "playwright";

type Position = [number, number];
type Current = { line: Position[]; waypoints: Position[]; lines: number; finished: boolean };
type Outcome = { result: "pass" | "fail"; note: string };
type Probes = Record<
  "street" | "streetFar" | "midSegment" | "offNetwork" | "deadEnd",
  Position
> & { disconnected: Position | null };

const args = process.argv.slice(2);
const option = (name: string) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? undefined : args[index + 1];
};
const editor = option("editor") ?? "snap";
const only = option("only")?.split(",");
const port = 4195;
const origin = `http://localhost:${port}`;
const resultsDir = new URL("../results/", import.meta.url);
mkdirSync(resultsDir, { recursive: true });
// The options the report would recommend for each editor.
const chosen: Record<string, string> = editor === "snap" ? { keys: "off" } : {};

const consoleErrors: string[] = [];
const undoNotes: string[] = [];
// The page's own helpers, typed loosely: the checks only pass plain data through.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const spike: any;

async function open(page: Page, extra: Record<string, string> = {}) {
  const query = new URLSearchParams({ editor, dense: "1", ...chosen, ...extra });
  await page.goto(`${origin}/?${query}`);
  await page.waitForFunction(() => "spike" in window, null, { timeout: 20_000 });
  await page.waitForTimeout(700);
}
async function click(page: Page, position: Position, offset: [number, number] = [0, 0]) {
  const { x, y } = await page.evaluate((p) => spike.clickAt(p), position);
  await page.mouse.move(x + offset[0] - 6, y + offset[1] - 6);
  await page.mouse.move(x + offset[0], y + offset[1]);
  await page.mouse.click(x + offset[0], y + offset[1]);
  await page.waitForTimeout(250);
}
const current = (page: Page): Promise<Current> => page.evaluate(() => spike.current());
const button = async (page: Page, name: "Ongedaan maken" | "Opnieuw") => {
  await page.getByRole("button", { name }).click();
  await page.waitForTimeout(250);
};
const meters = (page: Page, a: Position, b: Position): Promise<number> =>
  page.evaluate(([p, q]) => spike.util.meters(p, q), [a, b]);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const startsWith = (line: Position[], prefix: Position[]) =>
  prefix.length > 0 && same(line.slice(0, prefix.length), prefix);
const round = (n: number) => Math.round(n * 10) / 10;
const outcome = (pass: boolean, note: string): Outcome => ({ result: pass ? "pass" : "fail", note });

type Check = (page: Page, probes: Probes) => Promise<Outcome>;
const checks: Record<string, Check> = {
  "routes-along-street": async (page, p) => {
    await open(page);
    await click(page, p.street);
    await click(page, p.streetFar);
    const { line } = await current(page);
    const [off, length, shortest] = await page.evaluate(
      ([l, a, b]) => [
        spike.util.offNetwork(l),
        spike.util.lineMeters(l),
        spike.util.shortestMeters(a, b),
      ],
      [line, p.street, p.streetFar] as const,
    );
    return outcome(
      line.length > 2 && off === 0 && Math.abs(length / shortest - 1) <= 0.05,
      `${line.length} coordinates, ${off} off the network, ${round(length)} m against ${round(shortest)} m by our own Dijkstra`,
    );
  },
  "straight-leg": async (page, p) => {
    await open(page);
    await click(page, p.street);
    await click(page, p.offNetwork);
    const there = await current(page);
    await click(page, p.street);
    await click(page, p.streetFar);
    const back = await current(page);
    const end = there.line.at(-1);
    const toClick = end ? await meters(page, end, p.offNetwork) : -1;
    const tail = back.line.slice(3);
    const tailOff = await page.evaluate((l) => spike.util.offNetwork(l), tail);
    const straightThere = there.line.length === 2 && toClick >= 0 && toClick < 2;
    const backOnNetwork = same(back.line[2], p.street) && tail.length > 1 && tailOff === 0;
    return outcome(
      straightThere && backOnNetwork,
      `leg to the off-network click: ${there.line.length} coordinates, ending ${round(toClick)} m from the click; back at the street: ${same(back.line[2], p.street)}; next leg along the network: ${tail.length} coordinates, ${tailOff} off the network; waypoints ${back.waypoints.length}`,
    );
  },
  "disconnected-leg": async (page, p) => {
    if (!p.disconnected) return outcome(false, "no unconnected part in the S box");
    await open(page);
    await click(page, p.street);
    await click(page, p.disconnected);
    const { line, waypoints } = await current(page);
    const end = line.at(-1);
    const distance = end ? await meters(page, end, p.disconnected) : -1;
    return outcome(
      line.length === 2 && waypoints.length === 2 && distance >= 0 && distance < 2,
      `line of ${line.length} coordinates, ${waypoints.length} waypoints, ending ${round(distance)} m from the click`,
    );
  },
  "first-click-far": async (page, p) => {
    await open(page);
    await click(page, p.offNetwork);
    const { waypoints } = await current(page);
    const landed = waypoints[0];
    const distance = landed ? await meters(page, landed, p.offNetwork) : -1;
    return outcome(
      distance >= 0 && distance < 30,
      `the first point landed ${round(distance)} m from the click`,
    );
  },
  "mid-segment-click": async (page, p) => {
    const notes: string[] = [];
    let denseDistance = Infinity;
    let denseOnNetwork = false;
    for (const dense of ["0", "1"]) {
      await open(page, { dense });
      await click(page, p.midSegment);
      const { waypoints } = await current(page);
      const distance = waypoints[0] ? await meters(page, waypoints[0], p.midSegment) : -1;
      const off = await page.evaluate((l) => spike.util.offNetwork(l), waypoints);
      notes.push(
        `${dense === "1" ? "dense" : "plain"}: ${round(distance)} m from the click, ${off === 0 ? "on" : "not on"} a network coordinate`,
      );
      if (dense === "1") {
        denseDistance = distance;
        denseOnNetwork = off === 0;
      }
    }
    return outcome(denseDistance >= 0 && denseDistance <= 5 && denseOnNetwork, notes.join("; "));
  },
  "keys-and-near-click": async (page, p) => {
    const notes: string[] = [];
    let chosenLost = false;
    const variants: Record<string, string>[] =
      editor === "snap" ? [{ keys: "default" }, { keys: "off" }] : [{}];
    for (const variant of variants) {
      for (const action of ["Escape", "Enter", "click 8 px from the last point"]) {
        await open(page, variant);
        for (const point of [p.street, p.streetFar, p.deadEnd]) await click(page, point);
        const before = await current(page);
        if (action.startsWith("click")) await click(page, p.deadEnd, [8, 0]);
        else {
          await page.keyboard.press(action);
          await page.waitForTimeout(250);
        }
        const after = await current(page);
        const lost =
          after.finished ||
          after.waypoints.length < before.waypoints.length ||
          !startsWith(after.line, before.line);
        notes.push(
          `${variant.keys ? `keyEvents ${variant.keys}, ` : ""}${action}: ${after.waypoints.length} waypoints, line of ${after.line.length} (was ${before.line.length}), ${after.finished ? "finished" : "still drawing"}`,
        );
        if (lost && (variant.keys ?? "off") === "off") chosenLost = true;
      }
    }
    return outcome(!chosenLost, notes.join("; "));
  },
  "there-and-back": async (page, p) => {
    await open(page);
    for (const point of [p.street, p.deadEnd, p.street]) await click(page, point);
    const { line, waypoints, finished } = await current(page);
    const turn = line.findIndex((c) => same(c, p.deadEnd));
    return outcome(
      turn > 0 && turn < line.length - 1 && same(line[0], p.street) && same(line.at(-1), p.street) && !finished,
      `line of ${line.length} coordinates, the dead end at index ${turn}, ${waypoints.length} waypoints, ${finished ? "finished" : "still drawing"}`,
    );
  },
  "strict-mode": async (page, p) => {
    consoleErrors.length = 0;
    await open(page);
    await click(page, p.street);
    await click(page, p.streetFar);
    const layers: string[] = await page.evaluate(() => spike.terraDrawLayers());
    const { line } = await current(page);
    const duplicates = layers.length - new Set(layers).size;
    return outcome(
      consoleErrors.length === 0 && duplicates === 0 && line.length > 1,
      `${consoleErrors.length} console errors${consoleErrors.length ? ` (${consoleErrors[0]})` : ""}; Terra Draw layers: ${layers.join(", ") || "none"}`,
    );
  },
  undo: async (page, p) => {
    const extra: Record<string, string> = editor === "snap" ? { undo: "both" } : {};
    await open(page, extra);
    for (const point of [p.street, p.streetFar, p.deadEnd]) await click(page, point);
    const reference = await current(page);
    await open(page, extra);
    undoNotes.length = 0;
    for (const point of [p.street, p.streetFar, p.midSegment, p.street]) await click(page, point);
    await button(page, "Ongedaan maken");
    await button(page, "Ongedaan maken");
    const undone = await current(page);
    await click(page, p.deadEnd);
    const after = await current(page);
    return outcome(
      same(after.line, reference.line) && after.waypoints.length === 3 && after.lines === 1,
      `after two undos: ${undone.waypoints.length} waypoints; after the new point: ${after.waypoints.length} waypoints, ${after.lines} line(s), equal to drawing the three points directly: ${same(after.line, reference.line)}${undoNotes.length ? `; ${undoNotes.join("; ")}` : ""}`,
    );
  },
  restart: async (page, p) => {
    await open(page);
    for (const point of [p.street, p.streetFar, p.deadEnd]) await click(page, point);
    await button(page, "Opnieuw");
    const cleared = await current(page);
    await click(page, p.streetFar);
    await click(page, p.deadEnd);
    const after = await current(page);
    return outcome(
      cleared.line.length === 0 && after.lines === 1 && after.waypoints.length === 2 && same(after.line[0], p.streetFar) && same(after.line.at(-1), p.deadEnd),
      `after "Opnieuw": ${cleared.waypoints.length} waypoints; then ${after.lines} line(s) with ${after.waypoints.length} waypoints, from the first new point to the second`,
    );
  },
  edit: async (page, p) => {
    // The snap mode saves on its finish event, so it needs the Enter key for this check.
    await open(page, editor === "snap" ? { keys: "default" } : {});
    await page.evaluate(() => localStorage.clear());
    for (const point of [p.street, p.streetFar, p.deadEnd]) await click(page, point);
    if (editor === "snap") await page.keyboard.press("Enter");
    await page.waitForTimeout(250);
    const saved = await page.evaluate(() => spike.saved());
    if (!saved) return outcome(false, "nothing was saved");
    await open(page);
    const how: string = await page.evaluate(() => spike.loadSaved());
    await page.waitForTimeout(250);
    const loaded = await current(page);
    await click(page, p.street);
    const extended = await current(page);
    await button(page, "Ongedaan maken");
    await button(page, "Ongedaan maken");
    const undone = await current(page);
    const restored = same(loaded.line, saved.line) && same(loaded.waypoints, saved.waypoints);
    const extends_ = extended.lines === 1 && extended.waypoints.length === 4 && startsWith(extended.line, saved.line) && extended.line.length > saved.line.length;
    const undoes = undone.waypoints.length === 2 && undone.line.length > 1 && startsWith(saved.line, undone.line);
    return outcome(
      restored && extends_ && undoes,
      `saved ${saved.waypoints.length} waypoints; loaded with ${how.slice(0, 80)}: line equal ${same(loaded.line, saved.line)}, ${loaded.waypoints.length} waypoints back; after a new point: ${extended.lines} line(s), ${extended.waypoints.length} waypoints; after two undos: ${undone.waypoints.length} waypoints`,
    );
  },
};

async function sizes(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const rows = [];
  for (const rate of [1, 4]) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    for (const size of ["S", "M", "L", "XL"]) {
      for (const dense of [false, true]) {
        const timings = await page.evaluate(([s, d]) => spike.setSize(s, d), [size, dense] as const);
        const smooth = (t: { graphMs: number; indexMs: number; p95Ms: number }) =>
          t.graphMs + t.indexMs < 1000 && t.p95Ms < 16;
        rows.push({ cpuThrottling: rate, ...timings, smooth: { haversine: smooth(timings.haversine), cheapRuler: smooth(timings.cheapRuler) } });
        console.log(`sizes: ${size}${dense ? " dense" : ""} at ${rate}x done`);
      }
    }
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  writeFileSync(
    new URL("timings.json", resultsDir),
    JSON.stringify({ machine: { cpu: os.cpus()[0]?.model, cores: os.cpus().length, platform: `${os.platform()} ${os.arch()}` }, rows }, null, 2),
  );
  const smoothRows = rows.filter((r) => r.smooth.cheapRuler).map((r) => `${r.size}${r.dense ? " dense" : ""} at ${r.cpuThrottling}x`);
  return outcome(true, `smooth with cheapRuler: ${smoothRows.join(", ") || "none"}; see timings.json`);
}

const vite = spawn("pnpm", ["exec", "vite", "--port", String(port), "--strictPort"], {
  cwd: new URL("..", import.meta.url),
  stdio: "ignore",
});
try {
  for (let attempt = 0; ; attempt++) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch (error) {
      if (attempt > 100) throw new Error("Vite did not start", { cause: error });
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  page.setDefaultTimeout(600_000);
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
    if (message.text().startsWith("undo:")) undoNotes.push(message.text());
  });

  const results: { editor: string; id: string; result: string; note: string }[] = [];
  let probes: Probes | null = null;
  try {
    await open(page);
    probes = await page.evaluate(() => spike.probes);
  } catch {
    console.log("The page has no window.spike", consoleErrors.slice(0, 5));
  }
  const ids = [...Object.keys(checks), ...(editor === "snap" ? ["sizes"] : [])].filter(
    (id) => !only || only.includes(id),
  );
  for (const id of ids) {
    let result: Outcome;
    try {
      if (!probes) throw new Error("no window.spike");
      result = id === "sizes" ? await sizes(page) : await checks[id]!(page, probes);
    } catch (error) {
      result = outcome(false, `error: ${(error as Error).message.split("\n")[0]}`);
    }
    if (id !== "sizes") await page.screenshot({ path: new URL(`${editor}-${id}.png`, resultsDir).pathname });
    results.push({ editor, id, ...result });
    console.log(`${result.result.toUpperCase()} ${id}: ${result.note}`);
  }
  await browser.close();

  const file = new URL("checks.json", resultsDir);
  const earlier: typeof results = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  const kept = earlier.filter((e) => !results.some((r) => r.editor === e.editor && r.id === e.id));
  writeFileSync(file, JSON.stringify([...kept, ...results], null, 2));
} finally {
  vite.kill();
}
