import type { AgentChangedFile } from "@repo/features/agent-wire";
import {
  CHANGES_WORDS,
  fileNotice,
  folderAndName,
  startsCollapsed,
  treeOrder,
} from "@repo/features/changed-files";
import {
  BAR_TITLE,
  BUTTON_LOOK,
  DIFF_SPLIT_WIDTH,
  EmptyState,
  GLYPH,
  glyphSymbol,
  StackSubtitle,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack, useRouter } from "expo-router";
import { type ReactNode, useMemo, useState } from "react";
import { useWindowDimensions } from "react-native";

const CHANGED_FILE_WORDS = {
  MORE: "More",
  VIEWED: "Viewed",
  SPLIT: "Split view",
  PREVIOUS: "Previous file",
  NEXT: "Next file",
  WRAP: "Wrap lines",
  OPEN_ON_GITHUB: "Open on GitHub",
  FOLDED: "Diff folded",
  FOLDED_WHY: "Deleted, generated, and very large files start folded.",
  SHOW_DIFF: "Show diff",
} as const;

const NO_FILES: readonly AgentChangedFile[] = [];

export interface ChangedFileView {
  readonly ordered: readonly AgentChangedFile[];
  readonly at: number;
  readonly file: AgentChangedFile | undefined;
  readonly folder: string;
  readonly name: string;
  readonly notice: string | undefined;
  readonly folded: boolean;
  readonly patch: string | undefined;
  readonly wrap: boolean;
  readonly split: boolean;
  readonly splittable: boolean;
  readonly setWrap: (wrap: boolean) => void;
  readonly setSplit: (split: boolean) => void;
  readonly unfold: () => void;
  readonly stepTo: (path: string | undefined) => void;
}

export function useChangedFile(
  files: readonly AgentChangedFile[] | undefined,
  path: string,
): ChangedFileView {
  const router = useRouter();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const { width } = useWindowDimensions();
  const [wrap, setWrap] = useState(true);
  const [split, setSplit] = useState(true);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const ordered = useMemo(() => (files === undefined ? NO_FILES : treeOrder(files)), [files]);
  const at = ordered.findIndex((each) => each.path === path);
  const file = ordered[at];
  const { folder, name } = folderAndName(path);
  const notice = file === undefined ? undefined : fileNotice(file);
  const folded = file !== undefined && startsCollapsed(file) && !unfolded.has(file.path);
  const splittable = regular && width >= DIFF_SPLIT_WIDTH;

  const patch =
    file !== undefined && notice === undefined && !folded && file.patch !== null
      ? file.patch
      : undefined;

  return {
    ordered,
    at,
    file,
    folder,
    name,
    notice,
    folded,
    patch,
    wrap,
    split: splittable && split,
    splittable,
    setWrap,
    setSplit,
    unfold: () => {
      if (file !== undefined) setUnfolded(new Set([...unfolded, file.path]));
    },
    stepTo: (next) => {
      if (next !== undefined) router.setParams({ path: next });
    },
  };
}

export function ChangedFileBar({
  view,
  viewed,
  onOpenOnGitHub,
}: {
  readonly view: ChangedFileView;
  readonly viewed?:
    | { readonly on: boolean; readonly disabled: boolean; readonly toggle: () => void }
    | undefined;
  readonly onOpenOnGitHub?: (() => void) | undefined;
}) {
  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const { ordered, at } = view;

  return (
    <>
      <Stack.Screen
        options={{
          title: view.name,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
      <StackSubtitle words={view.folder} leading={regular} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu
          icon={glyphSymbol(GLYPH.MORE)}
          accessibilityLabel={CHANGED_FILE_WORDS.MORE}
        >
          <Stack.Toolbar.Label>{CHANGED_FILE_WORDS.MORE}</Stack.Toolbar.Label>
          {viewed === undefined ? null : (
            <Stack.Toolbar.MenuAction
              isOn={viewed.on}
              disabled={viewed.disabled}
              onPress={viewed.toggle}
            >
              {CHANGED_FILE_WORDS.VIEWED}
            </Stack.Toolbar.MenuAction>
          )}
          {view.splittable ? (
            <Stack.Toolbar.MenuAction isOn={view.split} onPress={() => view.setSplit(!view.split)}>
              {CHANGED_FILE_WORDS.SPLIT}
            </Stack.Toolbar.MenuAction>
          ) : null}
          <Stack.Toolbar.MenuAction isOn={view.wrap} onPress={() => view.setWrap(!view.wrap)}>
            {CHANGED_FILE_WORDS.WRAP}
          </Stack.Toolbar.MenuAction>
          {onOpenOnGitHub === undefined ? null : (
            <Stack.Toolbar.MenuAction
              icon={glyphSymbol(GLYPH.OPEN_EXTERNALLY)}
              onPress={onOpenOnGitHub}
            >
              {CHANGED_FILE_WORDS.OPEN_ON_GITHUB}
            </Stack.Toolbar.MenuAction>
          )}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      {ordered.length > 1 ? (
        <Stack.Toolbar placement="bottom">
          <Stack.Toolbar.Spacer />
          <Stack.Toolbar.Button
            accessibilityLabel={CHANGED_FILE_WORDS.PREVIOUS}
            disabled={at <= 0}
            icon={glyphSymbol(GLYPH.PREVIOUS_ITEM)}
            tintColor={colors.TEXT}
            onPress={() => view.stepTo(ordered[at - 1]?.path)}
          >
            {CHANGED_FILE_WORDS.PREVIOUS}
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Button
            accessibilityLabel={CHANGED_FILE_WORDS.NEXT}
            disabled={at === -1 || at >= ordered.length - 1}
            icon={glyphSymbol(GLYPH.NEXT_ITEM)}
            tintColor={colors.TEXT}
            onPress={() => view.stepTo(ordered[at + 1]?.path)}
          >
            {CHANGED_FILE_WORDS.NEXT}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
    </>
  );
}

function openOnGitHubAction(onOpenOnGitHub: (() => void) | undefined) {
  return onOpenOnGitHub === undefined
    ? undefined
    : {
        label: CHANGED_FILE_WORDS.OPEN_ON_GITHUB,
        onPress: onOpenOnGitHub,
        look: BUTTON_LOOK.BORDERED,
      };
}

export function ChangedFileUnreadable({
  onOpenOnGitHub,
}: {
  readonly onOpenOnGitHub?: (() => void) | undefined;
}) {
  return (
    <EmptyState
      title={CHANGES_WORDS.UNREADABLE}
      symbol={GLYPH.FILE}
      action={openOnGitHubAction(onOpenOnGitHub)}
    />
  );
}

export function ChangedFileState({
  view,
  unread,
  notFound,
  onOpenOnGitHub,
}: {
  readonly view: ChangedFileView;
  readonly unread: ReactNode | undefined;
  readonly notFound: string;
  readonly onOpenOnGitHub?: (() => void) | undefined;
}) {
  if (unread !== undefined) return unread;

  if (view.file === undefined) return <EmptyState title={notFound} symbol={GLYPH.CHANGES} />;

  if (view.notice !== undefined)
    return (
      <EmptyState
        title={view.notice}
        symbol={GLYPH.FILE}
        action={openOnGitHubAction(onOpenOnGitHub)}
      />
    );

  return (
    <EmptyState
      title={CHANGED_FILE_WORDS.FOLDED}
      description={CHANGED_FILE_WORDS.FOLDED_WHY}
      symbol={GLYPH.CHANGES}
      action={{
        label: CHANGED_FILE_WORDS.SHOW_DIFF,
        onPress: view.unfold,
        look: BUTTON_LOOK.BORDERED,
      }}
    />
  );
}
