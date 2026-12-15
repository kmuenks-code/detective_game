import { describe, expect, it } from "vitest";
import { validateRun } from "../compiler/validate/run";
import type { RawCaseFiles } from "../engine/load/case-package";
import type { Command } from "../engine/runtime/commands";
import { availableActions, fromSave, gameHash, step, toSave, type GameState } from "../engine/runtime/game";
import { by, fileData, getConsent, loadErrors, run, toyRaw, toyRuntime, V } from "./helpers";

/** The legal process (DESIGN §6.3): consent, court decisions and emergencies, on the toy case. */

const id = (s: string) => `case-000:${s}`;
const OWNER = id("char.owner");
const EMPLOYEE = id("char.employee");
const BAKERY = id("org.bakery");
const CAM = id("src.bakery_camera");
const BOOKS = id("src.bakery_books");
const ALARM = id("src.bakery_alarm");
const INBOX: Command = { type: "wait", until: "inbox" };
const WINDOW = { from: -1440, to: -300 };
const ask = (action: string, target: string, extra: object): Command => ({ type: "act", action: `campaign:act.${action}`, target, window: WINDOW, citations: [], ...extra }) as never;
const books = (extra: object) => ask("request_business_records", BOOKS, extra);
const alarm = (extra: object) => ask("request_access_log", ALARM, extra);
const subpoena = (...citations: string[]) => ({ authorization: "subpoena", citations });

const notes = (s: GameState) => s.player.inbox.map((i) => i.notes.map((n) => n.code));
const held = (s: GameState, category: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === category);
const rt = toyRuntime();
const atBakery = run(rt, [V(id("loc.bakery"))]);
/** The bakery's own camera footage in hand: a record from something of the bakery's. */
const withFootage = run(rt, [...getConsent(OWNER, CAM), ask("request_footage", CAM, by(OWNER)), INBOX], {}, atBakery);
const footage = held(withFootage, "cctv").find((v) => v.subtype !== "gap")!.id;

describe("consent", () => {
  it("is given by a person in an interview, and the records say who gave it", () => {
    const s = run(rt, [...getConsent(OWNER, BOOKS), books(by(OWNER)), INBOX], {}, atBakery);
    expect(s.player.consents).toMatchObject([{ from: OWNER, source: BOOKS }]);
    const orders = held(s, "business_records");
    expect(orders.length).toBeGreaterThan(0);
    for (const v of orders) expect(v).toMatchObject({ legalBasis: "consent", consentBy: OWNER });
    expect(Object.values(s.world.evidenceProvenance).some((h) => h.improper)).toBe(false);
  });

  it("isn't given by someone with no say in it", () => {
    const s = run(rt, getConsent(OWNER, ALARM), {}, atBakery);
    expect(s.player.consents).toEqual([]);
    const r = step(rt, s, alarm(by(OWNER)));
    expect(r.ok).toBe(false);
  });

  it("from someone without authority works, shows who it was, and is flagged only in the hidden world", () => {
    const s = run(rt, [...getConsent(EMPLOYEE, BOOKS), books(by(EMPLOYEE)), INBOX], {}, atBakery);
    const got = held(s, "business_records");
    expect(got[0]).toMatchObject({ legalBasis: "consent", consentBy: EMPLOYEE });
    for (const v of got) expect(s.world.evidenceProvenance[v.id]!.improper).toBe("no_authority");
    expect(JSON.stringify(s.player)).not.toMatch(/improper|no_authority/);
  });

  it("can be refused: someone who has stopped cooperating says no", () => {
    const raw = toyRaw();
    fileData(raw, "world/characters.json").characters[0].interview = { stance: { cooperation: 0 } };
    const s = run(toyRuntime(raw), [V(id("loc.bakery")), ...getConsent(OWNER, BOOKS)]);
    expect(s.player.consents).toEqual([]);
  });

  it("of an organization takes time, then says yes to what it may release and no to the rest", () => {
    const org = { authorization: "consent", consentFrom: BAKERY };
    const yes = run(rt, [alarm(org), INBOX], {}, atBakery);
    expect(yes.player.clock).toBe(atBakery.player.clock + 15 + 240);
    expect(notes(yes)).toEqual([["granted"]]);
    expect(held(yes, "access_logs")).toEqual([]);
    expect(held(run(rt, [INBOX], {}, yes), "access_logs").length).toBeGreaterThan(0);

    const no = run(rt, [books(org), INBOX], {}, atBakery);
    expect(no.player.inbox[0]!.notes).toEqual([{ code: "denied", by: "organization", reason: "declined" }]);
    expect(no.player.pendingRequests).toEqual([]);
  });
});

