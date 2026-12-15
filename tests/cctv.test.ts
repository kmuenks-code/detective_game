import { describe, expect, it } from "vitest";
import type { RawCaseFiles } from "../engine/load/case-package";
import type { EvidenceView } from "../engine/model/evidence";
import type { GameState } from "../engine/runtime/game";
import { fileData, run, toyRaw, toyRuntime, V, WAIT } from "./helpers";

/** The CCTV subsystem's projection, on the toy case (cameras on Main Street and at the bakery). */

const NS = "case-000";
const MAIN = `${NS}:loc.main_street`;
const MAIN_CAM = `${NS}:src.main_st_camera`;
const BAKERY_CAM = `${NS}:src.bakery_camera`;
const OWNER = `${NS}:char.owner`;
const NEIGHBOR = `${NS}:char.neighbor`;
const request = (target: string, from: number, to: number) =>
  ({ type: "act", action: "campaign:act.request_footage", target, window: { from, to }, authorization: "consent", citations: [] }) as never;

/** Visits Main Street, requests its camera for [from, to], waits for the footage. */
function footage(raw: RawCaseFiles, from: number, to: number): { s: GameState; items: EvidenceView[] } {
  const s = run(toyRuntime(raw), [V(MAIN), request(MAIN_CAM, from, to), { type: "wait", until: "inbox" }]);
  return { s, items: s.player.inbox[0]!.evidence.map((id) => s.player.evidence[id]!.item) };
}
const addEvent = (raw: RawCaseFiles, e: Record<string, unknown>) => (fileData(raw, "truth/events.json").events as unknown[]).push({ tags: ["background"], ...e });
const camera = (raw: RawCaseFiles, id: string) => (fileData(raw, "world/entities.json").entities as { id: string; attrs: Record<string, unknown> }[]).find((e) => e.id === id)!;
const hidden = (s: GameState, v: EvidenceView) => s.world.evidenceProvenance[v.id]!;

