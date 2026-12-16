import { createHash, createPrivateKey, createSign, randomUUID, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  IOS_UPDATES,
  IOS_UPDATES_PUBLISHER,
  type IosUpdateCommitRequest,
  type IosUpdateManifestAsset,
  type IosUpdatePrepareAnswer,
  type IosUpdatePrepareRequest,
  iosUpdateAssetPath,
  iosUpdateCommitAnswerSchema,
  iosUpdatePrepareAnswerSchema,
} from "@repo/features/ios-updates-wire";
import { Schema } from "effect";

export const OTA_PUBLISH = {
  ORIGIN: new URL(IOS_UPDATES_PUBLISHER.OIDC_AUDIENCE).origin,
  KEY_ID: "main",
  LAUNCH_CONTENT_TYPE: "application/javascript",
  FALLBACK_CONTENT_TYPE: "application/octet-stream",
  UPLOAD_CONCURRENCY: 8,
  RETRIES: 4,
  RETRY_STATUS: 503,
  RETRY_BASE_MS: 2000,
} as const;

const CERTIFICATE_PATH = join(import.meta.dirname, "..", "certs", "ota-cert.pem");

const CONTENT_TYPES = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["svg", "image/svg+xml"],
  ["ttf", "font/ttf"],
  ["otf", "font/otf"],
  ["json", "application/json"],
  ["mp3", "audio/mpeg"],
  ["wav", "audio/wav"],
  ["m4a", "audio/mp4"],
  ["mp4", "video/mp4"],
]);

const ExportMetadataSchema = Schema.fromJsonString(
  Schema.Struct({
    fileMetadata: Schema.Struct({
      ios: Schema.Struct({
        bundle: Schema.String,
        assets: Schema.Array(Schema.Struct({ path: Schema.String, ext: Schema.String })),
      }),
    }),
  }),
);

const IdTokenSchema = Schema.fromJsonString(Schema.Struct({ value: Schema.String }));

const ExpoClientSchema = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));

export type ExpoClient = typeof ExpoClientSchema.Type;

export interface UpdateFile {
  readonly asset: IosUpdateManifestAsset;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

export interface BuiltUpdate {
  readonly id: string;
  readonly manifest: string;
  readonly files: readonly UpdateFile[];
}

export interface UpdateInputs {
  readonly distDirectory: string;
  readonly runtimeVersion: string;
  readonly expoClient: ExpoClient;
  readonly id?: string;
  readonly createdAt?: Date;
}

export interface PublishSeams {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly idToken: () => Promise<string>;
  readonly wait: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
}

export interface PublishInputs {
  readonly update: BuiltUpdate;
  readonly channel: string;
  readonly runtimeVersion: string;
  readonly privateKey: string;
  readonly certificate: string;
}

export function assetHash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("base64url");
}

export function contentTypeOf(extension: string): string {
  return CONTENT_TYPES.get(extension.toLowerCase()) ?? OTA_PUBLISH.FALLBACK_CONTENT_TYPE;
}

function updateFile(bytes: Uint8Array<ArrayBuffer>, contentType: string): UpdateFile {
  const hash = assetHash(bytes);

  return {
    bytes,
    asset: {
      hash,
      key: createHash("md5").update(bytes).digest("hex"),
      contentType,
      url: `${OTA_PUBLISH.ORIGIN}${iosUpdateAssetPath(hash)}`,
    },
  };
}

function withExtension(file: UpdateFile, extension: string): UpdateFile {
  return { ...file, asset: { ...file.asset, fileExtension: `.${extension}` } };
}

export function buildUpdate(inputs: UpdateInputs): BuiltUpdate {
  const ios = Schema.decodeUnknownSync(ExportMetadataSchema)(
    readFileSync(join(inputs.distDirectory, "metadata.json"), "utf8"),
  ).fileMetadata.ios;

  const launch = updateFile(
    new Uint8Array(readFileSync(join(inputs.distDirectory, ios.bundle))),
    OTA_PUBLISH.LAUNCH_CONTENT_TYPE,
  );

  const assets = ios.assets.map((exported) =>
    withExtension(
      updateFile(
        new Uint8Array(readFileSync(join(inputs.distDirectory, exported.path))),
        contentTypeOf(exported.ext),
      ),
      exported.ext,
    ),
  );

  const id = inputs.id ?? randomUUID();

  const manifest = JSON.stringify({
    id,
    createdAt: (inputs.createdAt ?? new Date()).toISOString(),
    runtimeVersion: inputs.runtimeVersion,
    launchAsset: launch.asset,
    assets: assets.map((file) => file.asset),
    metadata: {},
    extra: { expoClient: inputs.expoClient },
  });

  return { id, manifest, files: [launch, ...assets] };
}

export function expoSignature(text: string, privateKey: string): string {
  const signature = createSign("RSA-SHA256").update(text, "utf8").sign(privateKey, "base64");

  return `sig="${signature}", keyid="${OTA_PUBLISH.KEY_ID}"`;
}

