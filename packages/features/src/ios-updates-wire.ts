import { Schema } from "effect";

export const IOS_UPDATES = {
  MANIFEST_PATH: "/api/ios/updates/manifest",
  ASSETS_PATH: "/api/ios/updates/assets",
  PREPARE_PATH: "/api/ios/updates/publish/prepare",
  COMMIT_PATH: "/api/ios/updates/publish/commit",
  PLATFORM: "ios",
  PROTOCOL_VERSION: "1",
  NO_UPDATE_AVAILABLE_DIRECTIVE: '{"type":"noUpdateAvailable"}',
  MAX_ASSETS: 2000,
  MAX_ASSET_BYTES: 64 * 1024 * 1024,
  MAX_MANIFEST_CHARS: 512 * 1024,
  MAX_SIGNATURE_CHARS: 2048,
} as const;

export const IOS_UPDATE_CHANNEL = { TESTFLIGHT: "testflight" } as const;

export type IosUpdateChannel = (typeof IOS_UPDATE_CHANNEL)[keyof typeof IOS_UPDATE_CHANNEL];

export const IOS_UPDATE_HEADER = {
  PROTOCOL_VERSION: "expo-protocol-version",
  PLATFORM: "expo-platform",
  RUNTIME_VERSION: "expo-runtime-version",
  CHANNEL_NAME: "expo-channel-name",
  CURRENT_UPDATE_ID: "expo-current-update-id",
  EXPECT_SIGNATURE: "expo-expect-signature",
  SIGNATURE: "expo-signature",
  SFV_VERSION: "expo-sfv-version",
} as const;

export const IOS_UPDATES_PUBLISHER = {
  OIDC_ISSUER: "https://token.actions.githubusercontent.com",
  OIDC_KEYS_URL: "https://token.actions.githubusercontent.com/.well-known/jwks",
  OIDC_AUDIENCE: "https://vespin.dev/api/ios/updates",
  REPOSITORY: "ReviewStage/vespin",
  REF: "refs/heads/main",
  JOB_WORKFLOW_REF: "ReviewStage/vespin/.github/workflows/ios-ota.yml@refs/heads/main",
} as const;

const ASSET_HASH_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

const RUNTIME_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,128}$/u;

const UPDATE_ID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/u;

const CONTENT_TYPE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/iu;

const SIGNATURE_PATTERN = /^[\x20-\x7e]+$/u;

export function isIosUpdateAssetHash(value: string): boolean {
  return ASSET_HASH_PATTERN.test(value);
}

export function isIosRuntimeVersion(value: string): boolean {
  return RUNTIME_VERSION_PATTERN.test(value);
}

export function isIosUpdateChannel(value: string): value is IosUpdateChannel {
  return Object.values<string>(IOS_UPDATE_CHANNEL).includes(value);
}

export function iosUpdateAssetPath(hash: string): string {
  return `${IOS_UPDATES.ASSETS_PATH}/${hash}`;
}

const iosUpdateAssetHashSchema = Schema.String.check(Schema.isPattern(ASSET_HASH_PATTERN));

const iosRuntimeVersionSchema = Schema.String.check(Schema.isPattern(RUNTIME_VERSION_PATTERN));

const contentTypeSchema = Schema.String.check(
  Schema.isMaxLength(255),
  Schema.isPattern(CONTENT_TYPE_PATTERN),
);

const signatureSchema = Schema.String.check(
  Schema.isMaxLength(IOS_UPDATES.MAX_SIGNATURE_CHARS),
  Schema.isPattern(SIGNATURE_PATTERN),
);

const keySchema = Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(255));

const fileExtensionSchema = Schema.String.check(Schema.isPattern(/^\.[A-Za-z0-9]{1,16}$/u));

export const iosUpdatePrepareRequestSchema = Schema.Struct({
  assets: Schema.Array(
    Schema.Struct({
      hash: iosUpdateAssetHashSchema,
      contentType: contentTypeSchema,
      size: Schema.Int.check(
        Schema.isBetween({ minimum: 1, maximum: IOS_UPDATES.MAX_ASSET_BYTES }),
      ),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(IOS_UPDATES.MAX_ASSETS)),
});

export type IosUpdatePrepareRequest = typeof iosUpdatePrepareRequestSchema.Type;

export const iosUpdatePrepareAnswerSchema = Schema.Struct({
  uploads: Schema.Array(
    Schema.Struct({
      hash: Schema.String,
      url: Schema.String,
      headers: Schema.Record(Schema.String, Schema.String),
    }),
  ),
});

export type IosUpdatePrepareAnswer = typeof iosUpdatePrepareAnswerSchema.Type;

export const iosUpdateCommitRequestSchema = Schema.Struct({
  channel: Schema.String,
  runtimeVersion: iosRuntimeVersionSchema,
  manifest: Schema.String.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(IOS_UPDATES.MAX_MANIFEST_CHARS),
  ),
  manifestSignature: Schema.optionalKey(signatureSchema),
  directiveSignature: Schema.optionalKey(signatureSchema),
});

export type IosUpdateCommitRequest = typeof iosUpdateCommitRequestSchema.Type;

export const iosUpdateCommitAnswerSchema = Schema.Struct({
  id: Schema.String,
  channel: Schema.String,
  runtimeVersion: Schema.String,
});

export type IosUpdateCommitAnswer = typeof iosUpdateCommitAnswerSchema.Type;

const manifestAssetSchema = Schema.Struct({
  hash: iosUpdateAssetHashSchema,
  key: keySchema,
  contentType: contentTypeSchema,
  fileExtension: Schema.optionalKey(fileExtensionSchema),
  url: Schema.String,
});

export type IosUpdateManifestAsset = typeof manifestAssetSchema.Type;

export const iosUpdateManifestSchema = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(UPDATE_ID_PATTERN)),
  createdAt: Schema.String.check(Schema.isNonEmpty()),
  runtimeVersion: iosRuntimeVersionSchema,
  launchAsset: manifestAssetSchema,
  assets: Schema.Array(manifestAssetSchema).check(Schema.isMaxLength(IOS_UPDATES.MAX_ASSETS)),
  metadata: Schema.Record(Schema.String, Schema.String),
});

export type IosUpdateManifest = typeof iosUpdateManifestSchema.Type;
