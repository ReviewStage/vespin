import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  AGENT_CALL_FAILURE,
  type ReplyButtonAnswerView,
  type ReplyButtonPressParams,
} from "@repo/features/agent-view";
import { iosAgentRoute } from "@repo/features/ios-app-links";
import { type LinkDestination, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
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
import {
  selectWorkspaceExperiment,
  selectWorkspaces,
  shareAppState,
} from "@repo/host/app-state-reads";
import { EXPERIMENT } from "@repo/settings";
import {
  markdownReplyButtons,
  SUGGESTION_LOOK,
  type SuggestionLook,
  TRANSCRIPT_ITEM,
  type TranscriptItem,
  useKept,
} from "@repo/ui-native";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useOnTab } from "../tab-route.js";

const REPLY_BUTTON_QUERY = "reply-button";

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
  return links.filter(
    (link, at) =>
      links.findIndex(
        (each) => each.agentId === link.agentId && each.buttonId === link.buttonId,
      ) === at,
  );
}

function answersOf(
  reads: readonly { readonly data: ReplyButtonAnswerView | undefined }[],
): readonly (ReplyButtonAnswerView | undefined)[] {
  return reads.map((read) => read.data);
}

function viewOf(answer: ReplyButtonAnswerView | undefined): ReplyButtonView | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer;
}

function useAccountId(): string | undefined {
  const { data } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  return data;
}

function buttonQuery(
  acts: ReturnType<typeof useHostActs>,
  accountId: string | undefined,
  link: Pick<ReplyButtonLink, "agentId" | "buttonId">,
) {
  return {
    queryKey: [REPLY_BUTTON_QUERY, accountId, link.agentId, link.buttonId],
    queryFn: () =>
      acts[ACT_KIND.AGENTS_REPLY_BUTTON]({ agentId: link.agentId, buttonId: link.buttonId }),
    retry: false,
  } as const;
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
  const acts = useHostActs();
  const router = useRouter();
  const onTab = useOnTab();
  const accountId = useAccountId();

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

  const answers = useQueries({
    queries: links.map((link) => buttonQuery(acts, accountId, link)),
    combine: answersOf,
  });

  return useMemo(() => {
    const views = new Map<string, Map<string, ReplyButtonView>>();

    links.forEach((link, at) => {
      const view = viewOf(answers[at]);

      if (view === undefined) return;
      const byButton = views.get(link.agentId) ?? new Map<string, ReplyButtonView>();
      byButton.set(link.buttonId, view);
      views.set(link.agentId, byButton);
    });

    return (link: ReplyButtonLink, words: string): SuggestionLook | undefined => {
      const view = views.get(link.agentId)?.get(link.buttonId);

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
            router.push({ pathname: "/start-agent", params: { task: taskId, ...params } });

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
  }, [links, answers, router, onTab, taskId]);
}

export function useOpenedSuggestion({
  suggestedBy,
  button,
}: SuggestionParams): OpenedSuggestion | undefined {
  const acts = useHostActs();
  const accountId = useAccountId();
  const link = { agentId: suggestedBy ?? "", buttonId: button ?? "" };

  const { data } = useQuery({
    ...buttonQuery(acts, accountId, link),
    enabled: suggestedBy !== undefined && button !== undefined,
  });

  const view = viewOf(data);

  if (view === undefined || (view.pressed?.agent ?? null) !== null) return undefined;

  return { suggestion: draftSuggestionOf(link, view.action, view.label), view };
}

export function useSuggestionSender(): (
  params: ReplyButtonPressParams,
  refusal: SuggestionRefusal,
) => Promise<SuggestionSendResult> {
  const acts = useHostActs();
  const queries = useQueryClient();
  const accountId = useAccountId();

  return useCallback(
    async (params, refusal) => {
      const answer = await acts[ACT_KIND.AGENTS_REPLY_BUTTON_PRESS](params).catch(unanswered);

      if (!("failure" in answer)) {
        queries.setQueryData(buttonQuery(acts, accountId, params).queryKey, answer);
      }

      return suggestionSendResult(answer, refusal);
    },
    [acts, queries, accountId],
  );
}
