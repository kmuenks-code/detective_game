import { describe, expect, it } from "vitest";
import { readJsonFile } from "../compiler/read-case";
import { buildFor, heightBand } from "../engine/model/person";
import { isGeneratedId } from "../engine/model/ids";
import { openCase, type PersonPage, type Session } from "../engine/public";
import type { RawCaseFiles } from "../engine/load/case-package";
import { makeRuntime, startGame } from "../engine/runtime/game";
import { readCaseDir } from "../compiler/read-case";
import { STANDARD_ACTIONS_PATH, VOCABULARY_PATH, WORLD_RULES_PATH, bakeRaw, fileData, loadErrors, rulesCopy, toyRaw, toyRuntime } from "./helpers";

/** People pages and the records that fill them (milestone 6.5). */

const NS = "case-000";
const id = (s: string) => `${NS}:${s}`;
const EVENTS = "truth/events.json";

/** The toy case with police events: a report held at the start, an old offense and a field contact. */
function policedRaw(): RawCaseFiles {
  const raw = toyRaw();
  fileData(raw, EVENTS).events.push(
    { id: id("evt.report"), t: "D0 06:30", type: "missing_person_report", actors: [id("char.owner")], payload: { subject: id("char.employee") }, tags: ["core"] },
    { id: id("evt.offense"), t: "D-1100 20:00", type: "criminal_offense", actors: [id("char.employee")], payload: { charge: "Trespassing", level: "misdemeanor", disposition: "fined" }, tags: ["background"] },
    { id: id("evt.contact"), t: "D-400 23:00", type: "police_field_contact", actors: [id("char.employee"), id("char.neighbor")], payload: { outcome: "no arrest" }, tags: ["background"] },
  );
  fileData(raw, "manifest.json").recordsAtStart = [id("evt.report")];
  return raw;
}

function open(raw: RawCaseFiles, save?: string): Session {
  const files = { case: raw, worldRules: readJsonFile(WORLD_RULES_PATH, WORLD_RULES_PATH).file!, actions: readJsonFile(STANDARD_ACTIONS_PATH, STANDARD_ACTIONS_PATH).file!, vocabulary: readJsonFile(VOCABULARY_PATH, VOCABULARY_PATH).file! };
  const r = openCase(files, save === undefined ? {} : { save: save as never });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.session;
}

const field = (p: PersonPage, f: string) => p.sections.flatMap((s) => s.fields).find((x) => x.id === f)!;
const texts = (p: PersonPage, f: string) => field(p, f).values.map((v) => v.text);
const check = (s: Session, action: string, target: string) => {
  const r = s.act({ action: `campaign:act.${action}`, target });
  expect(r.ok, JSON.stringify(r)).toBe(true);
};

describe("descriptions", () => {
  it("gives every character a full description whose parts agree", () => {
    const baked = bakeRaw();
    expect([...baked.characters.keys()].some((x) => !isGeneratedId(x))).toBe(true);
    for (const e of baked.entities.values()) {
      if (e.kind !== "character") continue;
      const { heightCm, weightKg, build, homeAddress } = e.attrs;
      expect(typeof homeAddress, e.id).toBe("string");
      expect(build, e.id).toBe(buildFor(heightCm as number, weightKg as number));
    }
    for (const [k, c] of baked.characters) expect(baked.entities.get(k)).toEqual(c);
  });

  it("keeps authored values", () => {
    const raw = toyRaw();
    const ch = fileData(raw, "world/characters.json").characters[0];
    ch.attrs = { ...ch.attrs, heightCm: 191, weightKg: 70 };
    expect(bakeRaw(raw).characters.get(ch.id)!.attrs).toMatchObject({ heightCm: 191, weightKg: 70, build: "slight" });
  });

  it("leaves the traffic and vehicles as they were", () => {
    const bare = rulesCopy();
    delete bare.background.people;
    delete bare.background.offenses;
    const [a, b] = [bakeRaw(), bakeRaw(toyRaw(), { rules: bare })];
    const traffic = (x: typeof a) => x.events.filter((e) => e.type === "vehicle_pass" && x.generatedBy.has(e.id));
    const vehicles = (x: typeof a) => x.generatedEntities.filter((e) => e.kind === "vehicle");
    expect(traffic(a)).toEqual(traffic(b));
    expect(vehicles(a)).toEqual(vehicles(b));
  });

  it("rejects a weight that doesn't fit the build, or has no height", () => {
    const raw = toyRaw();
    const chars = fileData(raw, "world/characters.json").characters;
    chars[0].attrs = { heightCm: 180, weightKg: 110, build: "slight" };
    chars[1].attrs = { weightKg: 70 };
    const messages = loadErrors(raw).map((e) => e.message);
    expect(messages).toContainEqual(expect.stringMatching(/110 kg at 180 cm is a heavy build, not slight/));
    expect(messages).toContainEqual(expect.stringMatching(/needs a height/));
  });

  it("bands heights as cameras do", () => {
    expect([164, 165, 180, 181].map(heightBand)).toEqual(["short", "average", "average", "tall"]);
  });
});

