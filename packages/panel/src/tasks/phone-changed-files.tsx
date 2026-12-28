import type { AgentChangedFile } from "@repo/features/agent-wire";
import {
  CHANGES_WORDS,
  changesTally,
  filesWords,
  filterFiles,
  folderAndName,
  STATUS_WORDS,
  treeOrder,
} from "@repo/features/changed-files";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  COLLECTION_STATE,
  CollectionPage,
  type CollectionState,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  Fill,
  List,
  ListRow,
  PAGE_FRAME,
  PAGE_WIDTH,
  PAGER_AXIS,
  PAGER_COUNT,
  Pager,
  SearchField,
  TabNotice,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { CheckIcon, GLYPH } from "@repo/ui/icons";
import { type ComponentProps, useEffect, useMemo, useRef, useState } from "react";
import {
  HandTabActionsContext,
  type TabActionGroups,
  useTabActions,
} from "../desktop/strip-tabs.js";
import { failureShown } from "../failure-report.js";
import { AgentChangesTab, type ChangesReads, useChangesMenu } from "./agent-changes-tab.js";
import { StatusLetter } from "./changes-list.js";
import { FileTypeIcon } from "./file-type-icon.js";
import { barMenuItems } from "./file-view.js";
import { LinesChanged } from "./lines-changed.js";
import { PullRequestWriteNote } from "./pull-request-writes.js";

const WORDS = {
  FILES: "Changed files",
  FIND: "Find a file",
  NONE_FOUND: "No files match.",
  HIDE_VIEWED: "Hide viewed",
  ALL_VIEWED: "Every file is viewed.",
  VIEWED: "Viewed",
  PREVIOUS: "Previous file",
  NEXT: "Next file",
  viewed: (count: number) => `${count} viewed`,
} as const;

const NO_FILES: readonly AgentChangedFile[] = [];

type ChangesTabProps = Omit<
  ComponentProps<typeof AgentChangesTab>,
  "files" | "onlyFile" | "fileReveal" | "overscroll" | "host"
>;

export function PhoneChangedFiles({
  file,
  onFile,
  ...tab
}: ChangesTabProps & {
  file: string | undefined;
  onFile: (path: string) => void;
}): React.JSX.Element {
  const { reads, reveal, shown } = tab;
  const { pullRequest } = reads;
  const files = useMemo(() => treeOrder(pullRequest?.files ?? NO_FILES), [pullRequest]);
  const [hideViewed, setHideViewed] = useState(false);
  const [fileActions, setFileActions] = useState<TabActionGroups | undefined>(undefined);
  const [lastFile, setLastFile] = useState(file);

  if (file !== undefined && file !== lastFile) setLastFile(file);

  const latest = useRef({ path: reveal?.thread.path, onFile });
  latest.current = { path: reveal?.thread.path, onFile };
  useEffect(() => {
    const { path, onFile } = latest.current;

    if (path !== undefined) onFile(path);
  }, [reveal?.ask]);

  const reading = changesReading(reads);
  const menu = useChangesMenu({ pullRequest, reading });

  const listActions: TabActionGroups = [
    ...(reads.viewedFiles.marks === undefined
      ? []
      : [
          [
            {
              label: WORDS.HIDE_VIEWED,
              checked: hideViewed,
              onSelect: () => setHideViewed(!hideViewed),
            },
          ],
        ]),
    ...barMenuItems(menu),
  ];

  useTabActions(shown ? (file === undefined ? listActions : fileActions) : undefined);

  return (
    <>
      <Fill className="[&[hidden]]:hidden" hidden={file !== undefined}>
        <FilesList reads={reads} files={files} hideViewed={hideViewed} onFile={onFile} />
      </Fill>
      {lastFile === undefined ? null : (
        <Fill className="[&[hidden]]:hidden" hidden={file === undefined}>
          <HandTabActionsContext value={setFileActions}>
            <AgentChangesTab
              {...tab}
              shown={shown && file !== undefined}
              onlyFile={lastFile}
              reveal={reveal?.thread.path === lastFile ? reveal : undefined}
            />
          </HandTabActionsContext>
          <FileSteps files={files} file={lastFile} onFile={onFile} />
        </Fill>
      )}
    </>
  );
}

function changesReading({ answer, out }: ChangesReads): boolean {
  return answer === undefined || (out && "failure" in answer);
}

function listState(reads: ChangesReads, kept: readonly AgentChangedFile[]): CollectionState {
  if (changesReading(reads)) return COLLECTION_STATE.LOADING;

  if (reads.answer !== undefined && "failure" in reads.answer) return COLLECTION_STATE.ERROR;

  return kept.length === 0 ? COLLECTION_STATE.EMPTY : COLLECTION_STATE.READY;
}

