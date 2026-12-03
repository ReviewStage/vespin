import { SENTRY_SEND_SPAN } from "@repo/features/sentry-tracing";
import {
  TERMINAL_CONNECTION,
  TERMINAL_REFUSAL,
  type TerminalConnection,
  type TerminalRefusal,
} from "@repo/features/terminal-acts";
import { ACT_KIND } from "@repo/host/acts";
import { useWait } from "@repo/ui";
import {
  type LocalStripTab,
  localTab,
  STRIP_TAB_KIND,
  sameTab,
  type TerminalStripTab,
  terminalTab,
} from "@repo/ui/tab-strip-model";
import { absurd, Duration, Effect } from "effect";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { askAct, tellAct } from "../act.js";
import { tracedSend } from "../send-traces.js";
import { type HeldAction, type HeldShell, nextShellTitle, TerminalsHeld } from "./terminal-held.js";
import { TERMINAL_STATE, TERMINAL_UNREACHED, type TerminalState } from "./terminal-model.js";
import {
  SERVICE_UNREACHED,
  type ShellLink,
  TERMINAL_KIND,
  type TerminalKind,
  TerminalSession,
  TerminalSessions,
} from "./terminal-session.js";
import type { SidePanelControl } from "./use-side-panel.js";
import { type TerminalView, useTerminalView } from "./use-terminal-view.js";
import { useSandboxOpen } from "./use-workspace-agents.js";
import { useWindowAccount } from "./window-account.js";

const OPENING_RETRY = {
  FIRST: Duration.seconds(1),
  LONGEST: Duration.seconds(30),
} as const;

function openingWait(asked: number): Duration.Duration {
  return Duration.min(
    Duration.times(OPENING_RETRY.FIRST, 2 ** Math.max(asked - 1, 0)),
    OPENING_RETRY.LONGEST,
  );
}

export interface Terminals {
  readonly held: TerminalsHeld;
  readonly sessions: TerminalSessions;
}

function createTerminals(): Terminals {
  return { held: new TerminalsHeld(), sessions: new TerminalSessions() };
}

export const TerminalsContext = createContext<Terminals>(createTerminals());

export function useTerminalsOwner(account: string | undefined): void {
  const { held, sessions } = useContext(TerminalsContext);
  useLayoutEffect(() => {
    sessions.own(account);
    held.own(account);
  }, [held, sessions, account]);
}

export function useHeldTerminalTabs(tabs: readonly TerminalStripTab[] | undefined): void {
  const { held } = useContext(TerminalsContext);
  const account = useWindowAccount();
  useLayoutEffect(() => {
    for (const tab of tabs ?? []) {
      const shells = held.of(account, TERMINAL_KIND.CLOUD, tab.terminal);

      if (shells.some((each) => each.shell === tab.shell)) continue;
      held.set(account, TERMINAL_KIND.CLOUD, tab.terminal, [
        ...shells,
        { shell: tab.shell, title: tab.title },
      ]);
    }
  }, [held, account, tabs]);
}

function cloudStateOf(
  connection: TerminalConnection,
  code: number | undefined,
): TerminalState | undefined {
  switch (connection) {
    case TERMINAL_CONNECTION.CONNECTING:
      return { kind: TERMINAL_STATE.CONNECTING };
    case TERMINAL_CONNECTION.ATTACHED:
      return { kind: TERMINAL_STATE.ATTACHED };
    case TERMINAL_CONNECTION.RECONNECTING:
      return { kind: TERMINAL_STATE.RECONNECTING };
    case TERMINAL_CONNECTION.IDLE:
      return { kind: TERMINAL_STATE.IDLE };
    case TERMINAL_CONNECTION.STOPPED:
      return { kind: TERMINAL_STATE.STOPPED };
    case TERMINAL_CONNECTION.STARTING:
      return { kind: TERMINAL_STATE.STARTING };
    case TERMINAL_CONNECTION.EXITED:
      return { kind: TERMINAL_STATE.EXITED, code };
    case TERMINAL_CONNECTION.GONE:
      return undefined;
    case TERMINAL_CONNECTION.UNAVAILABLE:
      return { kind: TERMINAL_STATE.UNREACHABLE, why: TERMINAL_UNREACHED.RELAY };
  }
}

