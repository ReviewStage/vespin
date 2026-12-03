import { firingMark } from "@repo/features/automation-firing-mark";
import {
  AUTOMATIONS_TABS_HEARD,
  automationNextRuns,
  automationOwner,
  automationRunLine,
  automationRunStanding,
  automationRunTitle,
  automationTriggerText,
  RUNS_SHOWN,
  RUNS_SHOWN_NONE,
  RUNS_SHOWN_WORDS,
  type RunsShown,
  shownRuns,
} from "@repo/features/automation-list-model";
import {
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
  type AutomationSummary,
  type AutomationWorkspaceRun,
} from "@repo/features/automation-wire";
import {
  AUTOMATION_DELETE_WORDS,
  AUTOMATION_PHONE_WORDS,
  AUTOMATION_TAKE_OVER_WORDS,
  automationDeleteTitle,
  automationNextText,
  automationOwnerFor,
  automationOwnerName,
  automationWhereWords,
  READING_AUTOMATIONS,
} from "@repo/features/automation-words";
import { iosAgentRoute } from "@repo/features/ios-app-links";
import { markdownPlainText } from "@repo/features/markdown-plain-text";
import { effortLabel } from "@repo/features/model-effort";
import { modelLabel } from "@repo/features/model-label";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { scheduledText, sinceText } from "@repo/features/time-format";
import { type Workspace, workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ActionRow,
  AUTOMATION_ROW_LOOK,
  AutomationRow,
  type BarMenu,
  ConfirmAsk,
  EmptyState,
  FailedReadRow,
  firingLook,
  GLYPH,
  glyphSymbol,
  LIST_LOOK,
  type ListScopes,
  ListSection,
  LoadingRow,
  NoteRow,
  PUSH_ROW_GOES,
  PushRow,
  RowForEach,
  RowList,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ToggleRow,
  TRY_AGAIN_WORDS,
  useColors,
  useMinute,
  useSideRail,
  ValueRow,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { editAutomationRoute } from "../automations/automation-editor-route.js";
import { automationRoute, automationRunsRoute } from "../automations/automation-routes.js";
import {
  type AutomationActs,
  type AutomationMaker,
  type AutomationsRead,
  copyAutomationLink,
  copyAutomationWebhookUrl,
  takesOver,
  useAutomationActs,
  useAutomationMaker,
  useAutomationRuns,
  useOlderRuns,
  useWorkspaceAutomations,
  useWorkspaceOlderRuns,
} from "../automations/use-automations.js";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { useOnOwnTab } from "../tab-route.js";

const NO_BAR_TITLE = "";

const RECENT_RUNS = 10;

const NEXT_RUNS_SHOWN = 3;

function switchDetail(automation: AutomationSummary, now: number): string | undefined {
  return automation.enabled ? automationNextText(automation, now) : undefined;
}

function ownerLine(automation: AutomationSummary, workspace: Workspace): string {
  const words = automationOwnerFor(
    automationOwner(automation),
    workspace.name,
    automation.mine === true,
  );

  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

function repositoryValue(automation: AutomationSummary): string {
  const repositories = automation.repositories ?? [];

  return repositories.length === 0
    ? AUTOMATION_PHONE_WORDS.NO_REPOSITORY_VALUE
    : repositories.join(", ");
}

function targetValue(automation: AutomationSummary): string {
  const target = automation.target;

  if (target?.kind !== AUTOMATION_TARGET.SAME_AGENT) return AUTOMATION_PHONE_WORDS.NEW_AGENT;

  return target.agentId === null
    ? `${AUTOMATION_PHONE_WORDS.SAME_AGENT} · ${AUTOMATION_PHONE_WORDS.FIRST_RUN_AGENT}`
    : AUTOMATION_PHONE_WORDS.SAME_AGENT;
}

function modelValue(automation: AutomationSummary): string {
  const choice = automation.action.choice;

  return choice === undefined
    ? AUTOMATION_PHONE_WORDS.DEFAULT_MODEL
    : `${modelLabel(choice.model)} · ${effortLabel(choice.effort)}`;
}

function onOff(on: boolean): string {
  return on ? AUTOMATION_PHONE_WORDS.YES : AUTOMATION_PHONE_WORDS.NO;
}

function automationMenu(
  automation: AutomationSummary,
  workspace: Workspace,
  acts: AutomationActs,
  maker: AutomationMaker | undefined,
  askDelete: () => void,
  edit: () => void,
): BarMenu {
  const takeOver = takesOver(maker, workspace)
    ? [
        {
          label: AUTOMATION_TAKE_OVER_WORDS.ACT,
          symbol: GLYPH.PERSON,
          onPress: () => acts.takeOver(automation),
        },
      ]
    : [];

  return {
    label: AUTOMATION_PHONE_WORDS.MORE,
    symbol: GLYPH.MORE,
    choices: [],
    actions: [
      { label: AUTOMATION_PHONE_WORDS.EDIT, symbol: GLYPH.EDIT, onPress: edit },
      {
        label: AUTOMATION_PHONE_WORDS.RUN_NOW,
        symbol: GLYPH.RUN,
        onPress: () => acts.runNow(automation),
      },
      {
        label: automation.enabled
          ? AUTOMATION_PHONE_WORDS.TURN_OFF
          : AUTOMATION_PHONE_WORDS.TURN_ON,
        symbol: automation.enabled ? GLYPH.PAUSE : GLYPH.PLAY,
        onPress: () => acts.turn(automation, !automation.enabled),
      },
    ],
    groups: [
      {
        items: [
          {
            label: AUTOMATION_PHONE_WORDS.COPY_LINK,
            symbol: GLYPH.LINK,
            onPress: () => copyAutomationLink(automation, workspace),
          },
          ...takeOver,
        ],
      },
      {
        items: [
          {
            label: AUTOMATION_PHONE_WORDS.DELETE,
            symbol: GLYPH.DELETE,
            destructive: true,
            onPress: askDelete,
          },
        ],
      },
    ],
  };
}

function useAutomationWorkspace(named: string | undefined): Workspace | undefined {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  return (named === undefined ? undefined : workspaceOfSlug(workspaces, named)) ?? chosen;
}

export function AutomationPageScreen({
  automationId,
  workspace,
}: {
  readonly automationId: string;
  readonly workspace?: string | undefined;
}) {
  const shown = useAutomationWorkspace(workspace);

  if (shown === undefined) return null;

  return <AutomationPage key={shown.id} workspace={shown} automationId={automationId} />;
}

function AutomationPage({
  workspace,
  automationId,
}: {
  readonly workspace: Workspace;
  readonly automationId: string;
}) {
  const read = useWorkspaceAutomations(workspace.id);
  const acts = useAutomationActs();
  const hostActs = useHostActs();
  const automation = read.rows?.find((each) => each.id === automationId);
  // Note that the workspace's members are followed here, since a link may open an automation of another workspace than the one whose members the tabs follow, and who made it, and its Take over, read them.
  useLiveFollow(workspace.id, (id) =>
    hostActs[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: id }),
  );

  if (automation === undefined) {
    return (
      <>
        <Stack.Screen options={{ title: NO_BAR_TITLE }} />
        <Screen ground={SCREEN_GROUND.GROUPED}>
          {read.rows !== undefined ? (
            <EmptyState title={AUTOMATION_PHONE_WORDS.GONE} symbol={GLYPH.AUTOMATION} />
          ) : read.failed ? (
            <EmptyState
              title={AUTOMATION_PHONE_WORDS.FAILED}
              symbol={GLYPH.FAILED}
              readFailed
              retry={read.retry}
            />
          ) : (
            <EmptyState title={READING_AUTOMATIONS} symbol={GLYPH.AUTOMATION} loading />
          )}
        </Screen>
      </>
    );
  }

  return <AutomationDetail automation={automation} workspace={workspace} acts={acts} />;
}

function AutomationDetail({
  automation,
  workspace,
  acts,
}: {
  readonly automation: AutomationSummary;
  readonly workspace: Workspace;
  readonly acts: AutomationActs;
}) {
  const router = useRouter();
  const colors = useColors();
  const now = useMinute();
  const maker = useAutomationMaker(automation, workspace.id);
  const rail = useSideRail();
  const [asking, setAsking] = useState(false);
  const edit = () => router.push(editAutomationRoute(automation.id, workspace.id));
  const menu = automationMenu(automation, workspace, acts, maker, () => setAsking(true), edit);
  const nextRuns = automationNextRuns(automation, now, NEXT_RUNS_SHOWN);

  const webhookUrl =
    automation.trigger.kind === AUTOMATION_TRIGGER.WEBHOOK ? automation.webhookUrl : undefined;

  const sameAgent = automation.target?.kind === AUTOMATION_TARGET.SAME_AGENT;

  return (
    <>
      <Stack.Screen options={{ title: automation.name }} />
      <Stack.Toolbar placement="right">
        {stackBarMenu(menu, rail)}
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.EDIT)}
          tintColor={colors.TEXT}
          accessibilityLabel={AUTOMATION_PHONE_WORDS.EDIT}
          onPress={edit}
        >
          {AUTOMATION_PHONE_WORDS.EDIT}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <ListSection>
            <ToggleRow
              label={AUTOMATION_PHONE_WORDS.ON}
              detail={switchDetail(automation, now)}
              on={automation.enabled}
              onChange={(enabled) => acts.turn(automation, enabled)}
            />
            <ActionRow
              label={AUTOMATION_PHONE_WORDS.RUN_NOW}
              symbol={GLYPH.RUN}
              onPress={() => acts.runNow(automation)}
            />
          </ListSection>
          <ListSection
            title={AUTOMATION_PHONE_WORDS.TRIGGER}
            footer={
              nextRuns.length === 0
                ? undefined
                : `${AUTOMATION_PHONE_WORDS.NEXT_RUNS}: ${nextRuns
                    .map((at) => scheduledText(at, now))
                    .join(", ")}`
            }
          >
            <NoteRow
              {...firingLook(firingMark(automation.trigger))}
              words={automationTriggerText(automation.trigger, automation.repositories ?? [])}
              line={ownerLine(automation, workspace)}
            />
            {webhookUrl === undefined ? null : (
              <ActionRow
                label={AUTOMATION_PHONE_WORDS.COPY_URL}
                symbol={GLYPH.COPY}
                detail={webhookUrl}
                onPress={() => copyAutomationWebhookUrl(webhookUrl)}
              />
            )}
          </ListSection>
          <ListSection title={AUTOMATION_PHONE_WORDS.PROMPT}>
            <NoteRow
              words={markdownPlainText(automation.action.prompt)}
              line={automationWhereWords(automation)}
            />
          </ListSection>
          <ListSection title={AUTOMATION_PHONE_WORDS.WHERE_IT_RUNS}>
            <ValueRow
              label={AUTOMATION_PHONE_WORDS.REPOSITORY}
              value={automation.taskName ?? repositoryValue(automation)}
            />
            <ValueRow label={AUTOMATION_PHONE_WORDS.RUNS_LAND_IN} value={targetValue(automation)} />
            {sameAgent ? null : (
              <>
                <ValueRow label={AUTOMATION_PHONE_WORDS.MODEL} value={modelValue(automation)} />
                <ValueRow
                  label={AUTOMATION_PHONE_WORDS.ARCHIVE_SUCCESSFUL}
                  value={onOff(automation.archiveSuccessful === true)}
                />
              </>
            )}
            <ValueRow
              label={AUTOMATION_PHONE_WORDS.SLACK_DELIVERY}
              value={onOff(automation.slackDelivery === true)}
            />
          </ListSection>
          <ListSection title={AUTOMATION_PHONE_WORDS.SHARING}>
            <ValueRow
              label={AUTOMATION_PHONE_WORDS.OWNER}
              value={automationOwnerName(
                automationOwner(automation),
                workspace.name,
                automation.mine === true,
              )}
            />
            {maker === undefined ? null : (
              <ValueRow label={AUTOMATION_PHONE_WORDS.CREATED_BY} value={maker.name} />
            )}
          </ListSection>
          <RecentRuns automationId={automation.id} workspaceId={workspace.id} now={now} />
        </SettingsForm>
      </Screen>
      <ConfirmAsk
        title={automationDeleteTitle(automation.name)}
        message={AUTOMATION_DELETE_WORDS.BODY}
        act={AUTOMATION_DELETE_WORDS.VERB}
        destructive
        presented={asking}
        onDismiss={() => setAsking(false)}
        onAct={() => {
          setAsking(false);
          acts.remove(automation);

          if (router.canGoBack()) router.back();
        }}
      />
    </>
  );
}

