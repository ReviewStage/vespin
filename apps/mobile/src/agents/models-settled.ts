import type { AppHostRead, AppTranscript } from "@repo/host/app-state";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";

export function modelsSettled(
  catalog: HeldStanding,
  transcript: AppHostRead<AppTranscript> | undefined,
): boolean {
  if (catalog === HELD_STANDING.NEVER) return false;
  const rows = transcript?.rows;

  if (rows === undefined) return transcript?.failed === true;

  return rows.pages > 0 || rows.failure !== undefined;
}
