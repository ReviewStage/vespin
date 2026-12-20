import { withPageScripts } from "@repo/features/page-find";
import { demoPagePath } from "@repo/features/page-frame";
import { PAGE_RESPONSE_HEADERS } from "@repo/features/page-policy";
import { FIXTURE_PAGE_VERSIONS } from "@repo/host/fixture-stage";
import type { Plugin } from "vite";

function demoPageFiles(): ReadonlyMap<string, string> {
  return new Map(
    FIXTURE_PAGE_VERSIONS.map((page) => [
      demoPagePath(page.id, page.version),
      withPageScripts(page.html),
    ]),
  );
}

export function demoPages(): Plugin {
  return {
    name: "demo-pages",
    configureServer(server) {
      const files = demoPageFiles();

      server.middlewares.use((request, response, next) => {
        const html = files.get(new URL(request.url ?? "/", "http://localhost").pathname);

        if (html === undefined) {
          next();

          return;
        }

        for (const [name, value] of Object.entries(PAGE_RESPONSE_HEADERS)) {
          response.setHeader(name, value);
        }

        response.end(html);
      });
    },
    generateBundle() {
      for (const [path, html] of demoPageFiles()) {
        this.emitFile({ type: "asset", fileName: `${path.slice(1)}.html`, source: html });
      }
    },
  };
}
