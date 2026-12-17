import { shareSignInToken } from "@repo/credentials/vault-tokens";
import {
  reactShare,
  type ShareSent,
  type ShareService,
  sendShare,
} from "@repo/features/ios-share-extension";
import type { ShareSend } from "@repo/features/ios-share-send";
import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import { Effect } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { shareExtensionModule } from "./share-extension-module.js";

const ACCOUNT_PATH = "/api/auth";

function heldText(read: Promise<string | null>): Effect.Effect<string | undefined> {
  return Effect.map(
    Effect.orElseSucceed(
      Effect.tryPromise(() => read),
      () => null,
    ),
    (text) => text ?? undefined,
  );
}

export function extensionToken(
  origin: string,
  keptRead: Promise<string | null>,
): Promise<string | undefined> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const keptToken = yield* heldText(keptRead);

      const vaultText =
        keptToken === undefined ? yield* heldText(shareExtensionModule.accountTokens()) : undefined;

      return yield* shareSignInToken({
        keptToken,
        vaultText,
        keepRenewed: ({ vaultText: tokens, accessToken, expiresAt }) =>
          Effect.ignore(
            Effect.tryPromise(() =>
              shareExtensionModule.keepRenewed(tokens, accessToken, expiresAt),
            ),
          ),
        accountBaseUrl: `${origin}${ACCOUNT_PATH}`,
      });
    }),
  );
}

export function sendFromExtension(
  send: ShareSend,
  token: string | undefined,
  service: ShareService,
): Promise<ShareSent> {
  return Effect.runPromise(
    sendShare(send, token, service).pipe(Effect.provide(FetchHttpClient.layer)),
  );
}

export function reactFromExtension(
  agentId: string,
  press: ManagerChatReactionPress,
  token: string | undefined,
  service: ShareService,
): Promise<boolean> {
  return Effect.runPromise(
    reactShare(agentId, press, token, service).pipe(Effect.provide(FetchHttpClient.layer)),
  );
}
