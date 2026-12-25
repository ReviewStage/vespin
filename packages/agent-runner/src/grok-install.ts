import { pinnedInstallScript, quoted } from "./pinned-install.js";
import { GROK_PIN } from "./pins.js";

const KEPT_FOLDER = `${GROK_PIN.DIRECTORY}/${GROK_PIN.VERSION}`;

const UNPACKED = "grok";

const DECOMPRESS =
  'require("node:stream").pipeline(require("node:fs").createReadStream(process.argv[1]), require("node:zlib").createBrotliDecompress(), require("node:fs").createWriteStream(process.argv[2]), (error) => { if (error) throw error; })';

export const GROK_PATH = `${KEPT_FOLDER}/${GROK_PIN.BINARY}`;

export function grokInstallScript(node: string): string {
  return pinnedInstallScript({
    name: "grok",
    folder: KEPT_FOLDER,
    binary: GROK_PATH,
    link: GROK_PIN.LINK,
    builds: GROK_PIN.BUILDS,
    unpack: [
      `tar -xzf "$work/cli.tar.gz" -C "$work" ${quoted(GROK_PIN.MEMBER)}`,
      `${quoted(node)} -e ${quoted(DECOMPRESS)} "$work"/${quoted(GROK_PIN.MEMBER)} "$work"/${quoted(UNPACKED)}`,
    ],
    unpacked: UNPACKED,
  });
}
