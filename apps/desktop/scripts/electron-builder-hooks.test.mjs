import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { temporaryDirectory } from "@repo/wire/testing";
import { expect, test } from "vitest";
import desktopPackage from "../package.json" with { type: "json" };
import {
  electronBuilderSignOptions,
  finalizeElectronBuilderArtifacts,
} from "./electron-builder-hooks.mjs";
import { releaseDmgFileName, releaseZipFileName } from "./release-config.mjs";

const APP_PATH = "/tmp/release-builder/mac-arm64/Vespin.app";

const HANDED_OVER = {
  app: APP_PATH,
  optionsForFile: () => ({ entitlements: "/tmp/entitlements.plist", hardenedRuntime: true }),
};

const NESTED_CODE = path.join(
  APP_PATH,
  "Contents/Frameworks/Electron Framework.framework/Electron Framework",
);

test("a Developer ID release signs the app bundle, and nothing nested in it, with a requirement accepting either team", () => {
  const options = electronBuilderSignOptions(HANDED_OVER, {
    appId: "dev.vespin.app",
    teamIds: ["AAAA111111", "BBBB222222"],
  });

  expect(options.optionsForFile(APP_PATH)).toEqual({
    entitlements: "/tmp/entitlements.plist",
    hardenedRuntime: true,
    requirements:
      '=designated => identifier "dev.vespin.app" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */ and certificate leaf[field.1.2.840.113635.100.6.1.13] /* exists */ and (certificate leaf[subject.OU] = "AAAA111111" or certificate leaf[subject.OU] = "BBBB222222")',
  });
  expect(options.optionsForFile(NESTED_CODE).requirements).toBeUndefined();
});

test("a release refuses a zip blockmap that does not map the zip beside it", async (t) => {
  const outDir = await temporaryDirectory(t, "release-builder-");
  const zipPath = path.join(outDir, releaseZipFileName(desktopPackage.version));
  fs.writeFileSync(path.join(outDir, releaseDmgFileName(desktopPackage.version)), "dmg");
  fs.writeFileSync(zipPath, Buffer.alloc(300));

  const writeBlockMap = (sizes) =>
    fs.writeFileSync(
      `${zipPath}.blockmap`,
      zlib.gzipSync(
        JSON.stringify({
          version: "2",
          files: [{ name: "file", offset: 0, checksums: sizes.map(() => "x"), sizes }],
        }),
      ),
    );

  const buildResult = {
    artifactPaths: [],
    outDir,
    platformToTargets: new Map([["mac", new Map([["dmg", {}]])]]),
  };

  writeBlockMap([100, 100]);
  await expect(finalizeElectronBuilderArtifacts(buildResult)).rejects.toThrow("maps 200 bytes");

  writeBlockMap([100, 200]);
  await expect(finalizeElectronBuilderArtifacts(buildResult)).resolves.toContain(
    `${zipPath}.sha256`,
  );
});

test("the bundled smolvm is signed with the hypervisor entitlement, and its disk data is left unsigned", () => {
  const options = electronBuilderSignOptions(HANDED_OVER, {
    appId: "dev.vespin.app",
    teamIds: ["AAAA111111"],
  });

  const smolvm = path.join(APP_PATH, "Contents/Resources/host/smolvm");

  expect(options.optionsForFile(path.join(smolvm, "smolvm-bin")).entitlements).toContain(
    "com.apple.security.hypervisor",
  );
  expect(options.ignore.some((ignored) => ignored(path.join(smolvm, "agent-rootfs.tar")))).toBe(
    true,
  );
  expect(options.ignore.some((ignored) => ignored(path.join(smolvm, "lib", "libkrun.dylib")))).toBe(
    false,
  );
});
