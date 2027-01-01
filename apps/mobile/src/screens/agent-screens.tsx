import { DENIES_WAITING } from "@repo/features/agent-approval-model";
import {
  type ComputerApps,
  computerAppsOf,
  TRANSCRIPT_EMPTY_LINE,
} from "@repo/features/agent-parts";
import {
  AGENT_PORTS_WORDS,
  PORT_ACT,
  type PortAct,
  type PortRow,
} from "@repo/features/agent-ports-model";
import {
  keptRefusedAgent,
  messageRefusalWords,
  type RefusedAgent,
} from "@repo/features/agent-refusal-words";
import { teammateStarter } from "@repo/features/agent-starter";
import { agentAtWork, offersStop } from "@repo/features/agent-status";
import {
  AGENT_BRIEF,
  AGENT_KIND,
  type AgentOverviewPullRequest,
  type AgentPullRequest,
  type ListedAgent,
  MANAGER_ROLE,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  PRODUCT_LANDING,
  PRODUCT_OPENED_FROM,
  PRODUCT_PICTURE_KIND,
  PRODUCT_SURFACE,
  type ProductOpenedFrom,
} from "@repo/features/analytics";
import { appsInUse } from "@repo/features/apps-in-use";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { agentGlyphState, agentStateWords, GLYPH_STATE } from "@repo/features/glyph-state";
import { UNDELIVERED_FILES_LOST } from "@repo/features/inbox-undelivered";
import {
  IOS_AGENTS_ROUTE,
  IOS_CATCH_UP_ROUTE,
  IOS_NEW_AGENT_ROUTE,
  iosAgentRoute,
  iosAppRouteOf,
  iosChatThreadRoute,
} from "@repo/features/ios-app-links";
import { agentActivity } from "@repo/features/ios-system-activity";
import {
  LINK_DESTINATION,
  linkOf,
  linkWorkspaceStep,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import { rootOfThreadRead, threadRootOf } from "@repo/features/manager-chat-thread-read";
import {
  CHAT_LANDING,
  chatMessageLanding,
  managerChatView,
} from "@repo/features/manager-chat-view";
import { managerAsk } from "@repo/features/manager-greeting";
import { managerLockWords } from "@repo/features/manager-members-view";
import {
  MANAGER_VIEW,
  MANAGER_VIEW_WORDS,
  type ManagerView,
  managerViewOnInbox,
  shownManagerView,
} from "@repo/features/manager-overview-model";
import { messageReactionsOf } from "@repo/features/message-reactions";
import { providerOf } from "@repo/features/model-label";
import { PERSISTENT_EFFORT } from "@repo/features/models-wire";
import { ORIGIN_ROOT } from "@repo/features/origin-trail-model";
import type { PagePlace } from "@repo/features/page-wire";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { cardTitle } from "@repo/features/plain-words";
import {
  MERGE_ACTION,
  MERGE_WORDS,
  mergeActionFor,
  mergeRequestOf,
  pullRequestMarkLabel,
  pullRequestMarkState,
} from "@repo/features/pull-request-model";
import { RUN_ACTION_WORDS, runActionMenuLabel } from "@repo/features/run-actions-model";
import { SEARCH_FOUND_KIND } from "@repo/features/search-found-model";
import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { StopAgentsWords } from "@repo/features/tasks-model";
import { TRANSCRIPT_COPY, type TranscriptCopy } from "@repo/features/transcript-copy";
import { usageHoldWords } from "@repo/features/usage-limit-words";
import { blankAgentLine } from "@repo/features/voice-call-words";
import { PATH_OPENS } from "@repo/features/words";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue, standingHolds } from "@repo/host/held-read";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  AgentTranscript,
  ARCHIVED_SEND_LABEL,
  agentTitleMark,
  askForName,
  BAR_TITLE,
  type BarMenu,
  type BarMenuAction,
  type BarMenuGroup,
  BUTTON_LOOK,
  CHOICE_MARK,
  ChatBackground,
  ChipMarkProvider,
  ChipPullRequestsProvider,
  Composer,
  type ComposerDictation,
  type ComposerMenu,
  ConfirmAsk,
  composerHead,
  drawnCallIds,
  FORM_SPACING,
  footerToneOf,
  GLYPH,
  GlassDock,
  type Glyph,
  glyphSymbol,
  HeadNote,
  keptComputerApps,
  keptMembers,
  LatestFoot,
  ListSection,
  MenuRow,
  type MenuRowAct,
  managerChatItems,
  menuOfGroups,
  NO_GROUND,
  NO_TOGGLES,
  OriginTrailStrip,
  OverChatBackground,
  openCuts,
  PictureOriginProvider,
  PULL_REQUEST_LOOK,
  rowsNear,
  runActionLead,
  Screen,
  SettingsForm,
  type StackTitleFace,
  StackTitleMenu,
  sentByAgentIds,
  shownFiles,
  standsUsagePause,
  TRANSCRIPT_ITEM,
  TRANSCRIPT_LOOK,
  TRY_AGAIN_WORDS,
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
  useShownChatBackground,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
  withEndLine,
  withKeptAppIcons,
  withSending,
  withWaitingLine,
} from "@repo/ui-native";
import { MANAGER_BACKGROUND_KIND, type ManagerPhotoBackground } from "@repo/wire/agents";
import { Option, Schema } from "effect";
import {
  type NativeStackHeaderItem,
  type NativeStackNavigationOptions,
  Stack,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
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
import { useColorScheme } from "react-native";
import { useAgentBox } from "../agents/agent-box.js";
import {
  type AgentThreadsDock,
  type AppsDock,
  appsDockMediaIds,
  useAgentDock,
} from "../agents/agent-dock.js";
import { useDraftedThreads } from "../agents/composer-drafts.js";
import { keptTranscript } from "../agents/kept-transcript.js";
import {
  MANAGER_SETTINGS_FOCUS,
  managerBarGroups,
  useOpenManagerSettings,
  useOpenManagerUsage,
} from "../agents/manager-menu.js";
import type { ManagerNames } from "../agents/manager-names.js";
import type { ManagerViews } from "../agents/manager-views.js";
import { useMessageLink } from "../agents/message-link.js";
import { undeliveredLine } from "../agents/undelivered-line.js";
import {
  useAgentBodyHeldAtFirst,
  useAgentPullRequests,
  useAgentTranscript,
  useManagerChat,
  useManagerChatRetry,
  useManagerChatThread,
  useOlderChatPages,
  useOlderPages,
  useOpenThreadSummary,
  useSentFiles,
  useShownAgentRead,
  useTranscriptGaps,
  useTranscriptRetry,
  useWholeParts,
} from "../agents/use-agent.js";
import { useAgentActions } from "../agents/use-agent-actions.js";
import { useAgentAddress } from "../agents/use-agent-address.js";
import { type AgentApprovals, useAgentApprovals } from "../agents/use-agent-approvals.js";
import {
  type AgentComposer,
  heldFiles,
  type UndeliveredActs,
  undeliveredWhole,
  useAgentComposer,
} from "../agents/use-agent-composer.js";
import { useAgentEndLine } from "../agents/use-agent-end-line.js";
import { useAgentOrigin } from "../agents/use-agent-origin.js";
import { useAgentPorts } from "../agents/use-agent-ports.js";
import { type OfferedRunAction, RUN_PRESS, useAgentRun } from "../agents/use-agent-run.js";
import { useAgentUsage } from "../agents/use-agent-usage.js";
import { useChatAskDrawing } from "../agents/use-chat-ask-drawing.js";
import { useChatEditHistory } from "../agents/use-chat-edit-history.js";
import { useChatReact } from "../agents/use-chat-react.js";
import { useChatReminders } from "../agents/use-chat-reminders.js";
import { useChatMessageResolve } from "../agents/use-chat-thread-ask.js";
import { useChatThreadReasons } from "../agents/use-chat-thread-reasons.js";
import { useChatWindow } from "../agents/use-chat-window.js";
import { useManagerNames } from "../agents/use-manager-names.js";
import { useManagerPins } from "../agents/use-manager-pins.js";
import { useChatFaces, useManagerChatLooks } from "../agents/use-managers.js";
import { useMessageActs } from "../agents/use-message-acts.js";
import { useMessagesMade, useWorkspaceStepOf } from "../agents/use-messages-made.js";
import { usePlaceAddress } from "../agents/use-place-address.js";
import { useChatRawText } from "../agents/use-raw-text.js";
import { useResetCredit } from "../agents/use-reset-credit.js";
import { useTranscriptCopy } from "../agents/use-transcript-copy.js";
import { useTranscriptMedia } from "../agents/use-transcript-media.js";
import { useTranscriptWriters } from "../agents/use-transcript-writers.js";
import { useUsageHold } from "../agents/use-usage-hold.js";
import { useWarmAgent } from "../agents/use-warm-agent.js";
import { AppReadyCount } from "../app-ready.js";
import { attachMenu } from "../attach-menu.js";
import { useDeveloperMode } from "../developer-mode.js";
import { useFeatureFlag } from "../early-access.js";
import { useAppState, useWorkspaces } from "../host/use-app-state.js";
import { useTitleLinkNames } from "../inbox/preview-link-names.js";
import { drawSetupResult } from "../inbox/setup-cards.js";
import { useAgentThreadsLine } from "../inbox/use-agent-threads.js";
import { useHeldRoute } from "../inbox/use-held-route.js";
import { useAgentInboxStanding } from "../inbox/use-inbox-feed.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import { clientKeyOf, lineIdOf, useWaitingSend } from "../inbox/use-waiting-sends.js";
import { useMemberFaces } from "../member-pictures.js";
import { useNewestNote } from "../newest-note.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { openInSafari, useOpenLink, useOpenPullRequest } from "../open-link.js";
import {
  type PullRequestKey,
  usePullRequestsRead,
  usePullRequestWrites,
} from "../pull-requests/use-pull-request.js";
import { movePushOpen } from "../push-open.js";
import { useAfterPushTransition } from "../push-stood.js";
import { useAgentSendDrawnCount } from "../reply-drawn.js";
import { rigAgentDrawn, useRigAgentLoad } from "../rig-agent-load.js";
import { rigBusyRender } from "../rig-busy-render.js";
import { notePick } from "../row-picks.js";
import { FocusedPlaceholderScope, usePushTargetReady, useScreenOpenSpan } from "../screen-open.js";
import { useNoteOpened } from "../search/recent-opened.js";
import { SETTINGS_ROUTE, useOpenSettings } from "../settings-button.js";
import { useSheetAtHalf } from "../sheet-stack.js";
import { useSplashKept } from "../splash.js";
import { nativeMenu } from "../stack-bar-menu.js";
import { LANDING_PARAM } from "../stack-router.js";
import { useSteady } from "../steady.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useOnOwnTab, useOnTab } from "../tab-route.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import { useAgentRow, useHeldAgentOf, useTaskRow } from "../tasks/task-windows.js";
import { useChipPullRequests } from "../tasks/use-chip-pull-requests.js";
import { useAgentOriginTrail, useOriginMessage } from "../tasks/use-origin-trail.js";
import { useChatThreadPanel, useInspectorThread, useOpenChatThread } from "../thread-panel.js";
import { useBarRoom } from "../use-bar-room.js";
import { useDictation } from "../use-dictation.js";
import { useFieldLetGo } from "../use-field-let-go.js";
import { PicturesProvider, useAgentPictureFiles } from "../use-pictures.js";
import { useAgentTalk, useCallSeat } from "../voice-call.js";
import { answerEditHead } from "./inbox-ask.js";
import { AgentFeedBar, AgentInboxList } from "./inbox-screens.js";
import { ManagerPinsList } from "./manager-pins-screens.js";
import { ManagerOverviewPage } from "./manager-screens.js";
import { openedVersion, PageScreen } from "./page-screens.js";

const CONVERSATION_SURFACES = [SURFACE_KIND.CHAT, SURFACE_KIND.TRANSCRIPT] as const;

const MEDIA_REACH = 5;

function keptAppsHeld(
  held: ComputerApps | undefined,
  built: ComputerApps | undefined,
): ComputerApps | undefined {
  return held === undefined || built === undefined ? built : keptComputerApps(held, built);
}

function keptMembersHeld(
  held: ReadonlySet<string> | undefined,
  built: ReadonlySet<string> | undefined,
): ReadonlySet<string> | undefined {
  return held === undefined || built === undefined ? built : keptMembers(held, built);
}

const TRANSCRIPT_OPEN = {
  family: SURFACE_FAMILY.TRANSCRIPTS,
  kind: SURFACE_KIND.TRANSCRIPT,
  sync: SYNC_FAMILY.TRANSCRIPTS.switch,
} as const;

const CHAT_OPEN = {
  family: SURFACE_FAMILY.MESSAGES,
  kind: SURFACE_KIND.CHAT,
  sync: SYNC_FAMILY.MESSAGES.switch,
} as const;

const UNLISTED_AGENT = "Agent";

const TRANSCRIPT_WORDS = {
  READING: "Loading the transcript",
  EMPTY: TRANSCRIPT_EMPTY_LINE,
  FAILED: "Couldn't load the transcript.",
  RETRY: TRY_AGAIN_WORDS,
} as const;

const MENU_WORDS = {
  MORE: "More",
  DETAILS: "Details",
  INBOX: "Inbox",
  PULL_REQUESTS: "Pull requests",
  SUB_AGENTS: "Sub-agents",
  MODEL: "Model",
  COPY_LINK: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
  RENAME: "Rename",
  PIN: "Pin",
  UNPIN: "Unpin",
  ARCHIVE: "Archive",
  UNARCHIVE: "Unarchive",
  DELETE: "Permanently delete",
  OVERVIEW: "Overview",
} as const;

const COPY_TRANSCRIPT_WORDS = {
  COPY: "Copy transcript",
  CONCISE: "Concise",
  FULL: "Full",
} as const;

const TITLE_MENU_ID = "agent-title-menu";

const RENAME_WORDS = {
  TITLE: "Rename agent",
  ACT: "Rename",
} as const;

const MERGE_WORD = "Merge";

const AGENT_ROUTE = "agents/[id]/index";

type ComposerConversation = { readonly agentId: string; readonly chat: boolean };

type AgentBarLook = {
  readonly drawer: BarMenu | undefined;
};

function agentBarItems(look: AgentBarLook): NativeStackHeaderItem[] {
  const { drawer } = look;

  return drawer === undefined ? [] : [nativeMenu(drawer)];
}

const FIRST_DRAWER: BarMenu = {
  label: MENU_WORDS.DETAILS,
  symbol: GLYPH.DRAWER,
  choices: [],
  actions: [],
};

const NO_BAR_ITEMS: AgentBarLook = {
  drawer: undefined,
};

const agentRouteParams = Schema.Struct({
  id: Schema.String,
  brief: Schema.optional(Schema.String),
});

const readAgentRouteParams = Schema.decodeUnknownOption(agentRouteParams);

type AgentRouteBarReads = {
  readonly agentOf: (agentId: string) => ListedAgent | undefined;
  readonly managerNames: ManagerNames;
};

function agentFirstBar(
  reads: AgentRouteBarReads,
  params: typeof agentRouteParams.Type | undefined,
): NativeStackNavigationOptions {
  const id = params?.id ?? "";
  const agent = id === "" ? undefined : reads.agentOf(id);
  const words = agent === undefined ? (params?.brief ?? "") : reads.managerNames.nameOf(agent);

  const look: AgentBarLook =
    agent === undefined
      ? NO_BAR_ITEMS
      : {
          drawer: FIRST_DRAWER,
        };

  return { title: cardTitle(words), unstable_headerRightItems: () => agentBarItems(look) };
}

function useAutomationAddress(
  automationId: string | undefined,
  workspaceId: string | undefined,
): string | undefined {
  const workspaces = useWorkspaces();
  const step = linkWorkspaceStep(workspaceId, workspaces);

  if (step === undefined || automationId === undefined) return undefined;

  return linkOf({ kind: LINK_DESTINATION.AUTOMATION, automationId }, step);
}

function cardMergeOf(pullRequest: AgentOverviewPullRequest | undefined) {
  const action = pullRequest === undefined ? undefined : mergeActionFor(pullRequest);

  if (action !== MERGE_ACTION.MERGE && action !== MERGE_ACTION.MERGE_WHEN_READY) return undefined;

  return mergeRequestOf(
    action,
    pullRequest?.merging?.methods[0],
    pullRequest?.merging?.headSha ?? "",
  );
}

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

function AgentComposerBar({
  id,
  composer,
  approvals,
  onShowWaiting,
  addMenu,
  note,
  onTalk,
  trailing,
  dictation,
  threads,
  pullRequest,
  onOpenPullRequest,
  apps,
  archived,
  onUnarchive,
  firstAsk,
}: {
  readonly id: string;
  readonly composer: AgentComposer;
  readonly approvals: Pick<AgentApprovals, "waiting" | "banner">;
  readonly onShowWaiting: (() => void) | undefined;
  readonly addMenu: ComposerMenu | undefined;
  readonly note: string | undefined;
  readonly onTalk: (() => void) | undefined;
  readonly trailing: ReactNode;
  readonly dictation: ComposerDictation | undefined;
  readonly threads: AgentThreadsDock | undefined;
  readonly pullRequest: AgentPullRequest | undefined;
  readonly onOpenPullRequest: (url: string) => void;
  readonly apps: AppsDock | undefined;
  readonly archived: boolean;
  readonly onUnarchive: (() => Promise<boolean>) | undefined;
  readonly firstAsk: string | undefined;
}) {
  const { waiting } = approvals;
  useAnnounced(waiting === undefined ? undefined : `${waiting.words}, ${waiting.asks}`, true);
  const denies = waiting !== undefined && !composer.sendQueues;

  const dock = useAgentDock({
    composer,
    approvals,
    denies,
    onShowWaiting,
    threads,
    pullRequest,
    onOpenPullRequest,
    apps,
    onUnarchive: archived ? onUnarchive : undefined,
  });

  const lead =
    dock.held === undefined && !denies ? undefined : (
      <>
        {dock.held}
        {denies ? <HeadNote words={DENIES_WAITING} /> : null}
      </>
    );

  const head = composerHead({
    lead,
    controls: answerEditHead(composer.answering),
    onCancelEdit: composer.cancelMessageEdit,
    note,
  });

  const seat = useCallSeat(
    id,
    head === undefined &&
      composer.saving === undefined &&
      composer.words.trim() === "" &&
      !composer.sendable,
  );

  const props = {
    placeholder: firstAsk ?? composer.placeholder,
    placeholderInReplay: firstAsk === undefined,
    words: composer.words,
    onWords: composer.onWords,
    sendable: composer.sendable,
    sendHeld: composer.sendHeld,
    onSend:
      onUnarchive === undefined
        ? composer.send
        : (words: string) => onUnarchive().then((took) => took && composer.send(words)),
    sendLabel: onUnarchive === undefined ? undefined : ARCHIVED_SEND_LABEL,
    addMenu,
    trailing,
    dictation,
    onDropPictures: composer.dropPictures,
    onLongPaste: composer.pasteText,
    onStop: composer.stop,
    onTalk: onUnarchive === undefined ? onTalk : undefined,
    head,
    above: dock.above ?? undefined,
    saving: composer.saving,
    focusAsk: composer.focusAsk + seat.focusAsk,
    givesSeat: seat.given,
    pills: {
      ...composer.pills,
      onFocusChange: (focused: boolean) => {
        composer.pills.onFocusChange?.(focused);
        seat.onFocusChange(focused);
      },
    },
  };

  return <Composer {...props} />;
}

const NONE_SHOWN: readonly TranscriptItem[] = [];

function AgentComposerArea({
  id,
  agent,
  transcript,
  status,
  messageSent,
  editMessage,
  undeliveredActs,
  approvals,
  onShowWaiting,
  note,
  onTalk,
  trailing,
  openModels,
  modelsShown,
  threads,
  pullRequest,
  onOpenPullRequest,
  apps,
  archived,
  onUnarchive,
  firstAsk,
}: {
  readonly id: string;
  readonly agent: Parameters<typeof useAgentComposer>[1];
  readonly transcript: Parameters<typeof useAgentComposer>[2];
  readonly status: Parameters<typeof useAgentComposer>[3];
  readonly messageSent: Parameters<typeof useAgentComposer>[4];
  readonly editMessage: RefObject<AgentComposer["editMessage"] | undefined>;
  readonly undeliveredActs: RefObject<UndeliveredActs | undefined>;
  readonly approvals: Pick<AgentApprovals, "waiting" | "banner">;
  readonly onShowWaiting: (() => void) | undefined;
  readonly note: string | undefined;
  readonly onTalk: (() => void) | undefined;
  readonly trailing: ReactNode;
  readonly openModels: (() => void) | undefined;
  readonly modelsShown: boolean;
  readonly threads: AgentThreadsDock | undefined;
  readonly pullRequest: AgentPullRequest | undefined;
  readonly onOpenPullRequest: (url: string) => void;
  readonly apps: AppsDock | undefined;
  readonly archived: boolean;
  readonly onUnarchive: (() => Promise<boolean>) | undefined;
  readonly firstAsk: string | undefined;
}) {
  rigAgentDrawn("composer");

  const composer = useAgentComposer(
    id,
    agent,
    transcript,
    status,
    messageSent,
    undefined,
    undefined,
    openModels,
  );

  useFieldLetGo(composer.pills.field, modelsShown);

  rigBusyRender(composer.words !== "");
  const dictated = useDictation(composer.words, composer.onWords);
  const said = useNewestNote([composer.note, dictated.note, note]);
  useEffect(() => {
    editMessage.current = composer.editMessage;
    undeliveredActs.current = composer.undelivered;

    return () => {
      editMessage.current = undefined;
      undeliveredActs.current = undefined;
    };
  }, [editMessage, composer.editMessage, undeliveredActs, composer.undelivered]);

  return (
    <>
      <AgentComposerBar
        id={id}
        composer={composer}
        approvals={approvals}
        onShowWaiting={onShowWaiting}
        addMenu={attachMenu(composer.attach)}
        note={said}
        onTalk={onTalk}
        trailing={trailing}
        dictation={dictated.dictation}
        pullRequest={pullRequest}
        onOpenPullRequest={onOpenPullRequest}
        apps={apps}
        threads={threads}
        archived={archived}
        onUnarchive={onUnarchive}
        firstAsk={firstAsk}
      />
      <ConfirmAsk destructive {...composer.removing} />
      <ConfirmAsk destructive {...composer.sendingEdit} />
    </>
  );
}

export function useAgentRouteBarReads(): AgentRouteBarReads {
  const agentOf = useHeldAgentOf();
  const managerNames = useManagerNames();

  return useMemo(() => ({ agentOf, managerNames }), [agentOf, managerNames]);
}

function runMenuAction(offered: OfferedRunAction): BarMenuAction {
  return {
    label: runActionMenuLabel(offered.action, offered.runs),
    ...runActionLead(offered.action.icon),
    detail:
      offered.pending === RUN_PRESS.STOP
        ? RUN_ACTION_WORDS.STOPPING
        : offered.pending === RUN_PRESS.RUN
          ? RUN_ACTION_WORDS.STARTING
          : offered.runs
            ? RUN_ACTION_WORDS.RUNNING
            : offered.action.command,
    disabled: offered.pending !== undefined,
    onPress: offered.onPress,
  };
}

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

export function AgentScreen() {
  const {
    id = "",
    brief,
    message,
    [LANDING_PARAM]: landing,
  } = useLocalSearchParams<{
    id: string;
    brief?: string;
    message?: string;
    [LANDING_PARAM]?: string;
  }>();

  return <AgentConversationPage id={id} brief={brief} message={message} landing={landing} />;
}

type AgentConversationPageProps = {
  readonly id: string;
  readonly brief?: string | undefined;
  readonly message?: string | undefined;
  readonly landing?: string | undefined;
  readonly onLeaveRoot?: (() => void) | undefined;
};

export function AgentConversationPage({
  id,
  message,
  landing,
  ...opening
}: AgentConversationPageProps) {
  const listed = useAgentRow(id || undefined);
  const manager = listed?.kind === AGENT_KIND.MANAGER;
  const body = useAgentBodyHeldAtFirst(id, listed && manager);
  useOpenDrawnCount(PRODUCT_SURFACE.AGENT, listed !== undefined, body);
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const [chosen, setView] = useState<ManagerView>(MANAGER_VIEW.MESSAGES);
  const [switched, setSwitched] = useState(false);
  const [viewedLanding, setViewedLanding] = useState(landing);

  if (landing !== viewedLanding) {
    setViewedLanding(landing);

    if (landing !== undefined) {
      setSwitched(false);
      setView(MANAGER_VIEW.MESSAGES);
    }
  }

  const waiting = useAgentThreadsLine(id, manager)?.waiting ?? 0;
  const inbox = useAgentInboxStanding(id);
  const pinned = useManagerPins(manager ? id : undefined).threads?.length ?? 0;
  const developer = useDeveloperMode();
  const view = managerViewOnInbox(shownManagerView(chosen, developer), inbox);

  if (view !== chosen) setView(view);

  const views = useMemo(
    (): ManagerViews | undefined =>
      regular && manager
        ? {
            view,
            waiting,
            inbox: inbox.holds,
            pinned,
            developer,
            choose: (next) => {
              setSwitched(true);
              setView(next);
            },
          }
        : undefined,
    [regular, manager, view, waiting, inbox.holds, pinned, developer],
  );

  if (views?.view === MANAGER_VIEW.INBOX) return <AgentInboxList id={id} views={views} />;

  if (views?.view === MANAGER_VIEW.CHAT_PINS) return <ManagerPinsList id={id} views={views} />;

  if (views?.view === MANAGER_VIEW.OVERVIEW) return <ManagerOverviewPage id={id} views={views} />;

  if (views?.view === MANAGER_VIEW.TRANSCRIPT)
    return <ManagerTranscriptPage id={id} views={views} />;

  return (
    <FocusedPlaceholderScope surfaces={CONVERSATION_SURFACES}>
      <AgentConversation
        id={id}
        {...opening}
        message={switched ? undefined : message}
        landing={landing}
        views={views}
        pinned={pinned}
      />
    </FocusedPlaceholderScope>
  );
}

function ManagerTranscriptPage({
  id,
  views,
}: {
  readonly id: string;
  readonly views?: ManagerViews | undefined;
}) {
  return (
    <FocusedPlaceholderScope surfaces={CONVERSATION_SURFACES}>
      <AgentConversation key={MANAGER_VIEW.TRANSCRIPT} id={id} views={views} pinned={0} readOnly />
    </FocusedPlaceholderScope>
  );
}

export function ManagerTranscriptScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const developer = useDeveloperMode();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  useFocusEffect(
    useCallback(() => {
      if (!developer) router.dismissTo(onOwnTab(iosAgentRoute(id)));
    }, [developer, router, onOwnTab, id]),
  );

  return developer ? <ManagerTranscriptPage id={id} /> : null;
}

