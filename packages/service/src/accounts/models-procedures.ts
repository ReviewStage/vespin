/**
 * models-procedures.ts -- the models a coding agent may run on, as the Start menu and Settings offer them.
 *
 * `GET /api/models` answers the instance's cached read of AI Gateway's
 * public catalog, filtered to what we offer (`packages/service/src/providers/model-catalog.ts`):
 * each model's id, name, provider, the efforts it lists, and its two
 * context windows where it offers a choice of them. The catalog is
 * public and the same for every account, but what an account is offered
 * of it is not quite: where Anthropic said the organization of the key the
 * account's agents run on, its own or ours, was never granted fast mode,
 * Anthropic's fast versions are withheld, each base model saying so. So the
 * caller is resolved first, and the read is answered to a signed-in
 * desktop alone. Cursor's models follow the catalog's for an account with
 * Cursor agents on, and only to a client built to read Cursor as a provider
 * (`cursor-models.ts`): an older one would refuse the whole answer over
 * one. Gemini's follow them for a member any of whose workspaces has Gemini
 * on, on a client from `HOSTED_API_VERSION` 12 on (`gemini-models.ts`). A
 * catalog the instance cannot
 * read, or a store that cannot say which keys are the account's, is an
 * outage, answered as unavailable for the caller to ask again.
 */

import { accountExperimentOn } from "@repo/database/models/account-store";
import { failureKind } from "@repo/runtime/effect";
import { EXPERIMENT } from "@repo/settings";
import { Effect } from "effect";
import {
  accountFastOffer,
  macOffers,
  markedUnconnected,
} from "../agents/coder-host/agent-runtime-choice.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  CursorModelCatalog,
  macsWithCursor,
  withCursorModels,
} from "../providers/cursor-models.js";
import { geminiOfferedTo, withGeminiModels } from "../providers/gemini-models.js";
import { ModelCatalog, offeredToAccount } from "../providers/model-catalog.js";

export interface ModelsProcedureSeams {
  resolveUserId: UserIdResolver;
}

/** The models resource: its one read, to a signed-in caller. */
export function modelsProcedures(seams: ModelsProcedureSeams) {
  return {
    list: hosted.models.list.use(accountMiddleware(seams.resolveUserId)).effect(function* ({
      context,
    }) {
      const catalog = yield* ModelCatalog;

      const models = yield* catalog.read.pipe(
        Effect.tapError((unavailable) =>
          Effect.logWarning(
            `the model catalog could not be read: ${failureKind(unavailable.cause)}`,
          ),
        ),
        Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
      );

      const fastOffer = yield* hostedStoreOrUnavailable(accountFastOffer(context.userId));

      const cursorOn = yield* hostedStoreOrUnavailable(
        accountExperimentOn(context.userId, EXPERIMENT.CURSOR),
      );

      // Cursor's own list is read with the account's key only where it is offered at all.
      const cursorModels = cursorOn
        ? yield* (yield* CursorModelCatalog).forAccount(context.userId)
        : [];

      const geminiOffered = yield* geminiOfferedTo(context.userId, context.request);

      const offered = withGeminiModels(
        withCursorModels(offeredToAccount(models, fastOffer), cursorOn, cursorModels),
        geminiOffered,
      );

      const macs = macsWithCursor(
        yield* hostedStoreOrUnavailable(macOffers(context.userId)),
        cursorOn,
      );

      return {
        models: yield* hostedStoreOrUnavailable(markedUnconnected(context.userId, offered)),
        ...(macs.length > 0 && { macs }),
      };
    }),
  };
}
