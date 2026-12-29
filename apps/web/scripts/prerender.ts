import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { withPageHead, withStructuredData } from "../src/page-head";

const DIST = join(import.meta.dirname, "..", "dist");

const SERVER_ENTRY = pathToFileURL(
  join(import.meta.dirname, "..", "dist-server", "entry-server.js"),
).href;

const ROOT_TAG = '<div id="root"></div>';

// SAFETY: dist-server/entry-server.js is the SSR build of src/entry-server.tsx, written by the
// build step that runs immediately before this script, so its exports are that module's.
const { renderChangelogFeed, renderPrerenderedPages, renderSitemap, renderTextFiles } =
  (await import(SERVER_ENTRY)) as typeof import("../src/entry-server");

async function pngSize(path: string): Promise<{ width: number; height: number } | undefined> {
  const bytes = await readFile(path).catch(() => undefined);

  if (bytes === undefined || bytes.length < 24 || bytes.toString("ascii", 12, 16) !== "IHDR")
    return undefined;

  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

const sources = new Map<string, string>();

async function builtSource(file: string): Promise<string> {
  const cached = sources.get(file);

  if (cached !== undefined) return cached;
  const source = await readFile(join(DIST, file), "utf8");
  sources.set(file, source);

  return source;
}

const isExternalUrl = (src: string) => /^https?:\/\//iu.test(src);

for (const { file, template, markup, head, structuredData } of renderPrerenderedPages()) {
  const path = join(DIST, file);
  const source = await builtSource(template ?? file);

  if (!source.includes(ROOT_TAG)) {
    throw new Error(`${template ?? file}: expected an empty ${ROOT_TAG} to fill`);
  }

  const imageSize =
    head?.image === undefined || isExternalUrl(head.image.src)
      ? undefined
      : await pngSize(join(DIST, head.image.src));

  const headed = head === undefined ? source : withPageHead(source, head, imageSize);
  const html = withStructuredData(headed, structuredData);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(
    path,
    html.replace(ROOT_TAG, () => `<div id="root">${markup}</div>`),
  );
  // biome-ignore lint/suspicious/noConsole: a build script's output is its log — what it wrote, and how much of it.
  console.log(`prerendered ${file} (${markup.length} chars)`);
}

const feed = renderChangelogFeed();

await mkdir(dirname(join(DIST, feed.file)), { recursive: true });

await writeFile(join(DIST, feed.file), feed.xml);

// biome-ignore lint/suspicious/noConsole: a build script's output is its log — what it wrote, and how much of it.
console.log(`wrote ${feed.file} (${feed.xml.length} chars)`);

for (const { file, text } of renderTextFiles()) {
  await mkdir(dirname(join(DIST, file)), { recursive: true });
  await writeFile(join(DIST, file), text);
  // biome-ignore lint/suspicious/noConsole: a build script's output is its log — what it wrote, and how much of it.
  console.log(`wrote ${file} (${text.length} chars)`);
}

const sitemap = renderSitemap();

await writeFile(join(DIST, sitemap.file), sitemap.xml);

// biome-ignore lint/suspicious/noConsole: a build script's output is its log — what it wrote, and how much of it.
console.log(`wrote ${sitemap.file} (${sitemap.xml.length} chars)`);
