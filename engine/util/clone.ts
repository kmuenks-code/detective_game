/** Deep copy of a plain JSON value (game state, payloads). Portable: no platform structuredClone. */
export function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
