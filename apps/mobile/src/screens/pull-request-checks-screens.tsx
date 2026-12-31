import { githubAvatarUrl } from "@repo/features/account-picture";
import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import { CHECK_STATE, type PullRequestCheck } from "@repo/features/agent-wire";
import {
  CHECK_WORDS,
  checksLineOf,
  PULL_REQUEST_READ_WORDS,
} from "@repo/features/pull-request-model";
import { workingTime } from "@repo/features/time-format";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  BAR_TITLE,
  CHECK_LOOK,
  EmptyState,
  FACE_KIND,
  FabricListSection,
  FabricRowForEach,
  FabricRowList,
  GLYPH,
  LIST_LOOK,
  MarkRow,
  StackSubtitle,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { openInSafari } from "../open-link.js";
import {
  type PullRequestKey,
  usePullRequestParts,
  usePullRequestRetry,
} from "../pull-requests/use-pull-request.js";

const CHECKS_TITLE = "Checks";

const CHECKS_PART = [PULL_REQUEST_PART.CHECKS] as const;

const RAN_AT_LEAST_MS = 1_000;

function checkDetail(check: PullRequestCheck): string {
  if (
    check.state !== CHECK_STATE.PENDING &&
    check.startedAt !== null &&
    check.completedAt !== null
  ) {
    const ran = check.completedAt - check.startedAt;

    if (ran >= RAN_AT_LEAST_MS) return workingTime(ran);
  }

  return CHECK_WORDS[check.state];
}

function checkFace(check: PullRequestCheck) {
  const picture = githubAvatarUrl(check.avatarUrl);

  if (picture === undefined) return undefined;

  return { name: check.app ?? check.name, picture, kind: FACE_KIND.APP };
}

export function PullRequestChecksScreen() {
  const {
    workspace = "",
    owner = "",
    name = "",
    number = "",
  } = useLocalSearchParams<{ workspace: string; owner: string; name: string; number: string }>();

  const key: PullRequestKey = {
    workspaceId: workspace,
    repository: `${owner}/${name}`,
    number: Number(number),
  };

  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const parts = usePullRequestParts(key, CHECKS_PART);
  const retry = usePullRequestRetry(key);
  const checks = heldValue(parts.checks)?.pullRequest?.checks;
  const opens = new Set((checks ?? []).flatMap((check) => (check.url === null ? [] : [check.url])));

  const empty =
    checks === undefined ? (
      parts.checks.standing === HELD_STANDING.NEVER_FAILED ? (
        <EmptyState
          title={PULL_REQUEST_READ_WORDS.CHECKS_FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={() => void retry()}
        />
      ) : (
        <EmptyState title={PULL_REQUEST_READ_WORDS.READING_CHECKS} symbol={GLYPH.CHECK} loading />
      )
    ) : checks.length === 0 ? (
      <EmptyState title={PULL_REQUEST_READ_WORDS.NO_CHECKS} symbol={GLYPH.CHECK} />
    ) : undefined;

  return (
    <>
      <Stack.Screen
        options={{
          title: CHECKS_TITLE,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
      <StackSubtitle
        words={checks === undefined ? "" : (checksLineOf(checks) ?? "")}
        leading={regular}
      />
      <FabricRowList
        look={LIST_LOOK.PLAIN}
        empty={empty}
        onRefresh={retry}
        onSelect={(row) => {
          if (opens.has(row)) openInSafari(row);
        }}
      >
        <FabricListSection>
          <FabricRowForEach data={checks ?? []} keyOf={(check) => check.url ?? check.name}>
            {(check) => (
              <MarkRow
                id={check.url ?? check.name}
                mark={CHECK_LOOK[check.state]}
                title={check.name}
                detail={checkDetail(check)}
                standing={CHECK_WORDS[check.state]}
                face={checkFace(check)}
                opens={check.url ?? undefined}
              />
            )}
          </FabricRowForEach>
        </FabricListSection>
      </FabricRowList>
    </>
  );
}
