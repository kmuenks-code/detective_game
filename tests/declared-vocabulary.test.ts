import { describe, expect, it } from "vitest";
import { validateCase } from "../compiler/validate";
import type { RawCaseFiles } from "../engine/load/case-package";
import { availableActions, startGame } from "../engine/runtime/game";
import type { GameState, Runtime } from "../engine/runtime/game";
import { bakeRaw, by, fileData, formatErrors, getConsent, loadErrors, loadRaw, loadSharedVocabulary, run, toyRaw, toyRuntime, V } from "./helpers";

/** Vocabulary declared as data (milestone 8b.5): names a case adds without an engine change. */

const id = (s: string) => `case-000:${s}`;
const VOCAB = "vocabulary/library.json";
const OWNER = id("char.owner");
const NEIGHBOR = id("char.neighbor");
const LIBRARY = id("loc.library");
const DESK = id("src.library_desk");

/** The toy case with a library in it: loans, a log of them, and an attribute and a relationship of its own. */
function libraryRaw(): RawCaseFiles {
  const raw = toyRaw();
  raw.files = [
    ...raw.files,
    {
      path: VOCAB,
      data: {
        eventTypes: [
          {
            name: "book_loan",
            presence: "remote",
            requiresLocation: true,
            payload: { reader: { type: "person" }, title: { type: "text" }, copies: { type: "number", optional: true }, condition: { type: "enum", options: ["good", "worn"], optional: true } },
            doc: "A library lends a book.",
          },
        ],
        linkTypes: [{ name: "studies_with", from: ["character"], to: ["character"], relation: { forward: "fellow_student", back: "fellow_student" }, doc: "Takes the same class." }],
        attributes: [{ name: "shelfMark", kinds: ["object"], type: "text", public: true, doc: "Where a book stands." }],
        recordKinds: [
          {
            name: "loan",
            event: "book_loan",
            label: "Library loan",
            columns: [{ from: "reader", label: "Reader" }, { from: "title", label: "Title" }, { from: "copies", label: "Copies" }, { from: "condition", label: "Condition" }, { from: "doer", label: "Lent by" }, { from: "end", label: "Due back" }],
            doc: "The library's loans.",
          },
        ],
      },
    },
    {
      path: "generators/library.json",
      data: {
        generators: [
          {
            id: id("gen.library_loans"),
            type: "record_log",
            kind: "loan",
            location: LIBRARY,
            window: { from: "D-2 00:00", to: "D1 00:00" },
            hours: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "09:00", to: "18:00" }],
            perDay: 20,
            lasts: [10080, 20160],
            doers: 2,
            fields: { reader: { people: 30 }, title: { pick: ["A Field Guide to Birds", "Bread at Home"] }, copies: { range: [1, 2], share: 0.2 } },
          },
        ],
      },
    },
  ];
  const { entities } = fileData(raw, "world/entities.json");
  entities.push(
    { id: LIBRARY, kind: "location", attrs: { name: "Library" }, links: [{ rel: "served_by", to: id("src.tower_town") }] },
    { id: DESK, kind: "source", attrs: { sourceType: "business_records", name: "Library desk", keeps: ["loan"] }, links: [{ rel: "covers", to: LIBRARY }] },
    { id: id("obj.atlas"), kind: "object", attrs: { name: "Atlas", shelfMark: "R 12" } },
  );
  const owner = fileData(raw, "world/characters.json").characters.find((c: { id: string }) => c.id === OWNER);
  owner.links = [...(owner.links ?? []), { rel: "studies_with", to: NEIGHBOR }];
  owner.consentAuthority = [...(owner.consentAuthority ?? []), { subsystem: "business_records", sourceIds: [DESK] }];
  fileData(raw, "truth/events.json").events.push({
    id: id("evt.neighbor_loan"),
    t: "D-1 15:00",
    tEnd: "D13 15:00",
    type: "book_loan",
    actors: [OWNER],
    location: LIBRARY,
    payload: { reader: NEIGHBOR, title: "Van Repair", condition: "worn" },
    tags: ["core"],
  });
  return raw;
}

const errorsOf = (change: (v: Record<string, any[]>, raw: RawCaseFiles) => void): string => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const raw = libraryRaw();
  change(fileData(raw, VOCAB), raw);
  return formatErrors(loadErrors(raw));
};

const kindChoices = (rt: Runtime, s: GameState) => availableActions(rt, s).find((a) => a.id === "campaign:act.request_business_records")?.queryFields?.[0]?.options;

