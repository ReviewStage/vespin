import { createHmac, timingSafeEqual } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import type { IntegrationTriggerFilters } from "@repo/features/automation-wire";
import type {
  IntegrationTriggerFilter,
  TriggerEvent,
  TriggerProvider,
} from "@repo/features/trigger-catalog";
import { EXCESS_KEYS, type UnparsedWireValue, Viewer } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Duration, type Effect, type Option, Redacted, type Schema } from "effect";
import type { HostedRefusal } from "../http/http-effect.js";
import type { WebhookProvider } from "../intake/webhook-metrics.js";

export interface WebhookRequest {
  readonly headers: Readonly<Record<string, string | undefined>>;
}

export interface WebhookDelivery extends WebhookRequest {
  readonly viewer: Viewer;
  readonly id: string;
  readonly payload: UnparsedWireValue;
}

interface TriggerSubject {
  readonly id: string;
  readonly title?: string;
  readonly url?: string;
}

export type TriggerAttributes = Readonly<
  Partial<Record<IntegrationTriggerFilter, readonly string[]>>
>;

export interface NormalizedEvent {
  readonly event: TriggerEvent;
  readonly dedupeKey: string;
  readonly subject: TriggerSubject;
  readonly attributes: TriggerAttributes;
  readonly summary: string;
}

export interface TriggerSource<R> {
  readonly provider: TriggerProvider;
  readonly path: `/api/${string}`;
  readonly acceptedStatus?: number;
  readonly signature: HmacSignature;
  readonly secret: Effect.Effect<Option.Option<Redacted.Redacted>, never, R>;
  readonly parse?: (
    request: WebhookRequest,
    body: Uint8Array,
  ) => Effect.Effect<UnparsedWireValue, HostedRefusal>;
  readonly deliveryId: (request: WebhookRequest) => string | undefined;
  readonly lifecycle?: (
    delivery: WebhookDelivery,
  ) => Effect.Effect<boolean, TaskStoreFailure, DatabaseServices>;
  readonly workspaceOf: (
    delivery: WebhookDelivery,
  ) => Effect.Effect<Option.Option<string>, TaskStoreFailure, DatabaseServices>;
  readonly normalize: (delivery: WebhookDelivery) => readonly NormalizedEvent[];
}

const SUMMARY_MAX_BYTES = 4096;

const SUMMARY_VALUE_CHARS = 512;

const SUMMARY_CUT = "\n…";

interface HmacTimestamp {
  readonly read: (request: WebhookRequest) => string | undefined;
  readonly instant: (spelled: string) => number | undefined;
  readonly signedAhead: (spelled: string) => string;
  readonly tolerance: Duration.Duration;
}

export interface HmacSignature {
  readonly source: WebhookProvider;
  readonly header: string;
  readonly encoding: "hex" | "base64";
  readonly prefix?: string;
  readonly digests?: (header: string) => readonly string[];
  readonly timestamp?: HmacTimestamp;
}

const ENCODED_DIGEST = {
  hex: /^[0-9a-f]+$/iu,
  base64: /^[A-Za-z0-9+/]+={0,2}$/u,
} as const;

function offeredDigests(signature: HmacSignature, header: string): readonly string[] {
  if (signature.digests !== undefined) return signature.digests(header);
  const prefix = signature.prefix ?? "";

  return header.startsWith(prefix) ? [header.slice(prefix.length)] : [];
}

function decodedDigest(encoded: string, encoding: HmacSignature["encoding"]): Buffer | undefined {
  if (!ENCODED_DIGEST[encoding].test(encoded)) return undefined;
  const decoded = Buffer.from(encoded, encoding);
  const respelled = decoded.toString(encoding);

  const whole =
    encoding === "hex"
      ? respelled === encoded.toLowerCase()
      : respelled.replace(/=+$/u, "") === encoded.replace(/=+$/u, "");

  return whole ? decoded : undefined;
}

function signedAheadOf(
  timestamp: HmacTimestamp | undefined,
  request: WebhookRequest,
  nowMillis: number | undefined,
): string | undefined {
  if (timestamp === undefined) return "";
  const spelled = timestamp.read(request);

  if (spelled === undefined || nowMillis === undefined || !Number.isFinite(nowMillis)) {
    return undefined;
  }

  const instant = timestamp.instant(spelled);

  if (instant === undefined || !Number.isFinite(instant)) return undefined;

  if (Math.abs(nowMillis - instant) > Duration.toMillis(timestamp.tolerance)) return undefined;

  return timestamp.signedAhead(spelled);
}

export function readDelivery<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  payload: UnparsedWireValue,
) {
  return readEither(schema, { excess: EXCESS_KEYS.DROP })(payload);
}

export function hmacVerifier(signature: HmacSignature) {
  const name = signature.header.toLowerCase();
  const viewer = Viewer.cases.Webhook.make({ source: signature.source });

  return (
    request: WebhookRequest,
    body: Uint8Array,
    secret: Redacted.Redacted,
    nowMillis?: number,
  ): Viewer | undefined => {
    const header = request.headers[name]?.trim();

    if (header === undefined) return undefined;
    const signed = signedAheadOf(signature.timestamp, request, nowMillis);

    if (signed === undefined) return undefined;
    const key = Redacted.value(secret);

    if (key.trim().length === 0) return undefined;
    const wanted = createHmac("sha256", key).update(signed).update(body).digest();

    const holds = offeredDigests(signature, header).some((encoded) => {
      const offered = decodedDigest(encoded, signature.encoding);

      return offered?.length === wanted.length && timingSafeEqual(offered, wanted);
    });

    return holds ? viewer : undefined;
  };
}

export function present(value: string | number | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim();

  return text.length === 0 ? undefined : text;
}

export function field(label: string, value: string | number | null | undefined): readonly string[] {
  const text = present(value);

  return text === undefined ? [] : [`${label}: ${text.slice(0, SUMMARY_VALUE_CHARS)}`];
}

export function boundedSummary(lines: readonly string[]): string {
  const joined = lines.join("\n");
  const encoder = new TextEncoder();

  if (encoder.encode(joined).byteLength <= SUMMARY_MAX_BYTES) return joined;
  const budget = SUMMARY_MAX_BYTES - encoder.encode(SUMMARY_CUT).byteLength;
  let spent = 0;
  let end = 0;

  for (const character of joined) {
    spent += encoder.encode(character).byteLength;

    if (spent > budget) break;
    end += character.length;
  }

  return `${joined.slice(0, end)}${SUMMARY_CUT}`;
}

function valuesOf(values: readonly string[] | undefined): readonly string[] {
  return (values ?? []).map((each) => each.toLowerCase());
}

export function integrationFiltersMatch(
  filters: IntegrationTriggerFilters | undefined,
  attributes: TriggerAttributes,
  applied: readonly IntegrationTriggerFilter[],
): boolean {
  if (filters === undefined) return true;

  return applied.every((field) => {
    const wanted = valuesOf(filters[field]);

    if (wanted.length === 0) return true;
    const carried = valuesOf(attributes[field]);

    return carried.some((value) => wanted.includes(value));
  });
}
