import { useCallback, useSyncExternalStore } from "react";
import type { PlayerState, Session } from "../../engine/public";

/** The player's state, re-rendering whenever the session changes. */
export function usePlayer(session: Session): PlayerState {
  const subscribe = useCallback((listener: () => void) => session.subscribe(listener), [session]);
  const snapshot = useCallback(() => session.player(), [session]);
  return useSyncExternalStore(subscribe, snapshot);
}

/** "2 h 05 min" */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  const parts: string[] = [];
  if (d) parts.push(`${d} d`);
  if (h || d) parts.push(`${h} h`);
  parts.push(`${String(mm).padStart(d || h ? 2 : 1, "0")} min`);
  return parts.join(" ");
}

/** An entity's label if the player knows it, else its id. */
export function labelOf(session: Session, id: string): string {
  return session.entityCard(id)?.label ?? id;
}
