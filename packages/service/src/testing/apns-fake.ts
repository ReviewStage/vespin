import type { DatabaseServices } from "@repo/database/core/query";
import { Effect, Layer, Predicate } from "effect";
import {
  APNS_DELIVERY,
  type ApnsDelivery,
  type ApnsNotification,
  ApnsSender,
} from "../push/apns.js";

export interface RecordingApnsSender {
  readonly layer: Layer.Layer<ApnsSender>;
  readonly sent: ApnsNotification[];
}

export function recordingApnsSender(
  delivery:
    | ApnsDelivery
    | ((
        notification: ApnsNotification,
      ) =>
        | ApnsDelivery
        | Effect.Effect<ApnsDelivery, never, DatabaseServices>) = APNS_DELIVERY.DELIVERED,
): RecordingApnsSender {
  const sent: ApnsNotification[] = [];

  const layer = Layer.succeed(ApnsSender, {
    send: (notification) => {
      sent.push(notification);

      if (!Predicate.isFunction(delivery)) return Effect.succeed(delivery);
      const answered = delivery(notification);

      return Effect.isEffect(answered) ? answered : Effect.succeed(answered);
    },
  });

  return { layer, sent };
}
