import { execFileSync, spawnSync } from "node:child_process";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { temporaryDirectory } from "@repo/wire/testing";
import { describe, expect, it, type TestContext } from "vitest";
import {
  collectShareBundleInputs,
  computeShareBundleFingerprint,
  decideShareBundle,
  SHARE_BUNDLE_DECISION,
} from "./share-bundle-needed.js";

async function writeFixtureFile(
  root: string,
  relativePath: string,
  content: string,
): Promise<void> {
  const fullPath = join(root, relativePath);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, "utf8");
}

async function createMiniRepository(context: TestContext): Promise<string> {
  const root = await temporaryDirectory(context);

  await writeFixtureFile(
    root,
    "apps/mobile/share.ts",
    [
      'import "./src/host/polyfills-core.js";',
      'import { SharePage } from "./src/share/share-page.js";',
      "export const entry = SharePage;",
    ].join("\n"),
  );

  await writeFixtureFile(
    root,
    "apps/mobile/src/host/polyfills-core.ts",
    "export const core = 1;\n",
  );

  await writeFixtureFile(
    root,
    "apps/mobile/src/share/share-page.tsx",
    [
      'import { Composer } from "@repo/ui-native/share-sheet";',
      'import { shareSend } from "@repo/features/ios-share-send";',
      "export const SharePage = [Composer, shareSend];",
    ].join("\n"),
  );

  await writeFixtureFile(
    root,
    "apps/mobile/src/screens/inbox-screens.tsx",
    "export const InboxScreen = 1;\n",
  );

  await writeFixtureFile(
    root,
    "packages/ui-native/package.json",
    JSON.stringify({
      name: "@repo/ui-native",
      exports: {
        ".": "./src/index.js",
        "./share-sheet": "./src/share-sheet.js",
      },
    }),
  );

  await writeFixtureFile(
    root,
    "packages/ui-native/src/share-sheet.ts",
    'export { Composer } from "./composer.js";\n',
  );

  await writeFixtureFile(
    root,
    "packages/ui-native/src/composer.tsx",
    'import { COLORS } from "./tokens/colors.js";\nexport const Composer = COLORS;\n',
  );

  await writeFixtureFile(
    root,
    "packages/ui-native/src/tokens/colors.ts",
    "export const COLORS = {};\n",
  );

  await writeFixtureFile(
    root,
    "packages/ui-native/src/markdown.tsx",
    "export const Markdown = 1;\n",
  );

  await writeFixtureFile(
    root,
    "packages/features/package.json",
    JSON.stringify({
      name: "@repo/features",
      exports: {
        "./ios-share-send": "./src/ios-share-send.js",
        "./unrelated": "./src/unrelated.js",
      },
    }),
  );

  await writeFixtureFile(
    root,
    "packages/features/src/ios-share-send.ts",
    "export const shareSend = 1;\n",
  );

  await writeFixtureFile(
    root,
    "packages/features/src/unrelated.ts",
    "export const unrelated = 1;\n",
  );

  await writeFixtureFile(root, "apps/mobile/metro.config.js", "module.exports = {};\n");
  await writeFixtureFile(root, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");

  return root;
}

describe("computeShareBundleFingerprint", () => {
  it("stays identical when only unrelated app and package files change", async (context) => {
    const root = await createMiniRepository(context);
    const before = computeShareBundleFingerprint(root);
    expect(before.ok).toBe(true);

    await writeFixtureFile(
      root,
      "apps/mobile/src/screens/inbox-screens.tsx",
      "export const InboxScreen = 2;\n",
    );
    await writeFixtureFile(
      root,
      "packages/ui-native/src/markdown.tsx",
      "export const Markdown = 2;\n",
    );
    await writeFixtureFile(
      root,
      "packages/features/src/unrelated.ts",
      "export const unrelated = 2;\n",
    );
    await writeFixtureFile(root, "apps/mobile/maestro/inbox.yaml", "appId: dev.vespin.ios\n");

    const after = computeShareBundleFingerprint(root);
    expect(after).toEqual(before);
  });

  it("changes when share inputs, transitive package imports, configs, or patches change", async (context) => {
    const root = await createMiniRepository(context);
    const initial = computeShareBundleFingerprint(root);
    expect(initial.ok).toBe(true);

    if (!initial.ok) return;

    const mutations: readonly (readonly [string, string])[] = [
      ["apps/mobile/src/share/new-helper.ts", "export const helper = 1;\n"],
      ["apps/mobile/src/host/polyfills-core.ts", "export const core = 2;\n"],
      ["packages/ui-native/src/tokens/colors.ts", "export const COLORS = { accent: 1 };\n"],
      ["packages/features/src/ios-share-send.ts", "export const shareSend = 2;\n"],
      ["apps/mobile/metro.config.js", "module.exports = { resetCache: true };\n"],
      ["pnpm-lock.yaml", "lockfileVersion: '9.1'\n"],
      ["patches/react-native.patch", "diff --git a/a b/a\n"],
    ];

    let previous = initial.fingerprint;

    for (const [relativePath, content] of mutations) {
      await writeFixtureFile(root, relativePath, content);
      const next = computeShareBundleFingerprint(root);
      expect(next.ok).toBe(true);

      if (next.ok) {
        expect(next.fingerprint).not.toBe(previous);
        previous = next.fingerprint;
      }
    }
  });

  it("fails safe when a workspace import cannot be resolved", async (context) => {
    const root = await createMiniRepository(context);

    await writeFixtureFile(
      root,
      "apps/mobile/src/share/share-page.tsx",
      'import { missing } from "@repo/features/does-not-exist";\nexport const x = missing;\n',
    );

    expect(collectShareBundleInputs(root).ok).toBe(false);
    expect(computeShareBundleFingerprint(root).ok).toBe(false);
  });
});

describe("decideShareBundle", () => {
  it("skips when the base app fingerprint matches the checkout", async (context) => {
    const root = await createMiniRepository(context);
    const current = computeShareBundleFingerprint(root);
    expect(current.ok).toBe(true);

    if (!current.ok) return;

    const fingerprintPath = join(root, "Base.app/PlugIns/ShareExtension.appex/share.fingerprint");
    await writeFixtureFile(
      root,
      "Base.app/PlugIns/ShareExtension.appex/share.fingerprint",
      `${current.fingerprint}\n`,
    );

    const result = decideShareBundle(root, fingerprintPath);
    expect(result.decision).toBe(SHARE_BUNDLE_DECISION.SKIP);
  });

  it("re-bundles when the base app fingerprint is missing, empty, or stale", async (context) => {
    const root = await createMiniRepository(context);
    const missingPath = join(root, "Base.app/PlugIns/ShareExtension.appex/share.fingerprint");

    expect(decideShareBundle(root, missingPath).decision).toBe(SHARE_BUNDLE_DECISION.NEEDED);

    await writeFixtureFile(root, "Base.app/PlugIns/ShareExtension.appex/share.fingerprint", "\n");
    expect(decideShareBundle(root, missingPath).decision).toBe(SHARE_BUNDLE_DECISION.NEEDED);

    await writeFixtureFile(
      root,
      "Base.app/PlugIns/ShareExtension.appex/share.fingerprint",
      "0000000000000000000000000000000000000000000000000000000000000000\n",
    );
    expect(decideShareBundle(root, missingPath).decision).toBe(SHARE_BUNDLE_DECISION.NEEDED);
  });

  it("re-bundles when a workspace import cannot be resolved even if base app has a fingerprint", async (context) => {
    const root = await createMiniRepository(context);
    const fingerprintPath = join(root, "Base.app/PlugIns/ShareExtension.appex/share.fingerprint");

    await writeFixtureFile(
      root,
      "Base.app/PlugIns/ShareExtension.appex/share.fingerprint",
      "abc123\n",
    );
    await writeFixtureFile(
      root,
      "apps/mobile/src/share/share-page.tsx",
      'import { missing } from "@repo/features/does-not-exist";\nexport const x = missing;\n',
    );

    expect(decideShareBundle(root, fingerprintPath).decision).toBe(SHARE_BUNDLE_DECISION.NEEDED);
  });
});

describe("simulator-bundle.sh", () => {
  const scriptPath = join(import.meta.dirname, "simulator-bundle.sh");
  const repositoryRoot = join(import.meta.dirname, "..", "..", "..");

  async function setupBundleHarness(
    context: TestContext,
    baseFingerprint?: string,
  ): Promise<{
    readonly baseApp: string;
    readonly outputApp: string;
    readonly logFile: string;
    readonly binDir: string;
  }> {
    const root = await temporaryDirectory(context);
    const baseApp = join(root, "Base.app");
    const outputApp = join(root, "Output.app");
    const logFile = join(root, "calls.log");
    const binDir = join(root, "bin");

    await writeFixtureFile(baseApp, "main.jsbundle", "old-main");
    await writeFixtureFile(baseApp, "PlugIns/ShareExtension.appex/share.jsbundle", "old-share");
    await writeFixtureFile(baseApp, "PlugIns/ShareExtension.appex/assets/icon.png", "old-asset");

    if (baseFingerprint !== undefined) {
      await writeFixtureFile(
        baseApp,
        "PlugIns/ShareExtension.appex/share.fingerprint",
        `${baseFingerprint}\n`,
      );
    }

    await mkdir(binDir, { recursive: true });

    const pnpmStub = join(binDir, "pnpm");
    await writeFile(
      pnpmStub,
      [
        "#!/usr/bin/env bash",
        "set -euo pipefail",
        `printf 'pnpm VESPIN_BUNDLE=%s %s\\n' "\${VESPIN_BUNDLE:-}" "$*" >> "${logFile}"`,
        'out=""',
        "while [[ $# -gt 0 ]]; do",
        '  if [[ "$1" == "--bundle-output" ]]; then out="$2"; shift 2; else shift; fi',
        "done",
        '[[ -n "$out" ]] && printf "rebuilt" > "$out"',
      ].join("\n"),
      "utf8",
    );
    await chmod(pnpmStub, 0o755);

    const codesignStub = join(binDir, "codesign");
    await writeFile(
      codesignStub,
      [
        "#!/usr/bin/env bash",
        "set -euo pipefail",
        `printf 'codesign %s\\n' "$*" >> "${logFile}"`,
      ].join("\n"),
      "utf8",
    );
    await chmod(codesignStub, 0o755);

    return { baseApp, outputApp, logFile, binDir };
  }

  it("skips ShareExtension in auto mode when the base app fingerprint matches", async (context) => {
    const computed = computeShareBundleFingerprint(repositoryRoot);
    expect(computed.ok).toBe(true);

    if (!computed.ok) return;

    const { baseApp, outputApp, logFile, binDir } = await setupBundleHarness(
      context,
      computed.fingerprint,
    );

    const stdout = execFileSync(scriptPath, [baseApp, outputApp], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH ?? ""}` },
    });

    expect(stdout.trim()).toBe(outputApp);
    expect(await readFile(join(outputApp, "main.jsbundle"), "utf8")).toBe("rebuilt");
    expect(
      await readFile(join(outputApp, "PlugIns/ShareExtension.appex/share.jsbundle"), "utf8"),
    ).toBe("old-share");
    expect(
      await readFile(join(outputApp, "PlugIns/ShareExtension.appex/share.fingerprint"), "utf8"),
    ).toBe(`${computed.fingerprint}\n`);

    const calls = (await readFile(logFile, "utf8")).trim().split("\n");

    const signedTargets = calls
      .filter((line) => line.startsWith("codesign "))
      .map((line) => line.split(" ").at(-1));

    expect(calls.some((line) => line.includes("VESPIN_BUNDLE=share"))).toBe(false);
    expect(signedTargets).toEqual([outputApp]);
  });

  it("re-bundles ShareExtension in auto mode when the base app fingerprint is missing or stale", async (context) => {
    const computed = computeShareBundleFingerprint(repositoryRoot);
    expect(computed.ok).toBe(true);

    if (!computed.ok) return;

    for (const baseFingerprint of [undefined, "stale-fingerprint"]) {
      const { baseApp, outputApp, logFile, binDir } = await setupBundleHarness(
        context,
        baseFingerprint,
      );

      const stdout = execFileSync(scriptPath, [baseApp, outputApp], {
        encoding: "utf8",
        env: { ...process.env, PATH: `${binDir}:${process.env.PATH ?? ""}` },
      });

      expect(stdout.trim()).toBe(outputApp);
      expect(await readFile(join(outputApp, "main.jsbundle"), "utf8")).toBe("rebuilt");
      expect(
        await readFile(join(outputApp, "PlugIns/ShareExtension.appex/share.jsbundle"), "utf8"),
      ).toBe("rebuilt");
      expect(
        await readFile(join(outputApp, "PlugIns/ShareExtension.appex/share.fingerprint"), "utf8"),
      ).toBe(`${computed.fingerprint}\n`);

      const calls = (await readFile(logFile, "utf8")).trim().split("\n");

      const signedTargets = calls
        .filter((line) => line.startsWith("codesign "))
        .map((line) => line.split(" ").at(-1));

      expect(calls.some((line) => line.includes("VESPIN_BUNDLE=share"))).toBe(true);
      expect(signedTargets).toEqual([join(outputApp, "PlugIns/ShareExtension.appex"), outputApp]);
    }
  });

  it("skips ShareExtension when --skip-share is passed", async (context) => {
    const { baseApp, outputApp, logFile, binDir } = await setupBundleHarness(context);

    const stdout = execFileSync(scriptPath, ["--skip-share", baseApp, outputApp], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH ?? ""}` },
    });

    expect(stdout.trim()).toBe(outputApp);
    expect(await readFile(join(outputApp, "main.jsbundle"), "utf8")).toBe("rebuilt");
    expect(
      await readFile(join(outputApp, "PlugIns/ShareExtension.appex/share.jsbundle"), "utf8"),
    ).toBe("old-share");
    expect(
      await readFile(join(outputApp, "PlugIns/ShareExtension.appex/assets/icon.png"), "utf8"),
    ).toBe("old-asset");

    const calls = (await readFile(logFile, "utf8")).trim().split("\n");

    const signedTargets = calls
      .filter((line) => line.startsWith("codesign "))
      .map((line) => line.split(" ").at(-1));

    expect(calls.some((line) => line.includes("VESPIN_BUNDLE=share"))).toBe(false);
    expect(signedTargets).toEqual([outputApp]);
  });

  it("re-bundles ShareExtension when --with-share is passed even with a matching fingerprint", async (context) => {
    const computed = computeShareBundleFingerprint(repositoryRoot);
    expect(computed.ok).toBe(true);

    if (!computed.ok) return;

    const { baseApp, outputApp, logFile, binDir } = await setupBundleHarness(
      context,
      computed.fingerprint,
    );

    const stdout = execFileSync(scriptPath, ["--with-share", baseApp, outputApp], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH ?? ""}` },
    });

    expect(stdout.trim()).toBe(outputApp);
    expect(await readFile(join(outputApp, "main.jsbundle"), "utf8")).toBe("rebuilt");
    expect(
      await readFile(join(outputApp, "PlugIns/ShareExtension.appex/share.jsbundle"), "utf8"),
    ).toBe("rebuilt");
    expect(
      await readFile(join(outputApp, "PlugIns/ShareExtension.appex/share.fingerprint"), "utf8"),
    ).toBe(`${computed.fingerprint}\n`);

    const calls = (await readFile(logFile, "utf8")).trim().split("\n");

    const signedTargets = calls
      .filter((line) => line.startsWith("codesign "))
      .map((line) => line.split(" ").at(-1));

    expect(calls.some((line) => line.includes("VESPIN_BUNDLE=share"))).toBe(true);
    expect(signedTargets).toEqual([join(outputApp, "PlugIns/ShareExtension.appex"), outputApp]);
  });

  it("rejects conflicting or unknown flags with exit 64", () => {
    for (const args of [
      ["--skip-share", "--with-share", "a", "b"],
      ["--bogus", "a", "b"],
      ["only-one-arg"],
    ]) {
      const result = spawnSync(scriptPath, args, { stdio: "pipe" });
      expect(result.status).toBe(64);
    }
  });
});
