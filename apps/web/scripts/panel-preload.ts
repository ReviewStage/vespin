import type { HtmlTagDescriptor, Plugin, Rollup } from "vite";
import { LANDING_PRELOAD_META } from "../src/app/landing-preload-meta";

type Bundle = Rollup.OutputBundle;

const PANEL_MODULE = "/src/app/web-panel.tsx";
const PANEL_PAGE = "/app.html";

const INBOX_MODULES = [
  "/packages/panel/src/desktop/desktop-inbox.tsx",
  "/packages/panel/src/tasks/inbox-feed.tsx",
] as const;

function chunkOf(bundle: Bundle, fileName: string) {
  const output = bundle[fileName];

  return output?.type === "chunk" ? output : undefined;
}

function staticClosure(bundle: Bundle, roots: readonly string[]): ReadonlySet<string> {
  const reached = new Set<string>();
  const pending = [...roots];

  for (let fileName = pending.pop(); fileName !== undefined; fileName = pending.pop()) {
    if (reached.has(fileName)) continue;
    reached.add(fileName);
    pending.push(...(chunkOf(bundle, fileName)?.imports ?? []));
  }

  return reached;
}

function chunkBuiltFrom(bundle: Bundle, moduleId: string): string {
  const built = Object.values(bundle).find(
    (output) => output.type === "chunk" && output.moduleIds.some((id) => id.endsWith(moduleId)),
  );

  if (built === undefined) throw new Error(`No chunk is built from ${moduleId}`);

  return built.fileName;
}

function inboxPreloadMeta(bundle: Bundle, booted: ReadonlySet<string>): HtmlTagDescriptor {
  const inbox = staticClosure(
    bundle,
    INBOX_MODULES.map((moduleId) => chunkBuiltFrom(bundle, moduleId)),
  );

  return {
    tag: "meta",
    attrs: {
      name: LANDING_PRELOAD_META.INBOX,
      content: [...inbox]
        .flatMap((fileName) => (booted.has(fileName) ? [] : [`/${fileName}`]))
        .join(" "),
    },
    injectTo: "head",
  };
}

function panelPreloads(bundle: Bundle, entry: string): HtmlTagDescriptor[] {
  const panel = chunkBuiltFrom(bundle, PANEL_MODULE);
  const loaded = staticClosure(bundle, [entry]);
  const booted = new Set([...loaded, ...staticClosure(bundle, [panel])]);

  const preloads = [...staticClosure(bundle, [panel])].flatMap((fileName): HtmlTagDescriptor[] =>
    loaded.has(fileName)
      ? []
      : [
          {
            tag: "link",
            attrs: { rel: "modulepreload", crossorigin: true, href: `/${fileName}` },
            injectTo: "head",
          },
        ],
  );

  return [...preloads, inboxPreloadMeta(bundle, booted)];
}

export function panelPreload(): Plugin {
  return {
    name: "panel-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, { path, bundle, chunk }) {
        if (path !== PANEL_PAGE || bundle === undefined || chunk === undefined) return undefined;

        return panelPreloads(bundle, chunk.fileName);
      },
    },
  };
}
