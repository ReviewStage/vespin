import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ARCHIVE_WRITE_GUARD_RULE, namesArchiveWrite } from "./shared/archive-write-guard.ts";
import { ARROW_KEY_GUARD_RULE, NAMES_ARROW_KEY } from "./shared/arrow-key-guard.ts";
import { BAR_ITEM_GUARD_RULE } from "./shared/bar-item-guard.ts";
import { BUSY_GUARD_RULE } from "./shared/busy-guard.ts";
import { COMMENT_GUARD_RULE, COMMENT_SOURCE, isCommentWatched } from "./shared/comment-guard.ts";
import {
  CYCLE_BASELINE,
  CYCLE_GUARD_PLUGIN,
  CYCLE_GUARD_RULE,
  cycleSuppressionProblems,
} from "./shared/cycle-guard.ts";
import { ENTITY_CHOICE_GUARD_RULE, isMobileSource } from "./shared/entity-choice-guard.ts";
import { GITHUB_MODULE_GUARD_RULE, namesGitHubBypass } from "./shared/github-module-guard.ts";
import { HEADING_GUARD_RULE } from "./shared/heading-guard.ts";
import { HOST_READ_GUARD_RULE, isWatchedSource } from "./shared/host-read-guard.ts";
import { KEPT_GUARD_RULE } from "./shared/kept-guard.ts";
import { LIVE_QUERY_GUARD_RULE, LIVE_QUERY_HOOK } from "./shared/live-query-guard.ts";
import { LIVE_REGION_GUARD_RULE } from "./shared/live-region-guard.ts";
import { LUCIDE_GUARD_RULE } from "./shared/lucide-guard.ts";
import { MESSAGE_BODY_GUARD_RULE, namesBodyPart } from "./shared/message-body-guard.ts";
import { MESSAGE_BOX_GUARD_RULE, namesBoxPart } from "./shared/message-box-guard.ts";
import { isOutsideUiNative, NATIVE_PRESS_GUARD_RULE } from "./shared/native-press-guard.ts";
import { isNativeStyleSource, NATIVE_SIZE_GUARD_RULE } from "./shared/native-size-guard.ts";
import { namesObjectKeys, OBJECT_KEYS_GUARD_RULE } from "./shared/object-keys-guard.ts";
import { OPEN_PAGE_GUARD_RULE } from "./shared/open-page-guard.ts";
import { isOverlayWatched, OVERLAY_GUARD_RULE } from "./shared/overlay-guard.ts";
import { namesEllipsisPlaceholder, PLACEHOLDER_GUARD_RULE } from "./shared/placeholder-guard.ts";
import {
  configWeakensGuard,
  guardSuppressionLines,
  ignoredFiles,
  isOutsideUi,
  JSX_SOURCE,
  PRESS_GUARD_RULE,
} from "./shared/press-guard.ts";
import { PRESS_LISTENER_GUARD_RULE } from "./shared/press-listener-guard.ts";
import { namesProviderSet, PROVIDER_LIST_GUARD_RULE } from "./shared/provider-list-guard.ts";
import { QUERY_STATUS_GUARD_RULE, watchesQueryStatus } from "./shared/query-status-guard.ts";
import { REPOSITORY_ROOT, TYPESCRIPT_SOURCE } from "./shared/repository-path.ts";
import { namesRetired, RETIRED_GUARD_RULE } from "./shared/retired.ts";
import { ROW_BEHAVIOR_GUARD_RULE } from "./shared/row-behavior-guard.ts";
import { namesSandboxDelete, SANDBOX_DELETE_GUARD_RULE } from "./shared/sandbox-delete-guard.ts";
import { SCROLL_BAR_GUARD_RULE } from "./shared/scroll-bar-guard.ts";
import { SETTINGS_ROW_END_GUARD_RULE } from "./shared/settings-row-end-guard.ts";
import { isSettingsPage, SETTINGS_SECTION_GUARD_RULE } from "./shared/settings-section-guard.ts";
import { SHADCN_FOCUS_GUARD_RULE, SHADCN_SOURCE } from "./shared/shadcn-focus-guard.ts";
import { callsSubjectBuilder, SHORTCUT_FLAG_GUARD_RULE } from "./shared/shortcut-flag-guard.ts";
import { SKELETON_GUARD_RULE } from "./shared/skeleton-guard.ts";
import { namesStoreModel, STORE_FAILURE_GUARD_RULE } from "./shared/store-failure-guard.ts";
import {
  isWatchedTest,
  SKIPPED_TEST_GUARD_RULE,
  SOURCE_READ_GUARD_RULE,
  TEST_SOURCE,
} from "./shared/test-guard.ts";
import { WRITE_MUTATION_GUARD_RULE } from "./shared/write-mutation-guard.ts";

