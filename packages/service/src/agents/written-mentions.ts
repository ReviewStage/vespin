import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { type Mention, mentionMarkdown } from "@repo/features/mention-link";
import { Effect, Option } from "effect";

export const workspaceStepOf = (
  userId: string,
  workspaceId: string,
): Effect.Effect<string, StoreFailure, DatabaseServices> =>
  Effect.map(
    workspaceOf(userId, workspaceId),
    (found) => Option.getOrUndefined(found)?.slug ?? workspaceId,
  );

export const agentLink = (userId: string, organizationId: string, agentId: string) =>
  Effect.map(workspaceStepOf(userId, organizationId), (step) =>
    linkOf({ kind: LINK_DESTINATION.AGENT, agentId }, step),
  );

export const workspaceNamingOf = (
  userId: string,
  workspaceId: string,
): Effect.Effect<
  { readonly step: string; readonly name: string },
  StoreFailure,
  DatabaseServices
> =>
  Effect.map(workspaceOf(userId, workspaceId), (found) => {
    const workspace = Option.getOrUndefined(found);

    return { step: workspace?.slug ?? workspaceId, name: workspace?.name ?? "" };
  });

export function writtenMention(mention: Mention, name: string, workspace: string): string {
  return mentionMarkdown(mention, name, { workspace, repository: null });
}
