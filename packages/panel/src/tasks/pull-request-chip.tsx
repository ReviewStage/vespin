import { pullRequestMarkState } from "@repo/features/pull-request-model";
import { CHIP_LOOK, CHIP_SIZE, Chip, ChipName, Tooltip } from "@repo/ui";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { appPlatform } from "../app-platform.js";
import { usePullRequestTabAsked } from "../desktop/pages-on-demand.js";
import { pullRequestNumberLabel } from "./agent-model.js";
import { PullRequestMark, type PullRequestMarked } from "./pull-request-mark.js";
import { pullRequestsOnGitHubNow, usePullRequestsOnGitHub } from "./pull-request-opens.js";
import { linkPressOf } from "./use-open-link.js";

export type ChippedPullRequest = PullRequestMarked & {
  readonly title: string;
  readonly url: string;
};

export function PullRequestChip({
  pullRequest,
  card,
  numbered = true,
  unmasked,
  onOpen,
}: {
  pullRequest: ChippedPullRequest;
  card: ReactNode;
  numbered?: boolean;
  unmasked?: boolean | undefined;
  onOpen: () => void;
}): React.JSX.Element {
  const client = useQueryClient();
  usePullRequestTabAsked(!usePullRequestsOnGitHub());

  const open = (url: string) => {
    if (pullRequestsOnGitHubNow(client)) appPlatform().openGitHub(url);
    else onOpen();
  };

  return (
    <Tooltip label={pullRequest.title} card={card}>
      <Chip
        look={numbered ? CHIP_LOOK.PILL : CHIP_LOOK.TOOLBAR}
        size={CHIP_SIZE.COMPACT}
        iconOnly={!numbered}
        data-pull-request-state={pullRequestMarkState(pullRequest)}
        href={pullRequest.url}
        onClick={linkPressOf(open, pullRequest.url)}
      >
        <ReplayWords unmasked={unmasked}>
          <PullRequestMark pullRequest={pullRequest} />
          {numbered ? <ChipName>{pullRequestNumberLabel(pullRequest)}</ChipName> : null}
        </ReplayWords>
      </Chip>
    </Tooltip>
  );
}
