import {
  managerCreateRefusalWords,
  messageFailureWords,
  type RefusedCall,
  startRefusalWords,
} from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { threadLineMessage } from "@repo/features/manager-chat-thread-read";
import type { ManagerChatLine, ManagerChatView } from "@repo/features/manager-chat-view";
import { type ManagerFace, sameManagerFace } from "@repo/features/manager-face";
import {
  MANAGER_MEMBER_FAILURE,
  type ManagerAccess,
  managerAccessSent,
  managerMemberRefusedNote,
} from "@repo/features/manager-members-view";
import { agentName } from "@repo/features/model-label";
import type { ModelChoice } from "@repo/features/models-wire";
import {
  type NewLine,
  newLineAt,
  newLineHolds,
  paneNewLineOf,
  wroteThroughOf,
} from "@repo/features/new-line-model";
import { READ_MARK, unreadThroughOf } from "@repo/features/read-mark";
import {
  openedChatStay,
  readMarkStay,
  returnedChatStay,
  unreadChatStay,
} from "@repo/features/read-mark-stay";
import {
  chiefOfStaffOf,
  sortedManagers,
  workspaceManagersOf,
} from "@repo/features/workspace-managers-model";
import { ACT_KIND } from "@repo/host/acts";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { selectAccountId, shareAppState } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { BUZZ, type MessageFaces, useKept } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Equal } from "effect";
import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import { useMemberFaces } from "../member-pictures.js";
import { useAgentWindowRead } from "../tasks/task-windows.js";
import { runsOnOf } from "../tasks/use-start.js";
import { useOnScreen } from "../use-on-screen.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import { useManagerSort } from "./manager-sort.js";
import { managerAsked, managerLetGo, managerMade } from "./pending-managers.js";

const NO_MANAGERS: readonly ListedAgent[] = [];

const NO_REPLIES: readonly ManagerChatLine[] = [];

function lookRefused(cause: unknown): void {
  console.error("Failed to mark the Manager's chat as read.", cause);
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

export interface ChiefOfStaffRead {
  readonly agent: ListedAgent | undefined;
  readonly read: boolean;
  readonly listed: boolean;
}

export function useChiefOfStaff(workspaceId: string | undefined): ChiefOfStaffRead {
  const window = useAgentWindowRead(
    workspaceId === undefined ? undefined : { kind: AGENT_WINDOW.MANAGERS, workspaceId },
  );

  const held = windowRows(window);
  const read = window.status !== WINDOW_READ.READING;
  const listed = window.status === WINDOW_READ.ROWS && window.settled;
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });

  return useMemo(
    () => ({
      agent:
        workspaceId === undefined || readerId === undefined
          ? undefined
          : chiefOfStaffOf(held, workspaceId, readerId),
      read,
      listed: listed && readerId !== undefined,
    }),
    [held, read, listed, workspaceId, readerId],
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

export function useManagerChatLooks(
  agent: Pick<ListedAgent, "id" | "kind" | "saidAt" | "readThrough" | "markedUnread"> | undefined,
): ManagerChatMark {
  const acts = useHostActs();
  const write = useWrite();
  const agentId = agent?.kind === AGENT_KIND.MANAGER ? agent.id : undefined;
  const saidAt = agent?.saidAt;
  const [stay, setStay] = useState(() => openedChatStay(agentId, agent));

  if (stay.agentId !== agentId) setStay(openedChatStay(agentId, agent));

  const looks = useMemo(
    () =>
      readMarkStay((agentId, readMark) => {
        acts[ACT_KIND.AGENTS_MARK_READ]({ agentId, readMark }).catch(lookRefused);
      }),
    [acts],
  );

  const onScreen = useOnScreen();
  const latest = useRef(agent);
  const left = useRef<{ agentId: string; at: number } | undefined>(undefined);
  const visit = useRef(0);

  useEffect(() => {
    latest.current = agent;
  });

  useEffect(() => {
    if (agentId === undefined || !onScreen) return undefined;
    visit.current += 1;
    const was = left.current;

    if (was?.agentId === agentId) setStay(returnedChatStay(agentId, latest.current, was.at));
    looks.open(agentId);
    looks.moved(agentId, latest.current?.saidAt);

    return () => {
      visit.current += 1;
      left.current = { agentId, at: Date.now() };
      looks.left();
    };
  }, [looks, agentId, onScreen]);

  useEffect(() => {
    if (agentId !== undefined) looks.moved(agentId, saidAt);
  }, [looks, agentId, saidAt]);

  const markUnread = useCallback(
    (messageId: string, sentAt: number) => {
      if (agentId === undefined) return;
      const before = stay;
      const during = visit.current;
      const letGo = looks.holdUnread(agentId);
      setStay(unreadChatStay(agentId, sentAt));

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
        if (went || visit.current !== during) return;
        setStay((standing) => (standing.agentId === agentId ? before : standing));
        letGo();
      });
    },
    [acts, agentId, stay, looks, write],
  );

  const current = stay.agentId === agentId;

  return {
    newAfter: current ? stay.newAfter : undefined,
    newOverOwn: current && stay.newOverOwn,
    markUnread: agentId === undefined ? undefined : markUnread,
  };
}

