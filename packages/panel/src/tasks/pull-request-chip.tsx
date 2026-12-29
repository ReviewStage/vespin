import { pullRequestAddressOf } from "@repo/features/link-grammar";
import { type PullRequestMarked, pullRequestMarkState } from "@repo/features/pull-request-model";
import { WARM_VIEW } from "@repo/host/warm-view";
import { CHIP_LOOK, CHIP_SIZE, Chip, ChipName, Tooltip } from "@repo/ui";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { appPlatform } from "../app-platform.js";
import { usePullRequestTabAsked } from "../desktop/pages-on-demand.js";
import { warmedOnIntent } from "../view-warming.js";
import { pullRequestNumberLabel } from "./agent-model.js";
import { PullRequestMark } from "./pull-request-mark.js";
import { pullRequestsOnGitHubNow, usePullRequestsOnGitHub } from "./pull-request-opens.js";
import { linkPressOf } from "./use-open-link.js";

export type ChippedPullRequest = PullRequestMarked & {
  readonly title: string;
  readonly url: string;
};

export function PullRequestChip({
  pullRequest,
  workspaceId,
  card,
  numbered = true,
  onOpen,
}: {
  pullRequest: ChippedPullRequest;
  workspaceId: string | undefined;
  card: ReactNode;
  numbered?: boolean;
  onOpen: () => void;
}): React.JSX.Element {
  const client = useQueryClient();
  const onGitHub = usePullRequestsOnGitHub();
  usePullRequestTabAsked(!onGitHub);
  const address = pullRequestAddressOf(pullRequest.url);

  const intent =
    onGitHub || workspaceId === undefined || address === undefined
      ? undefined
      : warmedOnIntent({
          kind: WARM_VIEW.PULL_REQUEST,
          workspaceId,
          repository: address.repository,
          number: address.number,
        });

  const open = (url: string) => {
    if (pullRequestsOnGitHubNow(client)) appPlatform().openGitHub(url);
    else onOpen();
  };

  return (
    <Tooltip label={pullRequest.title} card={card}>
      <Chip
        {...intent}
        look={numbered ? CHIP_LOOK.PILL : CHIP_LOOK.TOOLBAR}
        size={CHIP_SIZE.COMPACT}
        iconOnly={!numbered}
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
