import { AGENT_CALL_FAILURE, type ReplyButtonPressParams } from "@repo/features/agent-view";
import { IOS_NEW_AGENT_ROUTE, iosAgentRoute } from "@repo/features/ios-app-links";
import { type LinkDestination, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  REPLY_BUTTON_ACTION,
  type ReplyButtonLink,
  type ReplyButtonView,
} from "@repo/features/reply-button-wire";
import {
  type DraftSuggestion,
  draftSuggestionOf,
  type SuggestionRefusal,
  type SuggestionSendResult,
  suggestionSendResult,
} from "@repo/features/suggestion-model";
import { unreachedAs } from "@repo/features/unreached";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectWorkspaceExperiment,
  selectWorkspaces,
  shareAppState,
} from "@repo/host/app-state-reads";
import { heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import {
  markdownReplyButtons,
  SUGGESTION_LOOK,
  type SuggestionLook,
  TRANSCRIPT_ITEM,
  type TranscriptItem,
  useKept,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollowsOf } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { useOnTab } from "../tab-route.js";

const NO_LINKS: readonly ReplyButtonLink[] = [];

const LINK_READING = { repository: null, now: 0, zone: "UTC" } as const;

const unanswered = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

export interface SuggestionParams {
  readonly suggestedBy?: string | undefined;
  readonly button?: string | undefined;
}

export interface OpenedSuggestion {
  readonly suggestion: DraftSuggestion;
  readonly view: ReplyButtonView;
}

function eachButtonOnce(links: readonly ReplyButtonLink[]): readonly ReplyButtonLink[] {
  return links.filter((link, at) => links.findIndex((each) => sameButton(each, link)) === at);
}

function sameButton(
  one: Pick<ReplyButtonLink, "agentId" | "buttonId">,
  other: Pick<ReplyButtonLink, "agentId" | "buttonId">,
): boolean {
  return one.agentId === other.agentId && one.buttonId === other.buttonId;
}

function useButtonFollows(links: readonly Pick<ReplyButtonLink, "agentId" | "buttonId">[]) {
  const acts = useHostActs();

  useLiveFollowsOf(links, sameButton, ({ agentId, buttonId }) =>
    acts[ACT_KIND.AGENTS_REPLY_BUTTON_FOLLOW]({ agentId, buttonId }),
  );
}

function selectReplyButtons(state: AppStateSnapshot) {
  return state[LIVE_READ.REPLY_BUTTONS];
}

export function usePlaceAddress(
  workspaceId: string | undefined,
): (place: LinkDestination) => string | undefined {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data;
  const step = workspaces === undefined ? undefined : linkWorkspaceStep(workspaceId, workspaces);

  const address = useCallback(
    (place: LinkDestination) => (step === undefined ? undefined : linkOf(place, step)),
    [step],
  );

  return address;
}

export function useSuggestionLooks(
  items: readonly TranscriptItem[],
  workspaceId: string | undefined,
  taskId: string | undefined,
): (link: ReplyButtonLink, words: string) => SuggestionLook | undefined {
  const router = useRouter();
  const onTab = useOnTab();

  const experimentSelect = useMemo(
    () => selectWorkspaceExperiment(workspaceId, EXPERIMENT.REPLY_BUTTONS),
    [workspaceId],
  );

  const { data: on = false } = useQuery({ ...appStateQuery, select: experimentSelect });

  const links = useKept(
    useMemo(() => {
      if (!on) return NO_LINKS;

      const words = items.flatMap((item) =>
        item.kind === TRANSCRIPT_ITEM.WORDS ? [item.words] : [],
      );

      return eachButtonOnce(words.flatMap((each) => markdownReplyButtons(each, LINK_READING)));
    }, [items, on]),
    shareAppState,
  );

  useButtonFollows(links);
  const { data: held } = useQuery({ ...appStateQuery, select: selectReplyButtons });

  return useMemo(() => {
    return (link: ReplyButtonLink, words: string): SuggestionLook | undefined => {
      if (!on) return undefined;
      const view = held?.[link.agentId]?.[link.buttonId]?.rows;

      if (view === undefined) return undefined;
      const { action } = view;
      const reached = view.pressed?.agent;

      if (reached !== undefined && reached !== null) {
        return {
          look: SUGGESTION_LOOK.REACHED,
          suggests: action.kind,
          name: reached.title,
          onPress: () => router.push(onTab(iosAgentRoute(reached.id))),
        };
      }

      if (action.kind === REPLY_BUTTON_ACTION.SEND && view.sendTo === null) return undefined;

      const params = { suggestedBy: link.agentId, button: link.buttonId };

      const onPress = () => {
        if (action.kind === REPLY_BUTTON_ACTION.START) {
          if (taskId !== undefined)
            router.push({
              pathname: onTab(IOS_NEW_AGENT_ROUTE),
              params: { task: taskId, ...params },
            });

          return;
        }

        if (view.sendTo !== null) {
          router.push({
            pathname: onTab("/tasks/agent/[id]"),
            params: { id: view.sendTo.id, ...params },
          });
        }
      };

      return {
        look: SUGGESTION_LOOK.OFFERED,
        suggests: action.kind,
        label: view.label || words,
        onPress,
      };
    };
  }, [on, held, router, onTab, taskId]);
}

export function useOpenedSuggestion({
  suggestedBy,
  button,
}: SuggestionParams): OpenedSuggestion | undefined {
  const link = useMemo(
    () => ({ agentId: suggestedBy ?? "", buttonId: button ?? "" }),
    [suggestedBy, button],
  );

  useButtonFollows(suggestedBy === undefined || button === undefined ? NO_LINKS : [link]);

  const select = useMemo(
    () => (state: AppStateSnapshot) =>
      state[LIVE_READ.REPLY_BUTTONS][link.agentId]?.[link.buttonId],
    [link],
  );

  const live = heldValue(useHeld(select));
  const [seen, setSeen] = useState<ReplyButtonView | undefined>(undefined);

  if (live !== undefined && live !== seen) setSeen(live);

  const view =
    live ??
    (seen !== undefined && seen.agentId === link.agentId && seen.id === link.buttonId
      ? seen
      : undefined);

  if (view === undefined || (view.pressed?.agent ?? null) !== null) return undefined;

  return { suggestion: draftSuggestionOf(link, view.action, view.label), view };
}

export function suggestionGone(result: SuggestionSendResult): boolean {
  if (!("failure" in result)) return false;
  const { cause } = result.failure;

  return Predicate.hasProperty(cause, "failure") && cause.failure === AGENT_CALL_FAILURE.NOT_FOUND;
}

export function useSuggestionSender(): (
  params: ReplyButtonPressParams,
  refusal: SuggestionRefusal,
) => Promise<SuggestionSendResult> {
  const acts = useHostActs();

  return useCallback(
    async (params, refusal) => {
      const answer = await acts[ACT_KIND.AGENTS_REPLY_BUTTON_PRESS](params).catch(unanswered);

      return suggestionSendResult(answer, refusal);
    },
    [acts],
  );
}