function refusedState(refused: TerminalRefusal): TerminalState | undefined {
  switch (refused) {
    case TERMINAL_REFUSAL.SANDBOX_STOPPED:
      return { kind: TERMINAL_STATE.STOPPED };
    case TERMINAL_REFUSAL.AGENT_NOT_READY:
      return { kind: TERMINAL_STATE.STARTING };
    case TERMINAL_REFUSAL.NOT_FOUND:
      return { kind: TERMINAL_STATE.UNREACHABLE, why: TERMINAL_UNREACHED.NOT_FOUND };
    case TERMINAL_REFUSAL.SANDBOX_UNANSWERED:
      return { kind: TERMINAL_STATE.UNREACHABLE, why: TERMINAL_UNREACHED.SANDBOX };
    case TERMINAL_REFUSAL.SANDBOX_SNAPSHOT_GONE:
      return { kind: TERMINAL_STATE.UNREACHABLE, why: TERMINAL_UNREACHED.SNAPSHOT_GONE };
    case TERMINAL_REFUSAL.UNANSWERED:
      return SERVICE_UNREACHED;
    case TERMINAL_REFUSAL.GONE:
      return undefined;
  }
}

function refusedOrGone(refused: TerminalRefusal, onGone: () => void): TerminalState {
  const next = refusedState(refused);

  if (next === undefined) onGone();

  return next ?? { kind: TERMINAL_STATE.CONNECTING };
}

function holdShellId(
  held: TerminalsHeld,
  account: string | undefined,
  agentId: string,
  shell: string,
  terminal: string,
): void {
  held.set(
    account,
    TERMINAL_KIND.CLOUD,
    agentId,
    held
      .of(account, TERMINAL_KIND.CLOUD, agentId)
      .map((each) => (each.shell === shell ? { ...each, terminal } : each)),
  );
}

function cloudLink(
  held: TerminalsHeld,
  account: string | undefined,
  agentId: string,
  shell: string,
  onGone: () => void,
): ShellLink {
  return {
    agentId,
    get readOnly() {
      const found = held
        .of(account, TERMINAL_KIND.CLOUD, agentId)
        .find((each) => each.shell === shell);

      return found?.action !== undefined;
    },
    open: async () => {
      const made = await askAct(ACT_KIND.TERMINAL_CREATE, { agentId });

      if ("failure" in made) return { state: refusedOrGone(made.failure, onGone) };
      holdShellId(held, account, agentId, shell, made.terminal.id);

      return { terminalId: made.terminal.id };
    },
    attach: (terminalId, size) =>
      askAct(ACT_KIND.TERMINAL_ATTACH, { agentId, terminalId, ...size }).then(
        () => ({ asked: true }),
        () => ({ state: SERVICE_UNREACHED }),
      ),
    stateOf: cloudStateOf,
    ended: (session) => session.replace(),
    resume: async () => {
      const resumed = await askAct(ACT_KIND.TERMINAL_RESUME, { agentId });

      return "failure" in resumed ? refusedOrGone(resumed.failure, onGone) : undefined;
    },
    close: (terminalId) => tellAct(ACT_KIND.TERMINAL_KILL, { agentId, terminalId }),
  };
}

function cloudSession(
  held: TerminalsHeld,
  account: string | undefined,
  agentId: string,
  shell: string,
  onGone: () => void,
): TerminalSession {
  const found = held.of(account, TERMINAL_KIND.CLOUD, agentId).find((each) => each.shell === shell);

  return new TerminalSession(cloudLink(held, account, agentId, shell, onGone), found?.terminal);
}