export interface ThreadNewLine {
  readonly id: string | undefined;
  readonly markedFrom: (sentAt: number) => () => void;
}

export function useThreadNewLine(
  agentId: string,
  root: string,
  view: ManagerChatView | undefined,
  readerId: string | undefined,
): ThreadNewLine {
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

  const wrote = wroteThroughOf([...lines, ...delivered]);

  const fresh: NewLine = ready
    ? paneNewLineOf([lines, delivered], {
        unread: thread?.unread ?? false,
        readThrough: thread?.readThrough ?? null,
      })
    : null;

  const [holds, setHolds] = useState(newLineHolds);
  const latest = useRef({ ready, fresh, wrote, lines, delivered, holds });
  const left = useRef(false);

  useEffect(() => {
    latest.current = { ready, fresh, wrote, lines, delivered, holds };
  });

  useFocusEffect(
    useCallback(() => {
      if (left.current) {
        left.current = false;
        const fronted = newLineHolds();
        fronted.line(root, latest.current.ready, latest.current.fresh, latest.current.wrote);
        setHolds(fronted);
      }

      return () => {
        left.current = true;
      };
    }, [root]),
  );

  const at = newLineAt(lines, holds.line(root, ready, fresh, wrote));

  const markedFrom = useCallback(
    (sentAt: number) => {
      const marked = { unread: true, readThrough: unreadThroughOf(sentAt) };
      const before = latest.current.holds;
      const moved = newLineHolds();
      moved.move(root, paneNewLineOf([latest.current.lines, latest.current.delivered], marked));
      setHolds(moved);

      return () => setHolds((standing) => (standing === moved ? before : standing));
    },
    [root],
  );

  return { id: at === undefined ? undefined : replies[at]?.message.id, markedFrom };
}

