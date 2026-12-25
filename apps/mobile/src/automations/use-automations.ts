import { AUTOMATION_FOLLOW, type AutomationRunsOlderView } from "@repo/features/automation-view";
import type {
  AutomationRunSummary,
  AutomationSummary,
  AutomationWorkspaceRun,
} from "@repo/features/automation-wire";
import {
  AUTOMATION_DELETE_REFUSAL_WORDS,
  AUTOMATION_PHONE_WORDS,
  AUTOMATION_RUN_REFUSAL_WORDS,
  AUTOMATION_TAKE_OVER_WORDS,
  automationToggleRefusal,
} from "@repo/features/automation-words";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import type { WorkspaceSentry } from "@repo/features/sentry-install-wire";
import { takesOverAutomation } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectAutomationRuns,
  selectWorkspaceAutomations,
  selectWorkspaceRuns,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { BUZZ, buzz, GLYPH, ROW_ACTION_TONE, type RowAction } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { useCallback, useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { logRefused } from "../log-refused.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

export interface AutomationsRead<Rows> {
  readonly rows: Rows | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useWorkspaceAutomations(
  workspaceId: string | undefined,
): AutomationsRead<readonly AutomationSummary[]> {
  const acts = useHostActs();
  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.AUTOMATIONS_FOLLOW]({ kind: AUTOMATION_FOLLOW.WORKSPACE, id }),
  );

  const held = useHeld(useMemo(() => selectWorkspaceAutomations(workspaceId ?? ""), [workspaceId]));

  const retry = useCallback(() => {
    if (workspaceId === undefined) return;
    acts[ACT_KIND.AUTOMATIONS_RETRY]({ kind: AUTOMATION_FOLLOW.WORKSPACE, id: workspaceId }).catch(
      logRefused("Reading the automations again"),
    );
  }, [acts, workspaceId]);

  return { rows: heldValue(held), failed: held.standing === HELD_STANDING.NEVER_FAILED, retry };
}

export function useAutomationRuns(
  automationId: string | undefined,
): AutomationsRead<readonly AutomationRunSummary[]> {
  const acts = useHostActs();
  useLiveFollow(automationId, (id) =>
    acts[ACT_KIND.AUTOMATIONS_FOLLOW]({ kind: AUTOMATION_FOLLOW.RUNS, id }),
  );

  const held = useHeld(useMemo(() => selectAutomationRuns(automationId ?? ""), [automationId]));

  const retry = useCallback(() => {
    if (automationId === undefined) return;
    acts[ACT_KIND.AUTOMATIONS_RETRY]({ kind: AUTOMATION_FOLLOW.RUNS, id: automationId }).catch(
      logRefused("Reading the automations again"),
    );
  }, [acts, automationId]);

  return { rows: heldValue(held), failed: held.standing === HELD_STANDING.NEVER_FAILED, retry };
}

export interface OlderRuns {
  readonly load: (() => void) | undefined;
  readonly retry: () => void;
  readonly failed: boolean;
}

function useOlderRunsPage(
  workspaceId: string | undefined,
  oldest: string | undefined,
  read: () => Promise<AutomationRunsOlderView>,
): OlderRuns {
  const on = workspaceId !== undefined;
  const [stopped, setStopped] = useState<{ at: string; failed: boolean } | undefined>(undefined);
  const out = useRef<string | undefined>(undefined);

  const ask = useCallback(() => {
    if (!on || oldest === undefined || out.current === oldest) return;
    const at = oldest;
    out.current = at;
    setStopped(undefined);

    read().then(
      (answer) => {
        if (out.current !== at) return;
        out.current = undefined;

        if ("failure" in answer) setStopped({ at, failed: true });
        else if (!answer.more) setStopped({ at, failed: false });
      },
      () => {
        if (out.current !== at) return;
        out.current = undefined;
        setStopped({ at, failed: true });
      },
    );
  }, [on, oldest, read]);

  const here = stopped?.at === oldest ? stopped : undefined;
  const standing = on && oldest !== undefined && here === undefined;

  return {
    load: standing ? ask : undefined,
    retry: ask,
    failed: on && here?.failed === true,
  };
}

export function useOlderRuns(
  automationId: string,
  workspaceId: string | undefined,
  oldest: string | undefined,
): OlderRuns {
  const acts = useHostActs();

  const read = useCallback(
    () => acts[ACT_KIND.AUTOMATIONS_RUNS_OLDER]({ automationId, workspaceId: workspaceId ?? "" }),
    [acts, automationId, workspaceId],
  );

  return useOlderRunsPage(workspaceId, oldest, read);
}

export function useWorkspaceOlderRuns(
  workspaceId: string | undefined,
  oldest: string | undefined,
): OlderRuns {
  const acts = useHostActs();

  const read = useCallback(
    () => acts[ACT_KIND.AUTOMATIONS_WORKSPACE_RUNS_OLDER]({ workspaceId: workspaceId ?? "" }),
    [acts, workspaceId],
  );

  return useOlderRunsPage(workspaceId, oldest, read);
}

export function useWorkspaceRuns(
  workspaceId: string | undefined,
): AutomationsRead<readonly AutomationWorkspaceRun[]> {
  const acts = useHostActs();
  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.AUTOMATIONS_FOLLOW]({ kind: AUTOMATION_FOLLOW.WORKSPACE_RUNS, id }),
  );
  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.AUTOMATIONS_FOLLOW]({ kind: AUTOMATION_FOLLOW.WORKSPACE, id }),
  );

  const held = useHeld(useMemo(() => selectWorkspaceRuns(workspaceId ?? ""), [workspaceId]));

  const retry = useCallback(() => {
    if (workspaceId === undefined) return;
    acts[ACT_KIND.AUTOMATIONS_RETRY]({
      kind: AUTOMATION_FOLLOW.WORKSPACE_RUNS,
      id: workspaceId,
    }).catch(logRefused("Reading the automations again"));
  }, [acts, workspaceId]);

  return { rows: heldValue(held), failed: held.standing === HELD_STANDING.NEVER_FAILED, retry };
}