function localLink(agentId: string): ShellLink {
  const close = (terminalId: string) => tellAct(ACT_KIND.MAC_SHELL_CLOSE, { agentId, terminalId });

  return {
    agentId,
    open: (size) =>
      tracedSend(SENTRY_SEND_SPAN.LOCAL_TERMINAL_OPEN, async () => {
        const mirrored = await askAct(ACT_KIND.MAC_SHELL_MIRROR, { agentId }).catch(
          () => undefined,
        );

        if (mirrored === undefined) {
          return { state: { kind: TERMINAL_STATE.UNREACHABLE, why: TERMINAL_UNREACHED.MIRROR } };
        }

        const made = await askAct(ACT_KIND.MAC_SHELL_OPEN, {
          agentId,
          folder: mirrored.folder,
          ...size,
        }).catch(() => undefined);

        if (made === undefined) {
          return { state: { kind: TERMINAL_STATE.UNREACHABLE, why: TERMINAL_UNREACHED.SHELL } };
        }

        return { terminalId: made.terminalId };
      }),
    attach: (terminalId, size) =>
      askAct(ACT_KIND.MAC_SHELL_ATTACH, { agentId, terminalId, ...size }).then(
        () => ({ asked: true }),
        () => ({ state: { kind: TERMINAL_STATE.UNREACHABLE, why: TERMINAL_UNREACHED.SHELL } }),
      ),
    stateOf: (connection, code) =>
      connection === TERMINAL_CONNECTION.EXITED
        ? { kind: TERMINAL_STATE.EXITED, code }
        : { kind: TERMINAL_STATE.ATTACHED },
    ended: (session) => {
      if (session.terminalId !== undefined) close(session.terminalId);
      session.replace();
    },
    close,
  };
}

function localRunLink(agentId: string): ShellLink {
  return {
    agentId,
    readOnly: true,
    attach: (terminalId, size) =>
      askAct(ACT_KIND.MAC_SHELL_ATTACH, { agentId, terminalId, ...size }).then(
        () => ({ asked: true }),
        () => ({ state: { kind: TERMINAL_STATE.UNREACHABLE, why: TERMINAL_UNREACHED.SHELL } }),
      ),
    stateOf: (connection, code) =>
      connection === TERMINAL_CONNECTION.EXITED
        ? { kind: TERMINAL_STATE.EXITED, code }
        : { kind: TERMINAL_STATE.ATTACHED },
    ended: () => undefined,
    close: (terminalId) => tellAct(ACT_KIND.MAC_SHELL_CLOSE, { agentId, terminalId }),
  };
}

function localSession(
  held: TerminalsHeld,
  account: string | undefined,
  agentId: string,
  shell: string,
): TerminalSession {
  const found = held.of(account, TERMINAL_KIND.LOCAL, agentId).find((each) => each.shell === shell);

  return found?.action !== undefined && found.terminal !== undefined
    ? new TerminalSession(localRunLink(agentId), found.terminal)
    : new TerminalSession(localLink(agentId), undefined);
}

export type ShellTab = TerminalStripTab | LocalStripTab;

type Shell = {
  readonly kind: TerminalKind;
  readonly agentId: string;
  readonly shell: string;
};

function shellOf(tab: ShellTab): Shell {
  switch (tab.kind) {
    case STRIP_TAB_KIND.TERMINAL:
      return { kind: TERMINAL_KIND.CLOUD, agentId: tab.terminal, shell: tab.shell };
    case STRIP_TAB_KIND.LOCAL:
      return { kind: TERMINAL_KIND.LOCAL, agentId: tab.local, shell: tab.shell };
    default:
      return absurd(tab);
  }
}

function tabOf(kind: TerminalKind, agentId: string, held: HeldShell): ShellTab {
  return kind === TERMINAL_KIND.CLOUD
    ? terminalTab(agentId, held.shell, held.title)
    : localTab(agentId, held.shell, held.title);
}

function mintedTab(
  held: TerminalsHeld,
  account: string | undefined,
  kind: TerminalKind,
  agentId: string,
): ShellTab {
  const shells = held.of(account, kind, agentId);
  const made: HeldShell = { shell: crypto.randomUUID(), title: nextShellTitle(kind, shells) };
  held.set(account, kind, agentId, [...shells, made]);

  return tabOf(kind, agentId, made);
}

export function useCloudTerminalTab(): (agentId: string) => ShellTab {
  const { held } = useContext(TerminalsContext);
  const account = useWindowAccount();

  return useCallback(
    (agentId) => {
      const newest = held.of(account, TERMINAL_KIND.CLOUD, agentId).at(-1);

      return newest === undefined
        ? mintedTab(held, account, TERMINAL_KIND.CLOUD, agentId)
        : tabOf(TERMINAL_KIND.CLOUD, agentId, newest);
    },
    [held, account],
  );
}

