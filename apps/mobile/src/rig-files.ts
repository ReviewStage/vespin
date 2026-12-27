export const RIG_FILE = {
  APP_READY: "app-ready.json",
  LAUNCH_LOAD: "launch-load.json",
  LAUNCH_STAGES: "launch-stages.json",
  MARKS: "marks.json",
  OPENS: "opens.json",
} as const;

type RigFile = (typeof RIG_FILE)[keyof typeof RIG_FILE];

export function writeRigFile(name: RigFile, text: string): void {
  const {
    writeBusyAccountFile,
  }: typeof import("./dev/busy-account-files.js") = require("./dev/busy-account-files.js");

  writeBusyAccountFile(name, text);
}
