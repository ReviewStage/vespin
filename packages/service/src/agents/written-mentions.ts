import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { workspaceOf } from "@repo/database/models/workspace-store";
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
