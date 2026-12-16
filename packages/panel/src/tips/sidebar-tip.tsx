import {
  PRODUCT_SURFACE_EVENT,
  PRODUCT_TIP_OUTCOME,
  type ProductTipOutcome,
} from "@repo/features/analytics";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { FIXTURE_STAGE, fixtureStageApplies, fixtureStageNamed } from "@repo/host/fixture-stage";
import {
  APP_SETTING_SCHEMA,
  EXPERIMENT,
  tipsSeenFrom,
  tipsSeenWith,
  WORKING_STYLE_DEFAULT,
} from "@repo/settings";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { APP_COMMAND, type AppCommand } from "@repo/settings/shortcuts";
import { type MenuEntry, TipCard, useMinute } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Schema } from "effect";
import { useEffect, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { runAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { useDrawnDark } from "../drawn-dark.js";
import { useOpenSettings } from "../open-settings.js";
import { useFirstAgentStartedAt } from "../task-list-collections.js";
import { selectExperiment, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKept } from "../use-kept.js";
import { IDLE_TIMEOUT_MS, useWhenIdle } from "../use-when-idle.js";
import { useCommandsRun } from "./command-log.js";
import { TIP_CLIPS } from "./tip-clips.js";
import {
  NO_TIP_SCHEDULE,
  nextTipOffered,
  standingTip,
  TIP,
  TIP_ORDER,
  type Tip,
  type TipWorld,
  tipChosen,
  tipDismissed,
  tipDue,
  tipPassed,
  tipScheduleSchema,
  tipsOn,
  tipTried,
} from "./tip-schedule.js";
import { PRODUCT_TIP_OF, TIP_ACTION, TIP_COMMANDS, TIP_WORDS, type TipActionKind } from "./tips.js";

const TIP_WAIT_MS = 60_000;

const TIP_SCHEDULE = keptKey("app.tipSchedule", Schema.fromJsonString(tipScheduleSchema));

const TIP_MENU = {
  NEXT: "Next tip",
  OFF: "Don't show tips",
} as const;

const SELECT_TIPS_EXPERIMENT = selectExperiment(EXPERIMENT.TIPS);

function selectTipSettings(state: AppStateSnapshot) {
  const stored = state.settings?.stored;

  return {
    read: state.settings?.accountRead === true,
    showTips: stored?.showTips !== false,
    seen: stored?.tipsSeen,
    styled: stored?.workingStyle !== undefined && stored.workingStyle !== WORKING_STYLE_DEFAULT,
  };
}

function selectTipsStaged(state: AppStateSnapshot): boolean {
  const stage = fixtureStageNamed(state.run.fixtureStage);

  return stage === FIXTURE_STAGE.TIPS && fixtureStageApplies(stage, state.run.profile);
}

function selectWorkspaceSignals(workspaceId: string | undefined) {
  return (state: AppStateSnapshot) => {
    if (workspaceId === undefined) return { automations: false, slack: false };
    const automations = state[LIVE_READ.AUTOMATIONS][workspaceId]?.rows;
    const integrations = state[LIVE_READ.WORKSPACE_INTEGRATIONS][workspaceId]?.rows;

    return {
      automations: automations !== undefined && automations.length > 0,
      slack: integrations?.slack.team !== undefined,
    };
  };
}

function countTip(tip: Tip, outcome: ProductTipOutcome): void {
  appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.TIP_STEP, {
    tip: PRODUCT_TIP_OF[tip],
    tip_outcome: outcome,
  });
}

function ranAny(run: ReadonlySet<AppCommand>, commands: readonly AppCommand[] | undefined) {
  return commands?.some((command) => run.has(command)) === true;
}

function useTipsUsed(workspaceId: string | undefined, styled: boolean): ReadonlySet<Tip> {
  const run = useCommandsRun();
  const select = useMemo(() => selectWorkspaceSignals(workspaceId), [workspaceId]);
  const signals = useAppStateSlice(select);
  const automations = signals?.automations === true;
  const slack = signals?.slack === true;

  return useMemo(() => {
    const used = new Set(TIP_ORDER.filter((tip) => ranAny(run, TIP_COMMANDS[tip])));

    if (styled) used.add(TIP.WORKING_STYLE);

    if (automations) used.add(TIP.AUTOMATIONS);

    if (slack) used.add(TIP.SLACK_MANAGERS);

    return used;
  }, [run, styled, automations, slack]);
}

function useTipAction(workspaceId: string | undefined): (kind: TipActionKind) => void {
  const openSettings = useOpenSettings();

  return (kind) => {
    if (kind === TIP_ACTION.AUTOMATIONS) {
      runAppCommand(APP_COMMAND.AUTOMATIONS);

      return;
    }

    if (kind === TIP_ACTION.WORKING_STYLE) {
      openSettings({ page: SETTINGS_VIEW.AGENTS });

      return;
    }

    openSettings(
      workspaceId === undefined
        ? { page: SETTINGS_VIEW.WORKSPACE }
        : { page: SETTINGS_VIEW.WORKSPACE, workspaceId },
    );
  };
}

export function SidebarTip({
  accountId,
  workspaceId,
  roomy,
}: {
  accountId: string | undefined;
  workspaceId: string | undefined;
  roomy: boolean;
}): React.JSX.Element | null {
  const experiment = useAppStateSlice(SELECT_TIPS_EXPERIMENT) === true;
  const settings = useAppStateSlice(selectTipSettings);
  const staged = useAppStateSlice(selectTipsStaged) === true;
  const firstAgentAt = useFirstAgentStartedAt(accountId);
  const used = useTipsUsed(workspaceId, settings?.styled === true);
  const now = useMinute();
  const dark = useDrawnDark();
  const [schedule, setSchedule] = useKept(TIP_SCHEDULE, NO_TIP_SCHEDULE);
  const { mutate: updateSetting } = useMutation(actMutation(ACT_KIND.SETTING_UPDATE));
  const act = useTipAction(workspaceId);
  const held = useRef<HTMLDivElement>(null);

  const world: TipWorld = {
    experiment: experiment && settings?.read === true,
    showTips: settings?.showTips === true,
    staged,
    firstAgentAt,
    seen: tipsSeenFrom(settings?.seen),
    used,
    now,
  };

  const markSeen = (tip: Tip) =>
    updateSetting({
      field: APP_SETTING_SCHEMA.tipsSeen.field,
      value: tipsSeenWith(settings?.seen, tip),
    });

  const due = roomy && tipDue(world, schedule);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!due || waited || staged) return;
    const timer = setTimeout(() => setWaited(true), TIP_WAIT_MS);

    return () => clearTimeout(timer);
  }, [due, waited, staged]);

  useWhenIdle(
    due && (waited || staged)
      ? () => {
          const next = tipChosen(world, schedule);

          if (next.tip === undefined || next === schedule) return;
          setSchedule(next);
          countTip(next.tip, PRODUCT_TIP_OUTCOME.SHOWN);
        }
      : undefined,
    IDLE_TIMEOUT_MS.TIP,
  );

  const on = tipsOn(world);
  const kept = schedule.tip;
  const signalled = on && kept !== undefined && used.has(kept);
  useEffect(() => {
    if (!signalled || kept === undefined) return;
    setSchedule(tipTried(schedule));
    markSeen(kept);
    countTip(kept, PRODUCT_TIP_OUTCOME.USED);
  });

  const tip = roomy ? standingTip(world, schedule) : undefined;

  if (tip === undefined) return null;
  const words = TIP_WORDS[tip];
  const clip = TIP_CLIPS[tip];

  const leave = () => {
    const card = held.current;

    if (card === null || !card.contains(document.activeElement)) return;
    card
      .closest(".sidebar-foot")
      ?.querySelector<HTMLElement>(".sidebar-account-row button")
      ?.focus();
  };

  const menu: MenuEntry[] = [
    ...(nextTipOffered(world, schedule)
      ? [
          {
            label: TIP_MENU.NEXT,
            onSelect: () => {
              const next = tipPassed(world, schedule);
              setSchedule(next);
              countTip(tip, PRODUCT_TIP_OUTCOME.NEXT);

              if (next.tip !== undefined) countTip(next.tip, PRODUCT_TIP_OUTCOME.SHOWN);
            },
          },
        ]
      : []),
    {
      label: TIP_MENU.OFF,
      onSelect: () => {
        leave();
        updateSetting({ field: APP_SETTING_SCHEMA.showTips.field, value: false });
        countTip(tip, PRODUCT_TIP_OUTCOME.TURNED_OFF);
      },
    },
  ];

  const action = words.action;

  return (
    <div ref={held} className="sidebar-tip pb-ui-8">
      <TipCard
        shown
        title={words.title()}
        line={words.line()}
        clip={clip === undefined ? undefined : dark ? clip.dark : clip.light}
        action={
          action === undefined
            ? undefined
            : {
                label: action.label,
                onPress: () => {
                  act(action.kind);
                  setSchedule(tipTried(schedule));
                  markSeen(tip);
                  countTip(tip, PRODUCT_TIP_OUTCOME.TRIED);
                },
              }
        }
        menu={menu}
        onDismiss={() => {
          leave();
          setSchedule(tipDismissed(schedule));
          markSeen(tip);
          countTip(tip, PRODUCT_TIP_OUTCOME.DISMISSED);
        }}
      />
    </div>
  );
}
