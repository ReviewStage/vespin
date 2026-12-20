import type { AgentPullRequest } from "@repo/features/agent-wire";
import {
  PULL_REQUEST_CHAPTERS_CALL_FAILURE,
  type PullRequestChaptersAnswerView,
} from "@repo/features/pull-request-chapters-view";
import {
  REPOSITORY_PULL_REQUEST_CALL_FAILURE,
  type RepositoryPullRequestParams,
  type RepositoryPullRequestWriteAnswerView,
} from "@repo/features/pull-request-view";
import type { PullRequestActionRequest } from "@repo/features/pull-request-write-wire";
import { ACT_KIND } from "@repo/host/acts";
import { createContext, useContext, useMemo } from "react";
import { isDemoRefusal, sendAct } from "../act.js";
import type { WritePlace } from "./pull-request-writes.js";

export interface PullRequestSource {
  readonly pullRequest: RepositoryPullRequestParams;
  readonly place: WritePlace;
  readonly published: AgentPullRequest | undefined;
  readonly generateChapters: () => Promise<PullRequestChaptersAnswerView>;
  readonly write: (
    request: PullRequestActionRequest,
  ) => Promise<RepositoryPullRequestWriteAnswerView>;
}

const PullRequestSourceContext = createContext<PullRequestSource | undefined>(undefined);

export const PullRequestSourceProvider = PullRequestSourceContext.Provider;

export function usePullRequestSource(): PullRequestSource | undefined {
  return useContext(PullRequestSourceContext);
}

type WorkspaceScopes = Map<string, Map<number, string>>;

const writeScopes = new Map<string, WorkspaceScopes>();

export function writeScopeOf(pullRequest: RepositoryPullRequestParams): string {
  const repository = pullRequest.repository.toLowerCase();
  const ofWorkspace: WorkspaceScopes = writeScopes.get(pullRequest.workspaceId) ?? new Map();
  writeScopes.set(pullRequest.workspaceId, ofWorkspace);
  const ofRepository = ofWorkspace.get(repository) ?? new Map<number, string>();
  ofWorkspace.set(repository, ofRepository);
  const held = ofRepository.get(pullRequest.number);

  if (held !== undefined) return held;
  const made = crypto.randomUUID();
  ofRepository.set(pullRequest.number, made);

  return made;
}

const CHAPTERS_UNANSWERED: PullRequestChaptersAnswerView = {
  failure: PULL_REQUEST_CHAPTERS_CALL_FAILURE.UNANSWERED,
};

function repositoryPullRequestWrite(
  pullRequest: RepositoryPullRequestParams,
): PullRequestSource["write"] {
  return (request) =>
    sendAct(ACT_KIND.PULL_REQUESTS_ACTION, { ...pullRequest, request }).catch(
      (cause: unknown): RepositoryPullRequestWriteAnswerView => {
        if (isDemoRefusal(cause)) throw cause;

        return { failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.UNANSWERED };
      },
    );
}

export function usePullRequestSourceOf(
  pullRequest: RepositoryPullRequestParams,
  place: WritePlace,
  published: AgentPullRequest | undefined,
): PullRequestSource {
  const { workspaceId, repository, number } = pullRequest;

  const doors = useMemo(() => {
    const named = { workspaceId, repository, number };

    return {
      pullRequest: named,
      generateChapters: () =>
        sendAct(ACT_KIND.CHAPTERS_REPOSITORY_GENERATE, named).catch(
          (): PullRequestChaptersAnswerView => CHAPTERS_UNANSWERED,
        ),
      write: repositoryPullRequestWrite(named),
    };
  }, [workspaceId, repository, number]);

  const { taskId } = place;
  const held = useMemo(() => ({ taskId }), [taskId]);

  return useMemo(() => ({ ...doors, place: held, published }), [doors, held, published]);
}
