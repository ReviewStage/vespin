import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { THIS_MAC_AGENT_STATUS, ThisMacHost } from "@repo/host/effect";
import { Effect } from "effect";
import * as FileSystem from "effect/FileSystem";
import { afterEach, expect, vi } from "vitest";
import { thisMacHostLayer } from "./this-mac-host";

const PREVIEW_HOST = {
  label: "dev.vespin.preview.host",
  smolvmLabel: "dev.vespin.preview.host.smolvm",
  standaloneLabel: "dev.vespin.preview.host.standalone",
  stateFolder: ".local/state/vespin-preview-host",
  environment: {},
};

const temporary = Effect.flatMap(FileSystem.FileSystem, (fileSystem) =>
  fileSystem.makeTempDirectoryScoped({ prefix: "this-mac-host-" }),
);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  Reflect.deleteProperty(process, "resourcesPath");
});

it.effect("copies the Preview's smolVM engine under the Preview's own state root", () =>
  Effect.gen(function* () {
    const home = yield* temporary;
    const resources = path.join(yield* temporary, "Resources");
    const tools = yield* temporary;
    const smolvm = path.join(resources, "host", "smolvm");
    const production = path.join(home, ".local", "state", "vespin-host", "smolvm");
    yield* Effect.sync(() => {
      mkdirSync(path.join(smolvm, "lib"), { recursive: true });
      writeFileSync(path.join(smolvm, "smolvm-bin"), "");
      writeFileSync(path.join(smolvm, "lib", "libkrun.dylib"), "");
      writeFileSync(path.join(smolvm, "disk-template.zst"), "");
      mkdirSync(path.join(production, "engine", "1.0.0"), { recursive: true });
      writeFileSync(path.join(production, "engine", "1.0.0", "smolvm-bin"), "");
      writeFileSync(path.join(production, "serve-engine"), "1.0.0");
      writeFileSync(path.join(tools, "launchctl"), "#!/bin/sh\nexit 113\n");
      chmodSync(path.join(tools, "launchctl"), 0o755);
      vi.stubEnv("PATH", `${tools}:${process.env.PATH ?? ""}`);
      vi.spyOn(os, "homedir").mockReturnValue(home);
      Object.defineProperty(process, "resourcesPath", { value: resources, configurable: true });
    });

    const host = yield* ThisMacHost.pipe(
      Effect.provide(
        thisMacHostLayer(
          {
            stateRoot: home,
            appVersion: "1.0.0",
            packaged: true,
            host: PREVIEW_HOST,
            appName: "Vespin Preview",
            translated: false,
          },
          {
            status: () => Effect.succeed(THIS_MAC_AGENT_STATUS.NOT_REGISTERED),
            set: () => Effect.void,
            inApplications: Effect.succeed(true),
          },
        ),
      ),
    );

    yield* Effect.exit(host.register);

    const preview = path.join(home, ".local", "state", "vespin-preview-host", "smolvm");
    const version = readFileSync(path.join(preview, "serve-engine"), "utf8");
    expect(readdirSync(path.join(preview, "engine", version)).sort()).toEqual([
      "disk-template.zst",
      "lib",
      "smolvm-bin",
    ]);
    expect(readdirSync(production, { recursive: true }).sort()).toEqual([
      "engine",
      "engine/1.0.0",
      "engine/1.0.0/smolvm-bin",
      "serve-engine",
    ]);
    expect(readFileSync(path.join(production, "serve-engine"), "utf8")).toBe("1.0.0");
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