function useOpenRunAgent(): (run: AutomationRunSummary) => (() => void) | undefined {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  return (run) => {
    const agentId = run.agent?.id;

    return agentId === undefined ? undefined : () => router.push(onOwnTab(iosAgentRoute(agentId)));
  };
}

function AutomationRunRow({
  run,
  now,
  onPress,
}: {
  readonly run: AutomationRunSummary;
  readonly now: number;
  readonly onPress: (() => void) | undefined;
}) {
  return (
    <AutomationRow
      title={automationRunTitle(run)}
      line={automationRunLine(run)}
      standing={automationRunStanding(run)}
      {...firingLook(firingMark(run.firing))}
      when={sinceText(run.firedAt, now)}
      onPress={onPress}
    />
  );
}

function RecentRuns({
  automationId,
  workspaceId,
  now,
}: {
  readonly automationId: string;
  readonly workspaceId: string | undefined;
  readonly now: number;
}) {
  const read = useAutomationRuns(automationId);
  const openAgent = useOpenRunAgent();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const runs = read.rows;

  return (
    <ListSection
      title={AUTOMATION_PHONE_WORDS.RUNS}
      footer={runs?.length === 0 ? AUTOMATION_PHONE_WORDS.NO_RUNS : undefined}
    >
      {runs === undefined ? (
        read.failed ? (
          <FailedReadRow
            label={AUTOMATION_PHONE_WORDS.RUNS_FAILED}
            act={TRY_AGAIN_WORDS}
            onPress={read.retry}
          />
        ) : (
          <LoadingRow words={AUTOMATION_PHONE_WORDS.READING_RUNS} />
        )
      ) : (
        <>
          {runs.slice(0, RECENT_RUNS).map((run) => (
            <AutomationRunRow key={run.id} run={run} now={now} onPress={openAgent(run)} />
          ))}
          {runs.length > RECENT_RUNS ? (
            <PushRow
              label={AUTOMATION_PHONE_WORDS.ALL_RUNS}
              symbol={GLYPH.HISTORY}
              detail={String(runs.length)}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(onOwnTab(automationRunsRoute(automationId, workspaceId)))}
            />
          ) : null}
        </>
      )}
    </ListSection>
  );
}

