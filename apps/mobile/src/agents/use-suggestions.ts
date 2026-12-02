/**
 * use-suggestions.ts -- the suggestions an agent wrote into its replies, as the phone reads, opens, and sends them, as the panel's do (`reply-button-link.tsx`, `suggestion-send.ts`).
 *
 * Each suggestion's button is held followed on the host behind the
 * workspace's Suggestions experiment (`AGENTS_REPLY_BUTTON_FOLLOW`), which
 * the phone keeps across a launch, so a reply draws its pill at once from
 * what it kept, and the transcript draws it from that read: the pill while
 * it stands, or the chip of the agent it reached once a send of it landed. A press never runs it but opens it filled in: a new agent's in
 * New agent on the task, with its brief and model, and a message's in the
 * running agent's own box. What the member sends from either goes through
 * the suggestion, once (`@repo/features/suggestion-model`), and a send's
 * answer lays the button as it now stands, so the reply draws it at once.
 */

import { AGENT_CALL_FAILURE, type ReplyButtonPressParams } from "@repo/features/agent-view";
import { iosAgentRoute } from "@repo/features/ios-app-links";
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
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollowsOf } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { useOnTab } from "../tab-route.js";

/** No suggestion's links to read. */
const NO_LINKS: readonly ReplyButtonLink[] = [];

/** Only a suggestion's own address is read, so no moment or zone a date's chip counts from matters. */
const LINK_READING = { repository: null, now: 0, zone: "UTC" } as const;

/** A send that found no host to answer it, refused as unanswered. */
const unanswered = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

/** The route params a press opens a suggestion's draft by: the agent whose reply holds it, and its button. */
export interface SuggestionParams {
  readonly suggestedBy?: string | undefined;
  readonly button?: string | undefined;
}

/** A suggestion's draft as a sheet or a box opens on it: what the send keeps, and the button as read, whose brief and model it lays in. */
export interface OpenedSuggestion {
  readonly suggestion: DraftSuggestion;
  readonly view: ReplyButtonView;
}

/** Each button once, across every message's words, so no read is held twice. */
function eachButtonOnce(links: readonly ReplyButtonLink[]): readonly ReplyButtonLink[] {
  return links.filter((link, at) => links.findIndex((each) => sameButton(each, link)) === at);
}

/** Whether two links name one button: the same agent's reply, and the same button in it. */
function sameButton(
  one: Pick<ReplyButtonLink, "agentId" | "buttonId">,
  other: Pick<ReplyButtonLink, "agentId" | "buttonId">,
): boolean {
  return one.agentId === other.agentId && one.buttonId === other.buttonId;
}

/** The held follow of `links`' buttons, each while the screen draws it. */
function useButtonFollows(links: readonly Pick<ReplyButtonLink, "agentId" | "buttonId">[]) {
  const acts = useHostActs();

  useLiveFollowsOf(links, sameButton, ({ agentId, buttonId }) =>
    acts[ACT_KIND.AGENTS_REPLY_BUTTON_FOLLOW]({ agentId, buttonId }),
  );
}

/** Every button the host holds, by the agent whose reply holds it and then the button. */
function selectReplyButtons(state: AppStateSnapshot) {
  return state[LIVE_READ.REPLY_BUTTONS];
}

/**
 * The address of a place of the workspace's transcripts, which a line's head
 * opens: the agent a line was suggested by, as the panel's Suggested by chip
 * opens it, and the line's sender, as the panel's sender opens theirs; none
 * until the workspace is read.
 */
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

/**
 * How each suggestion an agent's words hold stands, as the transcript draws
 * it: none while the workspace has Suggestions off or the button is unread,
 * which leaves the plain link; the pill a press opens filled in while it
 * stands; and the reached agent's chip, opening it, once a send landed.
 */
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

  // Note that the links are kept while they stand the same, as the rows move on each change of a working turn, so the looks are read again only as a link or its read moves.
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

  // Note that the looks are read through one function for as long as the buttons and their reads stand, so the transcript's rows are drawn again only as a suggestion moves; a button the phone kept from an earlier launch draws as one the service answered.
  return useMemo(() => {
    return (link: ReplyButtonLink, words: string): SuggestionLook | undefined => {
      // Note that a button the host still holds after Suggestions was turned off, let go lately or kept, draws as its plain link, since the service refuses its send.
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

      // Note that a message's suggestion to an agent the reader can't see opens nowhere, so it stands as its plain link.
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
  }, [on, held, router, onTab, taskId]);
}

/**
 * The suggestion a draft was opened on by its route's params, from the
 * button as the transcript read it: none where the params name none, the
 * button is unread, or a send of it already reached an agent, as the pill
 * stands offered until then, so a claim still out sends through it again
 * and hears why where it can't.
 */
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

  // Note that the button as last read is kept while its read holds none, as once Suggestions is turned off or its read refused, so a draft opened on it stays bound to it and its send hears the service's refusal rather than going as a plain message; it is kept in state set while rendering, React's own way of holding a value from an earlier render.
  if (live !== undefined && live !== seen) setSeen(live);

  const view =
    live ??
    (seen !== undefined && seen.agentId === link.agentId && seen.id === link.buttonId
      ? seen
      : undefined);

  if (view === undefined || (view.pressed?.agent ?? null) !== null) return undefined;

  return { suggestion: draftSuggestionOf(link, view.action, view.label), view };
}

/**
 * Sends a suggestion's draft through it, once; the host lays the button as
 * the send left it, so the reply draws it as the agent it reached at once. It
 * answers what the send came to (`suggestionSendResult`), a refusal said in
 * the caller's words (`refusal`).
 */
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
