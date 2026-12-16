import { describe, expect, it } from "vitest";
import { readCaseDir } from "../compiler/read-case";
import { validateRun } from "../compiler/validate/run";
import type { Command } from "../engine/runtime/commands";
import type { GameState } from "../engine/runtime/game";
import { Session } from "../engine/session";
import type { RawCaseFiles } from "../engine/load/case-package";
import { fileData, loadErrors, run, toyRaw, toyRuntime } from "./helpers";

/** Asking hospitals, jails, shelters and the morgue whether they have someone, on the toy cases. */

const raw2 = (): RawCaseFiles => JSON.parse(JSON.stringify(readCaseDir("cases/case-002").raw)) as RawCaseFiles;
const check = (who: string): Command => ({ type: "act", action: "campaign:act.check_institutions", target: who, citations: [] }) as never;
const stays = (s: GameState) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === "institutional");
const field = (session: Session, who: string) => session.personPage(who)!.sections.flatMap((x) => x.fields).find((f) => f.id === "institutions")!;

describe("institutional checks", () => {
  const CYCLIST = "case-002:char.cyclist";
  const HOSPITAL = "case-002:src.county_hospital";

  it("says who has someone and since when, and no more", () => {
    const rt = toyRuntime(raw2());
    const s = run(rt, [check(CYCLIST)]);
    expect(s.player.clock).toBe(20);
    expect(stays(s)).toMatchObject([{ source: HOSPITAL, legalBasis: "none", data: { person: CYCLIST, institution: "hospital", until: null, status: "Admitted" } }]);
    expect(field(new Session(rt, s), CYCLIST).values.map((v) => v.text)).toEqual([expect.stringMatching(/^hospital, D-1 22:35, Admitted$/)]);
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("nobody has them: the page says when it was asked, and there is no record", () => {
    const rt = toyRuntime();
    const s = run(rt, [check("case-000:char.employee")]);
    expect(stays(s)).toEqual([]);
    expect(s.player.log.at(-1)).toBeDefined();
    expect(field(new Session(rt, s), "case-000:char.employee")).toMatchObject({ values: [], nothingOnFileAt: 20 });
  });

  it("gives a time of leaving only once they have left", () => {
    const at = (tEnd: string) => {
      const raw = raw2();
      fileData(raw, "truth/events.json").events.find((e: { id: string }) => e.id === "case-002:evt.cyclist_in_hospital").tEnd = tEnd;
      return stays(run(toyRuntime(raw), [check(CYCLIST)]))[0]!.data["until"];
    };
    expect(at("D0 06:00")).toBe(-120);
    expect(at("D0 12:00")).toBeNull();
  });

  it("needs an institution to ask, of a known kind, named by its stays", () => {
    const none = toyRaw();
    const town = fileData(none, "world/town.json");
    town.entities = town.entities.filter((e: { attrs?: { sourceType?: string } }) => e.attrs?.sourceType !== "institution_records");
    expect(loadErrors(none).map((e) => e.message)).toEqual([expect.stringMatching(/at least one institution to ask/)]);
    const wrong = raw2();
    fileData(wrong, "world/places.json").entities.find((e: { id: string }) => e.id === HOSPITAL).attrs.institution = "spa";
    fileData(wrong, "truth/events.json").events.find((e: { id: string }) => e.id === "case-002:evt.cyclist_in_hospital").payload.institution = "case-002:src.nowhere";
    expect(loadErrors(wrong).length).toBeGreaterThanOrEqual(2);
  });
});
