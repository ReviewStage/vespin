import { type AgentPartCut, WHOLE_PART, type WholePartRead } from "@repo/features/agent-parts";
import {
  ARCHIVE_FAILED,
  ARCHIVE_NOT_READY,
  DELETE_FAILED,
  PIN_FAILED,
  RENAME_FAILED,
  STOP_FAILED,
  UNARCHIVE_FAILED,
} from "@repo/features/agent-refusal-words";
import { agentAtWork } from "@repo/features/agent-status";
import {
  AGENT_CALL_FAILURE,
  type AgentPageAnswerView,
  type AgentTranscriptOlderAnswer,
  TRANSCRIPT_KIND,
} from "@repo/features/agent-view";
import {
  type AgentPullRequest,
  type AgentStatus,
  base64Bytes,
  type ListedAgent,
  listedAgentOfPage,
} from "@repo/features/agent-wire";
import { PRODUCT_PICTURE_FROM, PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { isPlayedType } from "@repo/features/conversation-picture-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ManagerChatThreadSummary } from "@repo/features/manager-chat-live";
import { OLDER_READ, olderAnswerStanding, olderReads } from "@repo/features/older-reads";
import type { PagePlace } from "@repo/features/page-wire";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import {
  isAgentGone,
  SHOWN_AGENT,
  type ShownAgentStanding,
  shownAgentRead,
} from "@repo/features/shown-agent-read";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { TASKS_READ, type TasksRead } from "@repo/features/tasks-view";
import { MP4_TYPE } from "@repo/features/video-signature";
import { ACT_KIND } from "@repo/host/acts";
import type {
  AppHostRead,
  AppManagerChat,
  AppManagerChatThread,
  AppStateSnapshot,
  AppTranscript,
} from "@repo/host/app-state";
import {
  type FollowedAgent,
  selectAccountId,
  selectHeldChat,
  selectHeldChatThread,
  selectSoughtThread,
  selectSyncApplied,
  selectThreadOnDevice,
  selectTranscript,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import {
  BUZZ,
  GAP_STANDING,
  type GapCursor,
  type GapReads,
  latestStep,
  type MediaReads,
  mediaReads,
  NO_TOGGLES,
  type OlderPages,
  type ShownFile,
  transcriptItems,
} from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cachedFile, cachedPicture, cachedPlayed, KEPT_MEDIA, keptMedia } from "../cached-media.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { logRefused } from "../log-refused.js";
import { type PictureShown, usePictureShownCount } from "../picture-shown.js";
import { serviceFile } from "../service-file.js";
import { useAgentPullRequestRow, useAgentRow } from "../tasks/task-windows.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import { sendAgentPin } from "./agent-pins-drawn.js";
import { type OlderAsk, type PagedToStart, usePagedToStart } from "./paged-to-start.js";

const AGENT_MEDIA_PREFIX = "agent";

const NO_SOURCES: ReadonlyMap<string, string | null> = new Map();

const MEDIA_KEPT = 24;

const SENT_FILE_PREFIX = "sent";

export interface ShownAgentRead {
  readonly agent: FollowedAgent | undefined;
  readonly standing: ShownAgentStanding;
  readonly settled: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

type SentFiles = ReadonlyMap<string, ReadonlyMap<string, string | null>>;

interface SentFileSources {
  readonly source: (message: string, key: string) => string | null | undefined;
  readonly retry: (message: string, key: string) => void;
}

function selectTasksListStatus(state: AppStateSnapshot): TasksRead {
  return state.tasks.listStatus;
}

function agentOfAnswer(answer: AgentPageAnswerView): ListedAgent | undefined {
  return "failure" in answer ? undefined : listedAgentOfPage(answer.agent);
}

export function useShownAgent(agentId: string): FollowedAgent | undefined {
  return useShownAgentRead(agentId).agent;
}

const notShown = (): undefined => undefined;

export function useShownAgentRead(agentId: string): ShownAgentRead {
  const acts = useHostActs();
  const follow = useHostFollow();
  const listed = useAgentRow(agentId);
  const { data: listStatus } = useQuery({ ...appStateQuery, select: selectTasksListStatus });
  const own = listed === undefined && agentId !== "";

  useFocusEffect(
    useCallback(
      () =>
        own
          ? follow(
              () => acts[ACT_KIND.AGENTS_SHOWN_FOLLOW]({ agentId }),
              () => undefined,
            )
          : undefined,
      [acts, follow, agentId, own],
    ),
  );

  const select = useMemo(
    () => (own ? (state: AppStateSnapshot) => state[LIVE_READ.SHOWN_AGENTS][agentId] : notShown),
    [agentId, own],
  );

  const read = useHeld(select);
  const page = heldValue(read);
  const named = useMemo(() => (page === undefined ? undefined : listedAgentOfPage(page)), [page]);

  const gone = read.standing === HELD_STANDING.NEVER_FAILED && isAgentGone(read.cause);

  const { agent, standing, settled } = shownAgentRead(listed, listStatus ?? TASKS_READ.IDLE, {
    asked: own,
    running: own && read.standing === HELD_STANDING.NEVER,
    answered: page !== undefined || gone,
    failed: read.standing === HELD_STANDING.NEVER_FAILED && !gone,
    agent: named,
  });

  const retry = useCallback(() => {
    acts[ACT_KIND.AGENTS_SHOWN_RETRY]({ agentId }).catch(logRefused("Reading the agent again"));
  }, [acts, agentId]);

  return { agent, standing, settled, failed: standing === SHOWN_AGENT.UNREAD, retry };
}

const AGENT_REPOSITORIES_QUERY = "agent-repositories";

const REPOSITORIES_RETRIES = 3;

class RepositoriesUnread extends Error {}

async function readRepositories(
  acts: ReturnType<typeof useHostActs>,
  agentId: string,
): Promise<readonly string[]> {
  const answer = await acts[ACT_KIND.AGENTS_PAGE]({ agentId });

  if ("failure" in answer) throw new RepositoriesUnread(answer.failure);
  const { repositories, repository } = answer.agent;

  return repositories ?? (repository === null ? [] : [repository]);
}

export function useAgentRepositories(
  agentId: string,
  checkout: string | null | undefined,
): readonly string[] {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const read = useQuery({
    queryKey: [AGENT_REPOSITORIES_QUERY, accountId ?? "", agentId],
    queryFn: () => readRepositories(acts, agentId),
    enabled: agentId !== "" && accountId !== undefined,
    retry: REPOSITORIES_RETRIES,
  });

  const named = read.data;
  const failures = read.failureCount;
  const reason = read.failureReason;

  useEffect(() => {
    if (failures > 0) logRefused("An agent's repositories")(reason);
  }, [failures, reason]);

  return useMemo(() => named ?? (checkout == null ? [] : [checkout]), [named, checkout]);
}

export const AGENT_INSTRUCTIONS_QUERY = "agent-instructions";

class InstructionsUnread extends Error {}

export interface AgentInstructionsRead {
  readonly instructions: string | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useAgentInstructions(agentId: string): AgentInstructionsRead {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const read = useQuery({
    queryKey: [AGENT_INSTRUCTIONS_QUERY, accountId ?? "", agentId],
    queryFn: async () => {
      const answer = await acts[ACT_KIND.AGENTS_PAGE]({ agentId });

      if ("failure" in answer) throw new InstructionsUnread(answer.failure);

      return answer.agent.instructions ?? "";
    },
    enabled: agentId !== "" && accountId !== undefined,
    retry: false,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
  });

  const { refetch } = read;
  const retry = useCallback(() => void refetch(), [refetch]);

  return { instructions: read.data, failed: read.isError, retry };
}

export function useKeepAgentChoice(agentId: string): () => void {
  const acts = useHostActs();

  return useCallback(() => {
    acts[ACT_KIND.AGENTS_SHOWN_RETRY]({ agentId }).catch(
      logRefused("Reading the agent again after its model changed"),
    );
  }, [acts, agentId]);
}

export function useReadAgent(): (agentId: string) => Promise<ListedAgent | undefined> {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  return useCallback(
    (agentId: string) =>
      accountId === undefined
        ? Promise.resolve(undefined)
        : acts[ACT_KIND.AGENTS_PAGE]({ agentId }).then(agentOfAnswer, () => undefined),
    [acts, accountId],
  );
}

const NO_PULL_REQUESTS: readonly AgentPullRequest[] = [];

export function useAgentPullRequests(agentId: string): readonly AgentPullRequest[] {
  const listed = useAgentPullRequestRow(agentId);

  return useMemo(() => (listed === undefined ? NO_PULL_REQUESTS : [listed.pullRequest]), [listed]);
}

export function useHeldAgentStep(agentId: string, status: AgentStatus): string | undefined {
  const select = useMemo(
    () => selectTranscript({ kind: TRANSCRIPT_KIND.AGENT, agentId }),
    [agentId],
  );

  const messages = useQuery({ ...appStateQuery, select }).data?.rows?.messages;

  return useMemo(() => {
    if (messages === undefined) return undefined;

    const items = transcriptItems(messages, {
      writing: agentAtWork(status),
      readerId: undefined,
      toggles: NO_TOGGLES,
      now: Date.now(),
      pullRequests: NO_PULL_REQUESTS,
    });

    return latestStep(items);
  }, [messages, status]);
}

export function useUnarchive(
  agentId: string,
  agent: FollowedAgent | undefined,
): (() => Promise<boolean>) | undefined {
  const { unarchive } = useAgentRowActs();

  return agent?.archivedAt === undefined ? undefined : () => unarchive(agentId);
}

export function useAgentRowActs(): {
  readonly stop: (agentId: string) => void;
  readonly rename: (agentId: string, title: string) => void;
  readonly archive: (agentId: string) => void;
  readonly unarchive: (agentId: string) => Promise<boolean>;
  readonly remove: (agentId: string) => void;
  readonly pin: (agentId: string, pinned: boolean, taskId: string | null) => void;
} {
  const acts = useHostActs();
  const write = useWrite();

  return useMemo(
    () => ({
      stop: (agentId) => {
        write(() => acts[ACT_KIND.AGENTS_STOP]({ agentId }), {
          refused: (answer) => ("failure" in answer ? STOP_FAILED : undefined),
          unanswered: STOP_FAILED,
          retry: true,
          went: BUZZ.MEDIUM,
        });
      },
      rename: (agentId, title) => {
        write(() => acts[ACT_KIND.AGENTS_RENAME]({ agentId, title }), {
          refused: (answer) => ("failure" in answer ? RENAME_FAILED : undefined),
          unanswered: RENAME_FAILED,
          subject: { kind: WRITE_SUBJECT.AGENT_NAME, id: agentId },
          retry: true,
          went: BUZZ.SUCCESS,
        });
      },
      archive: (agentId) => {
        write(() => acts[ACT_KIND.AGENTS_ARCHIVE]({ agentId, archived: true }), {
          refused: (answer) => ("failure" in answer ? ARCHIVE_FAILED : undefined),
          unanswered: ARCHIVE_FAILED,
          retry: true,
          went: BUZZ.WARNING,
        });
      },
      unarchive: (agentId) =>
        write(() => acts[ACT_KIND.AGENTS_ARCHIVE]({ agentId, archived: false }), {
          refused: (answer) => ("failure" in answer ? UNARCHIVE_FAILED : undefined),
          unanswered: UNARCHIVE_FAILED,
          retry: true,
          went: BUZZ.SUCCESS,
        }),
      remove: (agentId) => {
        write(() => acts[ACT_KIND.AGENTS_DELETE]({ agentId }), {
          refused: (answer) =>
            "failure" in answer
              ? answer.failure === AGENT_CALL_FAILURE.AGENT_NOT_READY
                ? ARCHIVE_NOT_READY
                : DELETE_FAILED
              : undefined,
          unanswered: DELETE_FAILED,
          retry: true,
          went: BUZZ.WARNING,
        });
      },
      pin: (agentId, pinned, taskId) => {
        const failed = pinned ? PIN_FAILED.PIN : PIN_FAILED.UNPIN;
        write(() => sendAgentPin(acts, agentId, taskId, pinned), {
          refused: (answer) => ("failure" in answer ? failed : undefined),
          unanswered: failed,
          subject: { kind: WRITE_SUBJECT.AGENT_PIN, id: agentId },
          retry: true,
          went: BUZZ.LIGHT,
        });
      },
    }),
    [acts, write],
  );
}

function transcriptKey(agentId: string, callId: string | undefined) {
  return callId === undefined
    ? { kind: TRANSCRIPT_KIND.AGENT, agentId }
    : { kind: TRANSCRIPT_KIND.AGENT, agentId, callId };
}

export function useAgentTranscript(
  agentId: string,
  callId?: string,
): AppHostRead<AppTranscript> | undefined {
  const acts = useHostActs();
  const follow = useHostFollow();
  useFocusEffect(
    useCallback(
      () =>
        follow(
          () => acts[ACT_KIND.AGENTS_TRANSCRIPT](transcriptKey(agentId, callId)),
          () => undefined,
        ),
      [acts, follow, agentId, callId],
    ),
  );

  const select = useMemo(() => selectTranscript(transcriptKey(agentId, callId)), [agentId, callId]);

  return useQuery({ ...appStateQuery, select }).data;
}

export function useHeldTranscript(agentId: string): AppHostRead<AppTranscript> | undefined {
  const select = useMemo(() => selectTranscript(transcriptKey(agentId, undefined)), [agentId]);

  return useQuery({ ...appStateQuery, select }).data;
}

const notHeld = (): undefined => undefined;

const selectMessagesApplied = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

function useMessagesFromDevice(): boolean {
  return useQuery({ ...appStateQuery, select: selectMessagesApplied }).data === true;
}

function chatRowsKey(agentId: string) {
  return { kind: POOL_KIND.MESSAGE, index: POOL_INDEX.CHAT, value: agentId } as const;
}

function useChatFollowed(): (agentId: string) => () => void {
  const acts = useHostActs();
  const follow = useHostFollow();
  const fromDevice = useMessagesFromDevice();

  return useCallback(
    (agentId: string) =>
      follow(
        () =>
          fromDevice
            ? acts[ACT_KIND.POOL_ROWS_FOLLOW](chatRowsKey(agentId))
            : acts[ACT_KIND.AGENTS_MANAGER_CHAT_FOLLOW]({ agentId }),
        () => undefined,
      ),
    [acts, follow, fromDevice],
  );
}

export function useManagerChat(agentId: string, manager: boolean): HeldRead<AppManagerChat> {
  const followed = useChatFollowed();
  useFocusEffect(
    useCallback(() => (manager ? followed(agentId) : undefined), [followed, agentId, manager]),
  );

  const select = useMemo(() => (manager ? selectHeldChat(agentId) : notHeld), [agentId, manager]);

  return useHeld(select);
}

export function useOpenThreadSummary(
  agentId: string,
  root: string | undefined,
): ManagerChatThreadSummary | undefined {
  const select = useMemo(
    () => (root === undefined ? notHeld : selectHeldChatThread(agentId, root)),
    [agentId, root],
  );

  const held = useQuery({ ...appStateQuery, select }).data;

  return held?.kept === true ? undefined : held?.rows?.root?.thread;
}

export interface AgentBodyAtFirst {
  readonly held: boolean;
  readonly chatMessages: number | undefined;
  readonly transcriptMessages: number | undefined;
}

export function useAgentBodyHeldAtFirst(
  agentId: string,
  manager: boolean | undefined,
): AgentBodyAtFirst {
  const queryClient = useQueryClient();

  const [body] = useState((): AgentBodyAtFirst => {
    const state = queryClient.getQueryData(appStateQuery.queryKey);

    if (state === undefined)
      return { held: false, chatMessages: undefined, transcriptMessages: undefined };

    const chatRows = selectHeldChat(agentId)(state)?.rows;
    const transcriptRows = selectTranscript(transcriptKey(agentId, undefined))(state)?.rows;
    const chat = chatRows !== undefined;

    const transcript = transcriptRows?.word !== undefined;

    return {
      held: manager === undefined ? chat || transcript : manager ? chat : transcript,
      chatMessages: chatRows?.messages.length,
      transcriptMessages: transcript ? transcriptRows?.messages.length : undefined,
    };
  });

  return body;
}

export function useCardManagerChat(agentId: string): AppHostRead<AppManagerChat> | undefined {
  const followed = useChatFollowed();

  useEffect(() => followed(agentId), [followed, agentId]);

  const select = useMemo(() => selectHeldChat(agentId), [agentId]);

  return useQuery({ ...appStateQuery, select }).data;
}

export function useManagerChatRetry(agentId: string): () => void {
  const acts = useHostActs();
  const fromDevice = useMessagesFromDevice();

  return useCallback(() => {
    const read = fromDevice
      ? acts[ACT_KIND.POOL_ROWS_RETRY](chatRowsKey(agentId))
      : acts[ACT_KIND.AGENTS_MANAGER_CHAT_RETRY]({ agentId });

    read.catch(logRefused("Reading the Manager's chat again"));
  }, [acts, agentId, fromDevice]);
}

function useServiceThreadFollow(agentId: string, root: string | undefined): void {
  const acts = useHostActs();
  const follow = useHostFollow();
  useFocusEffect(
    useCallback(
      () =>
        root === undefined
          ? undefined
          : follow(
              () => acts[ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_FOLLOW]({ agentId, root }),
              () => undefined,
            ),
      [acts, follow, agentId, root],
    ),
  );
}

function useDeviceThreadFollow(agentId: string, root: string | undefined): void {
  const acts = useHostActs();
  const follow = useHostFollow();
  useFocusEffect(
    useCallback(
      () =>
        root === undefined
          ? undefined
          : follow(
              () => acts[ACT_KIND.POOL_THREAD_FOLLOW]({ agentId, root }),
              () => undefined,
            ),
      [acts, follow, agentId, root],
    ),
  );
}

function useThreadOnDevice(agentId: string, root: string | undefined): boolean {
  const select = useMemo(
    () => (root === undefined ? notHeld : selectThreadOnDevice(agentId, root)),
    [agentId, root],
  );

  return useQuery({ ...appStateQuery, select }).data === true;
}

export function useManagerChatThread(
  agentId: string,
  root: string | undefined,
): HeldRead<AppManagerChatThread> {
  const fromDevice = useMessagesFromDevice();
  const onDevice = useThreadOnDevice(agentId, root);
  useDeviceThreadFollow(agentId, fromDevice ? root : undefined);
  useServiceThreadFollow(agentId, onDevice ? undefined : root);

  const select = useMemo(
    () => (root === undefined ? notHeld : selectHeldChatThread(agentId, root)),
    [agentId, root],
  );

  return useHeld(select);
}

export function useSoughtThread(
  agentId: string,
  message: string | undefined,
): HeldRead<AppManagerChatThread> {
  const fromDevice = useMessagesFromDevice();
  useDeviceThreadFollow(agentId, fromDevice ? message : undefined);
  useServiceThreadFollow(agentId, fromDevice ? undefined : message);

  const select = useMemo(
    () => (message === undefined ? notHeld : selectSoughtThread(agentId, message)),
    [agentId, message],
  );

  return useHeld(select);
}

export function useManagerChatThreadUnanswered(agentId: string, root: string): boolean {
  const select = useMemo(() => {
    const read = selectHeldChatThread(agentId, root);

    return (state: AppStateSnapshot) => read(state)?.failed === true;
  }, [agentId, root]);

  return useQuery({ ...appStateQuery, select }).data === true;
}

export function useManagerChatThreadRetry(agentId: string, root: string): () => void {
  const acts = useHostActs();
  const onDevice = useThreadOnDevice(agentId, root);

  return useCallback(() => {
    const kind = onDevice ? ACT_KIND.POOL_THREAD_RETRY : ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_RETRY;

    acts[kind]({ agentId, root }).catch(logRefused("Reading the thread again"));
  }, [acts, agentId, root, onDevice]);
}

function paused(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mediaReadFailed(agentId: string, pictureId: string, cause: unknown, again: boolean): void {
  const why = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);

  const next = again
    ? "it is tried again shortly"
    : "it is read again on the transcript's next change";

  console.error(
    `A picture the agent showed did not land (agent ${agentId}, picture ${pictureId}); ${next}. ${why}`,
  );
}

async function agentMediaSource(
  acts: ReturnType<typeof useHostActs>,
  agentId: string,
  pictureId: string,
  shown: PictureShown,
  callId: string | undefined,
): Promise<string> {
  if (callId === undefined) {
    const file = await serviceFile(acts, { owner: PICTURE_OWNER.AGENT, agentId, pictureId });

    return file.uri;
  }

  const picture = callId === undefined ? { agentId, pictureId } : { agentId, pictureId, callId };
  const askedAt = performance.now();
  const kept = keptMedia(AGENT_MEDIA_PREFIX, pictureId);

  if (kept !== undefined) {
    if (kept.kind === KEPT_MEDIA.PICTURE)
      shown(PRODUCT_PICTURE_FROM.KEPT, askedAt, { bytes: kept.bytes });

    return kept.uri;
  }

  const read = await acts[ACT_KIND.AGENTS_PICTURE]({ ...picture, playable: MP4_TYPE });

  if (!("base64" in read)) throw new Error(`The picture was not read: ${read.failure}.`);

  if (isPlayedType(read.contentType)) {
    return cachedPlayed(AGENT_MEDIA_PREFIX, pictureId, read.contentType, read.base64);
  }

  const written = await cachedPicture(AGENT_MEDIA_PREFIX, pictureId, read.contentType, read.base64);

  shown(PRODUCT_PICTURE_FROM.READ, askedAt, { bytes: base64Bytes(read.base64) });

  return written ?? `data:${read.contentType};base64,${read.base64}`;
}

export interface AgentMedia {
  readonly sources: ReadonlyMap<string, string | null>;
  readonly retry: (pictureId: string) => void;
}

export function useAgentMedia(
  agentId: string,
  ids: readonly string[],
  callId?: string,
): AgentMedia {
  const acts = useHostActs();
  const pictureShown = usePictureShownCount(PRODUCT_PICTURE_KIND.AGENT);

  const [shown, setShown] = useState<{
    readonly agentId: string;
    readonly sources: ReadonlyMap<string, string | null>;
  }>({ agentId, sources: new Map() });

  const stand = (pictureId: string, source: string | null | undefined) =>
    setShown((held) => {
      const sources = new Map(held.agentId === agentId ? held.sources : undefined);

      if (source === undefined) sources.delete(pictureId);
      else sources.set(pictureId, source);

      return { agentId, sources };
    });

  const [reads, setReads] = useState<MediaReads | undefined>(undefined);

  useEffect(() => {
    const standing = mediaReads({
      read: (pictureId) => agentMediaSource(acts, agentId, pictureId, pictureShown, callId),
      landed: (pictureId, source) => stand(pictureId, source),
      failed: (pictureId, cause, again) => {
        mediaReadFailed(agentId, pictureId, cause, again);

        if (!again) stand(pictureId, null);
      },
      pause: paused,
    });

    setReads(standing);

    return () => standing.stop();
  }, [acts, agentId, pictureShown, callId]);

  useEffect(() => reads?.ask(ids), [reads, ids]);

  useEffect(() => {
    const asked = new Set(ids);
    const loose = [...shown.sources.keys()].filter((id) => !asked.has(id));
    const over = shown.sources.size - MEDIA_KEPT;

    if (over <= 0 || loose.length === 0) return;
    const gone = loose.slice(0, over);
    reads?.forget(gone);
    setShown((held) => {
      const sources = new Map(held.sources);

      for (const id of gone) sources.delete(id);

      return { agentId: held.agentId, sources };
    });
  }, [ids, shown, reads]);

  const retry = (pictureId: string) => {
    stand(pictureId, undefined);
    reads?.ask([pictureId]);
  };

  return { sources: shown.agentId === agentId ? shown.sources : NO_SOURCES, retry };
}

export function useSentFiles(files: readonly ShownFile[]): SentFileSources {
  const [written, setWritten] = useState<SentFiles>(new Map());
  const [round, setRound] = useState(0);
  const asked = useRef(new Map<string, Set<string>>());
  const standing = useRef(true);

  useEffect(() => {
    standing.current = true;

    return () => {
      standing.current = false;
    };
  }, []);

  useEffect(() => {
    const land = (message: string, key: string, source: string | null) => {
      if (!standing.current) return;

      setWritten((held) => {
        const next = new Map(held);
        next.set(message, new Map(held.get(message)).set(key, source));

        return next;
      });
    };

    for (const { message, file } of files) {
      const keys = asked.current.get(message) ?? new Set<string>();

      if (keys.has(file.key) || file.base64 === undefined) continue;
      keys.add(file.key);
      asked.current.set(message, keys);

      cachedFile(SENT_FILE_PREFIX, message, file.name, file.mediaType, file.base64, file.key).then(
        (source) => land(message, file.key, source),
        (cause: unknown) => {
          console.error(`A file sent to the agent was not written (message ${message}). ${cause}`);
          land(message, file.key, null);
        },
      );
    }
  }, [files, round]);

  const retry = useCallback((message: string, key: string) => {
    asked.current.get(message)?.delete(key);
    setWritten((held) => {
      const next = new Map(held);
      const kept = new Map(held.get(message));
      kept.delete(key);
      next.set(message, kept);

      return next;
    });
    setRound((at) => at + 1);
  }, []);

  const source = useCallback(
    (message: string, key: string) => written.get(message)?.get(key),
    [written],
  );

  return useMemo(() => ({ source, retry }), [source, retry]);
}

interface HeldPart {
  readonly bytes: number;
  readonly read: WholePartRead;
}

type HeldParts = ReadonlyMap<string, ReadonlyMap<number, HeldPart>>;

function withPart(held: HeldParts, cut: AgentPartCut, read: WholePartRead): HeldParts {
  const message = new Map(held.get(cut.messageId)).set(cut.index, { bytes: cut.bytes, read });

  return new Map(held).set(cut.messageId, message);
}

export interface WholeParts {
  readonly read: (cut: AgentPartCut) => WholePartRead | undefined;
  readonly ask: (cuts: readonly AgentPartCut[]) => void;
}

export function useWholeParts(agentId: string, callId?: string): WholeParts {
  const acts = useHostActs();

  const held = useRef<{ readonly agentId: string; parts: HeldParts }>({
    agentId,
    parts: new Map(),
  });

  const [drawn, setDrawn] = useState<{ readonly agentId: string; readonly parts: HeldParts }>({
    agentId,
    parts: new Map(),
  });

  const ask = useCallback(
    (cuts: readonly AgentPartCut[]) => {
      if (held.current.agentId !== agentId) held.current = { agentId, parts: new Map() };

      const settle = (cut: AgentPartCut, read: WholePartRead) => {
        if (held.current.agentId !== agentId) return;
        held.current.parts = withPart(held.current.parts, cut, read);
        setDrawn({ agentId, parts: held.current.parts });
      };

      const land = (cut: AgentPartCut, read: WholePartRead) => {
        if (held.current.parts.get(cut.messageId)?.get(cut.index)?.bytes !== cut.bytes) return;
        settle(cut, read);
      };

      for (const cut of cuts) {
        if (held.current.parts.get(cut.messageId)?.get(cut.index)?.bytes === cut.bytes) continue;
        settle(cut, { state: WHOLE_PART.READING });

        const part = { agentId, messageId: cut.messageId, index: cut.index };

        acts[ACT_KIND.AGENTS_PART](callId === undefined ? part : { ...part, callId }).then(
          (answer) =>
            land(
              cut,
              "part" in answer
                ? { state: WHOLE_PART.WHOLE, part: answer.part }
                : { state: WHOLE_PART.FAILED },
            ),
          (cause: unknown) => {
            logRefused("A part of the transcript")(cause);
            land(cut, { state: WHOLE_PART.FAILED });
          },
        );
      }
    },
    [acts, agentId, callId],
  );

  const parts = drawn.agentId === agentId ? drawn.parts : undefined;

  const read = useCallback(
    (cut: AgentPartCut) => {
      const part = parts?.get(cut.messageId)?.get(cut.index);

      return part?.bytes === cut.bytes ? part.read : undefined;
    },
    [parts],
  );

  return useMemo(() => ({ read, ask }), [read, ask]);
}

type PageRead =
  | { readonly reading: true }
  | { readonly html: string; readonly title: string; readonly version: number }
  | { readonly failed: true };

export const PAGE_NEWEST = "newest";

export interface PageHtml {
  readonly read: PageRead;
  readonly again: () => void;
}

export function usePageHtml(
  place: PagePlace | undefined,
  pageId: string,
  version: number | typeof PAGE_NEWEST | undefined,
): PageHtml {
  const acts = useHostActs();
  const [read, setRead] = useState<PageRead>({ reading: true });
  const standing = useRef<number | undefined>(undefined);
  const drawnPage = useRef<string | undefined>(undefined);
  const [asked, setAsked] = useState(0);
  const again = useCallback(() => setAsked((was) => was + 1), []);
  const opened = useRef({ place, pageId });
  const newestDrawn = useRef<number | undefined>(undefined);
  useEffect(() => {
    opened.current = { place, pageId };
  }, [place, pageId]);
  useEffect(() => {
    let current = true;

    if (version !== PAGE_NEWEST && version !== undefined && version === standing.current) return;
    const kept = drawnPage.current === pageId;

    if (!kept) {
      setRead({ reading: true });
      drawnPage.current = undefined;
      newestDrawn.current = undefined;
    }

    standing.current = undefined;

    if (place === undefined || version === undefined) return;
    let landed = false;
    let keptDrawn = kept;

    const draw = (page: {
      readonly html: string;
      readonly title: string;
      readonly version: number;
    }) => {
      standing.current = page.version;
      drawnPage.current = pageId;
      setRead({ html: page.html, title: page.title, version: page.version });
    };

    if (!kept && version === PAGE_NEWEST) {
      acts[ACT_KIND.TASKS_PAGE_HTML]({ place, pageId, kept: true }).then((answer) => {
        if (!current || landed || !("page" in answer)) return;
        keptDrawn = true;
        draw(answer.page);
      }, logRefused("The kept page"));
    }

    const outlives = () =>
      version === PAGE_NEWEST && opened.current.place === place && opened.current.pageId === pageId;

    const named = version === PAGE_NEWEST ? {} : { version };

    const failed = () => {
      if (!keptDrawn && version !== PAGE_NEWEST) setRead({ failed: true });
    };

    acts[ACT_KIND.TASKS_PAGE_HTML]({ place, pageId, ...named }).then(
      (answer) => {
        if (!current) {
          if (outlives() && "page" in answer && answer.page.version >= (standing.current ?? 0)) {
            newestDrawn.current = answer.page.version;
            draw(answer.page);
          }

          return;
        }

        landed = true;

        if (!("page" in answer)) {
          failed();

          return;
        }

        if (answer.page.version < (newestDrawn.current ?? 0)) return;

        if (version === PAGE_NEWEST) newestDrawn.current = answer.page.version;
        draw(answer.page);
      },
      (cause: unknown) => {
        logRefused("The page")(cause);
        landed = true;

        if (current) failed();
      },
    );

    return () => {
      current = false;
    };
  }, [acts, place, pageId, version, asked]);

  return { read, again };
}

export function useOlderPages(
  agentId: string,
  before: string | undefined,
  callId?: string,
): OlderPages | undefined {
  const acts = useHostActs();

  const ask = useCallback(
    (at: string) =>
      acts[ACT_KIND.AGENTS_TRANSCRIPT_OLDER]({ ...transcriptKey(agentId, callId), before: at }),
    [acts, agentId, callId],
  );

  return useOlderReads(agentId, before, ask, "An older page of the transcript");
}

export interface ChatPaged {
  readonly chat: AppManagerChat | undefined;
  readonly older: OlderPages | undefined;
}

export function useOlderChatPages(agentId: string, held: AppManagerChat | undefined): ChatPaged {
  const acts = useHostActs();
  const fromDevice = useMessagesFromDevice();

  const device = useCallback(
    () => acts[ACT_KIND.POOL_ROWS_OLDER](chatRowsKey(agentId)),
    [acts, agentId],
  );

  const service = useCallback(
    (before: number) => acts[ACT_KIND.AGENTS_MANAGER_CHAT_OLDER]({ agentId, before }),
    [acts, agentId],
  );

  const { read: chat, ask } = usePagedToStart(
    agentId,
    held,
    fromDevice ? device : undefined,
    service,
  );

  const older = useOlderReads(agentId, chat?.before, ask, "An older page of the Manager's chat");

  return { chat, older };
}

export function useThreadPaged(
  agentId: string,
  root: string,
  held: AppManagerChatThread | undefined,
): PagedToStart<AppManagerChatThread> {
  const acts = useHostActs();
  const onDevice = useThreadOnDevice(agentId, root);

  const device = useCallback(
    () => acts[ACT_KIND.POOL_THREAD_OLDER]({ agentId, root }),
    [acts, agentId, root],
  );

  const service = useCallback(
    (before: number) => acts[ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_OLDER]({ agentId, root, before }),
    [acts, agentId, root],
  );

  return usePagedToStart(`${agentId}/${root}`, held, onDevice ? device : undefined, service);
}

function useOlderReads<Before extends string | number>(
  agentId: string,
  before: Before | undefined,
  ask: (before: Before) => Promise<AgentTranscriptOlderAnswer>,
  what: string,
): OlderPages | undefined {
  const [reads] = useState(() => olderReads<Before>());
  useSyncExternalStore(reads.subscribe, reads.now);

  const read = useCallback(
    (again: boolean) => {
      if (before === undefined) return;

      reads.ask(agentId, before, again, () =>
        ask(before).then(olderAnswerStanding, (cause: unknown) => {
          logRefused(what)(cause);

          return OLDER_READ.FAILED;
        }),
      );
    },
    [reads, ask, agentId, before, what],
  );

  useEffect(() => reads.moved(agentId, before), [reads, agentId, before]);

  if (before === undefined) return undefined;
  const standing = reads.standing(agentId, before);

  return {
    reading: standing === OLDER_READ.READING,
    failed: standing === OLDER_READ.FAILED,
    onRead: () => read(false),
    onRetry: () => read(true),
  };
}

interface GapAsks {
  readonly agentId: string;
  readonly asked: ReadonlyMap<GapCursor, GapAsked>;
}

const GAP_ASKED = {
  READING: "reading",
  FAILED: "failed",
  ANSWERED: "answered",
} as const;

type GapAsked = (typeof GAP_ASKED)[keyof typeof GAP_ASKED];

function useGapReads(
  agentId: string,
  ask: (before: GapCursor) => Promise<AgentTranscriptOlderAnswer>,
  what: string,
): GapReads {
  const [asks, setAsks] = useState<GapAsks>({ agentId, asked: new Map() });
  const held = useRef(asks);

  const settle = useCallback(
    (before: GapCursor, asked: GapAsked) => {
      const was = held.current;
      const from = was.agentId === agentId ? was.asked : new Map<GapCursor, GapAsked>();
      const next = { agentId, asked: new Map(from).set(before, asked) };
      held.current = next;
      setAsks(next);
    },
    [agentId],
  );

  const read = useCallback(
    (before: GapCursor, again: boolean) => {
      const was = held.current;
      const asked = was.agentId === agentId ? was.asked.get(before) : undefined;

      if (asked !== undefined && !(again && asked === GAP_ASKED.FAILED)) return;
      settle(before, GAP_ASKED.READING);

      ask(before).then(
        (answer) => settle(before, "failure" in answer ? GAP_ASKED.FAILED : GAP_ASKED.ANSWERED),
        (cause: unknown) => {
          logRefused(what)(cause);
          settle(before, GAP_ASKED.FAILED);
        },
      );
    },
    [agentId, ask, settle, what],
  );

  const here = asks.agentId === agentId ? asks.asked : undefined;

  return useMemo(
    () => ({
      standing: (before: GapCursor) => {
        const asked = here?.get(before);

        return asked === GAP_ASKED.READING
          ? GAP_STANDING.READING
          : asked === GAP_ASKED.FAILED
            ? GAP_STANDING.FAILED
            : GAP_STANDING.WAITING;
      },
      onRead: (before: GapCursor) => read(before, false),
      onRetry: (before: GapCursor) => read(before, true),
    }),
    [here, read],
  );
}

export function useTranscriptGaps(agentId: string, callId?: string): GapReads {
  const acts = useHostActs();

  const ask = useCallback(
    (before: GapCursor) =>
      acts[ACT_KIND.AGENTS_TRANSCRIPT_OLDER]({
        ...transcriptKey(agentId, callId),
        before: String(before),
      }),
    [acts, agentId, callId],
  );

  return useGapReads(agentId, ask, "Earlier messages of the transcript");
}

export function useChatGaps(agentId: string): GapReads {
  const acts = useHostActs();

  const ask = useCallback(
    (before: GapCursor) =>
      acts[ACT_KIND.AGENTS_MANAGER_CHAT_OLDER]({ agentId, before: Number(before) }),
    [acts, agentId],
  );

  return useGapReads(agentId, ask, "Earlier messages of the Manager's chat");
}

export function useThreadGaps(agentId: string, older: OlderAsk): GapReads {
  const ask = useCallback((before: GapCursor) => older(Number(before)), [older]);

  return useGapReads(agentId, ask, "Earlier replies of the thread");
}

export function useTranscriptRetry(agentId: string, callId?: string): () => void {
  const acts = useHostActs();

  return useCallback(() => {
    acts[ACT_KIND.AGENTS_TRANSCRIPT_RETRY](transcriptKey(agentId, callId)).catch(
      logRefused("Reading the transcript again"),
    );
  }, [acts, agentId, callId]);
}
