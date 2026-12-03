import { signedInAccountId } from "@repo/credentials/snapshot";
import { managerCreateRefusalWords, messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { ManagerChatLine, ManagerChatView } from "@repo/features/manager-chat-view";
import { type ManagerFace, sameManagerFace } from "@repo/features/manager-face";
import { agentName } from "@repo/features/model-label";
import type { ModelChoice } from "@repo/features/models-wire";
import {
  type NewLine,
  type NewLineMessage,
  newLineAt,
  newLineHolds,
  paneNewLineOf,
} from "@repo/features/new-line-model";
import { READ_MARK, type ReadMark, unreadThroughOf } from "@repo/features/read-mark";
import {
  chiefOfStaffOf,
  sortedManagers,
  workspaceManagersOf,
} from "@repo/features/workspace-managers-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { type FollowedAgent, selectWorkspaceExperiment } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { EXPERIMENT } from "@repo/settings";
import { BUZZ, type MessageFaces } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import { useMemberFaces } from "../member-pictures.js";
import { useAgentWindowRead } from "../tasks/task-windows.js";
import { runsOnOf, startRefusalWords } from "../tasks/use-start.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import { useManagerSort } from "./manager-sort.js";
import { managerAsked, managerLetGo, managerMade } from "./pending-managers.js";

const NO_MANAGERS: readonly ListedAgent[] = [];

const NO_REPLIES: readonly ManagerChatLine[] = [];

function lookRefused(cause: unknown): void {
  console.error("The look at a Manager's chat did not go.", cause);
}

export function useWorkspaceManagers(workspaceId: string | undefined): readonly ListedAgent[] {
  return useWorkspaceManagersRead(workspaceId).managers;
}

export interface WorkspaceManagersRead {
  readonly managers: readonly ListedAgent[];
  readonly read: boolean;
}

export function useWorkspaceManagersRead(workspaceId: string | undefined): WorkspaceManagersRead {
  const window = useAgentWindowRead(
    workspaceId === undefined ? undefined : { kind: AGENT_WINDOW.MANAGERS, workspaceId },
  );

  const held = windowRows(window);
  const { sort } = useManagerSort(workspaceId);

  const managers = useMemo(
    () =>
      workspaceId === undefined
        ? NO_MANAGERS
        : sortedManagers(workspaceManagersOf(held, workspaceId), sort),
    [held, workspaceId, sort],
  );

  return { managers, read: window.status !== WINDOW_READ.READING };
}

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

/** The reader's Chief of Staff as the Managers window holds it. */
export interface ChiefOfStaffRead {
  /** The Manager that serves the reader; none while the window reads, or where none serves them. */
  readonly agent: ListedAgent | undefined;
  /** Whether the window has read, so a Chief of Staff it holds none of is not there rather than unread. */
  readonly read: boolean;
}

/**
 * The reader's own Chief of Staff in `workspaceId`, as the desktop finds the
 * one ⌘N opens (`chiefOfStaffOf`): the Managers window carries it beside
 * the Managers the workspace shares. Note that a window still reading reads
 * as unread, never as none, as the desktop's `useChiefOfStaff` keeps it;
 * `workspaceId` none reads nothing.
 */
export function useChiefOfStaff(workspaceId: string | undefined): ChiefOfStaffRead {
  const window = useAgentWindowRead(
    workspaceId === undefined ? undefined : { kind: AGENT_WINDOW.MANAGERS, workspaceId },
  );

  const held = windowRows(window);
  const read = window.status !== WINDOW_READ.READING;
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });

  return useMemo(
    () => ({
      agent:
        workspaceId === undefined || readerId === undefined
          ? undefined
          : chiefOfStaffOf(held, workspaceId, readerId),
      read,
    }),
    [held, read, workspaceId, readerId],
  );
}