function sourceFiles(): readonly string[] {
  const listed = spawnSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    {
      cwd: REPOSITORY_ROOT,
      encoding: "utf8",
    },
  );
  if (listed.status !== 0) throw new Error(`git ls-files failed:\n${listed.stderr}`);
  return listed.stdout.split("\0").filter((file) => file.length > 0);
}

const PRESS_LISTENER =
  /(?:document|window|globalThis|ownerDocument|defaultView)\s*\.\s*addEventListener\(\s*["'`](?:pointerdown|mousedown|touchstart|click|auxclick)/u;

const KEPT_STORAGE = /\b(?:localStorage|sessionStorage)\b|kept-storage/u;

const GUARDS = [
  {
    rule: PRESS_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: (absolute: string) => isOutsideUi(absolute),
    remedy: "Move the press onto a @repo/ui component or variant instead",
  },
  {
    rule: NATIVE_PRESS_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: (absolute: string) => isOutsideUiNative(absolute),
    remedy: "Move the press onto a @repo/ui-native component or variant instead",
  },
  {
    rule: NATIVE_SIZE_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) => isNativeStyleSource(absolute),
    remedy:
      "Draw the size with a step of @repo/ui-native's SPACE or RADIUS, or name it in packages/ui-native/src/tokens/space.ts",
  },
  {
    rule: BAR_ITEM_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: (absolute: string) => isMobileSource(absolute),
    remedy:
      "Hand the bar item its words as its title: a Button's children, or a Stack.Toolbar.Label among a Menu's",
  },
  {
    rule: ENTITY_CHOICE_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) => isMobileSource(absolute),
    remedy:
      "Build the choice with @repo/ui-native's statusChoice, priorityChoice, personChoice, unassignedChoice, taskChoice, or repositoryChoice, or add a helper there for a new kind",
  },
  {
    rule: SCROLL_BAR_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: () => true,
    remedy:
      "Draw the scroll with @repo/ui-native's Scroll, naming whether the stack's bar follows it, or hand a List stackScrollEdge()",
  },
  {
    rule: SETTINGS_ROW_END_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: () => true,
    remedy:
      "Stand the ⋯, chevron, or other glyph-wide press in the row's `end`, which keeps to the name's line at any width",
  },
  {
    rule: SETTINGS_SECTION_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: (absolute: string) => isSettingsPage(absolute),
    remedy:
      "Declare the section in packages/panel/src/settings/settings-sections.tsx and spread `settingsSectionHead`, so the settings search finds it",
  },
  {
    rule: ROW_BEHAVIOR_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: () => true,
    remedy:
      "Build the menu, rename, selection, or muted or unread state inside the row component every list of its kind draws, or name a new row component in tools/oxlint/vespin/row-behavior.json with its reason",
  },
  {
    rule: MESSAGE_BODY_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      namesBodyPart(readFileSync(absolute, "utf8")),
    remedy:
      "Draw the message through FeedMessage's rows (feed-message.tsx) or ChatMessageBody (manager-chat-tab.tsx), adding what it lacks there, or name a surface that differs on purpose in tools/oxlint/vespin/message-body.json with its reason",
  },
  {
    rule: MESSAGE_BOX_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      namesBoxPart(readFileSync(absolute, "utf8")),
    remedy:
      "Draw the box with useMessageBox and MessageBox (or MessageField) from message-box.tsx, adding the slot or option it lacks there, or name a box that differs on purpose in tools/oxlint/vespin/message-box.json with its reason",
  },
  {
    rule: PROVIDER_LIST_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      namesProviderSet(readFileSync(absolute, "utf8")),
    remedy:
      "Read MODEL_PROVIDERS from @repo/features/models-wire, or name a file whose list is a subset on purpose in tools/oxlint/vespin/provider-lists.json with its reason",
  },
  {
    rule: SANDBOX_DELETE_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      namesSandboxDelete(readFileSync(absolute, "utf8")),
    remedy:
      "Delete the agent's sandbox through packages/service/src/agents/session-sandboxes.ts, or name a file that must delete one in tools/oxlint/vespin/sandbox-deletes.json with its reason",
  },
  {
    rule: STORE_FAILURE_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      namesStoreModel(readFileSync(absolute, "utf8")),
    remedy:
      "Write the failure down before the recovery passes over it, with Effect.tapError(logStoreFailure) or logStoreFailureAmong from packages/service/src/http/store-failure.ts",
  },
  {
    rule: GITHUB_MODULE_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      namesGitHubBypass(readFileSync(absolute, "utf8")),
    remedy:
      "Send the request through @repo/github, and use a member's saved token through its GitHubMemberTokens, or name a file that must do otherwise in tools/oxlint/vespin/github-through-module.json with its reason",
  },
  {
    rule: SKELETON_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: () => true,
    remedy:
      "Draw the skeleton in a `*Skeleton` component, through the components the loaded state draws with",
  },
  {
    rule: BUSY_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: () => true,
    remedy:
      "Pass `busy` and `busyLabel` to the button (`useBusyPress` holds them), so a press that waits shows it is working",
  },
  {
    rule: OPEN_PAGE_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: (absolute: string) => isOutsideUi(absolute),
    remedy:
      "Draw a link instead (ButtonLink, TextLink, or Chip's href), so a page opens from a link",
  },
  {
    rule: HEADING_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: (absolute: string) => isOutsideUi(absolute),
    remedy:
      "Draw the heading with Text from @repo/ui (`as` for the element, a type role for the look) instead",
  },
  {
    rule: LIVE_REGION_GUARD_RULE,
    sources: JSX_SOURCE,
    watches: (absolute: string) => isOutsideUi(absolute),
    remedy:
      "Say it with `announce` from @repo/ui, or draw the words in ErrorState, EmptyState or NoteLine, instead",
  },
  {
    rule: ARROW_KEY_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      isOutsideUi(absolute) &&
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      NAMES_ARROW_KEY.test(readFileSync(absolute, "utf8")),
    remedy: "Step the list with useRovingKeys or List from @repo/ui instead",
  },
  {
    rule: LUCIDE_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      readFileSync(absolute, "utf8").includes("lucide-react"),
    remedy: "Import the icon from @repo/ui/icons instead",
  },
  {
    rule: LIVE_QUERY_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      readFileSync(absolute, "utf8").includes(LIVE_QUERY_HOOK),
    remedy:
      "Read the window through useWindow (apps/mobile/src/host/use-window.ts), which answers a read state",
  },
  {
    rule: PLACEHOLDER_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      namesEllipsisPlaceholder(readFileSync(absolute, "utf8")),
    remedy:
      "Drop the trailing ellipsis, so the placeholder ends on its last word; a value's shape such as `ghp_…` keeps its own",
  },
  {
    rule: OBJECT_KEYS_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/") &&
      existsSync(absolute) &&
      namesObjectKeys(readFileSync(absolute, "utf8")),
    remedy:
      "Read the keys through Effect's `Record.keys` (a record) or `Struct.keys` (a struct), which answer them typed",
  },
  {
    rule: PRESS_LISTENER_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      PRESS_LISTENER.test(readFileSync(absolute, "utf8")),
    remedy:
      "Close the popover through `onPressAway` on its AnchoredPopover or RectFloat, or `usePressAway`, instead",
  },
  {
    rule: KEPT_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      KEPT_STORAGE.test(readFileSync(absolute, "utf8")),
    remedy:
      "Keep the choice through `useKept` (`packages/panel/src/use-kept.ts`) instead, or name storage that is no view choice in tools/oxlint/vespin/kept-storage-allowed.json with its reason",
  },
  {
    rule: QUERY_STATUS_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      watchesQueryStatus(path.relative(REPOSITORY_ROOT, absolute).split(path.sep).join("/")),
    remedy:
      "Read the live read through `useHeld` (packages/panel/src/live-reads.ts), or name the file in tools/oxlint/vespin/query-status-exceptions.json with its task and reason",
  },
  {
    rule: HOST_READ_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) => isWatchedSource(path.relative(REPOSITORY_ROOT, absolute)),
    remedy: "Read server data through a live read's query (packages/panel/src/live-reads.ts)",
  },
  {
    rule: WRITE_MUTATION_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) => isWatchedSource(path.relative(REPOSITORY_ROOT, absolute)),
    remedy:
      "Send the write through `useMutation(actMutation(…))` or `pressMutation` (packages/panel/src/act-mutations.ts) and draw its `variables` while it is pending",
  },
  {
    rule: OVERLAY_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) => isOverlayWatched(path.relative(REPOSITORY_ROOT, absolute)),
    remedy:
      "Write through a `WriteDeclaration` (packages/sync/src/entity-pool.ts) or lay the overlay with `layOverlay` (packages/sync/src/overlay.ts)",
  },
  {
    rule: RETIRED_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      namesRetired(readFileSync(absolute, "utf8")),
    remedy: "Use what the retired file under tools/oxlint/vespin/retired/ names instead",
  },
  {
    rule: SHADCN_FOCUS_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) => SHADCN_SOURCE.test(path.relative(REPOSITORY_ROOT, absolute)),
    remedy: "Drop the utility, so the window's own ring stands for the control",
  },
  {
    rule: SHORTCUT_FLAG_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      callsSubjectBuilder(readFileSync(absolute, "utf8")),
    remedy:
      "Pass the menu's subject (`shortcutSubject`), and say where its keys act from the place that offers them (`useShortcutTarget`)",
  },
  {
    rule: ARCHIVE_WRITE_GUARD_RULE,
    sources: TYPESCRIPT_SOURCE,
    watches: (absolute: string) =>
      !path.relative(REPOSITORY_ROOT, absolute).startsWith("tools/oxlint/vespin/") &&
      existsSync(absolute) &&
      namesArchiveWrite(readFileSync(absolute, "utf8")),
    remedy:
      "Archive or bring back the agent through packages/service/src/agents/agent-change.ts, or name a file that must call the store itself in tools/oxlint/vespin/archive-writes.json with its reason",
  },
  {
    rule: COMMENT_GUARD_RULE,
    sources: COMMENT_SOURCE,
    watches: (absolute: string) => isCommentWatched(path.relative(REPOSITORY_ROOT, absolute)),
    remedy: "Say it in code instead: a name, a type, a test, or the pull request's description",
  },
  {
    rule: SKIPPED_TEST_GUARD_RULE,
    sources: TEST_SOURCE,
    watches: isWatchedTest,
    remedy: "Fix the test or delete it instead",
  },
  {
    rule: SOURCE_READ_GUARD_RULE,
    sources: TEST_SOURCE,
    watches: isWatchedTest,
    remedy:
      "Hold the rule about source text in a lint rule under tools/oxlint/vespin/, and assert behavior through the public export, instead",
  },
] as const;

