import { VERSION_HISTORY_WORDS } from "@repo/features/description-history-words";
import { VERSION_CHANGE } from "@repo/features/description-version-change";
import { type VersionDiff, versionDiff } from "@repo/features/description-version-diff";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { type Description, HISTORY_READ } from "@repo/features/task-wire";
import { dayAndTimeText, momentText } from "@repo/features/time-format";
import { loadingWords, readFailedWords } from "@repo/features/words";
import {
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  type ChoiceItem,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  Fill,
  KEPT_SCROLL,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  STATUS_TONE,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  Toolbar,
  Tooltip,
  usePlaceKept,
} from "@repo/ui";
import { RotateCcwIcon } from "@repo/ui/icons";
import { MARKDOWN_CLASS, markdownClass } from "@repo/ui/markdown-class";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { useRef, useState } from "react";
import type { Actor } from "../actor-model.js";
import { ActorRef } from "../actor-ref.js";
import { viaMarkOf } from "../app-marks.js";
import type { MenuEntry } from "../desktop/action-menu.js";
import { PhoneHead, PlaceMore, phoneFindGroups } from "../desktop/phone-head.js";
import { unreadShown } from "../failure-report.js";
import { MarkdownMessage } from "../markdown-message.js";
import { useToast } from "../toast.js";
import { DescriptionPictures, useDescriptionPictureDrawer } from "./description-pictures.js";
import { DocumentScroll } from "./document-frame.js";
import { useMentionLink } from "./task-mentions.js";
import type { MentionedTask } from "./task-mentions-context.js";
import { TextTitle } from "./task-title.js";
import type { DescriptionHistoryControl, ViewedVersion } from "./use-description-history.js";
import { useOpenLink } from "./use-open-link.js";
import { VERSION_RESTORE } from "./version-restored.js";

const VERSION_NOTE = "version-note mt-0 mb-section-gap text-body text-muted-foreground";

const PAGE_SKELETON = [
  { heading: "42%", lines: ["100%", "96%", "88%", "54%"] },
  { heading: "30%", lines: ["100%", "91%", "72%"] },
] as const;

const SECTION_LEVEL = "2";

const BAR_SKELETON = {
  MOMENT: "160px",
  RESTORE: "148px",
} as const;

const VERSION_THING = "Version";

const RESTORING = "Restoring";

const VERSION_VIEW_MODE = {
  DIFF: "diff",
  FULL: "full",
} as const;

type VersionViewMode = (typeof VERSION_VIEW_MODE)[keyof typeof VERSION_VIEW_MODE];

const VERSION_VIEW_ITEMS: readonly ChoiceItem<VersionViewMode>[] = [
  { value: VERSION_VIEW_MODE.DIFF, label: VERSION_HISTORY_WORDS.DIFF },
  { value: VERSION_VIEW_MODE.FULL, label: VERSION_HISTORY_WORDS.FULL },
];

const VERSION_HEAD = "version-view-head flex min-w-0 items-center gap-item-gap";

const VERSION_ACTIONS = "version-view-actions flex flex-none items-center gap-control-gap";

const CHANGE_CLASS = {
  [VERSION_CHANGE.SAME]: "",
  [VERSION_CHANGE.ADDED]: " version-added",
  [VERSION_CHANGE.REMOVED]: " version-removed",
  [VERSION_CHANGE.CHANGED]: " version-changed",
} as const;

