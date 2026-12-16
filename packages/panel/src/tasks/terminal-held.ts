import { looseTaskSectionIconSchema } from "@repo/features/task-section-wire";
import { Store, useSelector } from "@tanstack/react-store";
import { Option, Schema } from "effect";
import { TERMINAL_KIND, type TerminalKind } from "./terminal-session.js";

const HELD_KEY = "vespin.terminals";

const LOCAL_TITLE_WORD = "Local";

const heldActionSchema = Schema.Struct({
  id: Schema.String,
  icon: Schema.optional(looseTaskSectionIconSchema),
});

export type HeldAction = typeof heldActionSchema.Type;

const heldShellSchema = Schema.Struct({
  shell: Schema.String,
  title: Schema.String,
  terminal: Schema.optional(Schema.String),
  action: Schema.optional(heldActionSchema),
});

export type HeldShell = typeof heldShellSchema.Type;

const heldByAgentSchema = Schema.Record(Schema.String, Schema.Array(heldShellSchema));

const heldShellsSchema = Schema.Struct({
  [TERMINAL_KIND.CLOUD]: heldByAgentSchema,
  [TERMINAL_KIND.LOCAL]: heldByAgentSchema,
});

export type HeldShells = typeof heldShellsSchema.Type;

const keptShellsSchema = Schema.Struct({
  [TERMINAL_KIND.CLOUD]: heldByAgentSchema,
  [TERMINAL_KIND.LOCAL]: heldByAgentSchema,
  account: Schema.optional(Schema.String),
  accounts: Schema.optional(Schema.Record(Schema.String, heldShellsSchema)),
});

const keptShellsJson = Schema.fromJsonString(keptShellsSchema);

interface HeldState {
  readonly accounts: ReadonlyMap<string | undefined, HeldShells>;
  readonly top: string | undefined;
  readonly unclaimed: HeldShells | undefined;
}

const NONE_HELD: HeldShells = { [TERMINAL_KIND.CLOUD]: {}, [TERMINAL_KIND.LOCAL]: {} };
const NOTHING_HELD: readonly HeldShell[] = [];

const NONE_KEPT: HeldState = { accounts: new Map(), top: undefined, unclaimed: undefined };

type HeldByAgent = HeldShells[typeof TERMINAL_KIND.CLOUD];

function runShellsOnly(byAgent: HeldByAgent): HeldByAgent {
  return Object.fromEntries(
    Object.entries(byAgent).flatMap(([agentId, shells]) => {
      const runs = shells.filter(
        (shell) => shell.action !== undefined && shell.terminal !== undefined,
      );

      return runs.length === 0 ? [] : [[agentId, runs] as const];
    }),
  );
}

function keptShells(shells: HeldShells): HeldShells {
  return { ...shells, [TERMINAL_KIND.CLOUD]: runShellsOnly(shells[TERMINAL_KIND.CLOUD]) };
}

function readHeld(): HeldState {
  try {
    const decoded = Schema.decodeUnknownOption(keptShellsJson)(
      window.sessionStorage.getItem(HELD_KEY),
    );

    if (Option.isNone(decoded)) return NONE_KEPT;
    const { cloud, local, account, accounts } = decoded.value;
    const top = keptShells({ [TERMINAL_KIND.CLOUD]: cloud, [TERMINAL_KIND.LOCAL]: local });

    if (accounts === undefined) return { ...NONE_KEPT, unclaimed: top };

    const others = Object.entries(accounts).flatMap(([key, shells]) =>
      key === account ? [] : [[key, keptShells(shells)] as const],
    );

    return {
      accounts: new Map<string | undefined, HeldShells>([...others, [account, top]]),
      top: account,
      unclaimed: undefined,
    };
  } catch {
    return NONE_KEPT;
  }
}

function writeHeld(state: HeldState): void {
  const top = state.accounts.get(state.top) ?? NONE_HELD;

  const accounts = Object.fromEntries(
    [...state.accounts].flatMap(([key, shells]) =>
      key === undefined || key === state.top ? [] : [[key, shells] as const],
    ),
  );

  const kept = { ...top, ...(state.top !== undefined && { account: state.top }), accounts };

  try {
    window.sessionStorage.setItem(HELD_KEY, Schema.encodeSync(keptShellsJson)(kept));
  } catch {}
}

function ownedOf(state: HeldState, account: string | undefined): HeldShells {
  return state.accounts.get(account) ?? state.unclaimed ?? NONE_HELD;
}

function claimed(state: HeldState, account: string | undefined): HeldState {
  if (state.unclaimed === undefined) return state;

  const accounts = state.accounts.has(account)
    ? state.accounts
    : new Map(state.accounts).set(account, state.unclaimed);

  return { ...state, accounts, unclaimed: undefined };
}

export class TerminalsHeld {
  readonly all = new Store<HeldState>(readHeld());

  #write(next: HeldState): void {
    writeHeld(next);
    this.all.setState(() => next);
  }

  of(account: string | undefined, kind: TerminalKind, agentId: string): readonly HeldShell[] {
    return ownedOf(this.all.state, account)[kind][agentId] ?? NOTHING_HELD;
  }

  set(
    account: string | undefined,
    kind: TerminalKind,
    agentId: string,
    shells: readonly HeldShell[],
  ): void {
    const state = claimed(this.all.state, account);
    const owned = ownedOf(state, account);
    const { [agentId]: _was, ...others } = owned[kind];

    const next = {
      ...owned,
      [kind]: shells.length === 0 ? others : { ...others, [agentId]: shells },
    };

    this.#write({ ...state, accounts: new Map(state.accounts).set(account, next) });
  }

  own(account: string | undefined): void {
    const state = account === undefined ? this.all.state : claimed(this.all.state, account);

    if (state === this.all.state && state.top === account) return;
    this.#write({ ...state, top: account });
  }
}

export function useHeldShells(
  held: TerminalsHeld,
  account: string | undefined,
  kind: TerminalKind,
  agentId: string,
): readonly HeldShell[] {
  return useSelector(held.all, (all) => ownedOf(all, account)[kind][agentId] ?? NOTHING_HELD);
}

export function useOwnedShells(held: TerminalsHeld, account: string | undefined): HeldShells {
  return useSelector(held.all, (all) => ownedOf(all, account));
}

export function holdsShell(
  owned: HeldShells,
  kind: TerminalKind,
  agentId: string,
  shell: string,
): boolean {
  return owned[kind][agentId]?.some((each) => each.shell === shell) === true;
}

export function nextLocalTitle(shells: readonly HeldShell[]): string {
  const pattern = new RegExp(`^${LOCAL_TITLE_WORD} (\\d+)$`, "u");

  const highest = shells
    .map((shell) => Number(pattern.exec(shell.title)?.[1]))
    .reduce((most, each) => (Number.isFinite(each) ? Math.max(most, each) : most), 0);

  return `${LOCAL_TITLE_WORD} ${highest + 1}`;
}
