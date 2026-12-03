import { pullRequestMarkState } from "@repo/features/pull-request-model";
import { CHIP_LOOK, CHIP_SIZE, Chip, ChipName, Tooltip } from "@repo/ui";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { appPlatform } from "../app-platform.js";
import { pullRequestNumberLabel } from "./agent-model.js";
import { PullRequestMark, type PullRequestMarked } from "./pull-request-mark.js";
import { pullRequestsOnGitHubNow } from "./pull-request-opens.js";
import { linkPressOf } from "./use-open-link.js";

/**
 * pull-request-chip.tsx -- a pull request as a compact chip: GitHub's mark in GitHub's color for where it stands, and its number.
 *
 * With `numbered` off it is the mark alone, named by its words (its number
 * among them) for a reader who cannot see it, as a sidebar agent row ends
 * with it (`agent-list-row.tsx`): the card and the press stay.
 * The plan's Agents list ends an agent's row with it (`overview-agents.tsx`),
 * and a related task's row ends with one for each of the task's open pull
 * requests (`task-list-row.tsx`), so a pull request reads the same in both.
 * It hangs the card its owner hands, the pull request's one card
 * (`pull-request-card.tsx`), its title its hint. A press opens the pull
 * request as its owner says, in its Pull request tab where the window
 * can, or its page on GitHub where the account opens pull requests
 * there (`pull-request-opens.ts`), so the browser never follows its address
 * itself; it is still a link to its page, so a right-click offers its
 * address.
 */

/** What a pull request's chip is drawn from: its mark's, its title, and its page. */
export type ChippedPullRequest = PullRequestMarked & {
  readonly title: string;
  readonly url: string;
};

/** A pull request as a chip: its mark and its number, hanging `card`. */
export function PullRequestChip({
  pullRequest,
  card,
  numbered = true,
  onOpen,
}: {
  pullRequest: ChippedPullRequest;
  /** The card it hangs. */
  card: ReactNode;
  /** Whether the chip names the pull request's number beside its mark; off, it is the mark alone. */
  numbered?: boolean;
  /** Opens the pull request in the app, as its Pull request tab or its page; not asked where the account opens pull requests on GitHub. */
  onOpen: () => void;
}): React.JSX.Element {
  const client = useQueryClient();

  // Note that the page opens in the window's Pull request tab, or through the GitHub act, so the browser does not follow the address.
  const open = (url: string) => {
    if (pullRequestsOnGitHubNow(client)) appPlatform().openGitHub(url);
    else onOpen();
  };

  return (
    <Tooltip label={pullRequest.title} card={card}>
      <Chip
        look={numbered ? CHIP_LOOK.PILL : CHIP_LOOK.TOOLBAR}
        size={CHIP_SIZE.COMPACT}
        data-pull-request-state={pullRequestMarkState(pullRequest)}
        href={pullRequest.url}
        onClick={linkPressOf(open, pullRequest.url)}
      >
        <PullRequestMark pullRequest={pullRequest} />
        {numbered ? <ChipName>{pullRequestNumberLabel(pullRequest)}</ChipName> : null}
      </Chip>
    </Tooltip>
  );
}
