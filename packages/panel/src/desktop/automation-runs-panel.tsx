import { WEBHOOK_WORDS } from "@repo/features/automation-editor-words";
import {
  AUTOMATION_RUN_STANDING,
  type AutomationRunStanding,
  automationRunLine,
  automationRunStanding,
  automationRunTitle,
  NO_RUNS_WORDS,
} from "@repo/features/automation-list-model";
import { AUTOMATION_FIRING, type AutomationRunSummary } from "@repo/features/automation-wire";
import { type DayRange, dayOf } from "@repo/features/day-range";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { GLYPH_STATE, type GlyphState } from "@repo/features/glyph-state";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { TRIGGER_CATALOG } from "@repo/features/trigger-catalog";
import { loadingWords } from "@repo/features/words";
import {
  BackButton,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FILL_ELEMENT,
  Fill,
  KEPT_SCROLL,
  LIST_ROW_CURRENT,
  LIST_ROW_LEAD,
  LIST_ROW_META,
  List,
  ListRow,
  RESIZE_EDGE_SIDE,
  ResizeEdge,
  RetryIcon,
  ScrollArea,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Time,
  Tooltip,
  useMinute,
  useNearView,
  usePlaceKept,
  useResizeEdge,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { ExternalLinkIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ACTOR_SIZE, ActorMark, actorMarkWidth, automationRunActor } from "../actor-ref.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { centerWithin, scrollerOf } from "../scroll-within.js";
import { defaultUsageRange, UsageRangePicker } from "../settings/usage-range.js";
import { stateEndMark } from "../state-glyph.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { type MenuAction, rowMenu } from "./action-menu.js";
import { AUTOMATION_ROW_META } from "./automation-list-frame.js";
import { AutomationRunsChart } from "./automation-runs-chart.js";
import { RUNS_PANEL_WIDTH, type RunsPanel } from "./folded-groups.js";
import { PhoneFindButton, PhoneHead } from "./phone-head.js";
import { type RunsRead, useAutomationRunsDaily } from "./use-automation-runs.js";

const RUNS = "Runs";

export const CREATOR = "its creator";

const RUN_THING = "Run";

const READING_RUNS = loadingWords("its runs");

const SKELETON_RUNS = [
  { title: "58%", line: "78%" },
  { title: "44%", line: "66%" },
  { title: "52%", line: "72%" },
] as const;

const SKELETON_TIME = "36px";

export const STANDING_GLYPH = {
  [AUTOMATION_RUN_STANDING.WORKING]: GLYPH_STATE.WORKING,
  [AUTOMATION_RUN_STANDING.FAILED]: GLYPH_STATE.FAILED,
  [AUTOMATION_RUN_STANDING.REST]: GLYPH_STATE.REST,
} as const satisfies Record<AutomationRunStanding, GlyphState>;

function subjectLink(run: AutomationRunSummary): { url: string; label: string } | undefined {
  const { firing } = run;

  if (firing.kind !== AUTOMATION_FIRING.INTEGRATION || firing.subject.url === undefined) {
    return undefined;
  }

  return { url: firing.subject.url, label: `Open in ${TRIGGER_CATALOG[firing.provider].name}` };
}

export function RunRow({
  run,
  keyHolder,
  automationId,
  automationName,
  linked,
  now,
  onOpenAgent,
  onOpenAutomation,
  onReplay,
}: {
  run: AutomationRunSummary;
  keyHolder: string | undefined;
  automationId: string | undefined;
  automationName?: string | undefined;
  linked: boolean;
  now: number;
  onOpenAgent: (agentId: string) => void;
  onOpenAutomation: () => void;
  onReplay?: ((runId: string) => void) | undefined;
}): React.JSX.Element {
  const state = STANDING_GLYPH[automationRunStanding(run)];
  const line = automationRunLine(run, keyHolder);
  const linkItemsOf = useLinkItems();
  const inTabOf = useOpenInTab();
  const openLink = useOpenLink();
  const coarse = useCoarsePointer();
  const { agent } = run;

  const runPlace: LinkDestination | undefined =
    automationId === undefined
      ? undefined
      : { kind: LINK_DESTINATION.AUTOMATION_RUN, automationId, runId: run.id };

  const links = runPlace === undefined ? [] : linkItemsOf(runPlace);
  const subject = subjectLink(run);

  const openSubject: MenuAction | undefined =
    subject === undefined
      ? undefined
      : { label: subject.label, icon: <ExternalLinkIcon />, onSelect: () => openLink(subject.url) };

  const replayAction: MenuAction | undefined =
    run.firing.kind === AUTOMATION_FIRING.WEBHOOK && onReplay !== undefined
      ? {
          label: WEBHOOK_WORDS.REPLAY_PAYLOAD,
          icon: <RetryIcon />,
          onSelect: () => onReplay(run.id),
        }
      : undefined;

  const groups = [
    links,
    openSubject === undefined ? [] : [openSubject],
    replayAction === undefined ? [] : [replayAction],
  ].filter((group) => group.length > 0);

  const row = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const drawn = row.current;
    const scroller = drawn === null ? undefined : scrollerOf(drawn);

    if (linked && drawn !== null && scroller !== undefined) centerWithin(scroller, drawn);
  }, [linked]);

  return (
    <ListRow
      ref={(node) => {
        row.current = node;
      }}
      placeKey={run.id}
      leading={
        <ActorMark
          actor={automationRunActor(run, automationName ?? automationRunTitle(run))}
          size={ACTOR_SIZE.ROW}
        />
      }
      title={automationRunTitle(run)}
      titleReplayMasked
      lead={
        automationName === undefined
          ? undefined
          : { icon: <GLYPH.AUTOMATION />, label: automationName }
      }
      leadAt={LIST_ROW_LEAD.INLINE}
      metaAt={LIST_ROW_META.TITLE}
      description={
        <Tooltip label={line}>
          <span>
            <ReplayUnmask>{line}</ReplayUnmask>
          </span>
        </Tooltip>
      }
      meta={
        <span className={AUTOMATION_ROW_META}>
          {stateEndMark(state, true)}
          <ReplayUnmask>
            <Time at={run.firedAt} now={now} />
          </ReplayUnmask>
        </span>
      }
      current={linked ? LIST_ROW_CURRENT.ITEM : undefined}
      onOpenInTab={runPlace === undefined ? undefined : inTabOf(runPlace)}
      onPress={
        agent !== null
          ? () => onOpenAgent(agent.id)
          : subject === undefined
            ? onOpenAutomation
            : () => openLink(subject.url)
      }
      menu={rowMenu(RUN_THING, groups, undefined, true)}
      more={!coarse}
    />
  );
}

