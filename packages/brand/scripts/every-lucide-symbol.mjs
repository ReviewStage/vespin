import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { regularSymbolTemplate } from "./lucide-symbols.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const UI_MANIFEST = join(HERE, "..", "..", "ui", "package.json");

export const lucideAssetName = (icon) =>
  icon.replace(/(?:^|-)([a-z0-9])/g, (_, letter) => letter.toUpperCase());

function iconsDirectory() {
  return dirname(createRequire(UI_MANIFEST).resolve("lucide-react/dist/esm/icons/x.mjs"));
}

async function drawings() {
  const directory = iconsDirectory();
  const files = readdirSync(directory).filter((file) => file.endsWith(".mjs"));

  const read = await Promise.all(
    files.map(async (file) => {
      const { __iconData } = await import(pathToFileURL(join(directory, file)).href);

      return __iconData === undefined
        ? undefined
        : { name: lucideAssetName(basename(file, ".mjs")), node: __iconData.node };
    }),
  );

  return read.filter((drawing) => drawing !== undefined).sort((a, b) => (a.name < b.name ? -1 : 1));
}

export async function everyLucideSymbol(held = new Set()) {
  return (await drawings())
    .filter(({ name }) => !held.has(name))
    .map(({ name, node }) => ({ name, svg: regularSymbolTemplate(node) }));
}

export async function everyLucideName() {
  return (await drawings()).map(({ name }) => name);
}
