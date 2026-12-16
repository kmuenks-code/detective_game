import type { Character } from "../model/character";
import { tokensIn } from "../model/interview";

export interface PlainName {
  id: string;
  name: string;
  words: RegExp;
}

/** The first and last names of a case's characters, to be found where text gives one without a token. */
export function characterNames(characters: Iterable<Character>): PlainName[] {
  const out: PlainName[] = [];
  for (const ch of characters) {
    const parts = ch.name.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, ""));
    for (const w of new Set([parts[0]!, parts.at(-1)!])) {
      if (w.length >= 3 && /^\p{Lu}/u.test(w)) out.push({ id: ch.id, name: w, words: new RegExp(`(^|[^\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, "u") });
    }
  }
  return out;
}

/** What is wrong with the names in a text, its tokens aside: a token is how the player learns someone exists. */
export function plainNames(plain: string, names: readonly PlainName[], speaker?: string): string[] {
  return names
    .filter((n) => n.id !== speaker && n.words.test(plain))
    .map((n) => `"${n.name}" is a character's name: write {${n.id}|${n.name}}, so the player learns of them and the record mentions them`);
}

/** Problems with words somebody is heard to say in an event's payload: entity tokens only, and no name without one. */
export function saidProblems(text: string, names: readonly PlainName[]): string[] {
  const out: string[] = [];
  let plain = text;
  for (const { raw, token } of tokensIn(text)) {
    plain = plain.replace(raw, " ");
    if (token?.kind !== "entity") out.push(`"${raw}" means nothing here: use {<entity id>} or {<entity id>|words}`);
  }
  if (/[{}]/.test(plain)) out.push("A { or } without its pair");
  return [...out, ...plainNames(plain, names)];
}
