# The screenshot world

Every release's pictures happen in one invented company, so a reader paging
through the changelog sees one team's work go on rather than a new set of
strangers each time. Keep what is here; add to it. A new release brings new
tasks, agents, and pull requests for whatever it shows, written into this
world and recorded below when they are worth keeping. The source of truth
for 0.12.0's data is `staging/shots/`; this file is the part that should
outlive any one release's code.

## Brand

- **The organization is acme.** Its GitHub owner picture is
  `assets/acme-mark.svg`: two peaks, white and `#99f6e4`, on teal `#0f766e`,
  full bleed (the app rounds it). Never a lettered square.
- **The account is Dean Stratakos** (`dean@example.com`, GitHub), photo
  `assets/dean-stratakos.jpg`, embedded as a data URL so no capture reaches
  the network. In a plan's history and bylines he is "You".
- **A mockup inside Vespin** (a Page tab, a picture an agent took) is acme's own
  product, so it takes acme's palette rather than Vespin's: a light, warm
  canvas (`#f3f1ec` behind white cards, `#e2e0da` hairlines, `#1b1d21` text)
  with teal `#0f766e` as its one accent. The product is called Relay
  (`acme.relay.dev`).

## Workspaces

Since 0.13.0 tasks live in workspaces. Dean owns **acme**, where every task
here lives, its GitHub organization `acme` connected, and his own
**Dean's workspace** beside it. acme is listed first, since a fixture run
lists the first workspace. acme's members are Dean (owner), Dana Moreno
(admin), Jordan Lee, Priya Raman (`priya@acme.dev`), and Theo Walsh
(`theo@acme.dev`), with sam@acme.dev invited.

Since 0.14.0 the service lists an account's own workspace first, named by
its owner ("Dean Stratakos", his photo, "Personal workspace"), then the
rest by name: acme (its mark as its photo, 5 members) and **Harbor Labs**, a
team Dean is a member of (4 members, drawn as its letter on its hue). A shot
that needs acme listed chooses it with a step. Teammates without a photo are
drawn by generated one-letter pictures on the pastels below, Theo on
`#a9d3f5`.

## Repositories

| Repository | What it is | Tasks in it |
| --- | --- | --- |
| `acme/relay` | The product: workspaces, members, webhooks | Teammate invitations, Webhook retries, Audit log export, SSO with Okta (archived) |
| `acme/ledger` | Billing | Usage-based billing, Invoice PDF redesign |
| `acme/web` | The marketing site and dashboard shell | Onboarding checklist, Dark mode for the dashboard |

`acme/relay` is TypeScript on Postgres with Drizzle (`src/db/schema/`), Hono
routes (`src/routes/`), React Email templates sent through Postmark
(`src/mail/templates/`), and vitest (`pnpm test src/members`). Its skills
under `.agents/skills/` are `api-routes`, `db-migrations`, `drizzle`,
`email-templates`, `release`, and `testing`.

## The task everything is about

**Teammate invitations** (`acme/relay`): a member invites a teammate by email
and the teammate joins by opening the link. An invite is a `memberships` row
with `state = pending`, `POST /invites` creates it and mails a one-time link,
`/invites/:token` accepts it, and a withdrawn or accepted link reads "This
invite is no longer valid". Open questions it has carried: who may withdraw
an invite (settled: the sender or any admin) and whether a link lasts 7 days
or 14. Its full document, written under every heading of the default
template, is `staging/shots/plan-document.ts`.

Other tasks appear in lists and need only a name, a repository, and an age;
"Usage-based billing" (`acme/ledger`) has a short document of its own for a
shot that opens a task other than this one.

## Coding agents and their pull requests

| Agent | Model | State | Pull request |
| --- | --- | --- | --- |
| Add teammate invitations | Claude Opus 5.5, high | Finished after 19 minutes | #214 "Add teammate invitations", open, checks passing, 9 files +412 −38 |
| Invite emails | GPT-6.1 Sol, high | Running | #216 "Send invite emails through Postmark", draft, +96 −4 |

