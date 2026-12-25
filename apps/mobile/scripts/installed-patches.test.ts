import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { temporaryDirectory } from "@repo/wire/testing";
import { expect, it } from "vitest";
import { installedPatches } from "./installed-patches.js";

const LOCKFILE = `
patchedDependencies:
  direct@1.0.0: { hash: aaa, path: patches/direct@1.0.0.patch }
  build-tool@1.0.0: { hash: bbb, path: patches/build-tool@1.0.0.patch }
  nested@1.0.0: { hash: ccc, path: patches/nested@1.0.0.patch }
  nested@2.0.0: { hash: ddd, path: patches/nested@2.0.0.patch }
  sandbox@1.0.0: { hash: eee, path: patches/sandbox@1.0.0.patch }
importers:
  apps/mobile:
    dependencies:
      '@repo/shared': { specifier: 'workspace:*', version: link:../../packages/shared }
      direct: { specifier: 1.0.0, version: 1.0.0(patch_hash=aaa)(peer@1.0.0) }
    devDependencies:
      build-tool: { specifier: 1.0.0, version: 1.0.0(patch_hash=bbb) }
  packages/shared:
    dependencies:
      parent: { specifier: 1.0.0, version: 1.0.0 }
    devDependencies:
      sandbox: { specifier: 1.0.0, version: 1.0.0(patch_hash=eee) }
  packages/service:
    dependencies:
      nested: { specifier: 2.0.0, version: 2.0.0(patch_hash=ddd) }
      sandbox: { specifier: 1.0.0, version: 1.0.0(patch_hash=eee) }
snapshots:
  direct@1.0.0(patch_hash=aaa)(peer@1.0.0): {}
  build-tool@1.0.0(patch_hash=bbb): {}
  parent@1.0.0:
    dependencies:
      nested: 1.0.0(patch_hash=ccc)
  nested@1.0.0(patch_hash=ccc): {}
  nested@2.0.0(patch_hash=ddd): {}
  sandbox@1.0.0(patch_hash=eee): {}
`;

it("names the patches an app installs, directly or through a workspace package", async (context) => {
  const root = await temporaryDirectory(context);
  await writeFile(join(root, "pnpm-lock.yaml"), LOCKFILE, "utf8");

  expect(installedPatches(root, "apps/mobile")).toEqual([
    "patches/build-tool@1.0.0.patch",
    "patches/direct@1.0.0.patch",
    "patches/nested@1.0.0.patch",
  ]);
});

it("fingerprints the app's native patches and no service sandbox's", () => {
  const config: unknown = createRequire(import.meta.url)("../fingerprint.config.js");

  expect(config).toMatchObject({
    extraSources: expect.arrayContaining([
      expect.objectContaining({
        type: "file",
        filePath: expect.stringMatching(/^\.\.\/\.\.\/patches\/react-native-screens@/),
      }),
      expect.objectContaining({
        type: "file",
        filePath: expect.stringMatching(/^\.\.\/\.\.\/patches\/@expo__ui@/),
      }),
    ]),
  });
  expect(config).not.toMatchObject({
    extraSources: expect.arrayContaining([
      expect.objectContaining({
        filePath: expect.stringMatching(/patches$|computesdk|instabox|sailresearch/),
      }),
    ]),
  });
});
