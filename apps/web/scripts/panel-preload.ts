import type { HtmlTagDescriptor, Plugin, Rollup } from "vite";

type Bundle = Rollup.OutputBundle;

const PANEL_MODULE = "/src/app/web-panel.tsx";
const PANEL_PAGES: ReadonlySet<string> = new Set(["/app.html", "/demo.html"]);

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

function panelPreloads(bundle: Bundle, entry: string): HtmlTagDescriptor[] {
  const panel = Object.values(bundle).find(
    (output) => output.type === "chunk" && output.moduleIds.some((id) => id.endsWith(PANEL_MODULE)),
  );

  if (panel === undefined) throw new Error(`No chunk is built from ${PANEL_MODULE}`);

  const loaded = staticClosure(bundle, [entry]);

  return [...staticClosure(bundle, [panel.fileName])].flatMap((fileName): HtmlTagDescriptor[] =>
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
}

export function panelPreload(): Plugin {
  return {
    name: "panel-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, { path, bundle, chunk }) {
        if (!PANEL_PAGES.has(path) || bundle === undefined || chunk === undefined) return undefined;

        return panelPreloads(bundle, chunk.fileName);
      },
    },
  };
}