export function useTerminalTabSession(
  tab: ShellTab,
  shown: boolean,
  onGone: () => void,
): TerminalView {
  const { held, sessions } = useContext(TerminalsContext);
  const account = useWindowAccount();
  const { kind, agentId, shell } = shellOf(tab);
  const gone = useRef(onGone);
  useLayoutEffect(() => {
    gone.current = onGone;
  });

  const session = useMemo(
    () =>
      sessions.session(account, kind, agentId, shell, () =>
        kind === TERMINAL_KIND.CLOUD
          ? cloudSession(held, account, agentId, shell, () => gone.current())
          : localSession(held, account, agentId, shell),
      ),
    [held, sessions, account, kind, agentId, shell],
  );

  const view = useTerminalView(session, shown);
  const sandboxOpen = useSandboxOpen(kind === TERMINAL_KIND.CLOUD ? agentId : null);
  const retry = useWait();
  const askedOpen = useRef<{ readonly session: typeof session; readonly asked: number }>(undefined);
  useEffect(() => {
    if (!shown || sandboxOpen !== true || view.state.kind !== TERMINAL_STATE.STARTING) return;
    const asked = askedOpen.current?.session === session ? askedOpen.current.asked : 0;
    askedOpen.current = { session, asked: asked + 1 };

    if (asked === 0) return session.connect();
    retry.start(
      Effect.andThen(
        Effect.sleep(openingWait(asked)),
        Effect.sync(() => {
          if (session.state.kind === TERMINAL_STATE.STARTING) session.connect();
        }),
      ),
    );

    return retry.stop;
  }, [shown, sandboxOpen, view.state, session, retry]);

  return view;
}

export function useOpenTerminalTab(
  kind: TerminalKind,
  sidePanel: Pick<SidePanelControl, "onChoose" | "terminals" | "locals" | "viewedAt">,
  onShown: () => void,
): (agentId: string, fresh: boolean) => void {
  const { held: kept } = useContext(TerminalsContext);
  const account = useWindowAccount();
  const { onChoose, terminals, locals, viewedAt } = sidePanel;

  return useCallback(
    (agentId, fresh) => {
      const held = kept.of(account, kind, agentId);

      const open = (kind === TERMINAL_KIND.CLOUD ? terminals : locals).filter(
        (tab) => shellOf(tab).agentId === agentId,
      );

      if (fresh || held.length === 0) {
        onChoose(mintedTab(kept, account, kind, agentId));
      } else if (open.length > 0) {
        const at = (tab: ShellTab) =>
          viewedAt.find((each) => sameTab(each.tab, tab))?.at ?? Number.NEGATIVE_INFINITY;

        onChoose(open.reduce((latest, tab) => (at(tab) > at(latest) ? tab : latest)));
      } else {
        for (const each of held) onChoose(tabOf(kind, agentId, each));
      }

      onShown();
    },
    [kind, kept, account, onChoose, terminals, locals, viewedAt, onShown],
  );
}

export function useShowShellTab(
  sidePanel: Pick<SidePanelControl, "onChoose">,
  onShown: () => void,
): (
  agentId: string,
  terminal: {
    readonly id: string;
    readonly title: string;
    readonly action?: HeldAction | undefined;
    readonly kind?: TerminalKind | undefined;
  },
) => void {
  const { held: kept } = useContext(TerminalsContext);
  const account = useWindowAccount();
  const { onChoose } = sidePanel;

  return useCallback(
    (agentId, terminal) => {
      const kind = terminal.kind ?? TERMINAL_KIND.CLOUD;
      const shells = kept.of(account, kind, agentId);
      const found = shells.find((each) => each.terminal === terminal.id);

      const entry: HeldShell = {
        shell: found?.shell ?? crypto.randomUUID(),
        title: found?.title ?? terminal.title,
        terminal: terminal.id,
        ...(terminal.action !== undefined && { action: terminal.action }),
      };

      kept.set(
        account,
        kind,
        agentId,
        found === undefined
          ? [...shells, entry]
          : shells.map((each) => (each === found ? entry : each)),
      );
      onChoose(tabOf(kind, agentId, entry));
      onShown();
    },
    [kept, account, onChoose, onShown],
  );
}

export function useEndTerminalTab(): (tab: ShellTab) => void {
  const { held, sessions } = useContext(TerminalsContext);
  const account = useWindowAccount();

  return useCallback(
    (tab) => {
      const { kind, agentId, shell } = shellOf(tab);
      held.set(
        account,
        kind,
        agentId,
        held.of(account, kind, agentId).filter((each) => each.shell !== shell),
      );
      sessions.end(account, kind, agentId, [shell]);
    },
    [held, sessions, account],
  );
}