function VersionText({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="description-body">{children}</div>;
}

function NoteUnit({
  heading,
  children,
}: {
  heading: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className={markdownClass("description-unit")}>
      <p className={MARKDOWN_CLASS.HEADING} data-level={SECTION_LEVEL}>
        {heading}
      </p>
      {children}
    </div>
  );
}

function VersionBody({
  diff,
  title,
  section,
  task,
}: {
  diff: VersionDiff;
  title: string | undefined;
  section: number | undefined;
  task: MentionedTask | undefined;
}): React.JSX.Element {
  const units = section === undefined ? diff.units : diff.units.slice(section, section + 1);
  const link = useMentionLink(task);
  const openLink = useOpenLink();
  const picture = useDescriptionPictureDrawer();

  return (
    <VersionText>
      {title === undefined || section !== undefined ? null : <TextTitle name={title} />}
      {units.map((unit, at) => (
        <MarkdownMessage
          key={at}
          words={unit.words}
          className={`description-unit${CHANGE_CLASS[unit.change]}`}
          edit={unit.marks.length === 0 ? undefined : { marks: unit.marks }}
          link={link}
          openLink={openLink}
          diagrams
          picture={picture}
        />
      ))}
    </VersionText>
  );
}

function VersionSkeleton({
  title,
  section,
}: {
  title: string | undefined;
  section: number | undefined;
}): React.JSX.Element {
  return (
    <SkeletonRegion label={loadingWords("the version")}>
      <VersionText>
        {title === undefined || section !== undefined ? null : <TextTitle name={title} />}
        {PAGE_SKELETON.map((unit) => (
          <NoteUnit key={unit.heading} heading={<Skeleton width={unit.heading} />}>
            {unit.lines.map((width, at) => (
              <Skeleton key={at} width={width} />
            ))}
          </NoteUnit>
        ))}
      </VersionText>
    </SkeletonRegion>
  );
}

const DIFFS = new WeakMap<object, { previous: object | null; diff: VersionDiff }>();

export function versionDiffOf(read: {
  previous: Description | null;
  description: Description;
}): VersionDiff {
  const kept = DIFFS.get(read.description);

  if (kept !== undefined && kept.previous === read.previous) return kept.diff;

  const diff = versionDiff(read.previous, read.description);
  DIFFS.set(read.description, { previous: read.previous, diff });

  return diff;
}

const VERSION_FAILED = readFailedWords("the version");

function VersionContent({
  read,
  view,
  title,
  section,
  task,
}: {
  read: Exclude<ViewedVersion["read"], { kind: typeof HISTORY_READ.FAILED }>;
  view: VersionViewMode;
  title: string | undefined;
  section: number | undefined;
  task: MentionedTask | undefined;
}): React.JSX.Element {
  if (read.kind === HISTORY_READ.READING)
    return <VersionSkeleton title={title} section={section} />;

  const diff =
    view === VERSION_VIEW_MODE.FULL
      ? versionDiffOf({ previous: null, description: read.description })
      : versionDiffOf(read);

  const unchanged = view === VERSION_VIEW_MODE.DIFF && read.previous !== null && !diff.changed;

  return (
    <>
      {unchanged ? <p className={VERSION_NOTE}>{VERSION_HISTORY_WORDS.NO_CHANGE}</p> : null}
      {task === undefined ? (
        <VersionBody diff={diff} title={title} section={section} task={task} />
      ) : (
        <DescriptionPictures
          taskId={task.taskId}
          text={`${read.description.body}\n${read.previous?.body ?? ""}`}
        >
          <VersionBody diff={diff} title={title} section={section} task={task} />
        </DescriptionPictures>
      )}
    </>
  );
}

export interface VersionRestore {
  readonly busy: boolean;
  readonly onRestore: (seq?: number) => void;
}

export function useVersionRestore(
  history: Pick<DescriptionHistoryControl, "onRestore">,
  onRestored: () => void,
): VersionRestore {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const restoring = useRef(false);

  const onRestore = (seq?: number) => {
    if (restoring.current) return;
    restoring.current = true;
    setBusy(true);
    history.onRestore(seq).then((result) => {
      restoring.current = false;
      setBusy(false);

      if (result.status === ACTION_RESULT_STATUS.ACCEPTED) onRestored();
      else {
        toast({
          words: result.reason,
          tone: STATUS_TONE.DANGER,
          failure: { surface: VERSION_RESTORE.surface, cause: result },
        });
      }
    });
  };

  return { busy, onRestore };
}

function VersionDocument({
  version,
  children,
}: {
  version: number | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  usePlaceKept(
    scroller,
    KEPT_SCROLL.VERSION_DOCUMENT,
    version === undefined ? undefined : String(version),
  );

  return <DocumentScroll ref={scroller}>{children}</DocumentScroll>;
}

function VersionPageFrame({
  version,
  lead,
  title,
  actions,
  phoneGroups,
  failed,
  children,
}: {
  version?: number | undefined;
  lead?: React.ReactNode;
  title: React.ReactNode;
  actions: React.ReactNode;
  phoneGroups?: (() => readonly (readonly MenuEntry[])[]) | undefined;
  failed?: React.ReactNode;
  children?: React.ReactNode;
}): React.JSX.Element {
  const titled = (
    <Text
      as={TEXT_ELEMENT.H1}
      variant={TEXT_VARIANT.TOOLBAR_TITLE}
      truncate
      className="ui-toolbar-title"
    >
      {title}
    </Text>
  );

  return (
    <>
      {lead === undefined ? (
        <Toolbar title={titled} actions={actions} />
      ) : (
        <PhoneHead
          place="version"
          start={lead}
          title={titled}
          end={
            phoneGroups === undefined ? (
              actions
            ) : (
              <PlaceMore thing={VERSION_THING} shown groups={phoneGroups} />
            )
          }
        />
      )}
      <Fill className="desktop-document @container/description-document">
        {failed ?? <VersionDocument version={version}>{children}</VersionDocument>}
      </Fill>
    </>
  );
}

export function VersionView({
  viewing,
  author,
  restore,
  title,
  section,
  task,
  lead,
  onRetry,
}: {
  viewing: ViewedVersion;
  author?: Actor | undefined;
  restore: VersionRestore;
  title?: string | undefined;
  section?: number | undefined;
  task?: MentionedTask | undefined;
  lead?: React.ReactNode;
  onRetry: () => void;
}): React.JSX.Element {
  const [view, setView] = useState<VersionViewMode>(VERSION_VIEW_MODE.DIFF);
  const { line, read } = viewing;
  const hasPrevious = read.kind === HISTORY_READ.READY && read.previous !== null;

  return (
    <VersionPageFrame
      version={line.seq}
      lead={lead}
      title={
        <span className={VERSION_HEAD}>
          {author === undefined ? null : <ActorRef actor={author} byName chip />}
          {author === undefined ? null : viaMarkOf(line.lastEdit.via)}
          <Tooltip label={momentText(line.lastEdit.at)}>
            <time dateTime={new Date(line.lastEdit.at).toISOString()}>
              {dayAndTimeText(line.lastEdit.at)}
            </time>
          </Tooltip>
        </span>
      }
      actions={
        <span className={VERSION_ACTIONS}>
          {hasPrevious ? (
            <ChoiceBar
              look={CHOICE_BAR_LOOK.SEGMENTED}
              size={CHOICE_BAR_SIZE.COMPACT}
              label={VERSION_HISTORY_WORDS.VIEW}
              value={view}
              items={VERSION_VIEW_ITEMS}
              onChange={setView}
            />
          ) : null}
          <Tooltip
            label={viewing.current ? VERSION_HISTORY_WORDS.ALREADY_CURRENT : undefined}
            fixedCopy
          >
            <Button
              variant={BUTTON_VARIANT.PRIMARY}
              disabled={viewing.current}
              focusableWhenDisabled
              busy={restore.busy}
              busyLabel={RESTORING}
              onClick={() => restore.onRestore()}
            >
              {VERSION_HISTORY_WORDS.RESTORE}
            </Button>
          </Tooltip>
        </span>
      }
      phoneGroups={() => [
        [
          {
            label: VERSION_HISTORY_WORDS.RESTORE,
            icon: <RotateCcwIcon />,
            disabled: viewing.current || restore.busy,
            detail: viewing.current ? VERSION_HISTORY_WORDS.ALREADY_CURRENT : undefined,
            onSelect: () => restore.onRestore(),
          },
        ],
        ...phoneFindGroups(),
      ]}
      failed={
        read.kind === HISTORY_READ.FAILED ? (
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.DESCRIPTION_VERSION_READ)}
            onRetry={onRetry}
            placement={ERROR_STATE_PLACEMENT.CENTERED}
          >
            {VERSION_FAILED}
          </ErrorState>
        ) : undefined
      }
    >
      {read.kind === HISTORY_READ.FAILED ? null : (
        <VersionContent read={read} view={view} title={title} section={section} task={task} />
      )}
    </VersionPageFrame>
  );
}

export function VersionPageSkeleton({
  lead,
  title,
  section,
}: {
  lead?: React.ReactNode;
  title: string | undefined;
  section: number | undefined;
}): React.JSX.Element {
  return (
    <VersionPageFrame
      lead={lead}
      title={<Skeleton width={BAR_SKELETON.MOMENT} />}
      actions={<Skeleton kind={SKELETON_KIND.CONTROL} width={BAR_SKELETON.RESTORE} />}
    >
      <VersionSkeleton title={title} section={section} />
    </VersionPageFrame>
  );
}