async function publisherRequest(
  seams: PublishSeams,
  path: string,
  body: IosUpdatePrepareRequest | IosUpdateCommitRequest,
): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    const answer = await seams.fetch(
      new Request(`${OTA_PUBLISH.ORIGIN}${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${await seams.idToken()}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );

    const text = await answer.text();

    if (answer.ok) return text;

    if (answer.status !== OTA_PUBLISH.RETRY_STATUS || attempt >= OTA_PUBLISH.RETRIES) {
      throw new Error(`${path} answered ${answer.status}: ${text}`);
    }

    seams.log(`${path} answered ${answer.status}; trying again (attempt ${attempt + 1})`);
    await seams.wait(OTA_PUBLISH.RETRY_BASE_MS * 2 ** (attempt - 1));
  }
}

async function upload(
  seams: PublishSeams,
  target: IosUpdatePrepareAnswer["uploads"][number],
  file: UpdateFile,
): Promise<void> {
  const answer = await seams.fetch(
    new Request(target.url, { method: "PUT", headers: target.headers, body: file.bytes }),
  );

  if (!answer.ok) throw new Error(`The upload of ${target.hash} answered ${answer.status}`);
}

export function keyMatchesCertificate(privateKey: string, certificate: string): boolean {
  return new X509Certificate(certificate).checkPrivateKey(createPrivateKey(privateKey));
}

export async function publishUpdate(seams: PublishSeams, inputs: PublishInputs): Promise<void> {
  if (!keyMatchesCertificate(inputs.privateKey, inputs.certificate)) {
    throw new Error("The signing key does not match the certificate TestFlight builds embed");
  }

  const byHash = new Map(inputs.update.files.map((file) => [file.asset.hash, file]));

  const prepared = Schema.decodeUnknownSync(Schema.fromJsonString(iosUpdatePrepareAnswerSchema))(
    await publisherRequest(seams, IOS_UPDATES.PREPARE_PATH, {
      assets: [...byHash.values()].map((file) => ({
        hash: file.asset.hash,
        contentType: file.asset.contentType,
        size: file.bytes.byteLength,
      })),
    }),
  );

  seams.log(`${prepared.uploads.length} of ${byHash.size} assets to upload`);
  const queue = [...prepared.uploads];

  await Promise.all(
    Array.from({ length: OTA_PUBLISH.UPLOAD_CONCURRENCY }, async () => {
      for (let target = queue.shift(); target !== undefined; target = queue.shift()) {
        const file = byHash.get(target.hash);

        if (file === undefined) throw new Error(`The service asked for ${target.hash}`);
        await upload(seams, target, file);
      }
    }),
  );

  const committed = Schema.decodeUnknownSync(Schema.fromJsonString(iosUpdateCommitAnswerSchema))(
    await publisherRequest(seams, IOS_UPDATES.COMMIT_PATH, {
      channel: inputs.channel,
      runtimeVersion: inputs.runtimeVersion,
      manifest: inputs.update.manifest,
      manifestSignature: expoSignature(inputs.update.manifest, inputs.privateKey),
      directiveSignature: expoSignature(
        IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE,
        inputs.privateKey,
      ),
    }),
  );

  seams.log(
    `Published update ${committed.id} on ${committed.channel} for runtime ${committed.runtimeVersion}`,
  );
}

function requiredEnv(name: string): string {
  const value = process.env[name];

  if (value === undefined || value === "") throw new Error(`${name} is not set`);

  return value;
}

async function actionsIdToken(): Promise<string> {
  const url = new URL(requiredEnv("ACTIONS_ID_TOKEN_REQUEST_URL"));

  url.searchParams.set("audience", IOS_UPDATES_PUBLISHER.OIDC_AUDIENCE);

  const answer = await fetch(url, {
    headers: { authorization: `bearer ${requiredEnv("ACTIONS_ID_TOKEN_REQUEST_TOKEN")}` },
  });

  if (!answer.ok) throw new Error(`GitHub's OIDC token answered ${answer.status}`);

  return Schema.decodeUnknownSync(IdTokenSchema)(await answer.text()).value;
}

async function main(): Promise<void> {
  const [distDirectory, expoConfigPath] = process.argv.slice(2);

  if (distDirectory === undefined || expoConfigPath === undefined) {
    throw new Error("Usage: ota-publish.ts <dist directory> <public expo config JSON>");
  }

  const runtimeVersion = requiredEnv("OTA_RUNTIME_VERSION");

  const update = buildUpdate({
    distDirectory,
    runtimeVersion,
    expoClient: Schema.decodeUnknownSync(ExpoClientSchema)(readFileSync(expoConfigPath, "utf8")),
  });

  await publishUpdate(
    {
      fetch: (request) => fetch(request),
      idToken: actionsIdToken,
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      log: (line) => console.log(line),
    },
    {
      update,
      channel: requiredEnv("OTA_CHANNEL"),
      runtimeVersion,
      privateKey: requiredEnv("IOS_OTA_SIGNING_PRIVATE_KEY"),
      certificate: readFileSync(CERTIFICATE_PATH, "utf8"),
    },
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((cause: unknown) => {
    console.error(cause instanceof Error ? cause.message : cause);
    process.exitCode = 1;
  });
}
