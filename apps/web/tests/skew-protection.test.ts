import { build, type Plugin } from "vite";
import { expect, test } from "vitest";
import { skewProtection, workerSkewProtection } from "../scripts/skew-protection";

const MODULES = new Map([
  ["virtual:entry", 'import("virtual:lazy").then(({ lazy }) => console.log(lazy));'],
  ["virtual:lazy", 'export const lazy = "lazy";'],
]);

const lazyPage: Plugin = {
  name: "lazy-page",
  resolveId: (source) => (MODULES.has(source) ? source : undefined),
  load: (id) => MODULES.get(id),
};

const importsInAnotherForm: Plugin = {
  name: "imports-in-another-form",
  renderChunk: (code) => ({
    code: code.replace(/\bimport\((["'])(.+?)\1\)/g, "import(`$2`)"),
    map: null,
  }),
};

function buildPage(deployment: string | undefined, plugins: readonly Plugin[]) {
  return build({
    configFile: false,
    logLevel: "silent",
    plugins: [lazyPage, ...plugins, skewProtection({ deployment, commit: undefined })],
    build: { write: false, rolldownOptions: { input: "virtual:entry" } },
  });
}

test("a pinned build fails when no dynamic import takes the retry", async () => {
  await expect(buildPage("dpl_test", [])).resolves.toBeDefined();
  await expect(buildPage(undefined, [importsInAnotherForm])).resolves.toBeDefined();
  await expect(buildPage("dpl_test", [importsInAnotherForm])).rejects.toThrow(
    "No dynamic import matched the retry from its own deployment",
  );
});

test("a worker's lazy chunk retries from the deployment that built it", async () => {
  const workerOf = async (deployment: string | undefined) => {
    const built = await build({
      configFile: false,
      logLevel: "silent",
      plugins: [lazyPage, workerSkewProtection(deployment)],
      build: { write: false, rolldownOptions: { input: "virtual:entry" } },
    });

    if (!("output" in built)) throw new Error("The build answered no output");

    return built.output.flatMap((file) => (file.type === "chunk" && file.isEntry ? file.code : []));
  };

  const retried = /import\([^)]*lazy[^)]*\)\.catch\(/u;
  const pinned = (await workerOf("dpl_test")).join();
  const unpinned = (await workerOf(undefined)).join();

  expect(pinned).toContain("?dpl=dpl_test");
  expect(pinned).toMatch(retried);
  expect(unpinned).not.toContain("dpl");
  expect(unpinned).not.toMatch(retried);
});
