import { PERSON_FIELDS, type Addition } from "../model/addition";
import type { Character } from "../model/character";
import { Entity } from "../model/entity";
import type { CaseVocabulary } from "../subsystems/case-vocabulary";
import { suggest } from "../subsystems/vocabulary";
import { formatPath, type DataPath, type LoadError, type Located } from "./errors";

/**
 * Puts what a case adds (`world/` additions) onto its setting's entities, before anything is
 * checked, so every other check sees one entity. Each merged entity remembers which parts the case
 * wrote: problems with those are reported at the case's file, and may name case data (`place`).
 */
export function applyAdditions(additions: readonly Located<Addition>[], entities: Located<Entity>[], characters: Located<Character>[], fromSetting: (file: string) => boolean, vocabulary: CaseVocabulary): LoadError[] {
  const errors: LoadError[] = [];
  const seen = new Set<string>();
  for (const { value: a, file, path } of additions) {
    const err = (p: DataPath, message: string) => errors.push({ file, path: formatPath([...path, ...p]), message });
    if (seen.has(a.to)) {
      err(["to"], `"${a.to}" already has an entry in additions: put it all in one`);
      continue;
    }
    seen.add(a.to);
    const list: Located<Entity | Character>[] = characters.some((l) => l.value.id === a.to) ? characters : entities;
    const i = list.findIndex((l) => l.value.id === a.to);
    const found = list[i];
    if (!found || !fromSetting(found.file)) {
      err(["to"], found ? `"${a.to}" is the case's own: write it where it is defined` : `The case's setting defines no "${a.to}"${suggest(a.to, [...entities, ...characters].filter((l) => fromSetting(l.file)).map((l) => l.value.id))}`);
      continue;
    }
    const e = found.value;
    const person = e.kind === "character";
    const clash = (p: DataPath) => err(p, `The setting already says this about "${a.to}": a case can add to it, not change it`);
    for (const k of Object.keys(a.attrs)) if (e.attrs[k] !== undefined) clash(["attrs", k]);
    if (a.initialLocation !== undefined && e.initialLocation !== undefined) clash(["initialLocation"]);
    a.links.forEach((l, j) => {
      const single = vocabulary.link(l.rel)?.single === true;
      if (e.links.some((x) => x.rel === l.rel && (single || x.to === l.to)) || (single && a.links.findIndex((x) => x.rel === l.rel) < j)) clash(["links", j]);
    });
    if (!person) for (const k of PERSON_FIELDS) if (a[k] !== undefined) err([k], `Only people have "${k}", and "${a.to}" is ${/^[aeiou]/.test(e.kind) ? "an" : "a"} ${e.kind.replace("_", " ")}`);
    if (!person && e.kind !== "organization" && a.consentAuthority.length > 0) err(["consentAuthority"], "Only characters and organizations can consent to anything");

    const consents = [...(e.consentAuthority ?? []), ...a.consentAuthority];
    const merged = {
      ...e,
      attrs: { ...e.attrs, ...a.attrs },
      links: [...e.links, ...a.links],
      ...(a.initialLocation !== undefined ? { initialLocation: a.initialLocation } : {}),
      ...(person || consents.length > 0 ? { consentAuthority: consents } : {}),
      ...(person ? Object.fromEntries(PERSON_FIELDS.filter((k) => a[k] !== undefined).map((k) => [k, a[k]])) : {}),
    } as Entity | Character;
    // An organization's schema has rules of its own (`when` is for people).
    if (!person) for (const issue of Entity.safeParse(merged).error?.issues ?? []) {
      const [k, j, ...rest] = issue.path;
      if (k === "consentAuthority" && typeof j === "number") err([k, j - (e.consentAuthority?.length ?? 0), ...rest], issue.message);
    }
    list[i] = {
      value: merged,
      file: found.file,
      path: found.path,
      added: {
        file,
        path,
        fields: new Set<PropertyKey>([...(a.initialLocation !== undefined ? ["initialLocation"] : []), ...PERSON_FIELDS.filter((k) => a[k] !== undefined)]),
        attrs: new Set<PropertyKey>(Object.keys(a.attrs)),
        after: { links: e.links.length, consentAuthority: e.consentAuthority?.length ?? 0 },
      },
    };
  }
  return errors;
}