export function useManagerThreadLooks(
  agentId: string | undefined,
  root: string,
  newestAt: number | undefined,
): ((messageId: string, sentAt: number, refused: () => void) => void) | undefined {
  const acts = useHostActs();
  const write = useWrite();
  const onScreen = useOnScreen();

  const looks = useMemo(
    () =>
      agentId === undefined
        ? undefined
        : readMarkStay((thread, readMark) => {
            acts[ACT_KIND.AGENTS_MARK_READ]({ agentId, readMark, thread }).catch(lookRefused);
          }),
    [acts, agentId],
  );

  const latest = useRef(newestAt);

  useEffect(() => {
    latest.current = newestAt;
  });

  useEffect(() => {
    if (looks === undefined || !onScreen) return undefined;
    looks.open(root);
    looks.moved(root, latest.current);

    return () => looks.left();
  }, [looks, root, onScreen]);

  useEffect(() => {
    looks?.moved(root, newestAt);
  }, [looks, root, newestAt]);

  const markUnread = useCallback(
    (messageId: string, sentAt: number, refused: () => void) => {
      if (agentId === undefined || looks === undefined) return;
      const letGo = looks.holdUnread(root);

      void write(
        () =>
          acts[ACT_KIND.AGENTS_MARK_READ]({
            agentId,
            thread: root,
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
        refused();
        letGo();
      });
    },
    [acts, agentId, root, looks, write],
  );

  return looks === undefined ? undefined : markUnread;
}

export interface ManagerAsk {
  readonly name: string;
  readonly repositories: readonly string[];
  readonly runsOn: string;
  readonly choice: ModelChoice;
  readonly face?: ManagerFace | undefined;
  readonly instructions?: string | undefined;
  readonly proposal?: string | undefined;
  readonly access: ManagerAccess;
}

export type ManagerMade = { readonly refused: string } | { readonly pending: true };

const MANAGER_PENDING = { pending: true } as const;

function sameAsk(one: ManagerAsk, other: ManagerAsk): boolean {
  return (
    one.name === other.name &&
    one.runsOn === other.runsOn &&
    one.choice.model === other.choice.model &&
    one.choice.effort === other.choice.effort &&
    sameManagerFace(one.face, other.face) &&
    one.instructions === other.instructions &&
    one.proposal === other.proposal &&
    Equal.equals(one.access, other.access) &&
    one.repositories.length === other.repositories.length &&
    one.repositories.every((repository, at) => repository === other.repositories[at])
  );
}

function createRefusalWords(refused: RefusedCall): string {
  return managerCreateRefusalWords(refused.failure) ?? startRefusalWords(refused, null);
}

export function useCreateManager(
  workspaceId: string | undefined,
  onMade: (agentId: string) => void,
): (ask: ManagerAsk) => Promise<ManagerMade> {
  const acts = useHostActs();
  const write = useWrite();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const sent = useRef<{ readonly ask: ManagerAsk; readonly key: string } | undefined>(undefined);

  const addNamed = async (agentId: string, people: readonly string[]) => {
    for (const userId of people) {
      await write(() => acts[ACT_KIND.AGENTS_ADD_MEMBER]({ agentId, userId }), {
        refused: (answer) =>
          "failure" in answer ? managerMemberRefusedNote(answer.failure) : undefined,
        unanswered: managerMemberRefusedNote(MANAGER_MEMBER_FAILURE.UNANSWERED),
      });
    }
  };

  return async (ask) => {
    if (workspaceId === undefined) {
      return { refused: createRefusalWords({ failure: AGENT_CALL_FAILURE.UNANSWERED }) };
    }

    const was = sent.current;
    const key = was !== undefined && sameAsk(was.ask, ask) ? was.key : randomUUID();
    sent.current = { ask, key };

    const access = managerAccessSent(ask.access);

    const request = {
      idempotencyKey: key,
      workspaceId,
      name: ask.name,
      repositories: [...ask.repositories],
      runsOn: runsOnOf(ask.runsOn),
      model: ask.choice.model,
      effort: ask.choice.effort,
      ...(ask.face === undefined ? undefined : { face: ask.face }),
      ...(ask.instructions === undefined ? undefined : { instructions: ask.instructions }),
      ...(ask.proposal === undefined ? undefined : { proposal: ask.proposal }),
      ...access.create,
    };

    const create = () =>
      acts[ACT_KIND.AGENTS_CREATE_MANAGER](request).catch((cause: unknown) => {
        console.error("Failed to create the Manager.", cause);

        return { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;
      });

    let made: string | undefined;
    void write(
      () => {
        managerAsked({
          key,
          accountId,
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
          if (made === undefined) return;
          onMade(made);
          void addNamed(made, access.addAfter);
        },
      },
    );

    return MANAGER_PENDING;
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
  const face = useKept(manager?.face, shareAppState);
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
