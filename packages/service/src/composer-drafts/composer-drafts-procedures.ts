import {
  type ComposerDraftFileToKeep,
  deleteComposerDraft,
  readComposerDraftFile,
  type StoredComposerDraft,
  upsertComposerDraft,
} from "@repo/database/models/composer-drafts";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { agentAttachmentTypeOf } from "@repo/features/agent-wire";
import {
  COMPOSER_DRAFT_QUERY,
  type ComposerDraftFilePut,
  type ComposerDraftRow,
  isKeptDraftFile,
} from "@repo/features/composer-draft-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { listComposerDrafts } from "../live/reads/composer-drafts.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { attachmentBytes } from "../storage/attachment-bytes.js";
import { putAttachment, withAttachmentUploads } from "../storage/attachment-uploads.js";

const PUT_REFUSAL = {
  FILES_GONE: "files-gone",
  FILES_TOO_LARGE: "files-too-large",
  CLEARED: "cleared",
} as const;

export interface ComposerDraftsProcedureSeams {
  resolveUserId: UserIdResolver;
}

function wireRowOf({
  organizationId,
  updatedAt,
  files,
  ...rest
}: StoredComposerDraft): ComposerDraftRow {
  return {
    ...rest,
    workspaceId: organizationId,
    ...(files === null ? undefined : { files }),
    updatedAt: updatedAt.getTime(),
  };
}

function fileToKeep(file: ComposerDraftFilePut) {
  if (isKeptDraftFile(file)) return Effect.succeed<ComposerDraftFileToKeep>({ id: file.id });
  const contentType = agentAttachmentTypeOf(file.mediaType);

  return Effect.map(
    putAttachment(Buffer.from(file.data, "base64"), contentType),
    (stored): ComposerDraftFileToKeep => ({ stored, name: file.name, contentType }),
  );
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

      return {
        drafts: yield* hostedStoreOrUnavailable(listComposerDrafts(context.userId, workspaceId)),
      };
    }),
    put: signedIn.put.effect(function* ({ context, input }) {
      if (
        !(yield* hostedStoreOrUnavailable(isWorkspaceMember(context.userId, input.workspaceId)))
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      }

      const written = yield* hostedStoreOrUnavailable(
        withAttachmentUploads(
          Effect.flatMap(
            input.files === undefined
              ? Effect.succeed(undefined)
              : Effect.forEach(input.files, fileToKeep),
            (files) =>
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
                ...(files === undefined ? undefined : { files }),
                updatedAt: new Date(input.updatedAt),
              }),
          ),
        ).pipe(
          Effect.catchTags({
            ComposerDraftFileGone: () => Effect.succeed(PUT_REFUSAL.FILES_GONE),
            ComposerDraftFilesTooLarge: () => Effect.succeed(PUT_REFUSAL.FILES_TOO_LARGE),
            ComposerDraftCleared: () => Effect.succeed(PUT_REFUSAL.CLEARED),
          }),
        ),
      );

      if (written === PUT_REFUSAL.FILES_GONE) {
        return yield* Effect.fail(HOSTED_REFUSAL.UPLOAD_NOT_KEPT);
      }

      if (written === PUT_REFUSAL.FILES_TOO_LARGE) {
        return yield* Effect.fail(HOSTED_REFUSAL.REQUEST_TOO_LARGE);
      }

      if (written === PUT_REFUSAL.CLEARED || Option.isNone(written)) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      }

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
    file: signedIn.file.effect(function* ({ context, input }) {
      const workspaceId = input.query[COMPOSER_DRAFT_QUERY.WORKSPACE_ID];
      const fileId = input.query[COMPOSER_DRAFT_QUERY.FILE_ID];

      const found = yield* hostedStoreOrUnavailable(
        Effect.gen(function* () {
          const file = yield* readComposerDraftFile(context.userId, workspaceId, fileId);

          if (Option.isNone(file)) return Option.none();
          const bytes = yield* attachmentBytes(file.value.body);

          return Option.map(bytes, (read) => ({
            name: file.value.name,
            mediaType: agentAttachmentTypeOf(file.value.contentType),
            data: Buffer.from(read).toString("base64"),
          }));
        }),
      );

      if (Option.isNone(found)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return found.value;
    }),
  };
}