export function useMarkManagerRead(): (agentId: string) => void {
  const acts = useHostActs();
  const write = useWrite();

  return useCallback(
    (agentId) =>
      void write(() => acts[ACT_KIND.AGENTS_MARK_READ]({ agentId, readMark: READ_MARK.READ }), {
        refused: (answer) =>
          "failure" in answer ? messageFailureWords(answer.failure) : undefined,
        unanswered: messageFailureWords(AGENT_CALL_FAILURE.UNANSWERED),
        retry: true,
        subject: { kind: WRITE_SUBJECT.AGENT_READ, id: agentId },
      }),
    [acts, write],
  );
}

export interface ManagerChatMark {
  readonly newAfter: number | undefined;
  readonly newOverOwn: boolean;
  readonly markUnread: ((messageId: string, sentAt: number) => void) | undefined;
}

interface ChatStay {
  readonly agentId: string | undefined;
  readonly newAfter: number | undefined;
  readonly newOverOwn: boolean;
}

type ChatMarkRead = Pick<ListedAgent, "saidAt" | "readThrough" | "markedUnread">;

function openedStay(agentId: string | undefined, mark: ChatMarkRead | undefined): ChatStay {
  const said =
    mark?.saidAt !== undefined && mark.readThrough !== undefined && mark.saidAt > mark.readThrough;

  const marked = mark?.markedUnread === true;

  return {
    agentId,
    newAfter: marked || said ? mark?.readThrough : undefined,
    newOverOwn: marked,
  };
}

export function useManagerChatLooks(
  agent: Pick<ListedAgent, "id" | "kind" | "saidAt" | "readThrough" | "markedUnread"> | undefined,
): ManagerChatMark {
  const acts = useHostActs();
  const write = useWrite();
  const agentId = agent?.kind === AGENT_KIND.MANAGER ? agent.id : undefined;
  const saidAt = agent?.saidAt;
  const [stay, setStay] = useState(() => openedStay(agentId, agent));

  if (stay.agentId !== agentId) setStay(openedStay(agentId, agent));

  const markedUnread = useRef(false);

  useEffect(() => {
    if (agentId === undefined) return;
    markedUnread.current = false;

    const look = (readMark: ReadMark) => {
      if (markedUnread.current) return;
      acts[ACT_KIND.AGENTS_MARK_READ]({ agentId, readMark }).catch(lookRefused);
    };

    look(READ_MARK.READ);

    return () => look(READ_MARK.SEEN);
  }, [acts, agentId]);

  const seen = useRef<{ agentId: string; saidAt: number | undefined } | undefined>(undefined);

  useEffect(() => {
    const was = seen.current;
    seen.current = agentId === undefined ? undefined : { agentId, saidAt };

    if (agentId === undefined || was?.agentId !== agentId || was.saidAt === saidAt) return;

    if (markedUnread.current) return;
    acts[ACT_KIND.AGENTS_MARK_READ]({ agentId, readMark: READ_MARK.SEEN }).catch(lookRefused);
  }, [acts, agentId, saidAt]);

  const markUnread = useCallback(
    (messageId: string, sentAt: number) => {
      if (agentId === undefined) return;
      const before = stay;
      const held = markedUnread.current;
      markedUnread.current = true;
      setStay({ agentId, newAfter: unreadThroughOf(sentAt), newOverOwn: true });

      void write(
        () =>
          acts[ACT_KIND.AGENTS_MARK_READ]({
            agentId,
            readMark: READ_MARK.UNREAD,
            unreadFrom: { messageId, sentAt },
          }),
        {
          refused: (answer) =>
            "failure" in answer ? messageFailureWords(answer.failure) : undefined,
          unanswered: messageFailureWords(AGENT_CALL_FAILURE.UNANSWERED),
          subject: { kind: WRITE_SUBJECT.AGENT_READ, id: agentId },
        },
      ).then((went) => {
        if (went) return;

        markedUnread.current = held;
        setStay((standing) => (standing.agentId === agentId ? before : standing));

        if (held) return;
        acts[ACT_KIND.AGENTS_MARK_READ]({ agentId, readMark: READ_MARK.SEEN }).catch(lookRefused);
      });
    },
    [acts, agentId, stay, write],
  );

  const current = stay.agentId === agentId;

  return {
    newAfter: current ? stay.newAfter : undefined,
    newOverOwn: current && stay.newOverOwn,
    markUnread: agentId === undefined ? undefined : markUnread,
  };
}

