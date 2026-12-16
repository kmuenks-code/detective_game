import { describe, expect, it } from "vitest";
import { validateCase } from "../compiler/validate";
import { readSettingDir } from "../compiler/read-case";
import type { BakedCase } from "../engine/bake/bake";
import { Town } from "../engine/bake/town";
import type { RawCaseFiles } from "../engine/load/case-package";
import { minutesBetween } from "../engine/model/calendar";
import type { Character } from "../engine/model/character";
import { PhoneLife } from "../engine/generators/phone-life";
import { bakeRaw, fileData, formatErrors, loadErrors, loadRaw, toyRaw } from "./helpers";

/** One shared town (milestone 8b.5): cases in a setting share its residents, and add to its people and places. */

const ROOT = "tests/fixtures/settings/toy_town";
const HALL = "campaign:loc.town_hall";
const MAYOR = "campaign:char.mayor";
const TOWN_ORG = "campaign:org.town";
const CAMERA = "campaign:src.square_camera";

const BOOKS = "case-000:src.town_books";

/** The toy case in Toy Town, whose setting also has an office and someone who works there. */
function townRaw(change: (raw: RawCaseFiles, town: { files: { path: string; data: any }[]; manifest: { data: any } }) => void = () => {}): RawCaseFiles { // eslint-disable-line @typescript-eslint/no-explicit-any
  const raw = toyRaw();
  const m = fileData(raw, "manifest.json");
  m.setting = "toy_town";
  delete m.plates;
  raw.setting = JSON.parse(JSON.stringify(readSettingDir(ROOT, ROOT).setting));
  fileData(raw, "world/travel.json").travel.push({ between: ["case-000:loc.station", HALL], minutes: 7 });
  fileData(raw, "generators/traffic.json").generators.push({
    ...fileData(raw, "generators/traffic.json").generators[0],
    id: "case-000:gen.square_traffic",
    location: "campaign:loc.town_square",
  });
  raw.setting!.files = [
    ...raw.setting!.files,
    {
      path: "world/people.json",
      data: {
        characters: [{ id: MAYOR, kind: "character", name: "Pat Lund", links: [{ rel: "manages", to: TOWN_ORG }], profile: { age: 50 } }],
        entities: [{ id: TOWN_ORG, kind: "organization", attrs: { name: "Town of Toy Town" }, links: [{ rel: "located_at", to: HALL }], consentAuthority: [{ subsystem: "cctv", sourceIds: [CAMERA] }] }],
      },
    },
  ];
  change(raw, raw.setting as never);
  return raw;
}

/** The same town two years and a half later, with other traffic, so other residents. */
const laterRaw = () =>
  townRaw((raw) => {
    const m = fileData(raw, "manifest.json");
    m.seed = "another case";
    m.t0Calendar = "2028-09-12T07:00";
  });

const withAdditions = (...additions: object[]) =>
  townRaw((raw) => {
    raw.files = [...raw.files, { path: "world/additions.json", data: { additions } }];
    fileData(raw, "world/entities.json").entities.push({
      id: BOOKS,
      kind: "source",
      attrs: { sourceType: "business_records", keeps: ["order"] },
      links: [{ rel: "covers", to: HALL }],
    });
  });

const residents = (b: BakedCase) => b.generatedEntities.filter((e) => e.id.startsWith("campaign:") && e.kind === "character") as Character[];

