import { randomUUID } from "node:crypto";
import type { SyncListening } from "@repo/database/sync/listener";
import {
  type SyncChange,
  SyncNotificationSchema,
  type SyncTopic,
} from "@repo/database/sync/notification";
import { Effect, Schema, Stream } from "effect";

const decodeNotification = Schema.decodeEffect(SyncNotificationSchema);

const encodeNotification = Schema.encodeEffect(SyncNotificationSchema);

export const changesSent = (listening: SyncListening) =>
  Effect.gen(function* () {
    const beat = randomUUID();
    yield* listening.notify(yield* encodeNotification({ h: beat }));

    const heard = yield* Stream.runCollect(
      Stream.takeWhile(
        Stream.mapEffect(listening.payloads, (payload) => decodeNotification(payload)),
        (notification) => !("h" in notification && notification.h === beat),
      ),
    );

    return Array.from(heard).filter(
      (notification): notification is SyncChange => "t" in notification,
    );
  });

export function wakes(changes: readonly SyncChange[], watched: readonly SyncTopic[]): boolean {
  return changes.some((change) =>
    change.t.some(([kind, id]) =>
      watched.some(([watchedKind, watchedId]) => watchedKind === kind && watchedId === id),
    ),
  );
}
