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
import { agentGlyphState, agentStateWords, GLYPH_STATE } from "@repo/features/glyph-state";
import { UNDELIVERED_FILES_LOST } from "@repo/features/inbox-undelivered";
import {
  IOS_AGENTS_ROUTE,
  IOS_NEW_AGENT_ROUTE,
  iosAppRouteOf,
  iosRepositoryPullRequestRoute,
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
import { managerAsk, managerGreeting } from "@repo/features/manager-greeting";
import {
  MANAGER_VIEW,
  type ManagerView,
  managerViewOnInbox,
} from "@repo/features/manager-overview-model";
import { agentName, providerOf } from "@repo/features/model-label";
import { PERSISTENT_EFFORT } from "@repo/features/models-wire";
import { ORIGIN_ROOT } from "@repo/features/origin-trail-model";
import type { PagePlace } from "@repo/features/page-wire";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { cardTitle } from "@repo/features/plain-words";
import {
  MERGE_ACTION,
  MERGE_PRESS_WORDS,
  MERGE_WORDS,
  mergeActionFor,
  pullRequestMarkLabel,
  pullRequestMarkState,
} from "@repo/features/pull-request-model";
import { PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { RUN_ACTION_WORDS, runActionMenuLabel } from "@repo/features/run-actions-model";
import { SEARCH_FOUND_KIND } from "@repo/features/search-found-model";
import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { TRANSCRIPT_COPY, type TranscriptCopy } from "@repo/features/transcript-copy";
import { blankAgentLine } from "@repo/features/voice-call-words";
import { PATH_OPENS } from "@repo/features/words";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import {
  selectExperiment,
  selectInboxReader,
  selectWorkspaces,
  shareAppState,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue, standingHolds } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  AgentTranscript,
  ARCHIVED_SEND_LABEL,
  agentTitleMark,
  askForName,
  BAR_MENU_GROUP_LAYOUT,
  BAR_TITLE,
  type BarMenu,
  BUTTON_LOOK,
  CallCardRow,
  CHOICE_MARK,
  ChipMarkProvider,
  ChipPullRequestsProvider,
  COMPOSER_CALL,
  Composer,
  type ComposerCall,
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
  openCuts,
  PictureOriginProvider,
  PlaceholderScope,
  PULL_REQUEST_LOOK,
  rowsNear,
  runActionLead,
  Screen,
  SettingsForm,
  type StackTitleFace,
  StackTitleMenu,
  sentByAgentIds,
  shownFiles,
  shownMediaIds,
  shownPictureIds,
  shownRecordingIds,
  standsUsagePause,
  TRANSCRIPT_ITEM,
  TRANSCRIPT_LOOK,
  TRY_AGAIN_WORDS,
  type TranscriptItem,
  type TranscriptReveal,
  type TranscriptToggles,
  type TurnFiles,
  taskLead,
  toggledAt,
  transcriptItems,
  transcriptOriginOf,
  type UndeliveredLine,
  useAnnounced,
  useChipMarkOf,
  useColors,
  useKept,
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
  useIsFocused,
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
import { useAgentBox } from "../agents/agent-box.js";
import {
  type AgentThreadsDock,
  type AppsDock,
  appsDockMediaIds,
  useAgentDock,
} from "../agents/agent-dock.js";
import { useDraftedThreads } from "../agents/composer-drafts.js";
import { CHANGE_FACE, FaceSheet } from "../agents/face-ask.js";
import { useHandAgent } from "../agents/handed-agent.js";
import type { ManagerViews } from "../agents/manager-views.js";
import { useMessageLink } from "../agents/message-link.js";
import {
  useAgentBodyHeldAtFirst,
  useAgentMedia,
  useAgentPullRequests,
  useAgentTranscript,
  useChatGaps,
  useFollowedAgent,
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
import { RUN_PRESS, useAgentRun } from "../agents/use-agent-run.js";
import { useChatAskDrawing } from "../agents/use-chat-ask-drawing.js";
import { useChatEditHistory } from "../agents/use-chat-edit-history.js";
import { useChatReact } from "../agents/use-chat-react.js";
import { useChatReminders } from "../agents/use-chat-reminders.js";
import { useChatMessageResolve } from "../agents/use-chat-thread-ask.js";
import { useChatThreadReasons } from "../agents/use-chat-thread-reasons.js";
import { useChatWindow } from "../agents/use-chat-window.js";
import { useChatFaces, useManagerChatLooks } from "../agents/use-managers.js";
import { useMessageActs } from "../agents/use-message-acts.js";
import { useMessagesMade, useWorkspaceStepOf } from "../agents/use-messages-made.js";
import { usePlaceAddress } from "../agents/use-place-address.js";
import { useResetCredit } from "../agents/use-reset-credit.js";
import { useTranscriptCopy } from "../agents/use-transcript-copy.js";
import { rigChatCounts, rigChatDrawn, rigChatMounted } from "../rig-chat-load.js";
import { useTranscriptWriters } from "../agents/use-transcript-writers.js";
import { useWarmAgent } from "../agents/use-warm-agent.js";
import { AppReadyCount } from "../app-ready.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useTitleLinkNames } from "../inbox/preview-link-names.js";
import { drawSetupResult } from "../inbox/setup-cards.js";
import { useAgentThreadsLine } from "../inbox/use-agent-threads.js";
import { useHeldRoute } from "../inbox/use-held-route.js";
import { useAgentInboxStanding } from "../inbox/use-inbox-feed.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import { useMemberFaces } from "../member-pictures.js";
import { useNewestNote } from "../newest-note.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import {
  type PullRequestKey,
  usePullRequestsRead,
  usePullRequestWrites,
} from "../pull-requests/use-pull-request.js";
import { useAfterPushTransition } from "../push-stood.js";
import { rigAgentDrawn, useRigAgentLoad } from "../rig-agent-load.js";
import { rigBusyRender } from "../rig-busy-render.js";
import { notePick } from "../row-picks.js";
import { useNoteOpened } from "../search/recent-opened.js";
import { useSheetAtHalf } from "../sheet-stack.js";
import { useSplashKept } from "../splash.js";
import { barMenuItem } from "../stack-bar-menu.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useSurfaceOpenSpan } from "../surface-open-span.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useOnOwnTab, useOnTab } from "../tab-route.js";
import { useAgentRow, useHeldAgentOf, useTaskRow } from "../tasks/task-windows.js";
import { useChipPullRequests } from "../tasks/use-chip-pull-requests.js";
import { useTranscriptLinkStandings } from "../tasks/use-link-standings.js";
import { useAgentOriginTrail, useOriginMessage } from "../tasks/use-origin-trail.js";
import { useChatThreadPanel, useInspectorThread, useOpenChatThread } from "../thread-panel.js";
import { useBarRoom } from "../use-bar-room.js";
import { useDictation } from "../use-dictation.js";
import { PicturesProvider, useAgentPictureFiles, usePictures } from "../use-pictures.js";
import { useAgentTalk, useStandingCallCard } from "../voice-call.js";
import { answerEditHead } from "./inbox-ask.js";
import { AgentInboxList } from "./inbox-screens.js";
import { ManagerOverviewPage } from "./manager-screens.js";
import { openedVersion, PageScreen } from "./page-screens.js";
import { TURN_CHANGES_ROUTE } from "./turn-changes-screens.js";

const TRANSCRIPT_SURFACES = [SURFACE_KIND.TRANSCRIPT] as const;

const NO_SURFACES = [] as const;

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
  switched: false,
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
  CHANGES: "Changes",
  PULL_REQUESTS: "Pull requests",
  SUB_AGENTS: "Sub-agents",
  MODEL: "Model",
  COPY_LINK: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
  RENAME: "Rename",
  PIN: "Pin",
  UNPIN: "Unpin",
  STOP: "Stop",
  ARCHIVE: "Archive",
  UNARCHIVE: "Unarchive",
  DELETE: "Permanently delete",
  OVERVIEW: "Overview",
  SETTINGS: "Settings…",
} as const;

