import { mediaTypeOf } from "@repo/features/conversation-picture-wire";
import {
  GITHUB_IMAGE_BOUNDS,
  GITHUB_IMAGE_SOURCE,
  GITHUB_IMAGE_TYPE,
  type GitHubFileImage,
  type GitHubImage,
  type GitHubImageType,
  isUploadOf,
} from "@repo/features/github-image";
import { sniffPictureType } from "@repo/features/image-signature";
import type { GitHubFailure } from "@repo/github";
import { repositoryParts } from "@repo/wire";
import { Effect, Option, Predicate, Schema, Stream } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import {
  GITHUB_FAILURE,
  GITHUB_USER_AGENT,
  type GitHubBearer,
  GitHubUnavailable,
  readBody,
  readStream,
} from "./github-app.js";

type ImageReadFailure = GitHubFailure | GitHubUnavailable;

export interface ReadImage {
  readonly bytes: Uint8Array;
  readonly contentType: GitHubImageType;
}

const IMAGE_TYPES: ReadonlyMap<string, GitHubImageType> = new Map(
  Object.values(GITHUB_IMAGE_TYPE).map((type) => [type, type]),
);

const RENDERED_SOURCE = /<img\b[^>]*?\ssrc="([^"]+)"/iu;

const ENTITIES = new Map([
  ["&amp;", "&"],
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&#39;", "'"],
]);

const ENTITY = /&(?:amp|lt|gt|quot|#39);/gu;

const RAW_CONTENTS = "application/vnd.github.raw";

function showsSignature(bytes: Uint8Array, type: GitHubImageType): boolean {
  if (type === GITHUB_IMAGE_TYPE.SVG) return new TextDecoder().decode(bytes).includes("<svg");

  return sniffPictureType(bytes) === type;
}

function imageTypeOf(header: string | undefined): GitHubImageType | undefined {
  return IMAGE_TYPES.get(mediaTypeOf(header) ?? "");
}

function signedUploadOf(
  bearer: GitHubBearer,
  fullName: string,
  assetId: string,
): Effect.Effect<Option.Option<string>, GitHubFailure> {
  const rendered = bearer.client.request("POST /markdown", {
    text: `![](https://github.com/user-attachments/assets/${assetId})`,
    mode: "gfm",
    context: fullName,
  });

  return rendered.pipe(
    Effect.flatMap((answer) => Effect.orElseSucceed(readBody(answer, Schema.String), () => "")),
    Effect.map((html) => {
      const spelled = RENDERED_SOURCE.exec(html)?.[1];
      const address = spelled?.replace(ENTITY, (entity) => ENTITIES.get(entity) ?? entity);

      return address !== undefined && isUploadOf(address, assetId)
        ? Option.some(address)
        : Option.none<string>();
    }),
    Effect.catchTags({
      GitHubNotFound: () => Effect.succeed(Option.none<string>()),
      GitHubForbidden: () => Effect.succeed(Option.none<string>()),
      GitHubUnauthorized: () => Effect.succeed(Option.none<string>()),
      GitHubRejected: () => Effect.succeed(Option.none<string>()),
    }),
  );
}

function imageStreamWithin(
  stream: Stream.Stream<Uint8Array, unknown>,
  contentType: GitHubImageType,
): Effect.Effect<Option.Option<ReadImage>> {
  return Effect.gen(function* () {
    const chunks: Uint8Array[] = [];
    let counted = 0;

    const finished = yield* Stream.runForEachWhile(stream, (chunk) => {
      counted += chunk.byteLength;

      if (counted > GITHUB_IMAGE_BOUNDS.MAX_BYTES) return Effect.succeed(false);
      chunks.push(chunk);

      return Effect.succeed(true);
    }).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );

    if (!finished || counted === 0 || counted > GITHUB_IMAGE_BOUNDS.MAX_BYTES) {
      return Option.none();
    }

    const bytes = new Uint8Array(counted);
    let offset = 0;

    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return Option.some({ bytes, contentType });
  });
}

function imageAt(
  address: string,
): Effect.Effect<Option.Option<ReadImage>, GitHubUnavailable, HttpClient.HttpClient> {
  const request = HttpClientRequest.get(address).pipe(
    HttpClientRequest.setHeader("user-agent", GITHUB_USER_AGENT),
  );

  return Effect.scoped(
    Effect.flatMap(HttpClient.HttpClient, (client) =>
      client.execute(request).pipe(
        Effect.mapError(() => new GitHubUnavailable({ reason: GITHUB_FAILURE.TRANSPORT })),
        Effect.flatMap((response) => {
          const contentType = imageTypeOf(response.headers["content-type"]);
          const length = Number(response.headers["content-length"] ?? "0");

          if (response.status !== 200 || contentType === undefined) {
            return Effect.succeed(Option.none<ReadImage>());
          }

          if (length > GITHUB_IMAGE_BOUNDS.MAX_BYTES) {
            return Effect.succeed(Option.none<ReadImage>());
          }

          return imageStreamWithin(response.stream, contentType);
        }),
      ),
    ),
  );
}

function repositoryFile(
  bearer: GitHubBearer,
  fullName: string,
  file: GitHubFileImage,
): Effect.Effect<Option.Option<ReadImage>, GitHubFailure> {
  if (file.repository.toLowerCase() !== fullName.toLowerCase()) {
    return Effect.succeed(Option.none());
  }

  const read = bearer.client
    .request("GET /repos/{owner}/{repo}/contents/{path}", {
      ...repositoryParts(fullName),
      path: file.path.join("/"),
      ref: file.ref,
      headers: { accept: RAW_CONTENTS },
      parseSuccessResponseBody: false,
    })
    .pipe(
      Effect.flatMap((answer) => {
        const headers = answer.headers;
        const length = Number(headers["content-length"] ?? "0");

        if (mediaTypeOf(headers["content-type"]) !== RAW_CONTENTS) {
          return Effect.succeed(Option.none<ReadImage>());
        }

        if (length > GITHUB_IMAGE_BOUNDS.MAX_BYTES) return Effect.succeed(Option.none<ReadImage>());

        return readStream(answer).pipe(
          Effect.flatMap((body) =>
            imageStreamWithin(
              Stream.fromReadableStream({
                evaluate: () => body,
                onError: () => undefined,
              }).pipe(Stream.filter(Predicate.isUint8Array)),
              file.contentType,
            ),
          ),
        );
      }),
      Effect.catchTags({
        GitHubNotFound: () => Effect.succeed(Option.none<ReadImage>()),
        GitHubForbidden: () => Effect.succeed(Option.none<ReadImage>()),
        GitHubRejected: () => Effect.succeed(Option.none<ReadImage>()),
        GitHubUnreadable: () => Effect.succeed(Option.none<ReadImage>()),
      }),
    );

  return Effect.map(
    read,
    Option.filter((image) => showsSignature(image.bytes, image.contentType)),
  );
}

export const githubImage = /* @__PURE__ */ Effect.fn("web/githubImage")(function* (
  bearer: GitHubBearer,
  fullName: string,
  image: GitHubImage,
): Effect.fn.Return<Option.Option<ReadImage>, ImageReadFailure, HttpClient.HttpClient> {
  if (image.source === GITHUB_IMAGE_SOURCE.PUBLIC) return yield* imageAt(image.url);

  if (image.source === GITHUB_IMAGE_SOURCE.FILE) {
    return yield* repositoryFile(bearer, fullName, image);
  }

  const signed = yield* signedUploadOf(bearer, fullName, image.assetId);

  if (Option.isNone(signed)) return Option.none();

  return yield* imageAt(signed.value);
});