const config: unknown = JSON.parse(
  readFileSync(path.join(REPOSITORY_ROOT, ".oxlintrc.json"), "utf8"),
);
const files = sourceFiles();
for (const guard of GUARDS) {
  const problems: string[] = [];
  const weakened = configWeakensGuard(config, guard.rule);
  if (weakened !== undefined) problems.push(`.oxlintrc.json: ${weakened}`);
  const watched = files.filter(
    (file) => guard.sources.test(file) && guard.watches(path.join(REPOSITORY_ROOT, file)),
  );
  for (const [pattern, hidden] of ignoredFiles(config, watched)) {
    problems.push(
      `.oxlintrc.json: ignorePatterns entry "${pattern}" hides files it watches, ${hidden[0]} among them`,
    );
  }
  for (const file of files) {
    if (!guard.sources.test(file)) continue;
    const absolute = path.join(REPOSITORY_ROOT, file);
    if (!guard.watches(absolute) || !existsSync(absolute)) continue;
    for (const line of guardSuppressionLines(readFileSync(absolute, "utf8"), guard.rule)) {
      problems.push(`${file}:${line}: a disable directive silences ${guard.rule}`);
    }
  }
  if (problems.length === 0) continue;
  process.stderr.write(
    `error: ${guard.rule} takes no suppression. ${guard.remedy}:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n`,
  );
  process.exitCode = 1;
}

