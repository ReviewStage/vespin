// agent-screens.tsx -- one agent's page, its transcript live under the system's header naming it, its held calls answered, its composer, or Unarchive in its place while it is archived, the line its transcript ends on once its turn was stopped or failed with the press that goes on from it, with its + of Photos and MCP servers and its model chip, whose sheet holds its model, effort, Fast and permission mode, its ⋯ menu, its run actions and its Permanently delete among it, a page it showed, opened whole, and the sheet of its listening ports.

import { DENIES_WAITING } from "@repo/features/agent-approval-model";
import { computerAppsOf, TRANSCRIPT_EMPTY_LINE } from "@repo/features/agent-parts";
import {
  AGENT_PORTS_WORDS,
  PORT_ACT,
  type PortAct,
  type PortRow,
} from "@repo/features/agent-ports-model";
import { messageFailureWords } from "@repo/features/agent-refusal-words";
import {
  AGENT_BRIEF,
  AGENT_KIND,
  type AgentOverviewPullRequest,
  type AgentPullRequest,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  PRODUCT_OPENED_FROM,
  PRODUCT_PICTURE_KIND,
  PRODUCT_SURFACE,
  type ProductOpenedFrom,
} from "@repo/features/analytics";
import { appsInUse } from "@repo/features/apps-in-use";
import { agentGlyphState, agentStateWords, GLYPH_STATE } from "@repo/features/glyph-state";
import { UNDELIVERED_FILES_LOST } from "@repo/features/inbox-undelivered";
import { iosAppRouteOf, iosRepositoryPullRequestRoute } from "@repo/features/ios-app-links";
import { agentActivity } from "@repo/features/ios-system-activity";
import {
  LINK_DESTINATION,
  linkOf,
  linkWorkspaceStep,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import {
  CHAT_LANDING,
  chatMessageLanding,
  managerChatView,
} from "@repo/features/manager-chat-view";
import { managerGreeting } from "@repo/features/manager-greeting";
import { agentName, providerOf } from "@repo/features/model-label";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { cardTitle } from "@repo/features/plain-words";
import {
  MERGE_ACTION,
  MERGE_PRESS_WORDS,
  MERGE_WORDS,
  mergeActionFor,
} from "@repo/features/pull-request-model";
import { PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { REPLY_BUTTON_ACTION } from "@repo/features/reply-button-wire";
import { RUN_ACTION_WORDS, runActionMenuLabel } from "@repo/features/run-actions-model";
import { SEARCH_FOUND_KIND } from "@repo/features/search-found-model";
import { MESSAGE_SUGGESTION_REFUSAL, sentOf } from "@repo/features/suggestion-model";
import { agentStillWriting } from "@repo/features/task-agents-model";
import { TRANSCRIPT_COPY, type TranscriptCopy } from "@repo/features/transcript-copy";
import { blankAgentLine } from "@repo/features/voice-call-words";
import { PATH_OPENS, VERB } from "@repo/features/words";
import { selectInboxReader, selectWorkspaces, shareAppState } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  AgentTranscript,
  ArchivedBar,
  AskNote,
  askForName,
  BAR_TITLE,
  type BarMenu,
  BUTTON_LOOK,
  CallCardRow,
  ChipMarkProvider,
  COMPOSER_CALL,
  Composer,
  type ComposerCall,
  type ComposerDictation,
  type ComposerMenu,
  ConfirmAsk,
  drawnCallIds,
  EditingLine,
  FORM_SPACING,
  footerToneOf,
  GLYPH,
  GlassDock,
  type Glyph,
  glyphSymbol,
  HeadNote,
  keptMembers,
  LatestFoot,
  ListSection,
  MentionSuggestions,
  MenuRow,
  type MenuRowAct,
  managerChatItems,
  menuOfGroups,
  NO_GROUND,
  NO_TOGGLES,
  openCuts,
  rowsNear,
  Screen,
  SettingsForm,
  SkillSuggestions,
  StackSubtitle,
  shownFiles,
  shownMediaIds,
  shownPictureIds,
  shownRecordingIds,
  standsUsagePause,
  TRANSCRIPT_ITEM,
  type TranscriptItem,
  type TranscriptReveal,
  type TranscriptToggles,
  taskLead,
  toggledAt,
  transcriptItems,
  transcriptOriginOf,
  type UndeliveredLine,
  useAnnounced,
  useChipMarkOf,
  useColors,
  useKept,
  useSideRail,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
  withEndLine,
  withKeptAppIcons,
  withSending,
  withWaitingLine,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import {
  type NativeStackHeaderItem,
  type NativeStackNavigationOptions,
  Stack,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from "expo-router";
import {
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type AgentPortsDock, useAgentBox } from "../agents/agent-box.js";
import {
  type AgentThreadsDock,
  type AppsDock,
  appsDockMediaIds,
  useAgentDock,
} from "../agents/agent-dock.js";
import { CHANGE_FACE, FaceSheet } from "../agents/face-ask.js";
import { useHandAgent } from "../agents/handed-agent.js";
import { useMessageLink } from "../agents/message-link.js";
import {
  useAgentBodyHeldAtFirst,
  useAgentMedia,
  useAgentPullRequests,
  useAgentTranscript,
  useFollowedAgent,
  useManagerChat,
  useManagerChatRetry,
  useOlderChatPages,
  useOlderPages,
  useSentFiles,
  useShownAgentRead,
  useTranscriptRetry,
  useWholeParts,
} from "../agents/use-agent.js";
import { useAgentActions } from "../agents/use-agent-actions.js";
import { type AgentApprovals, useAgentApprovals } from "../agents/use-agent-approvals.js";
import {
  type AgentComposer,
  heldFiles,
  type SuggestedSend,
  type UndeliveredActs,
  undeliveredWhole,
  useAgentComposer,
} from "../agents/use-agent-composer.js";
import { useAgentEndLine } from "../agents/use-agent-end-line.js";
import { useAgentOrigin } from "../agents/use-agent-origin.js";
import { useAgentPorts } from "../agents/use-agent-ports.js";
import { useAgentRun } from "../agents/use-agent-run.js";
import { useChatAskDrawing } from "../agents/use-chat-ask-drawing.js";
import { useChatReact } from "../agents/use-chat-react.js";
import { useChatReminders } from "../agents/use-chat-reminders.js";
import { useChatMessageResolve } from "../agents/use-chat-thread-ask.js";
import { useChatThreadReasons } from "../agents/use-chat-thread-reasons.js";
import { useChatFaces, useManagerChatLooks } from "../agents/use-managers.js";
import { useMessageActs } from "../agents/use-message-acts.js";
import { useResetCredit } from "../agents/use-reset-credit.js";
import {
  type OpenedSuggestion,
  useOpenedSuggestion,
  usePlaceAddress,
  useSuggestionLooks,
  useSuggestionSender,
} from "../agents/use-suggestions.js";
import { useTranscriptCopy } from "../agents/use-transcript-copy.js";
import { useTranscriptWriters } from "../agents/use-transcript-writers.js";
import { useWarmAgent } from "../agents/use-warm-agent.js";
import { appStateQuery } from "../host/app-state-query.js";

import { useTitleLinkNames } from "../inbox/preview-link-names.js";
import { useAgentThreadsLine } from "../inbox/use-agent-threads.js";
import { useMemberFaces } from "../member-pictures.js";
import { useNewestNote } from "../newest-note.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import {
  type PullRequestKey,
  usePullRequestsRead,
  usePullRequestWrites,
} from "../pull-requests/use-pull-request.js";
import { rigAgentDrawn, useRigAgentLoad } from "../rig-agent-load.js";
import { rigBusyRender } from "../rig-busy-render.js";
import { notePick } from "../row-picks.js";
import { useNoteOpened } from "../search/recent-opened.js";
import { useSheetAtHalf } from "../sheet-stack.js";
import { barMenuItem } from "../stack-bar-menu.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useOnOwnTab, useOnTab } from "../tab-route.js";
import { useAgentRow, useHeldAgentOf, useTaskRow } from "../tasks/task-windows.js";
import { useChatThreadPanel, useOpenChatThread } from "../thread-panel.js";
import { useDictation } from "../use-dictation.js";
import { PicturesProvider, useAgentPictureFiles, usePictures } from "../use-pictures.js";
import { useAgentTalk, useStandingCallCard } from "../voice-call.js";
import { openedVersion, PageScreen } from "./page-screens.js";

/** How many rows on each side of those on screen a transcript reads the pictures of before they scroll in. */
const MEDIA_REACH = 5;

/** The agent's threads line over its box, and what a press on it opens. */
/** What an agent is called where neither the task list nor its transcript names it, as the panel's tab names one it cannot find. */
const UNLISTED_AGENT = "Agent";

/** What stands in the transcript's place while it is read, once read with nothing to draw, and where it could not be, with what reads it again. */
const TRANSCRIPT_WORDS = {
  READING: "Reading the transcript",
  EMPTY: TRANSCRIPT_EMPTY_LINE,
  FAILED: "The transcript could not be read.",
  RETRY: "Try again",
} as const;

/** What the page's ⋯ menu offers, beside Open in browser, as the panel's agent menu words them. */
const MENU_WORDS = {
  MORE: "More",
  COPY_LINK: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
  RENAME: "Rename",
  PIN: "Pin",
  UNPIN: "Unpin",
  ARCHIVE: "Archive",
  UNARCHIVE: "Unarchive",
  DELETE: "Permanently delete",
  OVERVIEW: "Overview",
  SETTINGS: "Settings…",
} as const;

/** What Copy transcript offers, in the panel's words: the transcript concise or whole, copied, and the same words handed to the share sheet. */
const COPY_TRANSCRIPT_WORDS = {
  COPY: "Copy transcript",
  CONCISE: "Concise",
  FULL: "Full",
  SHARE: "Share…",
} as const;

/** What the + offers, as the desktop composer's + does: the photo picker, and the MCP servers the agent is handed. */
const ADD_WORDS = {
  PHOTOS: "Photos",
  /** What the model chip is heard as, which opens the model sheet. */
  MODEL: "Model",
} as const;

/** What Rename asks, in the system's alert a task's Rename asks in too (`askForName`). */
const RENAME_WORDS = {
  TITLE: "Rename agent",
  ACT: "Rename",
} as const;

/** What a pull request's card offers beside Review where it may merge now. */
const MERGE_WORD = "Merge";

/** The agent's page's route in each tab's stack, which the stack declares the page's first bar on (`agentRouteBar`). */
const AGENT_ROUTE = "tasks/agent/[id]/index";

/** The conversation an agent's page has stood its composer for: the agent, and whether the page reads its Manager chat or its transcript. */
type ComposerConversation = { readonly agentId: string; readonly chat: boolean };

/** What an agent's bar ends with: its ⋯, then the acts standing as glyphs before it, each where it stands, with its press. */
type AgentBarLook = {
  readonly more: BarMenu | undefined;
  readonly overview: (() => void) | undefined;
  /** Whether the window stands its bars as a side rail (`useSideRail`), where ⋯ stands as the bar's own menu (`barMenuItem`). */
  readonly rail: boolean;
};

/** A bar's act as the native stack's button: its glyph alone, heard by its words. */
function barButton(label: string, glyph: Glyph, onPress: () => void): NativeStackHeaderItem {
  return {
    type: "button",
    label,
    accessibilityLabel: label,
    icon: { type: "sfSymbol", name: glyphSymbol(glyph) },
    onPress,
    sharesBackground: true,
  };
}

/**
 * The items an agent's bar ends with, the one build both the stack's first
 * bar and the page's own stand, so the two never differ in what they draw:
 * its ⋯, which holds the page's menu acts, Pin and Archive among them, in
 * every window, so a narrow column's bar keeps its title; and a Manager's
 * Overview as a glyph, since on the desktop it is never hidden beside the
 * chat. A thread open beside the chat closes from its own column's bar, the
 * inspector's ✕ (the app's react-native-screens patch), so the chat's bar
 * holds no toggle of its own. Note that a right bar's first item stands at
 * its edge, so the ⋯ leads the list. Each glyph is named as the ⋯'s is, since
 * a top bar loads an `xcasset` icon through React Native's image loader,
 * which reads no symbol set, and drew an empty capsule.
 */
function agentBarItems(look: AgentBarLook): NativeStackHeaderItem[] {
  const { more, overview, rail } = look;

  return [
    ...(more === undefined ? [] : [barMenuItem(more, rail)]),
    ...(overview === undefined ? [] : [barButton(MENU_WORDS.OVERVIEW, GLYPH.LIST, overview)]),
  ];
}

/** Nothing done: the press of the first bar's items, which stand only while the push slides, when UIKit takes no touch. */
const NO_PRESS = (): void => {};

/** The ⋯ the first bar stands, which opens nothing until the page's own replaces it as the push ends. */
const FIRST_MORE: BarMenu = {
  label: MENU_WORDS.MORE,
  symbol: GLYPH.MORE,
  choices: [],
  actions: [],
};

/** A bar that ends with nothing, as an agent the list doesn't hold stands until its page reads it. */
const NO_BAR_ITEMS: AgentBarLook = {
  more: undefined,
  overview: undefined,
  rail: false,
};

/** The agent's route's params the first bar reads: the agent, and the words a start sheet started it on, which name it until the list does. */
const agentRouteParams = Schema.Struct({
  id: Schema.String,
  brief: Schema.optional(Schema.String),
});

/** The agent's route's params as the stack hands them, or none where they name no agent. */
const readAgentRouteParams = Schema.decodeUnknownOption(agentRouteParams);

/** What the first bar reads as the stack draws the push (`useAgentRouteBarReads`). */
type AgentRouteBarReads = {
  readonly agentOf: (agentId: string) => ListedAgent | undefined;
  readonly rail: boolean;
};

/**
 * The bar an agent's page stands from the push's first frame, read from the
 * agent's row the list holds as the push is drawn: its name, or the words a
 * start sheet started it on, and the items its page will stand, a Manager's
 * Overview among them, each as the page's own would draw it. Note that it
 * reads only what the page reads its own bar from, so the page's bar, which
 * lands a commit after the push mounts and which the system then holds back
 * to the slide's end, replaces it with the same bar; one the list doesn't
 * hold stands no name until its page reads one.
 */
function agentFirstBar(
  reads: AgentRouteBarReads,
  params: typeof agentRouteParams.Type | undefined,
): NativeStackNavigationOptions {
  const id = params?.id ?? "";
  const agent = id === "" ? undefined : reads.agentOf(id);
  const words = agent === undefined ? (params?.brief ?? "") : agentName(agent);

  const look: AgentBarLook =
    agent === undefined
      ? NO_BAR_ITEMS
      : {
          more: FIRST_MORE,
          overview: agent.kind === AGENT_KIND.MANAGER ? NO_PRESS : undefined,
          rail: reads.rail,
        };

  return { title: cardTitle(words), unstable_headerRightItems: () => agentBarItems(look) };
}

/** The agent's address on vespin.dev, under its workspace and its task, once the agent is read; none before its workspace is known. */
function useAgentAddress(
  agentId: string,
  workspaceId: string | undefined,
  taskId: string | undefined,
): string | undefined {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const step = linkWorkspaceStep(workspaceId, workspaces);

  const place =
    taskId === undefined
      ? { kind: LINK_DESTINATION.AGENT, agentId }
      : { kind: LINK_DESTINATION.AGENT, taskId: taskId, agentId };

  return step === undefined ? undefined : linkOf(place, step);
}

/** An automation's address on vespin.dev, under the agent's workspace, which opens in Safari, since the phone draws no Automations; none before the workspace is known. */
function useAutomationAddress(
  automationId: string | undefined,
  workspaceId: string | undefined,
): string | undefined {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const step = linkWorkspaceStep(workspaceId, workspaces);

  if (step === undefined || automationId === undefined) return undefined;

  return linkOf({ kind: LINK_DESTINATION.AUTOMATION, automationId }, step);
}

/** The change a card's Merge sends, by what the pull request offers: merged at once by the first method the repository allows, or queued once ready where it merges through a queue; none where it offers neither. */
function cardMergeOf(pullRequest: AgentOverviewPullRequest | undefined) {
  const action = pullRequest === undefined ? undefined : mergeActionFor(pullRequest);
  const headSha = pullRequest?.merging?.headSha ?? "";
  const method = pullRequest?.merging?.methods[0];

  if (action === MERGE_ACTION.MERGE_WHEN_READY) {
    const request = { action: PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE, headSha } as const;

    return { words: MERGE_WORDS.MERGE_WHEN_READY, request };
  }

  if (action !== MERGE_ACTION.MERGE || method === undefined) return undefined;
  const request = { action: PULL_REQUEST_ACTION.MERGE, method, headSha } as const;

  return { words: MERGE_PRESS_WORDS[method], request };
}

/**
 * The question a card's Merge asks first, as the system's confirmation
 * dialog: the pull request by its number and title, and the merge in the
 * words its own screen's press says. Its answer sends the merge, which the
 * card then draws as GitHub took it; it goes as it is answered.
 */
function CardMergeAsk({
  pullRequestKey,
  pullRequest,
  onDone,
}: {
  readonly pullRequestKey: PullRequestKey;
  readonly pullRequest: AgentOverviewPullRequest;
  readonly onDone: () => void;
}) {
  const writes = usePullRequestWrites(pullRequestKey);
  const merge = cardMergeOf(pullRequest);

  if (merge === undefined) return null;

  return (
    <ConfirmAsk
      title={MERGE_WORDS.MERGE_QUESTION}
      message={`#${pullRequest.number} ${pullRequest.title}`}
      act={merge.words}
      presented
      onAct={() => {
        onDone();
        void writes.write(merge.request);
      }}
      onDismiss={onDone}
    />
  );
}

/** The agent's composer at the page's foot: a call waiting that no row draws and that a message denies the calls waiting, inside it over the field, as the panel's box says it, the queue over it, the pictures attached, and what did not go over the field, and Stop in Send's place while the agent works. */
function AgentComposerBar({
  composer,
  approvals,
  onShowWaiting,
  addMenu,
  note,
  call,
  otherCall,
  trailing,
  ports,
  dictation,
  threads,
  pullRequest,
  onOpenPullRequest,
  apps,
}: {
  readonly composer: AgentComposer;
  readonly approvals: Pick<AgentApprovals, "waiting" | "banner">;
  /** Scrolls the transcript to the call waiting; none where no row draws one. */
  readonly onShowWaiting: (() => void) | undefined;
  readonly addMenu: ComposerMenu;
  /** The newest refusal over the field, a send's, a dictation's, or one of the page's menu or its +, as `AgentComposerArea` picks it. */
  readonly note: string | undefined;
  /** Talk, or the call's presses while a call into this agent stands; none while calls are not offered. */
  readonly call: ComposerCall | undefined;
  /** The way back to a call into another agent, which stands over the field since the tab bar steps aside here. */
  readonly otherCall: ReturnType<typeof useStandingCallCard>;
  /** What stands after the field, before Send: the model chip, on a coding agent's page alone. */
  readonly trailing: ReactNode;
  /** A cloud agent's listening ports, which the row over the field stands as a capsule; none for an agent on a device. */
  readonly ports: AgentPortsDock | undefined;
  /** Dictate before Send, and its strip while a dictation stands. */
  readonly dictation: ComposerDictation;
  /** The agent's threads line and its press, while it has posted threads. */
  readonly threads: AgentThreadsDock | undefined;
  /** The pull request the agent opened, which the row over the field opens; none before it opened one. */
  readonly pullRequest: AgentPullRequest | undefined;
  readonly onOpenPullRequest: (url: string) => void;
  /** The apps the agent uses on the reader's Mac this turn, which the row over the field names; none where its turn used none. */
  readonly apps: AppsDock | undefined;
}) {
  const { waiting } = approvals;
  // Note that the bar tells VoiceOver of a call waiting, since it stands while the call's row may lie out of the list's drawn window, and an agent held for an answer waits on the reader wherever they are.
  useAnnounced(waiting === undefined ? undefined : `${waiting.words}, ${waiting.asks}`, true);
  // Note that a message sent now denies the calls waiting only where Send would not queue it behind the turn.
  const denies = waiting !== undefined && !composer.sendQueues;
  // Note that while a `/` or an `@` offers its list, the row of capsules over the composer steps aside, so the list stands alone over the field, as Messages' and Slack's suggestions do, and comes back once a pick closes it.
  const picking = composer.skills !== undefined || composer.mentions !== undefined;

  const dock = useAgentDock(
    {
      composer,
      approvals,
      denies,
      onShowWaiting,
      threads,
      pullRequest,
      onOpenPullRequest,
      apps,
      ports,
    },
    picking,
  );

  // Note that the panel's line saying a message denies the calls waiting stands over the field, stepping aside with the call's banner while a `/` or an `@` offers its list.
  const deniesLine = denies && !picking;

  const head =
    composer.cancelMessageEdit === undefined &&
    composer.skills === undefined &&
    composer.mentions === undefined &&
    otherCall === undefined &&
    dock.held === undefined &&
    !deniesLine &&
    note === undefined ? undefined : (
      <>
        {otherCall === undefined ? null : (
          <CallCardRow call={otherCall.card} onOpen={otherCall.open} />
        )}
        {dock.held}
        {deniesLine ? <HeadNote words={DENIES_WAITING} /> : null}
        {composer.skills === undefined ? null : (
          <SkillSuggestions
            skills={composer.skills.skills}
            empty={composer.skills.empty}
            onPick={composer.skills.pick}
          />
        )}
        {composer.mentions === undefined ? null : (
          <MentionSuggestions
            groups={composer.mentions.groups}
            empty={composer.mentions.empty}
            crumb={composer.mentions.crumb}
            onPick={composer.mentions.pick}
          />
        )}
        {composer.cancelMessageEdit === undefined ? null : (
          <EditingLine onCancel={composer.cancelMessageEdit} />
        )}
        {note === undefined ? null : <AskNote words={note} />}
      </>
    );

  const props = {
    placeholder: composer.placeholder,
    words: composer.words,
    onWords: composer.onWords,
    sendable: composer.sendable,
    onSend: composer.send,
    addMenu,
    trailing,
    dictation,
    onDropPictures: composer.dropPictures,
    onLongPaste: composer.pasteText,
    onStop: composer.stop,
    stopping: composer.stopping,
    call,
    head,
    above: dock.above ?? undefined,
    saving: composer.saving,
    focusAsk: composer.focusAsk,
    pills: composer.pills,
  };

  return <Composer {...props} />;
}

/** No row of the transcript on screen yet. */
const NONE_SHOWN: readonly TranscriptItem[] = [];

/**
 * The agent's composer as the page's foot holds it, with the questions its
 * queue and its edits ask first: the one place the words typed live, so a
 * keystroke draws the composer alone, never the transcript over it. Note
 * that Edit on a sent line in the transcript reaches it through `editMessage`,
 * which it keeps pointed at its own.
 */
function AgentComposerArea({
  id,
  agent,
  transcript,
  status,
  messageSent,
  suggested,
  editMessage,
  undeliveredActs,
  approvals,
  onShowWaiting,
  submenus,
  note,
  call,
  otherCall,
  trailing,
  ports,
  onOpenInbox,
  pullRequest,
  onOpenPullRequest,
  apps,
}: {
  readonly id: string;
  readonly agent: Parameters<typeof useAgentComposer>[1];
  readonly transcript: Parameters<typeof useAgentComposer>[2];
  readonly status: Parameters<typeof useAgentComposer>[3];
  readonly messageSent: Parameters<typeof useAgentComposer>[4];
  readonly suggested: Parameters<typeof useAgentComposer>[5];
  readonly editMessage: RefObject<AgentComposer["editMessage"] | undefined>;
  readonly undeliveredActs: RefObject<UndeliveredActs | undefined>;
  readonly approvals: Pick<AgentApprovals, "waiting" | "banner">;
  readonly onShowWaiting: (() => void) | undefined;
  /** The + menu's Machine › and MCP servers › (`useAgentBox`). */
  readonly submenus: readonly BarMenu[];
  readonly note: string | undefined;
  readonly call: ComposerCall | undefined;
  readonly otherCall: ReturnType<typeof useStandingCallCard>;
  /** What stands after the field, before Send: the model chip, on a coding agent's page alone. */
  readonly trailing: ReactNode;
  /** A cloud agent's listening ports, for the row over the field; none for an agent on a device. */
  readonly ports: AgentPortsDock | undefined;
  /** Opens the agent's own Inbox, its threads alone, which the row's threads capsule opens. */
  readonly onOpenInbox: () => void;
  /** The pull request the agent opened, which the row over the field opens; none before it opened one. */
  readonly pullRequest: AgentPullRequest | undefined;
  readonly onOpenPullRequest: (url: string) => void;
  /** The apps the agent uses on the reader's Mac this turn; none where its turn used none. */
  readonly apps: AppsDock | undefined;
}) {
  rigAgentDrawn("composer");
  const threadsLine = useAgentThreadsLine(id);
  const composer = useAgentComposer(id, agent, transcript, status, messageSent, suggested);
  rigBusyRender(composer.words !== "");
  const dictated = useDictation(composer.words, composer.onWords);
  // Note that one pick holds the newest refusal, a send's, a dictation's or the page's, so an older one never hides why the last act did not go.
  const said = useNewestNote([composer.note, dictated.note, note]);
  useEffect(() => {
    editMessage.current = composer.editMessage;
    undeliveredActs.current = composer.undelivered;
  }, [editMessage, composer.editMessage, undeliveredActs, composer.undelivered]);

  return (
    <>
      <AgentComposerBar
        composer={composer}
        approvals={approvals}
        onShowWaiting={onShowWaiting}
        addMenu={agentAddMenu(composer, submenus)}
        note={said}
        call={call}
        otherCall={otherCall}
        trailing={trailing}
        ports={ports}
        dictation={dictated.dictation}
        pullRequest={pullRequest}
        onOpenPullRequest={onOpenPullRequest}
        apps={apps}
        threads={threadsLine === undefined ? undefined : { line: threadsLine, onOpenInbox }}
      />
      <ConfirmAsk destructive {...composer.removing} />
      <ConfirmAsk destructive {...composer.sendingEdit} />
    </>
  );
}

/**
 * What the composer's + opens, as the desktop composer's + does: Photos,
 * then where the agent works and its MCP servers › (`useAgentBox`). The
 * model, its effort, Fast and the permission mode stand once, in the model
 * chip's choices before Send, as the desktop's model chip holds them.
 */
function agentAddMenu(composer: AgentComposer, submenus: readonly BarMenu[]): ComposerMenu {
  return {
    // Note that Photos steps aside while the field holds a Manager chat message's words to save, which takes no file.
    actions:
      composer.attach === undefined
        ? []
        : [{ label: ADD_WORDS.PHOTOS, symbol: GLYPH.ATTACH, onPress: composer.attach }],
    submenus,
  };
}

/**
 * The send a box opened on a message suggestion goes through: the
 * suggestion's words and the send through it, where the page is the running
 * agent it goes to; none for any other page, or once a send of it landed.
 */
function suggestedSendOf(
  opened: OpenedSuggestion | undefined,
  agentId: string,
  sendSuggestion: ReturnType<typeof useSuggestionSender>,
): SuggestedSend | undefined {
  const action = opened?.view.action;

  if (opened === undefined || action?.kind !== REPLY_BUTTON_ACTION.SEND) return undefined;

  if (opened.view.sendTo?.id !== agentId) return undefined;
  const { suggestion } = opened;

  return {
    key: suggestion.buttonId,
    words: action.text,
    send: (text, attachments) =>
      sendSuggestion(
        {
          agentId: suggestion.agentId,
          buttonId: suggestion.buttonId,
          sent: sentOf(suggestion, text, attachments),
        },
        MESSAGE_SUGGESTION_REFUSAL,
      ),
  };
}

/**
 * What the stack reads an agent's first bar from as it draws a push: the
 * rows the list holds, read at that moment with nothing heard
 * (`useHeldAgentOf`), so the stack is drawn again for none of it.
 */
export function useAgentRouteBarReads(): AgentRouteBarReads {
  const agentOf = useHeldAgentOf();
  const rail = useSideRail();

  return useMemo(() => ({ agentOf, rail }), [agentOf, rail]);
}

/**
 * The agent's page's route as a tab's stack declares it, standing the bar
 * its page will stand from the push's first frame (`agentFirstBar`). Note
 * that it is a call rather than a component, since the stack reads its
 * children's element types.
 */
export function agentRouteBar(reads: AgentRouteBarReads) {
  return (
    <Stack.Screen
      key={AGENT_ROUTE}
      name={AGENT_ROUTE}
      options={({ route }) =>
        agentFirstBar(reads, Option.getOrUndefined(readAgentRouteParams(route.params)))
      }
    />
  );
}

/**
 * One agent's page: the system's header naming the agent in the ink, as
 * Messages names a conversation, since the transcript opens at its newest
 * row and its head scrolls away, its back button leading to the task, with
 * a ⋯ menu, as the panel's agent menu offers it: Copy link and Open in
 * browser, Rename, typed in the system's alert, Pin or Unpin, and
 * Run ›, its repository's run actions where its workspace offers them, each
 * run in its sandbox or stopped while it runs, as the panel's narrow ⋯
 * offers them, Archive, asked first, which goes back once the agent is
 * archived, and Permanently delete, red and last, which always asks in the
 * panel's words and goes back once the agent is deleted. Under
 * it, its transcript as one lazy list, its head where the agent stands and
 * the model it runs on, which opens the model sheet, as the composer's
 * model chip does. The transcript
 * is held live while the page is in focus, so a turn under way draws as it
 * moves, and its older pages are read as the reader scrolls up to them; one
 * that could not be read offers Try again. Each call opens in place, and
 * one the agent holds for an answer says so under its line with Deny and
 * Allow, and one whose answer its page carried cut reads it whole as it
 * opens; a fold opens on what it holds, a page the agent showed opens
 * whole, and a pull request it opened opens its own screen, its card
 * offering Review, which opens it on GitHub, and Merge where it may merge
 * now, which asks first. While a call waits, the working line says so
 * ("Waiting on you · 1 approval"), and the call is answered once, on its
 * own row. Its composer floats over the transcript's foot: while a call
 * waits, a line over its field says that a message sent now denies it where
 * Send would not queue it, a press scrolling to the call's row, and a call
 * no row draws, such as a subagent's, is answered by a banner there; a
 * follow-up, with the photos the + attaches, steers the turn under way or
 * waits behind it as the member's Follow-up behavior says, and Stop stands
 * in Send's place while the agent works. The + is a menu (`agentAddMenu`):
 * Photos and MCP servers ›; the model chip at the row's end opens the model
 * sheet, its effort, Fast and the permission mode. A `/` typed offers the
 * task's skills over the field. Opened from a split view's detail, it is
 * pushed on the tab's own stack over the whole window, as a compact window
 * pushes it.
 */
export function AgentScreen() {
  const {
    id = "",
    suggestedBy,
    button,
    brief,
    message,
  } = useLocalSearchParams<{
    id: string;
    suggestedBy?: string;
    button?: string;
    /** The words a start sheet started the agent on, naming it until the list or its transcript does. */
    brief?: string;
    /** The message a link names, which the page lands on (`IOS_AGENT_MESSAGE_PARAM`). */
    message?: string;
  }>();

  const listed = useAgentRow(id || undefined);
  const body = useAgentBodyHeldAtFirst(id, listed && listed.kind === AGENT_KIND.MANAGER);
  useOpenDrawnCount(PRODUCT_SURFACE.AGENT, listed !== undefined, body);

  return (
    <AgentConversation
      id={id}
      suggestedBy={suggestedBy}
      button={button}
      brief={brief}
      message={message}
    />
  );
}

/**
 * One agent's page as `AgentScreen` describes it, by the agent's id and the
 * suggestion a box opened it on, on its tab's stack over the window. A page
 * or a pull request it opens is pushed over it on the same stack. Note that
 * it is drawn again only as its own reads move, never as its words in the
 * route are handed again, because the stack draws every screen's route
 * again on each push and pop, and this page stands drawn under the one
 * pushed over it, in the very render the push stands its first frame in.
 */
const AgentConversation = memo(function AgentConversation({
  id,
  suggestedBy,
  button,
  brief,
  message,
}: {
  readonly id: string;
  readonly suggestedBy?: string | undefined;
  readonly button?: string | undefined;
  /** The words a start sheet started the agent on, naming it until the list or its transcript does. */
  readonly brief?: string | undefined;
  /** The message a link names, which the page lands on once it holds it. */
  readonly message?: string | undefined;
}) {
  rigAgentDrawn("page");
  useRigAgentLoad();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const onTab = useOnTab();
  const navigation = useNavigation();
  const colors = useColors();
  const rail = useSideRail();
  const agent = useFollowedAgent(id);
  // Note that an agent the list doesn't hold is named and placed from its own read, while what acts on it reads the list alone.
  const { agent: shown, settled: shownSettled } = useShownAgentRead(id);

  // Note that a Manager's chat counts apart from a coding agent's page, once the read names which it is.
  const surface =
    shown?.kind === AGENT_KIND.MANAGER ? PRODUCT_SURFACE.MANAGER : PRODUCT_SURFACE.AGENT;

  useSurfaceOpen(shown === undefined ? undefined : surface, id);

  const openLink = useOpenLink(shown?.workspaceId);
  const pullRequests = useAgentPullRequests(id);

  const workspaceId = shown?.workspaceId;

  /** A pull request of the agent's by its page on GitHub, as its repository and number name it in the agent's workspace; none while the agent is read. */
  const keyOf = useCallback(
    (url: string): PullRequestKey | undefined => {
      const named = pullRequestAddressOf(url);

      return workspaceId === undefined || named === undefined
        ? undefined
        : { workspaceId, ...named };
    },
    [workspaceId],
  );

  // The transcript's rows on screen, as it tells them, the same rows kept while the same stand.
  const [rowsShown, setRowsShown] = useState<readonly TranscriptItem[]>(NONE_SHOWN);

  const showRows = useCallback(
    (items: readonly TranscriptItem[]) =>
      setRowsShown((held) =>
        items.length === held.length && items.every((item, at) => item === held[at]) ? held : items,
      ),
    [],
  );

  // The pull requests whose cards stand on screen, by their pages.
  const cardsShown = useMemo(
    () =>
      new Set(
        rowsShown.flatMap((item) => (item.kind === TRANSCRIPT_ITEM.PULL_REQUEST ? [item.url] : [])),
      ),
    [rowsShown],
  );

  // Note that only the open pull requests whose cards stand on screen are read for their Merge, so an agent that opened dozens never reads them all at once as its page opens, each a follow of its own.
  const open = useMemo(
    () =>
      pullRequests.flatMap(({ state, url }) => {
        const key =
          state === PULL_REQUEST_STATE.OPEN && cardsShown.has(url) ? keyOf(url) : undefined;

        return key === undefined ? [] : [key];
      }),
    [pullRequests, keyOf, cardsShown],
  );

  const offers = usePullRequestsRead(open);
  // The pull request whose card's Merge is being asked about.
  const [merging, setMerging] = useState<PullRequestKey | undefined>(undefined);
  const asked = merging === undefined ? undefined : offers(merging);
  const held = useAgentTranscript(id);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  const address = useAgentAddress(id, shown?.workspaceId, shown?.taskId ?? undefined);
  const messageLink = useMessageLink(id, shown?.workspaceId);
  const [toggles, setToggles] = useState<TranscriptToggles>(NO_TOGGLES);
  const transcript = held?.rows;
  const status = agent?.status ?? transcript?.word?.status ?? shown?.status;
  const messages = transcript?.messages;
  const sending = transcript?.sending;
  const whole = useWholeParts(id);
  // Note that an agent the list doesn't hold still opens on its run's card, from its own read.
  const automated = shown?.automationId !== undefined || shown?.automationName !== undefined;
  const run = useAgentOrigin(id, automated);
  const automationAddress = useAutomationAddress(shown?.automationId, shown?.workspaceId);
  const placeAddress = usePlaceAddress(shown?.workspaceId);
  // Note that a teammate whose call no line of theirs names yet is named from the agent's workspace's members, as the panel's call mark names them.
  const memberFace = useMemberFaces(shown?.workspaceId);
  const memberName = useCallback((userId: string) => memberFace(userId)?.name, [memberFace]);

  // Note that the run's card stands on the transcript's first line, so it waits until no older page is left to read, and stands over no window the phone kept from an earlier launch, which says nothing of where the transcript starts.
  const keptWindow = held?.kept === true;

  const origin = useMemo(
    () =>
      !automated || keptWindow || transcript?.before !== undefined
        ? undefined
        : transcriptOriginOf({
            automationId: shown?.automationId,
            automationName: shown?.automationName,
            automationAddress,
            run,
          }),
    [
      automated,
      keptWindow,
      transcript?.before,
      shown?.automationId,
      shown?.automationName,
      automationAddress,
      run,
    ],
  );

  // Note that a Manager's page is its chat, never its transcript, as the panel draws it: the chat's own rows (`managerChat`), its transcript read only for the work each turn did.
  const chat = shown?.kind === AGENT_KIND.MANAGER;
  const chatMark = useManagerChatLooks(shown);
  const chatFaces = useChatFaces(chat ? shown : undefined, readerId);
  const chatHeld = useManagerChat(id, chat);
  const chatPage = heldValue(chatHeld);
  // The reader's reactions to the chat's messages, each drawn at once over the messages it reads.
  const reacting = useChatReact(id);

  const askLinks = useMemo(
    () => ({ repository: agent?.repository ?? null, openLink }),
    [agent?.repository, openLink],
  );

  // Note that the page answers an ask waiting on the reader in place, under the chat's message or in the place of the call that posted it, and holds one waiting on another member under its message; a chat thread's page lays its answers in, though each thread's summary counts and faces it.
  const askDrawing = useChatAskDrawing({
    agentId: id,
    thread: undefined,
    readerId,
    managerName: chatFaces?.managerName ?? "",
    links: askLinks,
    workspaceId: shown?.workspaceId,
  });

  // The calls the agent holds for the member's answer, whose folds stand open so their rows draw them; a subagent's call has no row of its own.
  const pending = agent?.pendingApprovals;

  const waitingCalls = useMemo(
    () =>
      new Set(
        (pending ?? []).flatMap((ask) => (ask.subagentId === undefined ? [ask.toolUseId] : [])),
      ),
    [pending],
  );

  const writing = status !== undefined && agentStillWriting(status);
  // Note that the turn under way is the agent's newest while it may still write, whose work stands under the chat's working line rather than under a message.
  const running = writing ? (agent?.turnId ?? undefined) : undefined;

  const chatView = useMemo(
    () =>
      chat && chatPage !== undefined
        ? managerChatView(reacting.drawn(chatPage.messages), messages ?? [], {
            running,
            sending: chatPage.sending ?? [],
          })
        : undefined,
    [chat, chatPage, reacting, messages, running],
  );

  // Note that each thread's summary says why it needs the reader, as the panel's chat says it.
  const threadReasons = useChatThreadReasons(id, chatView);

  // Note that a Manager's chat is its rows alone, with the work of each turn a press away, read from the transcript held beside it.
  const chatItems = useMemo(
    () =>
      chatView !== undefined && chatPage !== undefined
        ? managerChatItems(chatView, messages ?? [], {
            writing,
            readerId,
            toggles,
            now: Date.now(),
            pullRequests,
            wholePart: whole.read,
            placeAddress,
            waitingCalls,
            askingThreads: askDrawing.askingThreads,
            sending: chatPage.sending,
            managerName: chatFaces?.managerName,
            readerName: chatFaces?.readerName,
            newAfter: chatMark.newAfter,
            newOverOwn: chatMark.newOverOwn,
            threadReasons,
            asks: askDrawing.asks,
            // Note that the greeting stands over the chat's first message, so it waits until no older page is left to read, as the panel draws it above its first message.
            greeting:
              shown !== undefined && chatPage.before === undefined
                ? managerGreeting(shown.title, shown.managerRole)
                : undefined,
          })
        : undefined,
    [
      chatView,
      chatPage,
      messages,
      writing,
      readerId,
      toggles,
      pullRequests,
      whole.read,
      placeAddress,
      waitingCalls,
      askDrawing.askingThreads,
      shown,
      chatFaces,
      chatMark.newAfter,
      chatMark.newOverOwn,
      threadReasons,
      askDrawing.asks,
    ],
  );

  // Whether the transcript is read back to its first line: a page read, and none older left.
  const fromStart = (transcript?.pages ?? 0) > 0 && transcript?.before === undefined;

  // Where each of the agent's workers stands as its own session reads, and when each its newest turn waits on began, by the call that started it, which its row says over the call's own state.
  const subagents = transcript?.word?.subagents;
  const workerStarts = transcript?.word?.delegations;
  // The voice calls standing on the agent, each marking its start from the moment it opens, as the panel's do.
  const calls = transcript?.word?.calls;

  const workers = useMemo(
    () =>
      subagents === undefined
        ? undefined
        : new Map(subagents.map((standing) => [standing.callId, standing] as const)),
    [subagents],
  );

  const delegations = useMemo(
    () =>
      workerStarts === undefined
        ? undefined
        : new Map(workerStarts.map((start) => [start.callId, start.startedAt] as const)),
    [workerStarts],
  );

  // The member's messages on their way stand as their own lines at the end, as the host draws them.
  const transcriptRows = useMemo(
    () =>
      chat
        ? undefined
        : transcriptItems(withSending(messages ?? [], sending ?? [], heldFiles), {
            writing,
            readerId,
            toggles,
            now: Date.now(),
            pullRequests,
            wholePart: whole.read,
            origin,
            // Note that the description's card stands on the transcript's first line, so it waits until a page is read and no older one is left, as the panel's `fromStart` does, since a line sent before any page lands would stand first.
            brief: fromStart ? shown?.brief : undefined,
            placeAddress,
            waitingCalls,
            askingThreads: askDrawing.askingThreads,
            workers,
            delegations,
            calls,
            memberName,
          }),
    [
      chat,
      waitingCalls,
      askDrawing.askingThreads,
      messages,
      sending,
      writing,
      readerId,
      toggles,
      pullRequests,
      whole.read,
      origin,
      fromStart,
      shown?.brief,
      placeAddress,
      workers,
      delegations,
      calls,
      memberName,
    ],
  );

  // Note that the rows are built afresh on each move of the document, a working agent's several times a second, so each is kept as the row it stood as where it is built the same, and every read of the rows, and every row the list draws, moves only where the turn moved.
  const items = useKept(chatItems ?? transcriptRows ?? NONE_SHOWN, shareAppState);

  // A call opened on an answer its page carried cut reads it whole.
  const cuts = useMemo(() => openCuts(items), [items]);
  useEffect(() => whole.ask(cuts), [whole, cuts]);

  // A Codex pause still standing offers a reset credit on the plan the agent runs on, as the panel's notice does.
  const usagePause = useMemo(() => standsUsagePause(items), [items]);
  const resetCredit = useResetCredit(transcript?.word?.payerSubscriptionId, usagePause);

  // The apps the agent uses on the reader's Mac this turn, which stand as capsules over its composer, as the panel's stack floats over its box; their icons and newest windows are read beside the rows'.
  const inUse = useMemo(
    () =>
      messages === undefined
        ? undefined
        : appsInUse(messages, status !== undefined && agentStillWriting(status)),
    [messages, status],
  );

  // Note that only the pictures and recordings of the rows on screen and the few beside them are asked for, so a transcript of hundreds of screenshots never holds them all as it opens, and the next rows to scroll in are drawn as they land: a picture through expo-image's own view, a recording or a clip as the file it plays from, and the apps' capsules' pictures as the files SwiftUI and the viewer read.
  const near = useMemo(() => rowsNear(items, rowsShown, MEDIA_REACH), [items, rowsShown]);
  const pictureIds = useMemo(() => shownPictureIds(near), [near]);
  const dockIds = useMemo(() => appsDockMediaIds(inUse), [inUse]);

  // Note that every picture and recording of the transcript is handed to its row by its id, which it reads where it is drawn, so one landing draws that piece alone and never this page, whose rows may hold an open long-press menu; a sound clip alone is read here, as the file it plays from.
  // Note that the ids, and the calls drawn below, are kept while they stand the same, since the rows move on each change of a working turn while these seldom do, and the rows read both through what they key.
  const addressed = useKept(
    useMemo(
      (): ReadonlySet<string> => new Set([...shownPictureIds(items), ...shownRecordingIds(items)]),
      [items],
    ),
    keptMembers,
  );

  const mediaIds = useMemo(
    () => shownMediaIds(near).filter((each) => !addressed.has(each)),
    [near, addressed],
  );

  const sentFiles = useSentFiles(useMemo(() => shownFiles(items), [items]));

  const drawn = useKept(
    useMemo(() => drawnCallIds(items), [items]),
    keptMembers,
  );

  const approvals = useAgentApprovals(agent, id, drawn);
  const waitingWords = approvals.waiting?.words;
  // The rows as the list draws them, the working line saying the agent waits on the member while a call does.
  const rows = useMemo(() => withWaitingLine(items, waitingWords), [items, waitingWords]);
  // The call's row the denial line last asked the list to bring into view.
  const [reveal, setReveal] = useState<TranscriptReveal | undefined>(undefined);
  const waitingCall = approvals.waiting?.callId;

  const showWaiting =
    waitingCall === undefined
      ? undefined
      : () => setReveal((was) => ({ callId: waitingCall, serial: (was?.serial ?? 0) + 1 }));

  const opened = useOpenedSuggestion({ suggestedBy, button });
  const sendSuggestion = useSuggestionSender();
  const suggested = suggestedSendOf(opened, id, sendSuggestion);

  // Note that Edit on a sent line reaches the composer through this one handle, so the page holds none of the composer's state, whose every keystroke would draw the transcript again.
  const editMessage = useRef<AgentComposer["editMessage"] | undefined>(undefined);
  // Note that a refused line's Retry, Edit, and Delete reach the composer the same way.
  const undeliveredActs = useRef<UndeliveredActs | undefined>(undefined);

  // A line of the member's the service refused, marked Not delivered where it went, with why and what mends it, as the panel keeps it.
  const chatSending = chatPage?.sending;

  const undelivered = useCallback(
    (lineId: string): UndeliveredLine | undefined => {
      // Note that a Manager's chat marks its messages the service refused by the key each went under, the host keeping the files each carried, so each is sent again whole.
      if (chat) {
        const sent = chatSending?.find((each) => each.clientKey === lineId);

        return sent?.refused === undefined
          ? undefined
          : {
              why: messageFailureWords(sent.refused.failure),
              newThread: false,
              onRetry: () => undeliveredActs.current?.retry(lineId),
              onEdit: () => undeliveredActs.current?.edit(lineId),
              onDelete: () => undeliveredActs.current?.drop(lineId),
            };
      }

      const line = sending?.find((each) => each.id === lineId);

      if (line?.refused === undefined) return undefined;
      const whole = undeliveredWhole(line);

      return {
        why: whole ? messageFailureWords(line.refused.failure) : UNDELIVERED_FILES_LOST,
        newThread: false,
        onRetry: whole ? () => undeliveredActs.current?.retry(lineId) : undefined,
        onEdit: () => undeliveredActs.current?.edit(lineId),
        onDelete: () => undeliveredActs.current?.drop(lineId),
      };
    },
    [chat, chatSending, sending],
  );

  const composer = useMemo(
    () => ({
      editMessage: (line: Parameters<AgentComposer["editMessage"]>[0]) =>
        editMessage.current?.(line),
    }),
    [],
  );

  const suggestion = useSuggestionLooks(items, shown?.workspaceId, shown?.taskId ?? undefined);
  const transcriptOlder = useOlderPages(id, chat ? undefined : transcript?.before);
  const chatOlder = useOlderChatPages(id, chat ? chatPage?.before : undefined);
  const older = chat ? chatOlder : transcriptOlder;
  const transcriptRetry = useTranscriptRetry(id);
  const chatRetry = useManagerChatRetry(id);
  const retry = chat ? chatRetry : transcriptRetry;
  const media = useAgentMedia(id, mediaIds);
  const dockFiles = useAgentPictureFiles(id, dockIds);
  const pictures = usePictures(PICTURE_OWNER.AGENT, id, pictureIds);
  const markOf = useChipMarkOf();

  // Note that a chip of an app on a Mac no machine of the reader's sent an icon for wears the icon a `computer` call kept for it in this conversation, as the panel's chip reads the conversation's calls.
  const keptMarks = useMemo(
    () =>
      messages === undefined
        ? markOf
        : withKeptAppIcons(markOf, computerAppsOf(messages), pictures.refOf),
    [markOf, messages, pictures.refOf],
  );

  const failed = chat
    ? chatHeld.standing === HELD_STANDING.NEVER_FAILED
    : held?.failed === true || transcript?.failure !== undefined;

  // Note that a transcript read whole with nothing to draw says so, rather than standing on Reading forever, as one whose turns hold only what draws no row would.
  const read = chat ? chatPage !== undefined : messages !== undefined;

  // Note that the composer stands as soon as the page knows which conversation it writes to, the agent's kind, from the kept task list's row at once, as Slack's composer stands under a channel opened from its local store; it never waits on the chat or the transcript, which draw what the phone kept and are replaced in place. It is held by the agent and whether the page reads its chat, and waits on what names the agent, since a Manager opened cold reads its transcript before the list names it a Manager, and a composer opened on that transcript would give way to the chat's with the pictures held in it.
  const [composerFor, setComposerFor] = useState<ComposerConversation | undefined>(undefined);
  const heldHere = composerFor?.agentId === id && composerFor.chat === chat;
  const composerStands = heldHere || shownSettled;

  if (composerStands && !heldHere) setComposerFor({ agentId: id, chat });

  // Note that a title with no words left once read, such as a brief of code alone, falls back to "Agent" rather than a blank bar; while nothing names the agent yet the bar stands no name, as it stood through the push, rather than a stand-in it then drops.
  const barWords =
    shown === undefined ? (transcript?.word?.title ?? brief ?? "") : agentName(shown);

  const title =
    cardTitle(barWords, useTitleLinkNames(barWords)) || (composerStands ? UNLISTED_AGENT : "");

  // Note that the agent's turns and the lines sent to it stand as flat messages under their writers, the agent named as its bar names it.
  const writers = useTranscriptWriters({
    name: title,
    harness: agent === undefined ? undefined : providerOf(agent.model),
    face: shown?.face,
    readerId,
    workspaceId: shown?.workspaceId,
  });

  useScreenActivity((workspaces) =>
    shown === undefined || shown.taskId === null
      ? undefined
      : agentActivity(
          {
            id,
            title,
            workspaceId: shown.workspaceId,
            taskId: shown.taskId,
          },
          workspaces,
        ),
  );
  useNoteOpened(
    shown === undefined
      ? undefined
      : { kind: SEARCH_FOUND_KIND.AGENTS, id, workspaceId: shown.workspaceId },
  );

  const statusWords = status === undefined ? undefined : agentStateWords(status);

  // Note that a change of state is told to VoiceOver as it lands, such as Working turning to Finished or Failed, since nothing in the bar says it.
  useAnnounced(statusWords);

  const actions = useAgentActions(id, address);
  const transcriptCopy = useTranscriptCopy(id, title, shown?.brief);

  // Note that a copy or share lets the menu's last note go, so an older Rename or Pin refusal never stands over what the copy says.
  const copyTranscript = (way: TranscriptCopy) => {
    actions.clearNote();
    transcriptCopy.copy(way);
  };

  const shareTranscript = (way: TranscriptCopy) => {
    actions.clearNote();
    transcriptCopy.share(way);
  };

  const runActions = useAgentRun(id);
  useWarmAgent(id);

  const askRename = () =>
    askForName({
      title: RENAME_WORDS.TITLE,
      act: RENAME_WORDS.ACT,
      name: actions.title,
      onName: actions.rename,
    });

  // Whether Archive's or Permanently delete's question stands over the page.
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [facePicking, setFacePicking] = useState(false);
  const deleteQuestion = actions.deleteQuestion(title);

  // An agent archived or deleted gives way to where its own stack opened it from, or to the Tasks list it stands in where it was opened first, as from a launch or a notification; nothing moves once the reader has left its page.
  const leave = () => {
    if (!navigation.isFocused()) return;

    if (router.canDismiss()) router.back();
    else router.replace("/tasks");
  };

  // What the composer reads off the agent, read as the Inbox thread's composer reads it, so the two stand alike.
  const box = useAgentBox(id, agent);

  // Note that the newest refusal of the page's own acts stands over the field, so a server's switch refused after a Pin says its own words rather than the older one's.

  const note = useNewestNote([actions.note, transcriptCopy.note, ...box.notes]);

  // Note that Copy transcript waits only for the transcript's first answer, failed or not, since the copy reads the whole transcript itself.
  const copiable = held !== undefined;
  const taskId = shown?.taskId ?? undefined;
  // Note that Open task leads with the task's status ring, as its rows do, read from the listed tasks.
  const taskStatus = useTaskRow(taskId)?.status;

  // Note that the agent's task opens as a page pushed over it on the stack the reader stands in, as a thread's path opens its task and the panel's crumbs do. A compact stack's title holds no menu, so Open task leads the ⋯ menu.
  const openTask =
    taskId === undefined
      ? undefined
      : () => router.push(onTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId })));

  // Note that a Manager's overview stands beside its chat on the desktop; here it is pushed from the bar.
  const overviewShown = shown !== undefined && chat;

  const handAgent = useHandAgent();

  // Note that Settings is handed the Manager as the chat draws it, so it stands on its first frame (`useHandAgent`).
  const openSettings = () => {
    if (shown !== undefined) handAgent(shown);
    router.push({ pathname: "/manager-settings", params: { agent: id } });
  };

  // Note that the overview is handed the Manager's workspace, so it places what it keeps by the Manager's own even while its read of the Manager fails.
  const openOverview = overviewShown
    ? () =>
        router.push({
          pathname: onOwnTab("/tasks/agent/[id]/overview"),
          params: { id, workspace: shown.workspaceId },
        })
    : undefined;

  // Note that ⋯ stands only once it holds something to do, so a page still reading its agent never offers a copy of nothing.
  const copyable = address !== undefined || copiable;
  const openable = address !== undefined || agent !== undefined;
  // Note that Talk is handed the agent's task as it stands, null for a Manager on no task, as the panel's box is, so a Manager's chat takes calls too.
  const talk = useAgentTalk(id, shown?.taskId);
  // Note that an agent started blank says what it waits on rather than that it holds nothing, as the panel's does: the reader's call into it connecting, a call listening for its first words, or its first message.
  const blank = shown?.brief === AGENT_BRIEF.BLANK && origin === undefined;
  const callStands = (calls?.length ?? 0) > 0;
  const emptyLine = blank ? blankAgentLine(callStands, talk.stage) : TRANSCRIPT_WORDS.EMPTY;
  const otherCall = useStandingCallCard(id);

  // Note that only a message the chat holds is edited in place, never one still on its way or refused, which goes by its send's key.
  const chatMessages = useMemo(
    () => (chat ? new Set((chatPage?.messages ?? []).map((message) => message.id)) : undefined),
    [chat, chatPage?.messages],
  );

  // Note that a Manager's message carrying an open ask offers Resolve, as the Inbox resolves its thread.
  const resolveOf = useChatMessageResolve(chat ? id : undefined);

  const messageActs = useMessageActs({
    agentId: id,
    agent: shown,
    transcript,
    readerId,
    composer,
    calling: talk.call?.kind === COMPOSER_CALL.ON_CALL,
    chatMessages,
    markUnread: chatMark.markUnread,
    resolveOf,
  });

  const reminders = useChatReminders({ agentId: id, chatMessages, rows: chatPage?.messages });

  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;

  // Archive asks first. Note that the question is let go first, so one a dismissal swallowed never leaves Archive asking nothing.
  const askArchive = () => {
    setArchiving(false);
    void actions.archiveAsk.ask(id).then((stands) => {
      if (stands) setArchiving(true);
    });
  };

  const openPage = (item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.PAGE }>) => {
    router.push({
      pathname: onOwnTab("/tasks/agent/[id]/page"),
      params: { id, page: item.page, version: String(item.version), title: item.title },
    });
  };

  // Note that a thread opens on the agent's own tab, pushed over its page, as the Inbox opens one found elsewhere.
  const openThread = (threadId: string) =>
    router.push(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: threadId })));

  // Note that a chat message's thread opens beside the chat in an iPad's inspector, as Slack's iPad app stands a thread, and pushed over the chat in a compact window, as Slack's phone app does.
  const openChatThread = useOpenChatThread(id);
  useChatThreadPanel(id);

  // Note that a worker opens on its own page pushed over the agent's, on its own stack in every window, as the panel opens its tab beside the agent's.
  const openWorker = ({ callId }: { readonly callId: string }) =>
    router.push({
      pathname: onOwnTab("/tasks/agent/[id]/worker/[call]"),
      params: { id, call: callId },
    });

  // The message a link named that the page has landed on, so it lands once.
  const landedOn = useRef<string | undefined>(undefined);

  // Note that a link to one of the agent's messages lands on it once the page holds it, older pages read for it a page at a time, as the panel's does: a message of a Manager's chat on its row, or in the thread it stands in alone, pushed over the chat as Reply in thread opens it; a transcript's on its row.
  useEffect(() => {
    if (message === undefined || landedOn.current === message || shown === undefined) return;

    const land = () => {
      landedOn.current = message;
      setReveal((was) => ({ messageId: message, serial: (was?.serial ?? 0) + 1 }));
    };

    const landing = chatView === undefined ? undefined : chatMessageLanding(chatView, message);

    if (landing?.kind === CHAT_LANDING.CHAT) {
      land();

      return;
    }

    if (landing?.kind === CHAT_LANDING.THREAD) {
      landedOn.current = message;
      router.push({
        pathname: onOwnTab("/tasks/agent/[id]/thread/[root]"),
        params: { id, root: landing.root, message },
      });

      return;
    }

    // Note that a line someone sent during a turn is linked by its own row's id, the turn's rows by the turn's.
    const held = items.some((item) => item.place.message === message || item.place.row === message);

    if (!chat && held) {
      land();

      return;
    }

    if (older !== undefined && !older.reading && !older.failed) older.onRead();
  }, [message, shown, chat, chatView, items, older, router, onOwnTab, id]);

  // Note that a pull request the agent's workspace is not read for yet opens on GitHub, which reads it whoever opened it, and that only a page pushed keeps the press it came `from` for its `open:drawn`, since a page that never opens counts nothing a later open could take it for.
  const openPullRequest = (url: string, from?: ProductOpenedFrom) => {
    const key = keyOf(url);

    if (key === undefined) {
      openInSafari(url);

      return;
    }

    if (from !== undefined) notePick(from);
    router.push(onOwnTab(iosRepositoryPullRequestRoute(key, id)));
  };

  // Note that an archived agent takes no message until it is brought back, so its bar stands in the composer's place, as the panel's note stands in its box's; one brought back here stands back at once.
  const archived = shown?.archivedAt !== undefined && !actions.broughtBack;

  const continueAgent = () =>
    router.push({ pathname: "/start-agent", params: { task: taskId, continueOf: id } });

  // Note that what a row reads is made once for as long as what it reads stands, so a move of the turn draws only the rows it moved (`AgentTranscript`).
  const mediaSource = useCallback(
    (mediaId: string) =>
      addressed.has(mediaId) ? pictures.refOf(mediaId) : media.sources.get(mediaId),
    [addressed, pictures.refOf, media.sources],
  );

  const pullRequestActs = useCallback(
    (item: { readonly url: string }) => {
      const key = keyOf(item.url);

      return key === undefined || cardMergeOf(offers(key)) === undefined
        ? []
        : [{ label: MERGE_WORD, onPress: () => setMerging(key) }];
    },
    [keyOf, offers],
  );

  // Note that the transcript ends on the line its stopped or failed turn ends on, with the press that goes on from it, as the panel's does, so Continue stands there rather than over the composer.
  const endLine = useAgentEndLine({
    agentId: id,
    agent: shown,
    status,
    readerId,
    hostLost: transcript?.word?.hostLost,
    taskId,
    archived,
    loaded: (transcript?.pages ?? 0) > 0,
    onContinue: continueAgent,
    onOpenKeys: () => router.push("/settings/agents"),
  });

  const endRows = useMemo(() => withEndLine(rows, endLine.end), [rows, endLine.end]);

  // Note that a Manager's box sends to its chat, which it reads from the agent's kind, so where the page reads its chat from the agent's own read, as while the task list's read failed, the box is handed that read's row too, never the list's missing one, which sent a Manager's message to its transcript.
  const composerAgent = agent ?? (chat ? shown : undefined);

  // Note that no composer stands until the page knows the agent's kind; the foot still tells the dock its room meanwhile, so the transcript lays out as it would.
  const composerBar = !composerStands ? (
    <LatestFoot />
  ) : archived ? (
    <ArchivedBar note={note} onUnarchive={actions.unarchive} />
  ) : (
    <AgentComposerArea
      id={id}
      apps={
        inUse === undefined ? undefined : { inUse, source: (pictureId) => dockFiles.get(pictureId) }
      }
      pullRequest={pullRequests[0]}
      onOpenPullRequest={(url) => openPullRequest(url, PRODUCT_OPENED_FROM.DOCK_PULL_REQUEST)}
      agent={composerAgent}
      transcript={transcript}
      status={status}
      messageSent={approvals.messageSent}
      suggested={suggested}
      editMessage={editMessage}
      undeliveredActs={undeliveredActs}
      approvals={approvals}
      onShowWaiting={showWaiting}
      onOpenInbox={() => {
        notePick(PRODUCT_OPENED_FROM.DOCK_INBOX);
        router.push({ pathname: onOwnTab("/tasks/agent/[id]/inbox"), params: { id } });
      }}
      submenus={box.submenus}
      note={note}
      call={talk.call}
      otherCall={otherCall}
      // Note that a Manager's chat holds no model chip, as a chat with a person holds none; its model is chosen in its Settings.
      trailing={chat ? undefined : box.trailing}
      ports={box.ports}
    />
  );

  const transcriptView = (
    <PicturesProvider owner={PICTURE_OWNER.AGENT} ownerId={id} kind={PRODUCT_PICTURE_KIND.AGENT}>
      <ChipMarkProvider markOf={keptMarks}>
        <AgentTranscript
          items={endRows}
          onRowsShown={showRows}
          reveal={reveal}
          head={null}
          empty={{
            title: failed ? TRANSCRIPT_WORDS.FAILED : read ? emptyLine : TRANSCRIPT_WORDS.READING,
            symbol: failed ? GLYPH.FAILED : GLYPH.COMMENT,
            loading: !failed && !read,
            readFailed: failed,
            action: failed
              ? { label: TRANSCRIPT_WORDS.RETRY, look: BUTTON_LOOK.BORDERED, onPress: retry }
              : undefined,
          }}
          older={older}
          heldCall={approvals.heldCall}
          suggestion={suggestion}
          repository={agent?.repository}
          onOpenLink={openLink}
          onToggle={(item) => setToggles((held) => toggledAt(held, item))}
          onOpenPage={openPage}
          mediaSource={mediaSource}
          fileSource={sentFiles.source}
          onRetryFile={sentFiles.retry}
          onRetryMedia={(mediaId) =>
            addressed.has(mediaId) ? pictures.retry(mediaId) : media.retry(mediaId)
          }
          onOpenElsewhere={address === undefined ? undefined : () => openInSafari(address)}
          onOpenAddress={openInSafari}
          messageLink={messageLink}
          messageMore={messageActs.more}
          messageGroups={reminders.groups}
          messageReminded={reminders.reminded}
          channel={chatFaces?.faces}
          // Note that a Manager's chat names its writers by its own faces (`channel`).
          writers={chat ? undefined : writers}
          onOpenChatThread={chat ? openChatThread : undefined}
          onReact={chat ? reacting.react : undefined}
          chatAsk={chat ? askDrawing.chatAsk : undefined}
          threadAsk={askDrawing.threadAsk}
          // Note that a Manager's chat opens no worker, its rows folding open on the task and the answer, as the panel's chat does.
          onOpenWorker={chat ? undefined : openWorker}
          onOpenThread={openThread}
          onEndPress={endLine.onPress}
          undelivered={undelivered}
          onOpenPullRequest={(item) => openPullRequest(item.url)}
          pullRequestActs={pullRequestActs}
          usageLimitReset={resetCredit.reset}
        />
      </ChipMarkProvider>
    </PicturesProvider>
  );

  const asks = (
    <>
      {box.sheet}
      {merging === undefined || asked === undefined ? null : (
        <CardMergeAsk
          pullRequestKey={merging}
          pullRequest={asked}
          onDone={() => setMerging(undefined)}
        />
      )}
      {resetCredit.ask}
      <ConfirmAsk destructive {...talk.switching} />
      <ConfirmAsk destructive {...messageActs.reverting} />
      {reminders.sheet}
      <ConfirmAsk
        title={actions.archiveAsk.question.title}
        message={actions.archiveAsk.question.message}
        act={actions.archiveAsk.question.act}
        presented={archiving}
        onAct={() => {
          setArchiving(false);
          actions.archiveAsk.answered(
            () => actions.archive(leave),
            () => setArchiving(true),
          );
        }}
        onDismiss={() => setArchiving(false)}
      />
      <ConfirmAsk
        title={deleteQuestion.title}
        message={deleteQuestion.body}
        act={deleteQuestion.verb}
        destructive
        presented={deleting}
        onAct={() => {
          setDeleting(false);
          actions.remove(leave);
        }}
        onDismiss={() => setDeleting(false)}
      />
      <FaceSheet
        face={agent?.face}
        presented={facePicking}
        onDismiss={() => setFacePicking(false)}
        onPick={actions.changeFace}
      />
    </>
  );

  // Note that the ⋯ is SwiftUI's own menu, or the bar's own where the window stands a side rail (`barMenuItem`), its groups in the panel's order (`agentMenuGroups`): where it opens its task and its Manager's overview, the copies, then the name, then where it opens, then going on, then moving and archiving, and Permanently delete last and alone.
  const moreMenu =
    copyable || openable || openTask !== undefined
      ? menuOfGroups(MENU_WORDS.MORE, GLYPH.MORE, [
          {
            items:
              openTask === undefined
                ? []
                : [{ label: PATH_OPENS.TASK, ...taskLead(taskStatus), onPress: openTask }],
          },
          {
            items:
              openOverview === undefined
                ? []
                : [{ label: MENU_WORDS.OVERVIEW, symbol: GLYPH.LIST, onPress: openOverview }],
          },
          {
            items: [
              ...(copyable && address !== undefined
                ? [{ label: MENU_WORDS.COPY_LINK, symbol: GLYPH.LINK, onPress: actions.copyLink }]
                : []),
              ...(copyable && copiable
                ? [
                    {
                      label: COPY_TRANSCRIPT_WORDS.COPY,
                      symbol: GLYPH.COPY,
                      choices: [],
                      actions: [
                        {
                          label: COPY_TRANSCRIPT_WORDS.CONCISE,
                          onPress: () => copyTranscript(TRANSCRIPT_COPY.CONCISE),
                        },
                        {
                          label: COPY_TRANSCRIPT_WORDS.FULL,
                          onPress: () => copyTranscript(TRANSCRIPT_COPY.FULL),
                        },
                        {
                          label: COPY_TRANSCRIPT_WORDS.SHARE,
                          symbol: GLYPH.SHARE,
                          onPress: () => shareTranscript(TRANSCRIPT_COPY.FULL),
                        },
                      ],
                    },
                  ]
                : []),
            ],
          },
          {
            items:
              agent === undefined
                ? []
                : [
                    // Note that a Manager is named from its Settings, its one place to configure it, as the desktop's menu offers Settings… in Rename's place.
                    chat
                      ? { label: MENU_WORDS.SETTINGS, symbol: GLYPH.OPTIONS, onPress: openSettings }
                      : { label: MENU_WORDS.RENAME, symbol: GLYPH.RENAME, onPress: askRename },
                    // Note that a Manager's face is changed beside its Settings, as the panel's menu offers Change face, its picker over the page; none while it is archived.
                    ...(chat && !archived && agent.face !== undefined
                      ? [
                          {
                            label: CHANGE_FACE,
                            symbol: GLYPH.CHANGE_FACE,
                            onPress: () => setFacePicking(true),
                          },
                        ]
                      : []),
                    {
                      label: actions.pinned ? MENU_WORDS.UNPIN : MENU_WORDS.PIN,
                      symbol: actions.pinned ? GLYPH.UNPIN : GLYPH.PIN,
                      onPress: actions.pin,
                    },
                  ],
          },
          {
            items:
              address === undefined
                ? []
                : [
                    {
                      label: VERB.OPEN_IN_BROWSER,
                      symbol: GLYPH.OPEN_EXTERNALLY,
                      onPress: () => openInSafari(address),
                    },
                  ],
          },
          {
            items:
              openable && agent !== undefined && runActions.length > 0
                ? [
                    {
                      label: RUN_ACTION_WORDS.SUBMENU,
                      symbol: GLYPH.RUN,
                      choices: [],
                      actions: runActions.map((offered) => ({
                        label: runActionMenuLabel(offered.action, offered.runs),
                        symbol: offered.runs ? GLYPH.STOP : GLYPH.RUN,
                        detail: offered.runs ? RUN_ACTION_WORDS.RUNNING : offered.action.command,
                        onPress: offered.onPress,
                      })),
                    },
                  ]
                : [],
          },
          {
            items:
              endLine.continueLabel === undefined
                ? []
                : [
                    {
                      label: endLine.continueLabel,
                      symbol: GLYPH.CONTINUE,
                      onPress: continueAgent,
                    },
                  ],
          },
          {
            items: [
              ...(agent === undefined
                ? []
                : [
                    archived
                      ? {
                          label: MENU_WORDS.UNARCHIVE,
                          symbol: GLYPH.UNARCHIVE,
                          onPress: actions.unarchive,
                        }
                      : { label: MENU_WORDS.ARCHIVE, symbol: GLYPH.ARCHIVE, onPress: askArchive },
                  ]),
            ],
          },
          {
            items:
              agent === undefined
                ? []
                : [
                    {
                      label: MENU_WORDS.DELETE,
                      symbol: GLYPH.DELETE,
                      destructive: true,
                      onPress: () => setDeleting(true),
                    },
                  ],
          },
        ])
      : undefined;

  const barLook: AgentBarLook = {
    more: moreMenu,
    overview: openOverview,
    rail,
  };

  // Note that the page stands its bar as the stack's first bar stood it (`agentRouteBar`), from the one build of its items, so the bar the push slid in under is the bar it keeps.
  const barOptions = {
    title,
    headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
    unstable_headerRightItems: () => agentBarItems(barLook),
  };

  return (
    <>
      <Stack.Screen options={barOptions} />
      {/* Note that the bar holds the name alone, with no line under it, as a conversation heads with who it is with (Dean, Nov 28, 2026): where the agent stands shows on its working line and its model on the composer's model chip. */}
      {/* Note that a regular window stands the name at the bar's leading edge, in the bar's own row, since on an iPad whose tab bar floats in the middle of that row UIKit dropped a centered name into a row of its own over the transcript. */}
      {/* Note that the name stands after who it is: a Manager's face, livelier while it works, as the panel's page heads it, or an agent's harness mark, as its tile wears it in a row. */}
      <StackSubtitle
        words=""
        leading={regular}
        face={{
          title,
          face: shown?.face,
          harness: agent === undefined ? undefined : providerOf(agent.model),
          working: status !== undefined && agentGlyphState(status) === GLYPH_STATE.WORKING,
        }}
      />
      {/* Note that the transcript stands as the screen's root rather than in its SwiftUI host, since the list is React Native's own and sizes itself to the screen; the composer floats over its foot. */}
      <GlassDock bar={composerBar}>{transcriptView}</GlassDock>
      {asks}
    </>
  );
});