describe("one shared town", () => {
  const a = bakeRaw(townRaw());
  const b = bakeRaw(laterRaw());
  const shared = residents(a).filter((p) => b.entities.has(p.id));

  it("cases with their own seeds meet different residents, and some of the same", () => {
    expect(shared.length).toBeGreaterThan(50);
    expect(residents(a).some((p) => !b.entities.has(p.id))).toBe(true);
    expect(a.events.filter((e) => e.type === "vehicle_pass").map((e) => e.t)).not.toEqual(b.events.filter((e) => e.type === "vehicle_pass").map((e) => e.t));
  });

  it("who they meet is the same person: name, looks, address, car, plate and number", () => {
    for (const p of [...shared, a.entities.get(MAYOR) as Character]) {
      const q = b.entities.get(p.id) as Character;
      expect(q.name).toBe(p.name);
      expect(q.attrs).toEqual(p.attrs);
      for (const [id, e] of a.entities) if (e.links.some((l) => l.to === p.id && ["registered_to", "owned_by"].includes(l.rel))) expect(b.entities.get(id)).toEqual(e);
    }
    const homes = (c: BakedCase) => shared.map((p) => [...c.entities.values()].find((e) => e.kind === "phone" && e.links.some((l) => l.to === p.id))!.id).map((id) => (PhoneLife.of(c) as unknown as { phones: Map<string, { home?: string }> }).phones.get(id)!.home);
    expect(homes(b)).toEqual(homes(a));
  });

  it("they get older, and their records keep their dates", () => {
    const years = (c: BakedCase) => minutesBetween("2024-01-01T00:00", c.manifest.t0Calendar!) / (365 * 1440);
    for (const p of shared) {
      const gap = (b.entities.get(p.id) as Character).profile.age - p.profile.age;
      expect([2, 3]).toContain(gap);
    }
    const mayor = (b.entities.get(MAYOR) as Character).profile.age;
    expect([50 + Math.floor(years(b)), 51 + Math.floor(years(b))]).toContain(mayor);
    expect(b.characters.get(MAYOR)!.profile.age).toBe(mayor);

    const apart = minutesBetween(a.manifest.t0Calendar!, b.manifest.t0Calendar!);
    const records = (c: BakedCase) =>
      new Map(c.events.filter((e) => ["offense", "license_issued", "vehicle_registration", "phone_service"].includes(e.type) && e.actors.every((x) => x.startsWith("campaign:"))).map((e) => [e.id, e]));
    let checked = 0;
    for (const [id, e] of records(a)) {
      const later = records(b).get(id);
      if (!later) continue;
      expect(later).toEqual({ ...e, t: e.t - apart });
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  }, 30_000);

  it("what only the case has follows the case's seed", () => {
    expect(b.entities.get("case-000:char.owner")!.attrs).not.toEqual(a.entities.get("case-000:char.owner")!.attrs);
  });

  it("gives nobody the reserved numbers, and the rest of the town's numbers to nobody else", () => {
    const town = new Town(a, a.bake.seed);
    const numbers = [...town.phoneNumbers().values()];
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers.some((n) => n.startsWith("555-01"))).toBe(false);
    const all = new Set(numbers);
    for (const e of a.entities.values()) {
      if (e.kind !== "phone") continue;
      const owner = e.links[0]!.to;
      if (town.phoneNumbers().has(owner)) expect(e.attrs["number"]).toBe(town.phoneNumbers().get(owner));
      else expect(all.has(String(e.attrs["number"]))).toBe(false);
    }
  });

  it("a business has one number in every case, also where the case says who answers it", () => {
    const desk = "case-000:phone.town_desk";
    const numbers = (c: BakedCase, owner: string) => [...c.entities.values()].filter((e) => e.kind === "phone" && e.links.some((l) => l.rel === "owned_by" && l.to === owner)).map((e) => e.attrs["number"]);
    const withDesk = bakeRaw(
      townRaw((raw) => {
        const link = (rel: string, to: string) => ({ rel, to });
        fileData(raw, "world/entities.json").entities.push(
          { id: desk, kind: "phone", attrs: { line: "business" }, links: [link("owned_by", TOWN_ORG), link("used_by", "case-000:char.owner")] },
          { id: `${desk}_2`, kind: "phone", links: [link("owned_by", TOWN_ORG)] },
        );
      }),
    );
    const [one] = numbers(a, TOWN_ORG);
    expect(numbers(b, TOWN_ORG)).toEqual([one]);
    expect(withDesk.entities.get(desk)!.attrs["number"]).toBe(one);
    // A second line is another number.
    expect(new Set(numbers(withDesk, TOWN_ORG)).size).toBe(2);
  });

  it("an authored plate or number wins over a resident's, with a warning", () => {
    const { vehicle, owner } = new Town(a, a.bake.seed).residents[0]!;
    const number = new Town(a, a.bake.seed).phoneNumbers().get(owner!.id)!;
    const c = bakeRaw(
      townRaw((raw) => {
        const find = (id: string) => fileData(raw, "world/entities.json").entities.find((e: { id: string }) => e.id === id);
        Object.assign(find("case-000:veh.van").attrs, { plate: vehicle.attrs["plate"], plateState: vehicle.attrs["plateState"] });
        find("case-000:phone.owner").attrs.number = number;
      }),
    );
    const now = new Town(c, c.bake.seed);
    expect(now.residents[0]!.vehicle.attrs["plate"]).not.toBe(vehicle.attrs["plate"]);
    expect(now.residents.slice(1).map((r) => r.vehicle)).toEqual(new Town(a, a.bake.seed).residents.slice(1).map((r) => r.vehicle));
    expect(now.phoneNumbers().get(owner!.id)).not.toBe(number);
    const warnings = validateCase(c).filter((f) => f.severity === "warning").map((f) => f.message);
    expect(warnings).toContainEqual(expect.stringMatching(/^case-000:veh\.van has plate .* which campaign:veh\.gen\.0001 has in every other case/));
    expect(warnings).toContainEqual(expect.stringMatching(/^case-000:phone\.owner has number .* which campaign:char\.gen\.0001 has in every other case/));
  });

  it("a case can't start before the town's date, or set its own plates", () => {
    const early = formatErrors(loadErrors(townRaw((raw) => (fileData(raw, "manifest.json").t0Calendar = "2023-12-31T07:00"))));
    expect(early).toMatch(/manifest\.json: t0Calendar: The case starts before 2024-01-01/);
    expect(formatErrors(loadErrors(townRaw((raw) => (fileData(raw, "manifest.json").plates = { home: "MN" }))))).toMatch(/A case in a setting doesn't set its own plates/);
  });
});

describe("what a case adds to its setting", () => {
  it("is part of the person or place in that case", () => {
    const raw = withAdditions(
      { to: MAYOR, attrs: { heightCm: 170 }, links: [{ rel: "friend_of", to: "case-000:char.owner" }], initialLocation: HALL, caseRole: "witness", secrets: [{ factId: "case-000:fact.employee_took_van", relatedToCase: true, protectiveness: 0.5 }], interview: { refuses: true } },
      { to: TOWN_ORG, consentAuthority: [{ subsystem: "business_records", sourceIds: [BOOKS] }] },
      { to: HALL, attrs: { private: true } },
    );
    const c = loadRaw(raw);
    const mayor = c.characters.get(MAYOR)!;
    expect(mayor).toMatchObject({ name: "Pat Lund", attrs: { heightCm: 170 }, initialLocation: HALL, caseRole: "witness", interview: { refuses: true } });
    expect(mayor.links).toEqual([{ rel: "manages", to: TOWN_ORG }, { rel: "friend_of", to: "case-000:char.owner" }]);
    expect(mayor.secrets).toHaveLength(1);
    expect((c.entities.get(TOWN_ORG) as Character).consentAuthority.map((x) => x.subsystem)).toEqual(["cctv", "business_records"]);
    expect(loadRaw(townRaw()).characters.get(MAYOR)).toMatchObject({ caseRole: "bystander", secrets: [] });
    expect(validateCase(bakeRaw(raw)).filter((f) => f.severity === "error")).toEqual([]);
  });

  it("can't change what the setting says, or hold what doesn't fit", () => {
    const errorsOf = (...a: object[]) => formatErrors(loadErrors(withAdditions(...a)));
    expect(errorsOf({ to: HALL, attrs: { name: "Old town hall" } })).toMatch(/world\/additions\.json: additions\[0\]\.attrs\.name: The setting already says this/);
    expect(errorsOf({ to: TOWN_ORG, links: [{ rel: "located_at", to: "case-000:loc.bakery" }] })).toMatch(/additions\[0\]\.links\[0\]: The setting already says this/);
    expect(errorsOf({ to: "case-000:char.owner", caseRole: "witness" })).toMatch(/additions\[0\]\.to: "case-000:char\.owner" is the case's own/);
    expect(errorsOf({ to: "campaign:char.major" })).toMatch(/defines no "campaign:char\.major" \(did you mean "campaign:char\.mayor"\?\)/);
    expect(errorsOf({ to: MAYOR, attrs: { heightCm: 170 } }, { to: MAYOR, caseRole: "witness" })).toMatch(/additions\[1\]\.to: .*already has an entry/);
    expect(errorsOf({ to: TOWN_ORG, caseRole: "witness" })).toMatch(/additions\[0\]\.caseRole: Only people have "caseRole"/);
  });

  it("is checked like anything else, and problems point at the case's file", () => {
    const errorsOf = (...a: object[]) => formatErrors(loadErrors(withAdditions(...a)));
    expect(errorsOf({ to: MAYOR, links: [{ rel: "friend_of", to: "case-000:char.ghost" }] })).toMatch(/world\/additions\.json: additions\[0\]\.links\[0\]\.to: Unknown entity "case-000:char\.ghost"/);
    expect(errorsOf({ to: MAYOR, links: [{ rel: "freind_of", to: "case-000:char.owner" }] })).toMatch(/world\/additions\.json: additions\[0\]\.links\[0\]\.rel: Unknown link type "freind_of"/);
    expect(errorsOf({ to: MAYOR, attrs: { hieghtCm: 170 } })).toMatch(/world\/additions\.json: additions\[0\]\.attrs\.hieghtCm: Unknown attribute/);
    expect(errorsOf({ to: TOWN_ORG, consentAuthority: [{ subsystem: "cctv", sourceIds: [BOOKS] }] })).toMatch(/world\/additions\.json: additions\[0\]\.consentAuthority\[0\]\.subsystem: .*keeps records for "business_records"/);
    expect(errorsOf({ to: MAYOR, secrets: [{ factId: "case-000:fact.none", relatedToCase: true, protectiveness: 1 }] })).toMatch(/world\/additions\.json: additions\[0\]\.secrets\[0\]\.factId/);
  });

  it("a setting's person has no part in any case", () => {
    const raw = townRaw((_, town) => Object.assign(town.files.at(-1)!.data.characters[0], { secrets: [], caseRole: "witness" }));
    const errors = formatErrors(loadErrors(raw));
    expect(errors).toMatch(/world\/people\.json: characters\[0\]\.secrets: A setting says who someone is, not their part in a case/);
    expect(errors).toMatch(/characters\[0\]\.caseRole/);
  });

  it("without a setting there is nothing to add to", () => {
    const raw = toyRaw();
    raw.files = [...raw.files, { path: "world/additions.json", data: { additions: [{ to: HALL }] } }];
    expect(formatErrors(loadErrors(raw))).toMatch(/additions\[0\]\.to/);
  });
});