const MODULE_SOURCE = /\.(?:[cm]?[jt]sx?)$/u;

function cycleGuardProblems(): readonly string[] {
  const problems: string[] = [];
  const weakened = configWeakensGuard(config, CYCLE_GUARD_RULE);
  if (weakened !== undefined) problems.push(`.oxlintrc.json: ${weakened}`);
  const plugins: unknown =
    config !== null && typeof config === "object" ? Reflect.get(config, "plugins") : undefined;
  if (!Array.isArray(plugins) || !plugins.includes(CYCLE_GUARD_PLUGIN)) {
    problems.push(`.oxlintrc.json: "plugins" must enable "${CYCLE_GUARD_PLUGIN}"`);
  }
  const watched = files.filter(
    (file) =>
      MODULE_SOURCE.test(file) &&
      !file.startsWith("tools/oxlint/vespin/") &&
      existsSync(path.join(REPOSITORY_ROOT, file)),
  );
  const listed = new Set(watched);
  for (const file of Object.keys(CYCLE_BASELINE)) {
    if (!listed.has(file))
      problems.push(`cycle-baseline.json: ${file} does not exist; delete its row`);
  }
  for (const file of watched) {
    const text = readFileSync(path.join(REPOSITORY_ROOT, file), "utf8");
    problems.push(...cycleSuppressionProblems(file, text, CYCLE_BASELINE));
  }
  return problems;
}

const cycleProblems = cycleGuardProblems();
if (cycleProblems.length > 0) {
  process.stderr.write(
    `error: ${CYCLE_GUARD_RULE} takes no suppression but cycle-baseline.json's. Break the cycle by moving what both modules share into a module of its own:\n${cycleProblems.map((problem) => `  ${problem}`).join("\n")}\n`,
  );
  process.exitCode = 1;
}
