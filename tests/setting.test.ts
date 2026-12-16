import { cpSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkCase } from "../compiler/check-case";
import { readSettingDir } from "../compiler/read-case";
import { buildCase, type RawCaseFiles } from "../engine/load/case-package";
import type { LoadError } from "../engine/load/errors";
import { makeTravelTime } from "../engine/model/travel";
import { fileData, loadRaw, loadStandardActions, loadWorldRules, toyRaw, TOY_CASE_DIR, WORLD_RULES_PATH } from "./helpers";

const SETTINGS = "tests/fixtures/settings";
const ROOT = `${SETTINGS}/toy_town`;
const HALL = "campaign:loc.town_hall";
const SQUARE = "campaign:loc.town_square";
const CAMERA = "campaign:src.square_camera";

const rules = loadWorldRules();
const standard = loadStandardActions();

function toyTown() {
  const r = readSettingDir(ROOT, ROOT);
  if (!r.setting || r.errors.length) throw new Error(JSON.stringify(r.errors));
  return JSON.parse(JSON.stringify(r.setting)) as NonNullable<RawCaseFiles["setting"]>;
}

/** case-000 set in Toy Town: the station is a road away from the town hall. */
function townRaw(): RawCaseFiles {
  const raw = toyRaw();
  fileData(raw, "manifest.json").setting = "toy_town";
  delete fileData(raw, "manifest.json").plates;
  fileData(raw, "world/travel.json").travel.push({ between: ["case-000:loc.station", HALL], minutes: 7 });
  raw.setting = toyTown();
  return raw;
}

function errorsOf(raw: RawCaseFiles): LoadError[] {
  const r = buildCase(raw, rules, undefined, standard);
  expect(r.ok, "expected the case to fail").toBe(false);
  return r.ok ? [] : r.errors;
}

function expectError(errors: LoadError[], file: string, path: string, message: RegExp) {
  const hit = errors.find((e) => e.file === file && e.path === path && message.test(e.message));
  expect(hit, `no error at ${file}: ${path} matching ${message}\ngot:\n${errors.map((e) => `${e.file}: ${e.path}: ${e.message}`).join("\n")}`).toBeDefined();
}

describe("a case set in a shared setting", () => {
  const c = loadRaw(townRaw());

  it("merges the setting's places, sources and roads into the case", () => {
    expect(c.setting).toMatchObject({ id: "toy_town", name: "Toy Town (test fixture)" });
    expect(c.entities.get(SQUARE)?.kind).toBe("location");
    expect(c.entities.get(CAMERA)?.links).toEqual([{ rel: "covers", to: SQUARE }]);
    const travel = makeTravelTime(c.travel, rules.travel.defaultMinutes);
    expect(travel("case-000:loc.station", SQUARE)).toBe(12); // case road 7 + setting road 5 ("5m")
  });

  it("points origins at the setting's files", () => {
    expect(c.origins.get(SQUARE)).toEqual({ file: `${ROOT}/world/places.json`, path: "entities[1]" });
  });

  it("applies the setting's overrides before the case's", () => {
    expect(c.worldRules.retention["cctv_town_square"]).toBe(10080);
    const raw = townRaw();
    fileData(raw, "overrides/retention.json").overrides.push({ rule: "retention.cctv_town_square", value: 4320, reason: "This case's week: the server was down." });
    expect(loadRaw(raw).worldRules.retention["cctv_town_square"]).toBe(4320);
  });

  it("lets the case refer to setting entities anywhere ids go", () => {
    const raw = townRaw();
    fileData(raw, "manifest.json").knownAtStart.push(SQUARE, CAMERA);
    fileData(raw, "truth/events.json").events.push({ id: "case-000:evt.at_square", t: -100, type: "sighting", actors: ["case-000:char.neighbor"], location: SQUARE, tags: ["background"] });
    expect(loadRaw(raw).manifest.knownAtStart).toContain(CAMERA);
  });

  it("leaves a case without a setting unchanged", () => {
    expect(loadRaw(toyRaw()).setting).toBeUndefined();
  });
});

