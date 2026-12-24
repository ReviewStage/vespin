# The Vespin GitHub App

"Sign in with GitHub" is the Vespin GitHub App's user authorization: the
provider's client is the App's (`GITHUB_APP_CLIENT_ID`,
`GITHUB_APP_CLIENT_SECRET`, read by `authSecrets` in `src/auth/auth-deployment.ts`;
the admin dashboard's "GitHub sign-in" row reads the same client), so the
token a sign-in leaves on the `account` row is a GitHub App user token, which
reaches only the repositories where the App is installed and the user
has access, under the App's registered permissions (metadata read; contents,
pull requests, issues, and discussions read and write; checks, commit
statuses, and Actions read; email addresses read). The same token is GitHub's
integration's grant ("GitHub's grant" under Integrations). An account that
signed in through the OAuth App before this is the same GitHub user id, so
Better Auth signs it in to the user it already has and
(`updateAccountOnSignIn`) replaces the row's tokens with the App's;
`src/auth/auth-github-sign-in.test.ts` holds that. The App's user tokens expire
after eight hours and come with a refresh token good for six months; Better
Auth stores both sealed under `BETTER_AUTH_SECRET` (`encryptOAuthTokens`), with
their expiries beside them. Better Auth's own `/get-access-token` and
`/refresh-token` endpoints are not served (`DISABLED_AUTH_PATHS`): nothing
hands a browser the GitHub token, and the one reader of it is the server.

That reader is `src/github/github-app.ts`, the `GitHubApp` service the web
runtime builds beside `HostedEnvironment` from `GITHUB_APP_ID`,
`GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`,
`GITHUB_APP_PRIVATE_KEY` (the PEM; newlines flattened to `\n` by a dashboard
paste are restored), and `BETTER_AUTH_SECRET`. A deployment missing any of
them still builds the service, and every read of it answers
`GitHubAppNotConfigured` naming what was missing, so a bundle loads with
nothing configured. The service holds no client: its GitHub reads run on the
ambient `HttpClient` and its rows on the ambient `SqlClient`, so
`src/github/github-app.test.ts` stands a fake at the GitHub boundary and PGlite
beneath it. `appJwt` is the App speaking as itself, RS256 under the private
key, issued a minute back and good for eight; it is what `installation(id)`
reads `GET /app/installations/{id}` with, so an id GitHub hands the Setup URL
is confirmed as this App's own or answered as none, and what every
installation token is minted under (`POST
/app/installations/{id}/access_tokens`). `userToken(userId)` is the signed-in
user's token off the row, unsealed, read wherever Vespin acts on GitHub as
the developer: GitHub's MCP server (`src/integrations/github-integration.ts`),
the check that the developer may push and the co-author line on their agent's
commits (`src/agents/coder-host/checkout.ts`), the pull request an agent opens
as them (`src/agents/coder-host/pull-request.ts`), and the pull-request
changes a member presses (`src/agents/pull-request-write.ts`); a token
within a minute of its expiry is refreshed first at GitHub's token endpoint on the App's client, and the
fresh pair is re-sealed in place, inside one transaction under `FOR UPDATE`
on the row, because GitHub retires a refresh token the moment it is used.
GitHub answers a refused refresh with status 200 and an `error` body, which
is read as `GitHubSignInRequired`, as is a row with no GitHub account, a row
from before the App, an expired refresh token, or a token that will not open
under this deployment's secret. No checkout, listing, or task's reach of a
repository takes that token: those are an installation's, or a member's own
personal access token's, below.

A workspace's repositories are those an owner or admin checked among what the
installations of the App connected to it grant
(`src/github/github-installations.ts`), one installation per GitHub account,
and those its members added on their own GitHub personal access token
(`github_personal_token`). A new installation starts with none checked, and a
repository GitHub grants later stays unchecked. A check is `app_checked_at`
on the repository's `workspace_repository` row, held by GitHub's id, so a
rename keeps it.
A token minted for a whole workspace names the checked repositories, so one
GitHub grants while it lives stays out of its reach. GitHub names at most 500
on a token, so past that it names the 500 updated last.

Moving an installation to another workspace moves its checks with it.

An installation linked before repositories were chosen has a null
`app_checks_carried_at`: it
reached every repository but the workspace's
`workspace_unchecked_app_repository` rows. The first time its repositories are
listed, `carryOverUnchecked` checks every one the listing holds but those, only
while that is still null. A listing that fails changes nothing.

