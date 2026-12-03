import { readFile, writeFile } from "node:fs/promises";
import { argv, exit } from "node:process";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BootFrame } from "../src/components/boot-frame/boot-frame.js";

const DOCUMENTS = [
  fileURLToPath(new URL("../../../apps/web/app.html", import.meta.url)),
  fileURLToPath(new URL("../../../apps/desktop/src/renderer/index.html", import.meta.url)),
] as const;

const MARKER = {
  START:
    "<!-- boot-frame: written by packages/ui/scripts/boot-frame.ts from @repo/ui's BootFrame -->",
  END: "<!-- /boot-frame -->",
} as const;

function framed(html: string, start: number, end: number, markup: string): string {
  const lineStart = html.lastIndexOf("\n", start) + 1;
  const indent = html.slice(lineStart, start);

  return `${html.slice(0, start)}${MARKER.START}\n${indent}${markup}\n${indent}${html.slice(end)}`;
}

function written(file: string, html: string, markup: string): string {
  const start = html.indexOf(MARKER.START);
  const end = html.indexOf(MARKER.END, start);

  if (start === -1 || end === -1) {
    throw new Error(`${file} holds no ${MARKER.START} … ${MARKER.END} for the frame`);
  }

  return framed(html, start, end, markup);
}

const markup = renderToStaticMarkup(createElement(BootFrame));
const checking = argv.includes("--check");
let drifted = false;

for (const file of DOCUMENTS) {
  const kept = await readFile(file, "utf8");
  const wanted = written(file, kept, markup);

  if (kept === wanted) continue;

  if (checking) {
    console.error(`error: ${file}'s loading frame no longer matches @repo/ui's BootFrame`);
    drifted = true;
  } else {
    await writeFile(file, wanted);
  }
}

if (drifted) {
  console.error("run pnpm --dir packages/ui exec tsx scripts/boot-frame.ts");
  exit(1);
}