function FilesList({
  reads,
  files,
  hideViewed,
  onFile,
}: {
  reads: ChangesReads;
  files: readonly AgentChangedFile[];
  hideViewed: boolean;
  onFile: (path: string) => void;
}): React.JSX.Element {
  const { answer, pullRequest, viewedFiles } = reads;
  const [query, setQuery] = useState("");
  const viewed = (path: string) => viewedFiles.marks?.viewed(path) === true;
  const found = filterFiles(files, query);
  const kept = hideViewed ? found.filter((file) => !viewed(file.path)) : found;

  const nothing =
    pullRequest === null
      ? CHANGES_WORDS.NO_PULL_REQUEST
      : files.length === 0
        ? CHANGES_WORDS.EMPTY
        : found.length === 0
          ? WORDS.NONE_FOUND
          : WORDS.ALL_VIEWED;

  return (
    <CollectionPage
      frame={PAGE_FRAME.TOOLBAR}
      width={PAGE_WIDTH.FULL}
      label={WORDS.FILES}
      toolbar={
        <>
          <PullRequestWriteNote writes={viewedFiles} />
          {pullRequest?.truncated === true ? (
            <TabNotice>
              <p>{CHANGES_WORDS.TRUNCATED}</p>
            </TabNotice>
          ) : null}
        </>
      }
      filters={
        files.length === 0 ? undefined : (
          <div className="min-w-0 flex-1">
            <SearchField
              label={WORDS.FIND}
              placeholder={WORDS.FIND}
              value={query}
              onChange={setQuery}
              onClear={() => setQuery("")}
            />
          </div>
        )
      }
      intro={
        files.length === 0 ? undefined : (
          <FilesTally files={files} viewed={files.filter((file) => viewed(file.path)).length} />
        )
      }
      state={listState(reads, kept)}
      loadingLabel={CHANGES_WORDS.READING}
      empty={<EmptyState icon={<GLYPH.PULL_REQUEST_CHANGES />}>{nothing}</EmptyState>}
      error={
        <ErrorState
          failure={failureShown({
            surface: FAILURE_SURFACE.AGENT_CHANGES_READ,
            cause: answer !== undefined && "failure" in answer ? answer : FAILURE_CONDITION.UNREAD,
          })}
          onRetry={reads.ask}
          placement={ERROR_STATE_PLACEMENT.CENTERED}
        >
          {CHANGES_WORDS.FAILED}
        </ErrorState>
      }
    >
      <List label={WORDS.FILES}>
        {kept.map((file) => (
          <FileRow
            key={file.path}
            file={file}
            viewed={viewed(file.path)}
            onPress={() => onFile(file.path)}
          />
        ))}
      </List>
    </CollectionPage>
  );
}

function FilesTally({
  files,
  viewed,
}: {
  files: readonly AgentChangedFile[];
  viewed: number;
}): React.JSX.Element {
  const tally = changesTally(files);

  return (
    <Text
      as={TEXT_ELEMENT.P}
      variant={TEXT_VARIANT.CAPTION}
      tone={TEXT_TONE.MUTED}
      className="pb-control-gap"
    >
      {filesWords(tally.files)} ·{" "}
      <LinesChanged additions={tally.additions} deletions={tally.deletions} />
      {viewed === 0 ? null : ` · ${WORDS.viewed(viewed)}`}
    </Text>
  );
}

function FileRow({
  file,
  viewed,
  onPress,
}: {
  file: AgentChangedFile;
  viewed: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const { folder, name } = folderAndName(file.path);

  return (
    <ListRow
      leading={
        <span className="inline-flex items-center gap-icon-gap [&>svg]:size-control-icon">
          <StatusLetter status={file.status} />
          <FileTypeIcon name={name} />
        </span>
      }
      title={name}
      titleReplayMasked
      description={folder === "" ? undefined : folder}
      descriptionReplayMasked
      describedAs={[STATUS_WORDS[file.status], ...(viewed ? [WORDS.VIEWED] : [])].join(", ")}
      muted={viewed}
      meta={
        <span className="inline-flex items-center gap-icon-gap [&>svg]:size-control-icon">
          {viewed ? <CheckIcon aria-hidden="true" /> : null}
          <LinesChanged additions={file.additions} deletions={file.deletions} />
        </span>
      }
      onPress={onPress}
    />
  );
}

function FileSteps({
  files,
  file,
  onFile,
}: {
  files: readonly AgentChangedFile[];
  file: string;
  onFile: (path: string) => void;
}): React.JSX.Element | null {
  const at = files.findIndex((each) => each.path === file);

  if (at === -1 || files.length < 2) return null;

  const stepTo = (to: number) => {
    const path = files[to]?.path;

    return path === undefined ? undefined : () => onFile(path);
  };

  return (
    <footer className="flex flex-none justify-end border-0 border-t border-border px-column-inset py-ui-8">
      <Pager
        axis={PAGER_AXIS.HORIZONTAL}
        place={{ at: at + 1, total: files.length }}
        count={PAGER_COUNT.BETWEEN}
        previous={{ label: WORDS.PREVIOUS, onStep: stepTo(at - 1) }}
        next={{ label: WORDS.NEXT, onStep: stepTo(at + 1) }}
      />
    </footer>
  );
}