const COPY_TRANSCRIPT_WORDS = {
  COPY: "Copy transcript",
  CONCISE: "Concise",
  FULL: "Full",
} as const;

const ADD_WORDS = {
  TAKE_PHOTO_OR_VIDEO: "Take Photo or Video",
  PHOTO_LIBRARY: "Photo Library",
  CHOOSE_FILES: "Choose Files",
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

  return drawer === undefined ? [] : [barMenuItem(drawer)];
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
};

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
          drawer: FIRST_DRAWER,
        };

  return { title: cardTitle(words), unstable_headerRightItems: () => agentBarItems(look) };
}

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

function useAutomationAddress(
  automationId: string | undefined,
  workspaceId: string | undefined,
): string | undefined {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const step = linkWorkspaceStep(workspaceId, workspaces);

  if (step === undefined || automationId === undefined) return undefined;

  return linkOf({ kind: LINK_DESTINATION.AUTOMATION, automationId }, step);
}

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
  composer,
  approvals,
  onShowWaiting,
  addMenu,
  note,
  call,
  otherCall,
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
  readonly composer: AgentComposer;
  readonly approvals: Pick<AgentApprovals, "waiting" | "banner">;
  readonly onShowWaiting: (() => void) | undefined;
  readonly addMenu: ComposerMenu | undefined;
  readonly note: string | undefined;
  readonly call: ComposerCall | undefined;
  readonly otherCall: ReturnType<typeof useStandingCallCard>;
  readonly trailing: ReactNode;
  readonly dictation: ComposerDictation;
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
    otherCall === undefined && dock.held === undefined && !denies ? undefined : (
      <>
        {otherCall === undefined ? null : (
          <CallCardRow call={otherCall.card} onOpen={otherCall.open} />
        )}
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

  const props = {
    placeholder: firstAsk ?? composer.placeholder,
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
    stopping: composer.stopping,
    call: onUnarchive === undefined ? call : undefined,
    head,
    above: dock.above ?? undefined,
    saving: composer.saving,
    focusAsk: composer.focusAsk,
    pills: composer.pills,
  };

  return <Composer {...props} />;
}