export function RunsSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={READING_RUNS}>
      <List label="Runs">
        {SKELETON_RUNS.map(({ title, line }) => (
          <ListRow
            key={title}
            leading={
              <Skeleton kind={SKELETON_KIND.CIRCLE} width={actorMarkWidth(ACTOR_SIZE.ROW)} />
            }
            title={<Skeleton width={title} />}
            description={<Skeleton width={line} />}
            meta={<Skeleton width={SKELETON_TIME} />}
            metaAt={LIST_ROW_META.TITLE}
          />
        ))}
      </List>
    </SkeletonRegion>
  );
}

export function OlderRunsFoot({ onNear }: { onNear: () => void }): React.JSX.Element {
  const [place, { near }] = useNearView();

  useEffect(() => {
    if (near) onNear();
  }, [near, onNear]);

  return <div ref={place} className="automation-runs-foot" aria-hidden />;
}

interface RunsShown {
  mine: boolean;
  created: boolean;
  automationId: string | undefined;
  linkedRun?: string | undefined;
  runs: RunsRead;
  onOlder?: (() => void) | undefined;
  olderFailed?: boolean | undefined;
  onRetryOlder?: (() => void) | undefined;
  onRetry: () => void;
  onOpenAgent: (agentId: string) => void;
  onOpenSetup: () => void;
  onReplay?: ((runId: string) => void) | undefined;
}

