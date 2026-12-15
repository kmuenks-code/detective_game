import type { SaveBlob } from "../../engine/public";

/**
 * Autosaves in the browser's localStorage, one per case. The save itself is an opaque blob from
 * the engine (it holds hidden world state): the UI stores it and hands it back, and never reads it.
 * Next to it the UI keeps its own small summary for the case picker.
 */

export interface SaveInfo {
  /** The in-game clock when saved, as the case writes it. */
  clock: string;
  /** Real time, ISO. */
  savedAt: string;
}

const PREFIX = "the-missing:";
const blobKey = (caseId: string) => `${PREFIX}save:${caseId}`;
const infoKey = (caseId: string) => `${PREFIX}save-info:${caseId}`;

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function readSave(caseId: string): { blob: SaveBlob; info: SaveInfo } | undefined {
  const s = storage();
  const blob = s?.getItem(blobKey(caseId));
  if (!blob) return undefined;
  let info: SaveInfo = { clock: "", savedAt: "" };
  try {
    const raw = JSON.parse(s?.getItem(infoKey(caseId)) ?? "{}") as Partial<SaveInfo>;
    info = { clock: typeof raw.clock === "string" ? raw.clock : "", savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "" };
  } catch {
    // A broken summary only loses the label; the save is still there.
  }
  return { blob: blob as SaveBlob, info };
}

/** Stores a save. False if the browser refused (storage full or blocked). */
export function writeSave(caseId: string, blob: SaveBlob, info: SaveInfo): boolean {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(blobKey(caseId), blob);
    s.setItem(infoKey(caseId), JSON.stringify(info));
    return true;
  } catch {
    return false;
  }
}

export function discardSave(caseId: string): void {
  const s = storage();
  s?.removeItem(blobKey(caseId));
  s?.removeItem(infoKey(caseId));
}