const NONE_SHOWN: readonly TranscriptItem[] = [];

const SELECT_TURN_CHANGES = selectExperiment(EXPERIMENT.TURN_CHANGES);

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
  call,
  otherCall,
  trailing,
  openModels,
  onOpenInbox,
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
  readonly call: ComposerCall | undefined;
  readonly otherCall: ReturnType<typeof useStandingCallCard>;
  readonly trailing: ReactNode;
  readonly openModels: (() => void) | undefined;
  readonly onOpenInbox: (() => void) | undefined;
  readonly pullRequest: AgentPullRequest | undefined;
  readonly onOpenPullRequest: (url: string) => void;
  readonly apps: AppsDock | undefined;
  readonly archived: boolean;
  readonly onUnarchive: (() => Promise<boolean>) | undefined;
  readonly firstAsk: string | undefined;
}) {
  rigAgentDrawn("composer");
  const threadsLine = useAgentThreadsLine(id);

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

  rigBusyRender(composer.words !== "");
  const dictated = useDictation(composer.words, composer.onWords);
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
        addMenu={agentAddMenu(composer)}
        note={said}
        call={call}
        otherCall={otherCall}
        trailing={trailing}
        dictation={dictated.dictation}
        pullRequest={pullRequest}
        onOpenPullRequest={onOpenPullRequest}
        apps={apps}
        threads={
          threadsLine === undefined || onOpenInbox === undefined
            ? undefined
            : { line: threadsLine, onOpenInbox }
        }
        archived={archived}
        onUnarchive={onUnarchive}
        firstAsk={firstAsk}
      />
      <ConfirmAsk destructive {...composer.removing} />
      <ConfirmAsk destructive {...composer.sendingEdit} />
    </>
  );
}

function agentAddMenu(composer: AgentComposer): ComposerMenu | undefined {
  const actions = [
    ...(composer.attachCamera === undefined
      ? []
      : [
          {
            label: ADD_WORDS.TAKE_PHOTO_OR_VIDEO,
            symbol: GLYPH.CAMERA,
            onPress: composer.attachCamera,
          },
        ]),
    ...(composer.attach === undefined
      ? []
      : [
          {
            label: ADD_WORDS.PHOTO_LIBRARY,
            symbol: GLYPH.PHOTO_LIBRARY,
            onPress: composer.attach,
          },
        ]),
    ...(composer.attachFiles === undefined
      ? []
      : [
          {
            label: ADD_WORDS.CHOOSE_FILES,
            symbol: GLYPH.CHOOSE_FILES,
            onPress: composer.attachFiles,
          },
        ]),
  ];

  return actions.length === 0 ? undefined : { actions };
}

export function useAgentRouteBarReads(): AgentRouteBarReads {
  const agentOf = useHeldAgentOf();

  return useMemo(() => ({ agentOf }), [agentOf]);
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
  } = useLocalSearchParams<{
    id: string;
    brief?: string;
    message?: string;
  }>();

  return <AgentConversationPage id={id} brief={brief} message={message} />;
}

