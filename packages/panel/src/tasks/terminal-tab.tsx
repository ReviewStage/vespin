import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { countWords } from "@repo/features/words";
import { SHORTCUT_KEY } from "@repo/settings/shortcuts";
import {
  ANNOUNCE,
  Badge,
  BUTTON_VARIANT,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FILL_FLOW,
  Fill,
  IconButton,
  PaneBar,
  PlayIcon,
  Shortcut,
  TEXT_BUTTON_TONE,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  TextButton,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { STRIP_TAB_KIND } from "@repo/ui/tab-strip-model";
import { useQuery } from "@tanstack/react-query";
import { useContext, useEffect, useMemo, useState } from "react";
import { TERMINAL_LOAD_FAILED } from "../bundle-loader.js";
import { useTabActions } from "../desktop/strip-tabs.js";
import { unreadShown } from "../failure-report.js";
import { FIND_STEP, type FindSource, useFindSource } from "../find-in-tab.js";
import { usePhoneRoom } from "../stage-room.js";
import { TERMINAL_FIND, type TerminalFind } from "../terminal/contract.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { appStateQuery, selectMirrors } from "../use-app-state.js";
import { AgentRef, agentSubject, NOTHING_HELD } from "./agent-ref.js";
import { type RunTabLook, useRunTabLooks } from "./run-action-shells.js";
import { useRunActionPress } from "./run-actions-button.js";
import { AgentGlyph } from "./tab-look.js";
import { useHeldShells } from "./terminal-held.js";
import {
  TERMINAL_BODY_CLASS,
  TERMINAL_HOST_CLASS,
  TERMINAL_SCREEN_CLASS,
} from "./terminal-look.js";
import {
  readOnlyTerminalLook,
  TERMINAL_ACTION,
  TERMINAL_STATE,
  type TerminalAction,
  type TerminalBar,
  terminalLook,
} from "./terminal-model.js";
import type { TerminalKind } from "./terminal-session.js";
import type { AgentsControl } from "./use-agents.js";
import { type ShellTab, TerminalsContext, useTerminalTabSession } from "./use-terminal-session.js";
import { useWindowAccount } from "./window-account.js";

function useScrollbackFind(find: TerminalFind | undefined): FindSource | undefined {
  return useMemo(
    () =>
      find === undefined
        ? undefined
        : {
            search: (query) => find.find(query, TERMINAL_FIND.TYPED),
            step: (query, step) =>
              find.find(
                query,
                step === FIND_STEP.NEXT ? TERMINAL_FIND.NEXT : TERMINAL_FIND.PREVIOUS,
              ),
            clear: find.clear,
            onTally: find.onTally,
            selection: () =>
              find
                .selection()
                .split(/\r?\n/)
                .find((line) => line.trim() !== ""),
          },
    [find],
  );
}

const READ_ONLY = "Read-only";

const RUN_WORDS = {
  RUN: (label: string) => `Run ${label}`,
  STOP: (label: string) => `Stop ${label}`,
} as const;

function runControlOf(
  run: RunTabLook,
  label: string,
  press: ReturnType<typeof useRunActionPress>,
): {
  readonly label: string;
  readonly icon: React.JSX.Element;
  readonly onPress: () => void;
  readonly held: boolean;
} {
  return run.running === true
    ? {
        label: RUN_WORDS.STOP(label),
        icon: <GLYPH.STOP />,
        onPress: () => press.stop(run.action),
        held: press.busy,
      }
    : {
        label: RUN_WORDS.RUN(label),
        icon: <PlayIcon />,
        onPress: () => press.run(run.action),
        held: press.busy || !press.runnable,
      };
}

const OPEN_AGENT = "Open agent";

function StateBar({
  bar,
  onAction,
}: {
  bar: TerminalBar;
  onAction: (action: TerminalAction) => void;
}): React.JSX.Element {
  const { action } = bar;
  const [revealed, setRevealed] = useState(false);
  useAnnounceShown(ANNOUNCE.POLITE, bar.late && !revealed ? "" : bar.words);

  return (
    <div
      className="terminal-bar flex min-h-7 flex-none flex-wrap items-center gap-x-control-gap gap-y-list-gap border-b border-border bg-muted py-tight-gap pr-list-inset pl-ui-16 font-mono text-caption text-muted-foreground"
      data-late={String(bar.late)}
      onAnimationEnd={() => setRevealed(true)}
    >
      <span className="flex min-w-0 flex-initial items-baseline gap-control-gap">
        {bar.busy ? (
          <span className="flex-none tracking-busy text-muted-foreground" aria-hidden="true">
            ⋯
          </span>
        ) : null}
        <Text
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.INHERIT}
          className="terminal-bar-words min-w-0"
        >
          {bar.words}
        </Text>
      </span>
      <span className="terminal-bar-end ml-auto inline-flex items-center gap-control-gap whitespace-nowrap">
        {action === undefined ? null : (
          <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={() => onAction(action.kind)}>
            {action.label}
            <Shortcut
              chord={{ key: SHORTCUT_KEY.ENTER, bare: true }}
              className="ms-tight-gap [--ui-shortcut-ink:currentColor]"
            />
          </TextButton>
        )}
      </span>
    </div>
  );
}

