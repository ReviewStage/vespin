import fs from "node:fs";
import path from "node:path";
import { jsonStateFile } from "@repo/host/node";
import { wholeNumber } from "@repo/wire";

const QUIET_RELAUNCH_FILE = "quiet-relaunch.json";

const QUIET_RELAUNCH_FRESH_MS = 15 * 60 * 1000;

type QuietRelaunchMarker = { at: number };

function markerFile(stateRoot: string, report: (line: string) => void) {
  return jsonStateFile<QuietRelaunchMarker>({
    directory: () => stateRoot,
    fileName: QUIET_RELAUNCH_FILE,
    read: (record) => {
      const at = wholeNumber(record.at);

      return at === undefined ? undefined : { at };
    },
    write: (marker) => ({ at: marker.at }),
    report,
  });
}

export function markQuietRelaunch(stateRoot: string, report: (line: string) => void): void {
  markerFile(stateRoot, report).update(() => ({ at: Date.now() }));
}

export function takeQuietRelaunch(stateRoot: string, report: (line: string) => void): boolean {
  const marker = markerFile(stateRoot, report).read();

  if (marker === undefined) return false;
  fs.rmSync(path.join(stateRoot, QUIET_RELAUNCH_FILE), { force: true });
  const age = Date.now() - marker.at;

  return age >= 0 && age < QUIET_RELAUNCH_FRESH_MS;
}