function ManagerChatPhoto({
  agentId,
  photo,
}: {
  readonly agentId: string;
  readonly photo: ManagerPhotoBackground;
}) {
  const pictureId = useColorScheme() === "dark" ? photo.dark : photo.light;

  return (
    <PicturesProvider
      owner={PICTURE_OWNER.AGENT_BACKGROUND}
      ownerId={agentId}
      kind={PRODUCT_PICTURE_KIND.AGENT}
    >
      <ChatBackground photo={{ pictureId, peek: () => undefined }} />
    </PicturesProvider>
  );
}

const AgentConversation = memo(function AgentConversation({
  id,
  brief,
  message,
  landing: landingNamed,
  views,
  pinned,
  readOnly = false,
  onLeaveRoot,
}: Omit<AgentConversationPageProps, "message"> & {
  readonly message?: string | undefined;
  readonly pinned: number;
  readonly readOnly?: boolean | undefined;
  readonly views?: ManagerViews | undefined;
}) {
  rigAgentDrawn("page");
  useRigAgentLoad();
  const splashGo = useSplashKept();
  const router = useRouter();
  const openAppSettings = useOpenSettings();
  const onOwnTab = useOnOwnTab();
  const onTab = useOnTab();
  const heldRoute = useHeldRoute();
  const navigation = useNavigation();
  const colors = useColors();
  const barRoom = useBarRoom();
  const agent = useAgentRow(id);
  const settled = useAfterPushTransition();
  const { agent: shown, settled: shownSettled, failed: shownFailed } = useShownAgentRead(id);

  const surface =
    shown?.kind === AGENT_KIND.MANAGER ? PRODUCT_SURFACE.MANAGER : PRODUCT_SURFACE.AGENT;

  useSurfaceOpen(shown === undefined ? undefined : surface, id);

  const openLink = useOpenLink(shown?.workspaceId);
  const openPullRequestOf = useOpenPullRequest();
  const pullRequests = useAgentPullRequests(id);

  const workspaceId = shown?.workspaceId;

  const keyOf = useCallback(
    (url: string): PullRequestKey | undefined => {
      const named = pullRequestAddressOf(url);

      return workspaceId === undefined || named === undefined
        ? undefined
        : { workspaceId, ...named };
    },
    [workspaceId],
  );

  const [rowsShown, setRowsShown] = useState<readonly TranscriptItem[]>(NONE_SHOWN);

  const showRows = useCallback(
    (items: readonly TranscriptItem[]) =>
      setRowsShown((held) =>
        items.length === held.length && items.every((item, at) => item === held[at]) ? held : items,
      ),
    [],
  );

  const cardsShown = useMemo(
    () =>
      new Set(
        rowsShown.flatMap((item) => (item.kind === TRANSCRIPT_ITEM.PULL_REQUEST ? [item.url] : [])),
      ),
    [rowsShown],
  );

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
  const [merging, setMerging] = useState<PullRequestKey | undefined>(undefined);
  const asked = merging === undefined ? undefined : offers(merging);
  const held = useAgentTranscript(id);
  const readerId = useAppState(selectInboxReader);

  const address = useAgentAddress(id, shown?.workspaceId, shown?.taskId ?? undefined);
  const [toggles, setToggles] = useState<TranscriptToggles>(NO_TOGGLES);
  const transcript = held?.rows;

  const status = agent?.status ?? transcript?.word?.status ?? shown?.status;
  const messages = transcript?.messages;
  const sending = transcript?.sending;
  const whole = useWholeParts(id);
  const automated = shown?.automationId !== undefined || shown?.automationName !== undefined;
  const run = useAgentOrigin(id, automated);
  const automationAddress = useAutomationAddress(shown?.automationId, shown?.workspaceId);
  const placeAddress = usePlaceAddress(shown?.workspaceId);
  const memberFace = useMemberFaces(shown?.workspaceId);
  const memberName = useCallback((userId: string) => memberFace(userId)?.name, [memberFace]);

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

  const manager = shown?.kind === AGENT_KIND.MANAGER;
  const chat = manager && !readOnly;
  const backgrounds = useFeatureFlag(FEATURE_FLAG.MANAGER_CHAT_BACKGROUNDS);

  const photo = useShownChatBackground(
    chat && backgrounds && shown.background?.kind === MANAGER_BACKGROUND_KIND.PHOTO
      ? shown.background
      : undefined,
  );

  const developer = useDeveloperMode();
  const chatMade = useMessagesMade(settled && chat ? id : undefined);
  const workspaceStepOf = useWorkspaceStepOf();
  const agentOrigin = useAgentOriginTrail(manager ? undefined : id);

  const agentOriginFrom =
    agentOrigin?.trail.root?.kind === ORIGIN_ROOT.MESSAGE ? agentOrigin.trail.root.from : undefined;

  const agentOriginMessage = useOriginMessage(agentOriginFrom);

  const agentOriginHead =
    agentOrigin !== undefined &&
    (agentOrigin.trail.root?.kind === ORIGIN_ROOT.MESSAGE ||
      agentOrigin.trail.starts.length > 0 ||
      agentOrigin.trail.via !== undefined) ? (
      <OriginTrailStrip
        trail={agentOrigin.trail}
        workspace={workspaceStepOf(agentOrigin.workspaceId)}
        endedAt={shown?.createdAt}
        message={agentOriginMessage}
        onOpenLink={openLink}
      />
    ) : null;

  const messageMade = useCallback(
    (messageId: string) => chatMade.rolled.get(messageId),
    [chatMade.rolled],
  );

  const chatMark = useManagerChatLooks(readOnly ? undefined : shown);
  const managerNames = useManagerNames();
  const chatFaces = useChatFaces(chat ? shown : undefined, readerId);
  const chatHeld = useManagerChat(id, chat);
  const heldPage = heldValue(chatHeld);
  const paged = useOlderChatPages(id, heldPage);
  const chatWindow = useChatWindow(id, paged.chat, paged.older, [message]);
  const chatPage = chatWindow.chat;
  useAgentSendDrawnCount(id, undefined, chat ? chatPage : transcript);

  const drawsNewest = chat
    ? chatHeld.standing === HELD_STANDING.LIVE
    : transcript?.word?.caughtUp === true;

  const surfaceOpenDrawn = useScreenOpenSpan({
    of: id,
    held: {
      heldSome: chat
        ? standingHolds(chatHeld.standing)
        : (transcript?.messages.length ?? 0) > 0 || (transcript?.pages ?? 0) > 0,
      heldNewest: drawsNewest,
    },
    timed: shown === undefined ? undefined : chat ? CHAT_OPEN : TRANSCRIPT_OPEN,
    draw:
      shown === undefined
        ? undefined
        : {
            newest: drawsNewest,
            rows: (chat ? chatPage?.messages.length : transcript?.messages.length) ?? 0,
          },
  });

  const transcriptDrawn = useCallback(() => {
    splashGo();
    surfaceOpenDrawn();
  }, [splashGo, surfaceOpenDrawn]);

  const readyShown = chat
    ? standingHolds(chatHeld.standing)
    : shown !== undefined && transcript !== undefined;

  const readyLanding =
    shown === undefined
      ? undefined
      : shown.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF
        ? PRODUCT_LANDING.CHIEF
        : PRODUCT_LANDING.OTHER;

  const readyRowsKept = chat ? chatHeld.standing === HELD_STANDING.KEPT : keptWindow;

  const readyFailed =
    shown === undefined
      ? shownFailed || shownSettled
      : chat
        ? chatHeld.standing === HELD_STANDING.NEVER_FAILED
        : held?.failed === true || transcript?.failure !== undefined;

  const reacting = useChatReact(id);

  const askLinks = useMemo(
    () => ({ repository: agent?.repository ?? null, openLink }),
    [agent?.repository, openLink],
  );

  const askDrawing = useChatAskDrawing({
    agentId: id,
    thread: undefined,
    pageAsks: chat ? chatPage?.asks : undefined,
    readerId,
    managerName: chatFaces?.managerName ?? "",
    links: askLinks,
    shown,
  });

  const pending = agent?.pendingApprovals;

  const waitingCalls = useMemo(
    () =>
      new Set(
        (pending ?? []).flatMap((ask) => (ask.subagentId === undefined ? [ask.toolUseId] : [])),
      ),
    [pending],
  );

  const writing = status !== undefined && agentAtWork(status);
  const running = writing ? (agent?.turnId ?? undefined) : undefined;
  const usageHold = useUsageHold(shown, transcript);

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

  const threadReasons = useChatThreadReasons(id, chatView);
  const managerThreads = useManagerThreads(chatView !== undefined);

  const inspectorRoot = useInspectorThread(id);
  const inspectorSummary = useOpenThreadSummary(id, inspectorRoot);

  const readerThreads = useMemo(
    () => ({
      agentId: id,
      live: managerThreads.standing === HELD_STANDING.LIVE,
      threads: managerThreads.page?.threads ?? [],
      open:
        inspectorRoot === undefined || inspectorSummary === undefined
          ? undefined
          : { root: inspectorRoot, summary: inspectorSummary },
    }),
    [id, managerThreads.standing, managerThreads.page, inspectorRoot, inspectorSummary],
  );

  const given = transcript?.word?.reactions;
  const messageReactions = useMemo(() => messageReactionsOf(given), [given]);

  const chatItems = useMemo(
    () =>
      chatView !== undefined && chatPage !== undefined
        ? managerChatItems(chatView, messages ?? [], {
            writing,
            usageHold,
            readerId,
            toggles,
            now: Date.now(),
            pullRequests,
            wholePart: whole.read,
            placeAddress,
            agentId: id,
            messageReactions,
            waitingCalls,
            askingThreads: askDrawing.askingThreads,
            sending: chatPage.sending,
            managerName: chatFaces?.managerName,
            readerName: chatFaces?.readerName,
            newAfter: chatMark.newAfter,
            newOverOwn: chatMark.newOverOwn,
            threadReasons,
            asks: askDrawing.asks,
            readerThreads,
            intro:
              shown !== undefined && chatPage.before === undefined
                ? { name: managerNames.nameOf(shown), chief: isChiefOfStaff(shown) }
                : undefined,
          })
        : undefined,
    [
      chatView,
      chatPage,
      messages,
      writing,
      usageHold,
      readerId,
      toggles,
      pullRequests,
      whole.read,
      placeAddress,
      id,
      messageReactions,
      waitingCalls,
      askDrawing.askingThreads,
      shown,
      managerNames,
      chatFaces,
      chatMark.newAfter,
      chatMark.newOverOwn,
      threadReasons,
      askDrawing.asks,
      readerThreads,
    ],
  );

  const fromStart = (transcript?.pages ?? 0) > 0 && transcript?.before === undefined;

  const subagents = transcript?.word?.subagents;
  const workerStarts = transcript?.word?.delegations;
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

  const transcriptRows = useMemo(
    () =>
      chat
        ? undefined
        : transcriptItems(withSending(messages ?? [], sending ?? [], heldFiles), {
            writing,
            usageHold,
            persistent:
              shown?.effort === PERSISTENT_EFFORT.EFFORT
                ? { startedAt: shown.runStartedAt }
                : undefined,
            readerId,
            toggles,
            now: Date.now(),
            pullRequests,
            wholePart: whole.read,
            origin,
            brief: fromStart ? shown?.brief : undefined,
            placeAddress,
            agentId: id,
            messageReactions,
            waitingCalls,
            askingThreads: askDrawing.askingThreads,
            workers,
            delegations,
            calls,
            memberName,
            gaps: transcript?.gaps,
          }),
    [
      chat,
      waitingCalls,
      askDrawing.askingThreads,
      messages,
      sending,
      writing,
      usageHold,
      shown?.effort,
      shown?.runStartedAt,
      readerId,
      toggles,
      pullRequests,
      whole.read,
      origin,
      fromStart,
      shown?.brief,
      placeAddress,
      id,
      messageReactions,
      workers,
      delegations,
      calls,
      memberName,
      transcript?.gaps,
    ],
  );

  const items = useKept(chatItems ?? transcriptRows ?? NONE_SHOWN, keptTranscript);

  const cuts = useMemo(() => openCuts(items), [items]);
  useEffect(() => whole.ask(cuts), [whole, cuts]);

  const usagePause = useMemo(() => standsUsagePause(items), [items]);
  const senders = useMemo(() => sentByAgentIds(items), [items]);
  const resetCredit = useResetCredit(transcript?.word?.payerSubscriptionId, usagePause);

  const inUse = useMemo(
    () =>
      messages === undefined
        ? undefined
        : appsInUse(messages, status !== undefined && agentAtWork(status)),
    [messages, status],
  );

  const near = useMemo(() => rowsNear(items, rowsShown, MEDIA_REACH), [items, rowsShown]);
  const dockIds = useMemo(() => appsDockMediaIds(inUse), [inUse]);

  const transcriptMedia = useTranscriptMedia({ agentId: id, address, items, near });

  const sentFiles = useSentFiles(useMemo(() => shownFiles(items), [items]));

  const drawn = useKept(
    useMemo(() => drawnCallIds(items), [items]),
    keptMembers,
  );

  const approvals = useAgentApprovals(agent, id, drawn);
  const waitingWords = approvals.waiting?.words;
  const rows = useMemo(() => withWaitingLine(items, waitingWords), [items, waitingWords]);
  const [reveal, setReveal] = useState<TranscriptReveal | undefined>(undefined);
  const waitingCall = approvals.waiting?.callId;

  const showWaiting =
    waitingCall === undefined
      ? undefined
      : () => setReveal((was) => ({ callId: waitingCall, serial: (was?.serial ?? 0) + 1 }));

  const editMessage = useRef<AgentComposer["editMessage"] | undefined>(undefined);
  const undeliveredActs = useRef<UndeliveredActs | undefined>(undefined);

  const chatSending = heldPage?.sending;

  const ownSending = useMemo(
    () =>
      new Set(
        chat
          ? (chatSending ?? []).map((line) => line.clientKey)
          : (sending ?? []).map((line) => line.id),
      ),
    [chat, chatSending, sending],
  );

  const messageLink = useMessageLink(id, shown?.workspaceId, ownSending);
  const refusedAgent = useKept<RefusedAgent | undefined>(agent, keptRefusedAgent);

  const [composerFor, setComposerFor] = useState<ComposerConversation | undefined>(() =>
    shownSettled ? { agentId: id, chat } : undefined,
  );

  const heldHere = composerFor?.agentId === id && composerFor.chat === chat;
  const composerStands = !readOnly && (heldHere || shownSettled);

  if (composerStands && !heldHere) setComposerFor({ agentId: id, chat });

  const undelivered = useCallback(
    (lineId: string): UndeliveredLine | undefined => {
      if (chat) {
        const sent = chatSending?.find((each) => each.clientKey === lineId);

        return sent?.refused === undefined
          ? undefined
          : undeliveredLine({
              lineId,
              why: messageRefusalWords(sent.refused, refusedAgent, readerId),
              whole: true,
              composerStands,
              acts: undeliveredActs,
            });
      }

      const line = sending?.find((each) => each.id === lineId);

      if (line?.refused === undefined) return undefined;
      const whole = undeliveredWhole(line);

      return undeliveredLine({
        lineId,
        why: whole
          ? messageRefusalWords(line.refused, refusedAgent, readerId)
          : UNDELIVERED_FILES_LOST,
        whole,
        composerStands,
        acts: undeliveredActs,
      });
    },
    [chat, chatSending, sending, refusedAgent, readerId, composerStands],
  );

  const chatWaiting = useWaitingSend(chatSending, clientKeyOf);
  const lineWaiting = useWaitingSend(sending, lineIdOf);

  const composer = useMemo(
    () => ({
      editMessage: (line: Parameters<AgentComposer["editMessage"]>[0]) =>
        editMessage.current?.(line),
    }),
    [],
  );

  const transcriptOlder = useOlderPages(id, chat ? undefined : transcript?.before);
  const older = chat ? chatWindow.older : transcriptOlder;
  const transcriptGaps = useTranscriptGaps(id);
  const transcriptRetry = useTranscriptRetry(id);
  const chatRetry = useManagerChatRetry(id);
  const retry = chat ? chatRetry : transcriptRetry;
  const dockFiles = useAgentPictureFiles(id, dockIds);
  const markOf = useChipMarkOf();

  const computerApps = useKept(
    useMemo(() => (messages === undefined ? undefined : computerAppsOf(messages)), [messages]),
    keptAppsHeld,
  );

  const keptMarks = useMemo(
    () =>
      computerApps === undefined
        ? markOf
        : withKeptAppIcons(markOf, computerApps, transcriptMedia.pictureRef),
    [markOf, computerApps, transcriptMedia.pictureRef],
  );

  const failed = chat
    ? chatHeld.standing === HELD_STANDING.NEVER_FAILED
    : held?.failed === true || transcript?.failure !== undefined;

  const read = chat ? chatPage !== undefined : messages !== undefined;

  const barWords =
    shown === undefined ? (transcript?.word?.title ?? brief ?? "") : managerNames.nameOf(shown);

  const title =
    cardTitle(barWords, useTitleLinkNames(barWords)) || (composerStands ? UNLISTED_AGENT : "");

  const writers = useTranscriptWriters({ workspaceId: shown?.workspaceId, senders });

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

  const statusWords =
    usageHold !== undefined
      ? usageHoldWords(usageHold.agent, usageHold.hold, Date.now())
      : status === undefined
        ? undefined
        : agentStateWords(status);

  useAnnounced(statusWords);

  const actions = useAgentActions(id, address);
  const transcriptCopy = useTranscriptCopy(id, title, shown?.brief);

  const copyTranscript = (way: TranscriptCopy) => {
    actions.clearNote();
    transcriptCopy.copy(way);
  };

  const runGroups = useAgentRun(settled ? id : undefined);
  useWarmAgent(settled ? id : undefined);

  const askRename = () =>
    askForName({
      title: RENAME_WORDS.TITLE,
      act: RENAME_WORDS.ACT,
      name: actions.title,
      onName: actions.rename,
    });

  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState<StopAgentsWords>();

  const leave = () => {
    if (!navigation.isFocused()) return;

    if (router.canDismiss()) router.back();
    else if (onLeaveRoot !== undefined) onLeaveRoot();
    else router.replace(IOS_AGENTS_ROUTE);
  };

  const composerAgent = agent ?? (chat ? shown : undefined);
  const box = useAgentBox(id, composerAgent);

  const note = useNewestNote([actions.note, transcriptCopy.note, ...box.notes]);

  const copiable = held !== undefined;
  const taskId = shown?.taskId ?? undefined;
  const taskStatus = useTaskRow(taskId)?.status;
  const chipPullRequests = useChipPullRequests(taskId);

  const openTask =
    taskId === undefined
      ? undefined
      : () => router.push(onTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId })));

  const overviewShown = shown !== undefined && chat && views === undefined;

  const openSettings = useOpenManagerSettings();
  const openUsage = useOpenManagerUsage();
  const usage = useAgentUsage(id, chat ? agent : undefined);

  const openOverview = overviewShown
    ? () =>
        router.push({
          pathname: onOwnTab("/agents/[id]/overview"),
          params: { id, workspace: shown.workspaceId },
        })
    : undefined;

  const copyable = address !== undefined || copiable;
  const talk = useAgentTalk(id, shown?.taskId, teammateStarter(shown?.startedBy, readerId));
  const blank = shown?.brief === AGENT_BRIEF.BLANK && origin === undefined;
  const callStands = (calls?.length ?? 0) > 0;
  const emptyLine = blank ? blankAgentLine(callStands, talk.stage) : TRANSCRIPT_WORDS.EMPTY;

  const chatMessages = useKept(
    useMemo(
      () => (chat ? new Set((heldPage?.messages ?? []).map((message) => message.id)) : undefined),
      [chat, heldPage?.messages],
    ),
    keptMembersHeld,
  );

  const resolveOf = useChatMessageResolve(chat ? id : undefined);

  const rawText = useChatRawText({
    agentId: id,
    messages: chatPage?.messages,
    asks: askDrawing.asks,
  });

  const messageActs = useMessageActs({
    agentId: id,
    agent: shown,
    transcript,
    readerId,
    composer,
    calling: talk.stage !== undefined,
    chatMessages,
    markUnread: chatMark.markUnread,
    resolveOf,
    rawOf: rawText.rawOf,
  });

  const reminders = useChatReminders({ agentId: id, chatMessages });
  const editHistory = useChatEditHistory(id);

  const askArchive = () => {
    setArchiving(false);
    void actions.archiveAsk.ask(id).then((stands) => {
      if (stands) setArchiving(true);
    });
  };

  const openPage = (item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.PAGE }>) => {
    router.push({
      pathname: onOwnTab("/agents/[id]/page"),
      params: { id, page: item.page, version: String(item.version), title: item.title },
    });
  };

  const openThread = (threadId: string) =>
    router.push(
      onOwnTab(heldRoute(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: threadId }))),
    );

  const openChatThread = useOpenChatThread(id);
  const draftedThreads = useDraftedThreads(id);
  useChatThreadPanel(id);

  const openWorker = ({ callId }: { readonly callId: string }) =>
    router.push({
      pathname: onOwnTab("/agents/[id]/worker/[call]"),
      params: { id, call: callId },
    });

  const [landed, setLanded] = useState<string | undefined>(undefined);
  const landingAt = message === undefined ? undefined : `${message} ${landingNamed ?? ""}`;
  const seeking = chat && message !== undefined && landed !== landingAt;
  const heldThreads = managerThreads.page?.threads;

  const unplaced =
    seeking &&
    chatView !== undefined &&
    chatMessageLanding(chatView, message, (each) => threadRootOf(heldThreads, id, each)).kind ===
      CHAT_LANDING.UNREAD;

  const soughtHeld = useManagerChatThread(id, unplaced ? message : undefined);
  const sought = unplaced ? heldValue(soughtHeld) : undefined;
  const soughtRoot = rootOfThreadRead(sought);
  const soughtGone = sought !== undefined && soughtRoot === undefined;

  const seeksInChat =
    !unplaced || soughtRoot === message || soughtHeld.standing === HELD_STANDING.NEVER_FAILED;

  const rootOf = useCallback(
    (each: string) =>
      threadRootOf(heldThreads, id, each) ??
      (each === message && soughtRoot !== message ? soughtRoot : undefined),
    [heldThreads, id, message, soughtRoot],
  );

  usePushTargetReady(readOnly ? undefined : iosAgentRoute(id), readyShown && !seeking);

  const landedOn = useRef<string | undefined>(undefined);

  const landing =
    chatView === undefined || !seeking ? undefined : chatMessageLanding(chatView, message, rootOf);

  const landingKind = landing?.kind;
  const landingThread = landing?.kind === CHAT_LANDING.THREAD ? landing.root : undefined;

  useFocusEffect(
    useCallback(() => {
      if (message === undefined || landedOn.current === landingAt || landingThread === undefined) {
        return;
      }

      landedOn.current = landingAt;
      setLanded(landingAt);

      const thread = {
        pathname: onOwnTab("/agents/[id]/thread/[root]"),
        params: { id, root: landingThread, message },
      };

      movePushOpen(iosAgentRoute(id), iosChatThreadRoute(id, landingThread));

      if (landingNamed === undefined) router.replace(thread);
      else router.push(thread);
    }, [message, landingAt, landingNamed, landingThread, router, onOwnTab, id]),
  );

  useEffect(() => {
    if (message === undefined) {
      landedOn.current = undefined;
      setLanded(undefined);

      return;
    }

    if (landedOn.current === landingAt || shown === undefined) return;

    const land = () => {
      landedOn.current = landingAt;
      setLanded(landingAt);
      setReveal((was) => ({ messageId: message, serial: (was?.serial ?? 0) + 1 }));
    };

    if (landingKind === CHAT_LANDING.CHAT) {
      land();

      return;
    }

    if (landingKind === CHAT_LANDING.THREAD) return;

    const held = items.some((item) => item.place.message === message || item.place.row === message);

    if (!chat && held) {
      land();

      return;
    }

    if (soughtGone) {
      landedOn.current = landingAt;
      setLanded(landingAt);

      return;
    }

    if (seeksInChat && older !== undefined && !older.reading && !older.failed) older.onRead();
  }, [message, landingAt, shown, chat, landingKind, items, older, soughtGone, seeksInChat]);

  const openPullRequest = (url: string, from?: ProductOpenedFrom) =>
    openPullRequestOf({ url, workspaceId, agentId: id, from });

  const archived = shown?.archivedAt !== undefined && !actions.broughtBack;

  const continueAgent = () =>
    router.push({
      pathname: onOwnTab(IOS_NEW_AGENT_ROUTE),
      params: { task: taskId, continueOf: id },
    });

  const pullRequestActs = useCallback(
    (item: { readonly url: string }) => {
      const key = keyOf(item.url);

      return key === undefined || cardMergeOf(offers(key)) === undefined
        ? []
        : [{ label: MERGE_WORD, onPress: () => setMerging(key) }];
    },
    [keyOf, offers],
  );

  const endLine = useAgentEndLine({
    agentId: id,
    agent: shown,
    status,
    readerId,
    hostLost: transcript?.word?.hostLost,
    hostAsleep: transcript?.word?.hostAsleep,
    taskId,
    offersPress: !archived && !readOnly,
    loaded: (transcript?.pages ?? 0) > 0,
    onContinue: continueAgent,
    onOpenKeys: () => openAppSettings(SETTINGS_ROUTE.PLANS_AND_KEYS),
  });

  const endRows = useMemo(() => withEndLine(rows, endLine.end), [rows, endLine.end]);

  const agentHarness = agent === undefined ? undefined : providerOf(agent.model);

  const pictureOrigin = useMemo(
    () => ({
      mark: agentTitleMark({
        face: shown?.face,
        harness: agentHarness,
        working: false,
        fallbackAgent: true,
      }),
    }),
    [shown?.face, agentHarness],
  );

  const threadsLine = useAgentThreadsLine(id, chat);

  const openAgentInbox = () => {
    notePick(PRODUCT_OPENED_FROM.DOCK_INBOX);
    router.push(
      chat
        ? { pathname: onOwnTab(IOS_CATCH_UP_ROUTE), params: { agent: id } }
        : { pathname: onOwnTab("/agents/[id]/inbox"), params: { id } },
    );
  };

  const composerBar = !composerStands ? (
    <LatestFoot />
  ) : (
    <LinkWorkspace id={shown?.workspaceId}>
      <AgentComposerArea
        id={id}
        apps={
          inUse === undefined
            ? undefined
            : { inUse, source: (pictureId) => dockFiles.get(pictureId), mark: pictureOrigin.mark }
        }
        pullRequest={pullRequests[0]}
        onOpenPullRequest={(url) => openPullRequest(url, PRODUCT_OPENED_FROM.DOCK_PULL_REQUEST)}
        agent={composerAgent}
        transcript={transcript}
        status={status}
        messageSent={approvals.messageSent}
        editMessage={editMessage}
        undeliveredActs={undeliveredActs}
        approvals={approvals}
        onShowWaiting={showWaiting}
        threads={
          chat || threadsLine === undefined
            ? undefined
            : { line: threadsLine, onOpenInbox: openAgentInbox }
        }
        note={note}
        onTalk={talk.onTalk}
        trailing={box.trailing}
        openModels={box.openModels}
        modelsShown={box.modelsShown}
        archived={archived}
        onUnarchive={shown?.archivedAt === undefined ? undefined : actions.unarchive}
        firstAsk={
          chat
            ? managerAsk(shown === undefined ? "your Manager" : managerNames.nameOf(shown))
            : undefined
        }
      />
    </LinkWorkspace>
  );

  const transcriptView = (
    <LinkWorkspace id={shown?.workspaceId}>
      <PicturesProvider owner={PICTURE_OWNER.AGENT} ownerId={id} kind={PRODUCT_PICTURE_KIND.AGENT}>
        <ChipPullRequestsProvider pullRequestOf={chipPullRequests}>
          <ChipMarkProvider markOf={keptMarks}>
            <AgentTranscript
              items={endRows}
              bar={barRoom}
              onRowsShown={showRows}
              onDrawn={transcriptDrawn}
              reveal={reveal}
              head={agentOriginHead}
              empty={{
                title: failed
                  ? TRANSCRIPT_WORDS.FAILED
                  : read
                    ? emptyLine
                    : TRANSCRIPT_WORDS.READING,
                symbol: failed ? GLYPH.FAILED : GLYPH.COMMENT,
                loading: !failed && !read,
                readFailed: failed,
                action: failed
                  ? { label: TRANSCRIPT_WORDS.RETRY, look: BUTTON_LOOK.BORDERED, onPress: retry }
                  : undefined,
              }}
              older={older}
              gaps={transcriptGaps}
              sending={ownSending}
              heldCall={readOnly ? undefined : approvals.heldCall}
              repository={agent?.repository}
              onOpenLink={openLink}
              onToggle={(item) => setToggles((held) => toggledAt(held, item))}
              onOpenPage={openPage}
              mediaSource={transcriptMedia.mediaSource}
              fileSource={sentFiles.source}
              onRetryFile={sentFiles.retry}
              onRetryMedia={transcriptMedia.onRetryMedia}
              onOpenElsewhere={transcriptMedia.onOpenElsewhere}
              onOpenAddress={openInSafari}
              agentId={id}
              messageLink={messageLink}
              messageMore={readOnly ? undefined : messageActs.more}
              messageGroups={reminders.groups}
              messageReminded={reminders.reminded}
              messageMade={chat ? messageMade : undefined}
              workspaceStepOf={chat ? workspaceStepOf : undefined}
              look={chat ? TRANSCRIPT_LOOK.CHANNEL : TRANSCRIPT_LOOK.BUBBLES}
              channel={chatFaces?.faces}
              writers={chat ? undefined : writers}
              onOpenChatThread={chat ? openChatThread : undefined}
              openChatThread={chat ? inspectorRoot : undefined}
              draftedThreads={chat ? draftedThreads : undefined}
              onReact={chat ? reacting.react : undefined}
              onOpenEditHistory={chat ? editHistory.open : undefined}
              chatAsk={chat ? askDrawing.chatAsk : undefined}
              chatAskMedia={chat ? askDrawing.chatAskMedia : undefined}
              setupResult={drawSetupResult}
              chatAskWaiting={chat ? askDrawing.chatAskWaiting : undefined}
              chatAskOptions={chat ? askDrawing.chatAskOptions : undefined}
              threadAsk={readOnly ? undefined : askDrawing.threadAsk}
              threadAskOptions={readOnly ? undefined : askDrawing.threadAskOptions}
              onOpenWorker={chat ? undefined : openWorker}
              onOpenThread={openThread}
              onEndPress={endLine.onPress}
              onEditInstructions={
                chat && shown !== undefined
                  ? () => openSettings(shown, MANAGER_SETTINGS_FOCUS.INSTRUCTIONS)
                  : undefined
              }
              undelivered={undelivered}
              waiting={chat ? chatWaiting : lineWaiting}
              onOpenPullRequest={(item) => openPullRequest(item.url)}
              pullRequestActs={readOnly ? undefined : pullRequestActs}
              usageLimitReset={readOnly ? undefined : resetCredit.reset}
            />
          </ChipMarkProvider>
        </ChipPullRequestsProvider>
      </PicturesProvider>
    </LinkWorkspace>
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
      {talk.switching.presented ? <ConfirmAsk destructive {...talk.switching} /> : null}
      {messageActs.reverting.presented ? (
        <ConfirmAsk destructive {...messageActs.reverting} />
      ) : null}
      {reminders.sheet}
      {editHistory.sheet}
      {rawText.sheet}
      {archiving ? (
        <ConfirmAsk
          title={actions.archiveAsk.question.title}
          message={actions.archiveAsk.question.message}
          act={actions.archiveAsk.question.act}
          presented
          onAct={() => {
            setArchiving(false);
            actions.archiveAsk.answered(
              () => actions.archive(leave),
              () => setArchiving(true),
            );
          }}
          onDismiss={() => setArchiving(false)}
        />
      ) : null}
      {deleting !== undefined ? (
        <ConfirmAsk
          title={deleting.title}
          message={deleting.body}
          act={deleting.verb}
          destructive
          presented
          onAct={() => {
            setDeleting(undefined);
            actions.remove(leave);
          }}
          onDismiss={() => setDeleting(undefined)}
        />
      ) : null}
    </>
  );

  const openPins = () => {
    if (views !== undefined) {
      views.choose(MANAGER_VIEW.CHAT_PINS);

      return;
    }

    router.push({ pathname: onOwnTab("/agents/[id]/pinned"), params: { id } });
  };

  const openTranscript = () => {
    if (views !== undefined) {
      views.choose(MANAGER_VIEW.TRANSCRIPT);

      return;
    }

    router.push({ pathname: onOwnTab("/agents/[id]/transcript"), params: { id } });
  };

  const openManagerOverview =
    shown !== undefined && chat
      ? () => {
          if (views !== undefined) {
            views.choose(MANAGER_VIEW.OVERVIEW);

            return;
          }

          openOverview?.();
        }
      : undefined;

  const workerItems = useMemo(
    () =>
      items.filter(
        (item): item is Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.WORKER }> =>
          item.kind === TRANSCRIPT_ITEM.WORKER && !item.native,
      ),
    [items],
  );

  const standing =
    status === undefined ? undefined : { status, stoppable: composerAgent?.stoppable };

  const managerStoppable = chat && standing !== undefined && offersStop(standing);

  const copyLinkItems =
    copyable && address !== undefined
      ? [{ label: MENU_WORDS.COPY_LINK, symbol: GLYPH.LINK, onPress: actions.copyLink }]
      : [];

  const copyTranscriptItems =
    copyable && copiable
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
            ],
          },
        ]
      : [];

  const runItems =
    agent !== undefined && runGroups.length > 0
      ? [
          {
            label: RUN_ACTION_WORDS.SUBMENU,
            symbol: GLYPH.RUN,
            choices: [],
            actions: runGroups.flatMap(({ label, actions: offered }) =>
              label === undefined ? offered.map(runMenuAction) : [],
            ),
            groups: runGroups.flatMap(({ label, actions: offered }) =>
              label === undefined ? [] : [{ title: label, items: offered.map(runMenuAction) }],
            ),
          },
        ]
      : [];

  const askDelete = () => void actions.deleteQuestion(title).then(setDeleting);

  const managerGroups = (): readonly BarMenuGroup[] => {
    if (agent === undefined) return [{ items: copyLinkItems }];

    return managerBarGroups({
      agent,
      archived,
      pinned: actions.pinned,
      onSettings: () => openSettings(agent),
      onPin: actions.pin,
      onUsage: usage === undefined ? undefined : () => openUsage(agent),
      onCopyLink: address === undefined ? undefined : actions.copyLink,
      onStop: managerStoppable ? actions.stop : undefined,
      onArchive: askArchive,
      onUnarchive: () => void actions.unarchive(),
      onDelete: askDelete,
    });
  };

  const agentGroups = (): readonly BarMenuGroup[] => [
    {
      items: [
        ...(agent === undefined
          ? []
          : [{ label: MENU_WORDS.RENAME, symbol: GLYPH.RENAME, onPress: askRename }]),
        ...(box.openModels === undefined
          ? []
          : [
              {
                label: MENU_WORDS.MODEL,
                ...(box.modelHarness === undefined
                  ? { symbol: GLYPH.MODELS }
                  : { mark: { kind: CHOICE_MARK.HARNESS, provider: box.modelHarness } }),
                detail: box.modelLabel,
                onPress: box.openModels,
              },
            ]),
        ...box.submenus,
      ],
    },
    {
      items: [
        ...(agent === undefined
          ? []
          : [
              {
                label: actions.pinned ? MENU_WORDS.UNPIN : MENU_WORDS.PIN,
                symbol: actions.pinned ? GLYPH.UNPIN : GLYPH.PIN,
                onPress: actions.pin,
              },
            ]),
        ...copyLinkItems,
        ...copyTranscriptItems,
      ],
    },
    {
      items: [
        ...runItems,
        ...(endLine.continueLabel === undefined
          ? []
          : [{ label: endLine.continueLabel, symbol: GLYPH.CONTINUE, onPress: continueAgent }]),
      ],
    },
    {
      items:
        agent === undefined
          ? []
          : [
              archived
                ? {
                    label: MENU_WORDS.UNARCHIVE,
                    symbol: GLYPH.UNARCHIVE,
                    onPress: actions.unarchive,
                  }
                : { label: MENU_WORDS.ARCHIVE, symbol: GLYPH.ARCHIVE, onPress: askArchive },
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
                onPress: askDelete,
              },
            ],
    },
  ];

  const titleMenu = useSteady(
    menuOfGroups(title || MENU_WORDS.MORE, GLYPH.MORE, chat ? managerGroups() : agentGroups()),
  );

  const drawerGroups = [
    {
      items: [
        ...(openManagerOverview === undefined
          ? []
          : [{ label: MENU_WORDS.OVERVIEW, symbol: GLYPH.LIST, onPress: openManagerOverview }]),
        ...(chat || threadsLine !== undefined
          ? [
              {
                label: MENU_WORDS.INBOX,
                symbol: GLYPH.INBOX,
                detail:
                  threadsLine !== undefined && threadsLine.waiting > 0
                    ? `${threadsLine.waiting} waiting`
                    : threadsLine?.words,
                onPress: openAgentInbox,
              },
            ]
          : []),
        ...(pinned === 0
          ? []
          : [
              {
                label: MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS],
                symbol: GLYPH.PIN,
                detail: String(pinned),
                onPress: openPins,
              },
            ]),
        ...(chat && developer
          ? [
              {
                label: MANAGER_VIEW_WORDS[MANAGER_VIEW.TRANSCRIPT],
                symbol: GLYPH.TERMINAL,
                onPress: openTranscript,
              },
            ]
          : []),
        ...(openTask === undefined
          ? []
          : [{ label: PATH_OPENS.TASK, ...taskLead(taskStatus), onPress: openTask }]),
      ],
    },
    {
      items: [
        ...(box.ports === undefined
          ? []
          : [
              {
                label: AGENT_PORTS_WORDS.PORTS,
                symbol: GLYPH.PLUG,
                detail:
                  box.ports.shared === undefined
                    ? undefined
                    : `${AGENT_PORTS_WORDS.SHARING} ${box.ports.shared}`,
                onPress: box.ports.onOpen,
              },
            ]),
        ...(chat ? [...runItems, ...box.submenus] : []),
      ],
    },
    { items: chat ? copyTranscriptItems : [] },
    {
      title: MENU_WORDS.PULL_REQUESTS,
      items: pullRequests.map((pullRequest) => ({
        label: `#${pullRequest.number} ${pullRequest.title}`,
        symbol: PULL_REQUEST_LOOK[pullRequestMarkState(pullRequest)].symbol,
        detail: pullRequestMarkLabel(pullRequest),
        onPress: () => openPullRequest(pullRequest.url),
      })),
    },
    {
      title: MENU_WORDS.SUB_AGENTS,
      items: workerItems.map((worker) => ({
        label: worker.job,
        symbol: GLYPH.AGENT,
        detail: worker.pair,
        onPress: () => openWorker({ callId: worker.callId }),
      })),
    },
  ];

  const drawerMenu = useSteady(menuOfGroups(MENU_WORDS.DETAILS, GLYPH.DRAWER, drawerGroups));

  const titleFace = useSteady<StackTitleFace>({
    face: shown?.face,
    harness: agent === undefined ? undefined : providerOf(agent.model),
    working:
      status !== undefined &&
      usageHold === undefined &&
      agentGlyphState(status) === GLYPH_STATE.WORKING,
    lock: shown === undefined ? undefined : managerLockWords(shown),
  });

  const barOptions = useMemo(
    () => ({
      title,
      headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
      headerTitle: () => (
        <StackTitleMenu title={title} menu={titleMenu} face={titleFace} testId={TITLE_MENU_ID} />
      ),
      unstable_headerRightItems: () => agentBarItems({ drawer: drawerMenu }),
    }),
    [title, colors, titleMenu, titleFace, drawerMenu],
  );

  return (
    <>
      <AppReadyCount
        shown={readyShown}
        landing={readyLanding}
        rowsKept={readyRowsKept}
        failed={readyFailed}
      />
      {readOnly ? (
        <AgentFeedBar
          agentId={id}
          words={MANAGER_VIEW_WORDS[MANAGER_VIEW.TRANSCRIPT]}
          views={views}
        />
      ) : (
        <Stack.Screen options={barOptions} />
      )}
      {photo === undefined ? null : <ManagerChatPhoto agentId={id} photo={photo} />}
      <GlassDock bar={composerBar}>
        <PictureOriginProvider origin={pictureOrigin}>
          <OverChatBackground over={photo !== undefined}>{transcriptView}</OverChatBackground>
        </PictureOriginProvider>
      </GlassDock>
      {asks}
    </>
  );
});

