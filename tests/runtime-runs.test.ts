import { describe, expect, it } from "vitest";
import { validateRun } from "../compiler/validate/run";
import type { Command } from "../engine/runtime/commands";
import { availableActions, fromSave, gameHash, startGame, step, toSave } from "../engine/runtime/game";
import type { Resolver, ResolverInput } from "../engine/runtime/resolvers";
import { by, fileData, getConsent, readScript, run, toyRaw, toyRuntime, V, WAIT } from "./helpers";

const NS = "case-000";
const loc = (s: string) => `${NS}:loc.${s}`;
const MAIN_CAM = `${NS}:src.main_st_camera`;
const OWNER = `${NS}:char.owner`;
const BAKERY_CAM = `${NS}:src.bakery_camera`;
const request = (target: string, from: number, to: number) =>
  ({ type: "act", action: "campaign:act.request_footage", target, window: { from, to }, citations: [] }) as unknown as Command;

describe("records requests and the inbox", () => {
  it("are filed, then arrive after the world-rules processing time", () => {
    const rt = toyRuntime();
    const filed = step(rt, run(rt, [V(loc("main_street"))]), request(MAIN_CAM, -480, -360));
    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    expect(filed.result).toMatchObject({ code: "ok", readyAt: 26 + 15 + 120, evidence: [] });
    expect(filed.state.player.pendingRequests).toHaveLength(1);

    const s = run(rt, [{ type: "wait", until: "inbox" }], {}, filed.state);
    expect(s.player.clock).toBe(161);
    expect(s.player.pendingRequests).toEqual([]);
    expect(s.player.inbox).toHaveLength(1);
    const item = s.player.inbox[0]!;
    expect(item).toMatchObject({ seq: 1, actionId: "campaign:act.request_footage", target: MAIN_CAM, at: 161 });
    // Background traffic passes the camera too: the van is one observation among many.
    expect(item.evidence.length).toBeGreaterThan(5);
    expect(item.evidence[0]).toBe(`${NS}:ev.r1_1`);
    const views = item.evidence.map((id) => s.player.evidence[id]!.item);
    expect(views.every((v) => v.category === "cctv" && v.acquiredAt === 161 && v.legalBasis === "none")).toBe(true);
    // The street camera is good enough to read the van's whole plate; the data never names the vehicle id.
    expect(views.find((v) => v.data["plate"] === "TOY-001")).toMatchObject({ subtype: "vehicle", eventTime: -409 });
    expect(JSON.stringify(views)).not.toContain(`${NS}:veh.`);
  });

  it("waiting for the inbox with nothing pending is refused", () => {
    const rt = toyRuntime();
    const r = step(rt, startGame(rt), { type: "wait", until: "inbox" });
    expect(r.ok).toBe(false);
  });

  it("resolvers get the retention bound of the source at the moment of the request", () => {
    const seen: ResolverInput[] = [];
    const spy: Resolver = (input) => {
      seen.push(input);
      return { evidence: [], reveals: [] };
    };
    const rt = toyRuntime(toyRaw(), { cctv_pull: spy });
    run(rt, [V(loc("bakery")), V(loc("main_street")), ...getConsent(OWNER, BAKERY_CAM), { ...request(BAKERY_CAM, -600, 0), ...by(OWNER) }, request(MAIN_CAM, -600, 0), WAIT(300)]);
    const [bakery, main] = seen;
    // The bakery's budget recorder keeps 2 days (override); the street camera the world default (30 days).
    expect(bakery!.retainedFrom).toBe(bakery!.requestedAt - 2880);
    expect(main!.retainedFrom).toBe(main!.requestedAt - 43200);
    expect(bakery!.now).toBe(bakery!.requestedAt + 120);
  });
});

