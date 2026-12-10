import { readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const ROOT = path.join(import.meta.dirname, "..", "..", "..");

const INLINED_PAGE = "app.html";

const SCRIPT_END = /<\/script/iu;

export const INLINED_BOOT_SCRIPTS = [
  { tag: '<script src="/app-theme.js"></script>', file: "apps/web/public/app-theme.js" },
  {
    tag: '<script src="/app/boot/boot-mark.js" vite-ignore></script>',
    file: "packages/ui/boot/boot-mark.js",
  },
  { tag: '<script src="/app-session.js"></script>', file: "apps/web/public/app-session.js" },
] as const;

function inlinedScript(file: string): string {
  const source = readFileSync(path.join(ROOT, file), "utf8");

  if (SCRIPT_END.test(source)) throw new Error(`${file}: closes a script, so it cannot be inlined`);

  if (source.includes("\r"))
    throw new Error(`${file}: carries a carriage return, which the page drops before hashing`);

  return `<script>${source}</script>`;
}

function withInlinedScripts(html: string): string {
  return INLINED_BOOT_SCRIPTS.reduce((page, { tag, file }) => {
    const [before, ...after] = page.split(tag);

    if (after.length !== 1)
      throw new Error(`${INLINED_PAGE}: carries ${tag} ${after.length} times, not once`);

    return `${before}${inlinedScript(file)}${after[0]}`;
  }, html);
}

export function inlineBootScripts(): Plugin {
  return {
    name: "inline-boot-scripts",
    transformIndexHtml: {
      order: "pre",
      handler: (html, { filename }) =>
        path.basename(filename) === INLINED_PAGE ? withInlinedScripts(html) : html,
    },
  };
}