function threadLineMessage(
  message: ManagerChatLiveMessage,
  readerId: string | undefined,
): NewLineMessage {
  return {
    id: message.id,
    at: message.createdAt,
    own: readerId !== undefined && message.authorUserId === readerId,
  };
}

export function useThreadNewLine(
  agentId: string,
  root: string,
  view: ManagerChatView | undefined,
  readerId: string | undefined,
): string | undefined {
  const { page, standing } = useManagerThreads(view !== undefined);

  const rootLine = view?.top.find(
    (line) => line.message.id === root && line.message.threadRoot === null,
  );

  const replies = view?.threads.get(root) ?? NO_REPLIES;
  const lines = replies.map((reply) => threadLineMessage(reply.message, readerId));
  const thread = page?.threads.find((each) => each.agentId === agentId && each.rootId === root);
  const ready = rootLine !== undefined && standing === HELD_STANDING.LIVE;

  const delivered = [...(thread?.askedEarlier ?? []), ...(thread?.replies ?? [])].map((reply) =>
    threadLineMessage(reply, readerId),
  );

  const fresh: NewLine = ready
    ? paneNewLineOf([lines, delivered], {
        unread: thread?.unread ?? false,
        readThrough: thread?.readThrough ?? null,
      })
    : null;

  const latest = useRef({ ready, fresh });
  const [holds, setHolds] = useState(newLineHolds);

  useEffect(() => {
    latest.current = { ready, fresh };
  });

  useFocusEffect(
    useCallback(() => {
      const fronted = newLineHolds();
      fronted.line(root, latest.current.ready, latest.current.fresh);
      setHolds(fronted);
    }, [root]),
  );

  const at = newLineAt(lines, holds.line(root, ready, fresh));

  return at === undefined ? undefined : replies[at]?.message.id;
}

export function useManagerThreadLooks(
  agentId: string | undefined,
  root: string,
  newestAt: number | undefined,
): void {
  const acts = useHostActs();
  const focused = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (agentId === undefined) return undefined;

      focused.current = true;
      acts[ACT_KIND.AGENTS_MARK_READ]({ agentId, readMark: READ_MARK.READ, thread: root }).catch(
        lookRefused,
      );

      return () => {
        focused.current = false;
      };
    }, [acts, agentId, root]),
  );

  const seen = useRef<{ agentId: string; root: string; newestAt: number | undefined }>(undefined);

  useEffect(() => {
    const was = seen.current;
    seen.current = agentId === undefined ? undefined : { agentId, root, newestAt };

    if (!focused.current || agentId === undefined || was === undefined) return;

    if (was.agentId !== agentId || was.root !== root) return;

    if (was.newestAt === undefined || was.newestAt === newestAt) return;
    acts[ACT_KIND.AGENTS_MARK_READ]({ agentId, readMark: READ_MARK.SEEN, thread: root }).catch(
      lookRefused,
    );
  }, [acts, agentId, root, newestAt]);
}

export interface ManagerAsk {
  readonly name: string;
  readonly repositories: readonly string[];
  readonly runsOn: string;
  readonly choice: ModelChoice;
  readonly face?: ManagerFace | undefined;
}

/** What came of a Create: the Manager made, why it was refused, or, with Instant surfaces on, that it stands as Starting while it goes (`pending-managers.ts`). */
export type ManagerMade =
  | { readonly agentId: string }
  | { readonly refused: string }
  | { readonly pending: true };

const MANAGER_PENDING = { pending: true } as const;

