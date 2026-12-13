import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  IOS_UPDATE_CHANNEL,
  IOS_UPDATE_HEADER,
  IOS_UPDATES,
  type IosUpdateCommitAnswer,
  type IosUpdateCommitRequest,
  type IosUpdatePrepareAnswer,
  type IosUpdatePrepareRequest,
  iosUpdateAssetPath,
  iosUpdateCommitAnswerSchema,
  iosUpdatePrepareAnswerSchema,
} from "@repo/features/ios-updates-wire";
import { Clock, Effect, Layer, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { PUBLISHER_NOW_SECONDS, publisherSigner } from "../testing/ios-update-publisher.js";
import { assetBlobPath, iosUpdatesApp, pointerBlobPath } from "./ios-updates-app.js";

const ORIGIN = "https://vespin.test";

const RUNTIME = "3f2a9c0d1e4b5a6978c0d1e2f3a4b5c6d7e8f901";

const MANIFEST_SIGNATURE = 'sig="bWFuaWZlc3Q=", keyid="main"';

const DIRECTIVE_SIGNATURE = 'sig="ZGlyZWN0aXZl", keyid="main"';

const signer = publisherSigner();

interface Part {
  readonly name: string | undefined;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

interface Answer {
  readonly status: number;
  readonly headers: Headers;
  readonly text: string;
}

interface Asset {
  readonly bytes: Uint8Array;
  readonly hash: string;
  readonly key: string;
  readonly contentType: string;
}

function assetOf(text: string, contentType: string): Asset {
  const bytes = new TextEncoder().encode(text);

  return {
    bytes,
    hash: createHash("sha256").update(bytes).digest("base64url"),
    key: createHash("md5").update(bytes).digest("hex"),
    contentType,
  };
}

const BUNDLE = assetOf("var launch = 1;", "application/javascript");

const PICTURE = assetOf("png bytes", "image/png");

interface ManifestAssetJson {
  readonly hash: string;
  readonly key: string;
  readonly contentType: string;
  readonly url: string;
}

interface ManifestOverrides {
  readonly id?: string;
  readonly runtimeVersion?: string;
  readonly launchAsset?: ManifestAssetJson;
}

function manifestOf(
  overrides: ManifestOverrides = {},
  assetUrl = (hash: string) => `${ORIGIN}${iosUpdateAssetPath(hash)}`,
): string {
  return JSON.stringify({
    id: randomUUID(),
    createdAt: "2027-01-15T08:00:00.000Z",
    runtimeVersion: RUNTIME,
    launchAsset: {
      hash: BUNDLE.hash,
      key: BUNDLE.key,
      contentType: BUNDLE.contentType,
      url: assetUrl(BUNDLE.hash),
    },
    assets: [
      {
        hash: PICTURE.hash,
        key: PICTURE.key,
        contentType: PICTURE.contentType,
        fileExtension: ".png",
        url: assetUrl(PICTURE.hash),
      },
    ],
    metadata: {},
    extra: { commit: "0123456" },
    ...overrides,
  });
}

function preparedOf(answer: Answer): IosUpdatePrepareAnswer {
  return Schema.decodeUnknownSync(Schema.fromJsonString(iosUpdatePrepareAnswerSchema))(answer.text);
}

function committedOf(answer: Answer): IosUpdateCommitAnswer {
  return Schema.decodeUnknownSync(Schema.fromJsonString(iosUpdateCommitAnswerSchema))(answer.text);
}

function partsOf(answer: Answer): readonly Part[] {
  const boundary = /boundary=([^;]+)/u.exec(answer.headers.get("content-type") ?? "")?.[1];

  if (boundary === undefined) throw new Error("the answer is not multipart");

  return answer.text
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((raw) => {
      const [head = "", ...body] = raw.replace(/^\r\n/u, "").split("\r\n\r\n");

      const headers = Object.fromEntries(
        head.split("\r\n").map((line) => {
          const at = line.indexOf(":");

          return [line.slice(0, at).toLowerCase(), line.slice(at + 1).trim()];
        }),
      );

      return {
        name: /name="([^"]+)"/u.exec(headers["content-disposition"] ?? "")?.[1],
        headers,
        body: body.join("\r\n").replace(/\r\n$/u, ""),
      };
    });
}

