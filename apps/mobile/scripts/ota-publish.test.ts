import { createVerify, generateKeyPairSync } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  convertCertificateToCertificatePEM,
  convertKeyPairToPEM,
  generateKeyPair,
  generateSelfSignedCodeSigningCertificate,
} from "@expo/code-signing-certificates";
import {
  IOS_UPDATES,
  IOS_UPDATES_PUBLISHER,
  iosUpdateCommitRequestSchema,
  iosUpdateManifestSchema,
  iosUpdatePrepareRequestSchema,
} from "@repo/features/ios-updates-wire";
import { temporaryDirectory } from "@repo/wire/testing";
import { Schema } from "effect";
import { describe, expect, it, type TestContext } from "vitest";
import { buildUpdate, expoSignature, type PublishSeams, publishUpdate } from "./ota-publish.js";

const FORGE_KEYS = generateKeyPair();

const KEYS = convertKeyPairToPEM(FORGE_KEYS);

const CERTIFICATE = convertCertificateToCertificatePEM(
  generateSelfSignedCodeSigningCertificate({
    keyPair: FORGE_KEYS,
    validityNotBefore: new Date("2026-01-01T00:00:00Z"),
    validityNotAfter: new Date("2036-01-01T00:00:00Z"),
    commonName: "Vespin iOS OTA test",
  }),
);

const UNRELATED_KEY = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
}).privateKey;

const BUNDLE = "_expo/static/js/ios/index-abc.hbc";

const RUNTIME_VERSION = "d13bf3dc8730dd677fdbc63879eb1fffe9b3e135";

const UPDATE_ID = "0b6f3c1e-7f2a-4d0e-9c1b-2a3d4e5f6a7b";

const ORIGIN = "https://vespin.dev";

const SHA256_OF_BUNDLE = "9AqRIETUfqfDLzc0DbT9XrhT_7j82YP2BdnrT4sC-8I";

const MD5_OF_BUNDLE = "d78b2b60c20d165054418742322f0a56";

const DECODE_MANIFEST = Schema.decodeUnknownSync(iosUpdateManifestSchema);

async function exported(t: TestContext): Promise<string> {
  const dist = await temporaryDirectory(t, "ota-publish-");

  await mkdir(join(dist, "_expo/static/js/ios"), { recursive: true });
  await mkdir(join(dist, "assets"), { recursive: true });
  await writeFile(join(dist, BUNDLE), "bundle bytes");
  await writeFile(join(dist, "assets/aaa"), "png bytes");
  await writeFile(join(dist, "assets/bbb"), "font bytes");
  await writeFile(join(dist, "assets/ccc"), "png bytes");

  await writeFile(
    join(dist, "metadata.json"),
    JSON.stringify({
      version: 0,
      bundler: "metro",
      fileMetadata: {
        ios: {
          bundle: BUNDLE,
          assets: [
            { path: "assets/aaa", ext: "png" },
            { path: "assets/bbb", ext: "ttf" },
            { path: "assets/ccc", ext: "png" },
          ],
        },
      },
    }),
  );

  return dist;
}

function signatureVerifies(text: string, header: string): boolean {
  const match = /^sig="([^"]+)", keyid="main"$/u.exec(header);

  if (match?.[1] === undefined) return false;

  return createVerify("RSA-SHA256")
    .update(text, "utf8")
    .verify(KEYS.publicKeyPEM, match[1], "base64");
}

interface FakeService {
  readonly seams: PublishSeams;
  readonly sent: Request[];
}

function service(answers: readonly Response[]): FakeService {
  const sent: Request[] = [];
  const queue = [...answers];

  return {
    sent,
    seams: {
      fetch: async (request) => {
        sent.push(request);

        return queue.shift() ?? new Response(null, { status: 500 });
      },
      idToken: async () => "oidc-token",
      wait: async () => undefined,
      log: () => undefined,
    },
  };
}

const DECODE_PREPARE = Schema.decodeUnknownSync(iosUpdatePrepareRequestSchema);

const DECODE_COMMIT = Schema.decodeUnknownSync(iosUpdateCommitRequestSchema);

describe("buildUpdate", () => {
  it("writes a manifest the service accepts, every asset served by its hash", async (t) => {
    const update = buildUpdate({
      distDirectory: await exported(t),
      runtimeVersion: RUNTIME_VERSION,
      expoClient: { name: "Vespin" },
      id: UPDATE_ID,
      createdAt: new Date("2026-12-14T00:00:00Z"),
    });

    const manifest = DECODE_MANIFEST(JSON.parse(update.manifest));

    expect(manifest.id).toBe(UPDATE_ID);
    expect(manifest.runtimeVersion).toBe(RUNTIME_VERSION);

    expect(manifest.launchAsset).toEqual({
      hash: SHA256_OF_BUNDLE,
      key: MD5_OF_BUNDLE,
      contentType: "application/javascript",
      url: `${ORIGIN}${IOS_UPDATES.ASSETS_PATH}/${SHA256_OF_BUNDLE}`,
    });

    expect(
      manifest.assets.map(({ contentType, fileExtension }) => [contentType, fileExtension]),
    ).toEqual([
      ["image/png", ".png"],
      ["font/ttf", ".ttf"],
      ["image/png", ".png"],
    ]);

    for (const asset of [manifest.launchAsset, ...manifest.assets]) {
      expect(asset.url).toBe(`${ORIGIN}${IOS_UPDATES.ASSETS_PATH}/${asset.hash}`);
    }

    expect(JSON.parse(update.manifest).extra).toEqual({ expoClient: { name: "Vespin" } });
    expect(new URL(IOS_UPDATES_PUBLISHER.OIDC_AUDIENCE).origin).toBe(ORIGIN);
  });
});