export interface WorkspaceIntegrations {
  readonly slackBot: boolean | undefined;
  readonly sentry: WorkspaceSentry | undefined;
}

export function useWorkspaceIntegrations(workspaceId: string): WorkspaceIntegrations {
  const acts = useHostActs();
  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW]({ workspaceId: id }),
  );

  const select = useMemo(
    () => (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_INTEGRATIONS][workspaceId]?.rows,
    [workspaceId],
  );

  const rows = useQuery({ ...appStateQuery, select }).data;

  return {
    slackBot: rows === undefined ? undefined : rows.slack.team !== undefined,
    sentry: rows?.sentry,
  };
}

export interface AutomationActs {
  readonly runNow: (automation: AutomationSummary) => void;
  readonly turn: (automation: AutomationSummary, enabled: boolean) => void;
  readonly takeOver: (automation: AutomationSummary) => void;
  readonly remove: (automation: AutomationSummary) => void;
}

export function useAutomationActs(): AutomationActs {
  const acts = useHostActs();
  const write = useWrite();

  const runNow = useCallback(
    (automation: AutomationSummary) => {
      const idempotencyKey = randomUUID();
      void write(
        () => acts[ACT_KIND.AUTOMATIONS_RUN]({ automationId: automation.id, idempotencyKey }),
        {
          refused: (answer) =>
            "failure" in answer ? AUTOMATION_RUN_REFUSAL_WORDS[answer.failure] : undefined,
          retry: true,
          went: BUZZ.SUCCESS,
        },
      );
    },
    [acts, write],
  );

  const turn = useCallback(
    (automation: AutomationSummary, enabled: boolean) =>
      void write(
        () =>
          acts[ACT_KIND.AUTOMATIONS_CHANGE]({ automationId: automation.id, change: { enabled } }),
        {
          refused: (answer) => automationToggleRefusal(answer, enabled),
          retry: true,
          subject: { kind: WRITE_SUBJECT.AUTOMATION_SWITCH, id: automation.id },
        },
      ),
    [acts, write],
  );

  const takeOver = useCallback(
    (automation: AutomationSummary) =>
      void write(
        () =>
          acts[ACT_KIND.AUTOMATIONS_CHANGE]({
            automationId: automation.id,
            change: { takeOver: true },
          }),
        {
          refused: (answer) =>
            "failure" in answer ? AUTOMATION_TAKE_OVER_WORDS.REFUSED : undefined,
          retry: true,
          went: BUZZ.SUCCESS,
        },
      ),
    [acts, write],
  );

  const remove = useCallback(
    (automation: AutomationSummary) =>
      void write(() => acts[ACT_KIND.AUTOMATIONS_DELETE]({ automationId: automation.id }), {
        refused: (answer) =>
          "failure" in answer ? AUTOMATION_DELETE_REFUSAL_WORDS[answer.failure] : undefined,
        retry: true,
        went: BUZZ.WARNING,
      }),
    [acts, write],
  );

  return useMemo(() => ({ runNow, turn, takeOver, remove }), [runNow, turn, takeOver, remove]);
}

export interface AutomationMaker {
  readonly name: string;
  readonly left: boolean;
}

function heldMembers(workspaceId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_MEMBERS][workspaceId]?.rows;
}

export function useAutomationMaker(
  automation: AutomationSummary,
  workspaceId: string,
): AutomationMaker | undefined {
  const { data: rows } = useQuery({
    ...appStateQuery,
    select: useMemo(() => heldMembers(workspaceId), [workspaceId]),
  });

  const creatorId = automation.creatorId;

  if (creatorId === undefined || rows === undefined) return undefined;
  const member = rows.members.find((each) => each.userId === creatorId);

  if (member !== undefined) return { name: member.name, left: false };
  const former = (rows.former ?? []).find((each) => each.userId === creatorId);

  return { name: former?.name ?? AUTOMATION_PHONE_WORDS.FORMER_MEMBER, left: true };
}

export function takesOver(maker: AutomationMaker | undefined, workspace: Workspace): boolean {
  return takesOverAutomation(maker?.left === true, workspace);
}

export function copyAutomationLink(automation: AutomationSummary, workspace: Workspace): void {
  setStringAsync(
    linkOf(
      { kind: LINK_DESTINATION.AUTOMATION, automationId: automation.id },
      workspace.slug ?? workspace.id,
    ),
  )
    .then(() => buzz(BUZZ.LIGHT))
    .catch((cause: unknown) => {
      console.error("The automation's link could not be copied.", cause);
      buzz(BUZZ.ERROR);
    });
}

export function copyAutomationWebhookUrl(url: string): void {
  setStringAsync(url)
    .then(() => buzz(BUZZ.LIGHT))
    .catch((cause: unknown) => {
      console.error("The webhook's address could not be copied.", cause);
      buzz(BUZZ.ERROR);
    });
}

export function automationRowActs(
  automation: AutomationSummary,
  acts: AutomationActs,
): readonly RowAction[] {
  return [
    {
      label: AUTOMATION_PHONE_WORDS.RUN_NOW,
      symbol: GLYPH.RUN,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => acts.runNow(automation),
    },
    {
      label: automation.enabled ? AUTOMATION_PHONE_WORDS.TURN_OFF : AUTOMATION_PHONE_WORDS.TURN_ON,
      symbol: automation.enabled ? GLYPH.PAUSE : GLYPH.PLAY,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => acts.turn(automation, !automation.enabled),
    },
  ];
}
