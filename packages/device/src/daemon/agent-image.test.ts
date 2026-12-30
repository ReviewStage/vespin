import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import { reporterLayer } from "@repo/host/seams";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Effect, Layer } from "effect";
import * as FileSystem from "effect/FileSystem";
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
    const { image } = yield* agentImages({ folder, arch: DEVICE_ARCH.ARM64 });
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

const imageOf = (...layers: readonly string[]) => {
  const config = JSON.stringify({ layers });
  const manifest = JSON.stringify({ config: blobOf(config), layers: layers.map(blobOf) });

  const index = JSON.stringify({
    manifests: [{ digest: digestOf(manifest), platform: { os: "linux", architecture: "arm64" } }],
  });

  return { digest: digestOf(index), config, layers, texts: [index, manifest, config, ...layers] };
};

type Image = ReturnType<typeof imageOf>;

const savedName = (text: string) => digestOf(text).replace(":", "-");

const cacheOf = (...images: readonly Image[]) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const texts = new Map(images.flatMap((image) => image.texts).map((t) => [digestOf(t), t]));

    const http = recordingHttpClient(({ pathname, headers }) => {
      if (pathname === "/token") return jsonResponse({ token: "anonymous" });
      const text = texts.get(pathname.slice(pathname.lastIndexOf("/") + 1)) ?? "";

      if (pathname.includes("/manifests/")) return new Response(text);
      const held = Number(/^bytes=(\d+)-$/u.exec(headers.get("range") ?? "")?.[1]);

      return new Response(text.slice(held), { status: 206 });
    });

    const reports: string[] = [];
    const folder = yield* temporaryDirectoryScoped();
    const blobs = path.join(folder, "blobs");

    const services = Layer.mergeAll(
      http.layer,
      reporterLayer((line) => reports.push(line)),
    );

    const { image, prewarm } = yield* agentImages({ folder, arch: DEVICE_ARCH.ARM64 }).pipe(
      Effect.provide(services),
    );

    const saved = Effect.fnUntraced(function* (digest: string) {
      const before = http.requests.length;

      const last = yield* image(digest).pipe(
        Effect.tap(() => Effect.promise(() => new Promise((resolve) => setImmediate(resolve)))),
        Effect.repeat({ while: ({ state }) => state === AGENT_IMAGE.DOWNLOADING }),
      );

      expect(last.state).toBe(AGENT_IMAGE.READY);

      return http.requests
        .slice(before)
        .filter(({ pathname }) => pathname.includes("/blobs/"))
        .map(({ pathname, headers }) => ({
          digest: pathname.slice(pathname.lastIndexOf("/") + 1),
          range: headers.get("range"),
        }));
    });

    const layersOf = (digest: string) => {
      const archive = path.join(folder, `${digest.replace(":", "-")}.tar`);
      const read = (member: string) => execFileSync("tar", ["-xOf", archive, member]).toString();
      const layers: readonly string[] = JSON.parse(read("manifest.json"))[0].Layers;

      return layers.map(read);
    };

    return { fileSystem, folder, blobs, http, texts, reports, image, prewarm, saved, layersOf };
  });

const whole = (text: string) => ({ digest: digestOf(text), range: "bytes=0-" });