Other tasks' agents, from 0.13.0: "Meter API calls per workspace" (Usage-based
billing, Claude Sonnet 5.5; its PR is #88 "Record usage events per
workspace" on acme/ledger), "Retry failed webhook deliveries" (Webhook retries,
Claude Opus 5.5; PR #209, merged), and "Build the onboarding checklist"
(Onboarding checklist, GPT-6.1 Sol; PR #131 on acme/web).

Since 0.35.0 Usage-based billing (ACME-40, urgent, in progress) is Theo's,
followed by Dean and Dana, with sub-tasks Daily usage rollup (Theo),
Projected invoice in Settings › Billing (Dana), and 30-day notice email for
plan changes (Priya), and agents Meter API calls per workspace and Show
usage on the invoice. Dean also follows Rotate webhook signing secrets
(Dana's) and Onboarding checklist (Priya's), so the three stand under the
sidebar's Following group.

Subagents: "Find unfiltered membership reads" (Claude Sonnet 5.5, medium),
and Vespin's own "Invite link expiry". The next pull request in this world is
#217. Model ids come from the release's own model catalog, never invented.

## People

Dana Moreno (admin, `dana@acme.dev`), Jordan Lee (member,
`jordan@acme.dev`), and sam@acme.dev, the teammate being invited. Avatars
are initials on soft pastels (`#f2b880`, `#9fd8b4`, `#c7b4f5`).

## Who made what (0.15.0 on)

`team-world.ts` in `staging/releases/v0.15.0.patch` gives acme's tasks their
creators and their agents their starters: Dean created Teammate invitations and
started "Add teammate invitations"; Dana started "Invite emails" and created
Usage-based billing, Webhook retries, and Onboarding checklist; Jordan, Priya,
and Theo created the rest. Later pull requests: #217 "Expire invite links after
7 days" (acme/relay, open), #207 and #209 merged on acme/relay, #131 and #135 on
acme/web, #88, #90, and #91 on acme/ledger. Linear issues are `REL-…` (REL-142
"Invite links last 7 days", In Progress). On
GitHub Dean is `dastratakos`, Dana `danamoreno`, Jordan `jordanlee`. The product
mockups an agent shows are Relay's Members page, invite dialog, and accept page
(`relay-pictures.ts`).

## #214 as a pull request (0.18.0 on)

`pr-214.ts` in `staging/releases/v0.18.0.patch` writes #214 out file by file:
nine files of acme/relay (the memberships migration and schema, `invite.ts`,
`accept.ts`, the invites route, the three reads filtered to active members, and
the invite tests), each patch line by line so its counts are its own, read at
head `4f1c2a9e…`. Dana's review thread sits on `invite.ts` line 21, the
withdraw that clears `invite_token`. 0.19.0's chapters of it, told by Opus 5.5:
Pending memberships (medium risk), Invite, withdraw, accept (high), Count active
members (low), and Other changes (the tests).

## Later agents and questions (0.18.0 on)

- **Expire invite links** (Claude Opus 5.5, high), forked from Add teammate
  invitations at one of its messages, 6 of its 31 steps kept beside Vespin's
  summary of 25, on `luke/expire-invite-links`.
- The Inbox thread "Who may withdraw a pending invite?": Dean answered "The
  sender or any admin" quoting the agent, with Dana's `member-roles.pdf`
  attached, then the agent's reply naming #214, Dana's follow-up, and the
  agent's last word.
- The Invite emails agent's ask "Which invite email should ship?": two Relay
  emails side by side (`invite-email-pictures.ts`: the card with acme's mark
  and Join acme, and the plain one), #216's card, and a Pick one of three,
  "The card, plain text as its fallback" recommended.

## Task keys and the Board (0.19.0 on)

acme's tasks are `ACME-34` to `ACME-53`; Teammate invitations is ACME-42, in
progress, high. `board.ts` in `staging/releases/v0.19.0.patch` gives every task
a status and priority and adds twelve: Expire invite links after 7 days
(ACME-46), Resend an expired invite, Handle Postmark bounces, Rotate webhook
signing secrets, Retry Postmark sends on a 429, and others across the three
repositories.

