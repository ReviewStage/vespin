import { Directory, File, Paths } from "expo-file-system";
import { hostStateRootIn } from "./host/expo-file-system.js";

export const RIG_FILE = {
  APP_READY: "app-ready.json",
  LAUNCH_LOAD: "launch-load.json",
  LAUNCH_STAGES: "launch-stages.json",
  MARKS: "marks.json",
} as const;

type RigFile = (typeof RIG_FILE)[keyof typeof RIG_FILE];

const RIG_FOLDER_URI = `file://${hostStateRootIn(Paths.document.uri)}/busy-account`;

export function writeRigFile(name: RigFile, text: string): void {
  try {
    const folder = new Directory(RIG_FOLDER_URI);
    folder.create({ intermediates: true, idempotent: true });
    new File(folder, name).writeSync(text);
  } catch (cause) {
    console.warn(`The rig's ${name} was not written.`, cause);
  }
}
