import type { z } from "zod";
import type { Town } from "../bake/town";
import type { CalendarAnchor } from "../model/calendar";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { IdKind } from "../model/ids";
import type { PlatesConfig } from "../model/plates";
import type { NoiseSettings, WorldRules } from "../model/world-rules";
import type { TravelTime } from "../model/travel";
import type { CaseVocabulary } from "../subsystems/case-vocabulary";
import type { Rng } from "../rng/rng";

/**
 * A background generator turns a few lines of case config into many world events (and the
 * entities they need), using the seeded RNG. Generated data is world truth like any other:
 * validated by the same checks, projected into evidence by the same subsystems.
 */
export interface GeneratorDef<C extends { id: string; type: string }> {
  type: C["type"];
  schema: z.ZodType<C>;
  /** Load-time checks: references in the config resolve, subsystems are listed. */
  check(config: C, h: GeneratorCheckHelpers): void;
  /** Checks against the effective world rules (after overrides), e.g. a named profile exists. */
  checkRules(config: C, rules: WorldRules, err: (path: readonly PropertyKey[], message: string) => void): void;
  /**
   * Runs every config of this type together (so they can share state, e.g. one vehicle pool).
   * Must be deterministic: randomness only from `ctx.rng` forks.
   */
  generate(configs: readonly C[], ctx: GeneratorContext): GeneratorOutput;
}

export interface GeneratorCheckHelpers {
  ref(id: string, path: readonly PropertyKey[], expect?: IdKind): void;
  subsystem(id: string, path: readonly PropertyKey[]): void;
  err(path: readonly PropertyKey[], message: string): void;
  vocabulary: CaseVocabulary;
}

export interface GeneratorContext {
  namespace: string;
  /** Root bake stream. Generators fork it; they never draw from it directly. */
  rng: Rng;
  /** Who lives here, whichever case it is. What someone *is* comes from its streams, not `rng`. */
  town: Town;
  /** The subsystems the case lists: what nobody can ask about needn't be made. */
  subsystems: ReadonlySet<string>;
  rules: WorldRules;
  /** World-rule noise defaults with the manifest's noise settings applied. */
  noise: NoiseSettings;
  travel: TravelTime;
  vocabulary: CaseVocabulary;
  anchor: CalendarAnchor;
  /** Authored entities (and anything generated earlier in the bake). */
  entities: ReadonlyMap<string, Entity | Character>;
  /** The ids of those that earlier generators made: people and things with no part in the story. */
  background: ReadonlySet<string>;
  /** The log so far: authored events, series, and what earlier generators made. Background data must fit it. */
  events: readonly WorldEvent[];
  /** Plate states (setting or case). The loader requires them when there is vehicle traffic. */
  plates: PlatesConfig | undefined;
}

export interface GeneratorStats {
  events: number;
  /** Window length in minutes. */
  minutes: number;
}

export interface GeneratorOutput {
  entities: (Entity | Character)[];
  events: WorldEvent[];
  /** Which generator produced each generated id. */
  producedBy: Map<string, string>;
  stats: Record<string, GeneratorStats>;
}

export class GenerationError extends Error {
  constructor(
    readonly generatorId: string,
    message: string,
  ) {
    super(message);
  }
}