describe("setting load errors", () => {
  it("setting data uses campaign ids and can't refer to case data", () => {
    const raw = townRaw();
    const places = raw.setting!.files.find((f) => f.path === "world/places.json")!.data as { entities: { id: string; links?: unknown[] }[] };
    places.entities.push({ id: "case-000:loc.annex", links: [] } as never);
    (places.entities[places.entities.length - 1] as Record<string, unknown>)["kind"] = "location";
    places.entities[0]!.links = [{ rel: "next_to", to: "case-000:loc.bakery" }];
    const e = errorsOf(raw);
    expectError(e, `${ROOT}/world/places.json`, "entities[4].id", /defined by a setting, so it uses the campaign namespace/);
    expectError(e, `${ROOT}/world/places.json`, "entities[0].links[0].to", /Setting data can't refer to case data/);
  });

  it("a case can't define campaign ids, and campaign entities must exist", () => {
    const raw = townRaw();
    fileData(raw, "world/entities.json").entities.push({ id: "campaign:loc.pier", kind: "location" });
    fileData(raw, "manifest.json").knownAtStart.push("campaign:loc.library");
    const e = errorsOf(raw);
    expectError(e, "world/entities.json", `entities[${fileData(raw, "world/entities.json").entities.length - 1}].id`, /must use its namespace/);
    expectError(e, "manifest.json", `knownAtStart[${fileData(raw, "manifest.json").knownAtStart.length - 1}]`, /setting "toy_town" doesn't define it/);
  });

  it("campaign entities without a setting say how to get one", () => {
    const raw = toyRaw();
    fileData(raw, "manifest.json").knownAtStart.push(SQUARE);
    expectError(errorsOf(raw), "manifest.json", `knownAtStart[${fileData(raw, "manifest.json").knownAtStart.length - 1}]`, /name a setting in manifest\.json/);
  });

  it("the manifest's setting must be the one loaded", () => {
    const missing = toyRaw();
    fileData(missing, "manifest.json").setting = "toy_town";
    expectError(errorsOf(missing), "manifest.json", "setting", /Setting "toy_town" was not loaded/);

    const other = townRaw();
    fileData(other, "manifest.json").setting = "elsewhere";
    expectError(errorsOf(other), `${ROOT}/setting.json`, "id", /This is setting "toy_town", but the case's manifest names "elsewhere"/);
  });

  it("settings hold only shared data: places, things, people, roads, overrides and names", () => {
    const raw = townRaw();
    raw.setting = { ...raw.setting!, files: [...raw.setting!.files, { path: "truth/events.json", data: { events: [] } }, { path: "world/more.json", data: { additions: [] } }] };
    const e = errorsOf(raw);
    expectError(e, `${ROOT}/truth/events.json`, "", /Not part of the setting package\. Data files go in: world, overrides, vocabulary/);
    expectError(e, `${ROOT}/world/more.json`, "additions", /"world\/" files in a setting may hold only: entities, characters, travel/);
  });

  it("day notation has no meaning in a setting", () => {
    const raw = townRaw();
    const places = raw.setting!.files.find((f) => f.path === "world/places.json")!.data as { travel: { minutes: unknown }[] };
    places.travel[0]!.minutes = "five";
    expectError(errorsOf(raw), `${ROOT}/world/places.json`, "travel[0].minutes", /Not a duration/);
  });
});

describe("case:check reads the setting from disk", () => {
  const dir = mkdtempSync(join(tmpdir(), "setting-case-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("finds settings/<id>/ and reports the setting", () => {
    const caseDir = join(dir, "case-000");
    cpSync(TOY_CASE_DIR, caseDir, { recursive: true });
    const manifestPath = join(caseDir, "manifest.json");
    const m = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
    m["setting"] = "toy_town";
    delete m["plates"];
    writeFileSync(manifestPath, JSON.stringify(m));
    const r = checkCase(caseDir, WORLD_RULES_PATH, { settingsDir: SETTINGS });
    expect(r.errors).toEqual([]);
    expect(r.text).toMatch(/setting\s+toy_town "Toy Town \(test fixture\)"/);
  });
});