## The Browser tab (0.23.0 on)

The Invite emails agent's cloud browser is on
`https://acme.relay.dev/invite/7Kq2mWx9`, "Join acme on Relay"
(`relay-pictures.ts`'s accept page), its pointer on Accept invite.

## Sub-tasks, relations, and the queue (0.24.0 on)

`sub-tasks.ts` in `staging/releases/v0.24.0.patch` breaks Teammate invitations
(ACME-42) into five sub-tasks, all Dean's: Pending memberships schema
(ACME-54, done), Invite and accept endpoints (ACME-55, done), Accept page
(ACME-56, in progress), Invite emails through Postmark (ACME-57, todo, blocked
by Dana's Verify acme.dev with Postmark, ACME-58), and Expire invite links
after 7 days (ACME-46), so its ring reads 2/5. Teammate invitations waited on
Members page empty state (ACME-39, done) and holds up Resend an expired invite
(ACME-44) and Handle Postmark bounces (ACME-43). The Invite emails agent runs on
Codex, and while it adds the invite email's plain-text part, Dean has three
follow-ups queued behind its turn (`queue.ts`).

## Automations

From 0.14.0 (behind its experiment): **Morning Sentry triage**, acme's
workspace automation made by Dean, weekdays at 9:00 in the Mac's time zone,
on acme/relay and acme/web, a new agent each run on Claude Sonnet 5.5 high.
Its runs: "Fix invite accept crash on an expired token" (working, a Run now
seconds before the capture), then "Retry Postmark sends on a 429", "Guard an
empty workspace in the members query", "Fix the usage chart crash on a new
workspace", and "Stop double-sending webhook test events", finished.

## Integrations

All twelve of 0.13.0's integrations connected: GitHub 56 tools, Granola 7,
Linear 34, Mercury 9, Neon 27, Notion 14, PostHog 36, Sentry 19, Slack 12,
Supabase 29, Vercel 12, Y Combinator 8 (`shots/integrations-tools.ts` in
`staging/releases/v0.13.0.patch`). An agent's MCP popover may leave a server
switched off or not connected where that is the point.

## Time

Every time is counted back from the capture: the hero task edited 4 minutes
ago, its agent finished 12 minutes ago, siblings from 26 minutes to 4 days,
the archived task 18 days. A running turn started seconds before the capture,
a finished one ran minutes. Yesterday's call ran 12 minutes 41 seconds.

## Added in 0.25.0

- **acme's Slack**: channels `#relay-eng` (on `acme/relay`), `#web` (`acme/web`), `#billing` (`acme/ledger`), `#general` and `#design`, with Vespin's bot connected and `acme/relay` its default repository. In it, Dean's `@Vespin` in `#relay-eng` asked for the accept page to name its workspace ("Join acme on Relay"), which the agent did on #219.
- **Relay's Invite teammates page** (`fixture-stage.ts`'s `SHOT_PAGE`, version 3), the page the Add teammate invitations agent showed: an email field holding sam@acme.dev, Member, a full-width Send invite, and Pending invites for priya@, theo@ and jordan@acme.dev.
- **Inbox items waiting on Dean**: the Invite emails agent's decide on how long an invite link lasts (24 hours, 7 days recommended, 30 days), the Meter API calls agent's to-do to add `STRIPE_METER_KEY` to acme/ledger's secrets, and the Retry failed webhook deliveries agent's notice that #231 is ready for review.

## Added in 0.30.0 to 0.33.0

- **#214's Pull request tab** (`pr-214-live.ts` in `staging/releases/v0.30.0.patch`): open and Ready on `main ← agent/teammate-invitations`, four checks passing (typecheck, lint, test, migrations), Dana's withdraw thread resolved, then her approval "Looks good. Ship it." and Jordan's "Tested the accept page with an expired link too."
- **Dean's plans and keys** (`plans-keys.ts`, 0.31.0), in the order they pay: Claude Max (at its 5-hour limit), Claude Pro, the "acme team key" (`sk-ant-…7Q2m`), and a second Anthropic key (`…c41d`); for Codex, his ChatGPT plan as dean@acme.dev and an OpenAI key. 0.32.0's model menu shows the Max plan paying, 38% of its 5-hour and 61% of its weekly window.
- **Approvals** (0.32.0, 0.33.0): the Add teammate invitations agent runs on Claude Code under Ask for approval. After #214, Dean asked it to migrate his local database (held on `pnpm drizzle-kit migrate`), and later for a test of an expired link (held on `pnpm test src/members`, whose Always allow keeps `pnpm test *`).
- **Dean's machines** (`machines.ts`, 0.33.0): This Mac (Dean's MacBook Pro, running agents), Dean's Mac mini, and the Linux servers `acme-build` and `relay-staging`, all online.
- **Dana's `member-roles.pdf`** (`member-roles-pdf.ts`, rendered from `staging/releases/v0.33.0-member-roles.html`): two pages of who may invite, withdraw, resend, remove, and change roles in a Relay workspace, in acme's teal, which Dean attached to a message asking whether #214 lets a member resend their own invites.