const standing = Effect.gen(function* () {
  yield* TestClock.setTime(PUBLISHER_NOW_SECONDS * 1000);
  const blobs = memoryBlobStore();
  const services = Layer.merge(blobs.layer, Layer.succeed(Clock.Clock, yield* Clock.Clock));

  const app = HttpRouter.toWebHandler(
    iosUpdatesApp({ publisherKeys: signer.keys }).pipe(HttpRouter.provideRequest(services)),
    { disableLogger: true },
  );

  yield* Effect.addFinalizer(() => Effect.promise(() => app.dispose()));

  const ask = (path: string, init: RequestInit = {}) =>
    Effect.promise(async (): Promise<Answer> => {
      const response = await app.handler(
        new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }),
      );

      return { status: response.status, headers: response.headers, text: await response.text() };
    });

  const askManifest = (headers: Readonly<Record<string, string>> = {}) =>
    ask(IOS_UPDATES.MANIFEST_PATH, {
      headers: {
        [IOS_UPDATE_HEADER.PROTOCOL_VERSION]: "1",
        [IOS_UPDATE_HEADER.PLATFORM]: "ios",
        [IOS_UPDATE_HEADER.RUNTIME_VERSION]: RUNTIME,
        [IOS_UPDATE_HEADER.CHANNEL_NAME]: IOS_UPDATE_CHANNEL.TESTFLIGHT,
        accept: "multipart/mixed",
        ...headers,
      },
    });

  const publish = (
    path: string,
    body: IosUpdatePrepareRequest | IosUpdateCommitRequest,
    token: string | null = signer.mint(),
  ) => {
    const headers = new Headers({ "content-type": "application/json" });

    if (token !== null) headers.set("authorization", `Bearer ${token}`);

    return ask(path, { method: "POST", headers, body: JSON.stringify(body) });
  };

  const upload = (asset: Asset) =>
    blobs.acceptUpload(
      `https://blob.test/${assetBlobPath(asset.hash)}`,
      asset.contentType,
      asset.bytes,
    );

  const commit = (manifest: string, extra: Partial<IosUpdateCommitRequest> = {}) =>
    publish(IOS_UPDATES.COMMIT_PATH, {
      channel: IOS_UPDATE_CHANNEL.TESTFLIGHT,
      runtimeVersion: RUNTIME,
      manifest,
      manifestSignature: MANIFEST_SIGNATURE,
      directiveSignature: DIRECTIVE_SIGNATURE,
      ...extra,
    });

  return { blobs, ask, askManifest, publish, upload, commit };
});

function directiveOf(answer: Answer): Part | undefined {
  const parts = partsOf(answer);

  return parts.length === 1 && parts[0]?.name === "directive" ? parts[0] : undefined;
}