describe("background offenses", () => {
  it("gives some generated people one, and authored characters none of their own", () => {
    const baked = bakeRaw();
    const offenses = baked.events.filter((e) => e.type === "criminal_offense");
    const people = [...baked.entities.values()].filter((e) => e.kind === "character" && isGeneratedId(e.id));
    expect(offenses.length / people.length).toBeGreaterThan(0.04);
    expect(offenses.length / people.length).toBeLessThan(0.13);
    for (const o of offenses) {
      expect(isGeneratedId(o.actors[0]!)).toBe(true);
      const who = baked.characters.get(o.actors[0]! as never) ?? (baked.entities.get(o.actors[0]!) as never as { profile: { age: number } });
      expect(who.profile.age + o.t / (365 * 1440)).toBeGreaterThanOrEqual(18);
    }
  });
});

describe("records held at the start", () => {
  it("holds the report at T0 with its hidden provenance, the same every time", () => {
    const rt = toyRuntime(policedRaw());
    const s = startGame(rt);
    const ev = Object.values(s.player.evidence);
    expect(ev.map((e) => [e.item.id, e.item.subtype, e.item.legalBasis])).toEqual([[id("ev.start_1"), "missing_person", "none"]]);
    expect(s.world.evidenceProvenance[ev[0]!.item.id]).toMatchObject({ derivedFrom: [id("evt.report")] });
    expect(s.world.evidenceProvenance[ev[0]!.item.id]).not.toHaveProperty("requestSeq");
    expect(startGame(makeRuntime(rt.baked))).toEqual(s);
  });

  it("rejects records it can't hold", () => {
    const at = (change: (raw: RawCaseFiles) => void) => {
      const raw = policedRaw();
      change(raw);
      return loadErrors(raw).map((e) => `${e.path}: ${e.message}`);
    };
    const start = (raw: RawCaseFiles, e: string) => (fileData(raw, "manifest.json").recordsAtStart = [id(e)]);
    expect(at((r) => start(r, "evt.nope")).join("\n")).toMatch(/recordsAtStart\[0\].*evt\.nope/);
    expect(at((r) => start(r, fileData(r, EVENTS).events[0].id.split(":")[1]))).toContainEqual(expect.stringMatching(/No subsystem listed in manifest.json keeps a record/));
    expect(at((r) => (fileData(r, EVENTS).events.find((e: { id: string }) => e.id === id("evt.report")).t = "D1 12:00"))).toContainEqual(expect.stringMatching(/happens after T0/));
  });
});

