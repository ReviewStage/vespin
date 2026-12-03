import {
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
  type PullRequestStackEntry,
} from "@repo/features/agent-wire";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import { STACK_WORDS, stackHeard, stackPlaceOf } from "@repo/features/pull-request-model";
import { ACT_KIND } from "@repo/host/acts";
import { CHIP_LOOK, Chip, ChipName, dropBelowStart, Tooltip, useMenu } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { pullRequestLabelOf } from "@repo/ui/tab-strip-model";
import { useMutation } from "@tanstack/react-query";
import { LayersIcon } from "lucide-react";
import { pressMutation } from "../act-mutations.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { useOpenPullRequest } from "./open-pull-request.js";
import { PullRequestMark, type PullRequestMarked } from "./pull-request-mark.js";

const ON_GITHUB = "Opens on GitHub";

const QUEUED = "Queued";

function entryDetail(
  entry: PullRequestStackEntry,
  current: boolean,
  inApp: boolean,
): string | undefined {
  const onGitHub = current || inApp ? undefined : ON_GITHUB;

  if (entry.queued !== true) return onGitHub;

  return onGitHub === undefined ? QUEUED : `${QUEUED} · ${onGitHub}`;
}

function markOf(entry: PullRequestStackEntry): PullRequestMarked {
  return {
    number: entry.number,
    state: entry.draft ? PULL_REQUEST_STATE.DRAFT : PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.NONE,
    ...(entry.queued === true ? { queued: true } : undefined),
  };
}

interface EntryOpener {
  readonly open: (entry: PullRequestStackEntry) => void;
  readonly inApp: boolean;
}

function useOpenEntry(): EntryOpener {
  const { mutate: openOnGitHub } = useMutation(pressMutation(ACT_KIND.GITHUB_OPEN));
  const openPullRequest = useOpenPullRequest();

  return {
    inApp: openPullRequest !== undefined,
    open: (entry) => {
      const address = pullRequestAddressOf(entry.url);

      if (openPullRequest !== undefined && address !== undefined) openPullRequest(address);
      else openOnGitHub({ url: entry.url });
    },
  };
}

export function PullRequestStack({
  stack,
  number,
}: {
  stack: readonly PullRequestStackEntry[];
  number: number;
}): React.JSX.Element | null {
  const place = stackPlaceOf(stack, number);
  const menu = useMenu(place !== undefined);
  const { open, inApp } = useOpenEntry();

  if (place === undefined) return null;
  const label = stackHeard(place);

  const actions: MenuAction[] = [...stack].reverse().map((entry) => {
    const current = entry.number === number;

    return {
      label: pullRequestLabelOf(entry),
      replayMasked: true,
      icon: <PullRequestMark pullRequest={markOf(entry)} className="pull-request-stack-mark" />,
      detail: entryDetail(entry, current, inApp),
      ...(current ? { checked: true } : undefined),
      onSelect: current ? () => undefined : () => open(entry),
    };
  });

  return (
    <>
      <span className="pull-request-stack inline-flex flex-none">
        <Tooltip label={label}>
          <Chip
            look={CHIP_LOOK.TOOLBAR}
            chevron
            aria-label={label}
            {...menu.trigger(dropBelowStart)}
          >
            <LayersIcon aria-hidden="true" />
            <ChipName>
              {STACK_WORDS.CHIP}{" "}
              <span className="text-muted-foreground tabular-nums">
                {place.at}/{place.of}
              </span>
            </ChipName>
          </Chip>
        </Tooltip>
      </span>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          replayUnmasked
          label={STACK_WORDS.MENU}
          heading={<ReplayUnmask>{`${stack.length} pull requests`}</ReplayUnmask>}
          menu={menu.drawn}
          groups={[actions]}
          onClose={menu.close}
        />
      )}
    </>
  );
}
