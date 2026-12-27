import fs from "node:fs";
import path from "node:path";
import { jsonStateFile } from "@repo/device/node";
import { text, wholeNumber } from "@repo/wire";

const QUIET_RELAUNCH_FILE = "quiet-relaunch.json";

const QUIET_RELAUNCH_FRESH_MS = 15 * 60 * 1000;

type QuietRelaunchMarker = { at: number; version: string };

function markerFile(stateRoot: string, report: (line: string) => void) {
  return jsonStateFile<QuietRelaunchMarker>({
    directory: () => stateRoot,
    fileName: QUIET_RELAUNCH_FILE,
    read: (record) => {
      const at = wholeNumber(record.at);
      const version = text(record.version);

      return at === undefined || version === undefined ? undefined : { at, version };
    },
    write: (marker) => ({ at: marker.at, version: marker.version }),
    report,
  });
}

export function markQuietRelaunch(
  stateRoot: string,
  version: string,
  report: (line: string) => void,
): void {
  markerFile(stateRoot, report).update(() => ({ at: Date.now(), version }));
}

export function takeQuietRelaunch(
  stateRoot: string,
  runningVersion: string,
  report: (line: string) => void,
): boolean {
  const marker = markerFile(stateRoot, report).read();

  if (marker === undefined) return false;

  try {
    fs.rmSync(path.join(stateRoot, QUIET_RELAUNCH_FILE), { force: true });
  } catch (error) {
    report(
      `Could not clear ${QUIET_RELAUNCH_FILE}: ${error instanceof Error ? error.message : String(error)}`,
    );

    return false;
  }

  const age = Date.now() - marker.at;

  return marker.version === runningVersion && age >= 0 && age < QUIET_RELAUNCH_FRESH_MS;
}