export function TerminalTab({
  tab,
  agents,
  shown,
  onOpenAgent,
  onClose,
}: {
  tab: ShellTab;
  agents: AgentsControl;
  shown: boolean;
  onOpenAgent: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const agentId = tab.kind === STRIP_TAB_KIND.TERMINAL ? tab.terminal : tab.local;
  const subject = agentSubject(agents, agentId, NOTHING_HELD, false);
  const session = useTerminalTabSession(tab, shown, onClose);
  useFindSource(useScrollbackFind(session.find));
  const mirrors = useQuery({ ...appStateQuery, select: selectMirrors }).data;
  const mirror = tab.kind === STRIP_TAB_KIND.LOCAL ? mirrors?.[agentId] : undefined;
  const tabs = useMemo(() => [tab], [tab]);
  const runLook = useRunTabLooks(tabs, shown)(tab);

  const look =
    runLook === undefined
      ? terminalLook(session.state, mirror)
      : readOnlyTerminalLook(session.state);

  const press = useRunActionPress(agentId, tab.kind === STRIP_TAB_KIND.LOCAL);

  const ranAgain =
    shown && runLook?.running === true && session.state.kind === TERMINAL_STATE.EXITED;

  const { onAction } = session;
  useEffect(() => {
    if (ranAgain) onAction(TERMINAL_ACTION.RETRY);
  }, [ranAgain, onAction]);
  const runControl = runLook === undefined ? undefined : runControlOf(runLook, tab.title, press);
  const phone = usePhoneRoom();
  const bar = look.bar ?? (phone ? look.phoneBar : undefined);
  useTabActions(
    phone
      ? [
          [
            {
              label: OPEN_AGENT,
              icon: <AgentGlyph agent={subject.agent} />,
              detail: subject.name,
              onSelect: onOpenAgent,
            },
            ...(runControl === undefined
              ? []
              : [
                  {
                    label: runControl.label,
                    icon: runControl.icon,
                    disabled: runControl.held,
                    onSelect: runControl.onPress,
                  },
                ]),
          ],
        ]
      : undefined,
  );

  return (
    <Fill className="terminal-tab file-view" data-state={session.state.kind}>
      {phone ? null : (
        <PaneBar
          middle={
            <span className="terminal-tab-title inline-flex min-w-0 items-center gap-item-gap overflow-hidden whitespace-nowrap text-muted-foreground">
              <AgentRef
                subject={subject}
                models={agents.models}
                onOpen={onOpenAgent}
                glyph={<AgentGlyph agent={subject.agent} />}
                label={subject.name}
              />
              {runLook !== undefined && session.state.kind === TERMINAL_STATE.ATTACHED ? (
                <Badge>{READ_ONLY}</Badge>
              ) : (
                <span className="terminal-tab-standing flex-none">{look.words}</span>
              )}
            </span>
          }
          actions={
            runControl === undefined ? undefined : (
              <IconButton
                variant={BUTTON_VARIANT.QUIET}
                icon={runControl.icon}
                label={runControl.label}
                disabled={runControl.held}
                onClick={runControl.onPress}
              />
            )
          }
        />
      )}
      <Fill flow={FILL_FLOW.ROW} clip className={TERMINAL_BODY_CLASS}>
        <div className={TERMINAL_HOST_CLASS}>
          {bar === undefined ? null : (
            <StateBar key={session.state.kind} bar={bar} onAction={session.onAction} />
          )}
          {session.failed ? (
            <ErrorState
              failure={unreadShown(FAILURE_SURFACE.BUNDLE_LOAD)}
              placement={ERROR_STATE_PLACEMENT.CENTERED}
              onRetry={session.retryBundle}
            >
              {TERMINAL_LOAD_FAILED}
            </ErrorState>
          ) : (
            <div
              ref={session.screen}
              className={TERMINAL_SCREEN_CLASS}
              data-dim={String(look.dim)}
            />
          )}
        </div>
      </Fill>
    </Fill>
  );
}

export function TerminalCount({
  kind,
  agentId,
}: {
  kind: TerminalKind;
  agentId: string;
}): React.JSX.Element {
  const count = useHeldShells(
    useContext(TerminalsContext).held,
    useWindowAccount(),
    kind,
    agentId,
  ).length;

  return <>{count === 0 ? null : countWords(count, { one: "terminal", many: "terminals" })}</>;
}