export function AgentPageScreen() {
  const {
    id = "",
    page = "",
    version = "",
    title = "",
    ask = "",
    section = "",
  } = useLocalSearchParams<{
    id: string;
    page: string;
    version: string;
    title: string;
    ask: string;
    section: string;
  }>();

  return (
    <AgentPage
      agentId={id}
      pageId={page}
      version={openedVersion(version)}
      title={title}
      chosenAsk={ask === "" ? undefined : ask}
      section={section === "" ? undefined : section}
    />
  );
}

function pageHomeOf(agentId: string, taskId: string | undefined): PagePlace {
  return taskId === undefined ? { agentId } : { taskId };
}

function AgentPage({
  agentId,
  pageId,
  version,
  title,
  chosenAsk,
  section,
}: {
  readonly agentId: string;
  readonly pageId: string;
  readonly version: number | undefined;
  readonly title: string;
  readonly chosenAsk?: string | undefined;
  readonly section?: string | undefined;
}) {
  const { agent, settled, failed, retry } = useShownAgentRead(agentId);
  const taskId = agent?.taskId ?? undefined;
  const known = agent !== undefined;

  const place = useMemo(
    () => (known ? pageHomeOf(agentId, taskId) : undefined),
    [known, agentId, taskId],
  );

  const lost = (settled || failed) && place === undefined;

  return (
    <PageScreen
      workspaceId={agent?.workspaceId}
      place={place}
      pageId={pageId}
      version={version}
      title={title}
      chosenAsk={chosenAsk}
      section={section}
      lost={lost}
      seekAgain={retry}
    />
  );
}

const PORT_ACT_SYMBOL = {
  [PORT_ACT.SHARE]: GLYPH.LINK,
  [PORT_ACT.OPEN_LINK]: GLYPH.LINK,
  [PORT_ACT.COPY_LINK]: GLYPH.COPY,
  [PORT_ACT.STOP_SHARING]: GLYPH.UNLINK,
} as const satisfies Record<PortAct, Glyph>;

const PORT_ACT_WORDS = {
  [PORT_ACT.SHARE]: AGENT_PORTS_WORDS.SHARE,
  [PORT_ACT.OPEN_LINK]: AGENT_PORTS_WORDS.OPEN_LINK,
  [PORT_ACT.COPY_LINK]: AGENT_PORTS_WORDS.COPY_LINK,
  [PORT_ACT.STOP_SHARING]: AGENT_PORTS_WORDS.STOP_SHARING,
} as const satisfies Record<PortAct, string>;

const PORTS_WORDS = { DONE: "Done" } as const;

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
