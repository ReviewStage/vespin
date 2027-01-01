import type { ClientLink } from "@orpc/client";
import { AGENT_ATTACHMENT_TYPE, base64Bytes } from "@repo/features/agent-wire";
import {
  PRODUCT_ATTACHMENT_KIND,
  PRODUCT_ATTACHMENT_SIZE,
  PRODUCT_COMPRESS_OUTCOME,
  PRODUCT_EVENT,
  PRODUCT_SEND_OUTCOME,
  type ProductAttachmentKind,
  type ProductEvent,
  type ProductEventName,
  type ProductEventPropertiesFor,
  type ProductSendOutcome,
  productAttachmentSize,
  productDrawnMilliseconds,
  productLoadMilliseconds,
  productSessionCountBucket,
} from "@repo/features/analytics";
import {
  ATTACHMENT_REFUSAL_REASON,
  type AttachmentRefusalReason,
} from "@repo/features/attachment-bounds";
import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import { ACT_KIND } from "@repo/host/acts";
import { actRefusalFacts, actRefusalSentence } from "@repo/host/contract";
import { answeredOutcome, untakenOutcome } from "@repo/host/send-outcome";
import { defineMetric, METRIC_KIND, METRIC_UNIT, type SyncTelemetrySink } from "@repo/sync";
import { Array as Arr, Predicate } from "effect";

const ATTACHMENT_METRIC = {
  COMPRESS_DURATION: defineMetric({
    kind: METRIC_KIND.DISTRIBUTION,
    name: "attachment.compress_duration",
    unit: METRIC_UNIT.MILLISECOND,
    attributes: { outcome: Object.values(PRODUCT_COMPRESS_OUTCOME) },
  }),
  UPLOAD_DURATION: defineMetric({
    kind: METRIC_KIND.DISTRIBUTION,
    name: "attachment.upload_duration",
    unit: METRIC_UNIT.MILLISECOND,
    attributes: {
      outcome: Object.values(PRODUCT_SEND_OUTCOME),
      size: Object.values(PRODUCT_ATTACHMENT_SIZE),
      retried: [true, false],
    },
  }),
  REFUSALS: defineMetric({
    kind: METRIC_KIND.COUNTER,
    name: "attachment.refusals",
    attributes: { reason: Object.values(ATTACHMENT_REFUSAL_REASON) },
  }),
};

const ACTS_WITHOUT_OUTBOX: ReadonlySet<string | undefined> = new Set([
  ACT_KIND.TASKS_COMMENT_START,
  ACT_KIND.TASKS_COMMENT_ACT,
]);

interface AttachmentTelemetrySeams {
  readonly capture: (event: ProductEvent) => void;
  readonly metrics: SyncTelemetrySink;
  readonly connected: () => boolean;
  readonly build: { readonly app_build: string } | undefined;
}

interface SentFile {
  readonly mediaType: string;
  readonly data: string;
}

interface Upload {
  readonly key: string | undefined;
  readonly kind: ProductAttachmentKind | undefined;
  readonly bytes: number;
}

function isSentFile(file: unknown): file is SentFile {
  return (
    Predicate.hasProperty(file, "mediaType") &&
    Predicate.isString(file.mediaType) &&
    Predicate.hasProperty(file, "data") &&
    Predicate.isString(file.data)
  );
}

function kindOf({ mediaType }: SentFile): ProductAttachmentKind {
  if (mediaType === AGENT_ATTACHMENT_TYPE.PDF) return PRODUCT_ATTACHMENT_KIND.PDF;

  if (mediaType === AGENT_ATTACHMENT_TYPE.TEXT) return PRODUCT_ATTACHMENT_KIND.TEXT;

  if (isVideoType(mediaType)) return PRODUCT_ATTACHMENT_KIND.VIDEO;

  if (isAudioType(mediaType)) return PRODUCT_ATTACHMENT_KIND.AUDIO;

  return mediaType.startsWith("image/")
    ? PRODUCT_ATTACHMENT_KIND.IMAGE
    : PRODUCT_ATTACHMENT_KIND.OTHER;
}