type AgentConversationPageProps = {
  readonly id: string;
  readonly brief?: string | undefined;
  readonly message?: string | undefined;
  readonly onLeaveRoot?: (() => void) | undefined;
};

function FocusedPlaceholderScope({
  surfaces,
  children,
}: {
  readonly surfaces: typeof TRANSCRIPT_SURFACES;
  readonly children: ReactNode;
}) {
  const focused = useIsFocused();

  return (
    <PlaceholderScope surfaces={focused ? surfaces : NO_SURFACES}>{children}</PlaceholderScope>
  );
}

export function AgentConversationPage({ id, message, ...opening }: AgentConversationPageProps) {
  const listed = useAgentRow(id || undefined);
  const manager = listed?.kind === AGENT_KIND.MANAGER;
  const body = useAgentBodyHeldAtFirst(id, listed && manager);
  useOpenDrawnCount(PRODUCT_SURFACE.AGENT, listed !== undefined, body);
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const [chosen, setView] = useState<ManagerView>(MANAGER_VIEW.MESSAGES);
  const [switched, setSwitched] = useState(false);
  const waiting = useAgentThreadsLine(id)?.waiting ?? 0;
  const inbox = useAgentInboxStanding(id);
  const view = managerViewOnInbox(chosen, inbox);

  if (view !== chosen) setView(view);

  const views = useMemo(
    (): ManagerViews | undefined =>
      regular && manager
        ? {
            view,
            waiting,
            inbox: inbox.holds,
            choose: (next) => {
              setSwitched(true);
              setView(next);
            },
          }
        : undefined,
    [regular, manager, view, waiting, inbox.holds],
  );

  if (views?.view === MANAGER_VIEW.INBOX) return <AgentInboxList id={id} views={views} />;

  if (views?.view === MANAGER_VIEW.OVERVIEW) return <ManagerOverviewPage id={id} views={views} />;

  return (
    <FocusedPlaceholderScope surfaces={TRANSCRIPT_SURFACES}>
      <AgentConversation
        id={id}
        {...opening}
        message={switched ? undefined : message}
        views={views}
      />
    </FocusedPlaceholderScope>
  );
}