describe("outcomes", () => {
  it("loud run: the van is sold (terminal outcome from a reactive event)", () => {
    const s = run(toyRuntime(), readScript("case-000-loud"));
    expect(s.player.ended).toEqual({ at: 180, outcome: `${NS}:outcome.van_sold`, label: "The van was sold before it was found" });
    expect(s.player.clock).toBe(180); // the wait stopped when the case ended
  });

  it("quiet run: footage of the taker plus the van found in place recovers it", () => {
    const s = run(toyRuntime(), readScript("case-000-quiet"));
    expect(s.player.ended).toMatchObject({ at: 161, outcome: `${NS}:outcome.van_recovered` });
  });

  it("quiet run without evidence (a camera that recorded nothing) does not end", () => {
    const s = run(toyRuntime(toyRaw(), { cctv_pull: () => ({ evidence: [], reveals: [] }) }), readScript("case-000-quiet"));
    expect(s.player.ended).toBeUndefined();
  });

  it("slow run: the clock runs out", () => {
    const s = run(toyRuntime(), readScript("case-000-slow"));
    expect(s.player.ended).toMatchObject({ at: 2880, outcome: `${NS}:outcome.time_up` });
    expect(s.player.clock).toBe(2880);
  });

  it("at the time limit with no matching outcome, the case ends anyway", () => {
    const raw = toyRaw();
    fileData(raw, "manifest.json").outcomes.pop(); // drop time_up
    const s = run(toyRuntime(raw), [WAIT(5000)]);
    expect(s.player.ended).toEqual({ at: 2880, label: "Time ran out" });
  });

  it("nothing more can be done after the end", () => {
    const rt = toyRuntime();
    const s = run(rt, readScript("case-000-loud"));
    expect(availableActions(rt, s)).toEqual([]);
    const r = step(rt, s, WAIT(10));
    expect(r.ok).toBe(false);
  });
});

describe("determinism and saves", () => {
  const rt = toyRuntime();
  const scripts = ["case-000-loud", "case-000-quiet", "case-000-slow", "case-000-interviews"];

  it("the same commands give the same state hash", () => {
    for (const name of scripts) {
      expect(gameHash(run(rt, readScript(name)))).toBe(gameHash(run(toyRuntime(), readScript(name))));
    }
  });

  it("different runs give different hashes", () => {
    const hashes = new Set(scripts.map((n) => gameHash(run(rt, readScript(n)))));
    expect(hashes.size).toBe(scripts.length);
  });

  it("saving mid-run and continuing from the save gives the same result as an uninterrupted run", () => {
    for (const name of scripts) {
      const cmds = readScript(name);
      const half = run(rt, cmds.slice(0, 2));
      const restored = fromSave(rt, JSON.parse(JSON.stringify(toSave(rt, half))));
      expect(gameHash(restored)).toBe(gameHash(half));
      const resumed = run(rt, cmds.slice(2), {}, restored);
      expect(gameHash(resumed)).toBe(gameHash(run(rt, cmds)));
    }
  });

  it("steps never mutate the state they are given", () => {
    const s = startGame(rt);
    const before = gameHash(s);
    run(rt, readScript("case-000-loud"), {}, s);
    expect(gameHash(s)).toBe(before);
  });

  it("a save from another case is refused", () => {
    const save = { ...toSave(rt, startGame(rt)), caseId: "case-001" };
    expect(() => fromSave(rt, save)).toThrow(/for case-001/);
  });
});

describe("validating a run's log (reactive events are checked like baked ones)", () => {
  const rt = toyRuntime();

  it("every toy script leaves a consistent world", () => {
    for (const name of ["case-000-loud", "case-000-quiet", "case-000-slow", "case-000-interviews"]) {
      expect(validateRun(rt.baked, run(rt, readScript(name))).filter((f) => f.severity === "error")).toEqual([]);
    }
  });

  it("catches an appended event that breaks physical consistency, located at its template", () => {
    const raw = toyRaw();
    raw.files = [
      ...raw.files,
      {
        path: "behaviors/extra.json",
        data: {
          rules: [
            {
              id: `${NS}:rule.teleport`,
              trigger: { timeAfter: 10 },
              effects: [
                {
                  type: "appendEvents",
                  events: [{ id: `${NS}:evt.teleport`, type: "sighting", actors: [`${NS}:veh.van`], location: loc("impound_lot"), tags: ["background"] }],
                },
              ],
            },
          ],
        },
      },
    ];
    const bad = toyRuntime(raw);
    const findings = validateRun(bad.baked, run(bad, [WAIT(20)])).filter((f) => f.severity === "error");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ check: "physical", file: "behaviors/extra.json" });
    expect(findings[0]!.message).toMatch(/veh\.van can't be at .*impound_lot/);
  });
});
