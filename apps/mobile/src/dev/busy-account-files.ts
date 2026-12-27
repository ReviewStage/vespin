import { Directory, File, Paths } from "expo-file-system";
import { hostStateRootIn } from "../host/expo-file-system.js";

const RIG_FOLDER_URI = `file://${hostStateRootIn(Paths.document.uri)}/busy-account`;

export function writeBusyAccountFile(name: string, text: string): void {
  try {
    const folder = new Directory(RIG_FOLDER_URI);
    folder.create({ intermediates: true, idempotent: true });
    new File(folder, name).writeSync(text);
  } catch (cause) {
    console.warn(`The rig's ${name} was not written.`, cause);
  }
}
