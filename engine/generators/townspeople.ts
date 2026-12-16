import type { Character } from "../model/character";
import { parseId } from "../model/ids";
import type { Rng } from "../rng/rng";
import type { GeneratorContext, GeneratorOutput } from "./types";
import { drawName } from "./workplace";

/**
 * One town, one population. Whoever a background record names is a person the player can look up
 * like anyone else: if a search found only the people a case cares about, the search itself would
 * say who they are. Records draw on the townspeople there already are (the owners of background
 * vehicles) and add more only when those run out.
 */

/** Background people in records are at least this old. */
const ADULT = 18;

/** Someone with no part in the story. What they look like is filled in at bake like anyone's (bake/people.ts). */
export function backgroundPerson(id: string, name: string, age: number): Character {
  return {
    id,
    kind: "character",
    name,
    attrs: {},
    links: [],
    profile: { age, personality: [], routine: [] },
    motivations: [],
    secrets: [],
    caseRole: "bystander",
    knowledge: [],
    consentAuthority: [],
  } as unknown as Character;
}

export class Townspeople {
  private made = 0;
  private readonly free: string[];

  constructor(
    private readonly ctx: GeneratorContext,
    private readonly out: GeneratorOutput,
    private readonly generatorId: string,
    taken: ReadonlySet<string>,
  ) {
    // People with a job on some schedule keep to it: nobody is both the pharmacist and a customer.
    const busy = new Set([...taken, ...ctx.events.filter((e) => e.type === "shift").map((e) => String(e.payload["employee"]))]);
    this.free = [...ctx.background]
      .filter((id) => {
        const e = ctx.entities.get(id);
        return e?.kind === "character" && (e as Character).profile.age >= ADULT && !busy.has(id);
      })
      .sort();
  }

  /** Someone from town who hasn't been drawn yet. */
  draw(rng: Rng): string {
    if (this.free.length === 0) return this.create(rng, "");
    const i = rng.int(0, this.free.length - 1);
    const id = this.free[i]!;
    this.free[i] = this.free.at(-1)!;
    this.free.pop();
    return id;
  }

  /** Someone new, with a title before their name if they have one ("Dr. "). */
  create(rng: Rng, title: string, ages: readonly [number, number] = [ADULT, 86]): string {
    const id = `${this.ctx.namespace}:char.gen.${parseId(this.generatorId)!.slug}.${String(++this.made).padStart(3, "0")}`;
    this.out.entities.push(backgroundPerson(id, title + drawName(this.ctx.rules.background.names!, rng), rng.int(ages[0], ages[1])));
    this.out.producedBy.set(id, this.generatorId);
    return id;
  }
}
