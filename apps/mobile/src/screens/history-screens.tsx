import {
  revisionSummary,
  revisionWriterName,
  VERSION_HISTORY_WORDS,
} from "@repo/features/description-history-words";
import { type VersionDiff, versionDiff } from "@repo/features/description-version-diff";
import {
  LINK_DESTINATION,
  linkOf,
  linkWorkspaceStep,
  taskLinkStep,
} from "@repo/features/link-grammar";
import { providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import {
  DESCRIPTION_ACTOR,
  type DescriptionLastEdit,
  HISTORY_READ,
} from "@repo/features/task-wire";
import { dayAndTimeText } from "@repo/features/time-format";
import { readingWords, showMoreWords, VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaceExperiment, selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { EXPERIMENT } from "@repo/settings";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  BUZZ,
  EmptyState,
  GLYPH,
  LIST_LOOK,
  LinkRow,
  ListSection,
  LOADING_ROW_LOOK,
  LoadingRow,
  type LongPressGroup,
  NOTICE_KIND,
  ROW_ACTION_TONE,
  RowForEach,
  RowList,
  Screen,
  useColors,
  useFailureNotices,
  VERSION_WRITER,
  VersionRow,
  type VersionWriter,
  WordsRow,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useKeeping } from "../keeping.js";
import { type PictureOf, useMemberPictures } from "../member-pictures.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentWindow } from "../tasks/task-windows.js";
import {
  type DescriptionPictures,
  useDescriptionPictures,
} from "../tasks/use-description-pictures.js";
import { useNewestVersion, useTaskHistory, useTaskVersion } from "../tasks/use-history.js";
import { useTaskOverview } from "../tasks/use-tasks.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

const VERSION_ROUTE = "/tasks/version/[id]";

export const HISTORY_ROUTE = "/tasks/history/[id]";

const HISTORY_SYMBOL = GLYPH.HISTORY;

function versionNumber(spelled: string | undefined): number | undefined {
  const seq = Number(spelled);

  return Number.isInteger(seq) && seq >= 1 ? seq : undefined;
}

function versionWriter(
  lastEdit: DescriptionLastEdit,
  pictureOf: PictureOf,
  harness: ModelProvider | undefined,
): VersionWriter {
  switch (lastEdit.actor) {
    case DESCRIPTION_ACTOR.DEVELOPER:
      return {
        kind: VERSION_WRITER.PERSON,
        face: {
          name: revisionWriterName(lastEdit, undefined),
          picture: pictureOf(lastEdit.by?.userId),
        },
      };
    case DESCRIPTION_ACTOR.AGENT:
      return { kind: VERSION_WRITER.AGENT, name: revisionWriterName(lastEdit, undefined), harness };
    case DESCRIPTION_ACTOR.EARLIER:
      return { kind: VERSION_WRITER.EARLIER };
  }
}

const RESTORE_BAR = "Restore";

function useRestoreVersion(taskId: string): (seq: number) => Promise<boolean> {
  const acts = useHostActs();
  const write = useWrite();
  const notices = useFailureNotices();

  return (seq) => {
    const subject = { kind: WRITE_SUBJECT.TASK_DESCRIPTION, id: taskId };

    const undoOf = (undoTo: number | undefined) =>
      undoTo === undefined || undoTo === seq
        ? undefined
        : () =>
            void write(() => acts[ACT_KIND.TASKS_RESTORE]({ taskId, seq: undoTo }), {
              refused: ({ restored }) =>
                restored ? undefined : VERSION_HISTORY_WORDS.UNDO_REFUSED,
              unanswered: VERSION_HISTORY_WORDS.UNDO_REFUSED,
              retry: true,
              subject,
              went: BUZZ.SUCCESS,
            });

    let replaced: number | undefined;

    return write(
      () =>
        acts[ACT_KIND.TASKS_RESTORE]({ taskId, seq }).then((answer) => {
          replaced = answer.replaced;

          return answer;
        }),
      {
        refused: ({ restored }) => (restored ? undefined : VERSION_HISTORY_WORDS.RESTORE_REFUSED),
        unanswered: VERSION_HISTORY_WORDS.RESTORE_REFUSED,
        retry: true,
        subject,
        went: BUZZ.SUCCESS,
        done: () => {
          notices.say({
            kind: NOTICE_KIND.DONE,
            words: VERSION_HISTORY_WORDS.RESTORED,
            undo: undoOf(replaced),
          });
        },
      },
    );
  };
}

export function HistoryScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();

  return <History taskId={id} />;
}