## Added in 0.34.0

- **acme's automations**: Morning Sentry triage (weekdays at 9:00), Update docs after a merge (on a pull request merged into acme/relay's default branch), Dana's Write release notes (on a release published in acme/relay or acme/web), and Dean's own Check Postmark's domain verification, once, a week out at 9:00 (`automations.ts`).
- **acme/relay's run actions**: Dev server (`pnpm dev`, the default), Members tests (`pnpm test src/members`), Seed pending invites (`pnpm db:seed --invites`), and Email previews (`pnpm email:dev`).
- **Issue #231 "Expired invite link shows a 404"** (acme/relay): Dana asked the `vespin-agent` bot to take it, and its agent opened #232 "Show an expired invite link as no longer valid", adding Ask for a new invite (`v0.34.0-github-mention.html`).
- **The Add teammate invitations agent's later lines** (`mention-transcript.ts`): Dean asked it to seed two pending invites on staging, the Update docs after a merge automation sent it #213's rename, Theo's Handle Postmark bounces agent (#222) asked it to keep the state names, and Dana's `@vespin` comment on #214 sent it back to work on the expired link.

## Added in 0.36.0

- **acme's cloud environment** (`sandbox-size.ts`): its sandboxes moved up to 4 vCPUs · 8 GB; its variables are `DATABASE_URL`, `POSTMARK_SERVER_TOKEN`, `SENTRY_AUTH_TOKEN`, and `STRIPE_SECRET_KEY`; every sandbox installs Postgres's and Redis's clients, the Stripe CLI, and pnpm 10.20.0, and acme/ledger and acme/relay each run their own setup (0.29.0's scripts).

## Added in 0.46.0 to 0.51.0

- **The releases' own fixture world, re-skinned**: from 0.46.0 each picture stages the app's in-tree fixture (`--profile inbox`, `tasks`, `agent-terminal`) renamed into acme: Ada Lovelace is Dean, Grace Hopper is Dana Moreno, `ada/*` is `acme/*`, the personal workspace is acme with its mark, and the second workspace is Harbor Labs.
- **Dean's Chief of Staff** (0.48.0): Dean asked it to ship teammate invitations this week, since Dana needs the invite email by Friday; it handed the work to the Release manager, who started Build teammate invitations, and reported #128 waiting on review.
- **acme's GitHub App repositories** (0.48.0): relay, web, and ledger checked; design-system (public), infra, and data-warehouse unchecked.
- **Speed up the members page** (0.47.0): a Codex agent (GPT-6.1 Sol) with the goal "the members page loads in under 200 ms with 5,000 pending invites", not met at 420 ms, adding an index on `memberships (workspace_id, state)`.
- **Relay's Members page** (0.46.0, `staging/releases/v0.46.0.patch`'s `shot-browser-frame.ts`): five members, then Pending invites for sam@acme.dev and rita@acme.dev with Resend and Withdraw; Dean's notes ask Pending invites to show days left, Resend to say when it was last sent, and Invite teammates to gray out at the seat limit.
