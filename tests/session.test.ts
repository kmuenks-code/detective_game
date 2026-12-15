import { describe, expect, it } from "vitest";
import { readCaseDir, readJsonFile } from "../compiler/read-case";
import { openCase, type CaseFiles, type Session } from "../engine/public";
import { STANDARD_ACTIONS_PATH, WORLD_RULES_PATH } from "./helpers";

const NS = "case-000";
const MAIN_CAM = `${NS}:src.main_st_camera`;

export function caseFiles(dir: string): CaseFiles {
  const { raw, errors } = readCaseDir(dir);
  if (!raw || errors.length) throw new Error(JSON.stringify(errors));
  return { case: raw, worldRules: readJsonFile(WORLD_RULES_PATH, WORLD_RULES_PATH).file!, actions: readJsonFile(STANDARD_ACTIONS_PATH, STANDARD_ACTIONS_PATH).file! };
}

function open(dir = "cases/case-000"): Session {
  const r = openCase(caseFiles(dir));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.session;
}

/** Keys that only hidden data has. Anything the session returns must be free of them. */
const HIDDEN_KEYS = ["derivedFrom", "relevance", "identifies", "requestSeq", "evidenceProvenance", "counters", "firedRules", "ruleState", "appendedEvents", "facts", "knowledge", "secrets", "motivations", "caseRole", "profile", "payload", "unseen", "concealed", "truth", "world"];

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
    const r = s.act({ action: "campaign:act.request_footage", target: MAIN_CAM, window: { from: s.parseTime("D-1 23:00") as number, to: -360 }, authorization: "consent" });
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
    const r = s.act({ action: "campaign:act.request_footage", target: MAIN_CAM, window: { from: -480, to: -360 }, authorization: "consent" });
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
    expect(s.entityCard(`${NS}:veh.van`)).toEqual({ id: `${NS}:veh.van`, kind: "vehicle", label: "white van TOY-001", attrs: { bodyType: "van", color: "white", plate: "TOY-001" } });
    expect(s.entityCard(`${NS}:char.neighbor`)).toBeUndefined(); // not known at the start
    const cam = s.act({ action: "campaign:act.visit", target: `${NS}:loc.main_street` }) && s.entityCard(MAIN_CAM);
    expect(cam?.attrs).toEqual({}); // quality and retention are not public
  });

  it("never hands out hidden data", () => {
    const s = open();
    const seen: unknown[] = [s.caseInfo(), s.offers()];
    const steps = [
      s.act({ action: "campaign:act.visit", target: `${NS}:loc.main_street` }),
      s.act({ action: "campaign:act.request_footage", target: MAIN_CAM, window: { from: -480, to: -360 }, authorization: "consent" }),
      s.act({ action: "campaign:act.registration_lookup", query: { plate: "TOY-001" } }),
      s.act({ action: "campaign:act.interview", target: `${NS}:char.employee` }),
      s.wait("inbox"),
      s.wait(600),
    ];
    seen.push(steps, s.player(), s.offers());
    for (const id of s.player().knownEntities) seen.push(s.entityCard(id));
    expect(steps.every((x) => x.ok)).toBe(true);
    expect(hiddenKeysIn(seen)).toEqual([]);
    // The session object itself exposes no fields (ES private state).
    expect(Object.keys(s)).toEqual([]);
    expect(JSON.stringify(s)).toBe("{}");
  });
});