function sameAsk(one: ManagerAsk, other: ManagerAsk): boolean {
  return (
    one.name === other.name &&
    one.runsOn === other.runsOn &&
    one.choice.model === other.choice.model &&
    one.choice.effort === other.choice.effort &&
    sameManagerFace(one.face, other.face) &&
    one.repositories.length === other.repositories.length &&
    one.repositories.every((repository, at) => repository === other.repositories[at])
  );
}

function createRefusalWords(refused: Parameters<typeof startRefusalWords>[0]): string {
  return managerCreateRefusalWords(refused.failure) ?? startRefusalWords(refused);
}

/**
 * Creates a Manager in `workspaceId`. With Instant surfaces on there, it
 * answers at once that the Manager stands as Starting in DMs while it goes,
 * `onMade` told the Manager the service made, and a refusal said in the
 * failure notice, whose Try again asks for it again under the same key.
 */
export function useCreateManager(
  workspaceId: string | undefined,
  onMade: (agentId: string) => void,
): (ask: ManagerAsk) => Promise<ManagerMade> {
  const acts = useHostActs();
  const write = useWrite();
  const sent = useRef<{ readonly ask: ManagerAsk; readonly key: string } | undefined>(undefined);

  const instantSelect = useMemo(
    () => selectWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES),
    [workspaceId],
  );

  const { data: instant = false } = useQuery({ ...appStateQuery, select: instantSelect });

  return async (ask) => {
    if (workspaceId === undefined) {
      return { refused: startRefusalWords({ failure: AGENT_CALL_FAILURE.UNANSWERED }) };
    }

    const was = sent.current;
    const key = was !== undefined && sameAsk(was.ask, ask) ? was.key : randomUUID();
    sent.current = { ask, key };

    const request = {
      idempotencyKey: key,
      workspaceId,
      name: ask.name,
      repositories: [...ask.repositories],
      runsOn: runsOnOf(ask.runsOn),
      model: ask.choice.model,
      effort: ask.choice.effort,
      ...(ask.face === undefined ? undefined : { face: ask.face }),
    };

    const create = () =>
      acts[ACT_KIND.AGENTS_CREATE_MANAGER](request).catch((cause: unknown) => {
        console.error("The Manager's Create did not go.", cause);

        return { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;
      });

    if (instant) {
      let made: string | undefined;
      void write(
        () => {
          managerAsked({
            key,
            workspaceId,
            name: ask.name,
            face: ask.face,
            model: ask.choice.model,
            effort: ask.choice.effort,
            at: Date.now(),
          });

          return create().then((answer) => {
            if ("failure" in answer) managerLetGo(key);
            else {
              made = answer.agent.id;
              managerMade(key, made);
            }

            return answer;
          });
        },
        {
          refused: (answer) => ("failure" in answer ? createRefusalWords(answer) : undefined),
          unanswered: createRefusalWords({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
          retry: true,
          went: BUZZ.SUCCESS,
          done: () => {
            if (made !== undefined) onMade(made);
          },
        },
      );

      return MANAGER_PENDING;
    }

    const answer = await create();

    if ("failure" in answer) return { refused: createRefusalWords(answer) };

    return { agentId: answer.agent.id };
  };
}

export interface ChatFaces {
  readonly faces: MessageFaces;
  readonly managerName: string;
  readonly readerName: string | undefined;
}

export function useChatFaces(
  manager: FollowedAgent | undefined,
  readerId: string | undefined,
): ChatFaces | undefined {
  const memberOf = useMemberFaces(manager?.workspaceId);
  const face = manager?.face;
  const managerName = manager === undefined ? undefined : agentName(manager);
  const readerName = readerId === undefined ? undefined : memberOf(readerId)?.name;

  return useMemo(
    () =>
      managerName === undefined
        ? undefined
        : {
            faces: {
              manager: face,
              picture: (userId) => (userId === undefined ? undefined : memberOf(userId)?.picture),
            },
            managerName,
            readerName,
          },
    [face, managerName, readerName, memberOf],
  );
}
