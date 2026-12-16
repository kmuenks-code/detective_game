import { z } from "zod";
import type { WorldEvent } from "../model/event";
import { CharId, GenId, LocId, Slug, parseId } from "../model/ids";
import { GameTime } from "../model/time";
import { ACCESS, ACCESS_LOGS } from "../subsystems/access-logs.vocab";
import { BUSINESS_RECORDS } from "../subsystems/business-records.vocab";
import { nestedPlaces } from "../subsystems/places";
import type { GeneratorContext, GeneratorDef, GeneratorOutput } from "./types";
import { Townspeople } from "./townspeople";
import { Whereabouts, daysOf, endsAfterItStarts, hoursOn, hoursShape } from "./workplace";

/**
 * `staff_activity`: a workplace's ordinary week. Each line of `shifts` is one person's regular
 * shift: an authored character (`who`), or an employee from town (townspeople.ts). It makes
 *
 *   - a `shift` event for each day (the schedule: who was meant to be there)
 *   - with `badge`, a badge in and a badge out
 *   - with `login`, a login to that system as they start
 *   - with `opens`, the alarm disarmed before the shift; with `closes`, armed after it
 *
 * The log so far wins. An authored character does nothing here when it puts them elsewhere, and
 * badges out only after the last thing it has them do there that evening; an
 * evening whose last alarm event is authored isn't closed twice; and if anyone was still using the
 * door after closing time, the last of them arms the alarm, after that.
 *
 * From T0 on records still name everyone, but the events don't place them: what they do
 * then depends on the player. Someone who has died stops coming. `absentFrom` is for someone who stays on the schedule but stops coming.
 */

const ShiftLine = z
  .strictObject({
    who: CharId.optional(),
    /** As the schedule puts it ("cashier"). */
    role: z.string().trim().min(1),
    ...hoursShape,
    badge: z.boolean().default(false),
    login: Slug.optional(),
    opens: z.boolean().default(false),
    closes: z.boolean().default(false),
    absentFrom: GameTime.optional(),
  })
  .refine(endsAfterItStarts, { message: "to must be after from", path: ["to"] });

export const StaffActivityConfig = z.strictObject({
  id: GenId,
  type: z.literal("staff_activity"),
  description: z.string().optional(),
  /** The workplace. */
  location: LocId,
  window: z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
  shifts: z.array(ShiftLine).min(1),
});
export type StaffActivityConfig = z.infer<typeof StaffActivityConfig>;

const ALARM = "alarm";
const BADGE = "badge";
/** How long after closing time an authored event still belongs to that evening. */
const EVENING = 360;

