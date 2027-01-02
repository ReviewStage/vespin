import { launchBusyAccount, launchFixtureProfile } from "./host/launch-arguments.js";
import { RIG_FILE, writeRigFile } from "./rig-files.js";
import type { SurfaceOpenMark } from "./surface-open-span.js";

const ON_RIG = launchBusyAccount() || launchFixtureProfile() !== undefined;

const WRITE_AFTER_MS = 1000;

const marks = new Map<number, SurfaceOpenMark>();

let writing = false;

export function markRigOpen(serial: number, mark: SurfaceOpenMark): void {
  if (!ON_RIG) return;
  marks.set(serial, mark);

  if (writing) return;
  writing = true;
  setTimeout(() => {
    writing = false;
    writeRigFile(RIG_FILE.OPENS, JSON.stringify([...marks.values()]));
  }, WRITE_AFTER_MS);
}