describe("person pages", () => {
  const EMPLOYEE = id("char.employee");
  const OWNER = id("char.owner");

  it("fills the missing person's page from the report, and the reporter's only with that", () => {
    const s = open(policedRaw());
    const page = s.personPage(EMPLOYEE)!;
    for (const f of ["age", "height", "weight", "build", "address"]) expect(field(page, f).values, f).toHaveLength(1);
    expect(texts(page, "height")[0]).toMatch(/^\d'\d+" \(\d+ cm\), (short|average|tall)$/);
    expect(texts(page, "weight")[0]).toMatch(/^\d+ lb \(\d+ kg\)$/);
    expect(field(page, "age").values[0]!.evidence).toEqual([id("ev.start_1")]);
    expect(texts(page, "relationships")[0]).toMatch(/reported them missing/);
    const other = s.personPage(OWNER)!;
    expect(texts(other, "relationships")[0]).toMatch(/reported missing by this person/);
    for (const f of ["age", "height", "weight", "offenses", "contacts"]) expect(field(other, f), f).toEqual({ id: f, label: expect.any(String), values: [] });
  });

  it("shows the same fields for everyone, and nobody the player doesn't know", () => {
    const s = open(policedRaw());
    const shape = (p: PersonPage) => p.sections.map((x) => [x.id, x.fields.map((f) => f.id)]);
    const shapes = s.people().map((p) => shape(s.personPage(p.id)!));
    expect(shapes.length).toBeGreaterThan(1);
    for (const x of shapes) expect(x).toEqual(shapes[0]);
    expect(s.people().map((p) => p.id)).not.toContain(id("char.neighbor"));
    expect(s.personPage(id("char.neighbor"))).toBeUndefined();
    expect(s.personPage(id("loc.bakery"))).toBeUndefined();
  });

  it("merges records that agree, naming both", () => {
    const s = open(policedRaw());
    check(s, "license_lookup", EMPLOYEE);
    const page = s.personPage(EMPLOYEE)!;
    expect(field(page, "height").values).toHaveLength(1);
    expect(field(page, "height").values[0]!.evidence).toHaveLength(2);
  });

  it("a police check fills offenses and contacts, names everyone present, and dates old things in words", () => {
    const s = open(policedRaw());
    check(s, "police_check", EMPLOYEE);
    const page = s.personPage(EMPLOYEE)!;
    expect(texts(page, "offenses")).toEqual(["Trespassing, misdemeanor, fined, about 3 years ago"]);
    const [them, neighbor] = [EMPLOYEE, id("char.neighbor")].map((x) => s.people().find((p) => p.id === x)!.label);
    expect(texts(page, "contacts")).toEqual([`no arrest, about 13 months ago, with ${neighbor}`]);
    // The other person there is now known, and the contact is on their page too.
    expect(s.people().map((p) => p.id)).toContain(id("char.neighbor"));
    expect(texts(s.personPage(id("char.neighbor"))!, "contacts")).toEqual([`no arrest, about 13 months ago, with ${them}`]);
  });

  it("a check that finds nothing says so, with its time, and only on that person's page", () => {
    const s = open(policedRaw());
    check(s, "police_check", OWNER);
    const page = s.personPage(OWNER)!;
    expect(field(page, "offenses")).toMatchObject({ values: [], nothingOnFileAt: expect.any(Number) });
    expect(field(page, "contacts").nothingOnFileAt).toBeDefined();
    expect(field(page, "height")).not.toHaveProperty("nothingOnFileAt");
    expect(field(s.personPage(EMPLOYEE)!, "offenses")).not.toHaveProperty("nothingOnFileAt");
  });

  it("keeps notes through a save, takes no time, and refuses notes on the unknown", () => {
    const s = open(policedRaw());
    const clock = s.player().clock;
    expect(s.setNote(OWNER, "Seemed nervous").ok).toBe(true);
    expect(s.player().clock).toBe(clock);
    expect(open(policedRaw(), s.save()).personPage(OWNER)!.notes).toBe("Seemed nervous");
    expect(s.setNote(OWNER, " ").ok).toBe(true);
    expect(s.personPage(OWNER)!.notes).toBe("");
    expect(s.setNote(id("char.neighbor"), "?")).toMatchObject({ ok: false });
  });
});

describe("case 001: who is the driver at the depot?", () => {
  const ns = (x: string) => `case-001:${x}`;

  it("opens with Daniel's description and a blank page for Erin", () => {
    const { raw, errors } = readCaseDir("cases/case-001");
    if (!raw) throw new Error(JSON.stringify(errors));
    const s = open(raw);
    const daniel = s.personPage(ns("char.daniel"))!;
    expect(texts(daniel, "height")).toEqual([`6'0" (183 cm), tall`]);
    expect(texts(daniel, "weight")).toEqual(["150 lb (68 kg)"]);
    expect(texts(daniel, "build")).toEqual(["slight"]);
    expect(texts(daniel, "address")).toEqual(["Linden Court, Apt 3"]);
    expect(texts(daniel, "job")).toHaveLength(1);
    expect(texts(daniel, "relationships")[0]).toMatch(/sibling/);
    expect(field(s.personPage(ns("char.erin"))!, "height").values).toEqual([]);

    // The footage and the report use the same words, so the driver isn't Daniel.
    // His plate turns up at the bus depot, so the player goes there and finds the camera.
    const from = s.parseTime("D0 00:15") as number;
    expect(s.act({ action: "campaign:act.search_plate_reads", query: { plate: "HKM-3082" }, window: { from: from - 1440, to: from + 60 } }).ok).toBe(true);
    if (s.player().pendingRequests.length) s.wait("inbox");
    check(s, "visit", "campaign:loc.bus_depot_lot");
    expect(s.act({ action: "campaign:act.request_footage", target: "campaign:src.depot_cam", window: { from, to: from + 15 } }).ok).toBe(true);
    expect(s.wait("inbox").ok).toBe(true);
    const p = s.player();
    const driver = Object.values(p.evidence).find((e) => e.item.subtype === "person")!.item;
    expect(driver.data).toMatchObject({ height: "average", build: "heavy", name: null });
  });
});