/** A page the agent showed, opened whole, by the agent's task, read once the agent is, listed or not. */
export function AgentPageScreen() {
  const {
    id = "",
    page = "",
    version = "",
    title = "",
  } = useLocalSearchParams<{
    id: string;
    page: string;
    version: string;
    title: string;
  }>();

  return <AgentPage agentId={id} pageId={page} version={openedVersion(version)} title={title} />;
}

/**
 * A page the agent showed, by the agent, the page, and its version, read on
 * the agent's task as the page draws the agent (`useShownAgentRead`): the
 * list's row, or the agent's own read for one the list doesn't hold, such as
 * a teammate's a link names. Note that the page is lost, rather than read for
 * good, once that read is settled without the agent's task, and that its Try
 * again reads the agent again, since the page cannot be read without it.
 */
function AgentPage({
  agentId,
  pageId,
  version,
  title,
}: {
  readonly agentId: string;
  readonly pageId: string;
  readonly version: number | undefined;
  readonly title: string;
}) {
  const { agent, settled, failed, retry } = useShownAgentRead(agentId);
  const taskId = agent?.taskId ?? undefined;
  // Note that the page is lost, with Try again, once the reads are settled without the agent's task, or once both ended without the agent though nothing settles (`failed`), as where the list's read and the agent's own both failed, so it never stands on Loading with nothing read behind it.
  const lost = (settled || failed) && taskId === undefined;

  return (
    <PageScreen
      workspaceId={agent?.workspaceId}
      taskId={taskId}
      pageId={pageId}
      version={version}
      title={title}
      lost={lost}
      seekAgain={retry}
    />
  );
}