describe("expoSignature", () => {
  it("signs the exact text with RSA-SHA256 in Expo's structured-field form", () => {
    const header = expoSignature(IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE, KEYS.privateKeyPEM);

    expect(signatureVerifies(IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE, header)).toBe(true);
    expect(signatureVerifies('{"type": "noUpdateAvailable"}', header)).toBe(false);
  });
});

describe("publishUpdate", () => {
  it("uploads only what the service lacks, then commits the signed manifest", async (t) => {
    const update = buildUpdate({
      distDirectory: await exported(t),
      runtimeVersion: RUNTIME_VERSION,
      expoClient: {},
      id: UPDATE_ID,
    });

    const { seams, sent } = service([
      Response.json({
        uploads: [
          { hash: SHA256_OF_BUNDLE, url: "https://blob.test/put", headers: { "x-blob": "1" } },
        ],
      }),
      new Response(null, { status: 200 }),
      Response.json({ id: UPDATE_ID, channel: "testflight", runtimeVersion: RUNTIME_VERSION }),
    ]);

    await publishUpdate(seams, {
      update,
      channel: "testflight",
      runtimeVersion: RUNTIME_VERSION,
      privateKey: KEYS.privateKeyPEM,
      certificate: CERTIFICATE,
    });

    const [prepare, put, commit] = sent;

    expect(prepare?.url).toBe(`${ORIGIN}${IOS_UPDATES.PREPARE_PATH}`);
    expect(prepare?.headers.get("authorization")).toBe("Bearer oidc-token");
    expect(DECODE_PREPARE(await prepare?.json()).assets).toHaveLength(3);

    expect(put?.url).toBe("https://blob.test/put");
    expect(put?.method).toBe("PUT");
    expect(put?.headers.get("x-blob")).toBe("1");
    expect(await put?.text()).toBe("bundle bytes");

    const body = DECODE_COMMIT(await commit?.json());

    expect(commit?.url).toBe(`${ORIGIN}${IOS_UPDATES.COMMIT_PATH}`);
    expect(body.channel).toBe("testflight");
    expect(body.runtimeVersion).toBe(RUNTIME_VERSION);
    expect(body.manifest).toBe(update.manifest);
    expect(signatureVerifies(update.manifest, body.manifestSignature ?? "")).toBe(true);

    expect(
      signatureVerifies(IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE, body.directiveSignature ?? ""),
    ).toBe(true);
  });

  it("tries again while the service answers 503, and fails on any other refusal", async (t) => {
    const update = buildUpdate({
      distDirectory: await exported(t),
      runtimeVersion: RUNTIME_VERSION,
      expoClient: {},
    });

    const inputs = {
      update,
      channel: "testflight",
      runtimeVersion: RUNTIME_VERSION,
      privateKey: KEYS.privateKeyPEM,
      certificate: CERTIFICATE,
    };

    const throttled = service([
      new Response(null, { status: 503 }),
      Response.json({ uploads: [] }),
      Response.json({ id: update.id, channel: "testflight", runtimeVersion: RUNTIME_VERSION }),
    ]);

    await publishUpdate(throttled.seams, inputs);

    expect(throttled.sent.map((request) => request.url)).toEqual([
      `${ORIGIN}${IOS_UPDATES.PREPARE_PATH}`,
      `${ORIGIN}${IOS_UPDATES.PREPARE_PATH}`,
      `${ORIGIN}${IOS_UPDATES.COMMIT_PATH}`,
    ]);

    const refused = service([new Response("no", { status: 401 })]);

    await expect(publishUpdate(refused.seams, inputs)).rejects.toThrow(/401/u);
  });

  it("refuses a key the embedded certificate cannot verify before reaching the service", async (t) => {
    const update = buildUpdate({
      distDirectory: await exported(t),
      runtimeVersion: RUNTIME_VERSION,
      expoClient: {},
    });

    const { seams, sent } = service([]);

    await expect(
      publishUpdate(seams, {
        update,
        channel: "testflight",
        runtimeVersion: RUNTIME_VERSION,
        privateKey: UNRELATED_KEY,
        certificate: CERTIFICATE,
      }),
    ).rejects.toThrow(/does not match the certificate/u);

    expect(sent).toEqual([]);
  });
});
