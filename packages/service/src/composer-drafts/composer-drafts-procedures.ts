import {
  deleteComposerDraft,
  listComposerDrafts,
  type StoredComposerDraft,
  upsertComposerDraft,
} from "@repo/database/models/composer-drafts";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { COMPOSER_DRAFT_QUERY, type ComposerDraftRow } from "@repo/features/composer-draft-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";

export interface ComposerDraftsProcedureSeams {
  resolveUserId: UserIdResolver;
}

function wireRowOf({ organizationId, updatedAt, ...rest }: StoredComposerDraft): ComposerDraftRow {
  return {
    ...rest,
    workspaceId: organizationId,
    updatedAt: updatedAt.getTime(),
  };
}

export function composerDraftsProcedures(seams: ComposerDraftsProcedureSeams) {
  const signedIn = hosted.composerDrafts.use(accountMiddleware(seams.resolveUserId));

  return {
    list: signedIn.list.effect(function* ({ context, input }) {
      const workspaceId = input[COMPOSER_DRAFT_QUERY.WORKSPACE_ID];

      if (
        workspaceId !== undefined &&
        !(yield* hostedStoreOrUnavailable(isWorkspaceMember(context.userId, workspaceId)))
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      }

      const drafts = yield* hostedStoreOrUnavailable(
        listComposerDrafts(context.userId, workspaceId),
      );

      return { drafts: drafts.map(wireRowOf) };
    }),
    put: signedIn.put.effect(function* ({ context, input }) {
      const written = yield* hostedStoreOrUnavailable(
        upsertComposerDraft(context.userId, {
          organizationId: input.workspaceId,
          placeKey: input.placeKey,
          place: input.place,
          text: input.text,
          choices: input.choices,
          values: input.values,
          steps: input.steps,
          press: input.press,
          revision: input.revision,
          updatedAt: new Date(input.updatedAt),
        }),
      );

      if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return {
        draft: wireRowOf(written.value.draft),
        ...(written.value.txid === undefined ? undefined : { txid: written.value.txid }),
      };
    }),
    remove: signedIn.remove.effect(function* ({ context, input }) {
      const workspaceId = input.query[COMPOSER_DRAFT_QUERY.WORKSPACE_ID];
      const placeKey = input.query[COMPOSER_DRAFT_QUERY.PLACE_KEY];
      const updatedAt = input.query[COMPOSER_DRAFT_QUERY.UPDATED_AT];

      const deleted = yield* hostedStoreOrUnavailable(
        deleteComposerDraft(
          context.userId,
          workspaceId,
          placeKey,
          updatedAt === undefined ? undefined : new Date(updatedAt),
        ),
      );

      if (Option.isNone(deleted)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return {
        workspaceId,
        placeKey,
        ...(deleted.value.txid === undefined ? undefined : { txid: deleted.value.txid }),
      };
    }),
  };
}
