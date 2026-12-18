# The Vespin Slack bot

Vespin's own Slack bot writes to a workspace's members in Slack. It is our
own Slack app ("Vespin"), apart from the Slack connector each member connects
for their agents (`SLACK_CONNECTOR_UID`). An owner or admin adds it to the
workspace's Slack team with Add to Slack under Settings › Workspace › Slack
bot, Slack's OAuth v2 (https://docs.slack.dev/authentication/installing-with-oauth/):
the hosted procedure (`installSlackBot`) answers Slack's authorize address,
asking for the bot scopes `SLACK_BOT_SCOPES` lists and no user scope, and
Slack returns the browser to `/api/slack/oauth/callback`
(`src/slack/slack-install-app.ts`), which exchanges the code
(`oauth.v2.access`). Each install grants that workspace its own bot token, kept sealed in
`slack_installation` under `PROVIDER_KEY_ENCRYPTION_KEYS`, one per workspace;
Disconnect deletes it. `src/slack/slack-bot.ts`'s `SlackBot.forWorkspace`
opens the workspace's token for each piece of work, and every call made for
that workspace is made on it; a workspace holding no token, or one that will
not open, is written nothing, and a deployment without the key ring answers
`configured: false` and writes nothing. The old Connect button
(`workspaceSlackBot.connect`) is refused as unavailable.
`SlackWorkspaceBot.dm` finds a member by the Slack id kept in `slack_member`
(`@repo/database/models/slack-installation-store`), else through a Slack
account the member connected for their agents whose `auth.test` answers the
installed team, else by their email (`users.lookupByEmail`), and keeps the
answer. An email miss is kept too, for a day
(`SLACK_MEMBER_MISS_LIFETIME`), and a kept miss still tries the member's own
accounts, so one who connects Slack after a miss is found at the next write. `dm` and `update` log and
swallow every failure; never yield either inside a transaction.

A member's @mention of the bot in a channel, or a direct message to it,
reaches our Slack route (`/api/slack/events`) as an `app_mention` or
`message.im` event and starts a coding agent as them on no task
(`src/slack/slack-agent-starts.ts`), once the answer has left; Slack's
retries (`x-slack-retry-num`) and bots' messages are dropped. The writer is
found by the Slack id the bot kept, else through the Slack accounts members
connected that no kept id names yet, one `auth.test` each (`SlackWorkspaceBot.memberOf`),
or else by the email Slack holds for them (`users.info`). The bot reacts to
the message with 👀 (`eyes`), replying in the thread only to refuse, the
thread is kept against the agent in `slack_agent_thread`, a later mention in
that thread is sent to the agent instead, and every settled turn of the agent
is posted back in the thread once, with the agent's link (`SettledTurnListener`).
A member's 👍 or 👎 on a message the bot posted in such a thread arrives as a
`reaction_added` event and is handed to the thread's agent, unless it stands
archived, as one short line of theirs quoting the start of that message
(`src/slack/slack-reactions.ts`); a busy agent reads it in the turn it is
running, so it opens no turn of its own. The bot's own reactions, any other
emoji, and a reaction on anything but the bot's message are dropped.

Slack sends our app's requests, events and interactivity alike, straight to
`/api/slack/events`, signed with the app's signing secret
(`SLACK_APP_SIGNING_SECRET`). The route checks `X-Slack-Signature`, the
`v0` HMAC-SHA256 of `v0:<timestamp>:<raw body>`, in constant time, and
refuses a request whose `X-Slack-Request-Timestamp` stands more than five
minutes from its clock, before it reads anything of the body; a deployment
missing the secret answers unavailable. It answers Slack's `url_verification`
challenge, and an `app_uninstalled` event, or a `tokens_revoked` event that
names a bot token, deletes the installation of every workspace connected to
that team, with its bot token and its members' Slack ids, unless it was linked
after the event's `event_time`, so a late or repeated delivery never takes a
reinstall. Every other event is acknowledged unread.

**Setting up the Slack app.** The app lives at `https://api.slack.com/apps`,
and its manifest (https://docs.slack.dev/reference/app-manifest/) holds:

- Three variables from its Basic Information, for every environment Slack
  reaches (`SLACK_APP_ENVIRONMENT`, `src/slack/slack-app.ts`):
  `SLACK_APP_CLIENT_ID` and `SLACK_APP_CLIENT_SECRET`, its App Credentials,
  which Add to Slack and the code exchange read, and
  `SLACK_APP_SIGNING_SECRET`, which the events route checks. A deployment
  missing one still builds: Add to Slack answers unavailable without all
  three, and the events route without the signing secret.
- `oauth_config.redirect_urls`: `https://<deployment>/api/slack/oauth/callback`,
  which must match the `redirect_uri` an install sends.
- `oauth_config.scopes.bot`: exactly `SLACK_BOT_SCOPES`, since an install
  asks for that list.
- `settings.event_subscriptions.request_url`:
  `https://<deployment>/api/slack/events`, which Slack verifies with its
  `url_verification` challenge, and the bot events `app_mention`,
  `message.im`, `message.channels`, `message.groups`, `reaction_added`,
  `reaction_removed`, `app_uninstalled`, `tokens_revoked`, and `app_home_opened`, where the two
  channel `message` events carry replies in an agent's thread that name no bot
  (https://docs.slack.dev/reference/events/).
- `settings.interactivity`: `is_enabled` set to `true`, which Slack requires
  with any interactivity setting, and `request_url` the same
  `https://<deployment>/api/slack/events`, where an ask's buttons arrive as
  `block_actions`.
- `features.agent_view`, the Agent messaging experience, in which a
  member's conversation with the bot happens in the app's Messages tab;
  the older `features.assistant_view` cannot be chosen by a new app, and a
  switch to `agent_view` cannot be undone.

An owner or admin names the repository a Slack start defaults to under
Settings › Workspace › Slack bot (`POST /api/workspaces/slack-bot/repository`,
kept as `slack_installation.default_repository`) and one per channel
(`POST /api/workspaces/slack-bot/channel`, kept in `slack_channel_repository`),
where they also put the bot in a public channel (`conversations.join`) or take
it out of one (`conversations.leave`). The read answers an owner or admin the
team's channels (`conversations.list`). A Slack start's repository is the one
the message names, else its channel's, else the workspace's, else the
member's latest agent's.
