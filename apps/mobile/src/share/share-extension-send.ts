import { type ShareSent, type ShareService, sendShare } from "@repo/features/ios-share-extension";
import type { ShareSendTo } from "@repo/features/ios-share-send";
import { Effect } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

export function sendFromExtension(
  sends: readonly ShareSendTo[],
  token: string | undefined,
  service: ShareService,
): Promise<ShareSent> {
  return Effect.runPromise(
    sendShare(sends, token, service).pipe(Effect.provide(FetchHttpClient.layer)),
  );
}
