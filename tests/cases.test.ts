import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { caseDirs, checkCase, loadCaseDir } from "../compiler/check-case";
import { newCase } from "../compiler/new-case";
import { listVocabulary } from "../compiler/vocab-list";
import { makeRuntime } from "../engine/runtime/game";
import { I, run } from "./helpers";

/**
 * What every case must pass, whatever it is about. Cases are found by folder, so a new one is
 * tested from the day it is added, with nothing to change here.
 */

const CASES = caseDirs();

describe.each(CASES)("%s", (dir) => {
  it("loads, bakes and validates, on its own seed and three others, the same every time", () => {
    const first = checkCase(dir, undefined, { seeds: 3 });
    expect(first.errors, first.text).toEqual([]);
    expect(first.baked!.manifest.id).toBe(dir.split("/").at(-1));
    expect(checkCase(dir).baked!.bake.hash).toBe(first.baked!.bake.hash);
  }, 180_000);
});

describe("starting a new case", () => {
  const casesDir = mkdtempSync(join(tmpdir(), "new-case-"));
  afterAll(() => rmSync(casesDir, { recursive: true, force: true }));
  const settings = ["tests/fixtures/settings/toy_town", ...readdirSync("settings").map((s) => `settings/${s}`)];

  it("gives a case of its own that loads and can be played to the end", () => {
    const r = newCase({ id: "case-901", casesDir });
    const report = checkCase(r.dir!, undefined, { seeds: 1 });
    expect(report.text).toMatch(/^✓/);
    expect(report.warnings).toEqual([]);
    const rt = makeRuntime(report.baked!);
    const s = run(rt, [I("case-901:char.witness"), { type: "interview_ask", topic: "campaign:topic.about", subject: "case-901:loc.scene", press: false } as never]);
    const said = Object.values(s.player.evidence).find((e) => e.item.subtype === "statement")!.item.id;
    const answers = { who: ["case-901:char.culprit"], where: ["case-901:loc.scene"], when: -660 };
    const filed = run(rt, [{ type: "interview_end" }, { type: "finding_add", finding: { sentence: "searched", answers, evidence: [said], inReport: true } }, { type: "file_report" }] as never, {}, s);
    expect(filed.player.ended).toMatchObject({ outcome: "case-901:outcome.solved", by: "filed" });
  });

  it.each(settings)("fits into the setting %s", (path) => {
    const [settingsDir, setting] = [path.slice(0, path.lastIndexOf("/")), path.slice(path.lastIndexOf("/") + 1)];
    const id = `case-91${settings.indexOf(path)}`;
    const r = newCase({ id, setting, casesDir, settingsDir });
    const report = checkCase(r.dir!, undefined, { settingsDir });
    expect(report.errors, report.text).toEqual([]);
    expect(report.baked!.setting?.id).toBe(setting);
  });

  it("starts no earlier than its setting's date", () => {
    const settingsDir = mkdtempSync(join(tmpdir(), "new-setting-"));
    afterAll(() => rmSync(settingsDir, { recursive: true, force: true }));
    const town = join(settingsDir, "later_town");
    newCase({ id: "case-902", casesDir: town }); // any folder will do: only setting.json is read
    writeFileSync(join(town, "setting.json"), JSON.stringify({ schemaVersion: 1, id: "later_town", name: "Later Town", asOf: "2031-05-01", plates: { home: "OH" } }));
    rmSync(join(town, "case-902"), { recursive: true });
    const r = newCase({ id: "case-903", setting: "later_town", casesDir, settingsDir });
    expect(readFileSync(join(r.dir!, "manifest.json"), "utf8")).toMatch(/"t0Calendar": "2031-05-01T08:00"/);
    expect(checkCase(r.dir!, undefined, { settingsDir }).errors).toEqual([]);
  });

  it("refuses to overwrite, and names what is wrong", () => {
    newCase({ id: "case-904", casesDir });
    expect(newCase({ id: "case-904", casesDir }).error).toMatch(/already exists/);
    expect(newCase({ id: "gallery", casesDir }).error).toMatch(/case-003 \(got "gallery"\)/);
    expect(newCase({ id: "case-905", setting: "atlantis", casesDir }).error).toMatch(/There is no setting "atlantis"/);
  });
});

it("case:vocab lists every name a case can use, its own included", () => {
  const r = loadCaseDir("cases/case-000");
  if (!r.ok) throw new Error("case-000 doesn't load");
  const text = listVocabulary(r.case.vocabulary);
  for (const name of ["vehicle_pass", "death", "arson", "spouse_of", "serialNumber", "phone_carrier", "maintenance_ticket"]) expect(text).toMatch(new RegExp(`^  ${name}\\b`, "m"));
  for (const name of [...r.case.vocabulary.eventTypes.keys(), ...r.case.vocabulary.links.keys()]) expect(text).toContain(`  ${name} (`);
});