/** The glyph each port's act wears in its menu, as the panel's plug wears it. */
const PORT_ACT_SYMBOL = {
  [PORT_ACT.SHARE]: GLYPH.LINK,
  [PORT_ACT.OPEN_LINK]: GLYPH.LINK,
  [PORT_ACT.COPY_LINK]: GLYPH.COPY,
  [PORT_ACT.STOP_SHARING]: GLYPH.UNLINK,
} as const satisfies Record<PortAct, Glyph>;

/** Each port's act's words, in the panel's. */
const PORT_ACT_WORDS = {
  [PORT_ACT.SHARE]: AGENT_PORTS_WORDS.SHARE,
  [PORT_ACT.OPEN_LINK]: AGENT_PORTS_WORDS.OPEN_LINK,
  [PORT_ACT.COPY_LINK]: AGENT_PORTS_WORDS.COPY_LINK,
  [PORT_ACT.STOP_SHARING]: AGENT_PORTS_WORDS.STOP_SHARING,
} as const satisfies Record<PortAct, string>;

/** The Ports sheet's own words: what VoiceOver hears its checkmark as. */
const PORTS_WORDS = { DONE: "Done" } as const;

/**
 * A cloud agent's listening ports, as the panel's plug lists them where it
 * forwards nothing, in a sheet over its page, read every few seconds while
 * it stands: one row per port, ":3000" with what serves it under it, whose
 * press offers Share while no port is shared; the shared one wears a link
 * and Sharing, and offers Open link, which opens it in Safari, Copy link,
 * and Stop sharing; while one is shared, another offers nothing, and where
 * none is listed, the panel's line says why. A share that did not go says
 * why under the list. Its checkmark closes it.
 */
