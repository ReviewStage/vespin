import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { argv, exit } from "node:process";
import { fileURLToPath } from "node:url";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER_LIST,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { LINK_SITE_LIST, type LinkSite, linkSiteName } from "@repo/features/link-site";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProviderMark } from "../src/marks/provider-mark.js";

const OUT = fileURLToPath(new URL("../../ui-native/assets/provider-marks/", import.meta.url));

type NativeMark = IntegrationProvider | LinkSite;

const MARKS: readonly NativeMark[] = [
  ...new Set<NativeMark>([...INTEGRATION_PROVIDER_LIST, ...LINK_SITE_LIST]),
];

function markName(mark: NativeMark): string {
  const integration = INTEGRATION_PROVIDER_LIST.find((each) => each === mark);

  if (integration !== undefined) return INTEGRATION_NAME[integration];
  const site = LINK_SITE_LIST.find((each) => each === mark);

  if (site === undefined) throw new Error(`native-provider-marks: "${mark}" names no mark`);

  return linkSiteName(site, "");
}

const DESKTOP_CSS = fileURLToPath(new URL("../../panel/src/styles/desktop.css", import.meta.url));

const NAMED_INK_RULE =
  /--integration-ink-([a-z-]+):\s*light-dark\(\s*([^,\s]+)\s*,\s*([^)\s]+)\s*\)/gu;

async function namedInks(): Promise<ReadonlyMap<NativeMark, readonly [string, string]>> {
  const css = await readFile(DESKTOP_CSS, "utf8");
  const inks = new Map<NativeMark, readonly [string, string]>();

  for (const [, provider, light, dark] of css.matchAll(NAMED_INK_RULE)) {
    const named = MARKS.find((each) => each === provider);

    if (named !== undefined && light !== undefined && dark !== undefined)
      inks.set(named, [light, dark]);
  }

  return inks;
}

function escapedText(words: string): string {
  return words.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function filesOf(
  provider: NativeMark,
  inks: ReadonlyMap<NativeMark, readonly [string, string]>,
): ReadonlyMap<string, string> {
  const markup = renderToStaticMarkup(createElement(ProviderMark, { provider }))
    .replace(/ class="[^"]*"/g, "")
    .replace(/ (aria-hidden|focusable)="[^"]*"/g, "")
    .replace(/^<svg (?![^>]*xmlns=)/u, '<svg xmlns="http://www.w3.org/2000/svg" ')
    .replace(/^(<svg[^>]*>)/u, `$1<title>${escapedText(markName(provider))}</title>`);

  const ink = inks.get(provider);

  if (ink === undefined) return new Map([[`${provider}.svg`, `${markup}\n`]]);

  const [light, dark] = ink;

  return new Map([
    [`${provider}.svg`, `${markup.replaceAll("currentColor", light)}\n`],
    [`${provider}-dark.svg`, `${markup.replaceAll("currentColor", dark)}\n`],
  ]);
}

const inks = await namedInks();

const wanted = new Map(MARKS.flatMap((provider) => [...filesOf(provider, inks)]));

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
      `error: the iOS app's integration and site marks no longer match @repo/ui's (${drifted.join(", ")}); run pnpm --dir packages/ui exec tsx scripts/native-provider-marks.ts`,
    );
    exit(1);
  }
} else {
  await rm(OUT, { recursive: true, force: true });

  await mkdir(OUT, { recursive: true });
  await Promise.all([...wanted].map(([name, svg]) => writeFile(join(OUT, name), svg)));
}