const AgentConversation = memo(function AgentConversation({
  id,
  brief,
  message,
  views,
  onLeaveRoot,
}: Omit<AgentConversationPageProps, "message"> & {
  readonly message?: string | undefined;
  readonly views?: ManagerViews | undefined;
}) {
  rigAgentDrawn("page");
  useRigAgentLoad();
  const splashGo = useSplashKept();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const onTab = useOnTab();
  const heldRoute = useHeldRoute();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const colors = useColors();
  const barRoom = useBarRoom();
  const agent = useFollowedAgent(id);
  const settled = useAfterPushTransition();
  const { agent: shown, settled: shownSettled, failed: shownFailed } = useShownAgentRead(id);

  const surface =
    shown?.kind === AGENT_KIND.MANAGER ? PRODUCT_SURFACE.MANAGER : PRODUCT_SURFACE.AGENT;

  useSurfaceOpen(shown === undefined ? undefined : surface, id);

  const openLink = useOpenLink(shown?.workspaceId);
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
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const turnChanges = useQuery({ ...appStateQuery, select: SELECT_TURN_CHANGES }).data === true;

  const address = useAgentAddress(id, shown?.workspaceId, shown?.taskId ?? undefined);
  const [toggles, setToggles] = useState<TranscriptToggles>(NO_TOGGLES);
  const transcript = held?.rows;

  const timesTranscript = shown !== undefined && shown.kind !== AGENT_KIND.MANAGER;

  const surfaceOpenDrawn = useSurfaceOpenSpan(
    id,
    {
      heldSome: (transcript?.messages.length ?? 0) > 0 || (transcript?.pages ?? 0) > 0,
      heldNewest: transcript?.word?.caughtUp === true,
    },
    timesTranscript ? TRANSCRIPT_OPEN : undefined,
    timesTranscript
      ? { newest: transcript?.word?.caughtUp === true, rows: transcript?.messages.length ?? 0 }
      : undefined,
  );

  const transcriptDrawn = useCallback(() => {
    rigChatDrawn();
    splashGo();
    surfaceOpenDrawn();
  }, [splashGo, surfaceOpenDrawn]);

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

  const chat = shown?.kind === AGENT_KIND.MANAGER;
  const chatMade = useMessagesMade(settled && chat ? id : undefined);
  const workspaceStepOf = useWorkspaceStepOf();
  const agentOrigin = useAgentOriginTrail(chat ? undefined : id);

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

  const chatMark = useManagerChatLooks(shown);
  const chatFaces = useChatFaces(chat ? shown : undefined, readerId);
  const chatHeld = useManagerChat(id, chat);
  const heldPage = heldValue(chatHeld);
  const chatOlder = useOlderChatPages(id, chat ? heldPage?.before : undefined);
  const chatWindow = useChatWindow(id, heldPage, chatOlder, [message]);
  const chatPage = chatWindow.chat;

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
    readerId,
    managerName: chatFaces?.managerName ?? "",
    links: askLinks,
    workspaceId: shown?.workspaceId,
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
            chatGaps: chatPage.gaps,
            readerThreads,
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
            waitingCalls,
            askingThreads: askDrawing.askingThreads,
            workers,
            delegations,
            calls,
            memberName,
            gaps: transcript?.gaps,
            turnChanges,
          }),
    [
      chat,
      waitingCalls,
      askDrawing.askingThreads,
      messages,
      sending,
      writing,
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
      workers,
      delegations,
      calls,
      memberName,
      transcript?.gaps,
      turnChanges,
    ],
  );

  const items = useKept(chatItems ?? transcriptRows ?? NONE_SHOWN, shareAppState);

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
  const pictureIds = useMemo(() => shownPictureIds(near), [near]);
  const dockIds = useMemo(() => appsDockMediaIds(inUse), [inUse]);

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

  const undelivered = useCallback(
    (lineId: string): UndeliveredLine | undefined => {
      if (chat) {
        const sent = chatSending?.find((each) => each.clientKey === lineId);

        return sent?.refused === undefined
          ? undefined
          : {
              why: messageRefusalWords(sent.refused, refusedAgent, readerId),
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
        why: whole
          ? messageRefusalWords(line.refused, refusedAgent, readerId)
          : UNDELIVERED_FILES_LOST,
        newThread: false,
        onRetry: whole ? () => undeliveredActs.current?.retry(lineId) : undefined,
        onEdit: () => undeliveredActs.current?.edit(lineId),
        onDelete: () => undeliveredActs.current?.drop(lineId),
      };
    },
    [chat, chatSending, sending, refusedAgent, readerId],
  );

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
  const chatGaps = useChatGaps(id);
  const transcriptRetry = useTranscriptRetry(id);
  const chatRetry = useManagerChatRetry(id);
  const retry = chat ? chatRetry : transcriptRetry;
  const media = useAgentMedia(id, mediaIds);
  const dockFiles = useAgentPictureFiles(id, dockIds);
  const pictures = usePictures(PICTURE_OWNER.AGENT, id, pictureIds);
  const markOf = useChipMarkOf();

  const computerApps = useKept(
    useMemo(() => (messages === undefined ? undefined : computerAppsOf(messages)), [messages]),
    keptAppsHeld,
  );

  const keptMarks = useMemo(
    () =>
      computerApps === undefined ? markOf : withKeptAppIcons(markOf, computerApps, pictures.refOf),
    [markOf, computerApps, pictures.refOf],
  );

  const failed = chat
    ? chatHeld.standing === HELD_STANDING.NEVER_FAILED
    : held?.failed === true || transcript?.failure !== undefined;

  const read = chat ? chatPage !== undefined : messages !== undefined;

  const [composerFor, setComposerFor] = useState<ComposerConversation | undefined>(() =>
    shownSettled ? { agentId: id, chat } : undefined,
  );

  const heldHere = composerFor?.agentId === id && composerFor.chat === chat;
  const composerStands = heldHere || shownSettled;

  if (composerStands && !heldHere) setComposerFor({ agentId: id, chat });

  const barWords =
    shown === undefined ? (transcript?.word?.title ?? brief ?? "") : agentName(shown);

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

  const statusWords = status === undefined ? undefined : agentStateWords(status);

  useAnnounced(statusWords);

  const actions = useAgentActions(id, address);
  const transcriptCopy = useTranscriptCopy(id, title, shown?.brief);

  const copyTranscript = (way: TranscriptCopy) => {
    actions.clearNote();
    transcriptCopy.copy(way);
  };

  const runActions = useAgentRun(settled ? id : undefined);
  useWarmAgent(settled ? id : undefined);

  const askRename = () =>
    askForName({
      title: RENAME_WORDS.TITLE,
      act: RENAME_WORDS.ACT,
      name: actions.title,
      onName: actions.rename,
    });

  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [facePicking, setFacePicking] = useState(false);
  const deleteQuestion = actions.deleteQuestion(title);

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

  const handAgent = useHandAgent();

  const openSettings = () => {
    if (shown !== undefined) handAgent(shown);
    router.push({ pathname: "/manager-settings", params: { agent: id } });
  };

  const openOverview = overviewShown
    ? () =>
        router.push({
          pathname: onOwnTab("/agents/[id]/overview"),
          params: { id, workspace: shown.workspaceId },
        })
    : undefined;

  const copyable = address !== undefined || copiable;
  const talk = useAgentTalk(id, shown?.taskId);
  const blank = shown?.brief === AGENT_BRIEF.BLANK && origin === undefined;
  const callStands = (calls?.length ?? 0) > 0;
  const emptyLine = blank ? blankAgentLine(callStands, talk.stage) : TRANSCRIPT_WORDS.EMPTY;
  const otherCall = useStandingCallCard(id);

  const chatMessages = useKept(
    useMemo(
      () => (chat ? new Set((heldPage?.messages ?? []).map((message) => message.id)) : undefined),
      [chat, heldPage?.messages],
    ),
    keptMembersHeld,
  );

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

  const openTurnChanges = ({ line, at }: TurnFiles) => {
    if (line === undefined) return;
    router.push({
      pathname: onOwnTab(TURN_CHANGES_ROUTE.LIST),
      params: { id, line, at: String(at) },
    });
  };

  const [landed, setLanded] = useState<string | undefined>(undefined);
  const seeking = chat && message !== undefined && landed !== message;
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

  const soughtSeq = soughtRoot === message ? sought?.root?.seq : undefined;

  const soughtGapAt =
    soughtSeq === undefined
      ? undefined
      : heldPage?.gaps?.find((gap) => gap.below < soughtSeq && soughtSeq < gap.above)?.above;

  const readChatGap = chatGaps.onRead;

  const rootOf = useCallback(
    (each: string) =>
      threadRootOf(heldThreads, id, each) ??
      (each === message && soughtRoot !== message ? soughtRoot : undefined),
    [heldThreads, id, message, soughtRoot],
  );

  const landedOn = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (message === undefined || landedOn.current === message || shown === undefined) return;

    const land = () => {
      landedOn.current = message;
      setLanded(message);
      setReveal((was) => ({ messageId: message, serial: (was?.serial ?? 0) + 1 }));
    };

    const landing =
      chatView === undefined ? undefined : chatMessageLanding(chatView, message, rootOf);

    if (landing?.kind === CHAT_LANDING.CHAT) {
      land();

      return;
    }

    if (landing?.kind === CHAT_LANDING.THREAD) {
      if (!focused) return;
      landedOn.current = message;
      setLanded(message);
      router.replace({
        pathname: onOwnTab("/agents/[id]/thread/[root]"),
        params: { id, root: landing.root, message },
      });

      return;
    }

    const held = items.some((item) => item.place.message === message || item.place.row === message);

    if (!chat && held) {
      land();

      return;
    }

    if (soughtGone) {
      landedOn.current = message;
      setLanded(message);

      return;
    }

    if (soughtGapAt !== undefined) {
      readChatGap(soughtGapAt);

      return;
    }

    if (seeksInChat && older !== undefined && !older.reading && !older.failed) older.onRead();
  }, [
    message,
    shown,
    chat,
    chatView,
    items,
    older,
    router,
    onOwnTab,
    id,
    rootOf,
    focused,
    soughtGone,
    seeksInChat,
    soughtGapAt,
    readChatGap,
  ]);

  const openPullRequest = (url: string, from?: ProductOpenedFrom) => {
    const key = keyOf(url);

    if (key === undefined) {
      openInSafari(url);

      return;
    }

    if (from !== undefined) notePick(from);
    router.push(onOwnTab(iosRepositoryPullRequestRoute(key, id)));
  };

  const archived = shown?.archivedAt !== undefined && !actions.broughtBack;

  const continueAgent = () =>
    router.push({
      pathname: onOwnTab(IOS_NEW_AGENT_ROUTE),
      params: { task: taskId, continueOf: id },
    });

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

  const endLine = useAgentEndLine({
    agentId: id,
    agent: shown,
    status,
    readerId,
    hostLost: transcript?.word?.hostLost,
    hostAsleep: transcript?.word?.hostAsleep,
    taskId,
    archived,
    loaded: (transcript?.pages ?? 0) > 0,
    onContinue: continueAgent,
    onOpenKeys: () => router.push("/settings/agents"),
  });

  const endRows = useMemo(() => withEndLine(rows, endLine.end), [rows, endLine.end]);

  useEffect(() => {
    if (chat) rigChatMounted();
  }, [chat]);

  useEffect(() => {
    if (chat)
      rigChatCounts(
        heldValue(chatHeld)?.messages.length ?? 0,
        chatView?.messages.length ?? 0,
        endRows.length,
      );
  }, [chat, chatHeld, chatView, endRows]);

  const linkStanding = useTranscriptLinkStandings(
    settled ? endRows : NONE_SHOWN,
    agent?.repository ?? null,
    settled ? shown?.workspaceId : undefined,
  );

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

  const composerBar = !composerStands ? (
    <LatestFoot />
  ) : (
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
      onOpenInbox={
        views === undefined
          ? () => {
              notePick(PRODUCT_OPENED_FROM.DOCK_INBOX);
              router.push({ pathname: onOwnTab("/agents/[id]/inbox"), params: { id } });
            }
          : undefined
      }
      note={note}
      call={talk.call}
      otherCall={otherCall}
      trailing={box.trailing}
      openModels={box.openModels}
      archived={archived}
      onUnarchive={shown?.archivedAt === undefined ? undefined : actions.unarchive}
      firstAsk={chat ? managerAsk(shown?.title ?? "your Manager") : undefined}
    />
  );

  const transcriptView = (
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
              title: failed ? TRANSCRIPT_WORDS.FAILED : read ? emptyLine : TRANSCRIPT_WORDS.READING,
              symbol: failed ? GLYPH.FAILED : GLYPH.COMMENT,
              loading: !failed && !read,
              readFailed: failed,
              action: failed
                ? { label: TRANSCRIPT_WORDS.RETRY, look: BUTTON_LOOK.BORDERED, onPress: retry }
                : undefined,
            }}
            older={older}
            gaps={chat ? chatGaps : transcriptGaps}
            sending={ownSending}
            heldCall={approvals.heldCall}
            repository={agent?.repository}
            linkStanding={linkStanding}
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
            threadAsk={askDrawing.threadAsk}
            onOpenWorker={chat ? undefined : openWorker}
            onOpenThread={openThread}
            onEndPress={endLine.onPress}
            onOpenTurnChanges={chat ? undefined : openTurnChanges}
            undelivered={undelivered}
            onOpenPullRequest={(item) => openPullRequest(item.url)}
            pullRequestActs={pullRequestActs}
            usageLimitReset={resetCredit.reset}
          />
        </ChipMarkProvider>
      </ChipPullRequestsProvider>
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
      {talk.switching.presented ? <ConfirmAsk destructive {...talk.switching} /> : null}
      {messageActs.reverting.presented ? (
        <ConfirmAsk destructive {...messageActs.reverting} />
      ) : null}
      {reminders.sheet}
      {editHistory.sheet}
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
      {deleting ? (
        <ConfirmAsk
          title={deleteQuestion.title}
          message={deleteQuestion.body}
          act={deleteQuestion.verb}
          destructive
          presented
          onAct={() => {
            setDeleting(false);
            actions.remove(leave);
          }}
          onDismiss={() => setDeleting(false)}
        />
      ) : null}
      <FaceSheet
        face={agent?.face}
        name={agent !== undefined && !isChiefOfStaff(agent) ? actions.title : undefined}
        presented={facePicking}
        onDismiss={() => setFacePicking(false)}
        onPick={actions.changeFace}
        onRename={agent !== undefined && !isChiefOfStaff(agent) ? actions.rename : undefined}
      />
    </>
  );

  const threadsLine = useAgentThreadsLine(id);

  const openAgentInbox = () => {
    if (views !== undefined) {
      views.choose(MANAGER_VIEW.INBOX);

      return;
    }

    notePick(PRODUCT_OPENED_FROM.DOCK_INBOX);
    router.push({ pathname: onOwnTab("/agents/[id]/inbox"), params: { id } });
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

  const latestTurnFiles = useMemo(() => {
    for (let at = items.length - 1; at >= 0; at -= 1) {
      const item = items[at];

      if (item?.kind === TRANSCRIPT_ITEM.FOOT && item.files?.line !== undefined) return item.files;
    }

    return undefined;
  }, [items]);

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

  const titleMenu =
    copyable ||
    agent !== undefined ||
    box.openModels !== undefined ||
    box.submenus.length > 0 ||
    managerStoppable
      ? menuOfGroups(title || MENU_WORDS.MORE, GLYPH.MORE, [
          ...(chat && agent !== undefined
            ? [
                {
                  layout: BAR_MENU_GROUP_LAYOUT.ROW,
                  items: [
                    {
                      label: MENU_WORDS.SETTINGS,
                      symbol: GLYPH.SETTINGS,
                      onPress: openSettings,
                    },
                    {
                      label: actions.pinned ? MENU_WORDS.UNPIN : MENU_WORDS.PIN,
                      symbol: actions.pinned ? GLYPH.UNPIN : GLYPH.PIN,
                      onPress: actions.pin,
                    },
                  ],
                },
              ]
            : []),
          {
            items: [
              ...(agent === undefined
                ? []
                : [
                    ...(chat
                      ? []
                      : [{ label: MENU_WORDS.RENAME, symbol: GLYPH.RENAME, onPress: askRename }]),
                    ...(chat && !archived && agent.face !== undefined
                      ? [
                          {
                            label: CHANGE_FACE,
                            symbol: GLYPH.CHANGE_FACE,
                            onPress: () => setFacePicking(true),
                          },
                        ]
                      : []),
                  ]),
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
              ...(agent === undefined || chat
                ? []
                : [
                    {
                      label: actions.pinned ? MENU_WORDS.UNPIN : MENU_WORDS.PIN,
                      symbol: actions.pinned ? GLYPH.UNPIN : GLYPH.PIN,
                      onPress: actions.pin,
                    },
                  ]),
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
                      ],
                    },
                  ]
                : []),
            ],
          },
          {
            items: [
              ...(agent !== undefined && runActions.length > 0
                ? [
                    {
                      label: RUN_ACTION_WORDS.SUBMENU,
                      symbol: GLYPH.RUN,
                      choices: [],
                      actions: runActions.map((offered) => ({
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
                      })),
                    },
                  ]
                : []),
              ...(endLine.continueLabel === undefined
                ? []
                : [
                    {
                      label: endLine.continueLabel,
                      symbol: GLYPH.CONTINUE,
                      onPress: continueAgent,
                    },
                  ]),
            ],
          },
          {
            items: [
              ...(managerStoppable
                ? [
                    {
                      label: MENU_WORDS.STOP,
                      symbol: GLYPH.STOP,
                      disabled: actions.stopping,
                      onPress: actions.stop,
                    },
                  ]
                : []),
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
        ...(latestTurnFiles === undefined
          ? []
          : [
              {
                label: MENU_WORDS.CHANGES,
                symbol: GLYPH.CHANGES,
                detail: `${latestTurnFiles.files} ${latestTurnFiles.files === 1 ? "file" : "files"} · +${latestTurnFiles.additions} −${latestTurnFiles.deletions}`,
                onPress: () => openTurnChanges(latestTurnFiles),
              },
            ]),
      ],
    },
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

  const drawerMenu = drawerGroups.some((group) => group.items.length > 0)
    ? menuOfGroups(MENU_WORDS.DETAILS, GLYPH.DRAWER, drawerGroups)
    : undefined;

  const barLook: AgentBarLook = {
    drawer: drawerMenu,
  };

  const titleFace: StackTitleFace = {
    face: shown?.face,
    harness: agent === undefined ? undefined : providerOf(agent.model),
    working: status !== undefined && agentGlyphState(status) === GLYPH_STATE.WORKING,
  };

  const barOptions = {
    title,
    headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
    headerTitle: () => (
      <StackTitleMenu title={title} menu={titleMenu} face={titleFace} testId={TITLE_MENU_ID} />
    ),
    unstable_headerRightItems: () => agentBarItems(barLook),
  };

  return (
    <>
      <AppReadyCount
        shown={readyShown}
        landing={readyLanding}
        rowsKept={readyRowsKept}
        failed={readyFailed}
      />
      <Stack.Screen options={barOptions} />
      <GlassDock bar={composerBar}>
        <PictureOriginProvider origin={pictureOrigin}>{transcriptView}</PictureOriginProvider>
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
