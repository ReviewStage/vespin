import { localAgentRefusalWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, type AgentTurnChangesAnswerView } from "@repo/features/agent-view";
import type { AgentChangedFile } from "@repo/features/agent-wire";
import {
  CHANGES_WORDS,
  fileNotice,
  filesWords,
  folderAndName,
  startsCollapsed,
  TURN_CHANGES_WORDS,
  treeOrder,
} from "@repo/features/changed-files";
import { callHeading, WORKED_SEPARATOR } from "@repo/features/time-format";
import {
  BAR_TITLE,
  BUTTON_LOOK,
  ChangedFileRow,
  DiffView,
  EmptyState,
  GLYPH,
  glyphSymbol,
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
import { useMemo, useState } from "react";
import { useTurnChanges } from "../agents/use-turn-changes.js";
import { useOnOwnTab } from "../tab-route.js";

export const TURN_CHANGES_ROUTE = {
  LIST: "/agents/[id]/turn/[line]",
  FILE: "/agents/[id]/turn/[line]/file",
} as const;

const TURN_WORDS = {
  TITLE: "Changes in this turn",
  PREVIOUS: "Previous file",
  NEXT: "Next file",
  MORE: "More",
  WRAP: "Wrap lines",
  NOT_FOUND: "This file isn't in the turn's changes.",
  FOLDED: "Diff folded",
  FOLDED_WHY: "Deleted, generated, and very large files start folded.",
  SHOW_DIFF: "Show diff",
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

  const subtitle = [
    Number.isFinite(at) && at > 0 ? callHeading(at, Date.now()) : undefined,
    landed ? filesWords(files.length) : undefined,
  ]
    .filter((words) => words !== undefined)
    .join(WORKED_SEPARATOR);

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
      <StackSubtitle words={subtitle} leading={regular} />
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
  const router = useRouter();
  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const changes = useTurnChanges(key.id, key.line);
  const [wrap, setWrap] = useState(true);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const ordered = useMemo(() => filesOf(changes.answer), [changes.answer]);
  const at = ordered.findIndex((file) => file.path === path);
  const file = ordered[at];
  const { folder, name } = folderAndName(path);

  const stepTo = (next: string | undefined) => {
    if (next !== undefined) router.setParams({ path: next });
  };

  const bar = (
    <>
      <Stack.Screen
        options={{ title: name, headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT } }}
      />
      <StackSubtitle words={folder} leading={regular} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel={TURN_WORDS.PREVIOUS}
          disabled={at <= 0}
          icon={glyphSymbol(GLYPH.PREVIOUS_ITEM)}
          onPress={() => stepTo(ordered[at - 1]?.path)}
        >
          {TURN_WORDS.PREVIOUS}
        </Stack.Toolbar.Button>
        <Stack.Toolbar.Button
          accessibilityLabel={TURN_WORDS.NEXT}
          disabled={at === -1 || at >= ordered.length - 1}
          icon={glyphSymbol(GLYPH.NEXT_ITEM)}
          onPress={() => stepTo(ordered[at + 1]?.path)}
        >
          {TURN_WORDS.NEXT}
        </Stack.Toolbar.Button>
        <Stack.Toolbar.Menu icon={glyphSymbol(GLYPH.MORE)} accessibilityLabel={TURN_WORDS.MORE}>
          <Stack.Toolbar.Label>{TURN_WORDS.MORE}</Stack.Toolbar.Label>
          <Stack.Toolbar.MenuAction isOn={wrap} onPress={() => setWrap(!wrap)}>
            {TURN_WORDS.WRAP}
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
    </>
  );

  const notice = file === undefined ? undefined : fileNotice(file);
  const folded = file !== undefined && startsCollapsed(file) && !unfolded.has(file.path);

  if (file !== undefined && notice === undefined && !folded && file.patch !== null) {
    return (
      <>
        {bar}
        <DiffView
          patch={file.patch}
          path={file.path}
          wrap={wrap}
          unreadable={
            <Screen>
              <EmptyState title={CHANGES_WORDS.UNREADABLE} symbol={GLYPH.FILE} />
            </Screen>
          }
          testID="turn-diff"
        />
      </>
    );
  }

  const landed = changes.answer !== undefined && "files" in changes.answer;

  const state = !landed ? (
    <TurnState {...changes} />
  ) : file === undefined ? (
    <EmptyState title={TURN_WORDS.NOT_FOUND} symbol={GLYPH.CHANGES} />
  ) : notice !== undefined ? (
    <EmptyState title={notice} symbol={GLYPH.FILE} />
  ) : (
    <EmptyState
      title={TURN_WORDS.FOLDED}
      description={TURN_WORDS.FOLDED_WHY}
      symbol={GLYPH.CHANGES}
      action={{
        label: TURN_WORDS.SHOW_DIFF,
        onPress: () => setUnfolded(new Set([...unfolded, file.path])),
        look: BUTTON_LOOK.BORDERED,
      }}
    />
  );

  return (
    <>
      {bar}
      <Screen>{state}</Screen>
    </>
  );
}
