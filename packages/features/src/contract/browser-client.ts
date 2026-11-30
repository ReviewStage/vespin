/**
 * browser-client.ts -- the hosted contract's oRPC client for a page of the site, on the browser's own session.
 *
 * An `OpenAPILink` over `hostedContract` whose transport is the page's own
 * `fetch`, read when each call is made, sending the session cookie
 * (`credentials: "include"`) and nothing of `accountCall`: a page has no
 * bearer to read, renew, or hold. Every call names the page's build, as
 * every other call to the service does (`client-identity.ts`). A body is
 * JSON, which the link sends as `application/json`.
 *
 * The link reads the wire as the service writes it (`contract/errors.ts`): a
 * success whose procedure declares its wire schema is decoded with that
 * schema, a key a newer service added dropped as `readServiceAnswer` drops
 * one; a success that declares none is handed over as it was read. Every
 * other status is a refusal, read into its status and the slug its body
 * carries where it carries one ({@link browserRefusal}), since a page words
 * a refusal by its status as often as by its slug.
 *
 * A redirect is followed, as the pages' own `fetch` followed one, and an
 * answer that arrived through one is refused as {@link BrowserRedirected}:
 * something in front of the service answered, such as a Preview's
 * deployment protection, and its body is a login page rather than the
 * service's.
 */

import { type Client, createORPCClient, ORPCError } from "@orpc/client";
import type { InferSchemaInput, ProcedureContract } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi/fetch";
import type { UnparsedWireValue } from "@repo/wire";
import { Result, Schema } from "effect";
import { type ClientIdentity, clientHeaders } from "../client-identity.js";
import { readServiceAnswer } from "../service-wire.js";
import { hostedContract } from "./index.js";
import { outputWireSchema } from "./output-schema.js";

/** The answer arrived through a redirect, so something in front of the service answered it. */
export class BrowserRedirected extends Error {
  override readonly name = "BrowserRedirected";
}

/** The service answered a success its procedure's wire schema does not read. */
class BrowserAnswerUnread extends Error {
  override readonly name = "BrowserAnswerUnread";
}

/** A refusal as a page reads it: its status, and the slug its body carries where it carries one. */
export interface BrowserRefusal {
  readonly status: number;
  readonly error: string | undefined;
}

/** The refusal an `ORPCError` carries as its cause, as the link reads it. */
class BrowserRefused extends Error {
  override readonly name = "BrowserRefused";
  constructor(readonly refusal: BrowserRefusal) {
    super(`The service refused with ${refusal.status}`);
  }
}

/**
 * Each procedure as the link answers it: the output as the wire schema
 * decodes it, so its type is the schema's own (the contract declares the
 * schema flipped, which oRPC would read as the encoded side).
 */
type BrowserLinkClient<Router> =
  Router extends ProcedureContract<infer InputSchema, infer OutputSchema, infer _Errors>
    ? Client<
        Record<never, never>,
        InferSchemaInput<InputSchema>,
        InferSchemaInput<OutputSchema>,
        unknown
      >
    : { readonly [Key in keyof Router]: BrowserLinkClient<Router[Key]> };

/** Every hosted procedure, as a page asks it. */
export type BrowserClient = BrowserLinkClient<typeof hostedContract>;

const isRefusalBody = Schema.is(Schema.Struct({ error: Schema.String }));

/** One request on the page's own `fetch`, with its cookies and the headers naming its build, a redirect followed and refused. */
async function sent(
  url: string,
  init: RequestInit,
  named: Readonly<Record<string, string>>,
): Promise<Response> {
  const headers = new Headers(init.headers);

  for (const [name, value] of Object.entries(named)) headers.set(name, value);

  const response = await globalThis.fetch(url, {
    ...init,
    headers,
    credentials: "include",
    redirect: "follow",
  });

  if (response.redirected) throw new BrowserRedirected("The answer arrived through a redirect");

  return response;
}

/** The hosted contract's client for a page, naming the page's build on every call. */
export function browserClientNamed(identity: ClientIdentity): BrowserClient {
  const named = clientHeaders(identity);

  const link = new OpenAPILink<Record<never, never>>(hostedContract, {
    fetch: (url, init) => sent(url, init, named),
    customErrorResponseBodyDecoder: (body, response) =>
      new ORPCError("REFUSED", {
        cause: new BrowserRefused({
          status: response.status,
          error: isRefusalBody(body) ? body.error : undefined,
        }),
      }),
    interceptors: [
      async ({ next, path }) => {
        const output = await next();
        const wire = outputWireSchema(path);

        if (wire === undefined) return output;
        // SAFETY: the link's serializer read the output out of the response's JSON text.
        const read = readServiceAnswer(wire)(output as UnparsedWireValue);

        if (Result.isFailure(read)) throw new BrowserAnswerUnread("The answer did not read");

        return read.success;
      },
    ],
  });

  return createORPCClient<BrowserClient>(link);
}

/** The refusal a call failed with, or nothing where it failed before any status. */
export function browserRefusal(cause: unknown): BrowserRefusal | undefined {
  return cause instanceof ORPCError && cause.cause instanceof BrowserRefused
    ? cause.cause.refusal
    : undefined;
}