function generate(configs: readonly StaffActivityConfig[], ctx: GeneratorContext): GeneratorOutput {
  const out: GeneratorOutput = { entities: [], events: [], producedBy: new Map(), stats: {} };
  const where = new Whereabouts(ctx);
  const hired = new Set<string>();

  for (const c of [...configs].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const people = ctx.rng.fork(`gen:${c.id}:people`);
    const town = new Townspeople(ctx, out, c.id, hired);
    const staff = c.shifts.map((s) => {
      const person = s.who ?? town.draw(people);
      hired.add(person);
      return { ...s, person };
    });
    const rng = ctx.rng.fork(`gen:${c.id}`);
    const slug = parseId(c.id)!.slug;
    const places = nestedPlaces(ctx.entities.values(), c.location);
    const authored = ctx.events.filter((e) => e.type === ACCESS && e.location !== undefined && places.has(e.location)).sort((a, b) => a.t - b.t);
    let n = 0;

    const add = (e: Pick<WorldEvent, "t" | "type" | "payload"> & { tEnd?: number; actors?: string[] }) => {
      if (e.t < c.window.from || e.t >= c.window.to) return;
      const ev = {
        id: `${ctx.namespace}:evt.gen.${slug}.${String(++n).padStart(6, "0")}`,
        actors: [],
        location: c.location,
        tags: ["background"],
        facts: [],
        conveys: [],
        ...e,
      } as unknown as WorldEvent;
      out.events.push(ev);
      out.producedBy.set(ev.id, c.id);
      where.add(ev);
    };
    const there = (p: string, t: number, absentFrom?: number) =>
      (absentFrom === undefined || t < absentFrom) && (t >= 0 ? !where.dead(p, t) : where.canBeAt(p as CharId, c.location, t));
    const use = (person: string, t: number, system: string, action: string) =>
      add({ t, type: ACCESS, actors: t < 0 ? [person] : [], payload: { system, action, user: person } });

    for (const day of daysOf(c.window, ctx)) {
      // Every draw happens whoever turns up, so one person's absence changes nobody else's day.
      const today = staff.flatMap((s) => {
        const on = hoursOn(s, day);
        return on ? [{ ...s, on, early: rng.int(5, 20), start: rng.int(0, 10), late: rng.int(5, 20) }] : [];
      });
      for (const s of today) {
        add({ t: s.on.from, tEnd: s.on.to, type: "shift", payload: { employee: s.person, role: s.role } });
        if (s.badge) {
          const stayed = where.stayedUntil(s.person, places, s.on.to, EVENING);
          const at = { in: s.on.from - s.early, out: stayed === undefined ? s.on.to + s.late : stayed + 1 };
          for (const way of ["in", "out"] as const) {
            const logged = authored.some((e) => e.payload["system"] === BADGE && e.payload["action"] === way && e.t >= s.on.from - 60 && e.t < s.on.to + EVENING && (e.payload["user"] ?? e.actors[0]) === s.person);
            if (!logged && there(s.person, at[way], s.absentFrom)) use(s.person, at[way], BADGE, way);
          }
        }
        if (s.login !== undefined && there(s.person, s.on.from + s.start, s.absentFrom)) use(s.person, s.on.from + s.start, s.login, "login");
      }
      const opener = today.filter((s) => s.opens).sort((a, b) => a.on.from - b.on.from).find((s) => there(s.person, s.on.from - s.early, s.absentFrom));
      if (opener) use(opener.person, opener.on.from - opener.early, ALARM, "disarm");

      const closers = today.filter((s) => s.closes).sort((a, b) => b.on.to - a.on.to);
      if (!closers[0]) continue;
      const closing = closers[0].on.to;
      const evening = authored.filter((e) => e.t >= closing - 60 && e.t < closing + EVENING && e.payload["system"] !== undefined);
      if (evening.some((e) => e.payload["system"] === ALARM)) continue;
      const last = evening.at(-1);
      const lastUser = last?.payload["user"] ?? last?.actors[0];
      if (last && last.t >= closing && typeof lastUser === "string") {
        use(lastUser, last.t + 1, ALARM, "arm");
        continue;
      }
      const closer = closers.find((s) => there(s.person, s.on.to + s.late, s.absentFrom));
      if (closer) use(closer.person, closer.on.to + closer.late, ALARM, "arm");
    }
    out.stats[c.id] = { events: n, minutes: c.window.to - c.window.from };
  }
  return out;
}

export const staffActivity: GeneratorDef<StaffActivityConfig> = {
  type: "staff_activity",
  schema: StaffActivityConfig,
  check(config, h) {
    h.ref(config.location, ["location"], "loc");
    h.subsystem(BUSINESS_RECORDS, ["type"]);
    if (config.shifts.some((s) => s.login !== undefined || s.badge || s.opens || s.closes)) h.subsystem(ACCESS_LOGS, ["shifts"]);
    config.shifts.forEach((s, i) => {
      if (s.who) h.ref(s.who, ["shifts", i, "who"], "char");
    });
  },
  checkRules(config, rules, err) {
    if (!rules.background.names && config.shifts.some((s) => !s.who)) err(["type"], "staff_activity needs world rules background.names for employees without `who`");
  },
  generate,
};
