import type { ListedAgent } from "@repo/features/agent-wire";
import type { ListedPullRequest, TaskPullRequests, TaskSummary } from "@repo/features/task-wire";
import type { Collection } from "@tanstack/db";
import type {
  AppHostRead,
  AppHostReads,
  AppState,
  HOST_READ_SLICE,
  HostReadKeyPath,
  HostReadSlice,
  KEYS_ON,
} from "./app-state.js";
import type {
  FollowKey,
  HostFollow,
  LiveFollowKind,
  LiveRetryKind,
  PortActKind,
} from "./contract/index.js";
import type { InboxRowsSource } from "./inbox-rows.js";

export type LiveReadName = keyof AppHostReads & HostReadSlice;

type LiveReadIds<Read extends LiveReadName> =
  (typeof HOST_READ_SLICE)[Read]["on"] extends typeof KEYS_ON.ROWS
    ? readonly []
    : HostReadKeyPath<Read>;

type FollowNamed<Kind extends LiveFollowKind> = Extract<HostFollow, { readonly kind: Kind }>;

export type LiveReadFollow<Read extends LiveReadName> = {
  [Kind in LiveFollowKind]: Read extends FollowNamed<Kind>["told"][number]
    ? {
        readonly kind: Kind;
        readonly key: FollowKey<FollowNamed<Kind>>;
        readonly retry?: LiveRetryKind<Kind>;
      }
    : never;
}[LiveFollowKind];

export type RetriedFollow<Read extends LiveReadName> = LiveReadFollow<Read> & {
  readonly retry: PortActKind;
};

export interface LiveReadAsked<
  Read extends LiveReadName,
  Follow extends LiveReadFollow<Read> = LiveReadFollow<Read>,
> {
  readonly ids: LiveReadIds<Read>;
  readonly follow?: Follow;
  readonly rests?: true;
}

export const SHELL_FIELDS = [
  "run",
  "settings",
  "account",
  "access",
  "update",
  "audio",
  "tasks",
  "agents",
  "syncApplied",
  "machineCommands",
  "notifications",
  "network",
  "sessionReplay",
  "portForwarding",
  "mirrors",
  "voiceCall",
  "permissionCoach",
] as const satisfies readonly (keyof AppState)[];

export type ShellState = Readonly<Pick<AppState, (typeof SHELL_FIELDS)[number]>>;

export interface ReadSource<Value> {
  readonly snapshot: () => Value;
  readonly subscribe: (listener: () => void) => () => void;
}

export interface LiveReadSource<Rows> extends ReadSource<AppHostRead<Rows> | undefined> {
  readonly retry: () => Promise<void>;
}

export interface TaskListRows {
  readonly tasks: TaskSummary;
  readonly agents: ListedAgent;
  readonly taskPullRequests: TaskPullRequests;
  readonly agentPullRequests: ListedPullRequest;
}

export type TaskListPart = keyof TaskListRows;

type TaskListRowCollections = {
  readonly [Part in TaskListPart]: Collection<TaskListRows[Part], string>;
};

export interface HostReadTransport {
  readonly liveRead: <Read extends LiveReadName>(
    read: Read,
    key: LiveReadAsked<Read>,
  ) => LiveReadSource<AppHostReads[Read]>;
  readonly taskList: TaskListRowCollections;
  readonly inboxRows: InboxRowsSource;
  readonly shell: ReadSource<ShellState>;
  readonly viewport?: never;
}
