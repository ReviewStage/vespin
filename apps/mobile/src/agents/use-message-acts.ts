import { FORK_WORDS, messageOpening } from "@repo/features/agent-fork-model";
import { messageRefusalWords, NOT_HEARD_BACK } from "@repo/features/agent-refusal-words";
import {
  editsInPlace,
  REWIND_WORDS,
  revertAsk,
  rewindPoints,
  sameRewindPoints,
} from "@repo/features/agent-rewind-model";
import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { RESOLVE } from "@repo/features/inbox-ask-words";
import { INBOX_READ_MARK } from "@repo/features/inbox-list-model";
import { IOS_NEW_AGENT_ROUTE } from "@repo/features/ios-app-links";
import { ACT_KIND } from "@repo/host/acts";
import type { AppTranscript } from "@repo/host/app-state";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import {
  GLYPH,
  type HeldAct,
  type MessageItem,
  saidFileNames,
  saidPicturesByName,
  TRANSCRIPT_ITEM,
  useKept,
} from "@repo/ui-native";
import { MESSAGE_ROLE } from "@repo/wire";
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useOnOwnTab } from "../tab-route.js";
import { useWrite } from "../use-write.js";
import type { AgentComposer } from "./use-agent-composer.js";

type SaidItem = Extract<MessageItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

export interface MessageActs {
  readonly more: (item: MessageItem) => readonly HeldAct[];
  readonly reverting: {
    readonly title: string;
    readonly message: string;
    readonly act: string;
    readonly presented: boolean;
    readonly onAct: () => void;
    readonly onDismiss: () => void;
  };
}

function keptPoints<P extends Parameters<typeof sameRewindPoints>[0]>(held: P, built: P): P {
  return sameRewindPoints(held, built) ? held : built;
}

function keptLines<M>(
  held: ReadonlyMap<string, M>,
  built: ReadonlyMap<string, M>,
): ReadonlyMap<string, M> {
  return held.size === built.size && [...built].every(([id, line]) => held.get(id) === line)
    ? held
    : built;
}