export function AgentPortsScreen({ agentId }: { readonly agentId: string }) {
  const colors = useColors();
  const half = useSheetAtHalf();
  const router = useRouter();
  const ports = useAgentPorts(agentId);

  const actOf = (row: PortRow, act: PortAct): MenuRowAct => {
    const label = PORT_ACT_WORDS[act];
    const symbol = PORT_ACT_SYMBOL[act];
    const url = row.url ?? "";

    switch (act) {
      case PORT_ACT.SHARE:
        return { label, symbol, onPress: () => ports.share(row.port) };
      case PORT_ACT.OPEN_LINK:
        return { label, symbol, onPress: () => openInSafari(url) };
      case PORT_ACT.COPY_LINK:
        return { label, symbol, onPress: () => ports.copy(url) };
      case PORT_ACT.STOP_SHARING:
        return { label, symbol, onPress: () => ports.share(null) };
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: AGENT_PORTS_WORDS.PORTS,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: half ? NO_GROUND : colors.GROUPED },
        }}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CONFIRM)}
          variant="done"
          tintColor={colors.ACCENT}
          accessibilityLabel={PORTS_WORDS.DONE}
          onPress={() => router.back()}
        >
          {PORTS_WORDS.DONE}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen clear={half}>
        <SettingsForm clear={half} spacing={FORM_SPACING.COMPACT}>
          <ListSection
            footer={ports.note ?? (ports.rows.length === 0 ? ports.none : ports.linkNote)}
            footerTone={footerToneOf(ports.note)}
          >
            {ports.rows.map((row) => (
              <MenuRow
                key={row.port}
                label={`:${row.port}`}
                symbol={row.url === undefined ? GLYPH.GLOBE : GLYPH.LINK}
                detail={row.label}
                value={row.url === undefined ? undefined : AGENT_PORTS_WORDS.SHARING}
                acts={row.acts.map((act) => actOf(row, act))}
              />
            ))}
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