export function AutomationRunsScreen({
  automationId,
  workspaceId: pushedFrom,
  workspace,
}: {
  readonly automationId: string;
  /** The workspace the automation stands in, as the route that pushed this page named it; none pages nothing. */
  readonly workspaceId: string | undefined;
  /** The workspace a link names the automation under, by its slug, where a link opened this page. */
  readonly workspace?: string | undefined;
}) {
  const linked = useAutomationWorkspace(workspace);
  const workspaceId = pushedFrom ?? (workspace === undefined ? undefined : linked?.id);
  const listed = useWorkspaceAutomations(workspaceId);
  const read = useAutomationRuns(automationId);
  const openAgent = useOpenRunAgent();
  const now = useMinute();
  const runs = read.rows;
  const name = listed.rows?.find((each) => each.id === automationId)?.name;
  // Note that a route naming a workspace that does not list the automation pages nothing, since the host gates by the workspace it is handed.
  const owned = listed.rows?.some((each) => each.id === automationId) === true;
  const older = useOlderRuns(automationId, owned ? workspaceId : undefined, runs?.at(-1)?.id);
  const loadOlder = older.load;

  const atEnd = useCallback(
    (reached: boolean) => {
      if (reached) loadOlder?.();
    },
    [loadOlder],
  );

  return (
    <>
      <Stack.Screen options={{ title: AUTOMATION_PHONE_WORDS.ALL_RUNS }} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {runs === undefined ? (
          read.failed ? (
            <EmptyState
              title={AUTOMATION_PHONE_WORDS.RUNS_FAILED}
              symbol={GLYPH.FAILED}
              readFailed
              retry={read.retry}
            />
          ) : (
            <EmptyState
              title={AUTOMATION_PHONE_WORDS.READING_RUNS}
              symbol={GLYPH.HISTORY}
              loading
            />
          )
        ) : runs.length === 0 ? (
          <EmptyState title={AUTOMATION_PHONE_WORDS.NO_RUNS} symbol={GLYPH.HISTORY} />
        ) : (
          <SettingsForm>
            <ListSection title={name} count={runs.length}>
              <RowForEach data={runs} keyOf={runKey} onAtEnd={atEnd}>
                {(run) => <AutomationRunRow run={run} now={now} onPress={openAgent(run)} />}
              </RowForEach>
              {older.failed ? (
                <FailedReadRow
                  label={AUTOMATION_PHONE_WORDS.OLDER_RUNS_FAILED}
                  act={TRY_AGAIN_WORDS}
                  onPress={older.retry}
                />
              ) : null}
            </ListSection>
          </SettingsForm>
        )}
      </Screen>
    </>
  );
}