export function useMessageActs(input: {
  readonly agentId: string;
  readonly agent: FollowedAgent | undefined;
  readonly transcript: AppTranscript | undefined;
  readonly readerId: string | undefined;
  readonly composer: Pick<AgentComposer, "editMessage">;
  readonly calling: boolean;
  readonly chatMessages?: ReadonlySet<string> | undefined;
  readonly markUnread?: ((messageId: string, sentAt: number) => void) | undefined;
  readonly resolveOf?: ((messageId: string) => (() => void) | undefined) | undefined;
}): MessageActs {
  const {
    agentId,
    agent,
    transcript,
    readerId,
    composer,
    calling,
    chatMessages,
    markUnread,
    resolveOf,
  } = input;

  const acts = useHostActs();
  const write = useWrite();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const [asked, setAsked] = useState<{ readonly reply: string; readonly line: string }>();
  const messages = transcript?.messages;
  const sending = transcript?.sending;

  const built = useMemo(
    () =>
      rewindPoints(
        messages ?? [],
        (sending ?? []).length > 0,
        readerId,
        new Set((sending ?? []).map((line) => line.clientKey)),
      ),
    [messages, sending, readerId],
  );

  const points = useKept(built, keptPoints);

  const byId = useKept(
    useMemo(
      (): ReadonlyMap<string, AgentTranscriptMessage> =>
        new Map(
          (messages ?? []).flatMap((message) =>
            message.role === MESSAGE_ROLE.USER ? [[message.id, message] as const] : [],
          ),
        ),
      [messages],
    ),
    keptLines,
  );

  const standing = agent !== undefined && agent.archivedAt === undefined;
  const rewinds = standing && !calling;
  const taskId = agent?.taskId;
  const forks = standing && taskId !== undefined;

  const revert = (line: string) => {
    write(() => acts[ACT_KIND.AGENTS_REWIND]({ agentId, messageId: line }), {
      refused: (answer) =>
        "failure" in answer ? messageRefusalWords(answer, agent, readerId) : undefined,
      unanswered: NOT_HEARD_BACK,
    });
  };

  const more = useCallback(
    (message: MessageItem): readonly HeldAct[] => {
      const fork = (messageId: string, words: string) =>
        router.push({
          pathname: onOwnTab(IOS_NEW_AGENT_ROUTE),
          params: { task: taskId, forkOf: agentId, at: messageId, opening: messageOpening(words) },
        });

      const chatActs = (item: SaidItem, held: ReadonlySet<string>): readonly HeldAct[] => {
        const edit = item.answer?.edit;

        const answer = edit === undefined ? undefined : { edit, title: item.answer?.title ?? "" };

        return standing &&
          !item.received &&
          held.has(item.place.row) &&
          (item.words.trim() !== "" || answer !== undefined)
          ? [
              {
                label: REWIND_WORDS.EDIT,
                symbol: GLYPH.EDIT_MESSAGE,
                onPress: () =>
                  composer.editMessage({
                    messageId: item.place.row,
                    words: item.words,
                    files: saidFileNames(item),
                    pictures: saidPicturesByName(item),
                    cuts: false,
                    takes: undefined,
                    answer,
                  }),
              },
            ]
          : [];
      };

      const lineActs = (item: SaidItem): readonly HeldAct[] => {
        if (chatMessages !== undefined) return chatActs(item, chatMessages);
        const id = item.place.row;
        const line = byId.get(id);
        const { words } = item;

        const offered =
          rewinds &&
          line !== undefined &&
          points.editable.has(id) &&
          editsInPlace(line, words.trim()) &&
          (item.pictures ?? []).length +
            (item.wordPictures?.size ?? 0) +
            (item.files ?? []).length ===
            0;

        return offered
          ? [
              {
                label: REWIND_WORDS.EDIT,
                symbol: GLYPH.EDIT_MESSAGE,
                onPress: () =>
                  composer.editMessage({
                    messageId: id,
                    words,
                    cuts: points.followed.has(id),
                    takes: points.editTakes.get(id),
                  }),
              },
            ]
          : [];
      };

      const turnActs = (id: string, words: string): readonly HeldAct[] => {
        const line = rewinds && chatMessages === undefined ? points.revertsAt.get(id) : undefined;

        return [
          ...(forks
            ? [{ label: FORK_WORDS.ACTION, symbol: GLYPH.FORK, onPress: () => fork(id, words) }]
            : []),
          ...(line === undefined || (words.trim() === "" && !forks)
            ? []
            : [
                {
                  label: REWIND_WORDS.REVERT,
                  symbol: GLYPH.REWIND,
                  destructive: true,
                  onPress: () => setAsked({ reply: id, line }),
                },
              ]),
        ];
      };

      const readActs = (item: SaidItem): readonly HeldAct[] => {
        const sentAt = item.at;
        const kept = chatMessages?.has(item.place.row) === true;

        if (markUnread === undefined || !kept || sentAt === undefined) return [];

        return [
          {
            label: INBOX_READ_MARK.UNREAD,
            symbol: GLYPH.MARK_UNREAD,
            onPress: () => markUnread(item.place.row, sentAt),
          },
        ];
      };

      const resolveActs = (item: SaidItem): readonly HeldAct[] => {
        const onPress =
          chatMessages?.has(item.place.row) === true ? resolveOf?.(item.place.row) : undefined;

        return onPress === undefined ? [] : [{ label: RESOLVE, symbol: GLYPH.RESOLVED, onPress }];
      };

      return message.kind === TRANSCRIPT_ITEM.FOOT
        ? turnActs(message.place.message, message.copy)
        : [...lineActs(message), ...readActs(message), ...resolveActs(message)];
    },
    [
      agentId,
      byId,
      chatMessages,
      composer,
      forks,
      markUnread,
      onOwnTab,
      points,
      resolveOf,
      rewinds,
      router,
      standing,
      taskId,
    ],
  );

  const ask = revertAsk(
    asked === undefined ? undefined : points.revertTakes.get(asked.reply),
    false,
  );

  const stands = asked !== undefined && points.revertsAt.get(asked.reply) === asked.line;

  return {
    more,
    reverting: {
      title: ask.title,
      message: ask.body,
      act: ask.verb,
      presented: stands && rewinds,
      onAct: () => {
        setAsked(undefined);

        if (stands) revert(asked.line);
      },
      onDismiss: () => setAsked(undefined),
    },
  };
}
