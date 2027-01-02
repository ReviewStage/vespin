import {
  type AgentPullRequest,
  type AgentPullRequestAnswer,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { type NumberedAddress, pullRequestAddressOf } from "@repo/features/link-grammar";
import { MENTION_KIND } from "@repo/features/mention-link";
import { pullRequestMarkLabel } from "@repo/features/pull-request-model";
import {
  CHIP_LOOK,
  Chip,
  ChipName,
  CountParts,
  checksCount,
  LIST_VARIANT,
  List,
  ListRow,
  MENU_DETAIL,
  RowHint,
  RowHintOptions,
  SplitBar,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { pullRequestLabelOf } from "@repo/ui/tab-strip-model";
import type { ReactNode } from "react";
import { appPlatform } from "../app-platform.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { useGitHubLinkCopy } from "../copy-feedback.js";
import { type MenuAction, rowMenu } from "../desktop/action-menu.js";
import { usePullRequestTabAsked } from "../desktop/pages-on-demand.js";
import { SHORTCUT_SUBJECT, shortcutSubject } from "../shortcut-target.js";
import {
  checkoutCommand,
  type DockedPullRequest,
  pullRequestNumberLabel,
  pullRequestStateWord,
} from "./agent-model.js";
import { LinesChanged, PUBLISHED_META_CLASS } from "./lines-changed.js";
import { MentionChipCard } from "./mention-chip.js";
import { PullRequestMark } from "./pull-request-mark.js";
import { usePullRequestsOnGitHub } from "./pull-request-opens.js";
import { useMentionDoors } from "./task-mentions-context.js";
import { chipWhere, useLinkStanding } from "./use-link-standing.js";

export interface PublishedDoors {
  openGitHub: (url: string) => void;
  copy: (words: string, label: string) => void;
  openPullRequest?: ((pullRequest: NumberedAddress) => void) | undefined;
}

const OTHERS_LABEL = "Other pull requests";

const SEGMENT_ROOMY_EM = 18;

const PUBLISHED_THING = "Pull request";
const CHECKS_FAILING = "Checks failing";

function branchActions(
  branch: string | null,
  doors: PublishedDoors,
  pullRequestUrl: string,
  opens: MenuAction | undefined,
  copyLink: (url: string) => void,
): MenuAction[][] {
  const copies: MenuAction[] = [
    commandAction(PANEL_COMMAND.COPY_GITHUB_LINK, () => copyLink(pullRequestUrl), undefined),
    ...(branch === null
      ? []
      : [
          {
            label: "Copy branch name",
            icon: <GLYPH.COPY />,
            onSelect: () => doors.copy(branch, "Branch name copied"),
          },
          {
            label: "Copy checkout command",
            icon: <GLYPH.COPY />,
            onSelect: () => doors.copy(checkoutCommand(branch), "Checkout command copied"),
          },
        ]),
  ];

  const open: MenuAction[] = opens === undefined ? [] : [opens];

  return [copies, open].filter((group) => group.length > 0);
}

type PullRequestPlacesResult = {
  readonly press: () => void;
  readonly other: MenuAction | undefined;
  readonly inApp: boolean;
};

function pullRequestPlaces(
  url: string,
  onGitHub: boolean,
  doors: Pick<PublishedDoors, "openGitHub" | "openPullRequest">,
): PullRequestPlacesResult {
  const openGitHub = () => doors.openGitHub(url);
  const { openPullRequest } = doors;
  const address = pullRequestAddressOf(url);

  const inApp =
    openPullRequest === undefined || address === undefined
      ? undefined
      : () => openPullRequest(address);

  if (inApp === undefined) return { press: openGitHub, other: undefined, inApp: false };

  return onGitHub
    ? {
        press: openGitHub,
        other: commandAction(PANEL_COMMAND.OPEN_IN_APP, inApp, undefined),
        inApp: false,
      }
    : {
        press: inApp,
        inApp: true,
        other: commandAction(
          PANEL_COMMAND.OPEN_ON_GITHUB,
          openGitHub,
          shortcutSubject(SHORTCUT_SUBJECT.GITHUB_PAGE, url),
        ),
      };
}

export function usePullRequestPress(
  openPullRequest: PublishedDoors["openPullRequest"],
): (url: string) => void {
  const onGitHub = usePullRequestsOnGitHub();
  const openGitHub = (url: string) => appPlatform().openGitHub(url);

  return (url) => pullRequestPlaces(url, onGitHub, { openGitHub, openPullRequest }).press();
}

function usePullRequestCard(pullRequest: Pick<AgentPullRequest, "url" | "title">): ReactNode {
  const mentionDoors = useMentionDoors();

  const mention = {
    kind: MENTION_KIND.LINK,
    provider: INTEGRATION_PROVIDER.GITHUB,
    url: pullRequest.url,
  } as const;

  const standing = useLinkStanding(mention, chipWhere(mentionDoors));

  return (
    <MentionChipCard
      mention={mention}
      target={pullRequest.url}
      name={pullRequest.title}
      doors={mentionDoors}
      standing={standing}
    />
  );
}

function PublishedRow({
  pullRequest,
  branch,
  doors,
}: {
  pullRequest: AgentPullRequest;
  branch: string | null;
  doors: PublishedDoors;
}): ReactNode {
  const state = pullRequestStateWord(pullRequest);
  const coarse = useCoarsePointer();

  const places = pullRequestPlaces(pullRequest.url, usePullRequestsOnGitHub(), doors);
  usePullRequestTabAsked(places.inApp);

  const copyLink = useGitHubLinkCopy();
  const actions = branchActions(branch, doors, pullRequest.url, places.other, copyLink);
  const card = usePullRequestCard(pullRequest);

  return (
    <div className="agent-published">
      <List label="Pull request" variant={LIST_VARIANT.CARD} fingerTall>
        <RowHintOptions card={card}>
          <ListRow
            leading={
              <PullRequestMark pullRequest={pullRequest} className="pull-request-row-mark" />
            }
            title={pullRequestLabelOf(pullRequest)}
            titleReplayMasked
            meta={
              <span className={PUBLISHED_META_CLASS}>
                {pullRequest.checks === CHECK_SUMMARY.FAILING ? (
                  <span className="agent-published-checks text-danger">{CHECKS_FAILING}</span>
                ) : null}
                {state === undefined ? null : (
                  <span className="agent-published-state">{state}</span>
                )}
                <LinesChanged additions={pullRequest.additions} deletions={pullRequest.deletions} />
              </span>
            }
            hint={{ Hint: RowHint, label: pullRequest.title }}
            onPress={places.press}
            menu={rowMenu(PUBLISHED_THING, actions)}
            more={!coarse}
          />
        </RowHintOptions>
      </List>
    </div>
  );
}

function PublishedSegment({
  docked,
  roomy,
  doors,
}: {
  docked: DockedPullRequest;
  roomy: boolean;
  doors: PublishedDoors;
}): ReactNode {
  const { pullRequest, branch } = docked;
  const places = pullRequestPlaces(pullRequest.url, usePullRequestsOnGitHub(), doors);
  usePullRequestTabAsked(places.inApp);
  const copyLink = useGitHubLinkCopy();
  const actions = branchActions(branch, doors, pullRequest.url, places.other, copyLink);
  const card = usePullRequestCard(pullRequest);

  return (
    <RowHintOptions card={card}>
      <ListRow
        leading={<PullRequestMark pullRequest={pullRequest} className="pull-request-row-mark" />}
        title={pullRequestLabelOf(pullRequest)}
        titleReplayMasked
        meta={
          roomy ? (
            <LinesChanged additions={pullRequest.additions} deletions={pullRequest.deletions} />
          ) : undefined
        }
        hint={{ Hint: RowHint, label: pullRequest.title }}
        onPress={places.press}
        menu={rowMenu(PUBLISHED_THING, actions)}
        more={false}
      />
    </RowHintOptions>
  );
}

export function PublishedChip({
  pullRequest,
  doors,
}: {
  pullRequest: DockedPullRequest["pullRequest"];
  doors: PublishedDoors;
}): ReactNode {
  const places = pullRequestPlaces(pullRequest.url, usePullRequestsOnGitHub(), doors);
  usePullRequestTabAsked(places.inApp);
  const state = pullRequestStateWord(pullRequest);
  const number = pullRequestNumberLabel(pullRequest);

  const settled =
    pullRequest.state === PULL_REQUEST_STATE.MERGED ||
    pullRequest.state === PULL_REQUEST_STATE.CLOSED;

  const checks = settled
    ? undefined
    : checksCount(pullRequest.checks ?? CHECK_SUMMARY.NONE, undefined);

  return (
    <Chip look={CHIP_LOOK.PILL} onClick={places.press}>
      <PullRequestMark pullRequest={pullRequest} className="pull-request-row-mark" />
      <ChipName>{state === undefined ? number : `${number} · ${state}`}</ChipName>
      {checks === undefined ? null : <CountParts parts={checks} />}
    </Chip>
  );
}

export function PublishedBar({
  published,
  docked,
  doors,
}: {
  published: AgentPullRequestAnswer | undefined;
  docked: readonly DockedPullRequest[];
  doors: PublishedDoors;
}): ReactNode {
  const onGitHub = usePullRequestsOnGitHub();

  if (docked.length < 2) {
    return published === undefined || published.pullRequest === null ? null : (
      <PublishedRow pullRequest={published.pullRequest} branch={published.branch} doors={doors} />
    );
  }

  return (
    <div className="agent-published">
      <SplitBar
        label={PUBLISHED_THING}
        items={docked}
        keyOf={(each) => each.pullRequest.url}
        roomy={SEGMENT_ROOMY_EM}
        segment={(each, roomy) => <PublishedSegment docked={each} roomy={roomy} doors={doors} />}
        more={{
          icon: <GLYPH.PULL_REQUEST aria-hidden="true" />,
          words: (count) => `${count} more`,
          label: OTHERS_LABEL,
          entries: (folded) =>
            folded.map((each) => ({
              key: each.pullRequest.url,
              label: pullRequestLabelOf(each.pullRequest),
              replayMasked: true,
              icon: <PullRequestMark pullRequest={each.pullRequest} />,
              detail: pullRequestMarkLabel(each.pullRequest),
              detailPlace: MENU_DETAIL.BESIDE,
              onSelect: pullRequestPlaces(each.pullRequest.url, onGitHub, doors).press,
            })),
        }}
      />
    </div>
  );
}