function History({ taskId: id }: { readonly taskId: string }) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const history = useTaskHistory(id);
  const pictureOf = useMemberPictures();

  const listedAgents = useAgentWindow({
    kind: AGENT_WINDOW.ON_TASKS,
    taskIds: [id],
    archived: true,
  });

  const harnessOf = (agentId: string | undefined): ModelProvider | undefined => {
    const model = listedAgents.find((agent) => agent.id === agentId)?.model;

    return model === undefined ? undefined : providerOf(model);
  };

  const keeping = useKeeping();
  const restoreVersion = useRestoreVersion(id);
  const task = useTaskOverview(id)?.task;
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const linkStep = task === undefined ? undefined : linkWorkspaceStep(task.workspaceId, workspaces);

  // Note that behind Instant surfaces the older versions are read as the last one drawn comes on screen, below it, so nothing the reader sees moves; with it off they are read from the row that offers them.
  const { data: pagesOnScroll = false } = useQuery({
    ...appStateQuery,
    select: selectWorkspaceExperiment(task?.workspaceId, EXPERIMENT.INSTANT_SURFACES),
  });

  const versionMenu = (seq: number, current: boolean): readonly LongPressGroup[] => {
    const link =
      task === undefined || linkStep === undefined
        ? undefined
        : linkOf(
            { kind: LINK_DESTINATION.VERSION, taskId: taskLinkStep(task), revision: seq },
            linkStep,
          );

    return [
      link === undefined
        ? []
        : [
            {
              label: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
              symbol: GLYPH.LINK,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: () => keeping.copyWords(link),
            },
            {
              label: VERB.OPEN_IN_BROWSER,
              symbol: GLYPH.OPEN_EXTERNALLY,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: () => openInSafari(link),
            },
          ],
      current || history.read.standing === HELD_STANDING.KEPT
        ? []
        : [
            {
              label: VERSION_HISTORY_WORDS.RESTORE,
              symbol: GLYPH.RESTORE,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: () => void restoreVersion(seq),
            },
          ],
    ];
  };

  const page = heldValue(history.read);
  const revisions = page?.revisions ?? [];
  const earlier = page?.earlier;
  const newest = revisions[0]?.seq;

  const body =
    history.read.standing === HELD_STANDING.NEVER_FAILED ? (
      <EmptyState
        title={VERSION_HISTORY_WORDS.UNREAD}
        symbol={GLYPH.FAILED}
        readFailed
        retry={history.retry}
      />
    ) : history.read.standing === HELD_STANDING.NEVER ? (
      <EmptyState title={readingWords("the version history")} symbol={HISTORY_SYMBOL} loading />
    ) : revisions.length === 0 ? (
      <EmptyState title={VERSION_HISTORY_WORDS.NONE} symbol={HISTORY_SYMBOL} />
    ) : (
      <RowList look={LIST_LOOK.PLAIN}>
        <ListSection
          footer={
            history.older === HISTORY_READ.FAILED ? VERSION_HISTORY_WORDS.OLDER_UNREAD : undefined
          }
        >
          <RowForEach
            data={revisions}
            keyOf={(line) => `${line.seq}`}
            onAtEnd={pagesOnScroll ? history.onAtEnd : undefined}
          >
            {(line) => (
              <VersionRow
                writer={versionWriter(line.lastEdit, pictureOf, harnessOf(line.agentId))}
                name={revisionWriterName(line.lastEdit, history.readerId)}
                summary={revisionSummary(line)}
                at={line.lastEdit.at}
                current={line.seq === newest}
                first={line.seq === newest}
                menu={versionMenu(line.seq, line.seq === newest)}
                onPress={() =>
                  router.push({
                    pathname: onOwnTab(VERSION_ROUTE),
                    params: {
                      id,
                      seq: String(line.seq),
                      at: String(line.lastEdit.at),
                      newest: String(newest),
                    },
                  })
                }
              />
            )}
          </RowForEach>
          {earlier === undefined ? null : pagesOnScroll ? (
            history.older === HISTORY_READ.READING ? (
              <LoadingRow words={readingWords("older versions")} look={LOADING_ROW_LOOK.LIST_END} />
            ) : null
          ) : (
            <LinkRow
              symbol={GLYPH.MORE}
              label={
                history.older === HISTORY_READ.READING
                  ? readingWords("older versions")
                  : showMoreWords(earlier - 1)
              }
              disabled={
                history.older === HISTORY_READ.READING ||
                history.read.standing === HELD_STANDING.KEPT
              }
              onPress={history.readOlder}
            />
          )}
        </ListSection>
      </RowList>
    );

  return (
    <>
      <Stack.Screen options={{ title: VERSION_HISTORY_WORDS.TITLE }} />
      <Screen>{body}</Screen>
    </>
  );
}

