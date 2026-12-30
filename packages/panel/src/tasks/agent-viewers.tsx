import { AGENT_VIEWING } from "@repo/features/agent-viewers-wire";
import { ACT_KIND } from "@repo/host/acts";
import { useKeptShownNow } from "@repo/ui";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { askAct } from "../act.js";
import { personActor } from "../actor-model.js";
import { ActorStack } from "../actor-ref.js";
import { useMemberDirectory } from "../member-directory.js";
import { QUERY_ROOT } from "../query-keys.js";

const VIEWERS_WORDS = {
  LABEL: "Also viewing",
  SAYS: "Viewing now",
  UNNAMED: "Someone",
} as const;

const DRAWN_VIEWERS = 3;

function agentViewersQuery(agentId: string, shown: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_VIEWERS, agentId],
    queryFn: () => askAct(ACT_KIND.AGENTS_VIEWERS, { agentId }),
    enabled: shown,
    refetchInterval: AGENT_VIEWING.BEAT_EVERY_MS,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

export function AgentViewers({ agentId }: { agentId: string }): React.JSX.Element | null {
  const { data } = useQuery(agentViewersQuery(agentId, useKeptShownNow()));
  const { members, readerId, former } = useMemberDirectory();
  const viewers = data === undefined || "failure" in data ? [] : data.viewers;

  if (viewers.length === 0) return null;

  const actors = viewers.map(({ userId }) =>
    personActor(
      {
        userId,
        name: members?.find((each) => each.userId === userId)?.name ?? VIEWERS_WORDS.UNNAMED,
      },
      members,
      readerId,
      former,
    ),
  );

  return (
    <ActorStack
      actors={actors}
      drawn={DRAWN_VIEWERS}
      faces={actors.map(() => ({ says: VIEWERS_WORDS.SAYS }))}
      label={VIEWERS_WORDS.LABEL}
    />
  );
}