it.effect("fetches only the layers an updated image changed", () =>
  Effect.gen(function* () {
    const first = imageOf("system", "tools", "runner 1");
    const next = imageOf("system", "tools", "runner 2");
    const { saved, layersOf } = yield* cacheOf(first, next);

    yield* saved(first.digest);

    expect(yield* saved(next.digest)).toEqual([whole(next.config), whole("runner 2")]);
    expect(layersOf(next.digest)).toEqual(next.layers);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("fetches again a kept layer that no longer matches its digest", () =>
  Effect.gen(function* () {
    const first = imageOf("system", "runner 1");
    const next = imageOf("system", "runner 2");
    const { fileSystem, blobs, saved, layersOf } = yield* cacheOf(first, next);

    yield* saved(first.digest);
    yield* fileSystem.writeFileString(path.join(blobs, savedName("system")), "sys\0em");

    expect(yield* saved(next.digest)).toEqual([
      whole(next.config),
      whole("system"),
      whole("runner 2"),
    ]);
    expect(layersOf(next.digest)).toEqual(next.layers);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("finishes a layer an earlier run left partly downloaded", () =>
  Effect.gen(function* () {
    const only = imageOf("system");
    const { fileSystem, blobs, saved, layersOf } = yield* cacheOf(only);

    yield* fileSystem.makeDirectory(blobs);
    yield* fileSystem.writeFileString(path.join(blobs, `${savedName("system")}.partial`), "sys");

    expect(yield* saved(only.digest)).toEqual([
      whole(only.config),
      { digest: digestOf("system"), range: "bytes=3-" },
    ]);
    expect(layersOf(only.digest)).toEqual(only.layers);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("keeps only the layers of the newest two images", () =>
  Effect.gen(function* () {
    const images = ["runner 1", "runner 2", "runner 3"].map((runner) => imageOf("system", runner));
    const [first, second, third] = images;

    if (!first || !second || !third) throw new Error("three images");

    const { fileSystem, folder, blobs, saved } = yield* cacheOf(...images);

    yield* saved(first.digest);
    yield* fileSystem.writeFileString(path.join(blobs, `${savedName("dropped")}.partial`), "dro");
    yield* saved(second.digest);
    yield* saved(third.digest);

    expect((yield* fileSystem.readDirectory(blobs)).sort()).toEqual(
      ["system", second.config, "runner 2", third.config, "runner 3"].map(savedName).sort(),
    );

    const kept = [second, third].map(({ digest }) => digest.replace(":", "-"));
    const names = ["blobs", ...kept, ...kept.map((name) => `${name}.tar`)].sort();

    const left = yield* fileSystem.readDirectory(folder).pipe(
      Effect.tap(() => Effect.promise(() => new Promise((resolve) => setImmediate(resolve)))),
      Effect.repeat({ while: (found) => found.length > names.length }),
    );

    expect(left.sort()).toEqual(names);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("saves two images asked for at once that share a layer", () =>
  Effect.gen(function* () {
    const first = imageOf("system", "runner 1");
    const next = imageOf("system", "runner 2");
    const { image, saved, layersOf } = yield* cacheOf(first, next);

    yield* image(first.digest);
    yield* saved(next.digest);
    yield* saved(first.digest);

    expect(layersOf(first.digest)).toEqual(first.layers);
    expect(layersOf(next.digest)).toEqual(next.layers);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("downloads once for a pre-warm, its repeats, and an agent started meanwhile", () =>
  Effect.gen(function* () {
    const only = imageOf("system", "runner");
    const next = imageOf("system", "runner 2");
    const { http, image, prewarm, saved, layersOf } = yield* cacheOf(only, next);

    yield* prewarm(only.digest);
    yield* prewarm(only.digest);
    expect(yield* image(only.digest)).toEqual({ state: AGENT_IMAGE.DOWNLOADING });

    expect(yield* saved(only.digest)).toEqual([only.config, ...only.layers].map(whole));
    expect(layersOf(only.digest)).toEqual(only.layers);
    yield* prewarm(only.digest);
    yield* saved(next.digest);

    const indexReads = http.requests.filter(({ pathname }) => pathname.endsWith(only.digest));
    expect(indexReads).toHaveLength(1);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("downloads again for the first agent started after a pre-warm failed", () =>
  Effect.gen(function* () {
    const only = imageOf("system");
    const { http, texts, reports, prewarm, image, saved } = yield* cacheOf(only);
    const [index = ""] = only.texts;

    texts.set(only.digest, "unreachable");
    yield* prewarm(only.digest);
    yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve))).pipe(
      Effect.repeat({ while: () => reports.length === 0 }),
    );
    const before = http.requests.length;
    yield* prewarm(only.digest);
    expect(http.requests).toHaveLength(before);

    texts.set(only.digest, index);
    expect(yield* image(only.digest)).toEqual({ state: AGENT_IMAGE.DOWNLOADING });
    yield* saved(only.digest);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("ends a pre-warm's download when its host stops", () =>
  Effect.gen(function* () {
    let reading = false;
    let canceled = false;

    const http = registry(
      () =>
        new ReadableStream({
          pull: () => {
            reading = true;

            return new Promise(() => undefined);
          },
          cancel: () => {
            canceled = true;
          },
        }),
    );

    const folder = yield* temporaryDirectoryScoped();

    yield* Effect.scoped(
      Effect.gen(function* () {
        const { prewarm } = yield* agentImages({ folder, arch: DEVICE_ARCH.ARM64 });
        yield* prewarm(digestOf(INDEX));
        yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve))).pipe(
          Effect.repeat({ until: () => reading }),
        );
      }),
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          http.layer,
          reporterLayer(() => undefined),
        ),
      ),
    );

    expect(canceled).toBe(true);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("downloads again an image a pre-warm saved and newer images replaced", () =>
  Effect.gen(function* () {
    const images = ["runner 1", "runner 2", "runner 3"].map((runner) => imageOf("system", runner));
    const [first, second, third] = images;

    if (!first || !second || !third) throw new Error("three images");

    const { fileSystem, folder, image, prewarm, saved, layersOf } = yield* cacheOf(...images);

    yield* prewarm(first.digest);
    yield* saved(second.digest);
    yield* saved(third.digest);
    yield* fileSystem.exists(path.join(folder, `${first.digest.replace(":", "-")}.tar`)).pipe(
      Effect.tap(() => Effect.promise(() => new Promise((resolve) => setImmediate(resolve)))),
      Effect.repeat({ while: (kept) => kept }),
    );

    expect(yield* image(first.digest)).toEqual({ state: AGENT_IMAGE.DOWNLOADING });
    yield* saved(first.digest);
    expect(layersOf(first.digest)).toEqual(first.layers);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
