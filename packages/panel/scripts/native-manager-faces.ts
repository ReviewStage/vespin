import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { argv, exit } from "node:process";
import { fileURLToPath } from "node:url";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFaceCharacter,
} from "@repo/features/manager-face";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MANAGER_FACE_SIZE, ManagerFace } from "../src/manager-face/manager-face.js";

const OUT = fileURLToPath(new URL("../../ui-native/assets/manager-faces/", import.meta.url));

const STATE = { REST: "rest", WORKING: "working" } as const;

const TITLE = "A Manager's face";

const SIDE = 20;

function faceSvg(character: ManagerFaceCharacter, working: boolean): string {
  const markup = renderToStaticMarkup(
    createElement(ManagerFace, {
      face: { character, color: MANAGER_FACE_COLOR.YELLOW },
      size: MANAGER_FACE_SIZE.ROW,
      working,
    }),
  );

  const svg = /<svg[\s\S]*?<\/svg>/u.exec(markup)?.[0];

  if (svg === undefined) throw new Error(`native-manager-faces: "${character}" drew no SVG`);

  const defined = new Map(
    [...svg.matchAll(/<path d="([^"]*)" id="([^"]*)"><\/path>/gu)].map(([, d, id]) => [id, d]),
  );

  const written = svg
    .replace(/<mask\b[^>]*>[\s\S]*?<\/mask>/gu, "")
    .replace(/ mask="[^"]*"/gu, "")
    .replace(/<use\b([^>]*?) xlink:href="#([^"]*)"([^>]*)><\/use>/gu, (_, before, id, after) => {
      const d = defined.get(id);

      if (d === undefined) throw new Error(`native-manager-faces: "${character}" uses no "${id}"`);

      return `<path${before}${after} d="${d}"></path>`;
    })
    .replace(/<defs>[\s\S]*?<\/defs>/gu, "")
    .replace(/ (class|focusable|id)="[^"]*"/gu, "")
    .replace(/ width="100%" height="100%"/u, ` width="${SIDE}" height="${SIDE}"`)
    .replace(/\s*\n\s*/gu, " ")
    .replace(/^(<svg[^>]*>)/u, `$1<title>${TITLE}</title>`);

  return `${written}\n`;
}

const wanted = new Map(
  Object.values(MANAGER_FACE_CHARACTER).flatMap((character) => [
    [`${character}-${STATE.REST}.svg`, faceSvg(character, false)],
    [`${character}-${STATE.WORKING}.svg`, faceSvg(character, true)],
  ]),
);

if (argv.includes("--check")) {
  const held = await readdir(OUT).catch(() => []);

  const stale = [
    ...[...wanted].map(([name, svg]) =>
      readFile(join(OUT, name), "utf8").then(
        (kept) => (kept === svg ? undefined : name),
        () => name,
      ),
    ),
    ...held.filter((name) => !wanted.has(name)).map((name) => Promise.resolve(name)),
  ];

  const drifted = (await Promise.all(stale)).filter((name) => name !== undefined);

  if (drifted.length > 0) {
    console.error(
      `error: the iOS app's Manager faces no longer match @repo/panel's (${drifted.join(", ")}); run pnpm --dir packages/panel exec tsx --tsconfig ../../tsconfig.base.json scripts/native-manager-faces.ts`,
    );
    exit(1);
  }
} else {
  await rm(OUT, { recursive: true, force: true });

  await mkdir(OUT, { recursive: true });
  await Promise.all([...wanted].map(([name, svg]) => writeFile(join(OUT, name), svg)));
}
