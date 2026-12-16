import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import { backgroundPerson, drawName } from "../bake/town";
import { parseId } from "../model/ids";
import type { Rng } from "../rng/rng";
import type { GeneratorContext, GeneratorOutput } from "./types";

/**
 * One town, one population. Whoever a background record names is a person the player can look up
 * like anyone else: if a search found only the people a case cares about, the search itself would
 * say who they are. Records draw on the residents the case has met already (the owners of background
 * vehicles), then on the rest of the town (bake/town.ts), and make people up only when those run out.
 */

/** Background people in records are at least this old. */
const ADULT = 18;

export class Townspeople {
  private made = 0;
  private readonly free: string[];
  /** Slots of residents the case hasn't met, shuffled when they are first needed. */
  private unmet: number[] | undefined;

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
    if (this.free.length === 0) return this.meet(rng) ?? this.create(rng);
    const i = rng.int(0, this.free.length - 1);
    const id = this.free[i]!;
    this.free[i] = this.free.at(-1)!;
    this.free.pop();
    return id;
  }

  /** A resident the case hadn't met, with their vehicle. */
  private meet(rng: Rng): string | undefined {
    const residents = this.ctx.plates && this.ctx.town.size > 0 ? this.ctx.town.residents : [];
    this.unmet ??= rng.fork("unmet").shuffle(residents.map((_, i) => i));
    for (let slot = this.unmet.pop(); slot !== undefined; slot = this.unmet.pop()) {
      const { vehicle, owner } = residents[slot]!;
      if (!owner || this.ctx.entities.has(owner.id) || this.out.producedBy.has(owner.id)) continue;
      this.add(vehicle, owner);
      return owner.id;
    }
    return undefined;
  }

  private create(rng: Rng): string {
    const id = `${this.ctx.namespace}:char.gen.${parseId(this.generatorId)!.slug}.${String(++this.made).padStart(3, "0")}`;
    this.add(backgroundPerson(id, drawName(this.ctx.rules.background.names!, rng), rng.int(ADULT, 86)));
    return id;
  }

  /**
   * One of the people a place brings with it, who aren't among the residents: a pharmacy's
   * prescribers. The same person in every case that uses the place, if it is the town's.
   */
  ofPlace(place: string, role: string, index: number, title: string, ages: readonly [number, number], attrs: Character["attrs"] = {}): string {
    const p = parseId(place)!;
    const id = `${p.namespace}:char.gen.${role}.${p.slug}.${String(index + 1).padStart(3, "0")}`;
    if (this.ctx.entities.has(id) || this.out.producedBy.has(id)) return id;
    const rng = this.ctx.town.rngFor(id).fork(`of_place:${id}`);
    const name = title + drawName(this.ctx.rules.background.names!, rng);
    this.add({ ...backgroundPerson(id, name, rng.int(ages[0], ages[1]) + this.ctx.town.birthdays(id)), attrs });
    return id;
  }

  private add(...entities: (Entity | Character)[]): void {
    for (const e of entities) {
      this.out.entities.push(e);
      this.out.producedBy.set(e.id, this.generatorId);
    }
  }
}
