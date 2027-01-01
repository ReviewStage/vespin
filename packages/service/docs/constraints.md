# What the service must not break

Each of these fails quietly: no type, lint, or test goes red. Read the group
you are changing.

## Sign-in and tokens

- Never fall from a bad `Authorization` to the cookie. Better Auth leaves the
  cookie valid under a header it did not sign.
- A cookie-only `GET` never settles, ends, or labels a sign-in: a `Lax` cookie
  rides a link from another site.
- `DISABLED_AUTH_PATHS` guards HTTP alone. A server-side `auth.api` call still
  runs, and a create naming `userId` skips the creation rule.
- Never grant an outside MCP client `openid`, or a first-party token
  `vespin:mcp`. Those scopes alone keep each out of the other's routes.
- Fetch MCP client metadata only through `@better-auth/cimd/node`, which
  refuses private addresses and redirects.
- Read a caller's address from `x-real-ip` first. Vercel overwrites it, so it
  cannot be forged.
- Whoever holds `BETTER_AUTH_PROXY_SECRET` can mint sessions.
- Keep `POST /account/claude/login` and `/account/claude/login/finish` refusing.
  Released desktops and iPhones still send them, and a Claude plan connects only
  through a token from `claude setup-token`.

## GitHub

- Refresh a GitHub token under `FOR UPDATE`. A refresh token dies on first use,
  so two refreshes sign the member out.
- Never link an installation from `installation_id` alone. Anyone can forge it.
- Never write a member's own GitHub token into a sandbox: any member may steer
  the agent or open a terminal there.
- Keep `POST /workspaces/github/disconnect` refusing. A released desktop still
  sends it, and it must not remove every installation at once.

## Sandboxes and agents

- An agent's commands can read every credential its launch holds.
- On a cloud machine, write a credential file only in the in-memory folder, and
  open a secret for a command only through `withCredentialFolder` or
  `ranWithCredentialFolder`. They turn swap off and mount the folder in the
  same command, and where that fails the command never runs.
- Upload a credential to a cloud machine only through the `stage` of a
  `ReadiedFolder`, which stands once swap is off.
- Restart a cloud machine whose swap will not turn off only through
  `ranBeforeRunner` or `folderReadyBeforeRunner`, before a launch starts its
  runner. A restart ends every process, empties `/tmp`, and gives `/workspace`
  back to the machine's default user, so the step hands it to `agent` each time.
- Delete every credential file from both homes before a snapshot. Each fork of
  it starts from what it holds.
- A message from another agent, a webhook body, or a GitHub title never grants
  an MCP server.

## Webhooks

- Take a secret in a header, never the URL: request logs keep the query.
- Hand a body to the agent fenced and escaped, as untrusted text. Never log the
  body or the secret.
- Compare `event_time` before deleting a Slack install. A late uninstall must
  not remove a reinstall.
- Never run automations on a Preview. Its database is a copy, so each would fire
  twice.

## Stored data

- Never store, log, trace, or count a dictation's audio or text, a member's
  sound, a push's token or payload, or an integration's account label.
- Serve untrusted bytes under `HOSTED_BYTES_HEADERS`, or an SVG's script runs
  as our origin.
- Never change a stored view choice's shape under its key. Declare a new key.
- Give a new synced setting its own part. An older build writes preferences back
  whole and clears a key it does not know.
- Leave `updated_at` null on a write that carries no preferences, or a Mac that
  never synced takes the empty copy over its own.
- An unknown outcome is not a refusal: a refused call is `output-error`, an
  unknown one `output-available` with its envelope.

## Released clients

- Before dropping an old shape, confirm each client's release is published, the
  TestFlight build included: it has no tag for the check to read.

## Database

- Never call another service inside a transaction.
- `device.last_seen_at` is when a host last came online or went away, not its
  last beat. Beats are in Redis: read them through `device-presence.ts`, or
  inside a transaction read `away_at`.
- `LISTEN` needs `DATABASE_URL_UNPOOLED`. A pooler cannot hold one.
- Give Previews a Redis of their own. Their database is a copy, so the ids in
  their keys are production's and would hold its locks and spend its limits.
- Write a `message_part` row and its message's `revision` in one transaction. A
  transcript read whose cursor is past that revision skips the message, so the
  part is never sent.
- Migrate a database from one process at a time. Nothing serializes two runs.