it.effect(
  "a check before anything is published answers noUpdateAvailable under protocol 1, unsigned",
  () =>
    Effect.gen(function* () {
      const { askManifest } = yield* standing;
      const answer = yield* askManifest();
      const directive = directiveOf(answer);

      expect(answer.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect(answer.headers.get(IOS_UPDATE_HEADER.PROTOCOL_VERSION)).toBe("1");
      expect(answer.headers.get(IOS_UPDATE_HEADER.SFV_VERSION)).toBe("0");
      expect(answer.headers.get("cache-control")).toBe("private, max-age=0");
      expect(answer.headers.get("content-type")).toMatch(/^multipart\/mixed; boundary=/u);
      expect(directive?.body).toBe(IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE);
      expect(JSON.parse(directive?.body ?? "")).toEqual({ type: "noUpdateAvailable" });
      expect(directive?.headers[IOS_UPDATE_HEADER.SIGNATURE]).toBeUndefined();
    }),
);

it.effect(
  "a check that expects a signature before anything is published answers no content, since no directive signature is kept",
  () =>
    Effect.gen(function* () {
      const { askManifest } = yield* standing;

      const answer = yield* askManifest({
        [IOS_UPDATE_HEADER.EXPECT_SIGNATURE]: 'sig, keyid="main", alg="rsa-v1_5-sha256"',
      });

      expect(answer.status).toBe(HOSTED_HTTP_STATUS.NO_CONTENT);
      expect(answer.text).toBe("");
      expect(answer.headers.get(IOS_UPDATE_HEADER.PROTOCOL_VERSION)).toBe("1");
    }),
);

it.effect(
  "a published update is served as the manifest the publisher signed, with its expo-signature on the manifest part",
  () =>
    Effect.gen(function* () {
      const { askManifest, publish, upload, commit } = yield* standing;

      const prepared = yield* publish(IOS_UPDATES.PREPARE_PATH, {
        assets: [BUNDLE, PICTURE].map((asset) => ({
          hash: asset.hash,
          contentType: asset.contentType,
          size: asset.bytes.length,
        })),
      });

      expect(prepared.status).toBe(HOSTED_HTTP_STATUS.OK);

      expect(preparedOf(prepared).uploads.map((entry) => entry.hash)).toEqual([
        BUNDLE.hash,
        PICTURE.hash,
      ]);

      upload(BUNDLE);
      upload(PICTURE);
      const manifest = manifestOf();
      const committed = yield* commit(manifest);
      const id = JSON.parse(manifest).id;

      expect(committed.status).toBe(HOSTED_HTTP_STATUS.OK);

      expect(committedOf(committed)).toEqual({
        id,
        channel: IOS_UPDATE_CHANNEL.TESTFLIGHT,
        runtimeVersion: RUNTIME,
      });

      const answer = yield* askManifest({ [IOS_UPDATE_HEADER.EXPECT_SIGNATURE]: "sig" });
      const parts = partsOf(answer);

      expect(parts.map((part) => part.name)).toEqual(["manifest", "extensions"]);
      expect(parts[0]?.body).toBe(manifest);
      expect(parts[0]?.headers[IOS_UPDATE_HEADER.SIGNATURE]).toBe(MANIFEST_SIGNATURE);
      expect(parts[0]?.headers["content-type"]).toMatch(/^application\/json/u);
      expect(JSON.parse(parts[1]?.body ?? "")).toEqual({ assetRequestHeaders: {} });

      const current = yield* askManifest({
        [IOS_UPDATE_HEADER.EXPECT_SIGNATURE]: "sig",
        [IOS_UPDATE_HEADER.CURRENT_UPDATE_ID]: String(id).toUpperCase(),
      });

      expect(directiveOf(current)?.body).toBe(IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE);

      expect(directiveOf(current)?.headers[IOS_UPDATE_HEADER.SIGNATURE]).toBe(DIRECTIVE_SIGNATURE);

      const older = yield* askManifest({ [IOS_UPDATE_HEADER.CURRENT_UPDATE_ID]: randomUUID() });

      expect(partsOf(older)[0]?.body).toBe(manifest);
    }),
);

it.effect("assets already kept are not uploaded again", () =>
  Effect.gen(function* () {
    const { publish, upload } = yield* standing;

    upload(BUNDLE);

    const prepared = yield* publish(IOS_UPDATES.PREPARE_PATH, {
      assets: [BUNDLE, PICTURE, PICTURE].map((asset) => ({
        hash: asset.hash,
        contentType: asset.contentType,
        size: asset.bytes.length,
      })),
    });

    const { uploads } = preparedOf(prepared);

    expect(uploads.map((entry) => entry.hash)).toEqual([PICTURE.hash]);
    expect(new URL(uploads[0]?.url ?? "").pathname).toBe(`/${assetBlobPath(PICTURE.hash)}`);
  }),
);

it.effect(
  "an update is served only to its own channel and runtime version, so another build or channel hears noUpdateAvailable",
  () =>
    Effect.gen(function* () {
      const { askManifest, upload, commit } = yield* standing;

      upload(BUNDLE);
      upload(PICTURE);
      yield* commit(manifestOf());

      const others = yield* Effect.forEach(
        [
          { [IOS_UPDATE_HEADER.RUNTIME_VERSION]: "an-older-fingerprint" },
          { [IOS_UPDATE_HEADER.CHANNEL_NAME]: "production" },
          { [IOS_UPDATE_HEADER.CHANNEL_NAME]: "" },
        ],
        (headers) => Effect.map(askManifest(headers), directiveOf),
      );

      expect(others.map((directive) => directive?.body)).toEqual([
        IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE,
        IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE,
        IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE,
      ]);
    }),
);

it.effect(
  "a check for another platform, protocol, or a runtime version that is no path segment is refused",
  () =>
    Effect.gen(function* () {
      const { askManifest, ask } = yield* standing;

      const statuses = yield* Effect.forEach(
        [
          { [IOS_UPDATE_HEADER.PLATFORM]: "android" },
          { [IOS_UPDATE_HEADER.PROTOCOL_VERSION]: "0" },
          { [IOS_UPDATE_HEADER.RUNTIME_VERSION]: "../../assets" },
          { [IOS_UPDATE_HEADER.RUNTIME_VERSION]: "" },
        ],
        (headers) => Effect.map(askManifest(headers), (answer) => answer.status),
      );

      const posted = yield* ask(IOS_UPDATES.MANIFEST_PATH, { method: "POST" });

      expect(statuses).toEqual([
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
      ]);
      expect(posted.status).toBe(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED);
    }),
);

it.effect("an asset is redirected to a short-lived link to its content-addressed blob", () =>
  Effect.gen(function* () {
    const { ask, blobs } = yield* standing;
    const answer = yield* ask(iosUpdateAssetPath(BUNDLE.hash));
    const location = new URL(answer.headers.get("location") ?? "");

    expect(answer.status).toBe(HOSTED_HTTP_STATUS.FOUND);
    expect(location.pathname).toBe(`/${assetBlobPath(BUNDLE.hash)}`);
    expect(answer.headers.get("cache-control")).toBe("private, no-store");

    expect(blobs.presigned.at(-1)?.validUntil).toBe(PUBLISHER_NOW_SECONDS * 1000 + 10 * 60 * 1000);
  }),
);

it.effect("an asset address that is not a SHA-256 in base64url finds nothing", () =>
  Effect.gen(function* () {
    const { ask, blobs } = yield* standing;

    const statuses = yield* Effect.forEach(
      [
        `${IOS_UPDATES.ASSETS_PATH}/${BUNDLE.hash.slice(1)}`,
        `${IOS_UPDATES.ASSETS_PATH}/${createHash("sha256").update("x").digest("hex")}`,
        `${IOS_UPDATES.ASSETS_PATH}/${BUNDLE.hash.slice(1)}%2F`,
        `${IOS_UPDATES.ASSETS_PATH}/`,
      ],
      (path) => Effect.map(ask(path), (answer) => answer.status),
    );

    expect(statuses).toEqual([
      HOSTED_HTTP_STATUS.NOT_FOUND,
      HOSTED_HTTP_STATUS.NOT_FOUND,
      HOSTED_HTTP_STATUS.NOT_FOUND,
      HOSTED_HTTP_STATUS.NOT_FOUND,
    ]);
    expect(blobs.presigned).toEqual([]);
  }),
);

it.effect(
  "a publish without a token, or under a token from another branch or workflow, is refused and writes nothing",
  () =>
    Effect.gen(function* () {
      const { publish, blobs } = yield* standing;
      const body = { assets: [{ hash: BUNDLE.hash, contentType: "text/plain", size: 1 }] };

      const answers = yield* Effect.forEach(
        [
          publish(IOS_UPDATES.PREPARE_PATH, body, null),
          publish(IOS_UPDATES.PREPARE_PATH, body, "not-a-token"),
          publish(IOS_UPDATES.PREPARE_PATH, body, signer.mint({ ref: "refs/heads/feature" })),
          publish(
            IOS_UPDATES.COMMIT_PATH,
            { channel: "testflight", runtimeVersion: RUNTIME, manifest: manifestOf() },
            signer.mint({
              job_workflow_ref: "ReviewStage/vespin/.github/workflows/ci.yml@refs/heads/main",
            }),
          ),
        ],
        (answer) => Effect.map(answer, ({ status, text }) => ({ status, body: JSON.parse(text) })),
      );

      const invalid = {
        status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
        body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
      };

      expect(answers).toEqual([invalid, invalid, invalid, invalid]);

      expect(blobs.presigned).toEqual([]);
      expect(blobs.objects.size).toBe(0);
    }),
);

it.effect(
  "a commit for an unknown channel, another runtime version, or assets served elsewhere is refused",
  () =>
    Effect.gen(function* () {
      const { commit, upload, blobs } = yield* standing;

      upload(BUNDLE);
      upload(PICTURE);

      const statuses = yield* Effect.forEach(
        [
          commit(manifestOf(), { channel: "production" }),
          commit(manifestOf({ runtimeVersion: "another-runtime" })),
          commit(manifestOf({}, (hash) => `https://elsewhere.test/assets/${hash}`)),
          commit(manifestOf({}, (hash) => `http://vespin.test${iosUpdateAssetPath(hash)}`)),
          commit(manifestOf({}, (hash) => `https://elsewhere.test${iosUpdateAssetPath(hash)}`)),
          commit(manifestOf({ id: "not-a-uuid" })),
          commit("not json"),
          commit(manifestOf(), { manifestSignature: 'sig="a"\r\nx-injected: 1' }),
        ],
        (answer) => Effect.map(answer, ({ status }) => status),
      );

      expect(statuses).toEqual([
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
      ]);

      expect(blobs.objects.has(pointerBlobPath(IOS_UPDATE_CHANNEL.TESTFLIGHT, RUNTIME))).toBe(
        false,
      );
    }),
);

it.effect(
  "a commit naming an asset that was never uploaded is refused and leaves the update standing",
  () =>
    Effect.gen(function* () {
      const { commit, upload, askManifest } = yield* standing;

      upload(BUNDLE);
      upload(PICTURE);
      const standingManifest = manifestOf();
      yield* commit(standingManifest);
      const missing = assetOf("never uploaded", "application/javascript");

      const refused = yield* commit(
        manifestOf({
          launchAsset: {
            hash: missing.hash,
            key: missing.key,
            contentType: missing.contentType,
            url: `${ORIGIN}${iosUpdateAssetPath(missing.hash)}`,
          },
        }),
      );

      expect(refused.status).toBe(HOSTED_HTTP_STATUS.CONFLICT);
      expect(JSON.parse(refused.text)).toEqual({ error: HOSTED_API_ERROR.UPLOAD_NOT_KEPT });
      expect(partsOf(yield* askManifest())[0]?.body).toBe(standingManifest);
    }),
);

it.effect(
  "an upload whose bytes are not its hash is refused at commit and removed, so a correct upload can replace it",
  () =>
    Effect.gen(function* () {
      const { commit, publish, upload, blobs, askManifest } = yield* standing;

      upload(PICTURE);
      blobs.acceptUpload(
        `https://blob.test/${assetBlobPath(BUNDLE.hash)}`,
        BUNDLE.contentType,
        new TextEncoder().encode("not the bundle"),
      );
      const manifest = manifestOf();
      const refused = yield* commit(manifest);

      const prepared = yield* publish(IOS_UPDATES.PREPARE_PATH, {
        assets: [{ hash: BUNDLE.hash, contentType: BUNDLE.contentType, size: BUNDLE.bytes.length }],
      });

      upload(BUNDLE);
      const committed = yield* commit(manifest);

      expect(refused.status).toBe(HOSTED_HTTP_STATUS.CONFLICT);
      expect(preparedOf(prepared).uploads.map((entry) => entry.hash)).toEqual([BUNDLE.hash]);
      expect(committed.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect(partsOf(yield* askManifest())[0]?.body).toBe(manifest);
    }),
);

it.effect(
  "an update published without a manifest signature is withheld from a client that expects one",
  () =>
    Effect.gen(function* () {
      const { publish, upload, askManifest } = yield* standing;

      upload(BUNDLE);
      upload(PICTURE);
      const manifest = manifestOf();

      yield* publish(IOS_UPDATES.COMMIT_PATH, {
        channel: IOS_UPDATE_CHANNEL.TESTFLIGHT,
        runtimeVersion: RUNTIME,
        manifest,
      });

      const expecting = yield* askManifest({ [IOS_UPDATE_HEADER.EXPECT_SIGNATURE]: "sig" });
      const unsigned = yield* askManifest();

      expect(expecting.status).toBe(HOSTED_HTTP_STATUS.NO_CONTENT);
      expect(partsOf(unsigned)[0]?.body).toBe(manifest);
    }),
);
