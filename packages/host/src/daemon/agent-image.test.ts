import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Effect, Layer } from "effect";
import * as FileSystem from "effect/FileSystem";
import { reporterLayer } from "../effect/seams.js";
import { AGENT_IMAGE, agentImages } from "./agent-image.js";

const digestOf = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;

const blobOf = (text: string) => ({ digest: digestOf(text), size: text.length });

const CONFIG = JSON.stringify({ config: { User: "ubuntu" } });

const LAYER = "the first half|the second half";

const CUT_AT = 15;

const MANIFEST = JSON.stringify({ config: blobOf(CONFIG), layers: [blobOf(LAYER), blobOf(LAYER)] });

const INDEX = JSON.stringify({
  manifests: [
    { digest: digestOf("other"), platform: { os: "linux", architecture: "amd64" } },
    { digest: digestOf(MANIFEST), platform: { os: "linux", architecture: "arm64" } },
  ],
});

const CONTENT = new Map([INDEX, MANIFEST, CONFIG, LAYER].map((text) => [digestOf(text), text]));

const cutAfter = (text: string) => {
  let sent = false;

  return new ReadableStream<Uint8Array>({
    pull: (controller) => {
      if (sent) return controller.error(new Error("PROTOCOL_ERROR"));
      sent = true;
      controller.enqueue(new TextEncoder().encode(text));
    },
  });
};

const registry = (layerFrom: (held: number) => BodyInit) =>
  recordingHttpClient(({ pathname, headers }) => {
    if (pathname === "/token") return jsonResponse({ token: "anonymous" });
    const digest = pathname.slice(pathname.lastIndexOf("/") + 1);
    const text = CONTENT.get(digest) ?? "";

    if (pathname.includes("/manifests/")) return new Response(text);
    const held = Number(/^bytes=(\d+)-$/u.exec(headers.get("range") ?? "")?.[1]);

    return new Response(text === LAYER ? layerFrom(held) : text.slice(held), { status: 206 });
  });

const settled = (http: ReturnType<typeof registry>) =>
  Effect.gen(function* () {
    const folder = yield* temporaryDirectoryScoped();
    const image = yield* agentImages({ folder, arch: DEVICE_ARCH.ARM64 });
    const first = yield* image(digestOf(INDEX));

    const last = yield* image(digestOf(INDEX)).pipe(
      Effect.tap(() => Effect.promise(() => new Promise((resolve) => setImmediate(resolve)))),
      Effect.repeat({ while: ({ state }) => state === AGENT_IMAGE.DOWNLOADING }),
    );

    return { folder, first, last };
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        http.layer,
        reporterLayer(() => undefined),
      ),
    ),
  );

it.effect.each([
  { name: "was cut", sent: cutAfter },
  { name: "ended early", sent: (text: string) => text },
])("resumes a layer whose download $name from the bytes it holds", ({ sent }) =>
  Effect.gen(function* () {
    const http = registry((held) =>
      held === 0 ? sent(LAYER.slice(0, CUT_AT)) : LAYER.slice(held),
    );

    const { folder, first, last } = yield* settled(http);

    expect(first).toEqual({ state: AGENT_IMAGE.DOWNLOADING });
    const archive = path.join(folder, `${digestOf(INDEX).replace(":", "-")}.tar`);
    expect(last).toEqual({ state: AGENT_IMAGE.READY, archive });

    const ranges = http.requests
      .filter(({ pathname }) => pathname.endsWith(digestOf(LAYER)))
      .map(({ headers }) => headers.get("range"));

    expect(ranges).toEqual(["bytes=0-", `bytes=${CUT_AT}-`]);

    const read = (member: string) => execFileSync("tar", ["-xOf", archive, member]).toString();
    const [saved] = JSON.parse(read("manifest.json"));
    expect(saved.Layers).toHaveLength(2);
    expect(read(saved.Config)).toBe(CONFIG);
    expect(read(saved.Layers[0])).toBe(LAYER);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("fails an image whose layer is not the bytes its digest names", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const { folder, last } = yield* settled(registry(() => "x".repeat(LAYER.length)));

    expect(last).toEqual({ state: AGENT_IMAGE.FAILED });
    const names = yield* fileSystem.readDirectory(folder, { recursive: true });
    expect(names.filter((name) => name.endsWith(".tar") || name.endsWith(".partial"))).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
