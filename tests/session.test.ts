import { describe, expect, it } from "vitest";
import { openCase } from "../engine/public";
import { caseFiles, openSession as open, openToy } from "./session.helpers";

const NS = "case-000";
const MAIN_CAM = `${NS}:src.main_st_camera`;

/** Keys that only hidden data has. Anything the session returns must be free of them. */
const HIDDEN_KEYS = ["derivedFrom", "charges", "came_from", "needsSearch", "improperRequests", "relevance", "identifies", "requestSeq", "evidenceProvenance", "counters", "firedRules", "ruleState", "appendedEvents", "facts", "knowledge", "secrets", "motivations", "caseRole", "profile", "payload", "unseen", "concealed", "truth", "world", "supports", "stance", "cooperation", "disclosure", "lieWith", "told", "availableWhen", "interview", "outcome", "established", "matters", "matter", "clears", "claims", "absences", "priority"];

function hiddenKeysIn(value: unknown, path = "$", out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v, i) => hiddenKeysIn(v, `${path}[${i}]`, out));
  else if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      if (HIDDEN_KEYS.includes(k)) out.push(`${path}.${k}`);
      hiddenKeysIn(v, `${path}.${k}`, out);
    }
  }
  return out;
}

describe("Session (UI facade)", () => {
  it("opens a case and reports load errors instead of throwing", () => {
    const s = open();
    expect(s.caseInfo()).toMatchObject({ id: NS, timeLimit: 2880 });
    expect(s.caseInfo().subsystems.map((x) => x.label)).toContain("CCTV");
    const files = caseFiles("cases/case-000");
    const broken = { ...files, case: { ...files.case, manifest: { path: "manifest.json", data: { ...(files.case.manifest.data as object), subsystems: ["cctvv"] } } } };
    const r = openCase(broken);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.message)).toContainEqual(expect.stringMatching(/Unknown subsystem "cctvv" \(did you mean "cctv"\?\)/));
  });

  it("plays a case: visit, request footage, wait for the inbox", () => {
    const s = open();
    let notified = 0;
    s.subscribe(() => notified++);
    const before = s.player();
    expect(s.player()).toBe(before); // stable snapshot until something changes
    expect(s.act({ action: "campaign:act.visit", target: `${NS}:loc.main_street` }).ok).toBe(true);
    expect(s.player()).not.toBe(before);
    const r = s.act({ action: "campaign:act.request_footage", target: MAIN_CAM, window: { from: s.parseTime("D-1 23:00") as number, to: -360 } });
    expect(r).toMatchObject({ ok: true, result: { code: "ok" } });
    expect(s.wait("inbox").ok).toBe(true);
    expect(notified).toBe(3);
    const p = s.player();
    expect(p.inbox).toHaveLength(1);
    const items = p.inbox[0]!.evidence.map((id) => p.evidence[id]!.item);
    expect(items.some((v) => v.data["plate"] === "TOY-001")).toBe(true);
    expect(s.evidenceColumns("cctv", "vehicle")!.columns.map((c) => c.key)).toContain("plate");
    expect(Object.isFrozen(p)).toBe(true);
  });

  it("refuses bad commands with reasons and changes nothing", () => {
    const s = open();
    const before = s.player();
    const r = s.act({ action: "campaign:act.request_footage", target: MAIN_CAM, window: { from: -480, to: -360 } });
    expect(r.ok).toBe(false);
    expect(s.player()).toBe(before);
    expect(s.wait("inbox").ok).toBe(false);
  });

  it("formats and parses day notation both ways", () => {
    const s = open();
    for (const t of [-1441, -480, -1, 0, 59, 1500]) expect(s.parseTime(s.formatTime(t))).toBe(t);
    expect(s.formatTime(-480)).toBe("D-1 23:00");
    expect(s.parseTime("yesterday")).toMatchObject({ error: expect.any(String) });
  });

  it("shows entity cards only for known entities, with public attributes only", () => {
    const s = open();
    expect(s.entityCard(`${NS}:veh.van`)).toEqual({ id: `${NS}:veh.van`, kind: "vehicle", label: "white van TOY-001 (OH)", attrs: { bodyType: "van", color: "white", plate: "TOY-001", plateState: "OH" } });
    expect(s.entityCard(`${NS}:char.neighbor`)).toBeUndefined(); // not known at the start
    const cam = s.act({ action: "campaign:act.visit", target: `${NS}:loc.main_street` }) && s.entityCard(MAIN_CAM);
    expect(cam?.attrs).toEqual({}); // quality and retention are not public
  });

  it("browses held records across kinds: search, pivot, group, nearby, saved filters", () => {
    const s = open();
    s.act({ action: "campaign:act.visit", target: `${NS}:loc.main_street` });
    s.act({ action: "campaign:act.request_footage", target: MAIN_CAM, window: { from: -480, to: -360 } });
    s.act({ action: "campaign:act.registration_lookup", query: { plate: "TOY-001" } });
    s.wait("inbox");
    const p = s.player();
    const item = (id: string) => p.evidence[id as keyof typeof p.evidence]!.item;

    // The van, by its plate, on camera and in the registry; and the registry is now a known source.
    const van = s.involving(`${NS}:veh.van`);
    expect(new Set(van.rows.map((r) => item(r.id).subtype))).toEqual(new Set(["vehicle", "registration"]));
    expect(van.rows.every((r) => r.matches.some((m) => m.via === "plate"))).toBe(true);
    const reg = van.rows.map((r) => item(r.id)).find((v) => v.subtype === "registration")!;
    expect(s.entityCard(reg.source)?.label).toBe("Motor vehicle registry");
    expect(s.cellText(reg, s.columnsOf(reg).find((c) => c.key === "owner")!)).toBe("The Bakery");
    expect(s.summary(reg)).toMatch(/Registered owner: The Bakery/);

    // Text search spans kinds; group by plate counts the van once per record.
    expect(s.query({ text: "TOY-001" }).rows).toHaveLength(van.rows.length);
    const groups = s.groupBy({}, "plate");
    expect(groups.find((g) => g.value === "TOY-001")).toMatchObject({ count: van.rows.length });
    expect(groups.find((g) => g.value === "TOY-001")!.sources).toEqual(expect.arrayContaining(["Motor vehicle registry"]));

    // Nearby on the camera record lists other camera records only within the span.
    const onCam = van.rows.map((r) => item(r.id)).find((v) => v.subtype === "vehicle")!;
    for (const r of s.nearby(onCam.id, 30, "source")) expect(Math.abs(r.offset)).toBeLessThanOrEqual(30);

    // An unknown entity matches nothing and is reported.
    expect(s.involving(`${NS}:char.neighbor`)).toMatchObject({ rows: [], unknown: [`${NS}:char.neighbor`] });

    // Saved filters: no time passes.
    const clock = s.player().clock;
    expect(s.saveQuery("The van", { involving: [`${NS}:veh.van`] }).ok).toBe(true);
    expect(s.player().savedQueries).toEqual([{ id: "q1", name: "The van", query: { involving: [`${NS}:veh.van`] } }]);
    expect(s.player().clock).toBe(clock);
    expect(s.deleteQuery("q1").ok).toBe(true);
    expect(s.player().savedQueries).toEqual([]);
    expect(s.reliabilityLabel(0.99)).toBe("high");
    expect(s.reliabilityLabel(0.7)).toBe("fair");
  });

  it("keeps a timeline: drafts from records, entries, layout and backlinks", () => {
    const s = open();
    s.act({ action: "campaign:act.visit", target: `${NS}:loc.main_street` });
    s.act({ action: "campaign:act.request_footage", target: MAIN_CAM, window: { from: -480, to: -360 } });
    s.wait("inbox");
    const p = s.player();
    const vanOnCam = Object.values(p.evidence).find((e) => e.item.data["plate"] === "TOY-001")!.item;

    const draft = s.draftFromRecord(vanOnCam.id)!;
    expect(draft).toMatchObject({ lane: "unverified", from: vanOnCam.eventTime, place: `${NS}:loc.main_street`, evidence: [vanOnCam.id] });
    expect(draft.text).toMatch(/TOY-001/);
    for (const id of draft.entities ?? []) expect(s.entityCard(id)).toBeDefined(); // only what the player knows
    expect(s.draftFromRecord(`${NS}:ev.nope`)).toBeUndefined();

    const clock = s.player().clock;
    expect(s.addTimelineEntry({ ...draft, lane: "confirmed", entities: [`${NS}:veh.van`] }).ok).toBe(true);
    expect(s.addTimelineEntry({ lane: "hypothesis", from: vanOnCam.eventTime!, text: "Van at the river", place: `${NS}:loc.river_lot`, entities: [`${NS}:veh.van`] }).ok).toBe(true);
    expect(s.addTimelineEntry({ lane: "confirmed", from: 0, text: "no records" })).toMatchObject({ ok: false, errors: [expect.stringMatching(/needs at least one record/)] });
    expect(s.player().clock).toBe(clock);
    expect(s.player().timeline.map((e) => e.id)).toEqual(["t1", "t2"]);

    const v = s.timeline();
    expect(v.conflicts).toEqual([["t1", "t2"]]);
    expect(v.rows).toHaveLength(1);
    expect(s.entriesLinking(vanOnCam.id).map((e) => e.id)).toEqual(["t1"]);
    expect(s.editTimelineEntry("t2", { lane: "hypothesis", from: vanOnCam.eventTime! + 120, text: "Later at the river", place: `${NS}:loc.river_lot`, entities: [`${NS}:veh.van`] }).ok).toBe(true);
    expect(s.timeline().conflicts).toEqual([]);
    expect(s.timeline({ gapMinutes: 60 }).rows.map((r) => r.kind)).toEqual(["entries", "gap", "entries"]);
    expect(s.deleteTimelineEntry("t2").ok).toBe(true);
    expect(s.player().timeline).toHaveLength(1);
  });

  it("saves and continues a game; refuses a save that doesn't fit", () => {
    const s = open();
    s.act({ action: "campaign:act.visit", target: `${NS}:loc.main_street` });
    s.addTimelineEntry({ lane: "hypothesis", from: -400, text: "The van left early" });
    const blob = s.save();
    expect(typeof blob).toBe("string");

    const r = openCase(caseFiles("cases/case-000"), { save: blob });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.session.player()).toEqual(s.player());
    expect(r.session.offers()).toEqual(s.offers());
    // Both continue the same way.
    expect(r.session.wait(30).ok && s.wait(30).ok).toBe(true);
    expect(r.session.player()).toEqual(s.player());

    const other = openCase(caseFiles("cases/case-002"), { save: blob });
    expect(other).toMatchObject({ ok: false, errors: [{ file: "save", message: expect.stringMatching(/for case-000, not case-002/) }] });
    const damaged = openCase(caseFiles("cases/case-000"), { save: "{oops" as never });
    expect(damaged).toMatchObject({ ok: false, errors: [{ file: "save", message: expect.stringMatching(/damaged/) }] });
    const files = caseFiles("cases/case-000");
    const changed = { ...files, case: { ...files.case, manifest: { path: "manifest.json", data: { ...(files.case.manifest.data as object), timeLimit: 4320 } } } };
    expect(openCase(changed, { save: blob })).toMatchObject({ ok: false, errors: [{ file: "save", message: expect.stringMatching(/changed since the save/) }] });
  });

  it("workspace changes keep the copies of records they leave alone, and never show a change made outside", () => {
    const s = openToy();
    const [a, b] = Object.keys(s.player().evidence) as [string, string];
    const held = (id: string) => s.player().evidence[id as never] as { item: { data: object }; flagged: boolean };
    const before = { all: s.player().evidence, a: held(a), b: held(b) };
    s.addToBoard({ kind: "text", text: "x" });
    expect(s.player().evidence).toBe(before.all);
    s.markRecord(a, { flagged: true });
    expect(held(a)).toEqual({ ...before.a, flagged: true });
    expect(before.a.flagged).toBe(false);
    expect(held(b)).toBe(before.b);
    // The actions on offer are the same through all that, and worked out again after acting.
    const offers = s.offers();
    s.setNote(`${NS}:veh.van`, "seen twice");
    expect(s.offers()).toEqual(offers);
    const fresh = openCase(caseFiles("cases/case-000"), { save: s.save() });
    expect(fresh.ok && fresh.session.offers()).toEqual(offers);
    // Acting copies everything, so nothing the UI holds is the engine's own.
    s.wait(5);
    expect(held(b)).not.toBe(before.b);
    expect(held(b)).toEqual(before.b);
  });

  it("the board, the notebook and the records offered for a connection carry nothing hidden", () => {
    const s = openToy();
    const record = s.query({ text: "TOY-001" }).rows[0]!.id;
    const done = [
      s.addToBoard({ kind: "entity", entity: `${NS}:veh.van` }),
      s.addToBoard({ kind: "entity", entity: `${NS}:loc.main_street` }),
      s.addToBoard({ kind: "record", evidence: record }),
      s.connect({ from: "b1", to: "b2", basis: "evidence", evidence: [record] }),
      s.addNotebookEntry({ kind: "question", text: "Why here?", evidence: [record] }),
      s.markRecord(record, { flagged: true, tags: ["van"] }),
    ];
    expect(done.map((d) => d.ok)).toEqual(done.map(() => true));
    const seen = [s.boardCards(), s.recordsFor("b1", "b2"), s.recordsFor("b1", "b3"), s.notebook(), s.tags(), s.player()];
    expect(hiddenKeysIn(seen)).toEqual([]);
    expect(JSON.stringify(seen)).not.toMatch(/:fact\.|:evt\.|:rule\.|misleading/);
  });

  it("interviews: questions, answers and transcripts, without what the person knows or feels", () => {
    const s = open();
    expect(s.ask({ topic: "campaign:topic.about", subject: `${NS}:veh.van` })).toMatchObject({ ok: false });
    const seen: unknown[] = [s.interviewQuestions(), s.act({ action: "campaign:act.interview", target: `${NS}:char.employee` })];
    const before = s.interviewQuestions();
    const lie = s.ask({ topic: "campaign:topic.about", subject: `${NS}:veh.van`, press: true });
    expect(lie).toMatchObject({ ok: true, result: { code: "ok", evidence: [`${NS}:ev.r0_1`] } });
    expect(s.interviewQuestions()).toEqual(before);
    seen.push(lie, s.showRecord(`${NS}:ev.r0_1`), s.endInterview(), s.interviewQuestions(), s.player(), s.personPage(`${NS}:char.employee`));
    expect(s.player().interviews).toMatchObject([{ endedBy: "player", exchanges: [{ kind: "opening" }, { kind: "press" }, { kind: "show" }] }]);
    // Their statement is on their page, like everyone's would be.
    const said = s.personPage(`${NS}:char.employee`)!.sections.flatMap((x) => x.fields).find((f) => f.id === "statements")!;
    expect(said.values.map((v) => v.text)).toEqual(["I was home all night. Ask anyone."]);
    expect(hiddenKeysIn(seen)).toEqual([]);
    const text = JSON.stringify(seen);
    expect(text).not.toMatch(/:fact\.|:evt\.|:rule\.|misleading/);
  });

  it("report: findings in words, checks to cite, and a debrief with grades and nothing else", () => {
    const s = openToy();
    const desk = s.reportDesk()!;
    expect(desk.questions).toEqual(["Who took the bakery's van, and where did they leave it?"]);
    expect(desk.offenses.map((o) => o.name)).toContain("Vehicle theft");
    const record = Object.values(s.player().evidence).find((e) => e.item.data["plate"] === "TOY-001")!.item.id;
    const answers = { who: [`${NS}:char.employee`], what: [`${NS}:veh.van`], from: [`${NS}:loc.bakery`], when: -415 };
    expect(s.findingText({ sentence: "took", answers: answers as never })).toBe("Toy Employee took white van TOY-001 (OH) from Bakery, around D0 00:05.");
    expect(s.findingText({ sentence: "took", answers: {} })).toBe("… took … from …, around ….");
    expect(s.findingText({ sentence: "", answers: {} })).toBe("");
    const checks = s.citableChecks();
    expect(checks).toMatchObject([{ seq: 1, window: { from: -480, to: -360 } }]);
    expect(checks[0]!.records).toBe(Object.keys(s.player().evidence).length);
    expect(checks[0]!.label).toMatch(/^Request camera footage: /);

    expect(s.addFinding({ sentence: "took", answers: answers as never, evidence: [record], inReport: true })).toEqual({ ok: true });
    expect(s.addFinding({ sentence: "kept_at", answers: { what: [`${NS}:veh.van`], where: [`${NS}:loc.impound_lot`] } as never, inReport: true }).ok).toBe(true);
    expect(s.addFinding({ sentence: "took", answers: {} })).toMatchObject({ ok: false });
    const f2 = s.player().findings[1]!;
    const asTheory = { sentence: f2.sentence, answers: f2.answers, inReport: false };
    expect([s.editFinding("f2", asTheory).ok, s.editFinding("f2", { ...asTheory, inReport: true }).ok, s.deleteFinding("f9").ok]).toEqual([true, true, false]);
    expect(s.debrief()).toBeUndefined();
    const seen: unknown[] = [desk, checks, s.player()];

    expect(s.fileReport()).toEqual({ ok: true });
    expect(s.fileReport()).toMatchObject({ ok: false });
    const d = s.debrief()!;
    expect(Object.keys(d).sort()).toEqual(["at", "by", "ending", "report"]);
    expect(Object.keys(d.report!).sort()).toEqual(["filedAt", "findings", "hints", "missing", "overall"]);
    // One is proven, the other wrong: the grade is all that says so.
    expect(d.report!.findings).toEqual([{ id: "f1", grade: "supported" }, { id: "f2", grade: "unsupported" }]);
    expect(d.report!.hints.length).toBeGreaterThan(0);
    for (const h of d.report!.hints) expect(h).toEqual(expect.any(String));
    // Which ending it was is told in words, never by its id.
    expect(s.player().ended).toEqual({ at: 2880, by: "filed" });
    seen.push(d, s.player());
    expect(hiddenKeysIn(seen)).toEqual([]);
    expect(JSON.stringify(seen)).not.toMatch(/:fact\.|:evt\.|:rule\.|:outcome\.|misleading/);

    const again = openCase(caseFiles("cases/case-000"), { save: s.save() });
    if (!again.ok) throw new Error(JSON.stringify(again.errors));
    expect(again.session.debrief()).toEqual(d);
    expect(again.session.player().ended).toEqual({ at: 2880, by: "filed" });
  });

  it("never hands out hidden data", () => {
    const s = open();
    const seen: unknown[] = [s.caseInfo(), s.offers()];
    const steps = [
      s.act({ action: "campaign:act.visit", target: `${NS}:loc.main_street` }),
      s.act({ action: "campaign:act.request_footage", target: MAIN_CAM, window: { from: -480, to: -360 } }),
      s.act({ action: "campaign:act.registration_lookup", query: { plate: "TOY-001" } }),
      s.act({ action: "campaign:act.interview", target: `${NS}:char.employee` }),
      s.act({ action: "campaign:act.license_lookup", target: `${NS}:char.employee` }),
      s.act({ action: "campaign:act.police_check", target: `${NS}:char.employee` }),
      s.wait("inbox"),
      s.wait(600),
    ];
    seen.push(s.people(), s.people().map((p) => s.personPage(p.id)), s.setNote(`${NS}:char.employee`, "note"));
    seen.push(steps, s.player(), s.offers(), s.evidenceKinds());
    for (const id of s.player().knownEntities) seen.push(s.entityCard(id), s.involving(id));
    const first = Object.keys(s.player().evidence)[0]!;
    for (const key of ["@source", "@place", "@person", "@day", "@kind", "plate"]) seen.push(s.groupBy({}, key));
    seen.push(s.nearby(first, 120, "place"), s.nearby(first, 120, "source"));
    const draft = s.draftFromRecord(first)!;
    seen.push(draft, s.addTimelineEntry(draft), s.timeline(), s.entriesLinking(first));
    expect(steps.every((x) => x.ok)).toBe(true);
    expect(hiddenKeysIn(seen)).toEqual([]);
    // The session object itself exposes no fields (ES private state).
    expect(Object.keys(s)).toEqual([]);
    expect(JSON.stringify(s)).toBe("{}");
  });
});
