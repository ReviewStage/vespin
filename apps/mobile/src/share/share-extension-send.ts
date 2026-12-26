import { shareSignInToken } from "@repo/credentials/vault-tokens";
import type { ShareChat } from "@repo/features/ios-share-chats";
import {
  reactShare,
  type ShareSent,
  type ShareService,
  sendShare,
} from "@repo/features/ios-share-extension";
import {
  readShareChat,
  readShareDestinations,
  readShareLinkStanding,
  readShareThread,
  type ShareDestinationsRead,
  type ShareReader,
} from "@repo/features/ios-share-live";
import type { ShareOpenThread } from "@repo/features/ios-share-page-model";
import type { ShareSend } from "@repo/features/ios-share-send";
import type { ShareDestination } from "@repo/features/ios-share-wire";
import type { LinkStanding } from "@repo/features/link-standing-model";
import type {
  ManagerChatReactionPress,
  ManagerChatThreadView,
} from "@repo/features/manager-chat-live";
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

function renewedToken(origin: string): Effect.Effect<string | undefined> {
  return Effect.flatMap(heldText(shareExtensionModule.accountTokens()), (vaultText) =>
    shareSignInToken({
      keptToken: undefined,
      vaultText,
      keepRenewed: ({ vaultText: tokens, accessToken, expiresAt }) =>
        Effect.ignore(
          Effect.tryPromise(() => shareExtensionModule.keepRenewed(tokens, accessToken, expiresAt)),
        ),
      accountBaseUrl: `${origin}${ACCOUNT_PATH}`,
    }),
  );
}

export function extensionToken(
  origin: string,
  keptRead: Promise<string | null>,
): Promise<string | undefined> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const keptToken = yield* heldText(keptRead);

      if (keptToken !== undefined) return keptToken;
      yield* Effect.promise(() => shareExtensionModule.renewalBegan());

      return yield* Effect.ensuring(
        renewedToken(origin),
        Effect.promise(() => shareExtensionModule.renewalEnded()),
      );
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

export function destinationsFromExtension(
  workspaceId: string,
  reader: ShareReader,
): Promise<ShareDestinationsRead | undefined> {
  return Effect.runPromise(
    readShareDestinations(workspaceId, reader).pipe(Effect.provide(FetchHttpClient.layer)),
  );
}

export function chatFromExtension(
  place: Pick<ShareDestination, "id" | "kind">,
  reader: ShareReader,
): Promise<ShareChat | undefined> {
  return Effect.runPromise(
    readShareChat(place, reader).pipe(Effect.provide(FetchHttpClient.layer)),
  );
}

export function threadFromExtension(
  thread: ShareOpenThread,
  reader: ShareReader,
): Promise<ManagerChatThreadView | undefined> {
  return Effect.runPromise(
    readShareThread(thread, reader).pipe(Effect.provide(FetchHttpClient.layer)),
  );
}

export function linkStandingFromExtension(
  workspaceId: string,
  address: string,
  reader: ShareReader,
): Promise<LinkStanding | undefined> {
  return Effect.runPromise(
    readShareLinkStanding(workspaceId, address, reader).pipe(Effect.provide(FetchHttpClient.layer)),
  );
}