function RunsBody({
  headed,
  mine,
  created,
  automationId,
  linkedRun,
  runs,
  onOlder,
  olderFailed = false,
  onRetryOlder,
  onRetry,
  onOpenAgent,
  onOpenSetup,
  onReplay,
}: RunsShown & { headed: boolean }): React.JSX.Element {
  const now = useMinute();
  const today = dayOf(new Date(now));
  const [pickedRange, setPickedRange] = useState<DayRange | undefined>(undefined);
  const range = pickedRange ?? defaultUsageRange(today);
  const runsScroll = useRef<HTMLDivElement>(null);
  usePlaceKept(runsScroll, KEPT_SCROLL.AUTOMATION_RUNS, automationId);
  const reached = runs !== undefined && "runs" in runs ? runs.runs.at(-1)?.id : undefined;
  const latestRun = runs !== undefined && "runs" in runs ? runs.runs[0] : undefined;

  const hasRuns = runs !== undefined && "runs" in runs && runs.runs.length > 0;
  const chartShown = created && automationId !== undefined && (runs === undefined || hasRuns);
  const daily = useAutomationRunsDaily(chartShown ? automationId : undefined, range, latestRun);

  const linkedDrawn =
    runs !== undefined && "runs" in runs && runs.runs.some((run) => run.id === linkedRun);

  useEffect(() => {
    if (linkedRun !== undefined && reached !== undefined && !linkedDrawn) onOlder?.();
  }, [linkedRun, reached, linkedDrawn, onOlder]);

  return (
    <ScrollArea ref={runsScroll}>
      <div className="automation-runs-body flex min-h-full flex-col gap-control-gap p-ui-16">
        {headed ? (
          <div className="automation-runs-head flex flex-wrap items-center justify-between gap-ui-8 px-ui-2">
            <Text variant={TEXT_VARIANT.SECTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.H2}>
              Runs
            </Text>
            {chartShown ? (
              <UsageRangePicker range={range} today={today} onRange={setPickedRange} />
            ) : null}
          </div>
        ) : chartShown ? (
          <div className="automation-runs-range flex justify-end px-ui-2">
            <UsageRangePicker range={range} today={today} onRange={setPickedRange} />
          </div>
        ) : null}
        {chartShown ? (
          <AutomationRunsChart
            automationId={automationId}
            read={daily.read}
            onRetry={daily.retry}
          />
        ) : null}
        {!created ? (
          <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />}>
            {NO_RUNS_WORDS}
          </EmptyState>
        ) : runs === undefined ? (
          <RunsSkeleton />
        ) : "failed" in runs ? (
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.AUTOMATION_RUNS_READ, { automationId })}
            onRetry={onRetry}
            placement={ERROR_STATE_PLACEMENT.CENTERED}
          >
            Couldn't load its runs.
          </ErrorState>
        ) : runs.runs.length === 0 ? (
          <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />}>
            {NO_RUNS_WORDS}
          </EmptyState>
        ) : (
          <>
            <List label="Runs">
              {runs.runs.map((run) => (
                <RunRow
                  key={run.id}
                  run={run}
                  keyHolder={mine ? undefined : CREATOR}
                  automationId={runs.starting?.has(run.id) === true ? undefined : automationId}
                  linked={run.id === linkedRun}
                  now={now}
                  onOpenAgent={onOpenAgent}
                  onOpenAutomation={onOpenSetup}
                  onReplay={onReplay}
                />
              ))}
            </List>
            {onOlder === undefined ? null : (
              <OlderRunsFoot key={runs.runs.at(-1)?.id} onNear={onOlder} />
            )}
            {olderFailed && onRetryOlder !== undefined ? (
              <ErrorState
                failure={unreadShown(FAILURE_SURFACE.AUTOMATION_RUNS_READ, { automationId })}
                onRetry={onRetryOlder}
                placement={ERROR_STATE_PLACEMENT.ROWS}
              >
                Couldn't load older runs.
              </ErrorState>
            ) : null}
          </>
        )}
      </div>
    </ScrollArea>
  );
}

const FORM_RESERVE = 480;

export function AutomationRunsPanel({
  panel,
  ...shown
}: RunsShown & {
  panel: RunsPanel;
}): React.JSX.Element | null {
  const edge = useResizeEdge({
    side: RESIZE_EDGE_SIDE.LEFT,
    width: panel.width,
    bounds: RUNS_PANEL_WIDTH,
    reserve: () => FORM_RESERVE,
    label: "Resize runs",
    onResize: panel.onResize,
    onToggleCollapsed: panel.onToggle,
  });

  if (!panel.open) return null;

  return (
    <div
      className="automation-runs-pane relative flex min-h-0 max-w-automation-runs flex-none"
      style={{ width: panel.width }}
    >
      <ResizeEdge edge={edge} />
      <aside
        className="automation-runs flex min-w-0 flex-1 flex-col border-l border-border"
        aria-label="Runs"
      >
        <ReplayUnmask>
          <RunsBody headed {...shown} />
        </ReplayUnmask>
      </aside>
    </div>
  );
}

export function AutomationRunsScreen({
  id,
  name,
  hidden,
  onBack,
  ...shown
}: RunsShown & {
  id: string;
  name: string;
  hidden: boolean;
  onBack: () => void;
}): React.JSX.Element {
  return (
    <Fill
      as={FILL_ELEMENT.SECTION}
      id={id}
      className="automation-runs-screen [&[hidden]]:hidden"
      aria-label="Runs"
      hidden={hidden}
    >
      <PhoneHead
        place="automation-runs-page"
        start={<BackButton label={name} place={name} onBack={onBack} />}
        title={RUNS}
        titleReplayUnmasked
        end={<PhoneFindButton />}
      />
      <ReplayUnmask>
        <RunsBody headed={false} {...shown} onOlder={hidden ? undefined : shown.onOlder} />
      </ReplayUnmask>
    </Fill>
  );
}
