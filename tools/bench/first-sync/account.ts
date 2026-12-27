export const ACCOUNT = { ID: "user-dana", EMAIL: "dana@example.com" } as const;

export interface AccountSize {
  readonly tasks: number;
  readonly openTasks: number;
  readonly agents: number;
  readonly inboxOpen: number;
  readonly inboxSettled: number;
  readonly messagesAThread: number;
  readonly messageCharacters: number;
}

const LARGEST_ACCOUNT: AccountSize = {
  tasks: 13_148,
  openTasks: 1_295,
  agents: 12_247,
  inboxOpen: 468,
  inboxSettled: 25,
  messagesAThread: 4,
  messageCharacters: 817,
};

export function accountAt(scale: number): AccountSize {
  const scaled = (count: number) => Math.max(1, Math.round(count * scale));

  return {
    ...LARGEST_ACCOUNT,
    tasks: scaled(LARGEST_ACCOUNT.tasks),
    openTasks: scaled(LARGEST_ACCOUNT.openTasks),
    agents: scaled(LARGEST_ACCOUNT.agents),
    inboxOpen: scaled(LARGEST_ACCOUNT.inboxOpen),
  };
}

export const REPLICA = { MEMORY: "memory", KEPT: "kept" } as const;

export type Replica = (typeof REPLICA)[keyof typeof REPLICA];

export interface MainProcessAsk {
  readonly origin: string;
  readonly replica: Replica;
  readonly size: AccountSize;
}

export interface Stall {
  readonly at: number;
  readonly ms: number;
}

export interface FirstSync {
  readonly firstListMs: number;
  readonly firstSyncMs: number;
  readonly longestBlockMs: number;
  readonly longestBlockBeforeListMs: number;
  readonly blocksOver100: number;
  readonly blockedOver100Ms: number;
  readonly tasks: number;
  readonly agents: number;
  readonly stalls: readonly Stall[];
}
