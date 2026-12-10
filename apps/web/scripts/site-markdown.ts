import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type Plugin } from "vite";

type SiteMarkdown = typeof import("../src/site-markdown");

type SiteDrawing =
  | ReturnType<SiteMarkdown["parseReleases"]>
  | ReturnType<SiteMarkdown["policyOf"]>
  | ReturnType<SiteMarkdown["parseGuides"]>;

interface SiteSource {
  readonly file: string;
  readonly words: string;
}

const resolveFile = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const DRAWING_MODULE = resolveFile("../src/site-markdown.tsx");

interface SiteDocument {
  readonly path: string;
  readonly folder: boolean;
  readonly draw: (site: SiteMarkdown, sources: readonly SiteSource[]) => SiteDrawing;
}

const FOLDER_README = "README.md";

const DRAFTS = process.env.VERCEL_ENV !== "production";

const onlyWords = (sources: readonly SiteSource[]) => sources[0]?.words ?? "";

const SITE_DOCUMENTS = new Map<string, SiteDocument>([
  [
    "virtual:site/changelog-releases",
    {
      path: resolveFile("../../../CHANGELOG.md"),
      folder: false,
      draw: (site, sources) => site.parseReleases(onlyWords(sources)),
    },
  ],
  [
    "virtual:site/privacy-policy",
    {
      path: resolveFile("../../../PRIVACY.md"),
      folder: false,
      draw: (site, sources) => site.policyOf(onlyWords(sources)),
    },
  ],
  [
    "virtual:site/guides",
    {
      path: resolveFile("../guides"),
      folder: true,
      draw: (site, sources) => site.parseGuides(sources, DRAFTS),
    },
  ],
]);

async function sourcesOf(document: SiteDocument): Promise<readonly SiteSource[]> {
  if (!document.folder)
    return [{ file: document.path, words: await readFile(document.path, "utf8") }];

  const files = (await readdir(document.path))
    .filter((file) => file.endsWith(".md") && file !== FOLDER_README)
    .sort();

  return Promise.all(
    files.map(async (file) => ({ file, words: await readFile(join(document.path, file), "utf8") })),
  );
}

const RESOLVED_PREFIX = "\0";

export async function drawnBySite<Drawn>(draw: (site: SiteMarkdown) => Drawn): Promise<Drawn> {
  const server = await createServer({
    configFile: false,
    root: resolveFile(".."),
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    oxc: { jsx: { runtime: "automatic" } },
  });

  try {
    // SAFETY: the module is `src/site-markdown.tsx`, whose exports this file's type names.
    const site = (await server.ssrLoadModule(DRAWING_MODULE)) as SiteMarkdown;

    return draw(site);
  } finally {
    await server.close();
  }
}

async function drawnDocument(
  document: SiteDocument,
): Promise<{ drawing: SiteDrawing; sources: readonly SiteSource[] }> {
  const sources = await sourcesOf(document);

  return { drawing: await drawnBySite((site) => document.draw(site, sources)), sources };
}

async function drawnDocuments(): Promise<Map<string, SiteDrawing>> {
  const documents = await Promise.all(
    [...SITE_DOCUMENTS].map(async ([id, document]) => ({
      id,
      document,
      sources: await sourcesOf(document),
    })),
  );

  return drawnBySite(
    (site) =>
      new Map(documents.map(({ id, document, sources }) => [id, document.draw(site, sources)])),
  );
}

export function siteMarkdown(): Plugin {
  let building = false;
  let drawings: Map<string, SiteDrawing> | undefined;

  return {
    name: "site-markdown",
    configResolved(config) {
      building = config.command === "build";
    },
    async buildStart() {
      if (building) drawings = await drawnDocuments();
    },
    resolveId: (id) => (SITE_DOCUMENTS.has(id) ? `${RESOLVED_PREFIX}${id}` : undefined),
    async load(id) {
      const name = id.startsWith(RESOLVED_PREFIX) ? id.slice(RESOLVED_PREFIX.length) : undefined;
      const document = name === undefined ? undefined : SITE_DOCUMENTS.get(name);

      if (name === undefined || document === undefined) return undefined;
      const built = drawings?.get(name);

      if (built !== undefined) return `export default ${JSON.stringify(built)};`;
      const { drawing, sources } = await drawnDocument(document);

      for (const source of sources)
        this.addWatchFile(document.folder ? join(document.path, source.file) : source.file);

      return `export default ${JSON.stringify(drawing)};`;
    },
  };
}