describe("subpoenas", () => {
  it("are granted on a record of something of the target's, and the records follow", () => {
    const s = run(rt, [alarm(subpoena(footage)), INBOX, INBOX], {}, withFootage);
    expect(notes(s).slice(-2)).toEqual([["granted"], []]);
    expect(held(s, "access_logs")[0]).toMatchObject({ legalBasis: "subpoena" });
    expect(validateRun(rt.baked, s).filter((f) => f.severity === "error")).toEqual([]);
  });

  it("need grounds: none, or only a plain lookup, is not enough", () => {
    const looked = run(rt, [{ type: "act", action: "campaign:act.registration_lookup", query: { plate: "TOY-001" }, citations: [] } as never], {}, atBakery);
    const registration = held(looked, "vehicles")[0]!.id;
    for (const cited of [subpoena(), subpoena(registration)]) {
      const s = run(rt, [alarm(cited), INBOX], {}, looked);
      expect(s.player.inbox.at(-1)!.notes).toEqual([{ code: "denied", by: "court", reason: "insufficient" }]);
    }
  });

  it("need a connection: footage of strangers on Main Street says nothing about the bakery, the bakery's van does", () => {
    const street = run(rt, [V(id("loc.main_street")), { ...ask("request_footage", id("src.main_st_camera"), {}), window: { from: -420, to: -400 } } as never, INBOX], {}, atBakery);
    const van = held(street, "cctv").find((v) => v.data["plate"] === "TOY-001")!.id;
    const stranger = held(street, "cctv").find((v) => v.subtype === "vehicle" && v.id !== van)!.id;
    const reason = (cited: string) => run(rt, [alarm(subpoena(cited)), INBOX], {}, street).player.inbox.at(-1)!.notes[0];
    expect(reason(stranger)).toEqual({ code: "denied", by: "court", reason: "unconnected" });
    expect(reason(van)).toMatchObject({ code: "granted", by: "court" });
  });

  it("don't show their answer early: until then only when it is due", () => {
    const filed = (cited: object) => step(rt, withFootage, alarm(cited));
    const [good, bad] = [filed(subpoena(footage)), filed(subpoena())];
    if (!good.ok || !bad.ok) throw new Error("not filed");
    expect(good.result).toEqual(bad.result);
    expect(good.result).toMatchObject({ awaiting: "court" });
    expect(good.state.player.pendingRequests).toEqual(bad.state.player.pendingRequests);
  });

  it("only courts are shown citations", () => {
    const s = run(rt, getConsent(OWNER, BOOKS), {}, atBakery);
    expect(step(rt, s, books({ ...by(OWNER), citations: [footage] })).ok).toBe(false);
  });
});

describe("what is open to the player", () => {
  it("an open source needs no basis; a closed one lists those who agreed, who can be asked, and the courts", () => {
    const s = run(rt, [V(id("loc.main_street")), ...getConsent(OWNER, CAM)], {}, atBakery);
    const targets = availableActions(rt, s).find((o) => o.id === "campaign:act.request_footage")!.targets!;
    const bases = (src: string) => targets.find((t) => t.id === src)!.bases!.map((b) => [b.kind, b.from]);
    expect(bases(id("src.main_st_camera"))).toEqual([["none", undefined]]);
    expect(bases(CAM)).toEqual([["consent", OWNER], ["consent", BAKERY], ["subpoena", undefined]]);
  });
});