describe("names declared as data", () => {
  const raw = libraryRaw();
  fileData(raw, "manifest.json").knownAtStart.push(DESK, id("obj.atlas"));
  const rt = toyRuntime(raw);

  it("load, bake and validate like the engine's own", () => {
    const c = loadRaw(libraryRaw());
    expect(c.vocabulary.eventType("book_loan")?.presence).toBe("remote");
    expect(c.vocabulary.link("studies_with")?.relation?.forward).toBe("fellow_student");
    expect(validateCase(bakeRaw(libraryRaw())).filter((f) => f.severity === "error")).toEqual([]);
  });

  it("make records with the declared columns, among ordinary ones", () => {
    const s = run(rt, [
      V(id("loc.bakery")),
      ...getConsent(OWNER, DESK),
      { type: "act", action: "campaign:act.request_business_records", target: DESK, window: { from: -1440, to: -1 }, query: { type: "loan" }, citations: [], ...by(OWNER) } as never,
      { type: "wait", until: "inbox" },
    ]);
    const loans = Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === "loan");
    expect(loans.length).toBeGreaterThan(10);
    const ours = loans.find((v) => v.data["title"] === "Van Repair")!;
    expect(ours.data).toEqual({ reader: "Toy Neighbor", title: "Van Repair", copies: null, condition: "worn", doer: "Toy Owner", end: -960 + 14 * 1440 });
    // Ordinary readers come back, under real names, and nobody is made known by a name in a log.
    const readers = loans.filter((v) => v !== ours).map((v) => String(v.data["reader"]));
    expect(readers.every((r) => /^\S+ \S+$/.test(r))).toBe(true);
    expect(s.player.knownEntities.filter((e) => e.includes(":char.gen."))).toEqual([]);
  });

  it("aren't offered before the player knows a source that keeps them", () => {
    const books = id("src.bakery_books");
    const known = toyRaw();
    fileData(known, "manifest.json").knownAtStart.push(books);
    const before = toyRuntime({ ...libraryRaw(), manifest: known.manifest });
    expect(kindChoices(before, startGame(before))).toEqual(["shift", "order"]);
    expect(kindChoices(rt, startGame(rt))).toEqual(["loan"]);
  });

  it("only count where they are declared", () => {
    const c = loadRaw(toyRaw());
    expect(c.vocabulary.eventType("book_loan")).toBeUndefined();
    expect(c.vocabulary.eventType("arson")).toBeDefined(); // shared by every case
  });
});

describe("declarations are checked", () => {
  it("an engine name, or one declared already, can't be declared again", () => {
    expect(errorsOf((v) => v["eventTypes"]!.push({ name: "meeting", doc: "x" }))).toMatch(/eventTypes\[1\]\.name: Event type "meeting" is already part of the engine/);
    expect(errorsOf((v) => v["eventTypes"]!.push({ name: "arson", doc: "x" }))).toMatch(/Event type "arson" is already declared \(rules\/vocabulary\.json: eventTypes/);
    expect(errorsOf((v) => v["recordKinds"]!.push({ ...v["recordKinds"]![0], name: "shift" }))).toMatch(/Record kind "shift" is already part of the engine/);
    expect(errorsOf((v) => v["attributes"]!.push({ name: "description", kinds: ["object"], type: "text", doc: "x" }))).toMatch(/Attribute "description" is already part of the engine/);
  });

  it("a kind of record needs a declared event, and columns the event has", () => {
    expect(errorsOf((v) => (v["recordKinds"]![0].event = "meeting"))).toMatch(/recordKinds\[0\]\.event: "meeting" must be an event type declared/);
    expect(errorsOf((v) => (v["recordKinds"]![0].columns[0].from = "borrower"))).toMatch(/"book_loan" has no payload field "borrower" \(it has: reader, title/);
    expect(errorsOf((v) => v["recordKinds"]!.push({ ...v["recordKinds"]![0], name: "loan_copy" }))).toMatch(/"book_loan" already has a kind of record \("loan"\)/);
  });

  it("payloads, attributes, links and `keeps` are checked against them", () => {
    const event = (raw: RawCaseFiles) => fileData(raw, "truth/events.json").events.at(-1);
    expect(errorsOf((_, raw) => (event(raw).payload.condition = "torn"))).toMatch(/payload\.condition: "book_loan" payload/);
    expect(errorsOf((_, raw) => (event(raw).payload.reader = id("char.ghost")))).toMatch(/payload\.reader: Unknown entity "case-000:char\.ghost"/);
    expect(errorsOf((_, raw) => (event(raw).type = "book_lone"))).toMatch(/Unknown event type "book_lone" \(did you mean "book_loan"\?\)/);
    expect(errorsOf((_, raw) => (fileData(raw, "world/entities.json").entities.at(-1).attrs.shelfMark = 12))).toMatch(/attrs\.shelfMark/);
    expect(errorsOf((_, raw) => (fileData(raw, "world/entities.json").entities.at(-2).attrs.keeps = ["lone"]))).toMatch(/attrs\.keeps\[0\]: Unknown kind of record "lone" \(did you mean "loan"\?\)/);
  });

  it("record_log values have to fit the event", () => {
    const log = (raw: RawCaseFiles) => fileData(raw, "generators/library.json").generators[0];
    expect(errorsOf((_, raw) => (log(raw).kind = "lone"))).toMatch(/generators\[0\]\.kind: Unknown kind of record "lone" \(did you mean "loan"\?\)/);
    expect(errorsOf((_, raw) => (log(raw).fields.condition = { pick: ["good", "torn"] }))).toMatch(/fields\.condition: "book_loan" payload/);
    expect(errorsOf((_, raw) => delete log(raw).fields.title)).toMatch(/fields\.title: "book_loan" payload/);
    expect(errorsOf((_, raw) => (log(raw).fields.title.share = 0.5))).toMatch(/fields\.title\.share: "book_loan" payload always needs "title"/);
    expect(errorsOf((v) => (v["eventTypes"]![0].presence = "colocated"))).toMatch(/record_log makes written entries only/);
  });

  it("the shared list names nothing the engine already has", () => {
    expect(loadSharedVocabulary().eventTypes.map((e) => e.name)).toContain("break_in");
  });
});