function runKey(run: AutomationRunSummary): string {
  return run.id;
}

export function WorkspaceRunsList({
  workspaceId,
  read,
  tabs,
  search,
}: {
  /** The workspace the runs stand in, whose Instant surfaces pages them. */
  readonly workspaceId: string;
  readonly read: AutomationsRead<readonly AutomationWorkspaceRun[]>;
  readonly tabs: ListScopes;
  readonly search: string;
}) {
  const openAgent = useOpenRunAgent();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const now = useMinute();
  const [shown, setShown] = useState<RunsShown>(RUNS_SHOWN.ALL);
  const rows = read.rows;
  // Note that the page is read below the oldest run held, as the host reads it below its own window, and only while every run is drawn, since a narrowing or a search that draws few or none would keep the list's end in view through every page of the history.
  const older = useWorkspaceOlderRuns(workspaceId, rows?.at(-1)?.id);
  const paging = shown === RUNS_SHOWN.ALL && searchTokens(search).length === 0;
  const loadOlder = paging ? older.load : undefined;

  const atEnd = useCallback(
    (reached: boolean) => {
      if (reached) loadOlder?.();
    },
    [loadOlder],
  );

  // Note that a run is narrowed before it is searched, so a run held below the newest page, which `shownRuns` never shows running, does not come back as running once a search leaves fewer runs above it.
  const narrowed = useCallback(
    (each: RunsShown) => {
      const tokens = searchTokens(search);

      return rows === undefined
        ? undefined
        : shownRuns(rows, each).filter((run) => matchesTokens([run.automation.name], tokens));
    },
    [rows, search],
  );

  const kept = useMemo(() => narrowed(shown) ?? [], [narrowed, shown]);

  const newAbove = useMemo(
    () => ({ keys: kept.map(runKey), narrowing: [shown, search] }),
    [kept, shown, search],
  );

  const narrowing = {
    label: AUTOMATIONS_TABS_HEARD.RUNS_SHOWN,
    scopes: Object.values(RUNS_SHOWN).map((each) => ({
      label: RUNS_SHOWN_WORDS[each],
      count: each === RUNS_SHOWN.ALL ? undefined : narrowed(each)?.length,
      selected: shown === each,
      onPress: () => setShown(each),
    })),
  };

  const empty =
    rows === undefined ? (
      read.failed ? (
        <EmptyState
          title={AUTOMATION_PHONE_WORDS.RUNS_FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={read.retry}
        />
      ) : (
        <EmptyState title={AUTOMATION_PHONE_WORDS.READING_RUNS} symbol={GLYPH.HISTORY} loading />
      )
    ) : kept.length === 0 ? (
      <EmptyState title={RUNS_SHOWN_NONE[shown]} symbol={GLYPH.HISTORY} />
    ) : undefined;

  return (
    <RowList
      look={LIST_LOOK.PLAIN}
      scopes={tabs}
      narrowing={narrowing}
      searched={search}
      empty={empty}
      newAbove={newAbove}
    >
      <RowForEach data={kept} keyOf={runKey} onAtEnd={atEnd}>
        {(run) => (
          <AutomationRow
            look={AUTOMATION_ROW_LOOK.LIST}
            title={run.automation.name}
            line={`${automationRunTitle(run)} · ${automationRunLine(run)}`}
            standing={automationRunStanding(run)}
            {...firingLook(firingMark(run.firing))}
            when={sinceText(run.firedAt, now)}
            onPress={
              openAgent(run) ?? (() => router.push(onOwnTab(automationRoute(run.automation.id))))
            }
          />
        )}
      </RowForEach>
      {paging && older.failed ? (
        <FailedReadRow
          label={AUTOMATION_PHONE_WORDS.OLDER_RUNS_FAILED}
          act={TRY_AGAIN_WORDS}
          onPress={older.retry}
        />
      ) : null}
    </RowList>
  );
}