describe("emergencies", () => {
  const withExigent = (exigency?: object[]): RawCaseFiles => {
    const raw = toyRaw();
    const actions = {
      path: "actions/urgent.json",
      data: {
        actions: [
          {
            id: id("act.urgent_footage"),
            label: "Emergency footage",
            subsystem: "cctv",
            timeCost: 5,
            target: { kinds: ["source"], attrs: { sourceType: "cctv" } },
            params: { window: true },
            authorization: { kinds: ["exigent"] },
            resolve: "cctv_pull",
          },
        ],
      },
    };
    if (exigency) fileData(raw, "manifest.json").exigency = exigency;
    return { ...raw, files: [...raw.files, actions] };
  };
  const improper = (raw: RawCaseFiles) => {
    const game = toyRuntime(raw);
    const s = run(game, [V(id("loc.bakery")), { type: "act", action: id("act.urgent_footage"), target: CAM, window: WINDOW, authorization: "exigent", citations: [] } as never]);
    expect(held(s, "cctv").length).toBeGreaterThan(0);
    expect(held(s, "cctv")[0]!.legalBasis).toBe("exigent");
    expect(JSON.stringify(s.player)).not.toMatch(/improper|unjustified/);
    return s.world.evidenceProvenance[held(s, "cctv")[0]!.id]!.improper;
  };

  it("work at once, and are flagged when nobody in danger is tied to the target", () => {
    expect(improper(withExigent())).toBe("unjustified_exigent");
    expect(improper(withExigent([{ subject: OWNER }]))).toBe("unjustified_exigent");
  });

  it("are proper when the target is tied to someone in danger, while they are", () => {
    const owned = (when?: object[]) => {
      const raw = withExigent([{ subject: OWNER, ...(when ? { when } : {}) }]);
      const cam = (fileData(raw, "world/entities.json").entities as { id: string; links: object[] }[]).find((e) => e.id === CAM)!;
      cam.links = [{ rel: "covers", to: id("loc.bakery") }, { rel: "owned_by", to: OWNER }];
      return raw;
    };
    expect(improper(owned())).toBeUndefined();
    expect(improper(owned([{ timeAfter: 5000 }]))).toBe("unjustified_exigent");
  });
});

describe("saves", () => {
  it("resuming while a court decides gives the same result", () => {
    const filed = run(rt, [alarm(subpoena(footage))], {}, withFootage);
    const resumed = fromSave(rt, JSON.parse(JSON.stringify(toSave(rt, filed))));
    expect(gameHash(run(rt, [INBOX, INBOX], {}, resumed))).toBe(gameHash(run(rt, [INBOX, INBOX], {}, filed)));
  });
});

describe("load checks", () => {
  const errorsOf = (f: (raw: RawCaseFiles) => void) => {
    const raw = toyRaw();
    f(raw);
    return loadErrors(raw).map((e) => `${e.path}: ${e.message}`).join("\n");
  };
  const chars = (raw: RawCaseFiles) => fileData(raw, "world/characters.json").characters;

  it("an offer is for what isn't theirs, names the right subsystem, and points at something", () => {
    expect(errorsOf((raw) => (chars(raw)[0].offers = [{ subsystem: "cctv", sourceIds: [CAM] }]))).toMatch(/characters\[0\]\.offers\[0\]\.sourceIds\[0\].*has authority over/);
    expect(errorsOf((raw) => (chars(raw)[1].offers = [{ subsystem: "cctv", sourceIds: [BOOKS] }]))).toMatch(/keeps records for "business_records", not "cctv"/);
    expect(errorsOf((raw) => (chars(raw)[1].offers = [{ subsystem: "cctv", sourceIds: [id("src.nope")] }]))).toMatch(/offers\[0\]\.sourceIds\[0\]: Unknown/);
  });

  it("consent wording is for what they would hand over", () => {
    expect(errorsOf((raw) => (fileData(raw, "text/interviews.json").interviews[1].consents = [{ source: CAM, text: "Sure." }]))).toMatch(/never hands over/);
  });

  it("an emergency names someone who exists", () => {
    expect(errorsOf((raw) => (fileData(raw, "manifest.json").exigency = [{ subject: id("char.ghost") }]))).toMatch(/exigency\[0\]\.subject: Unknown/);
  });
});