export function VersionScreen() {
  const {
    id = "",
    seq: spelled,
    at,
    newest: spelledNewest,
  } = useLocalSearchParams<{ id: string; seq?: string; at?: string; newest?: string }>();

  const seq = versionNumber(spelled);
  const savedAt = Number(at);
  const newest = versionNumber(spelledNewest);
  const opened = Number.isFinite(savedAt) && at !== undefined ? savedAt : undefined;

  if (seq === undefined) {
    return (
      <Screen>
        <EmptyState title={VERSION_HISTORY_WORDS.VERSION_UNREAD} symbol={HISTORY_SYMBOL} />
      </Screen>
    );
  }

  return <Version taskId={id} seq={seq} at={opened} newest={newest} />;
}

function VersionWords({
  diff,
  first,
  onOpenLink,
  pictureSource,
  videoAt,
  fileAt,
}: DescriptionPictures & {
  readonly diff: VersionDiff;
  readonly first: boolean;
  readonly onOpenLink: (address: string) => void;
}) {
  const unchanged = !first && !diff.changed;
  const placed = useMemo(() => diff.units.map((unit, at) => ({ unit, at })), [diff]);

  return (
    <RowList look={LIST_LOOK.PLAIN}>
      <ListSection footer={unchanged ? VERSION_HISTORY_WORDS.NO_CHANGE : undefined}>
        <RowForEach data={placed} keyOf={({ at }) => `${at}`}>
          {({ unit, at }) => (
            <WordsRow
              words={unit.plain}
              change={unit.change}
              last={at === placed.length - 1}
              onOpenLink={onOpenLink}
              pictureSource={pictureSource}
              videoAt={videoAt}
              fileAt={fileAt}
            />
          )}
        </RowForEach>
      </ListSection>
    </RowList>
  );
}

function Version({
  taskId,
  seq,
  at,
  newest,
}: {
  readonly taskId: string;
  readonly seq: number;
  readonly at: number | undefined;
  readonly newest: number | undefined;
}) {
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const openLink = useOpenLink(useTaskOverview(taskId)?.task.workspaceId);
  const restoreVersion = useRestoreVersion(taskId);
  const overview = useTaskOverview(taskId);

  const version = useTaskVersion(
    taskId,
    seq,
    overview?.document?.lastEdit?.at,
    overview?.task.name,
  );

  const [restoring, setRestoring] = useState(false);
  const standing = useNewestVersion(taskId);
  const current = (standing.seq ?? newest) === seq;
  const answer = version.data;
  const read = answer === undefined || "failure" in answer ? undefined : answer.revision;

  const diff = useMemo(
    () => (read === undefined ? undefined : versionDiff(read.previous, read.description)),
    [read],
  );

  const shownPictures = useDescriptionPictures(read?.description.body);
  const struckPictures = useDescriptionPictures(read?.previous?.body);

  const pictureSource = (written: string) => {
    const shown = shownPictures.pictureSource(written);

    return shown === undefined ? struckPictures.pictureSource(written) : shown;
  };

  const videoAt = (written: string) =>
    shownPictures.videoAt(written) ?? struckPictures.videoAt(written);

  const fileAt = (written: string) =>
    shownPictures.fileAt(written) ?? struckPictures.fileAt(written);

  const restore = () => {
    if (restoring) return;
    setRestoring(true);
    void restoreVersion(seq).then(() => setRestoring(false));

    if (navigation.isFocused()) router.back();
  };

  const body = version.isPending ? (
    <EmptyState title={readingWords("this version")} symbol={HISTORY_SYMBOL} loading />
  ) : read === undefined || diff === undefined ? (
    <EmptyState
      title={VERSION_HISTORY_WORDS.VERSION_UNREAD}
      symbol={GLYPH.FAILED}
      readFailed
      retry={() => void version.refetch()}
    />
  ) : (
    <VersionWords
      diff={diff}
      first={read.previous === null}
      onOpenLink={openLink}
      pictureSource={pictureSource}
      videoAt={videoAt}
      fileAt={fileAt}
    />
  );

  const name = at === undefined ? VERSION_HISTORY_WORDS.TITLE : dayAndTimeText(at);

  return (
    <>
      <Stack.Screen options={{ title: name }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          tintColor={colors.TEXT}
          accessibilityLabel={
            current ? VERSION_HISTORY_WORDS.ALREADY_CURRENT : VERSION_HISTORY_WORDS.RESTORE
          }
          disabled={current || restoring || standing.kept}
          onPress={restore}
        >
          {RESTORE_BAR}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen>{body}</Screen>
    </>
  );
}
