import type { Character, KnowledgeEntry } from "../model/character";
import type { Condition } from "../model/condition";
import { parseId } from "../model/ids";
import { tokensIn, variantsOf, type InterviewRules, type TopicDef, type Wording } from "../model/interview";
import type { ParsedCase } from "./case-package";
import { formatPath, type DataPath, type LoadError } from "./errors";

/**
 * Checks on interviews that need the whole case and the effective world rules (references are
 * checked in integrity.ts):
 *  - a question match fits its topic (a subject the topic can take, a window only where it asks one)
 *  - text is written for knowledge the character has, once, and its tokens mean something
 *  - no character is named in text without a token: a token is how the player learns someone exists
 *    and how the statement's record knows whom it mentions
 * Warnings: a fact no question can reach, and facts a character would tell that have no text.
 */
export function checkInterviews(parsed: ParsedCase, rules: InterviewRules | undefined): { errors: LoadError[]; warnings: LoadError[] } {
  const { collections: c, manifest } = parsed;
  const errors: LoadError[] = [];
  const warnings: LoadError[] = [];
  const err = (file: string, path: DataPath, message: string) => errors.push({ file, path: formatPath(path), message });
  const warn = (file: string, path: DataPath, message: string) => warnings.push({ file, path: formatPath(path), message });

  const used = (manifest.subsystems as readonly string[]).includes("interviews");
  if (!used) {
    const first = c.interviews[0] ?? c.topics[0];
    if (first) err(first.file, first.path, `Interview text and questions need the "interviews" subsystem in manifest.json`);
    return { errors, warnings };
  }
  if (!rules) {
    err("rules/world-rules.json", ["interviews"], `Cases that use interviews need the "interviews" section (questions, stance, lines)`);
    return { errors, warnings };
  }

  const topics = new Map<string, TopicDef>([...rules.topics, ...c.topics.map((l) => l.value)].map((t) => [t.id as string, t]));
  const kinds = new Map<string, string>([...c.entities, ...c.characters].map((l) => [l.value.id as string, l.value.kind]));
  const facts = new Map(c.facts.map((l) => [l.value.id as string, l.value]));
  const characters = new Map<string, Character>(c.characters.map((l) => [l.value.id as string, l.value]));

  // Every knowledge entry with where it was written.
  const knowledge = new Map<string, { entry: KnowledgeEntry; file: string; path: DataPath }[]>();
  const add = (id: string, entry: KnowledgeEntry, file: string, path: DataPath) => {
    const list = knowledge.get(id) ?? [];
    list.push({ entry, file, path });
    knowledge.set(id, list);
  };
  for (const { value: ch, file, path } of c.characters) ch.knowledge.forEach((k, i) => add(ch.id, k, file, [...path, "knowledge", i]));
  for (const { value: ks, file, path } of c.knowledge) ks.entries.forEach((k, i) => add(ks.character, k, file, [...path, "entries", i]));

  for (const [who, list] of knowledge) {
    for (const { entry: k, file, path } of list) {
      (k.disclosure.topics ?? []).forEach((m, i) => {
        if (typeof m === "string") return;
        const t = topics.get(m.topic);
        if (!t) return; // reported as an unknown id
        const at = [...path, "disclosure", "topics", i];
        const kind = m.subject === undefined ? undefined : kinds.get(m.subject);
        if (m.subject !== undefined && !t.subject) err(file, [...at, "subject"], `"${m.topic}" asks about no subject`);
        else if (kind !== undefined && !(t.subject as readonly string[]).includes(kind)) err(file, [...at, "subject"], `"${m.topic}" can't be asked about a ${kind} (only: ${t.subject!.join(", ")})`);
        if (t.consent) err(file, at, `"${m.topic}" asks for consent, which consentAuthority and offers answer, not knowledge`);
        if (m.window !== undefined && !t.window) err(file, [...at, "window"], `"${m.topic}" asks about no time window`);
      });
      const opens = k.disclosure.default !== "never" || k.disclosure.unlockedBy !== undefined || k.disclosure.lieWith !== undefined;
      const silent = k.disclosure.default === "volunteer" || (k.disclosure.default === "if_confronted" && k.disclosure.lieWith === undefined);
      const about = [...(facts.get(k.factId)?.about ?? []), ...(k.disclosure.lieWith ? (facts.get(k.disclosure.lieWith)?.about ?? []) : [])];
      if (opens && !silent && !k.disclosure.topics && about.length === 0) {
        warn(file, [...path, "disclosure"], `No question reaches what ${who} knows about "${k.factId}": give the fact an \`about\`, or this entry \`topics\``);
      }
    }
  }

  // Names that must not appear as plain text: a character's full, first and last name.
  const names: { id: string; words: RegExp; name: string }[] = [];
  for (const ch of characters.values()) {
    const parts = ch.name.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, ""));
    for (const w of new Set([parts[0]!, parts.at(-1)!])) {
      if (w.length >= 3 && /^\p{Lu}/u.test(w)) names.push({ id: ch.id, name: w, words: new RegExp(`(^|[^\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, "u") });
    }
  }

  const wording = (who: string, w: Wording, file: string, path: DataPath, opts: { when: boolean }) => {
    variantsOf(w).forEach((v, i) => {
      const at = typeof w === "string" ? path : [...path, i, "text"];
      let plain = v.text;
      for (const { raw, token } of tokensIn(v.text)) {
        plain = plain.replace(raw, " ");
        if (!token) err(file, at, `"${raw}" means nothing here: use {time}, {day}, {<entity id>} or {<entity id>|words}`);
        else if (token.kind === "entity") {
          if (!kinds.has(token.id!)) err(file, at, `Unknown entity "${token.id}"`);
        } else if (!opts.when) err(file, at, `${raw} needs something that happened and that the speaker remembers: only statements of facts they believe can use it`);
        else if (token.kind === "day" && !manifest.t0Calendar) err(file, at, "{day} needs the manifest's t0Calendar");
      }
      if (/[{}]/.test(plain)) err(file, at, "A { or } without its pair");
      for (const n of names) {
        if (n.id !== who && n.words.test(plain)) err(file, at, `"${n.name}" is a character's name: write {${n.id}|${n.name}}, so the player learns of them and the statement mentions them`);
      }
    });
  };

  const written = new Set<string>();
  const seen = new Set<string>();
  for (const { value: t, file, path } of c.interviews) {
    const who = t.character as string;
    if (seen.has(who)) err(file, [...path, "character"], `${who} already has interview text: keep it in one entry`);
    seen.add(who);
    if (t.opening !== undefined) wording(who, t.opening, file, [...path, "opening"], { when: false });
    (["evasive", "unknown"] as const).forEach((pool) => t[pool]?.forEach((line, i) => wording(who, line, file, [...path, pool, i], { when: false })));
    const gives = characters.get(who);
    const mayGive = new Set<string>([...(gives?.consentAuthority ?? []), ...(gives?.offers ?? [])].flatMap((a) => a.sourceIds));
    t.consents?.forEach((s, i) => {
      if (!mayGive.has(s.source)) err(file, [...path, "consents", i, "source"], `${who} never hands over "${s.source}": it is in neither their consentAuthority nor their offers`);
      wording(who, s.text, file, [...path, "consents", i, "text"], { when: false });
    });
    const entries = knowledge.get(who) ?? [];
    t.statements.forEach((s, i) => {
      const at = [...path, "statements", i];
      const entry = entries.find((e) => e.entry.factId === s.factId);
      const lie = entries.some((e) => e.entry.disclosure.lieWith === s.factId);
      const key = `${who}|${s.factId}`;
      if (written.has(key)) err(file, [...at, "factId"], `${who} already has text for "${s.factId}"`);
      written.add(key);
      if (!entry && !lie && facts.has(s.factId)) err(file, [...at, "factId"], `${who} has no knowledge of "${s.factId}" and tells no lie with it`);
      wording(who, s.text, file, [...at, "text"], { when: entry !== undefined && !entry.entry.asserts });
    });
  }

  for (const [who, list] of knowledge) {
    if (characters.get(who)?.interview?.refuses === true) continue;
    const missing = list.flatMap(({ entry: k }) => {
      const tells = k.disclosure.default !== "never" || k.disclosure.unlockedBy !== undefined;
      return [...(tells ? [k.factId] : []), ...(k.disclosure.lieWith ? [k.disclosure.lieWith] : [])].filter((f) => !written.has(`${who}|${f}`));
    });
    if (missing.length) {
      const first = list[0]!;
      warn(first.file, first.path.slice(0, 2), `${who} has no interview text yet for ${missing.length} of the things they can say: ${missing.map((f) => parseId(f)?.slug ?? f).join(", ")}`);
    }
  }
  return { errors, warnings };
}

/** Conditions inside interview text, for reference checks. */
export function wordingConditions(w: Wording): { condition: Condition; path: DataPath }[] {
  return typeof w === "string" ? [] : w.flatMap((v, i) => (v.when ? [{ condition: v.when, path: [i, "when"] }] : []));
}