No member's sign-in is asked what it reaches, so a member who never signed in with GitHub reads, plans, and starts
agents on the installations' repositories all the same. Where no
installation reaches a repository, the acting member's own token may
(`src/github/workspace-repository.ts`): an agent acts as its starter only
where it recorded the token's access (`GITHUB_ACCESS.TOKEN`), so one on the
App never falls back to anyone's token, and an automation acts as no member.
`/api/github/token-repositories` (`src/github/github-procedures.ts`) lists
the repositories added that way, adds one only where the member's token may
push to it, and removes one for whoever added it or a workspace owner or
admin. `PUT /api/github/app-repositories` checks or unchecks one of the App's
repositories for an owner or admin, and `/api/github/app-repositories/set`
several at once, with those to uncheck in the same write under
`alsoUnchecked`; both answer the listing. `/api/github/token-repositories/set`
takes `alsoRemoved` the same way. The app saves a whole selection through the
two `/set` paths; the single paths stay for released apps, and the CLI adds
and removes token repositories one at a time. A workspace with nothing connected and nothing added has none. `workspaceRepositories(organizationId)` reads
every installation the workspace holds from GitHub, mending each stored
status, skips one GitHub no longer knows or its account suspended, mints a
token for each listing alone (`metadata: read`), and pages `GET
/installation/repositories` a hundred at a time until a page comes back
short; the listings are one list, most recently updated first, each
repository once however GitHub cases its name. One listing GitHub does not
answer, or is still answering full pages of at the bound (`PAGING`, fifty
pages), fails the whole read as unavailable or unreadable rather than
answering the rest; none where no installation is running.
`workspaceRepository(organizationId, "owner/name", member)` is the check a
task's repository passes before it is kept: the workspace's own installation
on the owner reaches it first, found by its stored login first and then by
GitHub's own reading of the rest, so the listing is paged only
for that one and only as far as the page the repository is on, the name is
matched the way GitHub folds case, and what is answered is the full name as
GitHub spells it, with the access that reached it, the App's or the token's.
Only where no installation reaches it is the member's own token read
(`GET /repos/{owner}/{name}`), which reaches a repository that token may push
to, and a refusal then says whether GitHub refused the token, wants it
authorized for SSO, does not show it the repository, or does not let it push.
`repositoryReadToken(organizationId, "owner/name", member)` is the
same check followed by one token for that repository: the App's, naming it
alone and `contents: read`, or the member's own where only their token
reaches it, answered sealed beside the repository as GitHub spells it, or
none where neither does. It is
what the checkout in Vespin's sandbox reads through
(`src/agents/repository-shell.ts`), and the File tab, the tree, and the skills
beside it. `repositoryPullRequestToken` adds `pull_requests: read` and
`repositoryWriteToken` cuts contents and pull requests write, each with CI
read beside it where the installation grants it; `appBot(token)` reads the
App's bot user (`GET /users/<slug>[bot]`) on a token, which is who an
agent's commits are by where the App is their author. An agent whose author
is `AGENT_AUTHOR.DEVELOPER` (the developer's sign-in may push) or
`AGENT_AUTHOR.TOKEN` (their own token reached the repository)
(`@repo/features/agent-wire`) commits as the developer, and the bot is
only its `Co-authored-by` line (`agentCoAuthor` in
`src/agents/coder-host/checkout.ts`). A task's repository is reached
through its task's workspace, read afresh at each use, so an installation
suspended, removed, or reinstalled decides the very next read.

An agent on a member's own machine (a host) is handed no GitHub token by the
service, as a sandbox's agent is: its host runs
every agent in a repository on the machine's own GitHub sign-in, the machine
user's `gh` login, Git credential helper and settings, and SSH keys and agent.
**Such an agent acts as whoever is signed in on that machine, with everything
that sign-in reaches, not one repository.** Before the repository is made, the
host checks that the sign-in reaches it. Where it doesn't, the host settles the
launch unstarted with the reason `github-sign-in` (`DEVICE_LAUNCH_UNSTARTED`),
which the transcript words as signing in with `gh auth login` or setting up
SSH. Only a host that registered `DEVICE_CAPABILITY.GITHUB_SIGN_IN`, which every
host does now, is started on (refused as `LOCAL_AGENT_REFUSAL.GITHUB_SIGN_IN` by
`agentMachineChoice`) or launched (`device-machine.ts`'s `launchRunner`) an
agent in a repository, since an older host would ask for a token the service
never hands a device.

`GET /api/github/repositories` (`src/github/github-procedures.ts`, on the
hosted oRPC router) is that
listing under the account bearer, answered as
`packages/features/src/github-repositories-wire.ts` declares it: `installed`,
whether the workspace has an installation connected, `repositories` (owner,
name, full name, default branch, private, when GitHub last saw it change,
and `access`, `app` or `token`: the installations' listing, then the
repositories added on a token that the member's own token also lists),
`unchecked` (what the installations grant that is not checked), `addable` (the
repositories the member's own token may push to that the
workspace lists nowhere yet, which Settings › Workspace's Add repository
offers), and `installationUrl`. Nothing is stored. A `workspaceId` query
names the workspace the listing is for, to a member of it; none named is the
account's first workspace. One the account is not in is `not-found`
(404), and the query given twice is `invalid-request`. A GitHub or a store
the service could not reach is `unavailable`.
`GET /api/github/repositories/tree` and `GET /api/github/repositories/skills`
read one repository of that installation for a place no task names, such as
an agent an automation started: the `workspaceId` and `repository` queries
name it, each exactly once, and the answer is a task's own tree or skills
read (`src/tasks/task-tree.ts`, `src/tasks/task-skills.ts`), through the
same reach, to a member of the workspace; a repository the installation does
not reach is refused as `not-reachable`, as a task's is.
`GET /api/github/repositories/pull-request` reads one pull request of such a
repository by the `number` query beside those two, for a link to it to draw:
its number, title, page, and state (`src/github/pull-requests.ts`), on a
token minted for that one repository; a repository the installation does not
reach and a number it holds no pull request under both answer
`{ pullRequest: null }`.
`GET /api/github/repositories/issue` reads one issue the same way
(`src/github/issues.ts`), its state `open`, `closed`, or `not-planned`, on a
token minted for that one repository with `issues: read` alone; an
installation that does not grant the App issues mints nothing and answers
`{ issue: null }`, as an unreached repository, a pull request's number, a
missing number, and a repository with its issues turned off do.
`src/github/github-repositories-procedures.test.ts` holds the route and
`src/github/github-app.test.ts` the reads beneath it, over
`src/testing/github-app-fake.ts`.

Installing the App is browser navigations in `src/github/github-install-app.ts`,
none carrying an account bearer. `GET /api/github/install` sends the browser
to `https://github.com/apps/<slug>/installations/new`, where the developer
installs the App on an account or organization and chooses its repositories.
The App's registered Setup URL, with "Redirect on update", is
`https://vespin.dev/api/github/installed`: GitHub lands the browser there
with `installation_id` and `setup_action`, and the route sends it on to
`/github-installed?status=…` with one word from `GITHUB_INSTALL_STATUS`
(`@repo/features`). Without a `state`, the route confirms the installation
through `installation(id)` as the App and links nothing: `installed`,
`updated`, `requested` (a member asked an organization's owner, so there is
no installation yet), `not-found`, or `unavailable`.

With a `state`, the install began as a workspace's connect, and the route
never trusts `installation_id` alone: GitHub's guidance is that anyone can
put any id on the Setup URL, so a user access token for the user who
installed the App must show the installation is theirs
([About the setup URL](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/about-the-setup-url)).
Vespin keeps no user's token for that, so the route writes the installation's
id and a random PKCE code verifier (Better Auth's `generateRandomString`, as
its own flows make one) on the intent, and sends the browser through
GitHub's web application flow
([Generating a user access token for a GitHub App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)):
`https://github.com/login/oauth/authorize` with the App's client id, the
callback `/api/github/installed/authorized` as `redirect_uri`, the intent's
own state, and the verifier's S256 challenge. GitHub returns the browser to
the callback with a one-time code. There the intent is spent (deleted with
`RETURNING`, so it links once; unknown, spent, or expired is `expired`), its
account must still be an owner or admin of the workspace (`not-permitted`
otherwise), and the code is exchanged with the verifier
(`GitHubApp.authorizedInstallations`), `GET /user/installations` is read on
the user access token once, and the token is revoked
([Delete an app token](https://docs.github.com/en/rest/apps/oauth-applications#delete-an-app-token));
nothing of it is stored. An installation that user cannot see, a code GitHub
refuses, or a declined authorization is `not-found`. Only then is the
installation linked to the workspace, beside any it holds (`connected`), in
a transaction that reads the account's role again with its member row held,
because GitHub's authorization ran in between (`not-permitted` where it is
no longer an owner or admin); a retry of an installation already linked there
is `connected` again and changes nothing but its names; one whose GitHub
account already stands for another workspace is `already-connected` and
stays where it is.

GitHub's "Request user authorization (OAuth) during installation" stays off:
it disables the Setup URL and returns the code to the App's first callback
URL, the sign-in's, and GitHub's docs say to run the full web flow with
`redirect_uri` to choose the callback instead. So the App lists
`https://vespin.dev/api/github/installed/authorized` among its callback
URLs, beside the sign-in's.

The page draws a fixed card per status and interpolates nothing the address
brought it; the desktop's repository chip picks the installation up by
reading the workspace's repositories again when the window next takes focus
(`packages/panel/src/tasks/repository-chip.tsx`).

The App's webhook is `POST /api/github/webhook` (`src/github/github-webhook-app.ts`),
which keeps what an agent published current on the agent's row
(`agent.published`) for the task list while nobody has the agent's tab
open. GitHub signs every delivery with the App's webhook secret,
`GITHUB_APP_WEBHOOK_SECRET`, and the route compares `X-Hub-Signature-256`
against the HMAC-SHA256 of the body's own bytes in constant time before it
reads anything; a deployment without the secret answers every delivery
`unavailable` (503), and a signature that does not hold is `invalid-token`
(401). For what an agent published, only `pull_request` (opened, reopened,
closed, edited, synchronize, ready_for_review, converted_to_draft, enqueued,
dequeued), `check_suite`, a completed `check_run`, and `status` are read, for
the repository's full name and the branches they name, and nothing of a
delivery is kept or logged: the branch finds the agents
whose rows stand on it, of whichever account, at most ten, newest first, and
each one's pull request is read again from GitHub on a token minted on its
task's workspace installation through `agentPublished`, as the agent's tab
reads it, which writes the row.
A redelivery reads the same again. Every delivery is also read as an
automation's trigger (`src/automations/automation-github.ts`, [Automations](automations.md)), and a submitted review, a new comment on a pull request, or a check
suite or status that failed on an agent's branch is told to the agents on
that pull request as a message from GitHub, as is every check on an agent's
head finished, to the agent at work waiting on them (`src/github/agent-wakes.ts`). Before any of that, the repository a
delivery names is recorded by GitHub's id under the name it carries
(`github_repository`, `@repo/database/models/github-repositories`); where
GitHub gives the id another name than it was last seen under, every stored
name of it (tasks, agents, automations, pins, token reads, chapters, and
workspace token repositories) moves to the new one in the same transaction,
so the agents and tasks the delivery is matched to are found after a rename
or a transfer. Each server process skips that record for an id it recorded
under the same name within the hour, except on a `repository` delivery. A
delivery older than the one the id was last seen in, by the repository's own
`updated_at`, moves nothing back, since GitHub delivers late and redelivers. Every reach records the id under the name it reached,
too, so a delivery under a new name finds what a start or a turn wrote under
the old one. A `repository` delivery is read for that alone: its `renamed`
and `transferred` actions name the name it had, so a repository renamed
before the service ever saw it is relabeled too. The App must subscribe to
the Repository event for those, a setting of the App on GitHub; without it,
the next reach of the old name, which GitHub answers with a redirect to the
new one on whichever of the workspace's installations reaches it now
(`github-app.ts`), does the same. GitHub's `ping`, and any
event `src/github/github-webhook-event.ts` does not list, are answered before
the body is parsed. An `installation` delivery, which GitHub sends every
App unsubscribed, moves the status of its workspace's `github_installation`
row: `deleted` to deleted, `suspend` to suspended, `unsuspend` back to active;
`GET /api/workspaces` then carries that workspace's `github.active` as false,
its tasks stay reachable, and nothing is deleted. A `github_app_authorization`
delivery, which GitHub also sends every App unsubscribed
([GitHub: github_app_authorization](https://docs.github.com/en/webhooks/webhook-events-and-payloads#github_app_authorization)),
with action `revoked` clears the sealed tokens, which no longer reach
anything, from the `account` rows of provider `github` whose `accountId` is
the delivery's `sender.id`, and keeps the rows: GitHub's MCP server then
asks for a new sign-in, and that sign-in finds the same Vespin account
through the kept row even where GitHub's address has changed since, and
writes fresh tokens onto it. Every other way the account signs in is kept.
That is a write to Better Auth's own table, since a webhook carries no
session and Better Auth documents no server call that clears another user's
provider tokens. `src/github/github-webhook-app.test.ts`
holds it over a scripted GitHub and PGlite.

A Preview's GitHub sign-in still goes through production's OAuth proxy, and
production is the end that exchanges the code, under its own provider
client: a Preview carrying the App's client id can complete a sign-in only
while production's `GITHUB_APP_CLIENT_ID` and `GITHUB_APP_CLIENT_SECRET`
hold the App's client id and secret, a Vercel project setting rather than anything in
this repository. Nothing on the branch is Preview-specific.
