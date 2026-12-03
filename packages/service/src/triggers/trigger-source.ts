import { createHmac, timingSafeEqual } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import type { IntegrationTriggerFilters } from "@repo/features/automation-wire";
import type {
  IntegrationTriggerFilter,
  TriggerEvent,
  TriggerProvider,
} from "@repo/features/trigger-catalog";
import type { UnparsedWireValue } from "@repo/wire";
import { Duration, type Effect, type Option, Redacted } from "effect";

/**
 * trigger-source.ts -- what one integration's deliveries are to the trigger ingress: how a delivery is verified, which workspace it is for, and the events it is read as.
 *
 * A provider whose events may fire an automation (`trigger-catalog.ts`) is a
 * trigger source: a module that confirms a delivery came from the provider
 * before anything of it is read, handles the deliveries about its own
 * installation (an uninstall), names the workspace the installation stands
 * for, and reads the delivery as the catalog's events, each with the
 * subject it is about, the fields its trigger's filters read, and a short
 * summary the run hands its agent. A delivery it does not know is read as
 * no event, so a provider adding a resource fires nothing until a source
 * reads it. The ingress (`trigger-ingress-app.ts`) is the same for every
 * source; a provider added later is a source here and a row in the catalog.
 */

/** What a source's verification of a delivery came to. */
export const TRIGGER_VERIFICATION = {
  /** The delivery is the provider's own, signed under the secret this deployment holds. */
  VALID: "valid",
  /** The signature is missing, malformed, or does not hold. */
  INVALID: "invalid",
  /** This deployment holds no secret for the provider, so nothing it is sent can be trusted. */
  UNCONFIGURED: "unconfigured",
} as const;

type TriggerVerification = (typeof TRIGGER_VERIFICATION)[keyof typeof TRIGGER_VERIFICATION];

/** A delivery's request as a source reads it: its headers, every name lower case. */
export interface TriggerRequest {
  readonly headers: Readonly<Record<string, string | undefined>>;
}

/** A verified delivery: its headers, its bytes as they came, and its body read as JSON. */
export interface TriggerDelivery extends TriggerRequest {
  readonly body: Uint8Array;
  readonly payload: UnparsedWireValue;
}

/** What an event is about, by the provider's own id, which its run's history names. */
interface TriggerSubject {
  readonly id: string;
  readonly title?: string;
  readonly url?: string;
}

/** The values of one event a trigger's filters read, by filter field; a field the event does not carry is absent. */
export type TriggerAttributes = Readonly<
  Partial<Record<IntegrationTriggerFilter, readonly string[]>>
>;

/** One delivery read as one of the catalog's events. */
export interface NormalizedEvent {
  readonly event: TriggerEvent;
  /** The key the run is recorded under, the same on the provider's redelivery. */
  readonly dedupeKey: string;
  readonly subject: TriggerSubject;
  readonly attributes: TriggerAttributes;
  /** What the run's agent is told of the event, as text the provider's users chose: bounded, and fenced as data where it is handed on. */
  readonly summary: string;
}

/** One integration's deliveries as the ingress reads them. */
export interface TriggerSource<R> {
  readonly provider: TriggerProvider;
  /** The path the provider delivers to under the deployment's origin. */
  readonly path: `/api/${string}`;
  /** Whether the delivery is the provider's own, over the body's own bytes; read before anything of it is. */
  readonly verify: (
    request: TriggerRequest,
    body: Uint8Array,
  ) => Effect.Effect<TriggerVerification, never, R>;
  /** A delivery about the source's own installation, handled here; true where it was one, so it is read as no event. */
  readonly lifecycle?: (
    delivery: TriggerDelivery,
  ) => Effect.Effect<boolean, TaskStoreFailure, DatabaseServices>;
  /** The workspace whose installation the delivery came through; nothing for one unknown or uninstalled. */
  readonly workspaceOf: (
    delivery: TriggerDelivery,
  ) => Effect.Effect<Option.Option<string>, TaskStoreFailure, DatabaseServices>;
  /** The catalog's events the delivery is; none for a delivery the source does not read. */
  readonly normalize: (delivery: TriggerDelivery) => readonly NormalizedEvent[];
}

/** The most a summary spells, in UTF-8 bytes. */
const SUMMARY_MAX_BYTES = 4096;

/** What a summary cut to its bound ends with. */
const SUMMARY_CUT = "\n…";

/**
 * A signature made over a timestamp ahead of the body: where the request
 * carries the timestamp, the instant it names, what the provider signs ahead
 * of the body under it, and how far that instant may stand from our clock
 * either way.
 */
