import { localAgentRefusalWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, type AgentTurnChangesAnswerView } from "@repo/features/agent-view";
import type { AgentChangedFile } from "@repo/features/agent-wire";
import {
  changesLine,
  changesTally,
  TURN_CHANGES_WORDS,
  treeOrder,
} from "@repo/features/changed-files";
import { callHeading, WORKED_SEPARATOR } from "@repo/features/time-format";
import {
  BAR_TITLE,
  ChangedFileRow,
  changesSubtitle,
  DiffView,
  EmptyState,
  GLYPH,
  LIST_LOOK,
  ListSection,
  RowList,
  Screen,
  StackSubtitle,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useTurnChanges } from "../agents/use-turn-changes.js";
import { useOnOwnTab } from "../tab-route.js";
import {
  ChangedFileBar,
  ChangedFileState,
  ChangedFileUnreadable,
  useChangedFile,
} from "./changed-file-screen.js";

export const TURN_CHANGES_ROUTE = {
  LIST: "/agents/[id]/turn/[line]",
  FILE: "/agents/[id]/turn/[line]/file",
} as const;

const TURN_WORDS = {
  TITLE: "Changes in this turn",
  NOT_FOUND: "This file isn't in the turn's changes.",
} as const;

const NO_FILES: readonly AgentChangedFile[] = [];

interface TurnKey {
  readonly id: string;
  readonly line: string;
  readonly at: string;
}

function useTurnKey(): TurnKey {
  const {
    id = "",
    line = "",
    at = "",
  } = useLocalSearchParams<{
    id: string;
    line: string;
    at: string;
  }>();

  return { id, line, at };
}

function filesOf(answer: AgentTurnChangesAnswerView | undefined): readonly AgentChangedFile[] {
  return answer !== undefined && "files" in answer ? treeOrder(answer.files) : NO_FILES;
}

function TurnState({
  answer,
  failed,
  retry,
}: {
  readonly answer: AgentTurnChangesAnswerView | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}) {
  if (answer === undefined) {
    return failed ? (
      <EmptyState
        title={TURN_CHANGES_WORDS.FAILED}
        symbol={GLYPH.FAILED}
        readFailed
        retry={retry}
      />
    ) : (
      <EmptyState title={TURN_CHANGES_WORDS.READING} symbol={GLYPH.CHANGES} loading />
    );
  }

  if (!("failure" in answer)) return null;

  if (answer.failure === AGENT_CALL_FAILURE.CHECKOUT_SNAPSHOT_MISSING) {
    return (
      <EmptyState
        title={TURN_CHANGES_WORDS.GONE}
        description={TURN_CHANGES_WORDS.GONE_WHY}
        symbol={GLYPH.CHANGES}
      />
    );
  }

  return (
    <EmptyState
      title={
        answer.failure === AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED
          ? localAgentRefusalWords(answer.localAgentRefusal, answer.refusedDevice)
          : TURN_CHANGES_WORDS.FAILED
      }
      symbol={GLYPH.FAILED}
      readFailed
      retry={retry}
    />
  );
}

export function TurnChangesScreen() {
  const key = useTurnKey();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const changes = useTurnChanges(key.id, key.line);
  const files = filesOf(changes.answer);
  const landed = changes.answer !== undefined && "files" in changes.answer;
  const at = Number(key.at);

  const when = Number.isFinite(at) && at > 0 ? callHeading(at, Date.now()) : undefined;
  const lead = when === undefined ? "" : `${when}${WORKED_SEPARATOR}`;
  const tally = landed ? changesTally(files) : undefined;

  const state = <TurnState {...changes} />;

  const empty = !landed ? (
    state
  ) : files.length === 0 ? (
    <EmptyState title={TURN_CHANGES_WORDS.EMPTY} symbol={GLYPH.CHANGES} />
  ) : undefined;

  const truncated =
    changes.answer !== undefined && "files" in changes.answer && changes.answer.truncated;

  return (
    <>
      <Stack.Screen
        options={{
          title: TURN_WORDS.TITLE,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
      <StackSubtitle
        words={tally === undefined ? (when ?? "") : `${lead}${changesLine(tally)}`}
        inked={
          tally === undefined ? undefined : [{ words: lead }, ...changesSubtitle(colors, tally)]
        }
        leading={regular}
      />
      <Screen>
        <RowList
          look={LIST_LOOK.PLAIN}
          empty={empty}
          onRefresh={async () => changes.retry()}
          onSelect={(path) =>
            router.push({
              pathname: onOwnTab(TURN_CHANGES_ROUTE.FILE),
              params: { id: key.id, line: key.line, at: key.at, path },
            })
          }
        >
          <ListSection footer={truncated ? TURN_CHANGES_WORDS.TRUNCATED : undefined}>
            {files.map((file) => (
              <ChangedFileRow key={file.path} file={file} />
            ))}
          </ListSection>
        </RowList>
      </Screen>
    </>
  );
}

export function TurnChangeFileScreen() {
  const key = useTurnKey();
  const { path = "" } = useLocalSearchParams<{ path: string }>();
  const changes = useTurnChanges(key.id, key.line);

  const files =
    changes.answer !== undefined && "files" in changes.answer ? changes.answer.files : undefined;

  const landed = files !== undefined;
  const view = useChangedFile(files, path);
  const bar = <ChangedFileBar view={view} />;

  if (view.file !== undefined && view.patch !== undefined) {
    return (
      <>
        {bar}
        <DiffView
          patch={view.patch}
          path={view.file.path}
          wrap={view.wrap}
          split={view.split}
          unreadable={
            <Screen>
              <ChangedFileUnreadable />
            </Screen>
          }
          testID="turn-diff"
        />
      </>
    );
  }

  return (
    <>
      {bar}
      <Screen>
        <ChangedFileState
          view={view}
          unread={landed ? undefined : <TurnState {...changes} />}
          notFound={TURN_WORDS.NOT_FOUND}
        />
      </Screen>
    </>
  );
}
