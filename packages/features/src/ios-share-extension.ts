import { Effect } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { fixedBearer } from "./account-call.js";
import { HostedAgentClient } from "./agent-client.js";
import { type ClientIdentity, clientNamedOnService } from "./client-identity.js";
import { fileMarker, fileMarkers, pictureName } from "./file-marker.js";
import { SHARE_SEND_KIND, type ShareSend } from "./ios-share-send.js";
import { mentionMarkdownLink } from "./link-grammar.js";
import type { ManagerChatReactionPress } from "./manager-chat-live.js";
import { PRODUCT_NAME } from "./product-name.js";

export interface SharedRead {
  readonly texts: readonly string[];
  readonly links: readonly string[];
  readonly title: string | undefined;
  readonly pictures: readonly string[];
}

export interface SharedPicture {
  readonly name: string;
  readonly file: string;
}

export interface SharedField {
  readonly words: string;
  readonly pictures: readonly SharedPicture[];
}

function distinct(values: readonly string[]): readonly string[] {
  return [...new Set(values.map((value) => value.trim()))].filter((value) => value !== "");
}

function linkLabel(link: string, title: string | undefined): string {
  const named = title?.trim() ?? "";

  if (named !== "") return named;

  return URL.canParse(link) ? new URL(link).host : link;
}

export function sharedField(shared: SharedRead): SharedField {
  const texts = distinct(shared.texts);
  const link = distinct(shared.links).find((each) => !texts.some((text) => text.includes(each)));

  const pictures = shared.pictures.map((file, index) => ({ name: pictureName(index + 1), file }));

  const words = [
    ...texts,
    ...(link === undefined ? [] : [mentionMarkdownLink(linkLabel(link, shared.title), link)]),
    ...(pictures.length === 0 ? [] : [pictures.map(({ name }) => fileMarker(name)).join(" ")]),
  ].join("\n\n");

  return { words: words === "" ? "" : `${words} `, pictures };
}

export function sharedPicturesIn(
  words: string,
  pictures: readonly SharedPicture[],
): readonly SharedPicture[] {
  const named = new Set(fileMarkers(words).map((marker) => marker.name));

  return pictures.filter(({ name }) => named.has(name));
}

export function keptShare(words: string, pictures: readonly SharedPicture[]): SharedField {
  const kept = sharedPicturesIn(words, pictures);
  const renamed = new Map(kept.map(({ name }, index) => [name, pictureName(index + 1)]));
  let prompt = "";
  let at = 0;

  for (const marker of fileMarkers(words)) {
    const name = renamed.get(marker.name);

    if (name === undefined) continue;
    prompt += `${words.slice(at, marker.start)}${fileMarker(name)}`;
    at = marker.end;
  }

  return {
    words: `${prompt}${words.slice(at)}`,
    pictures: kept.map(({ name, file }) => ({ name: renamed.get(name) ?? name, file })),
  };
}

export interface ShareService {
  readonly origin: string;
  readonly client: ClientIdentity;
}

export interface ShareSent {
  readonly went: boolean;
  readonly noToken: boolean;
}

function sent(
  send: ShareSend,
  agents: HostedAgentClient,
): Effect.Effect<boolean, never, HttpClient.HttpClient> {
  switch (send.kind) {
    case SHARE_SEND_KIND.MANAGER_CHAT: {
      const { agentId, ...request } = send.params;

      return Effect.map(agents.chatSend(agentId, request), (answer) => !("failure" in answer));
    }

    case SHARE_SEND_KIND.AGENT_MESSAGE: {
      const { agentId, pictures: _pictures, steers: _steers, ...request } = send.params;

      return Effect.map(agents.message(agentId, request), (answer) => !("failure" in answer));
    }

    case SHARE_SEND_KIND.THREAD_REPLY: {
      const { itemId, ...request } = send.params;

      return Effect.map(agents.messageInbox(itemId, request), (answer) => !("failure" in answer));
    }
  }
}

export function onShareService<Answer>(
  token: string,
  service: ShareService,
  ask: (agents: HostedAgentClient) => Effect.Effect<Answer, never, HttpClient.HttpClient>,
): Effect.Effect<Answer, never, HttpClient.HttpClient> {
  const agents = new HostedAgentClient({
    serviceBaseUrl: service.origin,
    credential: fixedBearer(token),
  });

  return Effect.flatMap(HttpClient.HttpClient, (http) =>
    ask(agents).pipe(
      Effect.provideService(
        HttpClient.HttpClient,
        clientNamedOnService(http, service.client, service.origin),
      ),
    ),
  );
}

export function sendShare(
  send: ShareSend,
  token: string | undefined,
  service: ShareService,
): Effect.Effect<ShareSent, never, HttpClient.HttpClient> {
  if (token === undefined) return Effect.succeed({ went: false, noToken: true });

  return Effect.map(
    onShareService(token, service, (agents) => sent(send, agents)),
    (went) => ({ went, noToken: false }),
  );
}

export function reactShare(
  agentId: string,
  { messageId, kind, reacted }: ManagerChatReactionPress,
  token: string | undefined,
  service: ShareService,
): Effect.Effect<boolean, never, HttpClient.HttpClient> {
  if (token === undefined) return Effect.succeed(false);

  return Effect.map(
    onShareService(token, service, (agents) =>
      agents.chatReact(agentId, messageId, { kind, reacted }),
    ),
    (answer) => !("failure" in answer),
  );
}

export const SHARE_EXTENSION_WORDS = {
  SIGNED_OUT: `Open ${PRODUCT_NAME} and sign in to share from here.`,
  LEFT_OUT: "Some pictures couldn't be attached.",
  NOT_KEPT: `It didn't go, and it couldn't be saved for ${PRODUCT_NAME}. Try again.`,
  RENEW_SIGN_IN: `Open ${PRODUCT_NAME} to renew its sign-in, then send this from there.`,
  KEPT: `It didn't go. Open ${PRODUCT_NAME} to send it from there.`,
} as const;

export function shareKeptNote({ noToken }: ShareSent): string {
  return noToken ? SHARE_EXTENSION_WORDS.RENEW_SIGN_IN : SHARE_EXTENSION_WORDS.KEPT;
}
