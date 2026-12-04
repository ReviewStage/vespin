import { Effect } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { fixedBearer } from "./account-call.js";
import { HostedAgentClient } from "./agent-client.js";
import { type ClientIdentity, clientNamedOnService } from "./client-identity.js";
import { fileMarker, fileMarkers, pictureName } from "./file-marker.js";
import { PUSH_KIND } from "./inbox-push-wire.js";
import { SHARE_SEND_KIND, type ShareSend, type ShareSendTo } from "./ios-share-send.js";
import { mentionMarkdownLink } from "./link-grammar.js";
import { PRODUCT_NAME } from "./product-name.js";
import { HostedTaskClient, type TaskStarted } from "./task-client.js";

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
  readonly failed: readonly string[];
  readonly started: TaskStarted | undefined;
}

interface PlaceSent {
  readonly to: string;
  readonly went: boolean;
  readonly started?: TaskStarted;
}

function placeSent(
  { to, send }: ShareSendTo,
  agents: HostedAgentClient,
  tasks: HostedTaskClient,
): Effect.Effect<PlaceSent, never, HttpClient.HttpClient> {
  switch (send.kind) {
    case SHARE_SEND_KIND.MANAGER_CHAT: {
      const { agentId, ...request } = send.params;

      return Effect.map(agents.chatSend(agentId, request), (answer) => ({
        to,
        went: !("failure" in answer),
      }));
    }

    case SHARE_SEND_KIND.AGENT_MESSAGE: {
      const { agentId, pictures: _pictures, steers: _steers, ...request } = send.params;

      return Effect.map(agents.message(agentId, request), (answer) => ({
        to,
        went: !("failure" in answer),
      }));
    }

    case SHARE_SEND_KIND.THREAD_REPLY: {
      const { itemId, ...request } = send.params;

      return Effect.map(agents.messageInbox(itemId, request), (answer) => ({
        to,
        went: !("failure" in answer),
      }));
    }

    case SHARE_SEND_KIND.TASK_AGENT: {
      const { taskId, ...request } = send.params;

      if (taskId === undefined) return Effect.succeed({ to, went: false });

      return Effect.map(agents.start(taskId, request), (answer) => ({
        to,
        went: !("failure" in answer),
      }));
    }

    case SHARE_SEND_KIND.NEW_TASK:
      return Effect.map(newTaskSent(send, tasks), (started) => ({
        to,
        went:
          started !== undefined && (started.agent === undefined || !("failure" in started.agent)),
        ...(started === undefined ? undefined : { started }),
      }));
  }
}

function newTaskSent(
  send: Extract<ShareSend, { readonly kind: typeof SHARE_SEND_KIND.NEW_TASK }>,
  tasks: HostedTaskClient,
): Effect.Effect<TaskStarted | undefined, never, HttpClient.HttpClient> {
  const { quiet: _quiet, ...request } = send.params;

  return Effect.map(tasks.create(request), (result) => (result.ok ? result.answer : undefined));
}

export function sendShare(
  sends: readonly ShareSendTo[],
  token: string | undefined,
  service: ShareService,
): Effect.Effect<ShareSent, never, HttpClient.HttpClient> {
  if (token === undefined) {
    return Effect.succeed({ failed: sends.map(({ to }) => to), started: undefined });
  }

  const target = { serviceBaseUrl: service.origin, credential: fixedBearer(token) };
  const agents = new HostedAgentClient(target);
  const tasks = new HostedTaskClient(target);

  return Effect.gen(function* () {
    const http = clientNamedOnService(yield* HttpClient.HttpClient, service.client, service.origin);

    const sent = yield* Effect.forEach(sends, (each) => placeSent(each, agents, tasks), {
      concurrency: "unbounded",
    }).pipe(Effect.provideService(HttpClient.HttpClient, http));

    return {
      failed: sent.filter(({ went }) => !went).map(({ to }) => to),
      started: sent.find((each) => each.started !== undefined)?.started,
    };
  });
}

export const SHARE_EXTENSION_WORDS = {
  SIGNED_OUT: `Open ${PRODUCT_NAME} and sign in to share from here.`,
  LEFT_OUT: "Some pictures couldn't be attached.",
  NOT_KEPT: `It didn't go, and it couldn't be saved for ${PRODUCT_NAME}. Try again.`,
  kept: (count: number) =>
    count === 1
      ? `It didn't go to one place. Open ${PRODUCT_NAME} to send it from there.`
      : `It didn't go to ${count} places. Open ${PRODUCT_NAME} to send it from there.`,
} as const;

const SHARE_NOTICE_WORDS = {
  TITLE: "Task started",
  AGENT: `Tap to open its agent in ${PRODUCT_NAME}.`,
  TASK: `Its agent didn't start. Tap to open the task in ${PRODUCT_NAME}.`,
} as const;

export interface ShareStartedNotice {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly payload: {
    readonly kind: typeof PUSH_KIND.SHARE_STARTED;
    readonly taskId: string;
    readonly agentId?: string;
  };
}

export function shareStartedNotice(started: TaskStarted): ShareStartedNotice {
  const taskId = started.task.id;

  const agent =
    started.agent !== undefined && "agent" in started.agent ? started.agent.agent : undefined;

  return {
    id: taskId,
    title: SHARE_NOTICE_WORDS.TITLE,
    body: agent === undefined ? SHARE_NOTICE_WORDS.TASK : SHARE_NOTICE_WORDS.AGENT,
    payload: {
      kind: PUSH_KIND.SHARE_STARTED,
      taskId,
      ...(agent === undefined ? undefined : { agentId: agent.id }),
    },
  };
}