function uploadOf<Input>(input: Input): Upload | undefined {
  if (!Predicate.isObject(input)) return undefined;
  const nested: readonly unknown[] = Object.values(input);

  for (const carrier of [input, ...nested]) {
    if (!Predicate.hasProperty(carrier, "attachments") || !Arr.isArray(carrier.attachments)) {
      continue;
    }

    const files = carrier.attachments.filter(isSentFile);

    if (files.length === 0) continue;
    const kinds = new Set(files.map(kindOf));

    const key = [
      Predicate.hasProperty(carrier, "clientKey") ? carrier.clientKey : undefined,
      Predicate.hasProperty(carrier, "idempotencyKey") ? carrier.idempotencyKey : undefined,
      Predicate.hasProperty(carrier, "id") ? carrier.id : undefined,
    ].find(Predicate.isString);

    return {
      key,
      kind: kinds.size === 1 ? [...kinds][0] : undefined,
      bytes: files.reduce((sum, { data }) => sum + base64Bytes(data), 0),
    };
  }

  return undefined;
}

function thrownOutcome(cause: unknown): ProductSendOutcome {
  const facts = actRefusalFacts(cause);

  if (facts !== undefined) return untakenOutcome(facts);

  return actRefusalSentence(cause) === undefined
    ? PRODUCT_SEND_OUTCOME.NETWORK
    : PRODUCT_SEND_OUTCOME.REFUSED;
}

export function attachmentTelemetryOver({
  capture,
  metrics,
  connected,
  build,
}: AttachmentTelemetrySeams) {
  const unsentTries = new Map<string, number>();

  const captured = <Name extends ProductEventName>(
    name: Name,
    properties: ProductEventPropertiesFor<Name>,
  ) => capture({ name, at: Date.now(), properties });

  const compressing = async <Encoded extends { readonly data: string }>(
    compress: () => Promise<Encoded>,
  ): Promise<Encoded> => {
    const startedAt = performance.now();

    const ended = (encoded: Encoded | undefined) => {
      const ms = productDrawnMilliseconds(performance.now() - startedAt);

      const outcome =
        encoded === undefined ? PRODUCT_COMPRESS_OUTCOME.FAILED : PRODUCT_COMPRESS_OUTCOME.DONE;

      captured(PRODUCT_EVENT.ATTACHMENT_COMPRESS, {
        compress_outcome: outcome,
        compress_ms: ms,
        ...(encoded === undefined
          ? undefined
          : { size_bucket: productAttachmentSize(base64Bytes(encoded.data)) }),
        ...build,
      });
      metrics.distribution(ATTACHMENT_METRIC.COMPRESS_DURATION, ms, { outcome });
    };

    let encoded: Encoded;

    try {
      encoded = await compress();
    } catch (cause) {
      ended(undefined);
      throw cause;
    }

    ended(encoded);

    return encoded;
  };

  const refused = (reason: AttachmentRefusalReason): void => {
    captured(PRODUCT_EVENT.ATTACHMENT_REFUSE, { refusal_reason: reason, ...build });
    metrics.count(ATTACHMENT_METRIC.REFUSALS, 1, { reason });
  };

  const uploadEnd = ({ key, kind, bytes }: Upload) => {
    const startedAt = performance.now();
    const retries = key === undefined ? 0 : (unsentTries.get(key) ?? 0);

    if (key !== undefined) unsentTries.set(key, retries + 1);

    return (outcome: ProductSendOutcome): void => {
      if (key !== undefined && outcome === PRODUCT_SEND_OUTCOME.OK) unsentTries.delete(key);
      const ms = productLoadMilliseconds(performance.now() - startedAt);
      const size = productAttachmentSize(bytes);

      captured(PRODUCT_EVENT.ATTACHMENT_UPLOAD, {
        upload_outcome: outcome,
        upload_ms: ms,
        size_bucket: size,
        retry_count: productSessionCountBucket(retries),
        ...(kind === undefined ? undefined : { kind }),
        ...build,
      });
      metrics.distribution(ATTACHMENT_METRIC.UPLOAD_DURATION, ms, {
        outcome,
        size,
        retried: retries > 0,
      });
    };
  };

  const watchUploads = <Context extends Record<never, never>>(
    link: ClientLink<Context>,
  ): ClientLink<Context> => ({
    call: (path, input, options) => {
      const upload = uploadOf(input);

      if (upload === undefined) return link.call(path, input, options);
      const ended = uploadEnd(upload);
      const sending = link.call(path, input, options);

      if (!connected() && !ACTS_WITHOUT_OUTBOX.has(path[0])) {
        ended(PRODUCT_SEND_OUTCOME.OFFLINE_QUEUED);

        return sending;
      }

      sending.then(
        (answer) => ended(answeredOutcome(answer)),
        (cause: unknown) => ended(thrownOutcome(cause)),
      );

      return sending;
    },
  });

  return { compressing, refused, watchUploads };
}
