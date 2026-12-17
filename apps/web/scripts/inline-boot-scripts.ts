import { readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const ROOT = path.join(import.meta.dirname, "..", "..", "..");

const SCRIPT_END = /<\/script/iu;

const THEME_SCRIPT = {
  tag: '<script src="/app-theme.js"></script>',
  file: "apps/web/public/app-theme.js",
} as const;

const BOOT_MARK_SCRIPT = {
  tag: '<script src="/app/boot/boot-mark.js" vite-ignore></script>',
  file: "packages/ui/boot/boot-mark.js",
} as const;

const SESSION_SCRIPT = {
  tag: '<script src="/app-session.js"></script>',
  file: "apps/web/public/app-session.js",
} as const;

export const INLINED_BOOT_SCRIPTS = [THEME_SCRIPT, BOOT_MARK_SCRIPT, SESSION_SCRIPT] as const;

export const DEMO_INLINED_BOOT_SCRIPTS = [THEME_SCRIPT, BOOT_MARK_SCRIPT] as const;

type InlinedScripts = readonly { readonly tag: string; readonly file: string }[];

const INLINED_PAGES: ReadonlyMap<string, InlinedScripts> = new Map<string, InlinedScripts>([
  ["app.html", INLINED_BOOT_SCRIPTS],
  ["demo.html", DEMO_INLINED_BOOT_SCRIPTS],
]);

function inlinedScript(file: string): string {
  const source = readFileSync(path.join(ROOT, file), "utf8");

  if (SCRIPT_END.test(source)) throw new Error(`${file}: closes a script, so it cannot be inlined`);

  if (source.includes("\r"))
    throw new Error(`${file}: carries a carriage return, which the page drops before hashing`);

  return `<script>${source}</script>`;
}

function withInlinedScripts(name: string, scripts: InlinedScripts, html: string): string {
  return scripts.reduce((page, { tag, file }) => {
    const [before, ...after] = page.split(tag);

    if (after.length !== 1)
      throw new Error(`${name}: carries ${tag} ${after.length} times, not once`);

    return `${before}${inlinedScript(file)}${after[0]}`;
  }, html);
}

export function inlineBootScripts(): Plugin {
  return {
    name: "inline-boot-scripts",
    transformIndexHtml: {
      order: "pre",
      handler: (html, { filename }) => {
        const name = path.basename(filename);
        const scripts = INLINED_PAGES.get(name);

        return scripts === undefined ? html : withInlinedScripts(name, scripts, html);
      },
    },
  };
}
