/**
 * workspace-sandbox-size.ts -- a workspace's cloud sandbox size as the panel reads and chooses it: the vCPUs its agents' sandboxes open with.
 *
 * The size is the host's held read of it
 * (`LIVE_READ.WORKSPACE_SANDBOX_SIZE`), drawn at once from what the device
 * kept, asked again as a teammate chooses another, and a choice is drawn
 * over it the moment it is asked, taken back where the service refuses it.
 * A place may also ask it of the service through the host
 * (`sandboxSizeQuery`), and a choice answers the size as it then stands,
 * which is laid over that read at once, so every place drawing it agrees.
 */

import { type SandboxVcpus, sandboxVcpusOf } from "@repo/features/sandbox-size";
import type { WorkspaceSandboxSizeAnswer } from "@repo/features/workspace-sandbox-size-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { type QueryClient, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { askAct, sendAct } from "./act.js";
import { sandboxSizeHeldQuery, sandboxSizeRetryMutation, useHeld } from "./live-reads.js";
import { QUERY_ROOT } from "./query-keys.js";

/** The workspace's sandbox size, read as a place drawing it opens and on Try again. */
export function sandboxSizeQuery(workspaceId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_SANDBOX_SIZE, workspaceId],
    queryFn: () => askAct(ACT_KIND.WORKSPACE_SANDBOX_SIZE_READ, { workspaceId }),
    retry: false,
  });
}

/** The size as a place draws it: its vCPUs once read, whether its read failed with what it failed with, and its Try again. */
export interface SandboxSizeRead {
  /** Whether it was read: an answer stands, kept or the service's. */
  readonly read: boolean;
  /** The vCPUs its sandboxes open with; none while unread, or where the service answered a size this build does not offer. */
  readonly vcpus: SandboxVcpus | undefined;
  /** Whether it was never read and its read failed. */
  readonly failed: boolean;
  /** What the read failed with, which its report reads. */
  readonly error: unknown;
  readonly retry: () => void;
}

/** A size answered as the panel draws it: one this build does not offer reads as none. */
function vcpusOf(answer: WorkspaceSandboxSizeAnswer | undefined): SandboxVcpus | undefined {
  return answer === undefined ? undefined : sandboxVcpusOf(String(answer.vcpus));
}

/** The workspace's sandbox size, where `wanted`: the host's held read. */
export function useSandboxSize(workspaceId: string, wanted = true): SandboxSizeRead {
  const held = useHeld(sandboxSizeHeldQuery(wanted ? workspaceId : undefined));
  const { mutate: retryHeld } = useMutation(sandboxSizeRetryMutation());
  const answer = heldValue(held);

  return {
    read: answer !== undefined,
    vcpus: vcpusOf(answer),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    error: held,
    retry: () => retryHeld({ workspaceId }),
  };
}

/** A choice's answer drawn over the read, a read still under way canceled first so its older size cannot land over it. */
async function drawAnswer(
  queries: QueryClient,
  workspaceId: string,
  answer: WorkspaceSandboxSizeAnswer,
): Promise<void> {
  const { queryKey } = sandboxSizeQuery(workspaceId);
  await queries.cancelQueries({ queryKey, exact: true });
  queries.setQueryData(queryKey, answer);
}

/** An owner's or admin's choice of the workspace's sandbox size, its answer drawn over the read at once; a member's is refused as not permitted. */
export function useChooseSandboxSize(workspaceId: string) {
  const queries = useQueryClient();

  return useMutation({
    mutationFn: (vcpus: SandboxVcpus) =>
      sendAct(ACT_KIND.WORKSPACE_SANDBOX_SIZE_PUT, { workspaceId, vcpus }),
    onSuccess: (answer) => drawAnswer(queries, workspaceId, answer),
  });
}