interface HmacTimestamp {
  /** The timestamp as the request spells it; nothing where it carries none. */
  readonly read: (request: TriggerRequest) => string | undefined;
  /** The instant the timestamp names, in epoch milliseconds; nothing where it is malformed. */
  readonly instant: (spelled: string) => number | undefined;
  /** What the provider signs ahead of the body. */
  readonly signedAhead: (spelled: string) => string;
  readonly tolerance: Duration.Duration;
}

/**
 * How an HMAC signature header is spelled: its name, its encoding, what it
 * leads with before the digest, the digests it offers where it carries
 * several parts, and the timestamp signed with the body where there is one.
 */
export interface HmacSignature {
  readonly header: string;
  readonly encoding: "hex" | "base64";
  readonly prefix?: string;
  /** The digests a header of several parts offers, any one of which may hold; the prefix is not read where this is given. */
  readonly digests?: (header: string) => readonly string[];
  readonly timestamp?: HmacTimestamp;
}

const ENCODED_DIGEST = {
  hex: /^[0-9a-f]+$/iu,
  base64: /^[A-Za-z0-9+/]+={0,2}$/u,
} as const;

/** The digests the header offers: after its prefix, or as the signature's own reader splits them. */
function offeredDigests(signature: HmacSignature, header: string): readonly string[] {
  if (signature.digests !== undefined) return signature.digests(header);
  const prefix = signature.prefix ?? "";

  return header.startsWith(prefix) ? [header.slice(prefix.length)] : [];
}

/**
 * A digest's bytes, where it is spelled whole in its encoding. Note that
 * we decode and spell it again, because `Buffer.from` drops what it cannot
 * read (an odd last hex digit, a base64 tail) rather than refusing it.
 */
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

/** What is signed ahead of the body: nothing for a signature with no timestamp, and no answer for a timestamp missing, malformed, non-finite, or stale, or a clock reading missing or non-finite. */
function signedAheadOf(
  timestamp: HmacTimestamp | undefined,
  request: TriggerRequest,
  nowMillis: number | undefined,
): string | undefined {
  if (timestamp === undefined) return "";
  const spelled = timestamp.read(request);

  // Note that a NaN on either side would make every comparison false, so the window would never refuse.
  if (spelled === undefined || nowMillis === undefined || !Number.isFinite(nowMillis)) {
    return undefined;
  }

  const instant = timestamp.instant(spelled);

  if (instant === undefined || !Number.isFinite(instant)) return undefined;

  if (Math.abs(nowMillis - instant) > Duration.toMillis(timestamp.tolerance)) return undefined;

  return timestamp.signedAhead(spelled);
}

/**
 * A verifier of an HMAC-SHA256 signature over the body's own bytes, and the
 * timestamp ahead of them where the signature has one, under the secret
 * given, compared in constant time. It fails closed: a missing or malformed
 * header, a digest of the wrong length or not spelled whole, a blank
 * secret, and a timestamp missing, malformed, non-finite, stale, or checked
 * with no finite clock reading are each refused rather than read leniently. A header of
 * several digests holds where any one of them does.
 */
export function hmacVerifier(signature: HmacSignature) {
  const name = signature.header.toLowerCase();

  return (
    request: TriggerRequest,
    body: Uint8Array,
    secret: Redacted.Redacted,
    nowMillis?: number,
  ): boolean => {
    const header = request.headers[name]?.trim();

    if (header === undefined) return false;
    const signed = signedAheadOf(signature.timestamp, request, nowMillis);

    if (signed === undefined) return false;
    // The secret is revealed here alone, into the HMAC the compare reads.
    const key = Redacted.value(secret);

    if (key.trim().length === 0) return false;
    const wanted = createHmac("sha256", key).update(signed).update(body).digest();

    return offeredDigests(signature, header).some((encoded) => {
      const offered = decodedDigest(encoded, signature.encoding);

      return offered?.length === wanted.length && timingSafeEqual(offered, wanted);
    });
  };
}

/** The lines joined, cut on a character to fit the summary's bound in UTF-8 bytes. */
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

/** One side of a filter, lower case. */
function valuesOf(values: readonly string[] | undefined): readonly string[] {
  return (values ?? []).map((each) => each.toLowerCase());
}

/**
 * Whether an event's attributes pass a trigger's filters: within a field any
 * value named matches, across fields every field named must, case aside,
 * and an empty or absent field keeps nothing out. An event that does not
 * carry a field a filter names does not pass it.
 */
export function integrationFiltersMatch(
  filters: IntegrationTriggerFilters | undefined,
  attributes: TriggerAttributes,
): boolean {
  if (filters === undefined) return true;

  return Object.entries(filters).every(([field, named]) => {
    const wanted = valuesOf(named);

    if (wanted.length === 0) return true;
    // SAFETY: the filters' keys are the catalog's filter fields, which the schema holds them to.
    const carried = valuesOf(attributes[field as IntegrationTriggerFilter]);

    return carried.some((value) => wanted.includes(value));
  });
}
