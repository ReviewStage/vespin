# Auth

## The auth group

`src/auth/auth-app.ts` is the auth route group: Better Auth's own `fetch`
handler on the path set the root `vercel.json` routes here, and the hosted
vocabulary's `not-found` on any other path, which nothing routes to this
function. The handler is held as a passthrough rather than described as
endpoints — an `HttpApi` declaring them would be a second copy of a contract
Better Auth already versions, and the first to drift would be the one Vespin
ships. The request handed over is the very `Request` the function was invoked
with, and the answer travels back as a raw body, so the status, the headers,
every `set-cookie`, and the bytes are the handler's own. Nothing is mirrored
onto the `HttpServerResponse` beside it, because the platform writes such a
record onto the answer's own `Headers` and a redirect's are immutable; a HEAD
is the exception, where that record is all the web handler reads, and there
the status and headers are carried and the body dropped.

The organization plugin is served in the group with `ORGANIZATION_OPTIONS`
(`src/auth/auth-policy.ts`): no workspace is deleted, and no signed-in user
creates one (`allowUserToCreateOrganization: false`). Every organization
write a browser could reach is in `DISABLED_AUTH_PATHS` and answers 404,
because a workspace is adopted by its slug, and a session free to create an
organization or rename its own could take a team's slug first. That covers
create, update, delete, check-slug, set-active, member removal, role changes,
leave, every invitation endpoint but the invitee's own `get-invitation` and
`accept-invitation`, which the plugin answers only to an account whose
provider verified the invited address
(`requireEmailVerificationOnInvitation`), and the
team and role endpoints this deployment does not mount. An owner or admin
makes, lists, and cancels invitations through Vespin's own procedures
(`src/accounts/workspace-invitations-procedures.ts`), which write the
plugin's `invitation` rows through the store (`invitation-store.ts`), since
the plugin's own invitation calls take a session, and mail the invitee the link through Resend where
`RESEND_API_KEY` and `INVITE_FROM` are set (`src/accounts/invitation-mail.ts`),
or leave the owner to copy it where they are not. `disabledPaths` is
read by the HTTP router alone, so the server-only `auth.api` calls a hosted
route makes still run, and a create that names a `userId` and carries no
session passes the creation rule as a system action.
`src/auth/auth-database.test.ts` holds both sides with an account signed up through
`auth.api.signUpEmail`.

## The bearer's resolution

`src/auth/bearer.ts` answers effects. `hostedUserId(request, userInfo)`
and `userIdForAuthorization(authorization, userInfo)` each answer
`Effect<Option<string>, Cause.UnknownError>`, and a `UserInfoEndpoint` answers
`Effect<OAuthUserInfo | undefined, Cause.UnknownError>`: the auth service's own
`oauth2UserInfo` is a promise of Better Auth's, so it is wrapped with
`Effect.tryPromise` once, in `src/auth/bearer.ts` itself, beneath
`hostedUserInfo`, and nowhere else; the events group reads the bearer
through the same `accountMiddleware` every other group does. What that
call throws is still one indistinguishable nothing: the resolution recovers
it, so a missing header, an expired token, and a refusing auth service are
the same 401 they always were, and no route repeats the recovery.

Every caller yields it. `resolveHostedUserId`, which the account and tasks
groups are handed as their `resolveUserId`, is Effect-shaped, so each reads the bearer on its own fiber instead
of wrapping a promise in `Effect.promise`.

`resolveHostedUserId` reads a request in a fixed order (`requestUserId`):
where it carries an `Authorization` header at all, the bearer exactly as
`hostedUserId` reads it, and only where it carries none, the browser's
Better Auth session cookie (`resolveBrowserSessionUserId`, handed the cookie
header alone). An `Authorization` that does not verify resolves nobody and
never falls to the cookie beside it, because Better Auth's bearer plugin
leaves the cookie standing under any header it did not sign. So a page on the
deployment's own origin reaches the account routes the desktop does, its
state-changing requests held to that origin by `src/http/origin-guard.ts`
first. The work that reaches an agent's session reaches it for the account
the route resolved from that request, never one the request or a row names,
whether a bearer or a cookie named it (`src/agents/coder-host/runtime-sessions.ts`'s
`routedSessions`): a coding agent's session is answered by the harness its
conversation runs on, and one that ran on eve is refused as ended. What acts for
one device rather than the account takes the bearer alone: the Mac's
commands (`resolveHostedBearerUserId`). The sandbox tunnel and the Browser
tab's live view, and the live socket beside them, resolve with
`resolveRelayUserId`, which takes a bearer, the desktop's or the iPhone's,
whatever `Origin` the upgrade names, since no page can set an `Authorization`
on a WebSocket, and the page's session cookie only where the upgrade carries
no `Authorization` and names one of the deployment's own origins
(`src/http/relay-upgrade.ts`). Because a tab opened on a byte route now
carries the cookie, every byte a member, an agent, or GitHub wrote is served
under `HOSTED_BYTES_HEADERS` (`src/http/http-effect.ts`), whose sandboxed
policy keeps an SVG's script from running as this origin.

## The admin resource

`src/admin/admin-procedures.ts` is the dashboard's resource on the hosted
oRPC router (`admin` in `src/orpc/router.ts`): its reads and the Users tab's
one star write, PUT to set it and DELETE to take it back, each a procedure
of `@repo/features/contract`'s `admin` contract, whose addresses are
`ADMIN_ROUTE_PATH` in `@repo/features/admin-wire` — the same constants the
page's browser client asks through, so an address cannot drift between the
two ends. A method an address does not answer is the handler's 405 before
anything else runs.

What the resource owns is the gate, and only the gate: `src/admin/gate.ts`
is the middleware on the resource's implementer, so it runs before oRPC
reads a procedure's input — an auth seam that throws is a 503 rather than a
crash, an anonymous request is a 401 the page answers with a sign-in, and a
signed-in non-admin is a 403 it answers with a plain refusal — and takes the
resolver rather than reaching for it, because the real one is Better Auth
and a gate this much depends on has to be exercisable without a database.
The resolver answers an effect, so the one promise behind it is
`getSession`'s own, wrapped with `Effect.tryPromise` where
`src/admin/admin-route.ts` builds the seam and nowhere in the gate; a
resolution that failed, however it failed, is the same 503. Each read still
answers for its own parameters with its own refusals (`invalid-window`,
`missing-user-id`, …, in `src/admin/http-effect.ts`), which the hosted
handler answers as `{ error: slug }` under their own statuses, and its
answer is written as the read built it. `src/admin/admin-route.ts` is the
one place that hands the resource this deployment's real session resolver
(over the auth service's `api` the web route hands it, read from the
request's one credential, `src/auth/session-credential.ts`),
database, and integration presence booleans. Every query behind it is an
effect over the ambient `SqlClient`, and so is every seam the resource is
handed (`AdminSeamEffect` in `src/admin/seam.ts`): each read composes its
query into the answer it is already building, and the edge serving the
request is the one place the client behind it is provided, so the file names
no database and runs nothing at all: the roster's scope and search
conditions are builder predicates and Drizzle `sql` fragments rather than
concatenated text, and the search term stays a bound parameter with its own
wildcards escaped.

Every admin answer is viewer-gated account data, refusals included, so the
gate marks each one `no-store` through the context's response headers before
anything else; only the handler's own 405, answered before the gate, carries
none.
