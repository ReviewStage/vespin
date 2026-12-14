import { execFileSync, spawnSync } from "node:child_process";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { temporaryDirectory } from "@repo/wire/testing";
import { describe, expect, it, type TestContext } from "vitest";
import {
  changedFilesAgainstBase,
  collectShareBundleInputs,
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

  return root;
}

describe("decideShareBundle", () => {
  it("skips when only unrelated app and package files changed", async (context) => {
    const root = await createMiniRepository(context);

    const result = decideShareBundle(root, [
      "apps/mobile/src/screens/inbox-screens.tsx",
      "packages/ui-native/src/markdown.tsx",
      "packages/features/src/unrelated.ts",
      "apps/mobile/maestro/inbox.yaml",
    ]);

    expect(result.decision).toBe(SHARE_BUNDLE_DECISION.SKIP);
  });

  it("re-bundles when share entry, share dir, polyfills, or transitive package imports change", async (context) => {
    const root = await createMiniRepository(context);

    expect(decideShareBundle(root, ["apps/mobile/share.ts"]).decision).toBe(
      SHARE_BUNDLE_DECISION.NEEDED,
    );
    expect(decideShareBundle(root, ["apps/mobile/src/share/new-helper.ts"]).decision).toBe(
      SHARE_BUNDLE_DECISION.NEEDED,
    );
    expect(decideShareBundle(root, ["apps/mobile/src/host/polyfills-core.ts"]).decision).toBe(
      SHARE_BUNDLE_DECISION.NEEDED,
    );
    expect(decideShareBundle(root, ["packages/ui-native/src/tokens/colors.ts"]).decision).toBe(
      SHARE_BUNDLE_DECISION.NEEDED,
    );
    expect(decideShareBundle(root, ["packages/features/src/ios-share-send.ts"]).decision).toBe(
      SHARE_BUNDLE_DECISION.NEEDED,
    );
    expect(decideShareBundle(root, ["packages/ui-native/package.json"]).decision).toBe(
      SHARE_BUNDLE_DECISION.NEEDED,
    );
  });

  it("re-bundles when bundler config, lockfile, or patches change", async (context) => {
    const root = await createMiniRepository(context);

    expect(decideShareBundle(root, ["apps/mobile/metro.config.js"]).decision).toBe(
      SHARE_BUNDLE_DECISION.NEEDED,
    );
    expect(decideShareBundle(root, ["pnpm-lock.yaml"]).decision).toBe(SHARE_BUNDLE_DECISION.NEEDED);
    expect(decideShareBundle(root, ["patches/react-native.patch"]).decision).toBe(
      SHARE_BUNDLE_DECISION.NEEDED,
    );
  });

  it("fails safe when a workspace import cannot be resolved", async (context) => {
    const root = await createMiniRepository(context);

    await writeFixtureFile(
      root,
      "apps/mobile/src/share/share-page.tsx",
      'import { missing } from "@repo/features/does-not-exist";\nexport const x = missing;\n',
    );

    expect(collectShareBundleInputs(root).ok).toBe(false);
    expect(decideShareBundle(root, ["apps/mobile/src/screens/inbox-screens.tsx"]).decision).toBe(
      SHARE_BUNDLE_DECISION.NEEDED,
    );
  });
});

describe("changedFilesAgainstBase", () => {
  it("reports committed, unstaged, and untracked changes against the base ref", async (context) => {
    const root = await temporaryDirectory(context);

    const git = (args: readonly string[]) =>
      execFileSync("git", args, {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Test",
          GIT_AUTHOR_EMAIL: "test@example.com",
          GIT_COMMITTER_NAME: "Test",
          GIT_COMMITTER_EMAIL: "test@example.com",
        },
      });

    git(["init", "-b", "main"]);
    await writeFixtureFile(root, "base.txt", "v1\n");
    git(["add", "base.txt"]);
    git(["commit", "-m", "initial"]);
    git(["update-ref", "refs/remotes/origin/main", "HEAD"]);

    git(["checkout", "-b", "agent/test"]);
    await writeFixtureFile(root, "committed.txt", "a\n");
    git(["add", "committed.txt"]);
    git(["commit", "-m", "branch change"]);

    await writeFixtureFile(root, "base.txt", "v2\n");
    await writeFixtureFile(root, "untracked.txt", "u\n");

    const read = changedFilesAgainstBase(root, "origin/main");
    expect(read.ok).toBe(true);

    if (read.ok) {
      expect(read.files).toEqual(
        expect.arrayContaining(["committed.txt", "base.txt", "untracked.txt"]),
      );
    }
  });

  it("fails safe when HEAD matches the base ref with a clean tree", async (context) => {
    const root = await temporaryDirectory(context);

    const git = (args: readonly string[]) =>
      execFileSync("git", args, {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Test",
          GIT_AUTHOR_EMAIL: "test@example.com",
          GIT_COMMITTER_NAME: "Test",
          GIT_COMMITTER_EMAIL: "test@example.com",
        },
      });

    git(["init", "-b", "main"]);
    await writeFixtureFile(root, "base.txt", "v1\n");
    git(["add", "base.txt"]);
    git(["commit", "-m", "initial"]);
    git(["update-ref", "refs/remotes/origin/main", "HEAD"]);

    const read = changedFilesAgainstBase(root, "origin/main");
    expect(read.ok).toBe(false);
  });

  it("fails safe when git comparison is unavailable", async (context) => {
    const root = await temporaryDirectory(context);
    const read = changedFilesAgainstBase(root, "origin/main");

    expect(read.ok).toBe(false);
  });
});

describe("simulator-bundle.sh", () => {
  const scriptPath = join(import.meta.dirname, "simulator-bundle.sh");

  async function setupBundleHarness(context: TestContext): Promise<{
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

  it("re-bundles ShareExtension when --with-share is passed", async (context) => {
    const { baseApp, outputApp, logFile, binDir } = await setupBundleHarness(context);

    const stdout = execFileSync(scriptPath, ["--with-share", baseApp, outputApp], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH ?? ""}` },
    });

    expect(stdout.trim()).toBe(outputApp);
    expect(await readFile(join(outputApp, "main.jsbundle"), "utf8")).toBe("rebuilt");
    expect(
      await readFile(join(outputApp, "PlugIns/ShareExtension.appex/share.jsbundle"), "utf8"),
    ).toBe("rebuilt");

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
