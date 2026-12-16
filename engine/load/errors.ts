export type DataPath = readonly PropertyKey[];

/** A problem found while loading a case: which file, where inside it, and what is wrong. */
export interface LoadError {
  file: string;
  path: string;
  message: string;
}

/** `["events", 3, "actors", 0]` → `events[3].actors[0]` */
export function formatPath(path: DataPath): string {
  let out = "";
  for (const seg of path) {
    if (typeof seg === "number") out += `[${seg}]`;
    else out += out === "" ? String(seg) : `.${String(seg)}`;
  }
  return out;
}

export function formatError(e: LoadError): string {
  return e.path ? `${e.file}: ${e.path}: ${e.message}` : `${e.file}: ${e.message}`;
}

/** Where a parsed item came from, for error messages. */
export interface Located<T> {
  value: T;
  file: string;
  path: DataPath;
  /** Set on a setting's entity that the case added to (additions.ts): which parts are the case's, and where they are written. */
  added?: {
    file: string;
    path: DataPath;
    fields: ReadonlySet<PropertyKey>;
    attrs: ReadonlySet<PropertyKey>;
    /** Lists: the case's entries come after this many of the setting's. */
    after: Readonly<Record<string, number>>;
  };
}

/** Where a part of a parsed item was written: the item's own file, or the case's additions to it. */
export function place(l: Located<unknown>, part: DataPath = []): { file: string; path: DataPath } {
  const [key, next, ...rest] = part;
  if (l.added && key !== undefined) {
    const { file, path, fields, attrs, after } = l.added;
    if (fields.has(key) || (key === "attrs" && next !== undefined && attrs.has(next))) return { file, path: [...path, ...part] };
    const start = after[String(key)];
    if (start !== undefined && typeof next === "number" && next >= start) return { file, path: [...path, key, next - start, ...rest] };
  }
  return { file: l.file, path: [...l.path, ...part] };
}
