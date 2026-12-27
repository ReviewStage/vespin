import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readCommentThreadFile } from "@repo/database/models/comment-threads";
import { HTTP_METHOD } from "@repo/wire";
import { Effect, Layer, Option, type Scope } from "effect";
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from "effect/http";
import { servedAttachment } from "../http/attachment-response.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  resolvedUserId,
  type UserIdResolver,
  uuidOf,
} from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";

export const COMMENT_FILE_ROUTE = "/api/comments/file";

export const COMMENT_FILE_QUERY = "attachment";

export interface CommentFilesAppSeams {
  resolveUserId: UserIdResolver;
}

type CommentFilesServices = DatabaseServices | HttpServerRequest.HttpServerRequest | Scope.Scope;

const commentFileEndpoint = /* @__PURE__ */ Effect.fn("web/commentFileEndpoint")(function* (
  seams: CommentFilesAppSeams,
): Effect.fn.Return<HttpServerResponse.HttpServerResponse, HostedRefusal, CommentFilesServices> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.GET) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const fileId = yield* uuidOf(request, COMMENT_FILE_QUERY);
  const userId = yield* resolvedUserId(seams, request);

  const found = yield* hostedStoreOrUnavailable(
    readCommentThreadFile(yield* memberDb(userId), fileId),
  );

  if (Option.isNone(found)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return yield* servedAttachment(request, found.value);
});

export function commentFilesApp(seams: CommentFilesAppSeams): WebRoutes<DatabaseServices> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, COMMENT_FILE_ROUTE, hostedRefusing(commentFileEndpoint(seams))),
    hostedNotFoundRoute,
  );
}
