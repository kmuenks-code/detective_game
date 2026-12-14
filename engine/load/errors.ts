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
}
