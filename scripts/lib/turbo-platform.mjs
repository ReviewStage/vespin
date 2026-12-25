import { writeFileSync } from "node:fs";

const PLATFORM = `${process.platform}-${process.arch}-node${process.versions.node.split(".")[0]}`;

writeFileSync(
  new URL("../../turbo-platform.json", import.meta.url),
  `${JSON.stringify(PLATFORM)}\n`,
);
