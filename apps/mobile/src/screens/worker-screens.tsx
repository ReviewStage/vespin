import { agentAtWork } from "@repo/features/agent-status";
import { agentStateWords } from "@repo/features/glyph-state";
import { providerOf } from "@repo/features/model-label";
import { cardTitle } from "@repo/features/plain-words";
import { selectInboxReader, shareAppState } from "@repo/host/app-state-reads";
import {
  AgentTranscript,
  agentTitleMark,
  BAR_TITLE,
  BUTTON_LOOK,
  delegatedWorker,
  GLYPH,
  GlassDock,
  LatestFoot,
  NO_TOGGLES,
  openCuts,
  PictureOriginProvider,
  StackSubtitle,
  sentByAgentIds,
  shownMediaIds,
  TRANSCRIPT_LOOK,
  TRY_AGAIN_WORDS,
  type TranscriptToggles,
  toggledAt,
  useColors,
  useKept,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
  workerTranscriptItems,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  useAgentMedia,
  useAgentTranscript,
  useFollowedAgent,
  useHeldTranscript,
  useOlderPages,
  useShownAgent,
  useTranscriptGaps,
  useTranscriptRetry,
  useWholeParts,
} from "../agents/use-agent.js";
import { usePlaceAddress } from "../agents/use-place-address.js";
import { useTranscriptWriters } from "../agents/use-transcript-writers.js";
import { appStateQuery } from "../host/app-state-query.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { useOnOwnTab } from "../tab-route.js";
import { useTranscriptLinkStandings } from "../tasks/use-link-standings.js";
import { useBarRoom } from "../use-bar-room.js";

const NO_PULL_REQUESTS = [] as const;

const WORKER_WORDS = {
  READING: "Loading the transcript",
  FAILED: "Couldn't load the transcript.",
  RETRY: TRY_AGAIN_WORDS,
  SUBAGENT: "Subagent",
} as const;

export function WorkerScreen() {
  const { id = "", call = "" } = useLocalSearchParams<{ id: string; call: string }>();
  const colors = useColors();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const agent = useFollowedAgent(id);
  const shown = useShownAgent(id);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const held = useAgentTranscript(id, call);
  const barRoom = useBarRoom();
  const transcript = held?.rows;
  const owner = useHeldTranscript(id)?.rows;
  const standing = owner?.word?.subagents?.find((each) => each.callId === call);

  const delegated = useMemo(
    () => (owner === undefined ? undefined : delegatedWorker(owner.messages, call, standing)),
    [owner, call, standing],
  );

  const status = transcript?.word?.status ?? standing?.status;
  const writing = status !== undefined && agentAtWork(status);
  const [toggles, setToggles] = useState<TranscriptToggles>(NO_TOGGLES);
  const whole = useWholeParts(id, call);
  const openLink = useOpenLink(shown?.workspaceId);
  const placeAddress = usePlaceAddress(shown?.workspaceId);
  const retry = useTranscriptRetry(id, call);
  const older = useOlderPages(id, transcript?.before, call);
  const gaps = useTranscriptGaps(id, call);

  const failed = held?.failed === true || transcript?.failure !== undefined;

  const built = useMemo(
    () =>
      workerTranscriptItems(transcript, delegated?.task ?? "", failed, {
        writing,
        readerId,
        toggles,
        now: Date.now(),
        pullRequests: NO_PULL_REQUESTS,
        wholePart: whole.read,
        placeAddress,
        gaps: transcript?.gaps,
      }),
    [transcript, delegated?.task, failed, writing, readerId, toggles, whole.read, placeAddress],
  );

  const items = useKept(built, shareAppState);

  const linkStanding = useTranscriptLinkStandings(
    items,
    agent?.repository ?? null,
    shown?.workspaceId,
  );

  const cuts = useMemo(() => openCuts(items), [items]);
  useEffect(() => whole.ask(cuts), [whole, cuts]);
  const mediaIds = useMemo(() => shownMediaIds(items), [items]);
  const senders = useMemo(() => sentByAgentIds(items), [items]);
  const media = useAgentMedia(id, mediaIds, call);
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const mediaSources = media.sources;

  const mediaSource = useCallback((mediaId: string) => mediaSources.get(mediaId), [mediaSources]);

  const harness = agent === undefined ? undefined : providerOf(agent.model);

  const origin = useMemo(
    () => ({ mark: agentTitleMark({ harness, working: false, fallbackAgent: true }) }),
    [harness],
  );

  const title =
    delegated?.job ?? (cardTitle(transcript?.word?.title ?? "") || WORKER_WORDS.SUBAGENT);

  const writers = useTranscriptWriters({ workspaceId: shown?.workspaceId, senders });

  const subtitle = [status === undefined ? undefined : agentStateWords(status), delegated?.pair]
    .filter((each) => each !== undefined && each !== "")
    .join(" · ");

  return (
    <>
      <Stack.Screen
        options={{ title, headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT } }}
      />
      <StackSubtitle words={subtitle} leading={regular} />
      <GlassDock bar={<LatestFoot />}>
        <PictureOriginProvider origin={origin}>
          <AgentTranscript
            items={items}
            bar={barRoom}
            look={TRANSCRIPT_LOOK.BUBBLES}
            writers={writers}
            head={null}
            empty={{
              title: failed ? WORKER_WORDS.FAILED : WORKER_WORDS.READING,
              symbol: failed ? GLYPH.FAILED : GLYPH.AGENT,
              loading: !failed,
              action: failed
                ? { label: WORKER_WORDS.RETRY, look: BUTTON_LOOK.BORDERED, onPress: retry }
                : undefined,
            }}
            older={older}
            gaps={gaps}
            repository={agent?.repository}
            linkStanding={linkStanding}
            onOpenLink={openLink}
            onToggle={(item) => setToggles((was) => toggledAt(was, item))}
            onOpenPage={(item) =>
              router.push({
                pathname: onOwnTab("/agents/[id]/page"),
                params: { id, page: item.page, version: String(item.version), title: item.title },
              })
            }
            mediaSource={mediaSource}
            onRetryMedia={media.retry}
            onOpenAddress={openInSafari}
          />
        </PictureOriginProvider>
      </GlassDock>
    </>
  );
}