describe("CCTV", () => {
  it("sees vehicles and people placed at the places it covers, inside the window", () => {
    const { items } = footage(toyRaw(), -480, -360);
    expect(items.length).toBeGreaterThan(5);
    for (const v of items) {
      expect(v.locations).toEqual([MAIN]);
      expect(v.eventTime!).toBeGreaterThanOrEqual(-480);
      expect(v.eventTime!).toBeLessThanOrEqual(-360);
    }
    // The van's pass: plate legible at quality 0.8. The employee drives it, unseen inside.
    const van = items.filter((v) => v.data["plate"] === "TOY-001");
    expect(van.map((v) => v.eventTime)).toEqual([-409, -408]);
    expect(items.some((v) => v.subtype === "person" && v.eventTime === -409)).toBe(false);
  });

  it("records relevance and identification only in the hidden provenance", () => {
    const { s, items } = footage(toyRaw(), -480, -360);
    const pass = items.find((v) => v.eventTime === -409)!;
    expect(hidden(s, pass)).toMatchObject({ derivedFrom: [`${NS}:evt.van_pass_main_st`], relevance: "direct", identifies: [`${NS}:veh.van`] });
    expect(pass.data).not.toHaveProperty("vehicle");
  });

  it("names a clear face only for someone the player already knows", () => {
    const raw = toyRaw();
    addEvent(raw, { id: `${NS}:evt.owner_walks`, t: -470, type: "sighting", actors: [OWNER], location: MAIN });
    addEvent(raw, { id: `${NS}:evt.neighbor_walks`, t: -465, type: "sighting", actors: [NEIGHBOR], location: MAIN });
    const { s, items } = footage(raw, -480, -460);
    const owner = items.find((v) => v.subtype === "person" && v.eventTime === -470)!;
    const neighbor = items.find((v) => v.subtype === "person" && v.eventTime === -465)!;
    expect(owner).toMatchObject({ subtype: "person", characters: [OWNER], data: { face: "clear", name: "Toy Owner" } });
    expect(hidden(s, owner).identifies).toEqual([OWNER]);
    // The neighbor isn't known at the start: a description only.
    expect(neighbor).toMatchObject({ characters: [], data: { face: "clear", name: null } });
    expect(hidden(s, neighbor).identifies).toEqual([]);
  });

  it("doesn't name anyone on a camera below the identification threshold, or a concealed face", () => {
    const raw = toyRaw();
    addEvent(raw, { id: `${NS}:evt.owner_hooded`, t: -470, type: "sighting", actors: [OWNER], location: MAIN, concealed: [OWNER] });
    const person = (r: RawCaseFiles) => footage(r, -480, -460).items.find((v) => v.subtype === "person")!.data;
    expect(person(raw)).toMatchObject({ face: "hidden", name: null });
    const low = toyRaw();
    camera(low, MAIN_CAM).attrs["quality"] = 0.6;
    addEvent(low, { id: `${NS}:evt.owner_walks`, t: -470, type: "sighting", actors: [OWNER], location: MAIN });
    expect(person(low)).toMatchObject({ face: "unclear", name: null });
  });

  it("doesn't see people marked unseen (they weren't in view)", () => {
    const raw = toyRaw();
    addEvent(raw, { id: `${NS}:evt.owner_walks`, t: -470, type: "sighting", actors: [OWNER], location: MAIN });
    addEvent(raw, { id: `${NS}:evt.neighbor_nearby`, t: -470, type: "sighting", actors: [NEIGHBOR], location: MAIN, unseen: [OWNER] });
    const people = footage(raw, -480, -460).items.filter((v) => v.subtype === "person");
    expect(people).toHaveLength(2); // one each, from their own events
  });

  it("reads partial plates below the full-read threshold, the same way every time", () => {
    const raw = toyRaw();
    camera(raw, MAIN_CAM).attrs["quality"] = 0.6;
    const rt = toyRuntime(raw);
    const twice = run(rt, [V(MAIN), request(MAIN_CAM, -420, -400), request(MAIN_CAM, -420, -400), WAIT(300)]);
    const plates = twice.player.inbox.map((i) => i.evidence.map((id) => twice.player.evidence[id]!.item).find((v) => v.eventTime === -409)!.data);
    expect(plates[0]).toMatchObject({ plateRead: "partial" });
    expect(plates[0]!["plate"]).toMatch(/^[T?][O?][Y?]-[0?][0?][1?]$/);
    expect(plates[0]!["plate"]).toContain("?");
    expect(plates[1]).toEqual(plates[0]);
  });

  it("reads no plate below the partial threshold", () => {
    const raw = toyRaw();
    camera(raw, MAIN_CAM).attrs["quality"] = 0.3;
    const van = footage(raw, -420, -400).items.find((v) => v.eventTime === -409)!;
    expect(van.data).toMatchObject({ plate: null, plateRead: "none", make: null, color: "white", bodyType: "van" });
  });

  it("an outage becomes a gap record, and the camera sees nothing during it", () => {
    const raw = toyRaw();
    addEvent(raw, { id: `${NS}:evt.main_cam_down`, t: -415, tEnd: -400, type: "source_outage", actors: [MAIN_CAM], payload: { reason: "power_cut" } });
    const { s, items } = footage(raw, -480, -360);
    const gap = items.find((v) => v.subtype === "gap")!;
    expect(gap).toMatchObject({ eventTime: -415, data: { from: -415, to: -400 } });
    expect(hidden(s, gap).derivedFrom).toEqual([`${NS}:evt.main_cam_down`]);
    expect(items.some((v) => v.data["plate"] === "TOY-001")).toBe(false);
  });

  it("footage older than the retention is gone: a note, not evidence", () => {
    const rt = toyRuntime();
    const s = run(rt, [V(`${NS}:loc.bakery`), request(BAKERY_CAM, -4000, -1000), { type: "wait", until: "inbox" }]);
    const item = s.player.inbox[0]!;
    const requestedAt = s.player.log[1]!.at;
    expect(item.notes).toEqual([{ code: "overwritten", source: BAKERY_CAM, from: -4000, to: requestedAt - 2880 }]);
    for (const id of item.evidence) expect(s.player.evidence[id]!.item.eventTime!).toBeGreaterThanOrEqual(requestedAt - 2880);
  });

  it("an empty window says so", () => {
    const raw = toyRaw();
    fileData(raw, "generators/traffic.json").generators = [];
    const { s } = footage(raw, -100, -90);
    expect(s.player.inbox[0]).toMatchObject({ evidence: [], notes: [{ code: "no_records" }] });
  });

  it("is found by content: hasEvidenceMatching on category, subtype, source, shows and event time", () => {
    const withOutcome = (eventTime: Record<string, number>) => {
      const raw = toyRaw();
      fileData(raw, "manifest.json").outcomes.push({
        id: `${NS}:outcome.van_on_film`,
        label: "Van on film",
        priority: 50,
        terminal: true,
        trigger: { hasEvidenceMatching: { category: "cctv", subtype: "vehicle", source: MAIN_CAM, shows: `${NS}:veh.van`, eventTime } },
      });
      return footage(raw, -480, -360).s.player.ended?.outcome;
    };
    expect(withOutcome({ after: -409, before: -408 })).toBe(`${NS}:outcome.van_on_film`);
    expect(withOutcome({ before: -409 })).toBeUndefined(); // before is exclusive
    expect(withOutcome({ after: -407 })).toBeUndefined();
  });
});
