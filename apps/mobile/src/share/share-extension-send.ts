import { type ShareSent, type ShareService, sendShare } from "@repo/features/ios-share-extension";
import type { ShareSend } from "@repo/features/ios-share-send";
import { Effect } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

export function sendFromExtension(
  send: ShareSend,
  token: string | undefined,
  service: ShareService,
): Promise<ShareSent> {
  return Effect.runPromise(
    sendShare(send, token, service).pipe(Effect.provide(FetchHttpClient.layer)),
  );
}
