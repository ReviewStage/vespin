# Changelog

Vespin is an inbox for all your coding agents. These are its notable changes,
newest first. Each heading is a released version and the date its release was
published.

## 0.78.0 — 2027-01-01

### Usage for each manager

Settings › Usage can now show one manager at a time, or compare them all. Each
manager's settings also chart its last 30 days. Turn off Include agents to count
only the manager's own chat, without the agents it started.

[#17913](https://github.com/stageinc/vespin/pull/17913)
[#17938](https://github.com/stageinc/vespin/pull/17938)
[#18049](https://github.com/stageinc/vespin/pull/18049)

### Add an MCP server from a manager's card

When a manager suggests a custom MCP server, press Set up on its card. The name
and address are filled in for you to check and save, and you can sign in from
the same card.

[#18047](https://github.com/stageinc/vespin/pull/18047)
[#18056](https://github.com/stageinc/vespin/pull/18056)
[#18057](https://github.com/stageinc/vespin/pull/18057)

### Edit GitHub repositories in place

Settings › Integrations › GitHub lists each repository once, grouped by account,
with search at the top. Press Edit to tick the ones agents can use, then save
them all together.

[#17894](https://github.com/stageinc/vespin/pull/17894)
[#17904](https://github.com/stageinc/vespin/pull/17904)
[#17920](https://github.com/stageinc/vespin/pull/17920)

### Improvements

- Connect Luma in Settings › Integrations to let agents use your events
  ([#17945](https://github.com/stageinc/vespin/pull/17945))
- Focus has Dismiss ask for open asks and Mark read for other threads, in place
  of Done
  ([#18030](https://github.com/stageinc/vespin/pull/18030))
- Step through every picture, video, and sound clip in a thread from the media
  viewer
  ([#17898](https://github.com/stageinc/vespin/pull/17898))
- Choose a playback speed from a menu in video and sound players
  ([#17902](https://github.com/stageinc/vespin/pull/17902))
- The model menu lists Gemini 4 Hydrogen and Carbon without opening More models
  ([#18107](https://github.com/stageinc/vespin/pull/18107))
- Sign-in works with more custom MCP servers
  ([#18005](https://github.com/stageinc/vespin/pull/18005))
- New section is now in the sidebar's View options menu for managers
  ([#17895](https://github.com/stageinc/vespin/pull/17895))
- A manager's Slack messages show its Slack app's icon
  ([#17925](https://github.com/stageinc/vespin/pull/17925))
- Setup calls the same step Connect agents everywhere
  ([#17908](https://github.com/stageinc/vespin/pull/17908),
  [#17928](https://github.com/stageinc/vespin/pull/17928))
- Settings › About has a Star on GitHub button
  ([#17869](https://github.com/stageinc/vespin/pull/17869))
- Tasks open faster the first time, loading as you point at them
  ([#18077](https://github.com/stageinc/vespin/pull/18077))
- Switching between open tasks and agents is faster
  ([#18079](https://github.com/stageinc/vespin/pull/18079),
  [#18081](https://github.com/stageinc/vespin/pull/18081))
- Threads with managers load faster
  ([#18101](https://github.com/stageinc/vespin/pull/18101))
- Your task list shows right away on the first launch after an update
  ([#18110](https://github.com/stageinc/vespin/pull/18110))
- Cloud agents wake more reliably when many start at once
  ([#18069](https://github.com/stageinc/vespin/pull/18069))

### Fixes

- Fixed pasting without formatting, with ⇧⌘V or ⌥⇧⌘V
  ([#17896](https://github.com/stageinc/vespin/pull/17896))
- Fixed Later showing items from your other workspaces
  ([#17912](https://github.com/stageinc/vespin/pull/17912))
- Fixed agents that were still starting refusing to stop or archive
  ([#18099](https://github.com/stageinc/vespin/pull/18099))
- Fixed agents failing after moving to a Claude plan in another organization
  ([#18092](https://github.com/stageinc/vespin/pull/18092))
- Fixed Claude and Codex plans staying blocked after their usage reset early
  ([#18080](https://github.com/stageinc/vespin/pull/18080))
- Fixed agents seeing teammates' Macs from your other workspaces
  ([#17915](https://github.com/stageinc/vespin/pull/17915))
- Fixed Enter after typing @mac opening a category instead of picking a machine
  ([#18010](https://github.com/stageinc/vespin/pull/18010))
- Fixed search results cutting short messages down to the matching word
  ([#17839](https://github.com/stageinc/vespin/pull/17839))
- Fixed a manager's Slack icon not changing when an agent changed its face
  ([#17935](https://github.com/stageinc/vespin/pull/17935))
- Fixed the media viewer changing size when you opened comments on a video
  ([#17900](https://github.com/stageinc/vespin/pull/17900))
- Fixed settings scrolling when you opened a menu
  ([#17893](https://github.com/stageinc/vespin/pull/17893))
- Fixed cut-off text in Settings › Git, Search, and the Automations list
  ([#17873](https://github.com/stageinc/vespin/pull/17873),
  [#17910](https://github.com/stageinc/vespin/pull/17910),
  [#17909](https://github.com/stageinc/vespin/pull/17909))
- Fixed a gap above the top bar of vespin.dev on phones
  ([#18025](https://github.com/stageinc/vespin/pull/18025))

### Misc

- Removed AI chapters from pull requests
  ([#18034](https://github.com/stageinc/vespin/pull/18034))
- Removed starting an agent by mentioning Vespin in a GitHub comment
  ([#17851](https://github.com/stageinc/vespin/pull/17851))
- Updated the landing page's iPhone picture
  ([#17727](https://github.com/stageinc/vespin/pull/17727))
- Updated the README
  ([#18045](https://github.com/stageinc/vespin/pull/18045),
  [#18052](https://github.com/stageinc/vespin/pull/18052))

## 0.77.0 — 2026-12-31

### Comments go to the task's manager

New comments on a task's description, pages, and pictures now go to the task's
manager. You can still @-mention any other agent to include it.

[#17634](https://github.com/stageinc/vespin/pull/17634)

### Improvements

- Threads in a manager's chat open faster
  ([#17854](https://github.com/stageinc/vespin/pull/17854),
  [#17855](https://github.com/stageinc/vespin/pull/17855),
  [#17861](https://github.com/stageinc/vespin/pull/17861),
  [#17885](https://github.com/stageinc/vespin/pull/17885))
- Voice now sits above Providers in Settings › Agents
  ([#17646](https://github.com/stageinc/vespin/pull/17646))
- Slack's settings list You before Workspace once Slack is connected
  ([#17874](https://github.com/stageinc/vespin/pull/17874))
- Agents and Vespin's MCP server can list a task's sub-tasks
  ([#17733](https://github.com/stageinc/vespin/pull/17733))
- Task lists from Vespin's MCP server count open pull requests and working
  agents
  ([#17735](https://github.com/stageinc/vespin/pull/17735))

### Fixes

- Fixed questions staying open after you replied in a manager's chat
  ([#17731](https://github.com/stageinc/vespin/pull/17731))
- Fixed managers being unable to ask a new question while one was open
  ([#17736](https://github.com/stageinc/vespin/pull/17736))
- Fixed your reply to a manager's question staying below newer messages
  ([#17863](https://github.com/stageinc/vespin/pull/17863))
- Fixed some threads in a manager's chat failing to delete
  ([#17837](https://github.com/stageinc/vespin/pull/17837))
- Fixed messages failing to send after switching an agent's harness
  ([#17781](https://github.com/stageinc/vespin/pull/17781))
- Fixed a Chief of Staff being able to message people other than its owner in
  Slack
  ([#17700](https://github.com/stageinc/vespin/pull/17700))
- Fixed Origin trails leaving out the automation that woke a manager
  ([#17692](https://github.com/stageinc/vespin/pull/17692))
- Fixed long memories being cut off in narrow Settings windows
  ([#17872](https://github.com/stageinc/vespin/pull/17872))
- Fixed memories showing "No recalls" beside the date of their last recall
  ([#17870](https://github.com/stageinc/vespin/pull/17870))
- Fixed chart labels being hard to read in dark mode
  ([#17838](https://github.com/stageinc/vespin/pull/17838))
- Fixed Vespin sometimes taking 10 seconds to open in Safari
  ([#17683](https://github.com/stageinc/vespin/pull/17683))

### Misc

- Updated the landing page
  ([#17663](https://github.com/stageinc/vespin/pull/17663))

## 0.76.1 — 2026-12-30

### Improvements

- Long lists load faster the first time a large workspace syncs
  ([#17532](https://github.com/stageinc/vespin/pull/17532))
- Machines added with the install command download the VM image before their
  first agent starts
  ([#17449](https://github.com/stageinc/vespin/pull/17449))
- Updates to the VM image on those machines download only what changed
  ([#17440](https://github.com/stageinc/vespin/pull/17440))

### Misc

- Updated app updates and VM image downloads to use Vespin's new GitHub address,
  `stageinc/vespin`
  ([#17662](https://github.com/stageinc/vespin/pull/17662))

## 0.76.0 — 2026-12-30

### Connect a Claude plan with a setup token

Run `claude setup-token` in a terminal and paste the token it prints in Settings
› Agents. This replaces signing in on Claude's page, which no longer works in
older versions. Plans you already connected keep working.

[#17627](https://github.com/ReviewStage/vespin/pull/17627)

### Add comments to a review in one press

Comments on pages, pictures, and the browser now have one button, Add to review,
which Enter presses. To send a comment right away, press ⌘Enter or pick it from
the button's menu. Comments waiting in your review show as pins on pictures.

[#17596](https://github.com/ReviewStage/vespin/pull/17596)
[#17620](https://github.com/ReviewStage/vespin/pull/17620)

### Improvements

- New managers start with an emoji no other manager in the workspace has
  ([#17529](https://github.com/ReviewStage/vespin/pull/17529),
  [#17623](https://github.com/ReviewStage/vespin/pull/17623))
- A manager's emoji shows larger, with no color behind it
  ([#17618](https://github.com/ReviewStage/vespin/pull/17618))
- A manager's emoji face shows as a Slack emoji on its Slack messages
  ([#17625](https://github.com/ReviewStage/vespin/pull/17625))
- Repositories you grant Vespin's GitHub App are added to your workspace
  ([#17628](https://github.com/ReviewStage/vespin/pull/17628))
- Integrations are grouped by You, Workspace, and Not connected
  ([#17415](https://github.com/ReviewStage/vespin/pull/17415))
- Integration pages leave out Workspace for apps it can't connect
  ([#17480](https://github.com/ReviewStage/vespin/pull/17480),
  [#17507](https://github.com/ReviewStage/vespin/pull/17507))
- Settings › Integrations › Slack shows the name of each manager's Slack app
  ([#17479](https://github.com/ReviewStage/vespin/pull/17479))
- Usage counts days in your time zone instead of UTC
  ([#17510](https://github.com/ReviewStage/vespin/pull/17510))
- Usage and billing show work under managers you can't open as Private work
  ([#17475](https://github.com/ReviewStage/vespin/pull/17475),
  [#17478](https://github.com/ReviewStage/vespin/pull/17478))
- Context in Usage & Cost highlights as you point at it and opens smoothly
  ([#17543](https://github.com/ReviewStage/vespin/pull/17543),
  [#17622](https://github.com/ReviewStage/vespin/pull/17622))
- Grok Build lists three models first, with the rest under More models
  ([#17181](https://github.com/ReviewStage/vespin/pull/17181))
- A setup card for a teammate says who it's for, and only they can press it
  ([#17390](https://github.com/ReviewStage/vespin/pull/17390))
- The dialog for how a linked message looks is as wide as the message
  ([#17587](https://github.com/ReviewStage/vespin/pull/17587))
- Agents link the automations they mention
  ([#17589](https://github.com/ReviewStage/vespin/pull/17589),
  [#17591](https://github.com/ReviewStage/vespin/pull/17591))
- Calls stay ready through a silence, and agents answer sooner
  ([#17474](https://github.com/ReviewStage/vespin/pull/17474),
  [#17471](https://github.com/ReviewStage/vespin/pull/17471))
- The desktop app's window opens before its background work starts
  ([#17548](https://github.com/ReviewStage/vespin/pull/17548),
  [#17571](https://github.com/ReviewStage/vespin/pull/17571),
  [#17443](https://github.com/ReviewStage/vespin/pull/17443))
- The app keeps less loaded behind closed dialogs and hidden pages
  ([#17575](https://github.com/ReviewStage/vespin/pull/17575),
  [#17573](https://github.com/ReviewStage/vespin/pull/17573),
  [#17598](https://github.com/ReviewStage/vespin/pull/17598),
  [#17544](https://github.com/ReviewStage/vespin/pull/17544))
- An agent's reply loads only its new parts as it's written
  ([#17465](https://github.com/ReviewStage/vespin/pull/17465),
  [#17470](https://github.com/ReviewStage/vespin/pull/17470))
- The Inbox loads faster in workspaces with a lot of history
  ([#17456](https://github.com/ReviewStage/vespin/pull/17456))
- The first agent in a VM on your Mac starts without waiting for a download
  ([#17449](https://github.com/ReviewStage/vespin/pull/17449))
- Updates to the VM image on your Mac download only what changed
  ([#17440](https://github.com/ReviewStage/vespin/pull/17440))

### Fixes

- Fixed answered Inbox items coming back as open after a relaunch
  ([#17477](https://github.com/ReviewStage/vespin/pull/17477))
- Fixed threads showing unread when only quiet replies were new
  ([#17481](https://github.com/ReviewStage/vespin/pull/17481))
- Fixed an Inbox card staying hidden when Later couldn't be saved
  ([#17505](https://github.com/ReviewStage/vespin/pull/17505))
- Fixed some live updates arriving up to a minute late
  ([#17462](https://github.com/ReviewStage/vespin/pull/17462))
- Fixed a cloud agent's files no longer mirroring to your Mac after dropped
  connections
  ([#17433](https://github.com/ReviewStage/vespin/pull/17433))
- Fixed agents being restarted just after a slow start
  ([#17581](https://github.com/ReviewStage/vespin/pull/17581))
- Fixed repositories past the first 100 missing for a GitHub token
  ([#17521](https://github.com/ReviewStage/vespin/pull/17521))
- Fixed message links losing their author and quote card
  ([#17605](https://github.com/ReviewStage/vespin/pull/17605))
- Fixed triple-click stopping at a manager's icon or emoji in a paragraph
  ([#17597](https://github.com/ReviewStage/vespin/pull/17597))

### Misc

- Updated the manager docs for emoji faces
  ([#17530](https://github.com/ReviewStage/vespin/pull/17530))

## 0.75.0 — 2026-12-29

### Message @Vespin in Slack to reach your Chief of Staff

Mention @Vespin in a channel or send it a DM, and your own Chief of Staff
answers in the thread, with the earlier messages in view. It used to start a new
coding agent each time. Threads a coding agent already answers stay with that
agent.

[#17364](https://github.com/ReviewStage/vespin/pull/17364)
[#17362](https://github.com/ReviewStage/vespin/pull/17362)

### One page for each integration

Settings › Integrations now holds everything about an app on one page: your
account under You, the workspace's connection under Workspace. GitHub, Slack,
Sentry, and Linear moved there from Settings › Workspace, and your GitHub token
moved there from Settings › Git.

[#17246](https://github.com/ReviewStage/vespin/pull/17246)
[#17209](https://github.com/ReviewStage/vespin/pull/17209)
[#17200](https://github.com/ReviewStage/vespin/pull/17200)
[#17389](https://github.com/ReviewStage/vespin/pull/17389)
[#17388](https://github.com/ReviewStage/vespin/pull/17388)
[#17352](https://github.com/ReviewStage/vespin/pull/17352)
[#17280](https://github.com/ReviewStage/vespin/pull/17280)

### Usage and cost by model

An agent's Usage & Cost panel shows its estimated API cost for each model, and
the plan or API key that ran it. Context takes one line, which opens to the full
breakdown.

[#17197](https://github.com/ReviewStage/vespin/pull/17197)

### Suggested replies for everyone

Open a manager's thread and the reply box suggests an answer to its newest
message. Suggested replies are out of Settings › Experimental and on for every
account.

[#17213](https://github.com/ReviewStage/vespin/pull/17213)

### Improvements

- React to comments on tasks, pages, and pictures with an emoji
  ([#17249](https://github.com/ReviewStage/vespin/pull/17249))
- Pick a skin tone when you react to a message
  ([#17196](https://github.com/ReviewStage/vespin/pull/17196))
- See who can open a manager, such as Only you or 2 people, in place of Private
  ([#17224](https://github.com/ReviewStage/vespin/pull/17224))
- `vespin manager limit-access` and `create --limited` replace the private names
  ([#17219](https://github.com/ReviewStage/vespin/pull/17219),
  [#17222](https://github.com/ReviewStage/vespin/pull/17222))
- Open a manager's settings from its name, with its face and name at the top
  ([#17290](https://github.com/ReviewStage/vespin/pull/17290))
- Right-click a manager's name in the top bar for its sidebar menu
  ([#17193](https://github.com/ReviewStage/vespin/pull/17193))
- New managers start with an icon, and the face picker offers Emoji and Icons
  ([#17367](https://github.com/ReviewStage/vespin/pull/17367))
- A manager's thread open on its own shows when the manager is working
  ([#17182](https://github.com/ReviewStage/vespin/pull/17182),
  [#17247](https://github.com/ReviewStage/vespin/pull/17247))
- A manager's Slack app tells people in a DM when it isn't shared with them
  ([#17220](https://github.com/ReviewStage/vespin/pull/17220))
- Your first chat with your Chief of Staff opens on a longer setup checklist
  ([#16873](https://github.com/ReviewStage/vespin/pull/16873))
- Setup cards go to the member who asked for them
  ([#17393](https://github.com/ReviewStage/vespin/pull/17393))
- Web sources in agents' replies show as small citations you can hover
  ([#16955](https://github.com/ReviewStage/vespin/pull/16955))
- A tool waiting for approval shows its full input beside Allow and Deny
  ([#16957](https://github.com/ReviewStage/vespin/pull/16957))
- Comment cards have a labeled Resolve button and close with Esc
  ([#17359](https://github.com/ReviewStage/vespin/pull/17359))
- Comment boxes always keep their buttons on a row under your words
  ([#17243](https://github.com/ReviewStage/vespin/pull/17243))
- Agents and Skills settings are grouped under You and Workspace
  ([#17201](https://github.com/ReviewStage/vespin/pull/17201))
- Resources totals agents' commands apart from Vespin's own use
  ([#17296](https://github.com/ReviewStage/vespin/pull/17296))
- Edit the name and email sent with your feedback, or leave them out
  ([#17357](https://github.com/ReviewStage/vespin/pull/17357),
  [#17297](https://github.com/ReviewStage/vespin/pull/17297))
- Developer mode's raw text shows the tool call behind an agent's message
  ([#17198](https://github.com/ReviewStage/vespin/pull/17198))
- Agents can change their own settings and see every model they can move to
  ([#17291](https://github.com/ReviewStage/vespin/pull/17291),
  [#17275](https://github.com/ReviewStage/vespin/pull/17275))
- Agents see a task's pages when they read it
  ([#17270](https://github.com/ReviewStage/vespin/pull/17270))
- Automations run on self-hosted servers outside Vercel
  ([#17268](https://github.com/ReviewStage/vespin/pull/17268))
- The app's window loads while its background host starts
  ([#17276](https://github.com/ReviewStage/vespin/pull/17276),
  [#17258](https://github.com/ReviewStage/vespin/pull/17258))
- Starting, stopping, and approving show at once, before the server answers
  ([#17250](https://github.com/ReviewStage/vespin/pull/17250))
- Pull requests and settings start loading as you point at them
  ([#17259](https://github.com/ReviewStage/vespin/pull/17259))
- Pull request, transcript, and thread tabs keep their place when you switch
  ([#17242](https://github.com/ReviewStage/vespin/pull/17242))
- The app redraws less while other agents work
  ([#17238](https://github.com/ReviewStage/vespin/pull/17238),
  [#17277](https://github.com/ReviewStage/vespin/pull/17277),
  [#17253](https://github.com/ReviewStage/vespin/pull/17253))
- Local sandboxes clear old disk caches on their own
  ([#17205](https://github.com/ReviewStage/vespin/pull/17205),
  [#17204](https://github.com/ReviewStage/vespin/pull/17204))

### Fixes

- Fixed Google AI plans being refused as you signed in
  ([#17257](https://github.com/ReviewStage/vespin/pull/17257))
- Fixed a Google plan that needs verification being picked again and again
  ([#17262](https://github.com/ReviewStage/vespin/pull/17262))
- Fixed calls failing to start with agents that have a long history
  ([#17218](https://github.com/ReviewStage/vespin/pull/17218))
- Fixed Inbox replies vanishing after you sent them
  ([#17306](https://github.com/ReviewStage/vespin/pull/17306),
  [#17314](https://github.com/ReviewStage/vespin/pull/17314))
- Fixed a reply to an already settled ask staying Not sent
  ([#17229](https://github.com/ReviewStage/vespin/pull/17229))
- Fixed lists going stale after the app or a tab was suspended
  ([#17233](https://github.com/ReviewStage/vespin/pull/17233),
  [#17286](https://github.com/ReviewStage/vespin/pull/17286))
- Fixed messages to a cloud agent sometimes arriving up to 20 seconds late
  ([#17211](https://github.com/ReviewStage/vespin/pull/17211))
- Fixed a stopped agent's commands running on your Mac for minutes more
  ([#17299](https://github.com/ReviewStage/vespin/pull/17299))
- Fixed a full disk reading as a sandbox outage
  ([#17336](https://github.com/ReviewStage/vespin/pull/17336),
  [#17348](https://github.com/ReviewStage/vespin/pull/17348))
- Fixed a manager's owner being removable from its Sharing settings
  ([#17194](https://github.com/ReviewStage/vespin/pull/17194))
- Fixed links to your Chief of Staff's messages sharing a copy of the words
  ([#17283](https://github.com/ReviewStage/vespin/pull/17283))
- Fixed a manager posting to Slack in the wrong thread
  ([#17354](https://github.com/ReviewStage/vespin/pull/17354))
- Fixed Slack refusals calling a colleague someone with no account
  ([#17363](https://github.com/ReviewStage/vespin/pull/17363))
- Fixed pages from an agent's home folder failing to save
  ([#17227](https://github.com/ReviewStage/vespin/pull/17227))
- Fixed agents saying a pull request wasn't opened when it was
  ([#17226](https://github.com/ReviewStage/vespin/pull/17226))
- Fixed agents not hearing that a GitHub update canceled their wakeup
  ([#17230](https://github.com/ReviewStage/vespin/pull/17230))
- Fixed the Tab key getting stuck in a manager's settings
  ([#17290](https://github.com/ReviewStage/vespin/pull/17290))
- Fixed feedback drafts disappearing between Feedback and Prompt
  ([#17278](https://github.com/ReviewStage/vespin/pull/17278))
- Fixed pictures attached to feedback not opening
  ([#17272](https://github.com/ReviewStage/vespin/pull/17272))
- Fixed Sign-in expired showing while you sign in to a plan again
  ([#17273](https://github.com/ReviewStage/vespin/pull/17273))
- Fixed editing a browser comment closing its card
  ([#17243](https://github.com/ReviewStage/vespin/pull/17243))
- Fixed holding a button on a touch screen pressing it as you let go
  ([#17231](https://github.com/ReviewStage/vespin/pull/17231))
- Fixed settings buttons covering or dropping below their labels on a phone
  ([#17305](https://github.com/ReviewStage/vespin/pull/17305),
  [#17307](https://github.com/ReviewStage/vespin/pull/17307),
  [#17308](https://github.com/ReviewStage/vespin/pull/17308),
  [#17309](https://github.com/ReviewStage/vespin/pull/17309),
  [#17311](https://github.com/ReviewStage/vespin/pull/17311),
  [#17312](https://github.com/ReviewStage/vespin/pull/17312))

### Misc

- Added a docs page on usage, plan limits, and usage caps
  ([#17340](https://github.com/ReviewStage/vespin/pull/17340))
- Added vespin.dev/discord, which opens our Discord server
  ([#17212](https://github.com/ReviewStage/vespin/pull/17212))
- Updated the Slack and manager docs for @Vespin and limited access
  ([#17371](https://github.com/ReviewStage/vespin/pull/17371),
  [#17376](https://github.com/ReviewStage/vespin/pull/17376),
  [#17217](https://github.com/ReviewStage/vespin/pull/17217))
- Updated `PRIVACY.md` for titles and suggested replies running on OpenAI
  ([#17216](https://github.com/ReviewStage/vespin/pull/17216),
  [#17213](https://github.com/ReviewStage/vespin/pull/17213))
- Updated the sidebar's tip clips
  ([#17310](https://github.com/ReviewStage/vespin/pull/17310))
- Updated dependencies to close security advisories
  ([#17284](https://github.com/ReviewStage/vespin/pull/17284))

## 0.74.0 — 2026-12-28

### Pull requests on a phone

In a phone's browser, a pull request is now one page, with Checks, Chapters, and
Files changed as rows that open their own screens. Search the changed files,
open one, and step to the next.

[#17113](https://github.com/ReviewStage/vespin/pull/17113)
[#17122](https://github.com/ReviewStage/vespin/pull/17122)

### More pages laid out for a phone

In a phone's browser, Tasks groups into Unread, Pinned, Following, and My tasks.
Settings opens as a sheet of cards, and an automation opens on a page you can
read before you edit it. Press an agent's or Manager's title for its menu, or
Details for the rest.

[#17112](https://github.com/ReviewStage/vespin/pull/17112)
[#17111](https://github.com/ReviewStage/vespin/pull/17111)
[#17150](https://github.com/ReviewStage/vespin/pull/17150)
[#17155](https://github.com/ReviewStage/vespin/pull/17155)
[#17183](https://github.com/ReviewStage/vespin/pull/17183)
[#17154](https://github.com/ReviewStage/vespin/pull/17154)
[#17177](https://github.com/ReviewStage/vespin/pull/17177)
[#17148](https://github.com/ReviewStage/vespin/pull/17148)
[#17117](https://github.com/ReviewStage/vespin/pull/17117)
[#17114](https://github.com/ReviewStage/vespin/pull/17114)
[#17084](https://github.com/ReviewStage/vespin/pull/17084)
[#17125](https://github.com/ReviewStage/vespin/pull/17125)

### Improvements

- A due reminder stays in your Inbox until you clear it, reply, or answer
  ([#17095](https://github.com/ReviewStage/vespin/pull/17095))
- Mark a Manager's thread with no ask as read or unread, in place of done
  ([#17095](https://github.com/ReviewStage/vespin/pull/17095))
- Managers' progress updates no longer add cards to your Inbox
  ([#17195](https://github.com/ReviewStage/vespin/pull/17195))
- Agents see your reactions on their next turn instead of being interrupted
  ([#17185](https://github.com/ReviewStage/vespin/pull/17185))
- Reactions keep their skin tone between Vespin and Slack
  ([#17189](https://github.com/ReviewStage/vespin/pull/17189))
- Pick a skin tone for a sidebar section's emoji icon
  ([#17188](https://github.com/ReviewStage/vespin/pull/17188))
- Message links a Manager writes in chat show the message's card
  ([#17116](https://github.com/ReviewStage/vespin/pull/17116))
- Your Chief of Staff hears when one of your Managers pauses at a usage limit
  ([#17132](https://github.com/ReviewStage/vespin/pull/17132))
- Usage counts a plan and an API key apart when an agent switches between them
  ([#17184](https://github.com/ReviewStage/vespin/pull/17184))
- The picture viewer keeps Comment in its bar and moves the rest to its ⋯ menu
  ([#17175](https://github.com/ReviewStage/vespin/pull/17175))
- Attached files show their name and size on one card
  ([#16962](https://github.com/ReviewStage/vespin/pull/16962))
- Every comment box has the same send button and header
  ([#17173](https://github.com/ReviewStage/vespin/pull/17173))
- A light passes along an agent's Working line
  ([#16961](https://github.com/ReviewStage/vespin/pull/16961))
- Catch up cards open with the recommended answer picked on a phone
  ([#17091](https://github.com/ReviewStage/vespin/pull/17091))
- Approvals, Inbox, pull requests, and the queue share one row on a phone
  ([#17087](https://github.com/ReviewStage/vespin/pull/17087),
  [#17179](https://github.com/ReviewStage/vespin/pull/17179))
- Search shows its filters only over results on a phone
  ([#17149](https://github.com/ReviewStage/vespin/pull/17149))
- Messages to a paused cloud agent send without waiting for it to wake
  ([#17170](https://github.com/ReviewStage/vespin/pull/17170))
- Manager threads and message links open from the copy on your device
  ([#17129](https://github.com/ReviewStage/vespin/pull/17129),
  [#17137](https://github.com/ReviewStage/vespin/pull/17137),
  [#17156](https://github.com/ReviewStage/vespin/pull/17156))
- The app loads less code when it opens, and colors its first code block sooner
  ([#17162](https://github.com/ReviewStage/vespin/pull/17162),
  [#17171](https://github.com/ReviewStage/vespin/pull/17171),
  [#17168](https://github.com/ReviewStage/vespin/pull/17168),
  [#17165](https://github.com/ReviewStage/vespin/pull/17165))
- Updates wait to install on their own while agents run in VMs on your Mac
  ([#17192](https://github.com/ReviewStage/vespin/pull/17192))
- A message to an agent whose Mac lost its coding tool says what's missing
  ([#17090](https://github.com/ReviewStage/vespin/pull/17090))

### Fixes

- Fixed paused agents counting as working
  ([#17135](https://github.com/ReviewStage/vespin/pull/17135))
- Fixed finished Claude agents staying at work while a command kept running
  ([#17166](https://github.com/ReviewStage/vespin/pull/17166))
- Fixed some stuck Codex agents staying at work for hours
  ([#17167](https://github.com/ReviewStage/vespin/pull/17167))
- Fixed agents retrying a start that had already been refused
  ([#17124](https://github.com/ReviewStage/vespin/pull/17124))
- Fixed an agent cut off by an offline Mac reading as a model failure
  ([#17123](https://github.com/ReviewStage/vespin/pull/17123))
- Fixed an answered ask in a Manager's thread losing its options
  ([#17191](https://github.com/ReviewStage/vespin/pull/17191))
- Fixed an older thread disappearing as you cleared its reminder
  ([#17190](https://github.com/ReviewStage/vespin/pull/17190))
- Fixed Esc needing two presses to close a picture
  ([#17147](https://github.com/ReviewStage/vespin/pull/17147),
  [#17186](https://github.com/ReviewStage/vespin/pull/17186))
- Fixed arrow and zoom keys stopping while you comment on a picture
  ([#17178](https://github.com/ReviewStage/vespin/pull/17178))
- Fixed a picture comment's link taking you out of the Inbox
  ([#17174](https://github.com/ReviewStage/vespin/pull/17174))
- Fixed the Manager picker offering private Managers a task can't move to
  ([#17161](https://github.com/ReviewStage/vespin/pull/17161))
- Fixed a task's edit history naming agents you can't open
  ([#17180](https://github.com/ReviewStage/vespin/pull/17180))
- Fixed shared agents being deleted with the account that started them
  ([#17115](https://github.com/ReviewStage/vespin/pull/17115),
  [#17107](https://github.com/ReviewStage/vespin/pull/17107))
- Fixed usage hiding the whole cost when one model had no price
  ([#17184](https://github.com/ReviewStage/vespin/pull/17184))
- Fixed faces and task statuses hidden behind the fold arrow on touch screens
  ([#17163](https://github.com/ReviewStage/vespin/pull/17163))
- Fixed the Private label and lock sitting off center beside a name
  ([#17187](https://github.com/ReviewStage/vespin/pull/17187))

### Misc

- Updated `PRIVACY.md` to remove a billing provider Vespin no longer uses
  ([#17108](https://github.com/ReviewStage/vespin/pull/17108))
- Updated dependencies to close security advisories
  ([#17160](https://github.com/ReviewStage/vespin/pull/17160))

## 0.73.0 — 2026-12-27

### Connect a Claude plan without a terminal

Sign in on Claude's page and paste the code it shows. You no longer need Claude
Code installed to connect a plan, and a token from `claude setup-token` still
works.

[#16983](https://github.com/ReviewStage/vespin/pull/16983)

### A new layout in a phone's browser

On a phone, the web app now opens on Home, with Catch up, Drafts & sent,
Automations, and Tasks at the top. Every page opens from Home and has Back, in
place of the bottom bar. The message box rests on one line until you tap it.

[#17073](https://github.com/ReviewStage/vespin/pull/17073)
[#17076](https://github.com/ReviewStage/vespin/pull/17076)
[#17077](https://github.com/ReviewStage/vespin/pull/17077)
[#17081](https://github.com/ReviewStage/vespin/pull/17081)
[#17086](https://github.com/ReviewStage/vespin/pull/17086)
[#17085](https://github.com/ReviewStage/vespin/pull/17085)
[#17075](https://github.com/ReviewStage/vespin/pull/17075)
[#17074](https://github.com/ReviewStage/vespin/pull/17074)

### Improvements

- Get the iPhone app from a QR code in Settings › About
  ([#16993](https://github.com/ReviewStage/vespin/pull/16993))
- Managers have their own group in the sidebar, beside your Chief of Staff
  ([#16970](https://github.com/ReviewStage/vespin/pull/16970))
- An Inbox Focus card stays up after you send, until Done, Later, or Skip
  ([#17097](https://github.com/ReviewStage/vespin/pull/17097))
- Unused cloud sandboxes are saved, with unpushed work, for 30 days
  ([#16592](https://github.com/ReviewStage/vespin/pull/16592),
  [#16991](https://github.com/ReviewStage/vespin/pull/16991))
- Settings › Agents separates your own API keys from the workspace's
  ([#17019](https://github.com/ReviewStage/vespin/pull/17019))
- Your GitHub personal access token moves to Settings › Git
  ([#16939](https://github.com/ReviewStage/vespin/pull/16939))
- Open any app's page in Settings › Integrations before you connect it
  ([#16938](https://github.com/ReviewStage/vespin/pull/16938))
- A message that didn't send says why, with Try again and Delete under it
  ([#16867](https://github.com/ReviewStage/vespin/pull/16867))
- A Manager's reply to a picture comment shows the picture's name and the part
  it's about
  ([#16985](https://github.com/ReviewStage/vespin/pull/16985))
- A message link on its own line shows only the message's card
  ([#17046](https://github.com/ReviewStage/vespin/pull/17046))
- Fast is hidden for models that don't have it
  ([#16984](https://github.com/ReviewStage/vespin/pull/16984),
  [#16940](https://github.com/ReviewStage/vespin/pull/16940))
- A refused Google AI plan sign-in says what went wrong
  ([#17034](https://github.com/ReviewStage/vespin/pull/17034))
- Managers can search the chats of other Managers they can open
  ([#17054](https://github.com/ReviewStage/vespin/pull/17054))
- Agents no longer wake for review bot comments with nothing to act on
  ([#17071](https://github.com/ReviewStage/vespin/pull/17071))
- Claude coding agents use fewer tokens on each step
  ([#17070](https://github.com/ReviewStage/vespin/pull/17070))
- Long task lists load faster
  ([#17060](https://github.com/ReviewStage/vespin/pull/17060),
  [#17057](https://github.com/ReviewStage/vespin/pull/17057))

### Fixes

- Fixed new agents missing from the sidebar for minutes after launch
  ([#17051](https://github.com/ReviewStage/vespin/pull/17051),
  [#17058](https://github.com/ReviewStage/vespin/pull/17058))
- Fixed a new agent's first message opening the task's overview instead
  ([#16972](https://github.com/ReviewStage/vespin/pull/16972))
- Fixed agents failing at a usage limit instead of waiting for its reset
  ([#16994](https://github.com/ReviewStage/vespin/pull/16994),
  [#17000](https://github.com/ReviewStage/vespin/pull/17000))
- Fixed an agent's scheduled wakeup being lost at a usage limit
  ([#16982](https://github.com/ReviewStage/vespin/pull/16982),
  [#17038](https://github.com/ReviewStage/vespin/pull/17038))
- Fixed Gemini plans not showing their usage
  ([#16960](https://github.com/ReviewStage/vespin/pull/16960))
- Fixed plan usage staying out of date after an agent hit its limit
  ([#16977](https://github.com/ReviewStage/vespin/pull/16977))
- Fixed Needs you staying on a Manager's thread after its ask was closed
  ([#16975](https://github.com/ReviewStage/vespin/pull/16975),
  [#16978](https://github.com/ReviewStage/vespin/pull/16978))
- Fixed Needs you showing on asks meant for a teammate
  ([#17065](https://github.com/ReviewStage/vespin/pull/17065))
- Fixed Mentioned you staying on a thread after you replied
  ([#17092](https://github.com/ReviewStage/vespin/pull/17092))
- Fixed a sent Inbox reply disappearing for a moment
  ([#17018](https://github.com/ReviewStage/vespin/pull/17018))
- Fixed an answered ask in a Manager's thread showing only the picked option
  ([#17001](https://github.com/ReviewStage/vespin/pull/17001))
- Fixed Earlier messages not loading in a Manager's thread, or showing with
  nothing earlier
  ([#17024](https://github.com/ReviewStage/vespin/pull/17024),
  [#16997](https://github.com/ReviewStage/vespin/pull/16997))
- Fixed some Manager replies posting outside their Slack thread
  ([#17014](https://github.com/ReviewStage/vespin/pull/17014),
  [#17017](https://github.com/ReviewStage/vespin/pull/17017))
- Fixed run actions failing in new cloud sandboxes
  ([#16987](https://github.com/ReviewStage/vespin/pull/16987))
- Fixed a model switched mid-turn not showing on your other devices
  ([#16996](https://github.com/ReviewStage/vespin/pull/16996))
- Fixed the model picker filtering by your plan when an API key pays first
  ([#16305](https://github.com/ReviewStage/vespin/pull/16305))
- Fixed a long plan name being squeezed in the model picker
  ([#16976](https://github.com/ReviewStage/vespin/pull/16976))
- Fixed clicks beside a Manager's + in the sidebar doing nothing
  ([#16980](https://github.com/ReviewStage/vespin/pull/16980))
- Fixed picture comments not starting from just outside the picture
  ([#16988](https://github.com/ReviewStage/vespin/pull/16988))
- Fixed some of the last account's data being kept after you switched accounts
  ([#16259](https://github.com/ReviewStage/vespin/pull/16259))
- Fixed usage totals naming agents you can't open
  ([#17042](https://github.com/ReviewStage/vespin/pull/17042))

### Misc

- Updated cloud sandboxes to keep credentials in memory only
  ([#16928](https://github.com/ReviewStage/vespin/pull/16928))
- Updated the guides for Claude sign-in, saved sandboxes, and renaming your
  Chief of Staff
  ([#16999](https://github.com/ReviewStage/vespin/pull/16999),
  [#16990](https://github.com/ReviewStage/vespin/pull/16990),
  [#16837](https://github.com/ReviewStage/vespin/pull/16837))
- Updated dependency versions
  ([#17010](https://github.com/ReviewStage/vespin/pull/17010))

## 0.72.0 — 2026-12-26

### Instant sync for everyone

Instant sync is now on by default. Tasks, messages, and transcripts are kept on
your device, so they can show before the service answers. You can also react to
and pin any message in an Inbox thread.

[#16831](https://github.com/ReviewStage/vespin/pull/16831)
[#13672](https://github.com/ReviewStage/vespin/pull/13672)
[#13658](https://github.com/ReviewStage/vespin/pull/13658)
[#13649](https://github.com/ReviewStage/vespin/pull/13649)
[#13702](https://github.com/ReviewStage/vespin/pull/13702)

### Agents work in every repository

Tasks and agents no longer pick a repository. New coding agents get every
repository your workspace connects, each in its own folder, and can open pull
requests in any of them. Task lists no longer group or filter by repository.

[#16711](https://github.com/ReviewStage/vespin/pull/16711)
[#16713](https://github.com/ReviewStage/vespin/pull/16713)
[#16718](https://github.com/ReviewStage/vespin/pull/16718)
[#16695](https://github.com/ReviewStage/vespin/pull/16695)
[#16698](https://github.com/ReviewStage/vespin/pull/16698)
[#16699](https://github.com/ReviewStage/vespin/pull/16699)
[#16678](https://github.com/ReviewStage/vespin/pull/16678)
[#16677](https://github.com/ReviewStage/vespin/pull/16677)
[#16849](https://github.com/ReviewStage/vespin/pull/16849)
[#16876](https://github.com/ReviewStage/vespin/pull/16876)

### API keys for the whole workspace

Owners and admins can add API keys under Settings › Agents for everyone's agents
to use. Coding agents use your own plans and keys first, and a Manager uses the
workspace's keys only when you switch it in its settings.

[#16181](https://github.com/ReviewStage/vespin/pull/16181)

### One place to share a Manager

A Manager's Sharing tab lists who can open it, and anyone there can add people
or make it public or private. Connections now shows on every Manager but your
Chief of Staff. A private Manager can use all of its owner's connections unless
the owner chooses which.

[#16395](https://github.com/ReviewStage/vespin/pull/16395)
[#16670](https://github.com/ReviewStage/vespin/pull/16670)
[#16425](https://github.com/ReviewStage/vespin/pull/16425)

### Managers in Slack through their own app

Private Managers and your Chief of Staff can now have their own Slack app. A
Manager without one no longer posts or hears replies in Slack, so connect it
from its settings. To send files to Slack as yourself, disconnect and reconnect
Your Slack.

[#15942](https://github.com/ReviewStage/vespin/pull/15942)
[#16423](https://github.com/ReviewStage/vespin/pull/16423)
[#16616](https://github.com/ReviewStage/vespin/pull/16616)

### Improvements

- Cursor shows as Grok Build, its new name
  ([#16648](https://github.com/ReviewStage/vespin/pull/16648),
  [#16653](https://github.com/ReviewStage/vespin/pull/16653))
- Dictate with ⌃⇧V in any message box on a Mac
  ([#16847](https://github.com/ReviewStage/vespin/pull/16847))
- Open Usage from the ring in the message box, with your plan's limits first
  ([#16877](https://github.com/ReviewStage/vespin/pull/16877))
- Reset a stuck cloud sandbox from the machine menu and keep the chat
  ([#16651](https://github.com/ReviewStage/vespin/pull/16651))
- The model picker opens on six models, and search finds the rest
  ([#16855](https://github.com/ReviewStage/vespin/pull/16855))
- Rename your Chief of Staff
  ([#16836](https://github.com/ReviewStage/vespin/pull/16836))
- Set a Manager's permission mode in its settings
  ([#16884](https://github.com/ReviewStage/vespin/pull/16884))
- Pick a skin tone for a Manager's emoji face
  ([#16839](https://github.com/ReviewStage/vespin/pull/16839))
- Add plans and API keys from your other workspaces in one press
  ([#16149](https://github.com/ReviewStage/vespin/pull/16149),
  [#16680](https://github.com/ReviewStage/vespin/pull/16680))
- Custom MCP servers belong to each workspace, like other integrations
  ([#15725](https://github.com/ReviewStage/vespin/pull/15725))
- Move a GitHub connection over from another workspace you manage
  ([#16146](https://github.com/ReviewStage/vespin/pull/16146))
- New GitHub connections start with no repositories checked, and your choices
  save together
  ([#16034](https://github.com/ReviewStage/vespin/pull/16034),
  [#16230](https://github.com/ReviewStage/vespin/pull/16230))
- Connect a plan or API key in one form without numbered steps
  ([#16419](https://github.com/ReviewStage/vespin/pull/16419))
- Connect an app to Vespin's MCP server from one button
  ([#16658](https://github.com/ReviewStage/vespin/pull/16658))
- Pick a Slack trigger's channels from a list, and Vespin joins public ones
  ([#16276](https://github.com/ReviewStage/vespin/pull/16276),
  [#16221](https://github.com/ReviewStage/vespin/pull/16221))
- Pick an automation's date from a calendar and its time from a list
  ([#16459](https://github.com/ReviewStage/vespin/pull/16459),
  [#16466](https://github.com/ReviewStage/vespin/pull/16466))
- See each day's automation runs in a chart
  ([#16203](https://github.com/ReviewStage/vespin/pull/16203))
- Run actions from every repository, grouped by name
  ([#16710](https://github.com/ReviewStage/vespin/pull/16710),
  [#16815](https://github.com/ReviewStage/vespin/pull/16815))
- Claude and Gemini plans show their usage as soon as you connect them
  ([#16841](https://github.com/ReviewStage/vespin/pull/16841),
  [#16852](https://github.com/ReviewStage/vespin/pull/16852))
- The model picker leaves out Gemini models your plan doesn't offer
  ([#16854](https://github.com/ReviewStage/vespin/pull/16854))
- Agents can check how much of your plans is used and when limits reset
  ([#16845](https://github.com/ReviewStage/vespin/pull/16845))
- Managers hear when an agent they started pauses at a usage limit
  ([#16857](https://github.com/ReviewStage/vespin/pull/16857))
- A usage limit shows once, as a single line
  ([#15968](https://github.com/ReviewStage/vespin/pull/15968),
  [#16647](https://github.com/ReviewStage/vespin/pull/16647))
- Agents started without a model use your default one
  ([#16190](https://github.com/ReviewStage/vespin/pull/16190))
- Change whether agents can run commands on your Mac from a card in chat
  ([#16846](https://github.com/ReviewStage/vespin/pull/16846))
- Connect Slack from under a message that didn't reach it
  ([#16668](https://github.com/ReviewStage/vespin/pull/16668))
- Comment boxes name the agents who get your comment
  ([#16426](https://github.com/ReviewStage/vespin/pull/16426))
- Comments on pictures show the part they're about, in a column you can resize
  ([#16201](https://github.com/ReviewStage/vespin/pull/16201),
  [#16405](https://github.com/ReviewStage/vespin/pull/16405))
- Attach up to 10 large screenshots to one message
  ([#16212](https://github.com/ReviewStage/vespin/pull/16212))
- Messages to agents still send, files included, if Vespin quits first
  ([#16170](https://github.com/ReviewStage/vespin/pull/16170))
- New cloud agents start sooner
  ([#16196](https://github.com/ReviewStage/vespin/pull/16196),
  [#16606](https://github.com/ReviewStage/vespin/pull/16606))
- Tasks, agents, and the Inbox open faster when you go back to them
  ([#16599](https://github.com/ReviewStage/vespin/pull/16599),
  [#16861](https://github.com/ReviewStage/vespin/pull/16861))
- A new look for cards, fields, menus, badges, reactions, and comment threads
  ([#16497](https://github.com/ReviewStage/vespin/pull/16497),
  [#16526](https://github.com/ReviewStage/vespin/pull/16526),
  [#16474](https://github.com/ReviewStage/vespin/pull/16474),
  [#16480](https://github.com/ReviewStage/vespin/pull/16480),
  [#16600](https://github.com/ReviewStage/vespin/pull/16600),
  [#16489](https://github.com/ReviewStage/vespin/pull/16489),
  [#16473](https://github.com/ReviewStage/vespin/pull/16473),
  [#16514](https://github.com/ReviewStage/vespin/pull/16514))

### Fixes

- Fixed agents on your own machine failing to start on a slow connection
  ([#16408](https://github.com/ReviewStage/vespin/pull/16408),
  [#16412](https://github.com/ReviewStage/vespin/pull/16412))
- Fixed refused API keys being saved as if they worked
  ([#16601](https://github.com/ReviewStage/vespin/pull/16601),
  [#16427](https://github.com/ReviewStage/vespin/pull/16427),
  [#16370](https://github.com/ReviewStage/vespin/pull/16370))
- Fixed a working API key being skipped after an older one was refused
  ([#16594](https://github.com/ReviewStage/vespin/pull/16594),
  [#16646](https://github.com/ReviewStage/vespin/pull/16646))
- Fixed Codex agents failing when your ChatGPT workspace doesn't allow full
  access
  ([#16883](https://github.com/ReviewStage/vespin/pull/16883))
- Fixed Codex agents stopping when OpenAI ended a sign-in early
  ([#15408](https://github.com/ReviewStage/vespin/pull/15408))
- Fixed a Gemini plan's limit showing as a model error
  ([#16872](https://github.com/ReviewStage/vespin/pull/16872))
- Fixed a missing key being blamed when every plan was at its limit
  ([#16889](https://github.com/ReviewStage/vespin/pull/16889))
- Fixed Gemini Managers keeping old instructions after you changed them
  ([#16173](https://github.com/ReviewStage/vespin/pull/16173))
- Fixed an approval for a Gemini agent covering other files or tools
  ([#16639](https://github.com/ReviewStage/vespin/pull/16639))
- Fixed agents being unable to read or comment on GitHub issues
  ([#16830](https://github.com/ReviewStage/vespin/pull/16830))
- Fixed cloud agents failing to start when many started at once
  ([#16809](https://github.com/ReviewStage/vespin/pull/16809))
- Fixed unpushed work being left behind when an agent moved to another machine
  ([#16859](https://github.com/ReviewStage/vespin/pull/16859))
- Fixed a Manager's follow-ups landing outside your thread
  ([#16844](https://github.com/ReviewStage/vespin/pull/16844),
  [#16878](https://github.com/ReviewStage/vespin/pull/16878))
- Fixed a Manager's asks and alerts going to its owner, not whoever asked
  ([#16705](https://github.com/ReviewStage/vespin/pull/16705))
- Fixed a Manager getting the same Slack message twice
  ([#16392](https://github.com/ReviewStage/vespin/pull/16392))
- Fixed edits to your chat messages not reaching Slack
  ([#16271](https://github.com/ReviewStage/vespin/pull/16271))
- Fixed a Manager's Slack app keeping its old name after a rename
  ([#16371](https://github.com/ReviewStage/vespin/pull/16371),
  [#16393](https://github.com/ReviewStage/vespin/pull/16393))
- Fixed Slack links opening the wrong Slack workspace
  ([#16886](https://github.com/ReviewStage/vespin/pull/16886))
- Fixed some members being unable to link their Slack account
  ([#16693](https://github.com/ReviewStage/vespin/pull/16693))
- Fixed automations saving with a trigger whose integration isn't connected
  ([#16353](https://github.com/ReviewStage/vespin/pull/16353))
- Fixed a starting automation run saying its agent is gone
  ([#16297](https://github.com/ReviewStage/vespin/pull/16297))
- Fixed a webhook's secret not showing when made from a proposed automation
  ([#16359](https://github.com/ReviewStage/vespin/pull/16359),
  [#16387](https://github.com/ReviewStage/vespin/pull/16387))
- Fixed the @ menu failing when one repository was empty
  ([#16368](https://github.com/ReviewStage/vespin/pull/16368))
- Fixed a merged pull request showing as open for up to 30 seconds
  ([#16244](https://github.com/ReviewStage/vespin/pull/16244))
- Fixed unchanged lines not expanding in another repository's pull request
  ([#16818](https://github.com/ReviewStage/vespin/pull/16818))
- Fixed a long Manager chat's Pinned tab missing newer pins
  ([#16603](https://github.com/ReviewStage/vespin/pull/16603))
- Fixed Edit showing an empty box on an ask closed without an answer
  ([#16361](https://github.com/ReviewStage/vespin/pull/16361))
- Fixed words after a command showing above it in an ask's steps
  ([#16676](https://github.com/ReviewStage/vespin/pull/16676))
- Fixed a task's title in the top bar not opening its details or menu
  ([#16182](https://github.com/ReviewStage/vespin/pull/16182))
- Fixed the model picker showing another plan's usage after you switched models
  ([#16885](https://github.com/ReviewStage/vespin/pull/16885))
- Fixed open comment counts missing on videos and sound clips
  ([#16416](https://github.com/ReviewStage/vespin/pull/16416))
- Fixed replies to picture comments landing outside their chat thread
  ([#16414](https://github.com/ReviewStage/vespin/pull/16414))
- Fixed one page's error replacing the whole window
  ([#16266](https://github.com/ReviewStage/vespin/pull/16266))
- Fixed a private task's name showing to people who can't open it
  ([#16454](https://github.com/ReviewStage/vespin/pull/16454))
- Fixed `vespin` saying you're signed out when your keychain is locked
  ([#16429](https://github.com/ReviewStage/vespin/pull/16429))
- Fixed `vespin` reporting slow calls as failed when they went through
  ([#16272](https://github.com/ReviewStage/vespin/pull/16272))

### Misc

- Updated cloud sandboxes to never hold your own GitHub token
  ([#16870](https://github.com/ReviewStage/vespin/pull/16870))
- Updated the guides for agents that work in every repository
  ([#16865](https://github.com/ReviewStage/vespin/pull/16865))
- Updated the landing page and docs, with Grok Build in place of Cursor
  ([#16083](https://github.com/ReviewStage/vespin/pull/16083),
  [#16654](https://github.com/ReviewStage/vespin/pull/16654),
  [#16652](https://github.com/ReviewStage/vespin/pull/16652))
- Updated the Claude, Codex, and Grok Build agent versions
  ([#16385](https://github.com/ReviewStage/vespin/pull/16385),
  [#16611](https://github.com/ReviewStage/vespin/pull/16611),
  [#16384](https://github.com/ReviewStage/vespin/pull/16384),
  [#16386](https://github.com/ReviewStage/vespin/pull/16386))
- Updated dependency versions
  ([#16388](https://github.com/ReviewStage/vespin/pull/16388),
  [#16367](https://github.com/ReviewStage/vespin/pull/16367),
  [#16610](https://github.com/ReviewStage/vespin/pull/16610),
  [#16768](https://github.com/ReviewStage/vespin/pull/16768))

## 0.71.0 — 2026-12-23

### Improvements

- Drafts stay on the device you type them on instead of syncing
  ([#16076](https://github.com/ReviewStage/vespin/pull/16076))
- New cloud agents start sooner
  ([#16113](https://github.com/ReviewStage/vespin/pull/16113))
- Codex plan sign-in is one step shorter, with help under Not working?
  ([#16150](https://github.com/ReviewStage/vespin/pull/16150))
- Choose a personal access token from a full button when you connect GitHub
  ([#16091](https://github.com/ReviewStage/vespin/pull/16091))
- Disconnect Linear from its own row in Settings
  ([#16100](https://github.com/ReviewStage/vespin/pull/16100))

### Fixes

- Fixed cloud agents stopping about 30 minutes into a long turn
  ([#16123](https://github.com/ReviewStage/vespin/pull/16123))
- Fixed some messages to agents failing before the agent picked them up
  ([#16119](https://github.com/ReviewStage/vespin/pull/16119),
  [#16087](https://github.com/ReviewStage/vespin/pull/16087))
- Fixed Codex agents failing to start in a slow new sandbox
  ([#16110](https://github.com/ReviewStage/vespin/pull/16110))
- Fixed an agent switched to another harness waiting for the old plan's reset
  ([#16121](https://github.com/ReviewStage/vespin/pull/16121))
- Fixed automations not running on events that many others listen for
  ([#16092](https://github.com/ReviewStage/vespin/pull/16092))
- Fixed one unreadable automation stopping others on the same event
  ([#16109](https://github.com/ReviewStage/vespin/pull/16109))
- Fixed Managers missing some notices about failing pull requests
  ([#16122](https://github.com/ReviewStage/vespin/pull/16122))
- Fixed Talk starting a second agent when pressed again after a lost connection
  ([#16138](https://github.com/ReviewStage/vespin/pull/16138))
- Fixed files dropped on an agent disappearing when it was slow to open
  ([#16086](https://github.com/ReviewStage/vespin/pull/16086))
- Fixed review comments sometimes reaching an agent with some missing
  ([#16101](https://github.com/ReviewStage/vespin/pull/16101))
- Fixed closed Inbox items reopening when closing them was retried
  ([#16139](https://github.com/ReviewStage/vespin/pull/16139))
- Fixed a done task's agent staying unarchived after a forced stop
  ([#16126](https://github.com/ReviewStage/vespin/pull/16126))
- Fixed all open tabs resetting when one could not be restored
  ([#16125](https://github.com/ReviewStage/vespin/pull/16125))
- Fixed an unsaved pull request description showing to the next account
  ([#16090](https://github.com/ReviewStage/vespin/pull/16090))
- Fixed edits and pins in a Manager's threads not showing right away
  ([#16084](https://github.com/ReviewStage/vespin/pull/16084))
- Fixed a note meant for the Manager showing inside your thread replies
  ([#16094](https://github.com/ReviewStage/vespin/pull/16094))
- Fixed clicks and keys getting stuck on an agent's desktop
  ([#16108](https://github.com/ReviewStage/vespin/pull/16108))
- Fixed a Google AI plan not showing its account's email in Settings
  ([#16152](https://github.com/ReviewStage/vespin/pull/16152))
- Fixed the feedback form waiting without end when sending failed
  ([#16107](https://github.com/ReviewStage/vespin/pull/16107))
- Fixed a Manager's page opening on its own when you came back to it later
  ([#16163](https://github.com/ReviewStage/vespin/pull/16163))

### Misc

- Updated the CLI and MCP reference to match every command and tool
  ([#16045](https://github.com/ReviewStage/vespin/pull/16045))

## 0.70.0 — 2026-12-23

### Integrations for each workspace

Integrations now belong to each workspace and sit under it in Settings, and
agents use only their own workspace's accounts. Your connected accounts stay in
the workspace where you last started an agent; connect them again in any other.

[#15727](https://github.com/ReviewStage/vespin/pull/15727)

### Improvements

- Set whether agents use a skill on their own in its `SKILL.md`, not the form
  ([#16066](https://github.com/ReviewStage/vespin/pull/16066))
- Signing in to a Google AI plan takes less waiting
  ([#15945](https://github.com/ReviewStage/vespin/pull/15945))

### Fixes

- Fixed new replies showing late on pinned threads and Inbox thread cards
  ([#16067](https://github.com/ReviewStage/vespin/pull/16067))
- Fixed some messages to agents never arriving and failing after 10 minutes
  ([#16068](https://github.com/ReviewStage/vespin/pull/16068))

## 0.69.0 — 2026-12-23

### Agent settings for each workspace

Plans, API keys, and agent preferences now belong to each workspace, and Agents
sits under the workspace in Settings. Your existing plans and keys stay in the
workspace where you last started an agent; add them again in any other.

[#15969](https://github.com/ReviewStage/vespin/pull/15969)
[#15726](https://github.com/ReviewStage/vespin/pull/15726)
[#15729](https://github.com/ReviewStage/vespin/pull/15729)
[#15730](https://github.com/ReviewStage/vespin/pull/15730)
[#15732](https://github.com/ReviewStage/vespin/pull/15732)

### Notifications for what Managers say

A Manager's answers, results, and alerts now notify you with the message's own
words and open at it, and its quiet updates stay silent. Sounds and desktop
notifications are on unless you turned them off.

[#15916](https://github.com/ReviewStage/vespin/pull/15916)
[#15913](https://github.com/ReviewStage/vespin/pull/15913)

### Private Managers from chat, the CLI, and MCP

Ask your Chief of Staff for a private Manager, or make one with
`vespin manager create --private` or the Vespin MCP. The CLI and MCP also manage
its members and connections.

[#15924](https://github.com/ReviewStage/vespin/pull/15924)
[#15921](https://github.com/ReviewStage/vespin/pull/15921)
[#15922](https://github.com/ReviewStage/vespin/pull/15922)

### Improvements

- Start agents on Claude Opus 5.5 again, beside Opus 5.6
  ([#16063](https://github.com/ReviewStage/vespin/pull/16063))
- Copy a message with its formatting, ready to paste into an email or doc
  ([#15962](https://github.com/ReviewStage/vespin/pull/15962))
- Edit a custom MCP server's name, URL, or sign-in from its menu
  ([#15929](https://github.com/ReviewStage/vespin/pull/15929))
- Download a page's HTML or copy its source from its menu
  ([#15948](https://github.com/ReviewStage/vespin/pull/15948))
- Theme and Zoom move to Settings › Preferences, replacing Appearance
  ([#15934](https://github.com/ReviewStage/vespin/pull/15934))
- Your Chief of Staff hands work to the Manager whose area it falls in
  ([#15910](https://github.com/ReviewStage/vespin/pull/15910))
- Setup checks every repository you granted after you connect GitHub
  ([#15908](https://github.com/ReviewStage/vespin/pull/15908))
- Setup and Settings show when GitHub is waiting for an admin's approval
  ([#15917](https://github.com/ReviewStage/vespin/pull/15917))
- Your Mac gets your repositories ready before its first agent starts
  ([#15900](https://github.com/ReviewStage/vespin/pull/15900),
  [#15904](https://github.com/ReviewStage/vespin/pull/15904))
- `read_task` in the Vespin MCP reads long descriptions in parts
  ([#15935](https://github.com/ReviewStage/vespin/pull/15935))

### Fixes

- Fixed Later reminders arriving silently on desktop, or not at all on web and
  some phones
  ([#15914](https://github.com/ReviewStage/vespin/pull/15914))
- Fixed Desktop notifications not asking macOS for permission when turned on
  ([#15912](https://github.com/ReviewStage/vespin/pull/15912))
- Fixed the first sound after a quiet spell not playing
  ([#15909](https://github.com/ReviewStage/vespin/pull/15909))
- Fixed number keys not picking an ask's option in Inbox Focus
  ([#15903](https://github.com/ReviewStage/vespin/pull/15903))
- Fixed a sent answer sitting above its ask's still-open options
  ([#15884](https://github.com/ReviewStage/vespin/pull/15884))
- Fixed an undelivered Inbox answer showing as sent
  ([#15950](https://github.com/ReviewStage/vespin/pull/15950))
- Fixed agents retrying a plan at its limit before the limit reset
  ([#15973](https://github.com/ReviewStage/vespin/pull/15973))
- Fixed agents waiting on a plan's reset when an API key could take over
  ([#15928](https://github.com/ReviewStage/vespin/pull/15928))
- Fixed runs retrying when no plan is connected, or yours lacks the model
  ([#15966](https://github.com/ReviewStage/vespin/pull/15966),
  [#15954](https://github.com/ReviewStage/vespin/pull/15954))
- Fixed branch comparisons listing files from an out-of-date default branch
  ([#15959](https://github.com/ReviewStage/vespin/pull/15959))
- Fixed agents on your own machine being refused by a local LLM gateway
  ([#15932](https://github.com/ReviewStage/vespin/pull/15932))
- Fixed your Chief of Staff offering to add people, and marked it private
  ([#15949](https://github.com/ReviewStage/vespin/pull/15949))
- Fixed Managers being unable to reply to a teammate's Chief of Staff
  ([#15939](https://github.com/ReviewStage/vespin/pull/15939))
- Fixed a private Manager's connection switch flickering off as it saved
  ([#15906](https://github.com/ReviewStage/vespin/pull/15906))
- Fixed agents' replies on pictures showing as Someone outside a task
  ([#15920](https://github.com/ReviewStage/vespin/pull/15920))
- Fixed Slack mentions of Managers and members showing as Slack users
  ([#15919](https://github.com/ReviewStage/vespin/pull/15919))
- Fixed pull request chips staying gray on a person's page
  ([#15871](https://github.com/ReviewStage/vespin/pull/15871))
- Fixed buttons and bars out of line above the message box
  ([#15896](https://github.com/ReviewStage/vespin/pull/15896))
- Fixed a blocked microphone in the browser not saying how to allow it
  ([#15960](https://github.com/ReviewStage/vespin/pull/15960))
- Fixed pages from agents stretching or clipping with full-height layouts
  ([#15947](https://github.com/ReviewStage/vespin/pull/15947))
- Fixed a free Cursor plan's message naming a plan Cursor no longer sells
  ([#15901](https://github.com/ReviewStage/vespin/pull/15901))

### Misc

- Updated the docs pictures, the Sentry video, and the parallel agents guide
  ([#15878](https://github.com/ReviewStage/vespin/pull/15878),
  [#15902](https://github.com/ReviewStage/vespin/pull/15902))
- Updated security checks on cloud sandbox ports, desktops, and snapshots
  ([#15956](https://github.com/ReviewStage/vespin/pull/15956),
  [#15963](https://github.com/ReviewStage/vespin/pull/15963),
  [#15957](https://github.com/ReviewStage/vespin/pull/15957))
- Updated the Claude, Codex, and Cursor agent versions
  ([#15970](https://github.com/ReviewStage/vespin/pull/15970),
  [#15971](https://github.com/ReviewStage/vespin/pull/15971),
  [#15972](https://github.com/ReviewStage/vespin/pull/15972))
- Updated dependency versions
  ([#15958](https://github.com/ReviewStage/vespin/pull/15958))

## 0.68.1 — 2026-12-22

### Improvements

- Agents held at a usage limit show as paused, with the reset time and a way to
  switch models
  ([#15872](https://github.com/ReviewStage/vespin/pull/15872))
- Add a Manager from a New Manager row under the Chief of Staff in the sidebar
  ([#15892](https://github.com/ReviewStage/vespin/pull/15892))

### Fixes

- Fixed a to-do reply's done count sitting below its words
  ([#15889](https://github.com/ReviewStage/vespin/pull/15889))
- Fixed the Vespin chip's color and clipped edge to match other agents' chips
  ([#15885](https://github.com/ReviewStage/vespin/pull/15885))

## 0.68.0 — 2026-12-22

### Private Managers

Create a Manager as Private, or make one private as an admin, and only its
members see its chat, tasks, and agents. Choose its members, connections, and
environment variables in its settings; a lock marks it across the app.

[#15862](https://github.com/ReviewStage/vespin/pull/15862)
[#15811](https://github.com/ReviewStage/vespin/pull/15811)
[#15818](https://github.com/ReviewStage/vespin/pull/15818)
[#15819](https://github.com/ReviewStage/vespin/pull/15819)
[#15858](https://github.com/ReviewStage/vespin/pull/15858)
[#15868](https://github.com/ReviewStage/vespin/pull/15868)
[#15822](https://github.com/ReviewStage/vespin/pull/15822)
[#15844](https://github.com/ReviewStage/vespin/pull/15844)
[#15857](https://github.com/ReviewStage/vespin/pull/15857)
[#15859](https://github.com/ReviewStage/vespin/pull/15859)

### Share a window on calls

Share a window during a voice call on desktop or web, and the agent sees it as
you talk. Calls no longer need your own OpenAI key, and start from a phone
button in the header.

[#15426](https://github.com/ReviewStage/vespin/pull/15426)
[#15439](https://github.com/ReviewStage/vespin/pull/15439)
[#15420](https://github.com/ReviewStage/vespin/pull/15420)
[#15821](https://github.com/ReviewStage/vespin/pull/15821)
[#15410](https://github.com/ReviewStage/vespin/pull/15410)
[#15418](https://github.com/ReviewStage/vespin/pull/15418)
[#15828](https://github.com/ReviewStage/vespin/pull/15828)

### Managers under your Chief of Staff

The sidebar now nests every Manager under your Chief of Staff, and coding agents
under their Manager, with lines joining them. New Manager and New section move
to the Chief of Staff's menu.

[#15719](https://github.com/ReviewStage/vespin/pull/15719)
[#15772](https://github.com/ReviewStage/vespin/pull/15772)

### Improvements

- Start agents on Claude Opus 5.6 and Sonnet 5.6, which replace 5.5
  ([#15782](https://github.com/ReviewStage/vespin/pull/15782))
- Set a usage cap on a Codex plan, and see any plan's cap on its meters
  ([#15756](https://github.com/ReviewStage/vespin/pull/15756),
  [#15759](https://github.com/ReviewStage/vespin/pull/15759))
- Messages to a Mac that's offline wait and send when it's back
  ([#15842](https://github.com/ReviewStage/vespin/pull/15842),
  [#15843](https://github.com/ReviewStage/vespin/pull/15843))
- Open an agent's latest steps from its row on a Manager's Overview
  ([#15797](https://github.com/ReviewStage/vespin/pull/15797),
  [#15795](https://github.com/ReviewStage/vespin/pull/15795))
- ⌃Tab shows a picture of each screen on desktop
  ([#15803](https://github.com/ReviewStage/vespin/pull/15803))
- Messages you send while Gemini works reach it mid-turn
  ([#15763](https://github.com/ReviewStage/vespin/pull/15763))
- Tips in the sidebar are on for everyone, out of Experimental
  ([#15747](https://github.com/ReviewStage/vespin/pull/15747))
- Quote selected text from the formatting toolbar
  ([#15838](https://github.com/ReviewStage/vespin/pull/15838))
- Call controls stay in the bottom-left corner on every tab
  ([#15833](https://github.com/ReviewStage/vespin/pull/15833))
- Calls end after 5 idle minutes, or after 60 minutes in all
  ([#15416](https://github.com/ReviewStage/vespin/pull/15416))
- Voice calls greet you by first name
  ([#15720](https://github.com/ReviewStage/vespin/pull/15720))
- Reactions in a transcript show their emoji and link what they landed on
  ([#15791](https://github.com/ReviewStage/vespin/pull/15791),
  [#15801](https://github.com/ReviewStage/vespin/pull/15801))
- Continuing a failed agent archives it and clears its red mark
  ([#15839](https://github.com/ReviewStage/vespin/pull/15839))
- Delete and disconnect items in Settings menus share icons and a red tone
  ([#15755](https://github.com/ReviewStage/vespin/pull/15755))
- The Mac app opens with a short animation before your first sign-in
  ([#15715](https://github.com/ReviewStage/vespin/pull/15715))
- `read_page` in the Vespin MCP reads long pages in parts
  ([#15798](https://github.com/ReviewStage/vespin/pull/15798))

### Fixes

- Fixed sent words coming back as a draft after an ask was answered
  ([#15817](https://github.com/ReviewStage/vespin/pull/15817))
- Fixed agents' chat messages losing their line breaks
  ([#15814](https://github.com/ReviewStage/vespin/pull/15814))
- Fixed a voice call with a Manager scattering across its chat
  ([#15670](https://github.com/ReviewStage/vespin/pull/15670),
  [#15841](https://github.com/ReviewStage/vespin/pull/15841))
- Fixed a Manager's pins loading slowly, going stale, or showing late
  ([#15807](https://github.com/ReviewStage/vespin/pull/15807),
  [#15757](https://github.com/ReviewStage/vespin/pull/15757))
- Fixed message search failing on typos in large workspaces
  ([#15850](https://github.com/ReviewStage/vespin/pull/15850))
- Fixed large pages and files from an agent's sandbox being cut off
  ([#15826](https://github.com/ReviewStage/vespin/pull/15826))
- Fixed messages to an agent on your own machine failing as it restarted
  ([#15837](https://github.com/ReviewStage/vespin/pull/15837))
- Fixed Codex agents failing to resume after their sandbox paused
  ([#15805](https://github.com/ReviewStage/vespin/pull/15805))
- Fixed continued agents losing most of a long history, or your new note
  ([#15806](https://github.com/ReviewStage/vespin/pull/15806),
  [#15771](https://github.com/ReviewStage/vespin/pull/15771),
  [#15790](https://github.com/ReviewStage/vespin/pull/15790))
- Fixed Drafts & Sent going back to Drafts when you return to it
  ([#15786](https://github.com/ReviewStage/vespin/pull/15786))
- Fixed links to pages you can't open doing nothing; they say Not found
  ([#15861](https://github.com/ReviewStage/vespin/pull/15861))
- Fixed failure marks showing twice on an expanded agent row
  ([#15840](https://github.com/ReviewStage/vespin/pull/15840))
- Fixed finished Mac calls naming the wrong machine in a transcript
  ([#15873](https://github.com/ReviewStage/vespin/pull/15873))
- Fixed a created Manager's face missing or off-center on its setup card
  ([#15785](https://github.com/ReviewStage/vespin/pull/15785),
  [#15794](https://github.com/ReviewStage/vespin/pull/15794))
- Fixed load errors sitting at the top of empty panes
  ([#15874](https://github.com/ReviewStage/vespin/pull/15874))

### Misc

- Updated the web demo, docs, and README pictures to one Stage workspace
  ([#15754](https://github.com/ReviewStage/vespin/pull/15754),
  [#15748](https://github.com/ReviewStage/vespin/pull/15748),
  [#15770](https://github.com/ReviewStage/vespin/pull/15770),
  [#15777](https://github.com/ReviewStage/vespin/pull/15777),
  [#15788](https://github.com/ReviewStage/vespin/pull/15788))
- Updated the docs to match the current app and MCP tools
  ([#15778](https://github.com/ReviewStage/vespin/pull/15778),
  [#15832](https://github.com/ReviewStage/vespin/pull/15832),
  [#15865](https://github.com/ReviewStage/vespin/pull/15865))
- Updated access checks between agents, and support access sign-outs
  ([#15212](https://github.com/ReviewStage/vespin/pull/15212),
  [#15846](https://github.com/ReviewStage/vespin/pull/15846))
- Updated cleanup of idle cloud sandboxes to run after a day
  ([#15784](https://github.com/ReviewStage/vespin/pull/15784))
- Updated dependency versions
  ([#15848](https://github.com/ReviewStage/vespin/pull/15848))

## 0.67.0 — 2026-12-21

### Usage caps for Claude plans

Set a Stop at percentage on a Claude plan in Settings › Agents, and turns move
to your next plan once it passes. When every plan is capped, agents wait for
the soonest reset and say so.

[#15652](https://github.com/ReviewStage/vespin/pull/15652)
[#15674](https://github.com/ReviewStage/vespin/pull/15674)
[#15659](https://github.com/ReviewStage/vespin/pull/15659)

![A Claude provider card with two plans capped at 80%: Claude plan 1's 5-hour and weekly meters at 38% and 61%, each with a tick at the 80% cap, and Team stopped at 80% until 7:29 PM, its 5-hour meter at 86% in orange past the tick](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.67.0/usage-caps-for-claude-plans.3cfc434d7035.png)

### Automations every minute

A scheduled automation can now run as often as every minute, and its schedule
says about how many times a day it runs.

[#15679](https://github.com/ReviewStage/vespin/pull/15679)
[#15688](https://github.com/ReviewStage/vespin/pull/15688)

### Improvements

- Text is larger by default: 15px on desktop and web
  ([#15575](https://github.com/ReviewStage/vespin/pull/15575))
- Right-click a link, chip, picture or selected text in a message for its own
  menu, including Copy and Look Up
  ([#15699](https://github.com/ReviewStage/vespin/pull/15699))
- Raw text shows what a message sent to the model, and its pictures
  ([#15698](https://github.com/ReviewStage/vespin/pull/15698),
  [#15493](https://github.com/ReviewStage/vespin/pull/15493))
- A task's overview shows where it came from as Created and From rows
  ([#15669](https://github.com/ReviewStage/vespin/pull/15669))
- Mark a message in a Manager's thread as unread
  ([#15680](https://github.com/ReviewStage/vespin/pull/15680))
- Sending a reply or answer in Inbox Focus moves on to the next card
  ([#15469](https://github.com/ReviewStage/vespin/pull/15469))
- Pinned memories get their own section in Settings › Memory, and pin or
  unpin from the Memory page
  ([#15703](https://github.com/ReviewStage/vespin/pull/15703),
  [#15505](https://github.com/ReviewStage/vespin/pull/15505))
- @ mentions list the best match first, whatever its kind
  ([#15462](https://github.com/ReviewStage/vespin/pull/15462))
- Managers answer faster after your message and work from an up-to-date
  checkout
  ([#15636](https://github.com/ReviewStage/vespin/pull/15636),
  [#15664](https://github.com/ReviewStage/vespin/pull/15664))
- Managers end their turns without a long summary
  ([#15508](https://github.com/ReviewStage/vespin/pull/15508))
- Setup shows each connected provider as one checked row
  ([#15656](https://github.com/ReviewStage/vespin/pull/15656))
- Settings shows when you're offline, and its Account group is now Personal
  ([#15481](https://github.com/ReviewStage/vespin/pull/15481),
  [#15724](https://github.com/ReviewStage/vespin/pull/15724))
- Settings drops the Workspace machines tab; Your machines lists them
  ([#15665](https://github.com/ReviewStage/vespin/pull/15665))
- An ask option linking to a picture or recording shows that media
  ([#15678](https://github.com/ReviewStage/vespin/pull/15678))
- A failed tool call shows its error where its output goes
  ([#15491](https://github.com/ReviewStage/vespin/pull/15491))
- A failed Usage tile offers Retry
  ([#15489](https://github.com/ReviewStage/vespin/pull/15489))

### Fixes

- Fixed a sent Inbox reply staying in its reply box on desktop
  ([#15700](https://github.com/ReviewStage/vespin/pull/15700))
- Fixed messages sent while an agent started arriving out of order
  ([#15717](https://github.com/ReviewStage/vespin/pull/15717))
- Fixed chips and inline code shifting when you select text
  ([#15661](https://github.com/ReviewStage/vespin/pull/15661))
- Fixed the Runs filter resetting when you go back from a run
  ([#15497](https://github.com/ReviewStage/vespin/pull/15497))
- Fixed Get set up rows and decide ask options pressing only in part
  ([#15650](https://github.com/ReviewStage/vespin/pull/15650),
  [#15657](https://github.com/ReviewStage/vespin/pull/15657))
- Fixed the missing line above a Manager's thread pane
  ([#15654](https://github.com/ReviewStage/vespin/pull/15654))
- Fixed an empty section's drop hint showing outside a drag
  ([#15682](https://github.com/ReviewStage/vespin/pull/15682))
- Fixed failed automation runs staying in the Inbox after a later run started
  ([#15499](https://github.com/ReviewStage/vespin/pull/15499),
  [#15647](https://github.com/ReviewStage/vespin/pull/15647))

### Misc

- Removed the Turn changes and Rewind restores files experiments
  ([#15663](https://github.com/ReviewStage/vespin/pull/15663),
  [#15662](https://github.com/ReviewStage/vespin/pull/15662))
- Updated the web demo to stage every Admin tab, pages, usage, and Managers
  ([#15701](https://github.com/ReviewStage/vespin/pull/15701),
  [#15689](https://github.com/ReviewStage/vespin/pull/15689),
  [#15693](https://github.com/ReviewStage/vespin/pull/15693),
  [#15694](https://github.com/ReviewStage/vespin/pull/15694))
- Updated security checks on custom MCP sign-in links and automation access
  ([#15735](https://github.com/ReviewStage/vespin/pull/15735),
  [#15696](https://github.com/ReviewStage/vespin/pull/15696),
  [#15686](https://github.com/ReviewStage/vespin/pull/15686),
  [#15644](https://github.com/ReviewStage/vespin/pull/15644))

## 0.66.1 — 2026-12-19

### Improvements

- Sidebar rows glide into place when the list changes
  ([#15627](https://github.com/ReviewStage/vespin/pull/15627))
- Slack mentions work in the repository their message names, or your last one
  ([#15492](https://github.com/ReviewStage/vespin/pull/15492))

### Misc

- Updated iOS session replay to record in PostHog with your content masked
  ([#15451](https://github.com/ReviewStage/vespin/pull/15451))

## 0.66.0 — 2026-12-19

### A simpler Settings

Settings drops its restating captions and sublines, turns on/off choices into
switches, and regroups its pages: a new Git page holds Commit author and GitHub
wakes, Follow-up behavior moves to Agents, and Connected accounts is
Integrations again.

[#15578](https://github.com/ReviewStage/vespin/pull/15578)
[#15579](https://github.com/ReviewStage/vespin/pull/15579)
[#15580](https://github.com/ReviewStage/vespin/pull/15580)
[#15582](https://github.com/ReviewStage/vespin/pull/15582)
[#15583](https://github.com/ReviewStage/vespin/pull/15583)
[#15584](https://github.com/ReviewStage/vespin/pull/15584)
[#15585](https://github.com/ReviewStage/vespin/pull/15585)
[#15586](https://github.com/ReviewStage/vespin/pull/15586)
[#15587](https://github.com/ReviewStage/vespin/pull/15587)
[#15588](https://github.com/ReviewStage/vespin/pull/15588)
[#15589](https://github.com/ReviewStage/vespin/pull/15589)
[#15590](https://github.com/ReviewStage/vespin/pull/15590)
[#15591](https://github.com/ReviewStage/vespin/pull/15591)
[#15592](https://github.com/ReviewStage/vespin/pull/15592)
[#15593](https://github.com/ReviewStage/vespin/pull/15593)
[#15594](https://github.com/ReviewStage/vespin/pull/15594)
[#15595](https://github.com/ReviewStage/vespin/pull/15595)
[#15596](https://github.com/ReviewStage/vespin/pull/15596)
[#15597](https://github.com/ReviewStage/vespin/pull/15597)
[#15598](https://github.com/ReviewStage/vespin/pull/15598)
[#15599](https://github.com/ReviewStage/vespin/pull/15599)
[#15600](https://github.com/ReviewStage/vespin/pull/15600)
[#15601](https://github.com/ReviewStage/vespin/pull/15601)
[#15602](https://github.com/ReviewStage/vespin/pull/15602)
[#15603](https://github.com/ReviewStage/vespin/pull/15603)
[#15604](https://github.com/ReviewStage/vespin/pull/15604)
[#15605](https://github.com/ReviewStage/vespin/pull/15605)
[#15606](https://github.com/ReviewStage/vespin/pull/15606)
[#15607](https://github.com/ReviewStage/vespin/pull/15607)
[#15608](https://github.com/ReviewStage/vespin/pull/15608)
[#15610](https://github.com/ReviewStage/vespin/pull/15610)
[#15611](https://github.com/ReviewStage/vespin/pull/15611)
[#15613](https://github.com/ReviewStage/vespin/pull/15613)
[#15614](https://github.com/ReviewStage/vespin/pull/15614)
[#15615](https://github.com/ReviewStage/vespin/pull/15615)
[#15616](https://github.com/ReviewStage/vespin/pull/15616)
[#15617](https://github.com/ReviewStage/vespin/pull/15617)
[#15618](https://github.com/ReviewStage/vespin/pull/15618)
[#15619](https://github.com/ReviewStage/vespin/pull/15619)
[#15620](https://github.com/ReviewStage/vespin/pull/15620)
[#15621](https://github.com/ReviewStage/vespin/pull/15621)
[#15622](https://github.com/ReviewStage/vespin/pull/15622)
[#15623](https://github.com/ReviewStage/vespin/pull/15623)
[#15624](https://github.com/ReviewStage/vespin/pull/15624)
[#15625](https://github.com/ReviewStage/vespin/pull/15625)
[#15626](https://github.com/ReviewStage/vespin/pull/15626)
[#15628](https://github.com/ReviewStage/vespin/pull/15628)

### One tool gateway for your connected apps

Agents now reach every connected app through one Vespin gateway that finds and
calls its tools, and transcripts show each call as the app and tool it used.

[#15483](https://github.com/ReviewStage/vespin/pull/15483)
[#15484](https://github.com/ReviewStage/vespin/pull/15484)
[#15485](https://github.com/ReviewStage/vespin/pull/15485)
[#15494](https://github.com/ReviewStage/vespin/pull/15494)

### Reply in Slack as yourself

Connect your own Slack account from Your Slack, or reuse your agents' Slack
sign-in, and your replies, edits, and reactions post to Slack as you.

[#14774](https://github.com/ReviewStage/vespin/pull/14774)
[#14763](https://github.com/ReviewStage/vespin/pull/14763)
[#15035](https://github.com/ReviewStage/vespin/pull/15035)
[#15448](https://github.com/ReviewStage/vespin/pull/15448)
[#15436](https://github.com/ReviewStage/vespin/pull/15436)
[#15449](https://github.com/ReviewStage/vespin/pull/15449)
[#15461](https://github.com/ReviewStage/vespin/pull/15461)

### Pinned memories

Pin a memory to put it in every agent's prompt, in place of workspace rules,
and the Memory page now stays fast with long lists.

[#15503](https://github.com/ReviewStage/vespin/pull/15503)
[#15486](https://github.com/ReviewStage/vespin/pull/15486)
[#15507](https://github.com/ReviewStage/vespin/pull/15507)
[#15609](https://github.com/ReviewStage/vespin/pull/15609)

### Improvements

- Dictation now works without adding your own OpenAI key
  ([#15572](https://github.com/ReviewStage/vespin/pull/15572))
- Replies to a to-do ask lead with your words and fold the steps behind
  an "X/N done" tally
  ([#15581](https://github.com/ReviewStage/vespin/pull/15581),
  [#15475](https://github.com/ReviewStage/vespin/pull/15475))
- See who else is viewing an agent as avatars in the task's title bar
  ([#15560](https://github.com/ReviewStage/vespin/pull/15560),
  [#15557](https://github.com/ReviewStage/vespin/pull/15557),
  [#15562](https://github.com/ReviewStage/vespin/pull/15562))
- Focus in the Inbox answers H for Later, U for read or unread, R to reply,
  and Shift+/ for its shortcuts
  ([#15490](https://github.com/ReviewStage/vespin/pull/15490),
  [#15464](https://github.com/ReviewStage/vespin/pull/15464),
  [#15501](https://github.com/ReviewStage/vespin/pull/15501))
- Shift+Cmd+F opens message Search
  ([#15467](https://github.com/ReviewStage/vespin/pull/15467))
- Link and open comments on pictures, and copy a link to one message in an
  Inbox thread
  ([#15459](https://github.com/ReviewStage/vespin/pull/15459),
  [#15412](https://github.com/ReviewStage/vespin/pull/15412))
- Inbox cards and the thread pane drop the resolve circle
  ([#15295](https://github.com/ReviewStage/vespin/pull/15295))
- Managers hear once a day about their agents' pull requests with merge
  conflicts
  ([#15460](https://github.com/ReviewStage/vespin/pull/15460))
- Managers stay out of Slack thread messages meant for others
  ([#15495](https://github.com/ReviewStage/vespin/pull/15495))
- Fewer, simpler MCP tools: automations save through one `save_automation`
  tool
  ([#15321](https://github.com/ReviewStage/vespin/pull/15321),
  [#15432](https://github.com/ReviewStage/vespin/pull/15432))
- The sidebar, sync, and iOS Inbox and transcripts stay smoother as agents
  update
  ([#15556](https://github.com/ReviewStage/vespin/pull/15556),
  [#15252](https://github.com/ReviewStage/vespin/pull/15252),
  [#15253](https://github.com/ReviewStage/vespin/pull/15253),
  [#15251](https://github.com/ReviewStage/vespin/pull/15251),
  [#15099](https://github.com/ReviewStage/vespin/pull/15099),
  [#15100](https://github.com/ReviewStage/vespin/pull/15100))

### Fixes

- Fixed Drafts listing words the Manager thread's reply box opened without
  ([#15382](https://github.com/ReviewStage/vespin/pull/15382))
- Fixed withdrawn or replaced Manager asks staying in the Inbox
  ([#15453](https://github.com/ReviewStage/vespin/pull/15453))
- Fixed comment chips and cards drawing differently across desktop, web, and
  iOS, and their links opening in the wrong place
  ([#15458](https://github.com/ReviewStage/vespin/pull/15458),
  [#15454](https://github.com/ReviewStage/vespin/pull/15454),
  [#15409](https://github.com/ReviewStage/vespin/pull/15409))
- Fixed mention chips you can't open looking openable
  ([#15445](https://github.com/ReviewStage/vespin/pull/15445))
- Fixed pictures in a chat group drawing at different sizes and picture chips
  missing thumbnails
  ([#15488](https://github.com/ReviewStage/vespin/pull/15488),
  [#15401](https://github.com/ReviewStage/vespin/pull/15401),
  [#15456](https://github.com/ReviewStage/vespin/pull/15456))
- Fixed @ mentions missing in comments on a page opened from the Inbox, and
  Inbox page cards opening at the wrong version
  ([#15406](https://github.com/ReviewStage/vespin/pull/15406),
  [#15466](https://github.com/ReviewStage/vespin/pull/15466))
- Fixed agents' broken picture embeds and links to threads that don't exist
  ([#15476](https://github.com/ReviewStage/vespin/pull/15476),
  [#15473](https://github.com/ReviewStage/vespin/pull/15473),
  [#15463](https://github.com/ReviewStage/vespin/pull/15463),
  [#15370](https://github.com/ReviewStage/vespin/pull/15370),
  [#15452](https://github.com/ReviewStage/vespin/pull/15452))
- Fixed Manager closing summaries and late pushes for a Manager's turn
  ([#15380](https://github.com/ReviewStage/vespin/pull/15380))
- Fixed an agent's wakeup being dropped when its pull request merged or closed
  ([#15419](https://github.com/ReviewStage/vespin/pull/15419))
- Fixed dropping an iCloud file into the desktop app
  ([#15403](https://github.com/ReviewStage/vespin/pull/15403))
- Fixed the shortcuts list missing message menu keys
  ([#15471](https://github.com/ReviewStage/vespin/pull/15471))
- Fixed web links to a workspace's drafts, search, and machines
  ([#15555](https://github.com/ReviewStage/vespin/pull/15555))
- Fixed iOS cold launches from a push not opening its ask, and Search losing
  its top bar while typing
  ([#15509](https://github.com/ReviewStage/vespin/pull/15509),
  [#15243](https://github.com/ReviewStage/vespin/pull/15243),
  [#15369](https://github.com/ReviewStage/vespin/pull/15369),
  [#15359](https://github.com/ReviewStage/vespin/pull/15359))

### Misc

- Added a public, no-signup demo workspace at `/demo`
  ([#15264](https://github.com/ReviewStage/vespin/pull/15264),
  [#15435](https://github.com/ReviewStage/vespin/pull/15435),
  [#15438](https://github.com/ReviewStage/vespin/pull/15438),
  [#15440](https://github.com/ReviewStage/vespin/pull/15440))
- Updated the docs, README, and landing page copy in plain voice
  ([#15437](https://github.com/ReviewStage/vespin/pull/15437),
  [#15472](https://github.com/ReviewStage/vespin/pull/15472),
  [#15277](https://github.com/ReviewStage/vespin/pull/15277),
  [#15468](https://github.com/ReviewStage/vespin/pull/15468))
- Updated Preview environments to keep their own keys and clear copied work
  ([#15576](https://github.com/ReviewStage/vespin/pull/15576),
  [#15577](https://github.com/ReviewStage/vespin/pull/15577))

## 0.65.0 — 2026-12-18

### Lighter local sandboxes and automatic disk cleanup

Idle local host VMs now stop cleanly instead of writing multi-gigabyte memory
checkpoints, while keeping your workspace disk intact on wake and automatically
pruning stale checkpoints and unused starter images.

[#15399](https://github.com/ReviewStage/vespin/pull/15399)
[#15356](https://github.com/ReviewStage/vespin/pull/15356)
[#15353](https://github.com/ReviewStage/vespin/pull/15353)

### Cross-workspace inbox, tasks, and agents in MCP

Read your inbox and list tasks and agents across all your workspaces from the
member MCP and CLI, look up tasks and pull requests by key or repository without
naming a workspace, and get workspace time zones and your Chief of Staff from
`list_workspaces`.

[#15299](https://github.com/ReviewStage/vespin/pull/15299)
[#15300](https://github.com/ReviewStage/vespin/pull/15300)
[#15294](https://github.com/ReviewStage/vespin/pull/15294)
[#15282](https://github.com/ReviewStage/vespin/pull/15282)
[#15281](https://github.com/ReviewStage/vespin/pull/15281)
[#15307](https://github.com/ReviewStage/vespin/pull/15307)
[#15287](https://github.com/ReviewStage/vespin/pull/15287)
[#15322](https://github.com/ReviewStage/vespin/pull/15322)
[#15283](https://github.com/ReviewStage/vespin/pull/15283)
[#15285](https://github.com/ReviewStage/vespin/pull/15285)
[#15271](https://github.com/ReviewStage/vespin/pull/15271)
[#15278](https://github.com/ReviewStage/vespin/pull/15278)
[#15304](https://github.com/ReviewStage/vespin/pull/15304)
[#15319](https://github.com/ReviewStage/vespin/pull/15319)
[#15266](https://github.com/ReviewStage/vespin/pull/15266)
[#15293](https://github.com/ReviewStage/vespin/pull/15293)
[#15272](https://github.com/ReviewStage/vespin/pull/15272)
[#15284](https://github.com/ReviewStage/vespin/pull/15284)

### Updated Manager chats and proposal cards

Manager chats now open with a header, day dividers, and the Manager's name in
the composer, while Managers propose new automations and Managers through review
cards and pause idle Chief of Staff check-ins after a week.

[#15315](https://github.com/ReviewStage/vespin/pull/15315)
[#15312](https://github.com/ReviewStage/vespin/pull/15312)
[#15073](https://github.com/ReviewStage/vespin/pull/15073)
[#15384](https://github.com/ReviewStage/vespin/pull/15384)
[#15265](https://github.com/ReviewStage/vespin/pull/15265)

### Improvements

- Voice calls with GPT Live now run on `gpt-live-1.2`
  ([#15405](https://github.com/ReviewStage/vespin/pull/15405))
- Typing `@` in a composer now lists Managers first, followed by workspace
  members
  ([#15375](https://github.com/ReviewStage/vespin/pull/15375))
- Inbox asks now use a cleaner "Needs you" label and drop redundant "Answered"
  and "Last reply" text
  ([#15333](https://github.com/ReviewStage/vespin/pull/15333))
- Task search now matches singular and plural forms of your search words
  ([#15323](https://github.com/ReviewStage/vespin/pull/15323))
- Share into Vespin on iOS with an iMessage-style sheet featuring a To field and
  the recipient's live chat
  ([#15119](https://github.com/ReviewStage/vespin/pull/15119))
- Enjoy Slack-proportioned Home and Manager chats, cleaner Search rows, and
  quieter iPad sidebar headers on iOS
  ([#15225](https://github.com/ReviewStage/vespin/pull/15225),
  [#15217](https://github.com/ReviewStage/vespin/pull/15217),
  [#15248](https://github.com/ReviewStage/vespin/pull/15248),
  [#15361](https://github.com/ReviewStage/vespin/pull/15361))
- Manager pages switch faster without re-rendering kept pages or header actions
  ([#15364](https://github.com/ReviewStage/vespin/pull/15364),
  [#15365](https://github.com/ReviewStage/vespin/pull/15365))

### Fixes

- Fixed Done cards lingering on the Inbox deck before their close completes
  ([#15404](https://github.com/ReviewStage/vespin/pull/15404))
- Fixed composer drafts remaining after a message is sent
  ([#15374](https://github.com/ReviewStage/vespin/pull/15374))
- Fixed clicking a search hit on an Inbox reply not opening that reply directly
  ([#15381](https://github.com/ReviewStage/vespin/pull/15381))
- Fixed opening a Manager's draft thread from Drafts & sent taking two steps or
  opening outside its chat
  ([#15373](https://github.com/ReviewStage/vespin/pull/15373),
  [#15360](https://github.com/ReviewStage/vespin/pull/15360))
- Fixed window data not refreshing when you return to the Vespin window
  ([#15376](https://github.com/ReviewStage/vespin/pull/15376))
- Fixed the Manager chat's New divider not resetting when you return to the
  window
  ([#15306](https://github.com/ReviewStage/vespin/pull/15306))
- Fixed inline code chips wrapping their closing edge onto the previous line and
  word chip comment counts overlapping following text
  ([#15383](https://github.com/ReviewStage/vespin/pull/15383),
  [#15239](https://github.com/ReviewStage/vespin/pull/15239),
  [#15244](https://github.com/ReviewStage/vespin/pull/15244))
- Fixed withdrawn asks still showing choice buttons in the main Manager chat
  or missing their reason
  ([#15254](https://github.com/ReviewStage/vespin/pull/15254),
  [#15258](https://github.com/ReviewStage/vespin/pull/15258),
  [#15259](https://github.com/ReviewStage/vespin/pull/15259))
- Fixed Chief of Staff not explaining why Send is disabled before you connect a
  provider
  ([#15249](https://github.com/ReviewStage/vespin/pull/15249))
- Fixed long turns stalling when reading large transcript rows, or queued turns
  hanging when stopped or when a runner fails before starting
  ([#15402](https://github.com/ReviewStage/vespin/pull/15402),
  [#15395](https://github.com/ReviewStage/vespin/pull/15395),
  [#15363](https://github.com/ReviewStage/vespin/pull/15363),
  [#15355](https://github.com/ReviewStage/vespin/pull/15355),
  [#15396](https://github.com/ReviewStage/vespin/pull/15396))
- Fixed cloud transcripts missing or misordering entries across checkout paths
  ([#15387](https://github.com/ReviewStage/vespin/pull/15387),
  [#15393](https://github.com/ReviewStage/vespin/pull/15393))
- Fixed Cursor API key refusals and organization-refused Claude plans being
  misclassified, and let provider keys save without a pre-check
  ([#15325](https://github.com/ReviewStage/vespin/pull/15325),
  [#15326](https://github.com/ReviewStage/vespin/pull/15326),
  [#15334](https://github.com/ReviewStage/vespin/pull/15334),
  [#15260](https://github.com/ReviewStage/vespin/pull/15260))
- Fixed credentials appearing in activity lines, push notifications, or agent
  GitHub mention replies
  ([#15290](https://github.com/ReviewStage/vespin/pull/15290),
  [#15301](https://github.com/ReviewStage/vespin/pull/15301),
  [#15303](https://github.com/ReviewStage/vespin/pull/15303),
  [#15302](https://github.com/ReviewStage/vespin/pull/15302))
- Fixed `vespin` CLI hiding the error message on unexpected failures and
  `wait_for_agent` exceeding MCP's 60-second tool timeout
  ([#15338](https://github.com/ReviewStage/vespin/pull/15338),
  [#15276](https://github.com/ReviewStage/vespin/pull/15276))
- Fixed oversized local runs causing host daemon encoding errors and leaked
  Claude SDK temp directories filling sandbox disks
  ([#15354](https://github.com/ReviewStage/vespin/pull/15354),
  [#15262](https://github.com/ReviewStage/vespin/pull/15262),
  [#15257](https://github.com/ReviewStage/vespin/pull/15257))
- Fixed iOS keyboard staying up after an inline feed reply and Inbox cards
  jumping during scroll
  ([#15348](https://github.com/ReviewStage/vespin/pull/15348),
  [#15337](https://github.com/ReviewStage/vespin/pull/15337),
  [#15351](https://github.com/ReviewStage/vespin/pull/15351),
  [#15308](https://github.com/ReviewStage/vespin/pull/15308),
  [#15335](https://github.com/ReviewStage/vespin/pull/15335),
  [#15166](https://github.com/ReviewStage/vespin/pull/15166))

### Misc

- Added automated retention cleanup for unused Vercel drives and snapshots
  ([#15377](https://github.com/ReviewStage/vespin/pull/15377))
- Updated `PRIVACY.md`, `CONTRIBUTING.md`, `SECURITY.md`, and
  `.github/RELEASE.md`
  ([#15329](https://github.com/ReviewStage/vespin/pull/15329),
  [#15332](https://github.com/ReviewStage/vespin/pull/15332))
- Updated AI SDK, MCP SDK, and dependency versions
  ([#15352](https://github.com/ReviewStage/vespin/pull/15352))

## 0.64.0 — 2026-12-17

### Message search

Search messages across chats, threads, and tasks from the new Search page or the
⌘K command palette, with matching snippets and your own messages ranked first.

[#15107](https://github.com/ReviewStage/vespin/pull/15107)
[#15105](https://github.com/ReviewStage/vespin/pull/15105)
[#15101](https://github.com/ReviewStage/vespin/pull/15101)
[#15093](https://github.com/ReviewStage/vespin/pull/15093)
[#15176](https://github.com/ReviewStage/vespin/pull/15176)
[#15169](https://github.com/ReviewStage/vespin/pull/15169)
[#15173](https://github.com/ReviewStage/vespin/pull/15173)

![The Search page with autocorrect typed and Best match chosen: under Manager chat · iOS engineer, Dean Stratakos's message comes first with the messages around it, then the iOS engineer's; under Inbox · Ship the autocorrect fix in ios-v0.1.14?, Dean's answer and an agent's reply; then task STAG-14107 iOS autocorrect fix](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.64.0/message-search.4087aa47652a.png)

### Comment reviews, unread tracking, and edit history

Comment on any picture or standalone Page, batch picture comments into a single
review for the agent, track unread threads with dots and an Unread filter, and
inspect a comment's edit history.

[#15084](https://github.com/ReviewStage/vespin/pull/15084)
[#15094](https://github.com/ReviewStage/vespin/pull/15094)
[#15085](https://github.com/ReviewStage/vespin/pull/15085)
[#15228](https://github.com/ReviewStage/vespin/pull/15228)
[#15200](https://github.com/ReviewStage/vespin/pull/15200)
[#15186](https://github.com/ReviewStage/vespin/pull/15186)
[#15180](https://github.com/ReviewStage/vespin/pull/15180)
[#15209](https://github.com/ReviewStage/vespin/pull/15209)
[#15210](https://github.com/ReviewStage/vespin/pull/15210)
[#15211](https://github.com/ReviewStage/vespin/pull/15211)
[#15214](https://github.com/ReviewStage/vespin/pull/15214)
[#15219](https://github.com/ReviewStage/vespin/pull/15219)

### Needs your call and Needs your look in Inbox

Your Inbox now splits Manager messages into Needs your call for asks waiting on
a decision and Needs your look for updates, results, and alerts, while quiet
replies stay out of your unread count.

[#15081](https://github.com/ReviewStage/vespin/pull/15081)
[#15078](https://github.com/ReviewStage/vespin/pull/15078)

### Drag and drop across chats, Inbox, and sidebar

Drop files, pictures, text, or links onto any Manager or coding agent row in the
sidebar, an Inbox card, or a chat window to attach them straight into a reply.

[#15088](https://github.com/ReviewStage/vespin/pull/15088)
[#15191](https://github.com/ReviewStage/vespin/pull/15191)
[#15177](https://github.com/ReviewStage/vespin/pull/15177)
[#15182](https://github.com/ReviewStage/vespin/pull/15182)
[#15184](https://github.com/ReviewStage/vespin/pull/15184)
[#15091](https://github.com/ReviewStage/vespin/pull/15091)

### Improvements

- Review Manager and automation proposals with Create and Edit… buttons to
  adjust details before creating
  ([#15053](https://github.com/ReviewStage/vespin/pull/15053))
- Hide Page comment pins from the page menu or with Shift+C, see open threads on
  the page outline, and group overlapping pins automatically
  ([#15165](https://github.com/ReviewStage/vespin/pull/15165),
  [#15162](https://github.com/ReviewStage/vespin/pull/15162),
  [#15158](https://github.com/ReviewStage/vespin/pull/15158),
  [#15161](https://github.com/ReviewStage/vespin/pull/15161),
  [#15155](https://github.com/ReviewStage/vespin/pull/15155),
  [#15154](https://github.com/ReviewStage/vespin/pull/15154),
  [#15156](https://github.com/ReviewStage/vespin/pull/15156))
- Press ⌘F to find inside Drafts & Sent, a Manager's Pinned tab, and the Search
  page
  ([#15198](https://github.com/ReviewStage/vespin/pull/15198),
  [#15197](https://github.com/ReviewStage/vespin/pull/15197),
  [#15199](https://github.com/ReviewStage/vespin/pull/15199))
- Quoted messages now show attached pictures as inline chips inside the quote
  card
  ([#15221](https://github.com/ReviewStage/vespin/pull/15221))
- Typing a bare `@` now lists Managers at the top of the mention menu
  ([#15227](https://github.com/ReviewStage/vespin/pull/15227),
  [#15224](https://github.com/ReviewStage/vespin/pull/15224))
- Managers now show a pinned count on their Pinned tab and hide their Inbox tab
  when empty
  ([#15151](https://github.com/ReviewStage/vespin/pull/15151),
  [#15157](https://github.com/ReviewStage/vespin/pull/15157))
- Coding agents now share your workspace-wide GitHub App access and clone
  unseeded cloud repositories in the background
  ([#15193](https://github.com/ReviewStage/vespin/pull/15193),
  [#15195](https://github.com/ReviewStage/vespin/pull/15195))
- Agents now tell you when a full disk stops a turn and offer to start a fresh
  agent, and Managers automatically rotate a full sandbox
  ([#15057](https://github.com/ReviewStage/vespin/pull/15057),
  [#15220](https://github.com/ReviewStage/vespin/pull/15220),
  [#15223](https://github.com/ReviewStage/vespin/pull/15223))
- Manage Slack app tokens under Settings › Workspace › Slack as "Slack apps for
  Managers"
  ([#15159](https://github.com/ReviewStage/vespin/pull/15159))
- Manage every supported model provider from `vespin keys` and the Connect agent
  card
  ([#14047](https://github.com/ReviewStage/vespin/pull/14047))

### Fixes

- Fixed Manager threads in Inbox not showing the latest open ask's title
  ([#15234](https://github.com/ReviewStage/vespin/pull/15234))
- Fixed Inbox answers appearing in the wrong Manager ask thread
  ([#15231](https://github.com/ReviewStage/vespin/pull/15231))
- Fixed withdrawn asks showing their reason twice or matching the wrong chat row
  ([#15201](https://github.com/ReviewStage/vespin/pull/15201),
  [#15204](https://github.com/ReviewStage/vespin/pull/15204))
- Fixed before-and-after videos not autoplaying in the attachment viewer
  ([#15208](https://github.com/ReviewStage/vespin/pull/15208))
- Fixed Page comment pins overlapping list numbers or sitting inside text blocks
  ([#15215](https://github.com/ReviewStage/vespin/pull/15215),
  [#15152](https://github.com/ReviewStage/vespin/pull/15152))
- Fixed Managers not reading comments on pictures copied into their chat
  ([#15222](https://github.com/ReviewStage/vespin/pull/15222))
- Fixed context menus staying open when clicking the button that opened them
  ([#15128](https://github.com/ReviewStage/vespin/pull/15128))
- Fixed a Manager's working animation playing outside its sidebar row, header,
  and working line
  ([#15160](https://github.com/ReviewStage/vespin/pull/15160))
- Fixed "Back to the feed" appearing in Inbox when you had not navigated from
  the feed
  ([#15153](https://github.com/ReviewStage/vespin/pull/15153))
- Fixed agents waking on pull request checks before CI ran or when no workflows
  exist
  ([#15118](https://github.com/ReviewStage/vespin/pull/15118),
  [#15120](https://github.com/ReviewStage/vespin/pull/15120))
- Fixed commands failing on This Mac right after a local agent resumes
  ([#15171](https://github.com/ReviewStage/vespin/pull/15171),
  [#15170](https://github.com/ReviewStage/vespin/pull/15170))
- Fixed `vespin` CLI not explaining when a thread reply is queued while its
  Manager starts
  ([#15077](https://github.com/ReviewStage/vespin/pull/15077))
- Fixed cloud agent sends failing immediately when the sandbox provider is
  temporarily unavailable
  ([#15233](https://github.com/ReviewStage/vespin/pull/15233),
  [#15205](https://github.com/ReviewStage/vespin/pull/15205),
  [#15129](https://github.com/ReviewStage/vespin/pull/15129))
- Fixed drops onto a Manager row or chat composer being lost while the editor
  loads
  ([#15183](https://github.com/ReviewStage/vespin/pull/15183),
  [#15181](https://github.com/ReviewStage/vespin/pull/15181))

### Misc

- Updated bundled smolvm to 1.41.3
  ([#15171](https://github.com/ReviewStage/vespin/pull/15171))
- Updated `PRIVACY.md` to a concise category-level policy and refreshed
  `README.md` with getting-started steps
  ([#15126](https://github.com/ReviewStage/vespin/pull/15126),
  [#15127](https://github.com/ReviewStage/vespin/pull/15127))
- Updated Settings › Billing to label cost sections as Spend and clarified
  wording on Workspace machines, Connected accounts, and pull request footers
  ([#15150](https://github.com/ReviewStage/vespin/pull/15150),
  [#15124](https://github.com/ReviewStage/vespin/pull/15124),
  [#15149](https://github.com/ReviewStage/vespin/pull/15149),
  [#15164](https://github.com/ReviewStage/vespin/pull/15164))

## 0.63.0 — 2026-12-15

### Inbox Focus view

Your Inbox now opens on Focus, showing one thread at a time with Now is clear
and All caught up checkpoints. Switch to Feed from the header or step back
through handled cards with ⌘[ and ⌘].

[#14701](https://github.com/ReviewStage/vespin/pull/14701)
[#14641](https://github.com/ReviewStage/vespin/pull/14641)
[#14655](https://github.com/ReviewStage/vespin/pull/14655)
[#14613](https://github.com/ReviewStage/vespin/pull/14613)
[#14846](https://github.com/ReviewStage/vespin/pull/14846)

![The Inbox in Focus view showing one thread, an ask about whether e resolves or archives a card, with the Focus and Feed switcher in the header and Skip and Done beneath](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.63.0/inbox-focus-view.1d0a47529235.png)

### Persistent reasoning for GPT-6.3 Astra

Choose Persistent effort on GPT-6.3 Astra and Astra Fast to let an agent keep
working on long-running tasks past the 24-hour cap, with live status showing
when it is running or sleeping.

[#15010](https://github.com/ReviewStage/vespin/pull/15010)
[#15004](https://github.com/ReviewStage/vespin/pull/15004)
[#15006](https://github.com/ReviewStage/vespin/pull/15006)

![GPT-6.3 Astra's effort menu open with Persistent above Max, under the agent's ∞ Persistent status line counting past 26 hours](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.63.0/persistent-reasoning-for-gpt-6-3-astra.8613a59e5a08.png)

### Linear integration and automation triggers

Connect Linear from Settings › Workspace, preview Linear and Notion links on
hover, and trigger automations from Linear events.

[#14969](https://github.com/ReviewStage/vespin/pull/14969)
[#14964](https://github.com/ReviewStage/vespin/pull/14964)
[#14980](https://github.com/ReviewStage/vespin/pull/14980)
[#14963](https://github.com/ReviewStage/vespin/pull/14963)
[#14990](https://github.com/ReviewStage/vespin/pull/14990)

### Comment on images and recordings

Switch into Comment mode on any image or recording in the media viewer to pin
comments to a region or timestamp, and review chaptered recordings with a
synced before-and-after player.

[#14724](https://github.com/ReviewStage/vespin/pull/14724)
[#15043](https://github.com/ReviewStage/vespin/pull/15043)
[#14497](https://github.com/ReviewStage/vespin/pull/14497)
[#14625](https://github.com/ReviewStage/vespin/pull/14625)
[#14819](https://github.com/ReviewStage/vespin/pull/14819)

![The media viewer in Comment mode over a Preferences screenshot, a comment pinned to one of its rows, and its thread open in the comments column](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.63.0/comment-on-images-and-recordings.dd747d40885a.png)

### Docked ask tray under Pages

When a Page has an open ask, you can now decide or answer it from a docked tray
underneath the page on desktop, web, and iOS.

[#14607](https://github.com/ReviewStage/vespin/pull/14607)
[#14721](https://github.com/ReviewStage/vespin/pull/14721)
[#14634](https://github.com/ReviewStage/vespin/pull/14634)

### Redesigned iOS Home, Catch up, and DMs

The iOS app now opens on a desktop-style Home screen with Catch up replacing
the Inbox tab, a dedicated DMs tab, bubble transcripts, Drafts & sent, and a
redesigned Manager face picker.

[#14511](https://github.com/ReviewStage/vespin/pull/14511)
[#14690](https://github.com/ReviewStage/vespin/pull/14690)
[#14910](https://github.com/ReviewStage/vespin/pull/14910)
[#14443](https://github.com/ReviewStage/vespin/pull/14443)
[#14444](https://github.com/ReviewStage/vespin/pull/14444)
[#14274](https://github.com/ReviewStage/vespin/pull/14274)
[#14284](https://github.com/ReviewStage/vespin/pull/14284)
[#14600](https://github.com/ReviewStage/vespin/pull/14600)
[#14719](https://github.com/ReviewStage/vespin/pull/14719)

### Improvements

- Install desktop updates automatically when your Mac is locked or idle for 15
  minutes
  ([#14704](https://github.com/ReviewStage/vespin/pull/14704))
- Answer Manager form asks directly inside Slack, sync reactions both ways,
  attach linked Pages, and let Managers post through the workspace bot by
  default
  ([#15032](https://github.com/ReviewStage/vespin/pull/15032),
  [#14609](https://github.com/ReviewStage/vespin/pull/14609),
  [#14702](https://github.com/ReviewStage/vespin/pull/14702),
  [#14705](https://github.com/ReviewStage/vespin/pull/14705),
  [#14729](https://github.com/ReviewStage/vespin/pull/14729),
  [#15031](https://github.com/ReviewStage/vespin/pull/15031),
  [#14720](https://github.com/ReviewStage/vespin/pull/14720))
- Install Vespin's Agent Plugin with `vespin mcp install`, and find, create, or
  read Managers and wait on agents from the CLI and member MCP
  ([#14998](https://github.com/ReviewStage/vespin/pull/14998),
  [#14994](https://github.com/ReviewStage/vespin/pull/14994),
  [#14970](https://github.com/ReviewStage/vespin/pull/14970),
  [#14940](https://github.com/ReviewStage/vespin/pull/14940),
  [#14976](https://github.com/ReviewStage/vespin/pull/14976),
  [#14935](https://github.com/ReviewStage/vespin/pull/14935),
  [#14941](https://github.com/ReviewStage/vespin/pull/14941))
- Draft pictures and files now sync across desktop, web, and iOS
  ([#14815](https://github.com/ReviewStage/vespin/pull/14815),
  [#14820](https://github.com/ReviewStage/vespin/pull/14820),
  [#14811](https://github.com/ReviewStage/vespin/pull/14811))
- Messages created through the CLI or Vespin MCP now show the app badge beside
  the author's name
  ([#15011](https://github.com/ReviewStage/vespin/pull/15011),
  [#15005](https://github.com/ReviewStage/vespin/pull/15005))
- Copy chips in chat and paste them back into Vespin as chips, and link
  directly to a heading inside a Page
  ([#14796](https://github.com/ReviewStage/vespin/pull/14796),
  [#14916](https://github.com/ReviewStage/vespin/pull/14916))
- Turn on Developer mode in Settings › About to view raw message text and a
  read-only Manager Transcript tab
  ([#14840](https://github.com/ReviewStage/vespin/pull/14840),
  [#14839](https://github.com/ReviewStage/vespin/pull/14839))
- Test webhook automations with a curl snippet, Send test popover, and
  one-click Replay, with automatic retry and pause after three failures
  ([#14495](https://github.com/ReviewStage/vespin/pull/14495),
  [#15018](https://github.com/ReviewStage/vespin/pull/15018))
- Start a new agent directly from any Manager or Chief of Staff row in the
  sidebar, and expand or collapse all Managers at once
  ([#15002](https://github.com/ReviewStage/vespin/pull/15002),
  [#15048](https://github.com/ReviewStage/vespin/pull/15048),
  [#14589](https://github.com/ReviewStage/vespin/pull/14589),
  [#15046](https://github.com/ReviewStage/vespin/pull/15046))
- Mention Managers in their own `@` group above Agents, and sort sidebar
  Managers by recent activity by default
  ([#14862](https://github.com/ReviewStage/vespin/pull/14862),
  [#14747](https://github.com/ReviewStage/vespin/pull/14747))
- Reply to a Manager's ask inline under its message, and see an Unread label on
  threads with unread replies
  ([#14845](https://github.com/ReviewStage/vespin/pull/14845),
  [#14725](https://github.com/ReviewStage/vespin/pull/14725),
  [#14989](https://github.com/ReviewStage/vespin/pull/14989))
- Streamlined pane headers move task, thread, diff, terminal, and pull request
  controls into their tab strips, and move the Page outline to a right-side
  minimap
  ([#14642](https://github.com/ReviewStage/vespin/pull/14642),
  [#14639](https://github.com/ReviewStage/vespin/pull/14639),
  [#14643](https://github.com/ReviewStage/vespin/pull/14643),
  [#14640](https://github.com/ReviewStage/vespin/pull/14640),
  [#14648](https://github.com/ReviewStage/vespin/pull/14648),
  [#14637](https://github.com/ReviewStage/vespin/pull/14637),
  [#14591](https://github.com/ReviewStage/vespin/pull/14591))
- Switch cloud browser previews between desktop, tablet, and phone viewport
  presets
  ([#14610](https://github.com/ReviewStage/vespin/pull/14610))
- View an installed skill's `SKILL.md` in the file pane and see its source on
  the card
  ([#14861](https://github.com/ReviewStage/vespin/pull/14861),
  [#14851](https://github.com/ReviewStage/vespin/pull/14851),
  [#14827](https://github.com/ReviewStage/vespin/pull/14827))
- Estimate API-price value for plan-paid agents in Settings › Usage
  ([#14937](https://github.com/ReviewStage/vespin/pull/14937),
  [#14945](https://github.com/ReviewStage/vespin/pull/14945))
- Chief of Staff chats now open with a setup checklist for new workspaces
  ([#14731](https://github.com/ReviewStage/vespin/pull/14731),
  [#14799](https://github.com/ReviewStage/vespin/pull/14799),
  [#14730](https://github.com/ReviewStage/vespin/pull/14730))
- On iOS, revisit answered Catch up cards with Previous, undo multiple skips,
  scrub photos in the picture viewer, and see PR state icons, run actions, and
  Shake to Undo
  ([#14706](https://github.com/ReviewStage/vespin/pull/14706),
  [#14689](https://github.com/ReviewStage/vespin/pull/14689),
  [#14592](https://github.com/ReviewStage/vespin/pull/14592),
  [#14984](https://github.com/ReviewStage/vespin/pull/14984),
  [#14654](https://github.com/ReviewStage/vespin/pull/14654),
  [#14666](https://github.com/ReviewStage/vespin/pull/14666),
  [#14558](https://github.com/ReviewStage/vespin/pull/14558),
  [#14685](https://github.com/ReviewStage/vespin/pull/14685),
  [#14973](https://github.com/ReviewStage/vespin/pull/14973),
  [#14996](https://github.com/ReviewStage/vespin/pull/14996))

### Fixes

- Fixed GPT agents set to Max effort not running at Codex's max effort
  ([#15001](https://github.com/ReviewStage/vespin/pull/15001))
- Fixed withdrawn and replaced asks staying open in Inbox and Focus
  ([#14650](https://github.com/ReviewStage/vespin/pull/14650),
  [#14656](https://github.com/ReviewStage/vespin/pull/14656))
- Fixed answered asks leaking typed words into the next ask or saving stale
  drafts after sending
  ([#14623](https://github.com/ReviewStage/vespin/pull/14623),
  [#15042](https://github.com/ReviewStage/vespin/pull/15042),
  [#14695](https://github.com/ReviewStage/vespin/pull/14695))
- Fixed form asks not rendering inline fields in Manager chat and threads
  ([#14982](https://github.com/ReviewStage/vespin/pull/14982))
- Fixed Focus cards swiping on desktop trackpads or jumping when new Inbox
  items arrive
  ([#14798](https://github.com/ReviewStage/vespin/pull/14798),
  [#14808](https://github.com/ReviewStage/vespin/pull/14808),
  [#14588](https://github.com/ReviewStage/vespin/pull/14588))
- Fixed Inbox lists losing scroll position when new items arrive at the top
  ([#14836](https://github.com/ReviewStage/vespin/pull/14836))
- Fixed Manager messages being marked read while the window is unfocused or the
  iOS app is in the background
  ([#14859](https://github.com/ReviewStage/vespin/pull/14859),
  [#14858](https://github.com/ReviewStage/vespin/pull/14858))
- Fixed typed indentation and pasted line breaks being lost in sent messages
  ([#14955](https://github.com/ReviewStage/vespin/pull/14955),
  [#14943](https://github.com/ReviewStage/vespin/pull/14943))
- Fixed inline chips not selecting or copying alongside surrounding text
  ([#14760](https://github.com/ReviewStage/vespin/pull/14760),
  [#14804](https://github.com/ReviewStage/vespin/pull/14804))
- Fixed chat pictures cropping or overflowing instead of keeping their aspect
  ratio
  ([#14837](https://github.com/ReviewStage/vespin/pull/14837),
  [#14870](https://github.com/ReviewStage/vespin/pull/14870),
  [#14718](https://github.com/ReviewStage/vespin/pull/14718))
- Fixed draft pictures and files disappearing across app relaunches
  ([#14789](https://github.com/ReviewStage/vespin/pull/14789),
  [#14793](https://github.com/ReviewStage/vespin/pull/14793))
- Fixed Drafts & sent listing drafts whose only staged picks had lapsed
  ([#14622](https://github.com/ReviewStage/vespin/pull/14622))
- Fixed Select all not replacing Mark done and Couldn't do it on to-do asks
  ([#14769](https://github.com/ReviewStage/vespin/pull/14769),
  [#14787](https://github.com/ReviewStage/vespin/pull/14787))
- Fixed armed green pull requests not entering the merge queue automatically
  ([#15017](https://github.com/ReviewStage/vespin/pull/15017),
  [#15020](https://github.com/ReviewStage/vespin/pull/15020))
- Fixed This Mac disappearing from the machine list when turned off
  ([#14888](https://github.com/ReviewStage/vespin/pull/14888))
- Fixed iOS threads scrolling back to the newest message while loading and
  long-press menus firing taps underneath
  ([#14785](https://github.com/ReviewStage/vespin/pull/14785),
  [#14884](https://github.com/ReviewStage/vespin/pull/14884))

### Misc

- Updated bundled Codex to 0.178.0
  ([#15000](https://github.com/ReviewStage/vespin/pull/15000))
- Added over-the-air updates for iOS TestFlight builds
  ([#14619](https://github.com/ReviewStage/vespin/pull/14619),
  [#14614](https://github.com/ReviewStage/vespin/pull/14614))
- Removed the Slack result DM option from automations
  ([#14599](https://github.com/ReviewStage/vespin/pull/14599))

## 0.62.0 — 2026-12-13

### Cloud drafts across devices

Your unsent message drafts now sync to the cloud, so a draft you start on one
device stays ready wherever you pick up.

[#14425](https://github.com/ReviewStage/vespin/pull/14425)
[#14432](https://github.com/ReviewStage/vespin/pull/14432)

### Working style for Managers

Choose how independently your Managers act in Settings › Agents, from checking
in before acting to moving ahead on their own, and Chief of Staff can learn
your preference during weekday check-ins.

[#14405](https://github.com/ReviewStage/vespin/pull/14405)
[#14450](https://github.com/ReviewStage/vespin/pull/14450)

![Working style setting in Settings › Agents under Managers, its menu open to show Check with me, Balanced, and Autonomous with their descriptions](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.62.0/working-style-for-managers.png)

### Usage spend, compute hours, and filters

Settings › Usage now estimates API list-price spend, tracks cloud sandbox
compute hours, splits usage across Interactive, Managers, and Automations, and
lets you filter by person or provider.

[#14454](https://github.com/ReviewStage/vespin/pull/14454)
[#14461](https://github.com/ReviewStage/vespin/pull/14461)
[#14462](https://github.com/ReviewStage/vespin/pull/14462)
[#14479](https://github.com/ReviewStage/vespin/pull/14479)
[#14480](https://github.com/ReviewStage/vespin/pull/14480)

![Settings › Usage showing Person, Provider, and date range filters over Overview stats including Est. API value and Cloud sandbox hours, with the Source breakdown splitting usage across Interactive, Managers, and Automations](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.62.0/usage-spend-compute-hours-and-filters.png)

### Docked cloud browser controls

A docked control bar lets you take over and steer a cloud agent's browser or
desktop, while recordings now skip idle gaps automatically.

[#14382](https://github.com/ReviewStage/vespin/pull/14382)
[#14496](https://github.com/ReviewStage/vespin/pull/14496)

![A cloud agent's browser pane open to the Stage workspace's Inbox with the docked control bar along the bottom showing Watching Add j, k and e to Focus and Take control](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.62.0/docked-cloud-browser-controls.f1673232087b.png)

### Inbox side panel

Pages, pull requests, and files linked from your Inbox now open in a side panel
beside the feed so you can review them without losing your place.

[#14393](https://github.com/ReviewStage/vespin/pull/14393)

### Improvements

- Create a skill from a link or by hand, and let Managers propose installing or
  removing skills with confirmation cards
  ([#14331](https://github.com/ReviewStage/vespin/pull/14331),
  [#14343](https://github.com/ReviewStage/vespin/pull/14343))
- Managers can now propose workspace setup script and run action changes through
  confirmation cards
  ([#14353](https://github.com/ReviewStage/vespin/pull/14353),
  [#14319](https://github.com/ReviewStage/vespin/pull/14319))
- Add a Custom endpoint beside API key in Settings › Agents
  ([#14458](https://github.com/ReviewStage/vespin/pull/14458))
- Page Viewer now includes a collapsible outline rail for jumping between
  headings
  ([#14421](https://github.com/ReviewStage/vespin/pull/14421))
- Tasks and pull requests now show a clickable Origin trail showing what started
  them
  ([#14485](https://github.com/ReviewStage/vespin/pull/14485),
  [#14392](https://github.com/ReviewStage/vespin/pull/14392))
- Inline message links now render as richer chips with preview hover cards, and
  quoted messages keep a snapshot taken when sent
  ([#14413](https://github.com/ReviewStage/vespin/pull/14413),
  [#14330](https://github.com/ReviewStage/vespin/pull/14330))
- Manager instructions and skill bodies now use a rich prompt editor with inline
  Save and Cancel buttons
  ([#14455](https://github.com/ReviewStage/vespin/pull/14455),
  [#14470](https://github.com/ReviewStage/vespin/pull/14470))
- Automations now open in a Manager-first editor layout
  ([#14464](https://github.com/ReviewStage/vespin/pull/14464))
- Drafts & sent now lives under More in the sidebar with draft counts and a
  keyboard shortcut
  ([#14383](https://github.com/ReviewStage/vespin/pull/14383),
  [#14477](https://github.com/ReviewStage/vespin/pull/14477),
  [#14473](https://github.com/ReviewStage/vespin/pull/14473))
- Manager messages now fold their Started strip to compact counts
  ([#14367](https://github.com/ReviewStage/vespin/pull/14367),
  [#14586](https://github.com/ReviewStage/vespin/pull/14586))
- Edit history now shows person and agent chips and diffs lines before
  highlighting changed words
  ([#14387](https://github.com/ReviewStage/vespin/pull/14387),
  [#14370](https://github.com/ReviewStage/vespin/pull/14370))
- Agents on This Mac now stay warm while their chat is open
  ([#14435](https://github.com/ReviewStage/vespin/pull/14435))
- Cloud agents now resume faster from per-agent snapshots and workspace seeds
  ([#12857](https://github.com/ReviewStage/vespin/pull/12857),
  [#12866](https://github.com/ReviewStage/vespin/pull/12866),
  [#14500](https://github.com/ReviewStage/vespin/pull/14500),
  [#14499](https://github.com/ReviewStage/vespin/pull/14499))

### Fixes

- Fixed app keyboard shortcuts not working while focus is inside a Page
  ([#14449](https://github.com/ReviewStage/vespin/pull/14449))
- Fixed plain notices being counted as waiting items or open asks in Inbox
  ([#14471](https://github.com/ReviewStage/vespin/pull/14471))
- Fixed Drafts & sent rows not showing avatars, formatted Sent messages, or
  opening Manager pages
  ([#14408](https://github.com/ReviewStage/vespin/pull/14408),
  [#14427](https://github.com/ReviewStage/vespin/pull/14427),
  [#14478](https://github.com/ReviewStage/vespin/pull/14478))
- Fixed DMs ordering agents by oldest activity or listing agents you have not
  messaged
  ([#14512](https://github.com/ReviewStage/vespin/pull/14512))
- Fixed Manager page replies posting an extra chat row
  ([#14585](https://github.com/ReviewStage/vespin/pull/14585))
- Fixed message chips and hover cards hiding ask answers, thread replies, and
  Slack author photos
  ([#14411](https://github.com/ReviewStage/vespin/pull/14411),
  [#14377](https://github.com/ReviewStage/vespin/pull/14377),
  [#14371](https://github.com/ReviewStage/vespin/pull/14371))
- Fixed pasting Claude CLI output when saving a setup token failing instead of
  extracting the token
  ([#14456](https://github.com/ReviewStage/vespin/pull/14456))
- Fixed inline code inside bold or italic text breaking in the composer
  ([#14439](https://github.com/ReviewStage/vespin/pull/14439))
- Fixed dismissed expired-integration toasts returning on reload
  ([#14430](https://github.com/ReviewStage/vespin/pull/14430))
- Fixed Manager chat not focusing the composer when returning with an open
  thread
  ([#14447](https://github.com/ReviewStage/vespin/pull/14447))
- Fixed held notifications playing multiple sounds when released together
  ([#14419](https://github.com/ReviewStage/vespin/pull/14419))
- Fixed pending thread replies not updating counts immediately in Manager chat
  ([#14481](https://github.com/ReviewStage/vespin/pull/14481))
- Fixed cloud browser live view not activating the active tab before starting
  ([#14490](https://github.com/ReviewStage/vespin/pull/14490))

### Misc

- Updated the desktop app icon to the black-and-orange Vespin mark
  ([#14434](https://github.com/ReviewStage/vespin/pull/14434))
- Removed the cloud Terminal tab from cloud agents
  ([#12846](https://github.com/ReviewStage/vespin/pull/12846))
- Updated bundled Codex (0.177.1), Claude Agent SDK (0.3.345), and Cursor SDK
  (1.5.7)
  ([#14422](https://github.com/ReviewStage/vespin/pull/14422),
  [#14514](https://github.com/ReviewStage/vespin/pull/14514),
  [#14516](https://github.com/ReviewStage/vespin/pull/14516))

## 0.61.1 — 2026-12-11

### Drafts & sent

You can now view unsent drafts and sent messages from Drafts & sent in the
sidebar, and edit or send a draft right from its card.

[#14314](https://github.com/ReviewStage/vespin/pull/14314)

![The Drafts & sent view showing the Drafts and Sent tabs with two unsent draft cards for Releases: a picked Ship tonight answer and a thread reply that mentions Charles Pan](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.61.1/drafts-and-sent.9b4f4048eb6d.png)

### Quote cards for message links

Pasting a link to a Vespin chat or thread message now draws a bordered quote
card underneath, showing the author, time, source, and message.

[#14298](https://github.com/ReviewStage/vespin/pull/14298)

![A Releases chat message from Dean Stratakos linking Charles's note, with a bordered quote card underneath showing Charles Pan's message from Thread: Ship v0.64.0 tonight?](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.61.1/chat-quote-card.4cbc9b7ab7bf.png)

### Pull request edit history

Press (edited) on a pull request description, comment, or review to view
earlier versions and see what changed.

[#14342](https://github.com/ReviewStage/vespin/pull/14342)

![The Edit history dialog opened from a pull request description, listing four versions on the left and highlighting the added text in green on the right](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.61.1/pr-edit-history.dc2736115f6e.png)

### Improvements

- Agents in a local VM can now reach an LLM gateway on your machine or tailnet
  ([#14276](https://github.com/ReviewStage/vespin/pull/14276),
  [#14391](https://github.com/ReviewStage/vespin/pull/14391),
  [#14407](https://github.com/ReviewStage/vespin/pull/14407))
- Agents on your Mac now start faster from a local repository cache disk
  ([#14243](https://github.com/ReviewStage/vespin/pull/14243),
  [#14244](https://github.com/ReviewStage/vespin/pull/14244),
  [#14245](https://github.com/ReviewStage/vespin/pull/14245))
- You can now watch, take over, and record a cloud agent's desktop in a live Desktop tab
  ([#14116](https://github.com/ReviewStage/vespin/pull/14116),
  [#14362](https://github.com/ReviewStage/vespin/pull/14362),
  [#14332](https://github.com/ReviewStage/vespin/pull/14332))
- OpenAI's GPT-6.3 Astra and GPT-6.3 Astra Fast are now available
  ([#14372](https://github.com/ReviewStage/vespin/pull/14372))
- Connect a Manager to Slack in one press from Settings
  ([#14303](https://github.com/ReviewStage/vespin/pull/14303),
  [#14363](https://github.com/ReviewStage/vespin/pull/14363))
- A Manager's right panel now shows one item at a time
  ([#14348](https://github.com/ReviewStage/vespin/pull/14348))
- Tasks and Automations now live under More in the sidebar, and Managers start collapsed
  ([#14354](https://github.com/ReviewStage/vespin/pull/14354),
  [#14329](https://github.com/ReviewStage/vespin/pull/14329))

### Fixes

- Fixed wide tabs hiding the active tab's close button
  ([#14352](https://github.com/ReviewStage/vespin/pull/14352))
- Fixed Manager chat messages waiting in a queue instead of sending right away
  ([#14324](https://github.com/ReviewStage/vespin/pull/14324),
  [#14328](https://github.com/ReviewStage/vespin/pull/14328))
- Fixed open questions and their replies folding away in Inbox cards
  ([#14334](https://github.com/ReviewStage/vespin/pull/14334))
- Fixed the Chief of Staff appearing under Go to instead of agents in ⌘K
  ([#14266](https://github.com/ReviewStage/vespin/pull/14266))
- Fixed skill mentions not resolving in the Inbox and Drafts
  ([#14390](https://github.com/ReviewStage/vespin/pull/14390))
- Fixed setup cards opening in the wrong workspace
  ([#14376](https://github.com/ReviewStage/vespin/pull/14376))
- Fixed the thread composer losing focus when a question appeared
  ([#14333](https://github.com/ReviewStage/vespin/pull/14333),
  [#14339](https://github.com/ReviewStage/vespin/pull/14339))
- Fixed Shift+Enter at the start of a quote not opening a line above it
  ([#14340](https://github.com/ReviewStage/vespin/pull/14340))
- Fixed composer attachments breaking out of the inline chip row
  ([#14358](https://github.com/ReviewStage/vespin/pull/14358))
- Fixed agent chips on change lines not showing the agent's name
  ([#14388](https://github.com/ReviewStage/vespin/pull/14388))
- Fixed picking an area in Review zooming the live view
  ([#14364](https://github.com/ReviewStage/vespin/pull/14364))
- Fixed preview links failing for agents not attached to a task
  ([#14350](https://github.com/ReviewStage/vespin/pull/14350))
- Fixed automation run history showing the wrong status for past runs
  ([#14360](https://github.com/ReviewStage/vespin/pull/14360))
- Fixed pull request footers crediting the wrong requester
  ([#14337](https://github.com/ReviewStage/vespin/pull/14337))

### Misc

- Updated the bundled host daemon to 0.24.0 with smolvm 1.40.14
  ([#14391](https://github.com/ReviewStage/vespin/pull/14391),
  [#14407](https://github.com/ReviewStage/vespin/pull/14407),
  [#14276](https://github.com/ReviewStage/vespin/pull/14276))

## 0.61.0 — 2026-12-11

### Agents on your machine run in their own VM

Agents you start on your own machine now run inside a small VM of their own,
kept away from the rest of your files and your local network. Where a machine
can't run VMs, the agent runs in a folder as before, and Vespin says why.

[#13779](https://github.com/ReviewStage/vespin/pull/13779),
[#13780](https://github.com/ReviewStage/vespin/pull/13780),
[#13781](https://github.com/ReviewStage/vespin/pull/13781),
[#13782](https://github.com/ReviewStage/vespin/pull/13782),
[#13783](https://github.com/ReviewStage/vespin/pull/13783),
[#13785](https://github.com/ReviewStage/vespin/pull/13785),
[#13787](https://github.com/ReviewStage/vespin/pull/13787),
[#13794](https://github.com/ReviewStage/vespin/pull/13794),
[#13797](https://github.com/ReviewStage/vespin/pull/13797),
[#13807](https://github.com/ReviewStage/vespin/pull/13807),
[#13808](https://github.com/ReviewStage/vespin/pull/13808),
[#13810](https://github.com/ReviewStage/vespin/pull/13810),
[#13811](https://github.com/ReviewStage/vespin/pull/13811),
[#13847](https://github.com/ReviewStage/vespin/pull/13847),
[#14202](https://github.com/ReviewStage/vespin/pull/14202),
[#14206](https://github.com/ReviewStage/vespin/pull/14206),
[#14212](https://github.com/ReviewStage/vespin/pull/14212)

![Two machine cards on Settings › Workspace machines: a MacBook Pro running two Stage agents in their own VMs, at 46% CPU and 58% memory, and fra-01, a Linux server running one](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.61.0/agents-run-in-their-own-vm.9120a9305e97.png)

### Your own LLM gateway

Anthropic and OpenAI API keys in Settings › Agents now take an optional custom
base URL, so Claude Code and Codex agents can run through your own gateway or
proxy, in the cloud and on your own machines.

[#14218](https://github.com/ReviewStage/vespin/pull/14218),
[#14219](https://github.com/ReviewStage/vespin/pull/14219),
[#14220](https://github.com/ReviewStage/vespin/pull/14220),
[#14230](https://github.com/ReviewStage/vespin/pull/14230)

![Claude's API key card in Settings › Agents, its Custom base URL set to https://llm.reviewstage.dev/anthropic and its Auth token masked](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.61.0/your-own-llm-gateway.514bb068a81b.png)

### Setup cards in chat

When a Manager needs something connected or a setting changed, it now asks
with a card right in its chat and the Inbox, which you finish there.
Managers can also read and change your settings for you, asking first where
it matters.

[#14182](https://github.com/ReviewStage/vespin/pull/14182),
[#14167](https://github.com/ReviewStage/vespin/pull/14167),
[#14188](https://github.com/ReviewStage/vespin/pull/14188),
[#14292](https://github.com/ReviewStage/vespin/pull/14292),
[#14301](https://github.com/ReviewStage/vespin/pull/14301),
[#14308](https://github.com/ReviewStage/vespin/pull/14308),
[#14318](https://github.com/ReviewStage/vespin/pull/14318),
[#14312](https://github.com/ReviewStage/vespin/pull/14312)

![Dean Stratakos asks the Chief of Staff to put Thursday's release review on everyone's calendar, and its reply asks for Google Calendar with a Connect Google Calendar card right in the chat](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.61.0/setup-cards-in-chat.c3859a430b57.png)

### Improvements

- The Inbox now reads like Slack's Threads view, with replies you can expand
  ([#14110](https://github.com/ReviewStage/vespin/pull/14110),
  [#14163](https://github.com/ReviewStage/vespin/pull/14163),
  [#14300](https://github.com/ReviewStage/vespin/pull/14300),
  [#14094](https://github.com/ReviewStage/vespin/pull/14094),
  [#14119](https://github.com/ReviewStage/vespin/pull/14119),
  [#14221](https://github.com/ReviewStage/vespin/pull/14221),
  [#14286](https://github.com/ReviewStage/vespin/pull/14286))
- Agents a usage limit stopped now share one Inbox card
  ([#13919](https://github.com/ReviewStage/vespin/pull/13919))
- Press (edited) on a message to see its earlier versions
  ([#14108](https://github.com/ReviewStage/vespin/pull/14108),
  [#14109](https://github.com/ReviewStage/vespin/pull/14109))
- New Manager is now one step, and a new Manager proposes its first jobs
  ([#14139](https://github.com/ReviewStage/vespin/pull/14139),
  [#14135](https://github.com/ReviewStage/vespin/pull/14135),
  [#14147](https://github.com/ReviewStage/vespin/pull/14147))
- Managers now reply first, then do the work
  ([#14121](https://github.com/ReviewStage/vespin/pull/14121))
- Agents can now react to each other's messages
  ([#13928](https://github.com/ReviewStage/vespin/pull/13928))
- Settings › Machines lists each machine's running agents, CPU, and memory
  ([#13744](https://github.com/ReviewStage/vespin/pull/13744),
  [#14101](https://github.com/ReviewStage/vespin/pull/14101),
  [#13727](https://github.com/ReviewStage/vespin/pull/13727),
  [#13725](https://github.com/ReviewStage/vespin/pull/13725),
  [#13751](https://github.com/ReviewStage/vespin/pull/13751),
  [#13753](https://github.com/ReviewStage/vespin/pull/13753))
- You can now attach videos and audio up to 100 MB
  ([#14143](https://github.com/ReviewStage/vespin/pull/14143),
  [#14140](https://github.com/ReviewStage/vespin/pull/14140),
  [#14129](https://github.com/ReviewStage/vespin/pull/14129))
- Threads now show who started them, and where, as chips
  ([#13767](https://github.com/ReviewStage/vespin/pull/13767),
  [#14205](https://github.com/ReviewStage/vespin/pull/14205),
  [#14207](https://github.com/ReviewStage/vespin/pull/14207),
  [#14305](https://github.com/ReviewStage/vespin/pull/14305))
- A starting cloud agent now shows which step it's on
  ([#13953](https://github.com/ReviewStage/vespin/pull/13953))
- An agent on your Mac now names the Mac when it can't reach it
  ([#13790](https://github.com/ReviewStage/vespin/pull/13790),
  [#13792](https://github.com/ReviewStage/vespin/pull/13792))
- Answering a Manager from Slack now works for asks, to-dos, and edits
  ([#13920](https://github.com/ReviewStage/vespin/pull/13920),
  [#14040](https://github.com/ReviewStage/vespin/pull/14040),
  [#14146](https://github.com/ReviewStage/vespin/pull/14146),
  [#14038](https://github.com/ReviewStage/vespin/pull/14038),
  [#14017](https://github.com/ReviewStage/vespin/pull/14017),
  [#13917](https://github.com/ReviewStage/vespin/pull/13917),
  [#14127](https://github.com/ReviewStage/vespin/pull/14127),
  [#13916](https://github.com/ReviewStage/vespin/pull/13916))
- Slack threads now carry PDFs, videos, and audio both ways
  ([#13922](https://github.com/ReviewStage/vespin/pull/13922),
  [#13924](https://github.com/ReviewStage/vespin/pull/13924),
  [#14097](https://github.com/ReviewStage/vespin/pull/14097),
  [#14120](https://github.com/ReviewStage/vespin/pull/14120))
- Slack-synced messages now link to their copy in Slack
  ([#14153](https://github.com/ReviewStage/vespin/pull/14153),
  [#14123](https://github.com/ReviewStage/vespin/pull/14123))
- Google's confirmations now reach you as approvals, with Always allow
  ([#14026](https://github.com/ReviewStage/vespin/pull/14026),
  [#14193](https://github.com/ReviewStage/vespin/pull/14193))
- GitHub setup now installs first, then lists your newest repositories
  ([#13954](https://github.com/ReviewStage/vespin/pull/13954),
  [#13957](https://github.com/ReviewStage/vespin/pull/13957))
- You can now request a connection from Settings › Integrations
  ([#14226](https://github.com/ReviewStage/vespin/pull/14226))
- Personal Integrations are now called Connected accounts
  ([#13927](https://github.com/ReviewStage/vespin/pull/13927))
- Hover a message's time to see its full date
  ([#13912](https://github.com/ReviewStage/vespin/pull/13912))
- The Inbox and chats load faster
  ([#14210](https://github.com/ReviewStage/vespin/pull/14210),
  [#14231](https://github.com/ReviewStage/vespin/pull/14231),
  [#14281](https://github.com/ReviewStage/vespin/pull/14281),
  [#14112](https://github.com/ReviewStage/vespin/pull/14112),
  [#14056](https://github.com/ReviewStage/vespin/pull/14056),
  [#14007](https://github.com/ReviewStage/vespin/pull/14007))

### Fixes

- Fixed agents starting on a model or account that couldn't run them
  ([#14051](https://github.com/ReviewStage/vespin/pull/14051),
  [#14020](https://github.com/ReviewStage/vespin/pull/14020),
  [#14028](https://github.com/ReviewStage/vespin/pull/14028),
  [#14053](https://github.com/ReviewStage/vespin/pull/14053))
- Fixed previews giving up while the dev server was still starting
  ([#14132](https://github.com/ReviewStage/vespin/pull/14132),
  [#14130](https://github.com/ReviewStage/vespin/pull/14130))
- Fixed the view jumping when you come back to the window
  ([#14126](https://github.com/ReviewStage/vespin/pull/14126))
- Fixed dragging the window from places that weren't its title strip
  ([#13931](https://github.com/ReviewStage/vespin/pull/13931))
- Fixed the full-screen side panel showing through
  ([#14148](https://github.com/ReviewStage/vespin/pull/14148))
- Fixed line breaks disappearing inside quotes
  ([#14174](https://github.com/ReviewStage/vespin/pull/14174))
- Fixed agents showing a hard hat instead of their own face
  ([#14025](https://github.com/ReviewStage/vespin/pull/14025))
- Fixed the key paste card closing before the key was saved
  ([#14289](https://github.com/ReviewStage/vespin/pull/14289))

### Misc

- Updated the agent icon
  ([#14124](https://github.com/ReviewStage/vespin/pull/14124))
- Updated error messages to plain words
  ([#14070](https://github.com/ReviewStage/vespin/pull/14070),
  [#14071](https://github.com/ReviewStage/vespin/pull/14071),
  [#14068](https://github.com/ReviewStage/vespin/pull/14068),
  [#14077](https://github.com/ReviewStage/vespin/pull/14077))
- Updated Claude Code, Codex, and Cursor
  ([#14064](https://github.com/ReviewStage/vespin/pull/14064),
  [#14065](https://github.com/ReviewStage/vespin/pull/14065),
  [#14066](https://github.com/ReviewStage/vespin/pull/14066))
- Updated the docs
  ([#13589](https://github.com/ReviewStage/vespin/pull/13589),
  [#14013](https://github.com/ReviewStage/vespin/pull/14013),
  [#14214](https://github.com/ReviewStage/vespin/pull/14214),
  [#13925](https://github.com/ReviewStage/vespin/pull/13925))

## 0.60.1 — 2026-12-10

### Improvements

- Managers can now edit their own messages, in Vespin and in Slack
  ([#13901](https://github.com/ReviewStage/vespin/pull/13901),
  [#13907](https://github.com/ReviewStage/vespin/pull/13907),
  [#13955](https://github.com/ReviewStage/vespin/pull/13955),
  [#13904](https://github.com/ReviewStage/vespin/pull/13904))
- You can now delete a Manager chat thread from its menu
  ([#13892](https://github.com/ReviewStage/vespin/pull/13892))
- Slack members without a Vespin account can now work with a Manager's own app
  ([#13926](https://github.com/ReviewStage/vespin/pull/13926))
- A Manager now reads the whole Slack thread the first time it's tagged
  ([#13934](https://github.com/ReviewStage/vespin/pull/13934),
  [#13936](https://github.com/ReviewStage/vespin/pull/13936))
- Slack @mentions now show as names, and Slack people's chips show their photo
  ([#13937](https://github.com/ReviewStage/vespin/pull/13937),
  [#13962](https://github.com/ReviewStage/vespin/pull/13962))
- Pictures and files now reach Slack as real files, up to 8 MiB
  ([#13914](https://github.com/ReviewStage/vespin/pull/13914),
  [#13910](https://github.com/ReviewStage/vespin/pull/13910),
  [#13908](https://github.com/ReviewStage/vespin/pull/13908))
- Agents can now hand pictures to other agents
  ([#13923](https://github.com/ReviewStage/vespin/pull/13923))
- Antigravity plan usage now shows as bars, with its real reset time
  ([#13944](https://github.com/ReviewStage/vespin/pull/13944))
- Agents' pull requests now say where the work started, which you can turn off
  ([#13938](https://github.com/ReviewStage/vespin/pull/13938),
  [#13952](https://github.com/ReviewStage/vespin/pull/13952))
- Updates now download only what changed
  ([#13929](https://github.com/ReviewStage/vespin/pull/13929),
  [#13933](https://github.com/ReviewStage/vespin/pull/13933))
- Files from agents on your Mac now upload faster
  ([#13918](https://github.com/ReviewStage/vespin/pull/13918),
  [#13921](https://github.com/ReviewStage/vespin/pull/13921))
- The app opens pages, tabs, and lists faster
  ([#13990](https://github.com/ReviewStage/vespin/pull/13990),
  [#13988](https://github.com/ReviewStage/vespin/pull/13988),
  [#13985](https://github.com/ReviewStage/vespin/pull/13985),
  [#13987](https://github.com/ReviewStage/vespin/pull/13987),
  [#13986](https://github.com/ReviewStage/vespin/pull/13986),
  [#13983](https://github.com/ReviewStage/vespin/pull/13983),
  [#13984](https://github.com/ReviewStage/vespin/pull/13984),
  [#13980](https://github.com/ReviewStage/vespin/pull/13980),
  [#13972](https://github.com/ReviewStage/vespin/pull/13972),
  [#13973](https://github.com/ReviewStage/vespin/pull/13973),
  [#13969](https://github.com/ReviewStage/vespin/pull/13969),
  [#13906](https://github.com/ReviewStage/vespin/pull/13906),
  [#13963](https://github.com/ReviewStage/vespin/pull/13963),
  [#13947](https://github.com/ReviewStage/vespin/pull/13947),
  [#13945](https://github.com/ReviewStage/vespin/pull/13945),
  [#13946](https://github.com/ReviewStage/vespin/pull/13946),
  [#13930](https://github.com/ReviewStage/vespin/pull/13930),
  [#13905](https://github.com/ReviewStage/vespin/pull/13905))

### Fixes

- Fixed local Gemini agents on a Mac failing every turn after 20 seconds
  ([#13995](https://github.com/ReviewStage/vespin/pull/13995))
- Fixed custom MCP servers losing tools and opening sign-in in the wrong tab
  ([#13966](https://github.com/ReviewStage/vespin/pull/13966),
  [#13965](https://github.com/ReviewStage/vespin/pull/13965),
  [#13961](https://github.com/ReviewStage/vespin/pull/13961),
  [#13964](https://github.com/ReviewStage/vespin/pull/13964))
- Fixed the Environments filter on New issue triggers blocking every run
  ([#13932](https://github.com/ReviewStage/vespin/pull/13932))
- Fixed questions staying open after the person asked had replied
  ([#13968](https://github.com/ReviewStage/vespin/pull/13968))
- Fixed a workspace drive's files going stale
  ([#13956](https://github.com/ReviewStage/vespin/pull/13956))
- Fixed background work running under the wrong name
  ([#13939](https://github.com/ReviewStage/vespin/pull/13939),
  [#13940](https://github.com/ReviewStage/vespin/pull/13940))
- Fixed list rows and the agent rail's lines drawing a beat late
  ([#13978](https://github.com/ReviewStage/vespin/pull/13978),
  [#13975](https://github.com/ReviewStage/vespin/pull/13975))
- Fixed loop animations failing to load
  ([#13942](https://github.com/ReviewStage/vespin/pull/13942))
- Fixed profile pictures loading more than once
  ([#13977](https://github.com/ReviewStage/vespin/pull/13977))
- Fixed a held mention chip opening when let go on iPhone
  ([#13967](https://github.com/ReviewStage/vespin/pull/13967))

### Misc

- Updated the quickstart around the Chief of Staff
  ([#13950](https://github.com/ReviewStage/vespin/pull/13950))
- Updated dependencies to close security advisories
  ([#13979](https://github.com/ReviewStage/vespin/pull/13979))

## 0.60.0 — 2026-12-09

### Gemini on your own machine

Gemini agents can now run on your own machine, using the agy you've
installed and its own Google sign-in. Install agy on a machine you connected,
and Gemini's models show up for it when you pick where an agent runs.

[#13880](https://github.com/ReviewStage/vespin/pull/13880),
[#13879](https://github.com/ReviewStage/vespin/pull/13879)

### Slack handles for Managers

You now pick a Manager's Slack handle before you create its Slack app. The
field starts from the Manager's name, and you can change it before you press
Create.

[#13895](https://github.com/ReviewStage/vespin/pull/13895)

![The Review manager's settings, where the Slack app row's handle field reads Review manager, filled in from its name, beside a Create button](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.60.0/pick-a-managers-slack-handle.png)

### Improvements

- Managers now hear back when an agent they started finishes its turn
  ([#13890](https://github.com/ReviewStage/vespin/pull/13890))
- A Manager's replies in Slack now link back to the chat in Vespin
  ([#13886](https://github.com/ReviewStage/vespin/pull/13886))
- The Slack chip on a mirrored thread now opens that thread in Slack
  ([#13885](https://github.com/ReviewStage/vespin/pull/13885),
  [#13874](https://github.com/ReviewStage/vespin/pull/13874))
- Questions you set aside now look faded, and typed answers show the question
  ([#13884](https://github.com/ReviewStage/vespin/pull/13884),
  [#13887](https://github.com/ReviewStage/vespin/pull/13887))
- The web app and Manager chats open faster
  ([#13889](https://github.com/ReviewStage/vespin/pull/13889),
  [#13878](https://github.com/ReviewStage/vespin/pull/13878),
  [#13876](https://github.com/ReviewStage/vespin/pull/13876),
  [#13875](https://github.com/ReviewStage/vespin/pull/13875))

### Fixes

- Fixed Managers that ran for a long time being unable to share pictures
  ([#13891](https://github.com/ReviewStage/vespin/pull/13891),
  [#13894](https://github.com/ReviewStage/vespin/pull/13894),
  [#13881](https://github.com/ReviewStage/vespin/pull/13881),
  [#13882](https://github.com/ReviewStage/vespin/pull/13882))
- Fixed the Inbox jumping when you come back to the window
  ([#13883](https://github.com/ReviewStage/vespin/pull/13883),
  [#13897](https://github.com/ReviewStage/vespin/pull/13897))

## 0.59.0 — 2026-12-09

### Managers in Slack

Each Manager can now have a Slack app of its own. Save your Slack config
token under Workspace settings › Slack, then create and install the app from
the Manager's settings: it posts as that Manager and answers its DMs and
mentions.

[#13427](https://github.com/ReviewStage/vespin/pull/13427),
[#13415](https://github.com/ReviewStage/vespin/pull/13415),
[#13410](https://github.com/ReviewStage/vespin/pull/13410),
[#13403](https://github.com/ReviewStage/vespin/pull/13403),
[#13395](https://github.com/ReviewStage/vespin/pull/13395),
[#13387](https://github.com/ReviewStage/vespin/pull/13387),
[#13382](https://github.com/ReviewStage/vespin/pull/13382),
[#13374](https://github.com/ReviewStage/vespin/pull/13374),
[#13371](https://github.com/ReviewStage/vespin/pull/13371),
[#13368](https://github.com/ReviewStage/vespin/pull/13368),
[#13367](https://github.com/ReviewStage/vespin/pull/13367),
[#13365](https://github.com/ReviewStage/vespin/pull/13365)

![A mockup of acme's Slack with a DM to the Release manager, which posts as its own app under its own name and face: Dean asks it to cut Relay's release, and it answers in short messages, links the version pull request with checks passing, and says when v2.4.0 is out](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.59.0/managers-in-slack.png)

### Improvements

- Agents now commit and open pull requests as the member who asked for the work
  ([#13738](https://github.com/ReviewStage/vespin/pull/13738),
  [#13869](https://github.com/ReviewStage/vespin/pull/13869))
- An agent you switch to another model now picks up its latest steps
  ([#13771](https://github.com/ReviewStage/vespin/pull/13771))
- Moving around the app is snappier
  ([#13769](https://github.com/ReviewStage/vespin/pull/13769),
  [#13793](https://github.com/ReviewStage/vespin/pull/13793),
  [#13800](https://github.com/ReviewStage/vespin/pull/13800),
  [#13803](https://github.com/ReviewStage/vespin/pull/13803),
  [#13849](https://github.com/ReviewStage/vespin/pull/13849),
  [#13864](https://github.com/ReviewStage/vespin/pull/13864),
  [#13871](https://github.com/ReviewStage/vespin/pull/13871))
- Settings › Usage and Machines are shorter and easier to read
  ([#13862](https://github.com/ReviewStage/vespin/pull/13862))
- Loading screens now say Loading instead of Reading
  ([#13870](https://github.com/ReviewStage/vespin/pull/13870))

### Fixes

- Fixed questions losing their options once withdrawn, replaced, or answered in
  words ([#13777](https://github.com/ReviewStage/vespin/pull/13777),
  [#13770](https://github.com/ReviewStage/vespin/pull/13770),
  [#13768](https://github.com/ReviewStage/vespin/pull/13768))
- Fixed an agent saying it is starting long after it started
  ([#13799](https://github.com/ReviewStage/vespin/pull/13799))
- Fixed an expired ChatGPT sign-in failing agents instead of signing you out
  ([#13762](https://github.com/ReviewStage/vespin/pull/13762),
  [#13763](https://github.com/ReviewStage/vespin/pull/13763))
- Fixed a cloud agent missing repositories when you left its chat right away
  ([#13772](https://github.com/ReviewStage/vespin/pull/13772))

### Misc

- Updated the landing page
  ([#13752](https://github.com/ReviewStage/vespin/pull/13752),
  [#13861](https://github.com/ReviewStage/vespin/pull/13861))

## 0.58.0 — 2026-12-08

### Cursor

Cursor is now on for everyone, no longer behind Settings › Experimental. Add
your Cursor key under Settings › Agents and pick its models in any model
picker.

[#13745](https://github.com/ReviewStage/vespin/pull/13745),
[#13749](https://github.com/ReviewStage/vespin/pull/13749)

![Cursor's mark, large and centered on a plain dark background](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.58.0/cursor.png)

### Change your answer

Edit your answer to an agent's question to change what you picked, not just
your words. The agent hears what you changed.

[#13660](https://github.com/ReviewStage/vespin/pull/13660),
[#13636](https://github.com/ReviewStage/vespin/pull/13636),
[#13729](https://github.com/ReviewStage/vespin/pull/13729)

![A Release manager thread about #128. Dean Stratakos's answer is open in place for editing: the question's choices, Merge now and Wait, stand above his words, with Wait now picked and the words changed to Hold it until the audit log line lands., above Cancel and Save](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.58.0/change-your-answer.png)

### See what a message started

In a Manager's chat, your message now shows the tasks, agents, and pull
requests it started right under it, after a ↳ Started label.

[#13488](https://github.com/ReviewStage/vespin/pull/13488),
[#13462](https://github.com/ReviewStage/vespin/pull/13462),
[#13465](https://github.com/ReviewStage/vespin/pull/13465),
[#13730](https://github.com/ReviewStage/vespin/pull/13730)

![Dean Stratakos's message in the Release manager's chat. Under each of its three lines a muted ↳ Started label leads what that line started: the Weekly digest email task, the Docs manager, and the agent Find why the rounding test flakes](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.58.0/see-what-a-message-started.png)

### Improvements

- Resolving a Manager's question without an answer now shows in its chat
  ([#13155](https://github.com/ReviewStage/vespin/pull/13155))
- Managers now start agents on their own model unless you name one
  ([#13739](https://github.com/ReviewStage/vespin/pull/13739))
- A Manager now hears why an agent it started failed
  ([#13741](https://github.com/ReviewStage/vespin/pull/13741))
- Your Chief of Staff and Managers can now send feedback to the Vespin team
  ([#13728](https://github.com/ReviewStage/vespin/pull/13728))

### Fixes

- Fixed a Manager's pages showing an error instead of the page on the web
  ([#13726](https://github.com/ReviewStage/vespin/pull/13726),
  [#13743](https://github.com/ReviewStage/vespin/pull/13743))

### Misc

- Updated the landing page
  ([#13689](https://github.com/ReviewStage/vespin/pull/13689),
  [#13750](https://github.com/ReviewStage/vespin/pull/13750))

## 0.57.0 — 2026-12-08

### Later

Save for later and Remind me are now one action, Later, on any message or
question. Set it aside or pick a time, and it leaves Needs you until then.
The Later list beside the Inbox sorts Overdue, Upcoming, and Set aside, and
the desktop notifies you when a reminder comes due.

[#13481](https://github.com/ReviewStage/vespin/pull/13481),
[#13494](https://github.com/ReviewStage/vespin/pull/13494),
[#13633](https://github.com/ReviewStage/vespin/pull/13633),
[#13637](https://github.com/ReviewStage/vespin/pull/13637),
[#13435](https://github.com/ReviewStage/vespin/pull/13435),
[#13460](https://github.com/ReviewStage/vespin/pull/13460),
[#13397](https://github.com/ReviewStage/vespin/pull/13397),
[#13470](https://github.com/ReviewStage/vespin/pull/13470),
[#13681](https://github.com/ReviewStage/vespin/pull/13681)

![A conversation in acme with the hover toolbar showing on the message "Left before it ships: the Resend button and the audit log line." Its More menu is open beside the message with Later highlighted, and Later's choices are open beside it: Just set aside, In 1 hour, Tomorrow, Next week, and Pick a time](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.57.0/later.png)

### Improvements

- The Inbox is now one view: Needs you, New, Earlier, and Handled, each
  section folding
  ([#13227](https://github.com/ReviewStage/vespin/pull/13227),
  [#13246](https://github.com/ReviewStage/vespin/pull/13246),
  [#13695](https://github.com/ReviewStage/vespin/pull/13695))
- Every Inbox card now has a ring to resolve it or mark it done
  ([#13247](https://github.com/ReviewStage/vespin/pull/13247))
- Replying under an agent's question now answers and closes it
  ([#13436](https://github.com/ReviewStage/vespin/pull/13436))
- Resolve a Manager thread from the ring at the top of its pane
  ([#13495](https://github.com/ReviewStage/vespin/pull/13495))
- Mark an Inbox thread unread from any message in it
  ([#13426](https://github.com/ReviewStage/vespin/pull/13426),
  [#13421](https://github.com/ReviewStage/vespin/pull/13421))
- Mention any page with @ from a Manager's chat and Inbox threads too
  ([#13434](https://github.com/ReviewStage/vespin/pull/13434))
- A message link's hover card now shows the message itself
  ([#13402](https://github.com/ReviewStage/vespin/pull/13402))
- A pinned message now shows who pinned it as their chip
  ([#13384](https://github.com/ReviewStage/vespin/pull/13384))
- A task agent's Inbox row now opens the Inbox for just that agent
  ([#13638](https://github.com/ReviewStage/vespin/pull/13638))
- Copy, Pin, and Later now live in a message's ⋯ menu
  ([#13400](https://github.com/ReviewStage/vespin/pull/13400))
- Copy a page's link from its header menu
  ([#13428](https://github.com/ReviewStage/vespin/pull/13428))
- Reloading the window now keeps you on the page and side panel tabs
  you had open ([#13496](https://github.com/ReviewStage/vespin/pull/13496))
- The sidebar now lists every agent until you archive it
  ([#13297](https://github.com/ReviewStage/vespin/pull/13297))
- Cloud environment setup now starts its agent from one button at the top
  ([#13389](https://github.com/ReviewStage/vespin/pull/13389))
- Signing up no longer asks you to connect integrations first
  ([#13337](https://github.com/ReviewStage/vespin/pull/13337))
- A cloud sandbox now reruns its Run actions when it wakes up
  ([#13602](https://github.com/ReviewStage/vespin/pull/13602))
- An agent that can't start now fails within two minutes, saying why
  ([#13655](https://github.com/ReviewStage/vespin/pull/13655))
- The web app now loads faster, and a returning tab fetches only what
  changed
  ([#13680](https://github.com/ReviewStage/vespin/pull/13680),
  [#13692](https://github.com/ReviewStage/vespin/pull/13692),
  [#13620](https://github.com/ReviewStage/vespin/pull/13620),
  [#13625](https://github.com/ReviewStage/vespin/pull/13625),
  [#13609](https://github.com/ReviewStage/vespin/pull/13609),
  [#13574](https://github.com/ReviewStage/vespin/pull/13574))
- Tasks, agents, and Manager chats now open and respond faster
  ([#13653](https://github.com/ReviewStage/vespin/pull/13653),
  [#13684](https://github.com/ReviewStage/vespin/pull/13684),
  [#13619](https://github.com/ReviewStage/vespin/pull/13619),
  [#13595](https://github.com/ReviewStage/vespin/pull/13595),
  [#13312](https://github.com/ReviewStage/vespin/pull/13312),
  [#13567](https://github.com/ReviewStage/vespin/pull/13567),
  [#13571](https://github.com/ReviewStage/vespin/pull/13571),
  [#13569](https://github.com/ReviewStage/vespin/pull/13569),
  [#13500](https://github.com/ReviewStage/vespin/pull/13500),
  [#13484](https://github.com/ReviewStage/vespin/pull/13484),
  [#13596](https://github.com/ReviewStage/vespin/pull/13596),
  [#13670](https://github.com/ReviewStage/vespin/pull/13670))

### Fixes

- Fixed a sent message flickering, disappearing and reappearing, in a
  thread ([#13618](https://github.com/ReviewStage/vespin/pull/13618))
- Fixed Settings › This Mac asking for Full Disk Access or Notifications
  you had already granted
  ([#13676](https://github.com/ReviewStage/vespin/pull/13676),
  [#13667](https://github.com/ReviewStage/vespin/pull/13667),
  [#13682](https://github.com/ReviewStage/vespin/pull/13682))
- Fixed a Mac permission granted to an older Vespin never taking
  ([#13678](https://github.com/ReviewStage/vespin/pull/13678))
- Fixed an integration staying broken after its sign-in was revoked
  ([#13630](https://github.com/ReviewStage/vespin/pull/13630))
- Fixed connecting an integration saying its link expired when you were
  signed in as another account
  ([#13629](https://github.com/ReviewStage/vespin/pull/13629))
- Fixed an open chat's cloud sandbox sometimes stopping under you
  ([#13688](https://github.com/ReviewStage/vespin/pull/13688))
- Fixed agents on your own GitHub token being refused some GitHub calls
  ([#13396](https://github.com/ReviewStage/vespin/pull/13396))
- Fixed Gemini agents missing parts of a repository's AGENTS.md
  ([#13503](https://github.com/ReviewStage/vespin/pull/13503))
- Fixed a thread from the Pinned or Inbox tab jumping to Messages
  ([#13450](https://github.com/ReviewStage/vespin/pull/13450))
- Fixed a Manager's side panel saying Nothing to open here, not its pages
  ([#13451](https://github.com/ReviewStage/vespin/pull/13451))
- Fixed a Manager's question to you showing no Asked you mark
  ([#13351](https://github.com/ReviewStage/vespin/pull/13351))
- Fixed your answer to a question sometimes drawing twice or vanishing
  ([#13675](https://github.com/ReviewStage/vespin/pull/13675),
  [#13665](https://github.com/ReviewStage/vespin/pull/13665))
- Fixed a replaced question not looking like a real message
  ([#13610](https://github.com/ReviewStage/vespin/pull/13610))
- Fixed a question's picture option showing as an empty link card
  ([#13656](https://github.com/ReviewStage/vespin/pull/13656))
- Fixed an email in an answered question showing as a link
  ([#13700](https://github.com/ReviewStage/vespin/pull/13700))
- Fixed ⌘F not finding words in folded Inbox sections and cards
  ([#13259](https://github.com/ReviewStage/vespin/pull/13259))
- Fixed the Remind picker not opening at the time already set
  ([#13406](https://github.com/ReviewStage/vespin/pull/13406),
  [#13413](https://github.com/ReviewStage/vespin/pull/13413))
- Fixed an Inbox bar showing on a Manager's Messages tab
  ([#13355](https://github.com/ReviewStage/vespin/pull/13355))
- Fixed the edit box's pickers being cut off in a transcript
  ([#13622](https://github.com/ReviewStage/vespin/pull/13622))
- Fixed the ask box in a Manager's thread sitting out of line
  ([#13631](https://github.com/ReviewStage/vespin/pull/13631),
  [#13489](https://github.com/ReviewStage/vespin/pull/13489))
- Fixed Rename missing from the command palette on a revisited task
  ([#13604](https://github.com/ReviewStage/vespin/pull/13604))
- Fixed an agent chip's hover card not showing the agent
  ([#13423](https://github.com/ReviewStage/vespin/pull/13423))
- Fixed messages keeping a teammate's or Manager's old name after a rename
  ([#13325](https://github.com/ReviewStage/vespin/pull/13325),
  [#13320](https://github.com/ReviewStage/vespin/pull/13320),
  [#13330](https://github.com/ReviewStage/vespin/pull/13330))
- Fixed the Automations page's group headings in the wrong color
  ([#13404](https://github.com/ReviewStage/vespin/pull/13404))
- Fixed a row's hover highlight cutting off its rounded corners
  ([#13639](https://github.com/ReviewStage/vespin/pull/13639))

## 0.56.0 — 2026-12-07

### Mark Inbox cards handled

Every Inbox card now starts with a status mark, as a task does. Press the
ring to mark a card handled, and handled cards fold down to one line, so
what still needs you stands out. Press a folded card's head to open it again.

[#13150](https://github.com/ReviewStage/vespin/pull/13150),
[#13214](https://github.com/ReviewStage/vespin/pull/13214)

![acme's Inbox in the Vespin window. Under Needs you, two cards still ask Dean, each starting with an empty status ring: the Release manager asking whether to ship invites without the audit log line, and Weekly digest email asking about the digest's subject line. Below them the Handled group is open, its seven cards folded to one line each with a green ring, such as Teammate invitations, Answered, and Ledger rounding, Answered](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.56.0/mark-inbox-cards-handled.png)

### Pin messages in a Manager's chat

Pin any message in a Manager's chat from its menu, and everyone who can open
the chat sees it marked Pinned by you. A Pinned tab after Inbox lists them,
and a click opens the message in its thread.

[#13219](https://github.com/ReviewStage/vespin/pull/13219),
[#13226](https://github.com/ReviewStage/vespin/pull/13226),
[#13230](https://github.com/ReviewStage/vespin/pull/13230),
[#13237](https://github.com/ReviewStage/vespin/pull/13237)

![The Release manager's page with the sidebar folded and the Pinned tab open after Inbox. A pinned thread lists the Release manager's message about #128 marked Pinned by Dean Stratakos, with Dean's replies below it and a Reply box](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.56.0/pin-messages-in-a-managers-chat.png)

### See your token usage

Settings › Usage shows every member where their tokens went, by model and
by repository, each row marked with its provider or the repository's
picture.

[#12831](https://github.com/ReviewStage/vespin/pull/12831),
[#13223](https://github.com/ReviewStage/vespin/pull/13223),
[#13233](https://github.com/ReviewStage/vespin/pull/13233)

![Settings, Usage for acme: a daily bar chart of tokens over the last 30 days by model, then Where tokens went by model, with Opus 5.5 and Sonnet 5.5 marked with Anthropic's mark, GPT 6 Astra with OpenAI's, and Composer 2.5 with Cursor's, each with its input, output, cached tokens, turns, and share, above the Activity calendar](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.56.0/see-your-token-usage.png)

### Improvements

- The title bar, workspace rail, and sidebar rows are now more compact
  ([#13197](https://github.com/ReviewStage/vespin/pull/13197))
- A person's page now opens with their usage and activity calendar
  ([#13272](https://github.com/ReviewStage/vespin/pull/13272))
- A Manager's @ picker now offers files from every workspace repository
  ([#13281](https://github.com/ReviewStage/vespin/pull/13281))
- Your answer to an agent's question now shows the whole question, your
  pick marked
  ([#13202](https://github.com/ReviewStage/vespin/pull/13202))
- Answering a Manager's question now posts your answer as your own message
  ([#13109](https://github.com/ReviewStage/vespin/pull/13109))
- Back and Forward now step through a Manager's tabs and threads, each
  step shown with its icon
  ([#13154](https://github.com/ReviewStage/vespin/pull/13154),
  [#13236](https://github.com/ReviewStage/vespin/pull/13236),
  [#13250](https://github.com/ReviewStage/vespin/pull/13250))
- An agent that can't find your Mac now offers to connect it, and web
  setup on a Mac offers the Mac app
  ([#13212](https://github.com/ReviewStage/vespin/pull/13212),
  [#13234](https://github.com/ReviewStage/vespin/pull/13234),
  [#13224](https://github.com/ReviewStage/vespin/pull/13224),
  [#13215](https://github.com/ReviewStage/vespin/pull/13215))
- Invite emails, join pages, and the app now show your workspace's logo
  ([#13152](https://github.com/ReviewStage/vespin/pull/13152))
- Back-to-back messages from one person in an Inbox thread now group
  together ([#13156](https://github.com/ReviewStage/vespin/pull/13156))
- A description's outline now nests every heading level, and folds
  ([#13261](https://github.com/ReviewStage/vespin/pull/13261))
- Managers now ask you only for what only you can give
  ([#13196](https://github.com/ReviewStage/vespin/pull/13196))
- Cloud agents now keep their Docker images and build cache between
  sessions ([#13138](https://github.com/ReviewStage/vespin/pull/13138))
- A Manager's threads now open faster
  ([#13222](https://github.com/ReviewStage/vespin/pull/13222),
  [#13225](https://github.com/ReviewStage/vespin/pull/13225),
  [#13231](https://github.com/ReviewStage/vespin/pull/13231))
- The Chief of Staff's setup rows now match the message box's rows
  ([#13216](https://github.com/ReviewStage/vespin/pull/13216))

### Fixes

- Fixed an Inbox reply vanishing for a moment after you sent it
  ([#13273](https://github.com/ReviewStage/vespin/pull/13273))
- Fixed Back and Forward no longer reaching your other workspaces' pages
  ([#13249](https://github.com/ReviewStage/vespin/pull/13249),
  [#13147](https://github.com/ReviewStage/vespin/pull/13147))
- Fixed shared dev server links failing to load pages or live reload
  ([#13253](https://github.com/ReviewStage/vespin/pull/13253),
  [#13252](https://github.com/ReviewStage/vespin/pull/13252),
  [#13255](https://github.com/ReviewStage/vespin/pull/13255),
  [#13258](https://github.com/ReviewStage/vespin/pull/13258),
  [#13260](https://github.com/ReviewStage/vespin/pull/13260))
- Fixed a forwarded integration sign-in link finishing in someone else's
  browser ([#13201](https://github.com/ReviewStage/vespin/pull/13201))
- Fixed Manager threads still saying Mentioned you after you read them
  ([#13243](https://github.com/ReviewStage/vespin/pull/13243))
- Fixed the sidebar not marking an agent whose message wasn't delivered
  ([#13245](https://github.com/ReviewStage/vespin/pull/13245))
- Fixed the Inbox's new-items pill stepping one card at a time
  ([#13189](https://github.com/ReviewStage/vespin/pull/13189))
- Fixed a question with no replies saying Reply in thread under it
  ([#13240](https://github.com/ReviewStage/vespin/pull/13240))
- Fixed a skill at the end of a sentence not showing as a skill
  ([#13268](https://github.com/ReviewStage/vespin/pull/13268))
- Fixed a Manager's pull request automations never running
  ([#13184](https://github.com/ReviewStage/vespin/pull/13184))
- Fixed your Chief of Staff being unable to name what only you can see
  ([#13213](https://github.com/ReviewStage/vespin/pull/13213))
- Fixed the Automations page leaving out the Chief of Staff as a Manager
  ([#13228](https://github.com/ReviewStage/vespin/pull/13228))
- Fixed a moved workspace jumping back in the rail for a moment
  ([#13148](https://github.com/ReviewStage/vespin/pull/13148))
- Fixed the workspace switcher missing from the Chief of Staff on a phone
  ([#13193](https://github.com/ReviewStage/vespin/pull/13193))
- Fixed Gemini sign-ins in Settings › Agents showing Google's logo, not
  Gemini's
  ([#13209](https://github.com/ReviewStage/vespin/pull/13209))
- Fixed a cloud agent sometimes failing to start from another's drive
  ([#13220](https://github.com/ReviewStage/vespin/pull/13220))

## 0.55.0 — 2026-12-06

### An outline for every task description

A task description with headings now lists its sections in the margin. The
one you're reading is marked, and a click jumps to any other. In a narrow
window the outline moves into a Sections button in the toolbar.

[#13141](https://github.com/ReviewStage/vespin/pull/13141),
[#13145](https://github.com/ReviewStage/vespin/pull/13145)

![The Teammate invitations task's description, scrolled to its Approach section. In the margin beside it, the outline lists Context, Goal, Approach, Interfaces, Alternatives, Hard parts, Not doing, Testing, Open questions, and Assumptions. Approach is unfolded, and Sending an invite is marked as the section being read, above Accepting an invite](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.55.0/an-outline-for-every-task-description.png)

### Improvements

- Your answers to an agent's questions now show just what you picked,
  filled in, or ticked
  ([#13091](https://github.com/ReviewStage/vespin/pull/13091),
  [#13098](https://github.com/ReviewStage/vespin/pull/13098))
- Hover a grouped message to see its time beside it, as in Slack
  ([#13134](https://github.com/ReviewStage/vespin/pull/13134))
- Pictures in chats and the Inbox now hold their place while they load
  ([#13068](https://github.com/ReviewStage/vespin/pull/13068),
  [#13069](https://github.com/ReviewStage/vespin/pull/13069))
- A Manager's page now has the side panel toggle and Expand, as a task does
  ([#13142](https://github.com/ReviewStage/vespin/pull/13142))
- When a message can't reach its agent, its failed turn now says why
  ([#13106](https://github.com/ReviewStage/vespin/pull/13106),
  [#13110](https://github.com/ReviewStage/vespin/pull/13110))
- Setup no longer asks for Mac permissions up front
  ([#13131](https://github.com/ReviewStage/vespin/pull/13131))
- Inbox cards that ask you something no longer get an amber tint
  ([#13082](https://github.com/ReviewStage/vespin/pull/13082))
- Cloud agents now pick up follow-ups faster, and Gemini resumes long
  sessions faster
  ([#13102](https://github.com/ReviewStage/vespin/pull/13102),
  [#13104](https://github.com/ReviewStage/vespin/pull/13104),
  [#13087](https://github.com/ReviewStage/vespin/pull/13087))

### Fixes

- Fixed Back and Forward jumping to another workspace's pages
  ([#13144](https://github.com/ReviewStage/vespin/pull/13144))
- Fixed a file opened from a Manager's chat spinning forever
  ([#13126](https://github.com/ReviewStage/vespin/pull/13126),
  [#13142](https://github.com/ReviewStage/vespin/pull/13142))
- Fixed teammates seeing an initial instead of a personal workspace's photo
  ([#13143](https://github.com/ReviewStage/vespin/pull/13143))
- Fixed cloud agents being unable to change files their setup script made
  ([#13101](https://github.com/ReviewStage/vespin/pull/13101))
- Fixed a message sent to a brand-new agent vanishing when it wasn't sent
  ([#13097](https://github.com/ReviewStage/vespin/pull/13097))
- Fixed a Mac stuck on "Setting up…" for good
  ([#13095](https://github.com/ReviewStage/vespin/pull/13095))
- Fixed an Inbox reaction flipping back for a moment after you pressed it
  ([#13070](https://github.com/ReviewStage/vespin/pull/13070))
- Fixed comment cards on pages running past the side panel
  ([#13129](https://github.com/ReviewStage/vespin/pull/13129),
  [#13130](https://github.com/ReviewStage/vespin/pull/13130))
- Fixed selected buttons and tags on agents' pages losing their words
  ([#13132](https://github.com/ReviewStage/vespin/pull/13132))
- Fixed a message's hover toolbar covering the message above it
  ([#12888](https://github.com/ReviewStage/vespin/pull/12888))
- Fixed the side panel's resize edge on agent pages starting too low
  ([#13125](https://github.com/ReviewStage/vespin/pull/13125))
- Fixed the archived bar sitting apart from the message box on agent pages
  ([#13083](https://github.com/ReviewStage/vespin/pull/13083))
- Fixed attaching a file that moved showing an unexpected error
  ([#13062](https://github.com/ReviewStage/vespin/pull/13062))
- Fixed Slack and Sentry installs finishing in another person's browser
  ([#13065](https://github.com/ReviewStage/vespin/pull/13065))

### Misc

- Updated Gemini's agy to 1.5.25, the Claude Agent SDK to 0.3.337, and the
  Cursor SDK to 1.5.5
  ([#13087](https://github.com/ReviewStage/vespin/pull/13087),
  [#13056](https://github.com/ReviewStage/vespin/pull/13056),
  [#13057](https://github.com/ReviewStage/vespin/pull/13057))

## 0.54.0 — 2026-12-05

### Work on any teammate's agent

Everyone in a workspace can now message, steer, stop, switch, continue, or
fork any agent they can see, a teammate's included. Pick a teammate's Mac in
the Machine picker to start an agent there, and edit or run any of the
workspace's automations.

[#12758](https://github.com/ReviewStage/vespin/pull/12758),
[#12779](https://github.com/ReviewStage/vespin/pull/12779),
[#12777](https://github.com/ReviewStage/vespin/pull/12777),
[#12782](https://github.com/ReviewStage/vespin/pull/12782),
[#12707](https://github.com/ReviewStage/vespin/pull/12707)

### Improvements

- Switching tasks and agents, and going back to the Inbox, now feel quicker
  ([#12902](https://github.com/ReviewStage/vespin/pull/12902),
  [#12897](https://github.com/ReviewStage/vespin/pull/12897),
  [#12900](https://github.com/ReviewStage/vespin/pull/12900),
  [#12905](https://github.com/ReviewStage/vespin/pull/12905),
  [#12918](https://github.com/ReviewStage/vespin/pull/12918),
  [#12924](https://github.com/ReviewStage/vespin/pull/12924),
  [#12960](https://github.com/ReviewStage/vespin/pull/12960),
  [#12966](https://github.com/ReviewStage/vespin/pull/12966),
  [#13007](https://github.com/ReviewStage/vespin/pull/13007),
  [#12959](https://github.com/ReviewStage/vespin/pull/12959),
  [#12954](https://github.com/ReviewStage/vespin/pull/12954),
  [#12967](https://github.com/ReviewStage/vespin/pull/12967),
  [#12968](https://github.com/ReviewStage/vespin/pull/12968),
  [#12972](https://github.com/ReviewStage/vespin/pull/12972),
  [#13023](https://github.com/ReviewStage/vespin/pull/13023))
- Big workspaces now open and keep up faster, with less memory
  ([#12995](https://github.com/ReviewStage/vespin/pull/12995),
  [#10890](https://github.com/ReviewStage/vespin/pull/10890),
  [#12916](https://github.com/ReviewStage/vespin/pull/12916),
  [#12984](https://github.com/ReviewStage/vespin/pull/12984),
  [#12986](https://github.com/ReviewStage/vespin/pull/12986),
  [#12990](https://github.com/ReviewStage/vespin/pull/12990),
  [#12991](https://github.com/ReviewStage/vespin/pull/12991),
  [#12992](https://github.com/ReviewStage/vespin/pull/12992),
  [#12994](https://github.com/ReviewStage/vespin/pull/12994),
  [#13011](https://github.com/ReviewStage/vespin/pull/13011))
- A new Chief of Staff now checks in each weekday morning, only when
  something needs you
  ([#12882](https://github.com/ReviewStage/vespin/pull/12882),
  [#12880](https://github.com/ReviewStage/vespin/pull/12880))
- Your Chief of Staff and Managers now lead the @ list, however busy the
  workspace
  ([#12883](https://github.com/ReviewStage/vespin/pull/12883),
  [#12887](https://github.com/ReviewStage/vespin/pull/12887))
- The Mac permissions guide now stays beside System Settings, moves where
  you drag it, and covers Notifications
  ([#12894](https://github.com/ReviewStage/vespin/pull/12894),
  [#12896](https://github.com/ReviewStage/vespin/pull/12896))
- Connect an agent and Settings › Agents now read with less clutter
  ([#12876](https://github.com/ReviewStage/vespin/pull/12876))

### Fixes

- Fixed page links in the Inbox and chats opening the task but not the page
  ([#12881](https://github.com/ReviewStage/vespin/pull/12881),
  [#12886](https://github.com/ReviewStage/vespin/pull/12886))
- Fixed Screen Recording staying ungranted in the permissions guide after
  you allowed it ([#12894](https://github.com/ReviewStage/vespin/pull/12894))
- Fixed "Couldn't mark this task as read" toasts piling up
  ([#12921](https://github.com/ReviewStage/vespin/pull/12921))
- Fixed Cancel and Discard looking smaller than Send in review boxes
  ([#12877](https://github.com/ReviewStage/vespin/pull/12877))
- Fixed agents calling a headless host offline instead of saying it takes no
  commands ([#12890](https://github.com/ReviewStage/vespin/pull/12890))
- Fixed cloud agents' environment variable values showing in their
  sandbox's command records
  ([#12878](https://github.com/ReviewStage/vespin/pull/12878))

### Misc

- Updated Codex to 0.174.0 and the Claude Agent SDK to 0.3.336
  ([#12930](https://github.com/ReviewStage/vespin/pull/12930),
  [#12929](https://github.com/ReviewStage/vespin/pull/12929))
- Updated dependencies to close this week's security advisories
  ([#12926](https://github.com/ReviewStage/vespin/pull/12926))

## 0.53.0 — 2026-12-04

### Gemini for everyone

Gemini's models are now available in every workspace. Start or switch an
agent to Gemini, make it your default model, and add a Gemini API key or
connect your Google AI plan in Settings › Agents. It's no longer an
experiment.

[#12862](https://github.com/ReviewStage/vespin/pull/12862),
[#12867](https://github.com/ReviewStage/vespin/pull/12867),
[#12841](https://github.com/ReviewStage/vespin/pull/12841)

![Gemini's spark in its blue-to-violet gradient, large and centered on a plain dark background](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.53.0/gemini-for-everyone.png)

### Switch providers mid-chat

Move a running agent to another provider's model, from Claude Code to Codex,
Gemini, or the others, without starting over: it carries the chat so far into
its new session. It's no longer an experiment.

[#12859](https://github.com/ReviewStage/vespin/pull/12859),
[#12863](https://github.com/ReviewStage/vespin/pull/12863)

### Improvements

- The first launch after an update now shows your tasks, Inbox, and chats at
  once, without a long wait
  ([#12837](https://github.com/ReviewStage/vespin/pull/12837),
  [#12842](https://github.com/ReviewStage/vespin/pull/12842))
- Setup and Settings › This Mac now ask for Mac permissions with a guide
  beside System Settings, Vespin's icon to drag in, and Full Disk Access
  ([#12858](https://github.com/ReviewStage/vespin/pull/12858),
  [#12860](https://github.com/ReviewStage/vespin/pull/12860),
  [#12865](https://github.com/ReviewStage/vespin/pull/12865),
  [#12870](https://github.com/ReviewStage/vespin/pull/12870),
  [#12871](https://github.com/ReviewStage/vespin/pull/12871))
- Cloud agents now start at once and get the workspace's other repositories
  in the background
  ([#12651](https://github.com/ReviewStage/vespin/pull/12651),
  [#12705](https://github.com/ReviewStage/vespin/pull/12705),
  [#12730](https://github.com/ReviewStage/vespin/pull/12730))
- A Manager's typing dots now move as smoothly as an agent's
  ([#12850](https://github.com/ReviewStage/vespin/pull/12850))

### Fixes

- Fixed the Inbox jumping while you scroll and losing your place when you
  come back
  ([#12840](https://github.com/ReviewStage/vespin/pull/12840),
  [#12844](https://github.com/ReviewStage/vespin/pull/12844))

## 0.52.0 — 2026-12-04

### Computer use

An agent can now use the Mac apps you allow: it sees their windows, clicks,
and types, the way you would. Pick the apps under Settings › Machines, and
mention one with @ to point an agent at it. It's no longer an experiment.

[#12721](https://github.com/ReviewStage/vespin/pull/12721)

![A Relay window on a Mac, its Members page open, with an agent's copper cursor labeled Test invites pressing Send invite, and a Vespin chip below it reading Computer use, Relay always allowed](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.37.0/computer-use.png)

### Your own MCP servers

Add your own remote MCP servers in Settings › Integrations, switch them on or
off for each agent, and @-mention them. It's no longer an experiment.

[#12824](https://github.com/ReviewStage/vespin/pull/12824),
[#12806](https://github.com/ReviewStage/vespin/pull/12806)

### Improvements

- A reaction's hover card now shows who reacted, with their faces
  ([#12787](https://github.com/ReviewStage/vespin/pull/12787))
- The sidebar's Inbox now reads bold when something needs you, instead of a
  count ([#12785](https://github.com/ReviewStage/vespin/pull/12785))

### Fixes

- Agents on your Mac or host keep full access when they move onto a Settings
  plan or API key at your machine's Claude limit
  ([#12826](https://github.com/ReviewStage/vespin/pull/12826),
  [#12827](https://github.com/ReviewStage/vespin/pull/12827))
- Fixed a link to a Manager's page opening the Manager without the page
  ([#12781](https://github.com/ReviewStage/vespin/pull/12781))
- Fixed some Managers' emoji faces showing as a blank circle
  ([#12791](https://github.com/ReviewStage/vespin/pull/12791))
- Fixed the face picker cutting off its last column
  ([#12788](https://github.com/ReviewStage/vespin/pull/12788))
- Fixed the desktop app pausing briefly while it saved answers
  ([#12792](https://github.com/ReviewStage/vespin/pull/12792))

### Misc

- Updated dependencies to close two security advisories
  ([#12800](https://github.com/ReviewStage/vespin/pull/12800))

## 0.51.0 — 2026-12-03

### The Inbox is now a feed

Every thread you're in now shows as one feed of cards in the Inbox, newest
first, with what needs you on top. Read, answer, or reply right in the card.
It's no longer an experiment, and it lays itself afresh when you come back.

[#12722](https://github.com/ReviewStage/vespin/pull/12722),
[#12755](https://github.com/ReviewStage/vespin/pull/12755),
[#12759](https://github.com/ReviewStage/vespin/pull/12759)

### Screens work the same everywhere

Screens and actions that Vespin had built twice now behave one way on the
desktop, the web, and iOS: sounds rename in place, and an app too old to
connect always shows its update screen. It's no longer an experiment.

[#12681](https://github.com/ReviewStage/vespin/pull/12681)

### Improvements

- Invited teammates now set up the team they joined, and see who invited
  them ([#12632](https://github.com/ReviewStage/vespin/pull/12632),
  [#12636](https://github.com/ReviewStage/vespin/pull/12636))
- Every setup step now names the workspace it sets up
  ([#12643](https://github.com/ReviewStage/vespin/pull/12643))
- An archived agent now says so above its message box, and Send unarchives it
  ([#12767](https://github.com/ReviewStage/vespin/pull/12767),
  [#12768](https://github.com/ReviewStage/vespin/pull/12768))
- Settings › Machines now lets you pause any machine from taking new agents
  ([#12714](https://github.com/ReviewStage/vespin/pull/12714),
  [#12726](https://github.com/ReviewStage/vespin/pull/12726))

### Fixes

- Fixed the joined-invitation page leaving you with no way into Vespin
  ([#12621](https://github.com/ReviewStage/vespin/pull/12621))
- Fixed Connect GitHub waiting forever when another workspace holds that
  account ([#12622](https://github.com/ReviewStage/vespin/pull/12622))

## 0.50.0 — 2026-12-03

### Agents on your Mac keep going at their usage limit

When your Mac's own login hits its usage limit, an agent running there now
moves on to your Claude subscription or an API key in Settings instead of
stopping.

[#12586](https://github.com/ReviewStage/vespin/pull/12586),
[#12590](https://github.com/ReviewStage/vespin/pull/12590)

### Screens show what you had at once

Every workspace now draws what your device already has the moment you open a
screen, closes a confirm as soon as you press it, and loads older rows as you
scroll. It's no longer an experiment.

[#12588](https://github.com/ReviewStage/vespin/pull/12588)

### Improvements

- Settings › Machines now says what each control changes and where agents run
  ([#12517](https://github.com/ReviewStage/vespin/pull/12517))

### Fixes

- Fixed agents on the same Mac committing under each other's name
  ([#12587](https://github.com/ReviewStage/vespin/pull/12587))
- Fixed agents on your Mac failing on an empty repository or a slow first
  clone, or while GitHub was down
  ([#12587](https://github.com/ReviewStage/vespin/pull/12587))
- Fixed an empty owner line on a repository named without one
  ([#12581](https://github.com/ReviewStage/vespin/pull/12581))

## 0.49.0 — 2026-12-03

### See where your usage goes

Settings › Billing now charts a month's usage day by day, and breaks it down
by member, repository, agent, and model, with each model's tokens.

[#12531](https://github.com/ReviewStage/vespin/pull/12531),
[#12540](https://github.com/ReviewStage/vespin/pull/12540),
[#12545](https://github.com/ReviewStage/vespin/pull/12545),
[#12428](https://github.com/ReviewStage/vespin/pull/12428)

### Talk to a Manager from Slack

Start a message to Vespin in Slack with a Manager's name, like "Chief of
Staff:", and that Manager answers you there. The exchange shows in its chat
too.

[#12530](https://github.com/ReviewStage/vespin/pull/12530),
[#12532](https://github.com/ReviewStage/vespin/pull/12532)

### Improvements

- A new Chief of Staff now wears 👨‍💼 on blue and asks how you'd like to
  start ([#12533](https://github.com/ReviewStage/vespin/pull/12533),
  [#12508](https://github.com/ReviewStage/vespin/pull/12508),
  [#12509](https://github.com/ReviewStage/vespin/pull/12509))
- Setup now asks its survey first, with simpler steps and a quieter key check
  ([#12491](https://github.com/ReviewStage/vespin/pull/12491),
  [#12480](https://github.com/ReviewStage/vespin/pull/12480),
  [#12511](https://github.com/ReviewStage/vespin/pull/12511),
  [#12426](https://github.com/ReviewStage/vespin/pull/12426))
- First-visit intro cards now offer just Got it
  ([#12548](https://github.com/ReviewStage/vespin/pull/12548))
- Opening a task now lands on its details: its agents and description
  ([#12521](https://github.com/ReviewStage/vespin/pull/12521))
- The sidebar now lists only your own agents
  ([#12435](https://github.com/ReviewStage/vespin/pull/12435))
- A Manager's chat now opens full instead of filling in from the bottom
  ([#12367](https://github.com/ReviewStage/vespin/pull/12367))
- Agents can again reach a Mac you name in your message
  ([#12515](https://github.com/ReviewStage/vespin/pull/12515))

### Fixes

- Fixed agents running on your API key while your Claude plan had room
  ([#12499](https://github.com/ReviewStage/vespin/pull/12499),
  [#12504](https://github.com/ReviewStage/vespin/pull/12504),
  [#12469](https://github.com/ReviewStage/vespin/pull/12469))
- Fixed a Manager's reply sometimes never showing in its chat
  ([#12436](https://github.com/ReviewStage/vespin/pull/12436))
- Fixed "Your Chief of Staff isn't here yet" right after setup
  ([#12495](https://github.com/ReviewStage/vespin/pull/12495))
- Fixed sending to your Chief of Staff before its models could be read
  ([#12431](https://github.com/ReviewStage/vespin/pull/12431))
- Fixed a Chief of Staff offering rename, archive, and delete
  ([#12430](https://github.com/ReviewStage/vespin/pull/12430))
- Fixed Back in Settings needing two presses
  ([#12546](https://github.com/ReviewStage/vespin/pull/12546))
- Fixed a transcript's last line sitting right on the composer
  ([#12541](https://github.com/ReviewStage/vespin/pull/12541))
- Fixed a task's side panel resize edge not running its full height
  ([#12553](https://github.com/ReviewStage/vespin/pull/12553))
- Fixed Leave advice you couldn't follow as a workspace's only member
  ([#11819](https://github.com/ReviewStage/vespin/pull/11819))

### Misc

- Added a Managers page to the docs
  ([#12503](https://github.com/ReviewStage/vespin/pull/12503))

## 0.48.0 — 2026-12-03

### Choose the repositories your agents reach

Connect GitHub now lists every repository on its GitHub App and Token tabs,
each with a checkbox, so your agents reach only the ones you leave checked.

[#12327](https://github.com/ReviewStage/vespin/pull/12327),
[#12322](https://github.com/ReviewStage/vespin/pull/12322),
[#12317](https://github.com/ReviewStage/vespin/pull/12317)

### Chief of Staff

Every member now has a Chief of Staff, a Manager of their own that Vespin opens
on in Home's place. Ask it for anything: ⌘N and Create with an agent now go to
it, and it starts and follows the agents for you.

[#11960](https://github.com/ReviewStage/vespin/pull/11960),
[#12299](https://github.com/ReviewStage/vespin/pull/12299),
[#11961](https://github.com/ReviewStage/vespin/pull/11961),
[#11955](https://github.com/ReviewStage/vespin/pull/11955),
[#11944](https://github.com/ReviewStage/vespin/pull/11944),
[#12248](https://github.com/ReviewStage/vespin/pull/12248),
[#12135](https://github.com/ReviewStage/vespin/pull/12135)

![Vespin open on Dean's Chief of Staff at the top of the sidebar: Dean asks to ship teammate invitations this week, and the Chief of Staff hands it to the Release manager, who started Build teammate invitations, then reports that #128 waits on his review](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.48.0/chief-of-staff.png)

### Work organized by Manager

The sidebar now lists your agents under their Managers, and a task can be put
under a Manager, then filtered and grouped by it on the Tasks page. New Manager
opens on six starter templates, and every Manager keeps instructions of its own
and works in your workspace's repositories.

[#11979](https://github.com/ReviewStage/vespin/pull/11979),
[#11971](https://github.com/ReviewStage/vespin/pull/11971),
[#11954](https://github.com/ReviewStage/vespin/pull/11954),
[#11957](https://github.com/ReviewStage/vespin/pull/11957),
[#12305](https://github.com/ReviewStage/vespin/pull/12305),
[#12115](https://github.com/ReviewStage/vespin/pull/12115),
[#12116](https://github.com/ReviewStage/vespin/pull/12116)

### Improvements

- Agents on your Mac now use the LLM gateway you set, like `ANTHROPIC_BASE_URL`
  ([#12087](https://github.com/ReviewStage/vespin/pull/12087))
- Set up a repository's cloud environment by pressing Set up with agent
  ([#11897](https://github.com/ReviewStage/vespin/pull/11897),
  [#11893](https://github.com/ReviewStage/vespin/pull/11893))
- Automations can now run on a new message in a Slack channel
  ([#11875](https://github.com/ReviewStage/vespin/pull/11875))
- The sidebar's rows are bigger, its head is this workspace's menu, and the
  rail switches workspaces
  ([#11330](https://github.com/ReviewStage/vespin/pull/11330),
  [#11931](https://github.com/ReviewStage/vespin/pull/11931))
- Agents now say how they checked their pull request in its description
  ([#11895](https://github.com/ReviewStage/vespin/pull/11895),
  [#11896](https://github.com/ReviewStage/vespin/pull/11896))
- Vespin now opens, and draws a task and its transcript, at once from what it
  kept
  ([#12121](https://github.com/ReviewStage/vespin/pull/12121),
  [#12120](https://github.com/ReviewStage/vespin/pull/12120),
  [#12123](https://github.com/ReviewStage/vespin/pull/12123),
  [#12205](https://github.com/ReviewStage/vespin/pull/12205),
  [#12202](https://github.com/ReviewStage/vespin/pull/12202),
  [#12206](https://github.com/ReviewStage/vespin/pull/12206))
- Thread messages now show whole, and a reaction's hover card names who
  reacted ([#11874](https://github.com/ReviewStage/vespin/pull/11874),
  [#11731](https://github.com/ReviewStage/vespin/pull/11731))
- The Dock badge now says Needs you, or shows a dot for unread
  ([#11901](https://github.com/ReviewStage/vespin/pull/11901))
- An automation's run now says what fired it after its task's name
  ([#11683](https://github.com/ReviewStage/vespin/pull/11683))
- Agents can now send product feedback for you
  ([#11840](https://github.com/ReviewStage/vespin/pull/11840))

### Fixes

- Fixed a message's recording not playing inline
  ([#11775](https://github.com/ReviewStage/vespin/pull/11775))
- Fixed billing going blank when a refresh failed
  ([#12037](https://github.com/ReviewStage/vespin/pull/12037),
  [#12063](https://github.com/ReviewStage/vespin/pull/12063))
- Fixed Claude Code agents missing their latest instructions after resuming
  ([#12262](https://github.com/ReviewStage/vespin/pull/12262))
- Fixed agents at a usage limit waiting past its reset, or not waiting at all
  ([#12312](https://github.com/ReviewStage/vespin/pull/12312),
  [#11844](https://github.com/ReviewStage/vespin/pull/11844))
- Fixed a cloud agent's message not arriving after its machine was replaced
  ([#11953](https://github.com/ReviewStage/vespin/pull/11953))
- Fixed a cloud agent's start-up not saying Preparing… throughout
  ([#12324](https://github.com/ReviewStage/vespin/pull/12324))
- Fixed Tasks not opening when pressed while the workspace loads
  ([#12152](https://github.com/ReviewStage/vespin/pull/12152))

### Misc

- Updated the GitHub token step to say "Create a classic token"
  ([#12083](https://github.com/ReviewStage/vespin/pull/12083))

## 0.47.0 — 2026-11-30

### Managers

A Manager is a long-lived agent you hand work to: it starts and follows
agents for you and comes back only when something needs you. Managers are now
in every workspace, and one can start with no repository.

[#11730](https://github.com/ReviewStage/vespin/pull/11730),
[#11738](https://github.com/ReviewStage/vespin/pull/11738),
[#11691](https://github.com/ReviewStage/vespin/pull/11691),
[#11735](https://github.com/ReviewStage/vespin/pull/11735),
[#11742](https://github.com/ReviewStage/vespin/pull/11742),
[#11773](https://github.com/ReviewStage/vespin/pull/11773)

![The sidebar's Chief of Staff at the top, then the Managers section: Backend Engineer with its agents Invoices page, a pull request open, and Billing webhooks, its pull request merged; Design with Pricing table; and Releases with Cut v0.55 release, each Manager and agent showing how long ago it last moved](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.47.0/managers.png)

### Memory

Your agents now keep and recall your workspace's facts and conventions, so a
decision made once reaches every later agent. See and edit them in
Settings › Memory.

[#11728](https://github.com/ReviewStage/vespin/pull/11728),
[#11736](https://github.com/ReviewStage/vespin/pull/11736)

### Task descriptions

Every task now has a description its agents keep current, with comments and
version history, on desktop, web, and iOS. Comment with ⇧⌘M, open Version
history with ⌥⇧⌘H, and ⌥⌘C now copies the description or the transcript.

[#11747](https://github.com/ReviewStage/vespin/pull/11747)

### Goals

Type `/goal` in an agent's message box on Claude Code or Codex to give it a
goal to work toward, shown in a row over the box. On Codex the row shows when
the goal is met or blocked and its token budget; on Claude Code it says Ended
once the turn is done, and `/goal pause` or `/goal resume` reach the agent as
plain words.

[#11737](https://github.com/ReviewStage/vespin/pull/11737),
[#11741](https://github.com/ReviewStage/vespin/pull/11741)

![A Codex agent working toward the goal the members page loads in under 200 ms with 5,000 pending invites: its /goal line, a Goal not met yet note at 420 ms, and the goal's row over the message box](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.47.0/goals.png)

### Improvements

- A task's side panel tabs now line up with its agents' tabs
  ([#11680](https://github.com/ReviewStage/vespin/pull/11680),
  [#11746](https://github.com/ReviewStage/vespin/pull/11746),
  [#11748](https://github.com/ReviewStage/vespin/pull/11748))
- An agent's hover card now shows its task as a chip you can open
  ([#11763](https://github.com/ReviewStage/vespin/pull/11763))
- A task an agent made now says who it's for and which agent made it
  ([#11750](https://github.com/ReviewStage/vespin/pull/11750))
- The app now does less work as you switch windows and as messages arrive
  ([#11777](https://github.com/ReviewStage/vespin/pull/11777),
  [#11778](https://github.com/ReviewStage/vespin/pull/11778),
  [#11776](https://github.com/ReviewStage/vespin/pull/11776),
  [#11772](https://github.com/ReviewStage/vespin/pull/11772))

### Fixes

- Fixed high CPU use while agents work, by animating one working mark at a
  time ([#11757](https://github.com/ReviewStage/vespin/pull/11757),
  [#11771](https://github.com/ReviewStage/vespin/pull/11771))
- Fixed a pull request's title wrapping word by word in a narrow side panel
  ([#11744](https://github.com/ReviewStage/vespin/pull/11744))
- Fixed the GitHub token dialog offering Done when nothing was saved
  ([#11762](https://github.com/ReviewStage/vespin/pull/11762))
- Fixed the mic not saying dictation needs an OpenAI API key
  ([#11759](https://github.com/ReviewStage/vespin/pull/11759))
- Fixed a video thumbnail in a message jumping taller as it loads
  ([#11765](https://github.com/ReviewStage/vespin/pull/11765))
- Fixed an agent at its usage limit retrying the same turn over and over
  ([#11756](https://github.com/ReviewStage/vespin/pull/11756))

## 0.46.0 — 2026-11-30

### A new layout, like your chat app's

A title bar now runs across the window with search in its middle, your
workspaces stand in a column at the far left, and the sidebar and your work
sit beside them in one rounded panel. Text is now set in Geist, and code in
Geist Mono.

[#11609](https://github.com/ReviewStage/vespin/pull/11609),
[#11616](https://github.com/ReviewStage/vespin/pull/11616),
[#11619](https://github.com/ReviewStage/vespin/pull/11619),
[#11327](https://github.com/ReviewStage/vespin/pull/11327)

### Comment on your agent's browser

In an agent's Browser tab, Comment lets you point at anything on the page and
leave a note on it, at once or as part of a review the agent gets in one
message.

[#11326](https://github.com/ReviewStage/vespin/pull/11326),
[#11409](https://github.com/ReviewStage/vespin/pull/11409),
[#11411](https://github.com/ReviewStage/vespin/pull/11411),
[#11405](https://github.com/ReviewStage/vespin/pull/11405),
[#11314](https://github.com/ReviewStage/vespin/pull/11314),
[#11423](https://github.com/ReviewStage/vespin/pull/11423)

![An agent's Browser tab on Relay's Members page beside its transcript: comment pins held on Pending invites and a Resend button, Review showing 2, and a comment being written on Invite teammates](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.46.0/comment-on-your-agents-browser.png)

### Improvements

- Your Inbox and task list now catch up quickly after a wake, a restart, or a
  dropped connection, instead of stalling to reload everything
  ([#11398](https://github.com/ReviewStage/vespin/pull/11398),
  [#11284](https://github.com/ReviewStage/vespin/pull/11284),
  [#11290](https://github.com/ReviewStage/vespin/pull/11290),
  [#11288](https://github.com/ReviewStage/vespin/pull/11288),
  [#11363](https://github.com/ReviewStage/vespin/pull/11363),
  [#11364](https://github.com/ReviewStage/vespin/pull/11364))
- A conversation now opens faster, its newest messages first
  ([#11698](https://github.com/ReviewStage/vespin/pull/11698),
  [#11333](https://github.com/ReviewStage/vespin/pull/11333),
  [#11286](https://github.com/ReviewStage/vespin/pull/11286))
- Inbox search now finds threads of any age, and All loads older items as
  you scroll ([#11289](https://github.com/ReviewStage/vespin/pull/11289),
  [#11304](https://github.com/ReviewStage/vespin/pull/11304),
  [#11295](https://github.com/ReviewStage/vespin/pull/11295),
  [#11297](https://github.com/ReviewStage/vespin/pull/11297))
- Your sidebar, Tasks page, Inbox, and Automations views now follow you to
  every device, and Tasks filters by follower
  ([#11257](https://github.com/ReviewStage/vespin/pull/11257),
  [#11250](https://github.com/ReviewStage/vespin/pull/11250),
  [#11271](https://github.com/ReviewStage/vespin/pull/11271),
  [#11260](https://github.com/ReviewStage/vespin/pull/11260),
  [#11273](https://github.com/ReviewStage/vespin/pull/11273))
- The workspace switcher now shows what waits on you in your other workspaces
  ([#11215](https://github.com/ReviewStage/vespin/pull/11215))
- Scrolled up a conversation or down a list, you now keep your place and see
  "↓ N new" or "↑ N new"
  ([#11570](https://github.com/ReviewStage/vespin/pull/11570),
  [#11595](https://github.com/ReviewStage/vespin/pull/11595))
- Pictures and videos in a message now show as thumbnails that open full size
  ([#11677](https://github.com/ReviewStage/vespin/pull/11677))
- The emoji picker now has a category bar and group names that stay in view
  ([#11125](https://github.com/ReviewStage/vespin/pull/11125))
- The Automations list now has column heads and groups that fold, with
  Finished kept as history
  ([#11282](https://github.com/ReviewStage/vespin/pull/11282),
  [#11285](https://github.com/ReviewStage/vespin/pull/11285),
  [#11312](https://github.com/ReviewStage/vespin/pull/11312))
- New task now remembers the repository you picked in its draft
  ([#11450](https://github.com/ReviewStage/vespin/pull/11450),
  [#11447](https://github.com/ReviewStage/vespin/pull/11447))
- Toasts now stack as a neat deck that fans out on hover
  ([#11275](https://github.com/ReviewStage/vespin/pull/11275))

### Fixes

- Fixed a reply losing its attached file when another window had the same
  draft open ([#11604](https://github.com/ReviewStage/vespin/pull/11604),
  [#11606](https://github.com/ReviewStage/vespin/pull/11606))
- Fixed the mouse wheel not scrolling the page while over a message box
  ([#11635](https://github.com/ReviewStage/vespin/pull/11635))
- Fixed the sidebar briefly calling your workspace "Vespin" while it loaded
  ([#11630](https://github.com/ReviewStage/vespin/pull/11630))
- Fixed a new account's Home flickering in and out when models failed to load
  ([#11367](https://github.com/ReviewStage/vespin/pull/11367))
- Fixed an Inbox thread found with ⌘K disappearing once the palette closed
  ([#11328](https://github.com/ReviewStage/vespin/pull/11328))
- Fixed a link to a Vespin page showing as a raw address in toasts, titles,
  and menus ([#11203](https://github.com/ReviewStage/vespin/pull/11203),
  [#11198](https://github.com/ReviewStage/vespin/pull/11198),
  [#11309](https://github.com/ReviewStage/vespin/pull/11309),
  [#11662](https://github.com/ReviewStage/vespin/pull/11662))
- Fixed deleting a message that hadn't sent silently doing nothing
  ([#11625](https://github.com/ReviewStage/vespin/pull/11625))

### Misc

- Updated the Mac app's icon to follow macOS's Default, Dark, Clear, and
  Tinted looks ([#11278](https://github.com/ReviewStage/vespin/pull/11278))

## 0.45.0 — 2026-11-27

### Vespin is now signed by Stage Incorporated

The Mac app is now signed and notarized by Stage Incorporated, the company
that makes it, rather than a personal Apple developer account. macOS treats a
build signed by another team as a new app, so on first launch it may ask once
whether Vespin may use the Keychain item that protects your sign-in (Always
Allow keeps you signed in; Deny signs you out, and you sign in again once), and
it asks again for any permission the app held, such as the microphone or a
folder. An install older than 0.33.0 cannot take this update: download
Vespin.dmg from vespin.dev once.

[#8683](https://github.com/ReviewStage/vespin/pull/8683)

### Improvements

- A conversation now stays at its end until you scroll away, and lets a find or
  a screen reader take you anywhere in it
  ([#11176](https://github.com/ReviewStage/vespin/pull/11176),
  [#11175](https://github.com/ReviewStage/vespin/pull/11175),
  [#11180](https://github.com/ReviewStage/vespin/pull/11180),
  [#11193](https://github.com/ReviewStage/vespin/pull/11193))
- Hovering a Manager now shows its own card, like a task's or a person's
  ([#11172](https://github.com/ReviewStage/vespin/pull/11172))
- You can now attach a file of any kind from the message box, and a still GIF
  goes as a GIF ([#11163](https://github.com/ReviewStage/vespin/pull/11163),
  [#11164](https://github.com/ReviewStage/vespin/pull/11164),
  [#11161](https://github.com/ReviewStage/vespin/pull/11161))
- A pull request's conversation now loads faster
  ([#11169](https://github.com/ReviewStage/vespin/pull/11169))
- The Mac app now reaches the service over one warm connection, so every call
  is quicker ([#11110](https://github.com/ReviewStage/vespin/pull/11110))
- The working line now reads in quiet words, without a shimmer
  ([#11149](https://github.com/ReviewStage/vespin/pull/11149),
  [#11151](https://github.com/ReviewStage/vespin/pull/11151))
- On an iPad, Vespin now stands in the system's three-column split view
  ([#10743](https://github.com/ReviewStage/vespin/pull/10743))
- On a phone, an agent's Machine chip menu now leads with where the agent runs
  ([#11171](https://github.com/ReviewStage/vespin/pull/11171))

### Fixes

- Fixed a link the app refuses showing as "[blocked]" instead of its words
  ([#11148](https://github.com/ReviewStage/vespin/pull/11148))
- Fixed a date chip with seconds in its time drawing as a plain link
  ([#11146](https://github.com/ReviewStage/vespin/pull/11146))
- On a phone, fixed holding a link chip opening two menus at once
  ([#10919](https://github.com/ReviewStage/vespin/pull/10919))
- On an iPad, fixed Back from a person's page landing on Tasks instead of where
  you came from ([#11179](https://github.com/ReviewStage/vespin/pull/11179))
- On a phone, fixed a sent message showing "[Picture 1]" until its picture
  arrived ([#11085](https://github.com/ReviewStage/vespin/pull/11085))
- On a phone, fixed an inline video opening without the system player's
  controls ([#10999](https://github.com/ReviewStage/vespin/pull/10999))
- On a phone, fixed Select mode's title missing from the Inbox bar
  ([#11138](https://github.com/ReviewStage/vespin/pull/11138))
- On a phone, fixed a crash opening a menu whose photo file was gone
  ([#11184](https://github.com/ReviewStage/vespin/pull/11184))

### Misc

- The iOS app now records every session as a fully masked Sentry replay, as
  the Mac and web apps do
  ([#11134](https://github.com/ReviewStage/vespin/pull/11134))

## 0.44.0 — 2026-11-26

### See the pictures your agent's tools looked at

When an agent's own tools read or make a picture, such as a screenshot or a
page of a PDF, the picture now shows in the conversation under that step.

[#11035](https://github.com/ReviewStage/vespin/pull/11035),
[#11031](https://github.com/ReviewStage/vespin/pull/11031),
[#11033](https://github.com/ReviewStage/vespin/pull/11033)

### Improvements

- Tab bars and panel headings now sit on the page's own background
  ([#11131](https://github.com/ReviewStage/vespin/pull/11131))
- The pull request card now matches its tab, with its checks on their own row
  ([#11121](https://github.com/ReviewStage/vespin/pull/11121))
- Your own reactions now stand out in a soft accent tint
  ([#11115](https://github.com/ReviewStage/vespin/pull/11115))
- While you're offline, Vespin now says so once instead of on every page
  ([#11093](https://github.com/ReviewStage/vespin/pull/11093))
- Long-running cloud agents now pick back up faster after a pause
  ([#11108](https://github.com/ReviewStage/vespin/pull/11108),
  [#11141](https://github.com/ReviewStage/vespin/pull/11141))
- Opening tasks and typing in the message box are now quicker
  ([#11058](https://github.com/ReviewStage/vespin/pull/11058),
  [#11050](https://github.com/ReviewStage/vespin/pull/11050),
  [#11055](https://github.com/ReviewStage/vespin/pull/11055),
  [#11045](https://github.com/ReviewStage/vespin/pull/11045),
  [#11037](https://github.com/ReviewStage/vespin/pull/11037))
- The section icon picker now draws its choices larger
  ([#11063](https://github.com/ReviewStage/vespin/pull/11063))
- On a phone, Search now narrows to All, Tasks, Inbox, People, or Automations
  ([#10958](https://github.com/ReviewStage/vespin/pull/10958))
- On a phone, typing in Commands now finds places as "Go to …"
  ([#10954](https://github.com/ReviewStage/vespin/pull/10954))
- On a phone, a pull request now shows reviewers' faces and colored line counts
  ([#10961](https://github.com/ReviewStage/vespin/pull/10961),
  [#11060](https://github.com/ReviewStage/vespin/pull/11060))
- On a phone, a pull request's Description and Conversation now fold
  ([#10957](https://github.com/ReviewStage/vespin/pull/10957))
- On a phone, holding a pull request's ⋯ now offers its GitHub link's actions
  ([#10959](https://github.com/ReviewStage/vespin/pull/10959))
- On a phone, the Inbox now opens at once from what the phone keeps
  ([#10893](https://github.com/ReviewStage/vespin/pull/10893),
  [#11071](https://github.com/ReviewStage/vespin/pull/11071))
- On a phone, a sender's name in a conversation now opens their page
  ([#11039](https://github.com/ReviewStage/vespin/pull/11039))

### Fixes

- Fixed a pull request description's HTML showing as raw text while editing
  ([#11092](https://github.com/ReviewStage/vespin/pull/11092))
- Fixed a step that read several files saying "+N" instead of "+N more"
  ([#11104](https://github.com/ReviewStage/vespin/pull/11104))
- Fixed an agent's conversation that could stop updating after a very large step
  ([#11038](https://github.com/ReviewStage/vespin/pull/11038))
- Fixed a sidebar row changing size while you rename it
  ([#11095](https://github.com/ReviewStage/vespin/pull/11095))
- Fixed a section icon's color picker getting cut off or mishandling Escape
  ([#11021](https://github.com/ReviewStage/vespin/pull/11021),
  [#11068](https://github.com/ReviewStage/vespin/pull/11068))
- Fixed a searchable menu's highlight lingering on its rows
  ([#11082](https://github.com/ReviewStage/vespin/pull/11082))
- Fixed a step's words wrapping under its icon
  ([#11067](https://github.com/ReviewStage/vespin/pull/11067))
- Fixed the phone app stalling for a moment when you came back to it
  ([#11143](https://github.com/ReviewStage/vespin/pull/11143))
- Fixed an Inbox thread on a phone briefly saying it was missing while it opened
  ([#11136](https://github.com/ReviewStage/vespin/pull/11136))
- Fixed the Live Activity's timer not fitting in the Dynamic Island
  ([#11001](https://github.com/ReviewStage/vespin/pull/11001))
- Fixed unsent drafts on a phone staying after you signed out
  ([#11087](https://github.com/ReviewStage/vespin/pull/11087))

## 0.43.0 — 2026-11-25

### Panes, folds, and buttons answer at once

Vespin drops its decorative motion: the sidebar, side panel, folds, and
buttons now open, close, and respond the moment you press them.

[#11024](https://github.com/ReviewStage/vespin/pull/11024),
[#10880](https://github.com/ReviewStage/vespin/pull/10880),
[#10861](https://github.com/ReviewStage/vespin/pull/10861),
[#10855](https://github.com/ReviewStage/vespin/pull/10855)

### Improvements

- On a phone, the Tasks list counts each header and opens its menu on a
  long press ([#10937](https://github.com/ReviewStage/vespin/pull/10937))
- On a phone, Search's Recent now lists agents you opened
  ([#10948](https://github.com/ReviewStage/vespin/pull/10948))
- On a phone, an Inbox thread's message box now stays at the bottom
  ([#10940](https://github.com/ReviewStage/vespin/pull/10940))
- The Automations list can now be ordered by Last updated
  ([#10994](https://github.com/ReviewStage/vespin/pull/10994))
- Vespin comes back to the front once you grant a permission in System
  Settings ([#10985](https://github.com/ReviewStage/vespin/pull/10985))
- The page your browser shows after signing in now matches Vespin's look
  ([#11000](https://github.com/ReviewStage/vespin/pull/11000))
- Agents now write dates and times as date chips
  ([#10998](https://github.com/ReviewStage/vespin/pull/10998))

### Fixes

- Fixed a dragged sidebar row jumping back for a moment after you let go
  ([#10766](https://github.com/ReviewStage/vespin/pull/10766))
- Fixed Forked to and Continued in lines sitting out of line with tool rows
  ([#10982](https://github.com/ReviewStage/vespin/pull/10982))

## 0.42.0 — 2026-11-25

### Improvements

- On a phone, the web app's tab bar adds Automations and Search, and New task
  opens full height
  ([#10928](https://github.com/ReviewStage/vespin/pull/10928),
  [#10941](https://github.com/ReviewStage/vespin/pull/10941),
  [#10929](https://github.com/ReviewStage/vespin/pull/10929),
  [#10942](https://github.com/ReviewStage/vespin/pull/10942),
  [#10933](https://github.com/ReviewStage/vespin/pull/10933))
- Opening a task, New task, and typing in a message box are faster
  ([#10857](https://github.com/ReviewStage/vespin/pull/10857),
  [#10882](https://github.com/ReviewStage/vespin/pull/10882),
  [#10888](https://github.com/ReviewStage/vespin/pull/10888),
  [#10858](https://github.com/ReviewStage/vespin/pull/10858),
  [#10874](https://github.com/ReviewStage/vespin/pull/10874),
  [#10885](https://github.com/ReviewStage/vespin/pull/10885),
  [#10864](https://github.com/ReviewStage/vespin/pull/10864),
  [#10905](https://github.com/ReviewStage/vespin/pull/10905),
  [#10910](https://github.com/ReviewStage/vespin/pull/10910))
- An agent cut off mid-turn now keeps carrying on, shown as one short line
  ([#10800](https://github.com/ReviewStage/vespin/pull/10800),
  [#10791](https://github.com/ReviewStage/vespin/pull/10791))
- Claude and Codex now show one logo each on agents, models, plans, and keys
  ([#10966](https://github.com/ReviewStage/vespin/pull/10966))
- A pull request trigger that hears agents now fires on their pushes too
  ([#10955](https://github.com/ReviewStage/vespin/pull/10955))
- Settings › About puts Open changelog at the head of Updates
  ([#10926](https://github.com/ReviewStage/vespin/pull/10926))
- Settings › Billing reads in plainer words
  ([#10922](https://github.com/ReviewStage/vespin/pull/10922))

## 0.41.1 — 2026-11-24

### Improvements

- The MCP servers row says how many servers are on instead of listing them
  ([#10839](https://github.com/ReviewStage/vespin/pull/10839))

### Fixes

- Fixed merge buttons crowding a narrow pull request header
  ([#10781](https://github.com/ReviewStage/vespin/pull/10781))

## 0.41.0 — 2026-11-24

### One switch for your usage data

Settings › Account's Share usage data now also turns off session replay and
crash reports on that Mac or browser, and setup says what Vespin sends, with
the switch right there. Feature counts and crash reports no longer carry your
name or email.

[#10806](https://github.com/ReviewStage/vespin/pull/10806),
[#10811](https://github.com/ReviewStage/vespin/pull/10811),
[#10808](https://github.com/ReviewStage/vespin/pull/10808),
[#10810](https://github.com/ReviewStage/vespin/pull/10810),
[#10809](https://github.com/ReviewStage/vespin/pull/10809)

### Improvements

- Opening a task and switching between tasks is faster
  ([#10337](https://github.com/ReviewStage/vespin/pull/10337),
  [#10349](https://github.com/ReviewStage/vespin/pull/10349),
  [#10344](https://github.com/ReviewStage/vespin/pull/10344),
  [#10317](https://github.com/ReviewStage/vespin/pull/10317),
  [#10275](https://github.com/ReviewStage/vespin/pull/10275),
  [#10264](https://github.com/ReviewStage/vespin/pull/10264))
- Toasts name the task, agent, or pull request they're about as a chip
  ([#10597](https://github.com/ReviewStage/vespin/pull/10597))
- Order Automations by name, last run, or next run from View options
  ([#10591](https://github.com/ReviewStage/vespin/pull/10591))
- One-time automations that already ran fold under Finished
  ([#10493](https://github.com/ReviewStage/vespin/pull/10493))
- Owners and admins can take over an automation whose creator left
  ([#10248](https://github.com/ReviewStage/vespin/pull/10248),
  [#10242](https://github.com/ReviewStage/vespin/pull/10242),
  [#10266](https://github.com/ReviewStage/vespin/pull/10266))
- A teammate's agent's box says whose agent you're writing to
  ([#10249](https://github.com/ReviewStage/vespin/pull/10249))
- Copy message keeps its pictures when you paste it into a message box
  ([#10762](https://github.com/ReviewStage/vespin/pull/10762))
- Repository admins blocked by a required review get Merge on GitHub
  ([#10671](https://github.com/ReviewStage/vespin/pull/10671))

### Fixes

- Fixed a removed member's agents running on and threads waiting on them
  ([#10243](https://github.com/ReviewStage/vespin/pull/10243),
  [#10241](https://github.com/ReviewStage/vespin/pull/10241),
  [#10245](https://github.com/ReviewStage/vespin/pull/10245))
- Fixed messages sent while an agent's turn was cut off getting lost
  ([#10761](https://github.com/ReviewStage/vespin/pull/10761),
  [#10764](https://github.com/ReviewStage/vespin/pull/10764),
  [#10775](https://github.com/ReviewStage/vespin/pull/10775))
- Fixed agents moving off a Claude Code or Codex plan that still had room
  ([#10825](https://github.com/ReviewStage/vespin/pull/10825),
  [#10826](https://github.com/ReviewStage/vespin/pull/10826))
- Fixed a starter card wiping what you'd typed in New task
  ([#10534](https://github.com/ReviewStage/vespin/pull/10534))
- Fixed a Mac agent asking for a key its Mac's own sign-in covers
  ([#10270](https://github.com/ReviewStage/vespin/pull/10270))
- Fixed a reloaded task page on the web stuck on "Reading the task"
  ([#10526](https://github.com/ReviewStage/vespin/pull/10526))
- Fixed the window flickering at setup when models couldn't load
  ([#10517](https://github.com/ReviewStage/vespin/pull/10517))
- Fixed quick ⌃⌥↑ and ⌃⌥↓ presses moving fewer rows than pressed
  ([#10306](https://github.com/ReviewStage/vespin/pull/10306))
- Fixed diagrams not opening full screen with a mouse
  ([#10497](https://github.com/ReviewStage/vespin/pull/10497))
- Fixed a draft pull request saying "Ready to merge"
  ([#10301](https://github.com/ReviewStage/vespin/pull/10301))
- Fixed "[Picture 1]" typed as words turning into a picture
  ([#10765](https://github.com/ReviewStage/vespin/pull/10765))
- Fixed pictures stuttering as they open on large displays
  ([#10536](https://github.com/ReviewStage/vespin/pull/10536))
- Fixed transcript and settings rows sitting off their neighbors' line
  ([#10760](https://github.com/ReviewStage/vespin/pull/10760),
  [#10758](https://github.com/ReviewStage/vespin/pull/10758),
  [#10646](https://github.com/ReviewStage/vespin/pull/10646),
  [#10615](https://github.com/ReviewStage/vespin/pull/10615))

## 0.40.0 — 2026-11-20

### Vespin in Slack

Add Vespin to your Slack from Settings › Workspace, then @Vespin in a channel
or DM to start an agent. Agents speak for themselves there: they reply in their
thread in a few short messages, hear plain replies without an @mention, react
to what you send, and share files from their work. They can post in any channel
the Vespin bot is in, and DM you unless you turned Slack notifications off.

[#9497](https://github.com/ReviewStage/vespin/pull/9497),
[#9499](https://github.com/ReviewStage/vespin/pull/9499),
[#9500](https://github.com/ReviewStage/vespin/pull/9500),
[#9503](https://github.com/ReviewStage/vespin/pull/9503),
[#9535](https://github.com/ReviewStage/vespin/pull/9535),
[#10030](https://github.com/ReviewStage/vespin/pull/10030),
[#10053](https://github.com/ReviewStage/vespin/pull/10053),
[#10114](https://github.com/ReviewStage/vespin/pull/10114),
[#10176](https://github.com/ReviewStage/vespin/pull/10176),
[#10182](https://github.com/ReviewStage/vespin/pull/10182)

![A mockup of acme's Slack, its #relay-eng thread open: Dana asks Vespin to name the workspace in the invite email, and the agent answers in short messages, shares a picture of the new email, links the pull request with checks passing, then takes Dana's plain reply about the button's color, reacting 👍 and pushing the change, with 👀 and ✅ on her first message](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.40.0/vespin-in-slack.png)

### A Settings page for everything

Each integration and each of the workspace's GitHub, Slack, and Sentry
connections now has a page of its own, and settings rows open, fold, and say
their state in plain words.

[#9994](https://github.com/ReviewStage/vespin/pull/9994),
[#9999](https://github.com/ReviewStage/vespin/pull/9999),
[#10000](https://github.com/ReviewStage/vespin/pull/10000),
[#10002](https://github.com/ReviewStage/vespin/pull/10002),
[#9997](https://github.com/ReviewStage/vespin/pull/9997),
[#9963](https://github.com/ReviewStage/vespin/pull/9963)

### Improvements

- You can turn off the Inbox in Settings › Preferences, and agents answer
  in their reply instead
  ([#9823](https://github.com/ReviewStage/vespin/pull/9823),
  [#9832](https://github.com/ReviewStage/vespin/pull/9832),
  [#9844](https://github.com/ReviewStage/vespin/pull/9844),
  [#9824](https://github.com/ReviewStage/vespin/pull/9824))
- Choose which MCP servers new agents start with in Settings › Agents
  ([#10068](https://github.com/ReviewStage/vespin/pull/10068))
- The Tasks board shows only top-level tasks, with a Show sub-tasks switch
  ([#10190](https://github.com/ReviewStage/vespin/pull/10190))
- Start a new task right in a sidebar section from its +
  ([#9851](https://github.com/ReviewStage/vespin/pull/9851))
- The sidebar's My tasks folds from its heading
  ([#10188](https://github.com/ReviewStage/vespin/pull/10188))
- Switch workspaces with ⌃1 through ⌃9
  ([#9798](https://github.com/ReviewStage/vespin/pull/9798))
- An agent's row says how many of its agents still work, and shows a failure
  ([#10016](https://github.com/ReviewStage/vespin/pull/10016))
- Agents now know your time zone on every turn
  ([#9982](https://github.com/ReviewStage/vespin/pull/9982))
- Refresh a Claude Code or Codex plan's usage from its ⋯ in Settings
  ([#9791](https://github.com/ReviewStage/vespin/pull/9791),
  [#9815](https://github.com/ReviewStage/vespin/pull/9815),
  [#9842](https://github.com/ReviewStage/vespin/pull/9842))
- This Mac's settings mark each permission you allowed with a green check
  ([#10001](https://github.com/ReviewStage/vespin/pull/10001),
  [#9996](https://github.com/ReviewStage/vespin/pull/9996))
- Comments in a description's margin line up with the words they're on
  ([#9979](https://github.com/ReviewStage/vespin/pull/9979))
- A forked agent opens with its brief folded into the Forked from card
  ([#10026](https://github.com/ReviewStage/vespin/pull/10026),
  [#10062](https://github.com/ReviewStage/vespin/pull/10062))
- Agents mark a task Done only once its work is truly finished
  ([#10032](https://github.com/ReviewStage/vespin/pull/10032))
- Calls use a newer voice and keep each speaker's words on their own line
  ([#10175](https://github.com/ReviewStage/vespin/pull/10175),
  [#10189](https://github.com/ReviewStage/vespin/pull/10189))

### Fixes

- Fixed being signed out on every device after a phone woke mid-renewal
  ([#9961](https://github.com/ReviewStage/vespin/pull/9961),
  [#10039](https://github.com/ReviewStage/vespin/pull/10039))
- Fixed My tasks keeping tasks you unassigned yourself from and unfollowed
  ([#10024](https://github.com/ReviewStage/vespin/pull/10024))
- Fixed a thread you replied to staying in the Inbox's Open view
  ([#10070](https://github.com/ReviewStage/vespin/pull/10070))
- Fixed "To you" showing on Inbox rows that are all yours
  ([#10185](https://github.com/ReviewStage/vespin/pull/10185))
- Fixed agents started from Slack being archived after each reply
  ([#10180](https://github.com/ReviewStage/vespin/pull/10180))
- Fixed landscape photos looking squashed in transcripts
  ([#10155](https://github.com/ReviewStage/vespin/pull/10155))
- Fixed a done task's green mark fading on a muted sidebar row
  ([#10098](https://github.com/ReviewStage/vespin/pull/10098),
  [#10105](https://github.com/ReviewStage/vespin/pull/10105))
- Fixed an agent's started agents popping in rather than unrolling
  ([#9826](https://github.com/ReviewStage/vespin/pull/9826),
  [#9822](https://github.com/ReviewStage/vespin/pull/9822))
- Fixed a rename flashing back to the old name while it saves
  ([#9828](https://github.com/ReviewStage/vespin/pull/9828))
- Fixed Add variables and Edit not focusing their first field
  ([#10240](https://github.com/ReviewStage/vespin/pull/10240))
- Fixed Permanently delete's confirm saying a board would be deleted
  ([#10132](https://github.com/ReviewStage/vespin/pull/10132))
- Fixed the video player's scrubber crowding at narrow widths
  ([#9985](https://github.com/ReviewStage/vespin/pull/9985))
- Fixed a task's side panel and banner sitting off the pane bar's height
  ([#9755](https://github.com/ReviewStage/vespin/pull/9755),
  [#9797](https://github.com/ReviewStage/vespin/pull/9797))

### Misc

- Updated the landing page with a live replica of the app and Slack and CLI
  ([#9117](https://github.com/ReviewStage/vespin/pull/9117),
  [#8812](https://github.com/ReviewStage/vespin/pull/8812),
  [#9843](https://github.com/ReviewStage/vespin/pull/9843),
  [#10184](https://github.com/ReviewStage/vespin/pull/10184))
- Added a Move to Vespin guide with a prompt to paste into a task
  ([#10073](https://github.com/ReviewStage/vespin/pull/10073))

## 0.39.0 — 2026-11-17

### Starter tasks

A new workspace's Home now offers starter tasks under the prompt box: press
one to see what an agent can do, with no need to think of a task first.

[#9767](https://github.com/ReviewStage/vespin/pull/9767)

### Improvements

- Lists now load from a local database that saves only what changed
  ([#9760](https://github.com/ReviewStage/vespin/pull/9760),
  [#9759](https://github.com/ReviewStage/vespin/pull/9759),
  [#9761](https://github.com/ReviewStage/vespin/pull/9761))
- An agent another agent started sits nested under it in a task's Agents
  ([#9665](https://github.com/ReviewStage/vespin/pull/9665))
- A task's agents list oldest first and stay put as they work
  ([#9711](https://github.com/ReviewStage/vespin/pull/9711))
- Agents now hear when their pull request merges or closes
  ([#9716](https://github.com/ReviewStage/vespin/pull/9716))
- You can turn off each kind of GitHub event that wakes an agent
  ([#9740](https://github.com/ReviewStage/vespin/pull/9740))
- Escape closes what's open and never leaves the page
  ([#9691](https://github.com/ReviewStage/vespin/pull/9691),
  [#9673](https://github.com/ReviewStage/vespin/pull/9673))
- ‹ is always Back, and Back returns to exactly what you were looking at
  ([#9697](https://github.com/ReviewStage/vespin/pull/9697),
  [#9698](https://github.com/ReviewStage/vespin/pull/9698),
  [#9766](https://github.com/ReviewStage/vespin/pull/9766))
- Calls stay quiet while the agent works, and fold its written replies
  ([#9742](https://github.com/ReviewStage/vespin/pull/9742),
  [#9747](https://github.com/ReviewStage/vespin/pull/9747),
  [#9772](https://github.com/ReviewStage/vespin/pull/9772))
- An agent started by talking gets named as soon as you speak
  ([#9744](https://github.com/ReviewStage/vespin/pull/9744),
  [#9749](https://github.com/ReviewStage/vespin/pull/9749))
- Agents post to your Inbox only when they need you
  ([#9712](https://github.com/ReviewStage/vespin/pull/9712))
- An automation's finished runs now mark their task Done
  ([#9731](https://github.com/ReviewStage/vespin/pull/9731))
- A cleaner automation editor that says why MCP servers are read-only
  ([#9741](https://github.com/ReviewStage/vespin/pull/9741))
- GitHub chips no longer grow a state word after they load
  ([#9701](https://github.com/ReviewStage/vespin/pull/9701))

### Fixes

- Fixed task keys and short links changing look when you edit a description
  ([#9680](https://github.com/ReviewStage/vespin/pull/9680))
- Fixed a stopped subagent showing as failed
  ([#9708](https://github.com/ReviewStage/vespin/pull/9708))
- Fixed a provider's refusal reading as a vague failure
  ([#9709](https://github.com/ReviewStage/vespin/pull/9709))
- Fixed ‹ Automations doing nothing when workspaces fail to load
  ([#9714](https://github.com/ReviewStage/vespin/pull/9714))
- Fixed adding Vespin to Slack when someone else approved it
  ([#9758](https://github.com/ReviewStage/vespin/pull/9758))
- Fixed the sidebar's bottom row sitting out of line with its top
  ([#9756](https://github.com/ReviewStage/vespin/pull/9756))
- Fixed tall sections jumping as they fold open or closed
  ([#9751](https://github.com/ReviewStage/vespin/pull/9751))

## 0.38.0 — 2026-11-16

### Talk to your agents

Voice is out of Experimental: press Talk where Send stands in an empty box to
call your agent and say what you want. Talk in New task starts a new agent on
your first words. It uses your OpenAI API key.

[#9580](https://github.com/ReviewStage/vespin/pull/9580),
[#9689](https://github.com/ReviewStage/vespin/pull/9689),
[#9690](https://github.com/ReviewStage/vespin/pull/9690),
[#9693](https://github.com/ReviewStage/vespin/pull/9693),
[#9696](https://github.com/ReviewStage/vespin/pull/9696)

![A voice's waveform drawn in copper dots across a dark card, swelling and fading like a spoken phrase](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.38.0/talk-to-your-agents.png)

### Improvements

- A task opens as you left it, on the same tab with its side panel
  ([#9661](https://github.com/ReviewStage/vespin/pull/9661),
  [#9678](https://github.com/ReviewStage/vespin/pull/9678))
- A pull request link always opens that pull request, and its tab updates live
  ([#9543](https://github.com/ReviewStage/vespin/pull/9543),
  [#9546](https://github.com/ReviewStage/vespin/pull/9546))
- Admins can add Vespin to Slack from Settings › Workspace › Slack
  ([#9663](https://github.com/ReviewStage/vespin/pull/9663),
  [#9669](https://github.com/ReviewStage/vespin/pull/9669),
  [#9675](https://github.com/ReviewStage/vespin/pull/9675),
  [#9662](https://github.com/ReviewStage/vespin/pull/9662))
- Agents can share sound clips in transcripts, threads, and descriptions
  ([#9547](https://github.com/ReviewStage/vespin/pull/9547))
- Sound clips get a bigger Play button, playback speed, and a fuller viewer
  ([#9594](https://github.com/ReviewStage/vespin/pull/9594))
- Agents now wear a hard hat instead of a robot
  ([#9635](https://github.com/ReviewStage/vespin/pull/9635))
- Sub-tasks indent under their parent in task lists
  ([#9650](https://github.com/ReviewStage/vespin/pull/9650))
- The sidebar's Pinned and Following headings show their icons
  ([#9545](https://github.com/ReviewStage/vespin/pull/9545))
- Inline code you type looks the same as in sent messages
  ([#9638](https://github.com/ReviewStage/vespin/pull/9638))
- Smoother motion when folding sections and when the Inbox changes
  ([#9637](https://github.com/ReviewStage/vespin/pull/9637),
  [#9643](https://github.com/ReviewStage/vespin/pull/9643),
  [#9567](https://github.com/ReviewStage/vespin/pull/9567))
- Agents mark their task Done once its work is finished
  ([#9633](https://github.com/ReviewStage/vespin/pull/9633))
- Agents on your Mac can run commands on that same Mac
  ([#9649](https://github.com/ReviewStage/vespin/pull/9649))
- Automations now start every run, with no daily caps or cooldowns
  ([#9564](https://github.com/ReviewStage/vespin/pull/9564),
  [#9565](https://github.com/ReviewStage/vespin/pull/9565))

### Fixes

- Fixed agents waiting on checks not waking when the checks finished
  ([#9652](https://github.com/ReviewStage/vespin/pull/9652))
- Fixed agents on your Mac failing to show or post their own files
  ([#9660](https://github.com/ReviewStage/vespin/pull/9660))
- Fixed cloud agents' scripts not finding Playwright
  ([#9647](https://github.com/ReviewStage/vespin/pull/9647))
- Fixed sound clips and videos losing their place or speed when expanded
  ([#9548](https://github.com/ReviewStage/vespin/pull/9548),
  [#9549](https://github.com/ReviewStage/vespin/pull/9549),
  [#9676](https://github.com/ReviewStage/vespin/pull/9676),
  [#9686](https://github.com/ReviewStage/vespin/pull/9686))
- Fixed long words running off the edge of quotes in comments
  ([#9606](https://github.com/ReviewStage/vespin/pull/9606))
- Fixed the Working… line jumping as a turn starts
  ([#9622](https://github.com/ReviewStage/vespin/pull/9622))
- Fixed the jump-to-latest button sitting off-center over Send
  ([#9640](https://github.com/ReviewStage/vespin/pull/9640))
- Fixed the sidebar's divider and workspace header looking out of place
  ([#9632](https://github.com/ReviewStage/vespin/pull/9632),
  [#9604](https://github.com/ReviewStage/vespin/pull/9604))

### Misc

- Added groundwork for keeping your data in a local database on your Mac
  ([#9671](https://github.com/ReviewStage/vespin/pull/9671),
  [#9688](https://github.com/ReviewStage/vespin/pull/9688),
  [#9694](https://github.com/ReviewStage/vespin/pull/9694),
  [#9700](https://github.com/ReviewStage/vespin/pull/9700))
- Updated the privacy policy for product-update emails and the local database
  ([#9605](https://github.com/ReviewStage/vespin/pull/9605),
  [#9692](https://github.com/ReviewStage/vespin/pull/9692))

## 0.37.0 — 2026-11-15

### A cursor for each agent

Every agent using an app on your Mac now gets its own cursor. When several are
on screen, each one is labeled with its agent's name.

[#9530](https://github.com/ReviewStage/vespin/pull/9530),
[#9533](https://github.com/ReviewStage/vespin/pull/9533)

![A Relay window on a Mac, its Members page open, with an agent's copper cursor labeled Test invites pressing Send invite, and a Vespin chip below it reading Computer use, Relay always allowed](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.37.0/computer-use.png)

### Improvements

- Cloud environment variables show who last changed them, and their values
  stay hidden until you reveal them
  ([#9212](https://github.com/ReviewStage/vespin/pull/9212))
- Opening an Inbox thread starts its agent, so your reply lands right away
  ([#9520](https://github.com/ReviewStage/vespin/pull/9520),
  [#9526](https://github.com/ReviewStage/vespin/pull/9526))
- Claude Code subagents can now edit files, start their own subagents, and use
  Vespin's tools ([#9512](https://github.com/ReviewStage/vespin/pull/9512))
- Tool searches show what was searched for, and ⌘F finds them
  ([#9514](https://github.com/ReviewStage/vespin/pull/9514),
  [#9524](https://github.com/ReviewStage/vespin/pull/9524))
- The side panel now blends in with the rest of the window
  ([#9527](https://github.com/ReviewStage/vespin/pull/9527))
- To-do updates are grouped with the tool calls around them
  ([#9523](https://github.com/ReviewStage/vespin/pull/9523))
- Picking a category in the @ menu, like `@apps:`, searches inside it
  ([#9536](https://github.com/ReviewStage/vespin/pull/9536))
- Smoother video scrubbing
  ([#9537](https://github.com/ReviewStage/vespin/pull/9537))
- Task descriptions can hold up to 100 pictures and videos
  ([#9521](https://github.com/ReviewStage/vespin/pull/9521))
- Inbox rows show when a thread is waiting on its agent, not on you
  ([#9513](https://github.com/ReviewStage/vespin/pull/9513))

### Fixes

- Fixed Mac commands showing the wrong machine name
  ([#9529](https://github.com/ReviewStage/vespin/pull/9529))
- Fixed broken images in PR descriptions that use `?raw=true` links
  ([#9534](https://github.com/ReviewStage/vespin/pull/9534))
- Fixed blank rows in the Inbox
  ([#9515](https://github.com/ReviewStage/vespin/pull/9515))
- Fixed sub-tasks and section tasks showing or hiding incorrectly in the
  sidebar ([#9538](https://github.com/ReviewStage/vespin/pull/9538))

## 0.36.0 — 2026-11-15

### Cloud sandbox size

Admins can now choose how big cloud agents' sandboxes are, up to 8 vCPUs and
16 GB, in Settings › Cloud environment. If a command runs out of memory, Vespin
offers a one-click upgrade.

[#9481](https://github.com/ReviewStage/vespin/pull/9481),
[#9488](https://github.com/ReviewStage/vespin/pull/9488),
[#9489](https://github.com/ReviewStage/vespin/pull/9489)

![Settings › Cloud environment in acme, its Sandbox section's Size menu open on 2 vCPUs · 4 GB marked Default, 4 vCPUs · 8 GB checked, and 8 vCPUs · 16 GB, over the Size row and the section's caption](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.36.0/cloud-sandbox-size.png)

### Improvements

- A new Update required screen appears when your version is too old, with an
  Open in browser fallback
  ([#9426](https://github.com/ReviewStage/vespin/pull/9426))
- Settings › Machines shows when local agents can't run on this Mac
  ([#9185](https://github.com/ReviewStage/vespin/pull/9185))
- Workspace variable changes reach running cloud agents and new Terminal tabs
  ([#9304](https://github.com/ReviewStage/vespin/pull/9304))
- Agents on your Mac can run commands on your other machines too
  ([#9096](https://github.com/ReviewStage/vespin/pull/9096))
- Agents keep working when a machine blocks a command, instead of stopping to
  ask ([#9191](https://github.com/ReviewStage/vespin/pull/9191))
- Machine names in the transcript are now clickable chips
  ([#9305](https://github.com/ReviewStage/vespin/pull/9305))
- Clearer failed states for tool calls and pull requests
  ([#9289](https://github.com/ReviewStage/vespin/pull/9289))
- Integration calls only show the account when it's ambiguous
  ([#9301](https://github.com/ReviewStage/vespin/pull/9301))
- Typing punctuation after a mention no longer leaves a stray space
  ([#9484](https://github.com/ReviewStage/vespin/pull/9484))
- You can now attach text files up to 3 MB (up from 100 KB)
  ([#9486](https://github.com/ReviewStage/vespin/pull/9486))
- Lower CPU and memory use when saving tasks locally
  ([#9493](https://github.com/ReviewStage/vespin/pull/9493))

### Fixes

- Fixed teammates' messages sometimes showing under the wrong name
  ([#9496](https://github.com/ReviewStage/vespin/pull/9496))
- Fixed setup's team step losing sent invitations
  ([#9501](https://github.com/ReviewStage/vespin/pull/9501))
- Fixed "Stop agents" wording when only one agent is running
  ([#9410](https://github.com/ReviewStage/vespin/pull/9410))
- Fixed a gap in This Mac's row in Settings › Machines
  ([#9509](https://github.com/ReviewStage/vespin/pull/9509))

## 0.35.0 — 2026-11-14

### Following

Following is out of Experimental: follow any task from its Following chip, and
find it in the sidebar's Following group.

[#9160](https://github.com/ReviewStage/vespin/pull/9160),
[#9184](https://github.com/ReviewStage/vespin/pull/9184)

![Usage-based billing, Theo Walsh's task, open on its Overview with its Following chip's popover open: You, with the laptop mark for letting agents use your machines, Theo Walsh marked Assignee, and Dana Moreno, each checked, above Let agents here use my machines switched on; beside it the sidebar's Following group lists Usage-based billing, Rotate webhook signing secrets, and Onboarding checklist above My tasks](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.35.0/following.png)

### Find and jump to any message sent to an agent

Hover the rail down the side of an agent's transcript to see the messages sent
to it, yours and those from teammates, other agents, automations, and GitHub.
Click one to jump to it.

[#9162](https://github.com/ReviewStage/vespin/pull/9162)

![The Add teammate invitations agent's transcript with the rail down its side pointed at: beside it a stack of the messages sent to the agent, Update docs after a merge in front, with Theo Walsh's, Jordan Lee's, and your own above it, and Handle Postmark bounces, your own, and Dana Moreno's GitHub comment below](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.35.0/find-and-jump-to-any-message.png)

### Improvements

- Settings › Machines lists all your machines and lets you pick a default
  ([#9046](https://github.com/ReviewStage/vespin/pull/9046),
  [#9236](https://github.com/ReviewStage/vespin/pull/9236))
- Machine chips open the machine, and person pages list a teammate's machines
  ([#9215](https://github.com/ReviewStage/vespin/pull/9215),
  [#9198](https://github.com/ReviewStage/vespin/pull/9198),
  [#9079](https://github.com/ReviewStage/vespin/pull/9079))
- A machine's hover card shows whether it runs terminal commands
  ([#9192](https://github.com/ReviewStage/vespin/pull/9192))
- Answer an agent's command request from any of your devices
  ([#9259](https://github.com/ReviewStage/vespin/pull/9259),
  [#9269](https://github.com/ReviewStage/vespin/pull/9269),
  [#9291](https://github.com/ReviewStage/vespin/pull/9291))
- Command requests give you five minutes, show a countdown, and let you deny
  with a note ([#9207](https://github.com/ReviewStage/vespin/pull/9207))
- Blocked commands read as not run instead of failed, and the agent carries on
  ([#9194](https://github.com/ReviewStage/vespin/pull/9194))
- Integration calls show the account they ran on to everyone
  ([#9300](https://github.com/ReviewStage/vespin/pull/9300))
- Clearer rows for searches, thread reads, and browser calls
  ([#9294](https://github.com/ReviewStage/vespin/pull/9294),
  [#9287](https://github.com/ReviewStage/vespin/pull/9287))
- Cloud agents show Preparing… while booting, and their sandbox stops once idle
  ([#9196](https://github.com/ReviewStage/vespin/pull/9196),
  [#9099](https://github.com/ReviewStage/vespin/pull/9099),
  [#9115](https://github.com/ReviewStage/vespin/pull/9115),
  [#9125](https://github.com/ReviewStage/vespin/pull/9125))
- Each repository's run actions get their own card in Settings › Cloud
  environment ([#9058](https://github.com/ReviewStage/vespin/pull/9058))
- The ports popover now fits its table
  ([#9278](https://github.com/ReviewStage/vespin/pull/9278),
  [#9284](https://github.com/ReviewStage/vespin/pull/9284))
- Move to workspace explains when no workspace can take a task
  ([#9266](https://github.com/ReviewStage/vespin/pull/9266))
- Recordings agents post now play their sound
  ([#9187](https://github.com/ReviewStage/vespin/pull/9187))
- Much faster on large accounts: older and finished tasks load on demand
  ([#9282](https://github.com/ReviewStage/vespin/pull/9282),
  [#9172](https://github.com/ReviewStage/vespin/pull/9172),
  [#9203](https://github.com/ReviewStage/vespin/pull/9203),
  [#9205](https://github.com/ReviewStage/vespin/pull/9205),
  [#9204](https://github.com/ReviewStage/vespin/pull/9204),
  [#9209](https://github.com/ReviewStage/vespin/pull/9209))

### Fixes

- Fixed tiny, spread-out letters in the Mac app's terminal
  ([#9210](https://github.com/ReviewStage/vespin/pull/9210))
- Fixed a task marked Done overlapping another sidebar row
  ([#9175](https://github.com/ReviewStage/vespin/pull/9175))
- Fixed typing `> ` in New task moving the caret out of the quote
  ([#9183](https://github.com/ReviewStage/vespin/pull/9183))
- Fixed an automation's Prompt card overflowing the transcript
  ([#9290](https://github.com/ReviewStage/vespin/pull/9290))
- Fixed mismatched backgrounds in the side panel
  ([#9189](https://github.com/ReviewStage/vespin/pull/9189),
  [#9118](https://github.com/ReviewStage/vespin/pull/9118))
- Fixed the keyboard covering your reply in a thread on phones
  ([#9285](https://github.com/ReviewStage/vespin/pull/9285))
- Fixed the welcome screen showing when all your tasks are old and finished
  ([#9201](https://github.com/ReviewStage/vespin/pull/9201))

## 0.34.1 — 2026-11-13

### Improvements

- Choose which machine a cloud agent's commands run on, and see where each ran
  ([#9043](https://github.com/ReviewStage/vespin/pull/9043),
  [#9157](https://github.com/ReviewStage/vespin/pull/9157))
- When a command can't run on a machine, Vespin says why and offers others
  ([#9110](https://github.com/ReviewStage/vespin/pull/9110),
  [#9123](https://github.com/ReviewStage/vespin/pull/9123))
- Mention a machine with @ to tell an agent where to work
  ([#9120](https://github.com/ReviewStage/vespin/pull/9120))
- Hover any pull request in the bar above an agent's box to see its card
  ([#9176](https://github.com/ReviewStage/vespin/pull/9176))
- Clearing a saved setup script offers Delete script, with a confirmation
  ([#9074](https://github.com/ReviewStage/vespin/pull/9074),
  [#9078](https://github.com/ReviewStage/vespin/pull/9078))
- Cards, sheets, and tabs get softer shadows and consistent borders
  ([#9081](https://github.com/ReviewStage/vespin/pull/9081),
  [#9083](https://github.com/ReviewStage/vespin/pull/9083),
  [#9111](https://github.com/ReviewStage/vespin/pull/9111))
- Less CPU use on accounts with many pull requests and tasks
  ([#9126](https://github.com/ReviewStage/vespin/pull/9126),
  [#9130](https://github.com/ReviewStage/vespin/pull/9130))

### Fixes

- Fixed local agents failing to start on 0.33.0 and 0.34.0
  ([#9177](https://github.com/ReviewStage/vespin/pull/9177))
- Fixed new tasks showing a placeholder conversation instead of Starting…
  ([#9107](https://github.com/ReviewStage/vespin/pull/9107))
- Fixed the working indicator flickering and restarting its count
  ([#9155](https://github.com/ReviewStage/vespin/pull/9155))
- Fixed a queued message's text staying in the box after sending
  ([#9092](https://github.com/ReviewStage/vespin/pull/9092))
- Fixed a pasted picture's card stuck in the window's corner
  ([#9051](https://github.com/ReviewStage/vespin/pull/9051))
- Fixed spinners flickering over attached files while sending
  ([#9076](https://github.com/ReviewStage/vespin/pull/9076))
- Fixed videos drawing over their rounded corners
  ([#9098](https://github.com/ReviewStage/vespin/pull/9098))
- Fixed the transcript rail lighting up during fast scrolls
  ([#9072](https://github.com/ReviewStage/vespin/pull/9072))
- Fixed a square corner on the open task's card in the sidebar
  ([#9068](https://github.com/ReviewStage/vespin/pull/9068))

### Misc

- Moved moving agents between machines behind Settings › Experimental (Move to
  cloud stays) ([#9104](https://github.com/ReviewStage/vespin/pull/9104))

## 0.34.0 — 2026-11-13

### Run actions

Run each repository's commands, like a dev server or tests, from the Run button,
⌘K, or ⌥⌘R, in the cloud or on your Mac.

[#8962](https://github.com/ReviewStage/vespin/pull/8962)

![The Run button over an agent's tabs reads Dev server, and its menu is open on acme/relay's run actions: Dev server, pnpm dev, marked Default with ⌥⌘R; Members tests, pnpm test src/members; Seed pending invites, pnpm db:seed --invites; Email previews, pnpm email:dev; and Edit run actions…](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.34.0/run-actions.png)

### Automations once, and on merges and releases

Automations can now run once at a set time, or start when a pull request merges
or a release is published.

[#8855](https://github.com/ReviewStage/vespin/pull/8855),
[#8834](https://github.com/ReviewStage/vespin/pull/8834)

### Mention Vespin on GitHub

Mention Vespin in a GitHub comment to start an agent, or to message the one
already on that pull request. Vespin posts the agent's first answer there.

[#8898](https://github.com/ReviewStage/vespin/pull/8898)

![Two GitHub comments: danamoreno, a member, asks the vespin-agent bot to make an expired invite link read “This invite is no longer valid” and offer a new invite, her comment wearing a 👀 reaction; the vespin-agent bot answers that it opened #232 with Ask for a new invite and a passing test, ending in Open in Vespin](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.34.0/mention-vespin-on-github.png)

### Copy and paste pictures and files

Pictures and files copied from a message box now paste as themselves, not as
`[Picture 1]`.

[#8797](https://github.com/ReviewStage/vespin/pull/8797)

### Improvements

- A rail down the transcript marks each message so you can jump to it
  ([#8485](https://github.com/ReviewStage/vespin/pull/8485))
- Automations, the Inbox, and the Browser tab explain themselves on first open
  ([#8875](https://github.com/ReviewStage/vespin/pull/8875),
  [#8881](https://github.com/ReviewStage/vespin/pull/8881),
  [#8886](https://github.com/ReviewStage/vespin/pull/8886))
- Starting agents show each step, from Building… to Ready
  ([#8816](https://github.com/ReviewStage/vespin/pull/8816),
  [#8858](https://github.com/ReviewStage/vespin/pull/8858),
  [#8854](https://github.com/ReviewStage/vespin/pull/8854),
  [#8820](https://github.com/ReviewStage/vespin/pull/8820))
- Open or share a cloud agent's port in one click
  ([#8361](https://github.com/ReviewStage/vespin/pull/8361))
- The Pull request tab renders GitHub alerts and task lists like GitHub does
  ([#8873](https://github.com/ReviewStage/vespin/pull/8873),
  [#8833](https://github.com/ReviewStage/vespin/pull/8833),
  [#8836](https://github.com/ReviewStage/vespin/pull/8836))
- Task hover cards group parents, sub-tasks, and blockers under headings
  ([#8880](https://github.com/ReviewStage/vespin/pull/8880),
  [#8889](https://github.com/ReviewStage/vespin/pull/8889))
- Uploading pictures show progress, and a Retry if they fail
  ([#8779](https://github.com/ReviewStage/vespin/pull/8779))
- Updated colors and shadows across the app
  ([#8819](https://github.com/ReviewStage/vespin/pull/8819),
  [#8851](https://github.com/ReviewStage/vespin/pull/8851))
- Agents started by other agents can post their own Inbox threads
  ([#8671](https://github.com/ReviewStage/vespin/pull/8671))
- Agent wakeups can wait up to almost 7 days
  ([#8829](https://github.com/ReviewStage/vespin/pull/8829))
- Older parts of long transcripts open faster
  ([#8932](https://github.com/ReviewStage/vespin/pull/8932))
- Faster GitHub loading, with less risk of hitting rate limits
  ([#8771](https://github.com/ReviewStage/vespin/pull/8771),
  [#9045](https://github.com/ReviewStage/vespin/pull/9045))

### Fixes

- Fixed actions under a finished turn still showing as running
  ([#8805](https://github.com/ReviewStage/vespin/pull/8805))
- Fixed undelivered messages losing their not delivered mark
  ([#8692](https://github.com/ReviewStage/vespin/pull/8692),
  [#8706](https://github.com/ReviewStage/vespin/pull/8706),
  [#8711](https://github.com/ReviewStage/vespin/pull/8711))
- Fixed queued messages with pictures drawing out of line
  ([#8792](https://github.com/ReviewStage/vespin/pull/8792))
- Fixed Inbox picture viewers showing alt text instead of the caption
  ([#8890](https://github.com/ReviewStage/vespin/pull/8890))
- Fixed lettered sub-items breaking numbered lists
  ([#8744](https://github.com/ReviewStage/vespin/pull/8744),
  [#8753](https://github.com/ReviewStage/vespin/pull/8753),
  [#8760](https://github.com/ReviewStage/vespin/pull/8760))
- Fixed missing padding on code spans that contain a backtick
  ([#8354](https://github.com/ReviewStage/vespin/pull/8354))
- Fixed the sidebar wrongly saying offline, and empty sections while loading
  ([#8801](https://github.com/ReviewStage/vespin/pull/8801))
- Fixed a peeked sidebar closing when you open a menu from it
  ([#8458](https://github.com/ReviewStage/vespin/pull/8458))
- Fixed small layout glitches in the side panel, work sheet, reaction picker,
  focus rings, and choice cards
  ([#8308](https://github.com/ReviewStage/vespin/pull/8308),
  [#8821](https://github.com/ReviewStage/vespin/pull/8821),
  [#8859](https://github.com/ReviewStage/vespin/pull/8859),
  [#8865](https://github.com/ReviewStage/vespin/pull/8865),
  [#8846](https://github.com/ReviewStage/vespin/pull/8846))
- Fixed agents' asks and forms being refused past a handful of items (now 50)
  ([#8300](https://github.com/ReviewStage/vespin/pull/8300))
- Fixed Settings › Integrations failing for accounts with unsupported providers
  ([#8958](https://github.com/ReviewStage/vespin/pull/8958))
- Fixed This Mac's settings being lost when saving failed
  ([#8884](https://github.com/ReviewStage/vespin/pull/8884))
- Fixed several rough edges in setup and sign-in
  ([#8591](https://github.com/ReviewStage/vespin/pull/8591),
  [#8592](https://github.com/ReviewStage/vespin/pull/8592),
  [#8631](https://github.com/ReviewStage/vespin/pull/8631),
  [#8632](https://github.com/ReviewStage/vespin/pull/8632),
  [#8633](https://github.com/ReviewStage/vespin/pull/8633))

### Misc

- Added guides at vespin.dev/guides on cloud agents, parallel agents, and the
  Inbox ([#8772](https://github.com/ReviewStage/vespin/pull/8772),
  [#8773](https://github.com/ReviewStage/vespin/pull/8773),
  [#8774](https://github.com/ReviewStage/vespin/pull/8774),
  [#8777](https://github.com/ReviewStage/vespin/pull/8777),
  [#8847](https://github.com/ReviewStage/vespin/pull/8847))
- Updated coding agents' instructions to half their length
  ([#8716](https://github.com/ReviewStage/vespin/pull/8716))
- Removed archive scripts
  ([#8764](https://github.com/ReviewStage/vespin/pull/8764))

## 0.33.0 — 2026-11-12

### Bring your own machine

Agents can now run on your own Macs and Linux machines, not just in Vespin's
cloud. Set them up in Settings › Machines.
([#8507](https://github.com/ReviewStage/vespin/pull/8507),
[#8345](https://github.com/ReviewStage/vespin/pull/8345),
[#8474](https://github.com/ReviewStage/vespin/pull/8474),
[#8469](https://github.com/ReviewStage/vespin/pull/8469),
[#8498](https://github.com/ReviewStage/vespin/pull/8498),
[#8503](https://github.com/ReviewStage/vespin/pull/8503),
[#8520](https://github.com/ReviewStage/vespin/pull/8520),
[#8511](https://github.com/ReviewStage/vespin/pull/8511),
[#8615](https://github.com/ReviewStage/vespin/pull/8615))

![Settings › Machines lists four machines, each Online: This Mac with Run agents on this Mac switched on, Dean's Mac mini, and the Linux servers acme-build and relay-staging; under them, Add a machine shows the install command to run on a Mac or Linux server](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.33.0/bring-your-own-machine.png)

### Always allowed commands

Always allow now remembers a command pattern like `pnpm test *` across
sessions. Manage the list in Settings › Agents › Always allowed.
([#8525](https://github.com/ReviewStage/vespin/pull/8525),
[#8527](https://github.com/ReviewStage/vespin/pull/8527),
[#8543](https://github.com/ReviewStage/vespin/pull/8543),
[#8662](https://github.com/ReviewStage/vespin/pull/8662),
[#8559](https://github.com/ReviewStage/vespin/pull/8559))

![The Add teammate invitations agent, asked to test an expired invite link, waits for approval to run pnpm test src/members; under the command stand Allow, Always allow pnpm test *, and Deny](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.33.0/always-allowed-commands.png)

### PDFs and HEIC photos

PDFs now open in the file viewer, and agents can read PDFs you paste. HEIC
photos are converted to JPEG automatically.
([#8552](https://github.com/ReviewStage/vespin/pull/8552),
[#8642](https://github.com/ReviewStage/vespin/pull/8642),
[#8528](https://github.com/ReviewStage/vespin/pull/8528),
[#8530](https://github.com/ReviewStage/vespin/pull/8530),
[#8534](https://github.com/ReviewStage/vespin/pull/8534))

![member-roles.pdf open over the window in the file viewer, its pages one under another: the Invitations and Members tables of who may invite, withdraw, resend, and remove, then the start of page 2, Seats and billing](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.33.0/pdfs.png)

### Zoom a page

Zoom pages that agents show with ⌘+, ⌘−, ⌘0, a pinch, or the tab's menu.
([#8471](https://github.com/ReviewStage/vespin/pull/8471),
[#8606](https://github.com/ReviewStage/vespin/pull/8606),
[#8595](https://github.com/ReviewStage/vespin/pull/8595))

![Relay's Invite teammates page in its tab at 125%, the tab's bar reading 125%, and the tab's menu open with Zoom, its minus and plus around 125%, between Open in browser and Reload page](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.33.0/zoom-a-page.png)

### Improvements

- Cloud sandboxes now include every repository connected to the workspace
  ([#8540](https://github.com/ReviewStage/vespin/pull/8540),
  [#8547](https://github.com/ReviewStage/vespin/pull/8547),
  [#8544](https://github.com/ReviewStage/vespin/pull/8544),
  [#8645](https://github.com/ReviewStage/vespin/pull/8645),
  [#8668](https://github.com/ReviewStage/vespin/pull/8668),
  [#8693](https://github.com/ReviewStage/vespin/pull/8693))
- Anyone who can message an agent can edit its queue, which shows who queued
  each message ([#8691](https://github.com/ReviewStage/vespin/pull/8691))
- Pick a new agent's permission mode from its model menu
  ([#8447](https://github.com/ReviewStage/vespin/pull/8447))
- ⌘F in a transcript can skip tool calls and thinking
  ([#8457](https://github.com/ReviewStage/vespin/pull/8457))
- A task's pages show as rows on its Overview, with a menu and selection
  ([#8455](https://github.com/ReviewStage/vespin/pull/8455))
- Click a name in Settings to rename it
  ([#8558](https://github.com/ReviewStage/vespin/pull/8558))
- Clearer Automations list, plus suggested automations to get started
  ([#8620](https://github.com/ReviewStage/vespin/pull/8620),
  [#8674](https://github.com/ReviewStage/vespin/pull/8674),
  [#8626](https://github.com/ReviewStage/vespin/pull/8626),
  [#8505](https://github.com/ReviewStage/vespin/pull/8505))
- GitHub triggers can watch the default branch, whatever it's named
  ([#8656](https://github.com/ReviewStage/vespin/pull/8656))
- Added a Mintlify integration
  ([#8690](https://github.com/ReviewStage/vespin/pull/8690))
- Attached pictures show their file name
  ([#8646](https://github.com/ReviewStage/vespin/pull/8646))
- The setup survey accepts multiple answers per question
  ([#8644](https://github.com/ReviewStage/vespin/pull/8644))
- The web app lists its keyboard shortcuts, with browser-safe alternatives
  ([#8494](https://github.com/ReviewStage/vespin/pull/8494))
- Vespin's MCP server and CLI can edit cloud setup scripts
  ([#8565](https://github.com/ReviewStage/vespin/pull/8565))
- Deleting your account also revokes Vespin's Google and GitHub access
  ([#8517](https://github.com/ReviewStage/vespin/pull/8517),
  [#8522](https://github.com/ReviewStage/vespin/pull/8522))

### Fixes

- Fixed `/` commands missing in some workspaces and in the new-task composer
  ([#8545](https://github.com/ReviewStage/vespin/pull/8545))
- Fixed pasted Vespin links staying plain text
  ([#8542](https://github.com/ReviewStage/vespin/pull/8542))
- Fixed pasted pictures landing late or in the wrong spot
  ([#8508](https://github.com/ReviewStage/vespin/pull/8508),
  [#8490](https://github.com/ReviewStage/vespin/pull/8490))
- Fixed absolute file paths not becoming links
  ([#8484](https://github.com/ReviewStage/vespin/pull/8484),
  [#8489](https://github.com/ReviewStage/vespin/pull/8489))
- Fixed a task's page staying open after it was closed or archived
  ([#8479](https://github.com/ReviewStage/vespin/pull/8479),
  [#8470](https://github.com/ReviewStage/vespin/pull/8470))
- Fixed New task from Settings not opening the composer
  ([#8438](https://github.com/ReviewStage/vespin/pull/8438))
- Fixed inline pages jumping in height
  ([#8333](https://github.com/ReviewStage/vespin/pull/8333))
- Fixed recordings losing their place in the viewer
  ([#8539](https://github.com/ReviewStage/vespin/pull/8539))
- Fixed loading videos and pictures changing shape
  ([#8500](https://github.com/ReviewStage/vespin/pull/8500),
  [#8705](https://github.com/ReviewStage/vespin/pull/8705))
- Fixed scrollbars fading out at a list's edge
  ([#8721](https://github.com/ReviewStage/vespin/pull/8721))
- Fixed a new agent's Starting… timer being inconsistent
  ([#8548](https://github.com/ReviewStage/vespin/pull/8548))
- Fixed queued messages looking shorter than other rows
  ([#8462](https://github.com/ReviewStage/vespin/pull/8462))
- Fixed several Inbox row previews and navigation glitches
  ([#8482](https://github.com/ReviewStage/vespin/pull/8482),
  [#8497](https://github.com/ReviewStage/vespin/pull/8497),
  [#8492](https://github.com/ReviewStage/vespin/pull/8492))
- Fixed a page shared across an Inbox decide's options showing on just one
  ([#8710](https://github.com/ReviewStage/vespin/pull/8710))
- Fixed missing machine status dots
  ([#8526](https://github.com/ReviewStage/vespin/pull/8526),
  [#8502](https://github.com/ReviewStage/vespin/pull/8502))
- Fixed long machine names wrapping
  ([#8726](https://github.com/ReviewStage/vespin/pull/8726))
- Fixed settings search missing Cloud environment
  ([#8440](https://github.com/ReviewStage/vespin/pull/8440))
- Fixed a misaligned usage meter reset time
  ([#8519](https://github.com/ReviewStage/vespin/pull/8519))
- Fixed Codex agents showing the ChatGPT logo
  ([#8594](https://github.com/ReviewStage/vespin/pull/8594))
- Fixed a setup script's last run naming an agent you can't see
  ([#8586](https://github.com/ReviewStage/vespin/pull/8586))
- Fixed While plugged in not explaining it keeps your Mac awake
  ([#8480](https://github.com/ReviewStage/vespin/pull/8480))
- Fixed inconsistent button wording across the app
  ([#8451](https://github.com/ReviewStage/vespin/pull/8451),
  [#8452](https://github.com/ReviewStage/vespin/pull/8452),
  [#8425](https://github.com/ReviewStage/vespin/pull/8425),
  [#8557](https://github.com/ReviewStage/vespin/pull/8557))

### Misc

- Updated agents to read other threads, look at thread pictures, attach PDFs,
  ask before building from a vague goal, and keep servers running
  ([#8477](https://github.com/ReviewStage/vespin/pull/8477),
  [#8521](https://github.com/ReviewStage/vespin/pull/8521),
  [#8524](https://github.com/ReviewStage/vespin/pull/8524),
  [#8534](https://github.com/ReviewStage/vespin/pull/8534),
  [#8488](https://github.com/ReviewStage/vespin/pull/8488),
  [#8536](https://github.com/ReviewStage/vespin/pull/8536))
- Updated Codex to 0.167.1
  ([#8589](https://github.com/ReviewStage/vespin/pull/8589))
- Updated app signing to accept updates from either signing team
  ([#8683](https://github.com/ReviewStage/vespin/pull/8683))
- Updated the landing page design
  ([#8483](https://github.com/ReviewStage/vespin/pull/8483),
  [#8523](https://github.com/ReviewStage/vespin/pull/8523))
- Updated Electron and other dependencies for security fixes
  ([#8619](https://github.com/ReviewStage/vespin/pull/8619),
  [#8590](https://github.com/ReviewStage/vespin/pull/8590))

## 0.32.0 — 2026-11-11

### Permissions and approvals

Choose how an agent's actions are approved from the model menu: Ask for
approval, Approve for me, or Full access. Set the default for new agents in
Settings › Agents.
([#8109](https://github.com/ReviewStage/vespin/pull/8109),
[#8101](https://github.com/ReviewStage/vespin/pull/8101),
[#8121](https://github.com/ReviewStage/vespin/pull/8121),
[#8275](https://github.com/ReviewStage/vespin/pull/8275),
[#8287](https://github.com/ReviewStage/vespin/pull/8287),
[#8281](https://github.com/ReviewStage/vespin/pull/8281),
[#8282](https://github.com/ReviewStage/vespin/pull/8282),
[#8350](https://github.com/ReviewStage/vespin/pull/8350))

![The Add teammate invitations agent, asked to migrate the local database, stops on pnpm drizzle-kit migrate with Waiting for approval, and Allow, Always allow, and Deny under the command; the line beneath reads Waiting on you · 1 approval, and the model chip wears Ask for approval's hand](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.32.0/permissions-and-approvals.png)

### /model, /compact, and /clear

Type `/model` to switch models, `/compact` to free up context, or `/clear` to
start fresh, on Claude Code and Codex alike.
([#8217](https://github.com/ReviewStage/vespin/pull/8217),
[#8225](https://github.com/ReviewStage/vespin/pull/8225))

![A / typed in an agent's message box opens Commands: /model, Change the model; /compact, Summarize to free up context; and /clear, Start a fresh session](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.32.0/slash-commands.png)

### Sounds of your own

New, louder sounds for when an agent finishes or needs you. You can also add
your own in Settings › Preferences.
([#8205](https://github.com/ReviewStage/vespin/pull/8205),
[#8215](https://github.com/ReviewStage/vespin/pull/8215),
[#8228](https://github.com/ReviewStage/vespin/pull/8228))

### Plan usage at a glance

See your 5-hour and weekly plan usage in Settings and the model menu. Messages
blocked by a usage limit send automatically when it resets.
([#7991](https://github.com/ReviewStage/vespin/pull/7991),
[#8099](https://github.com/ReviewStage/vespin/pull/8099),
[#8284](https://github.com/ReviewStage/vespin/pull/8284),
[#8314](https://github.com/ReviewStage/vespin/pull/8314))

![The model chip's menu with Opus 5.5 checked, then Effort, Fast, and Permissions, and at its foot Your Claude plan (Claude Max) with its 5-hour window 38% used, resetting in 2h, and its weekly window 61% used, resetting Monday](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.32.0/plan-usage-at-a-glance.png)

### Agents carry on by themselves

When a turn is cut off by a lost connection, the agent picks up where it left
off once it can.
([#8023](https://github.com/ReviewStage/vespin/pull/8023),
[#8028](https://github.com/ReviewStage/vespin/pull/8028))

### Improvements

- New Resources popover shows Vespin's CPU and memory use
  ([#8311](https://github.com/ReviewStage/vespin/pull/8311))
- The Cloud chip shows sandbox state and size, and flags out-of-memory kills
  ([#8095](https://github.com/ReviewStage/vespin/pull/8095),
  [#8086](https://github.com/ReviewStage/vespin/pull/8086))
- Idle cloud sandboxes sleep after five minutes and are deleted after seven
  days ([#8166](https://github.com/ReviewStage/vespin/pull/8166),
  [#8125](https://github.com/ReviewStage/vespin/pull/8125),
  [#8196](https://github.com/ReviewStage/vespin/pull/8196),
  [#8091](https://github.com/ReviewStage/vespin/pull/8091))
- New agents show their machine starting up, and queue messages meanwhile
  ([#8296](https://github.com/ReviewStage/vespin/pull/8296),
  [#8319](https://github.com/ReviewStage/vespin/pull/8319),
  [#8289](https://github.com/ReviewStage/vespin/pull/8289),
  [#8307](https://github.com/ReviewStage/vespin/pull/8307))
- Cloud setup shows each script's last run, line numbers, and saves with ⌘S
  ([#8208](https://github.com/ReviewStage/vespin/pull/8208),
  [#8188](https://github.com/ReviewStage/vespin/pull/8188),
  [#8178](https://github.com/ReviewStage/vespin/pull/8178))
- Inbox decide options can include pictures, recordings, and pages
  ([#8312](https://github.com/ReviewStage/vespin/pull/8312),
  [#8313](https://github.com/ReviewStage/vespin/pull/8313))
- Add agents and sub-tasks from their section heading on a task
  ([#8207](https://github.com/ReviewStage/vespin/pull/8207),
  [#8316](https://github.com/ReviewStage/vespin/pull/8316))
- Collapsible sections on Home and person pages
  ([#8273](https://github.com/ReviewStage/vespin/pull/8273),
  [#8251](https://github.com/ReviewStage/vespin/pull/8251))
- Sub-tasks can be placed in sidebar sections
  ([#8206](https://github.com/ReviewStage/vespin/pull/8206))
- Recent page tabs keep their state
  ([#8184](https://github.com/ReviewStage/vespin/pull/8184),
  [#8199](https://github.com/ReviewStage/vespin/pull/8199))
- Click a pull request's title to edit it
  ([#8089](https://github.com/ReviewStage/vespin/pull/8089))
- GitHub review replies and summaries use the regular message box
  ([#8096](https://github.com/ReviewStage/vespin/pull/8096),
  [#8298](https://github.com/ReviewStage/vespin/pull/8298))
- `slack`, `email`, and `draft` blocks preview as sent, and copy formatted
  ([#8013](https://github.com/ReviewStage/vespin/pull/8013))
- Pasted pictures appear inline in your message
  ([#8026](https://github.com/ReviewStage/vespin/pull/8026))
- Web links preview on hover
  ([#8025](https://github.com/ReviewStage/vespin/pull/8025))
- An agent's card shows everyone who started it
  ([#8087](https://github.com/ReviewStage/vespin/pull/8087))
- Moving a running agent stops it first
  ([#8220](https://github.com/ReviewStage/vespin/pull/8220))
- Vespin asks before stopping someone else's agents
  ([#8267](https://github.com/ReviewStage/vespin/pull/8267))
- Undo for Got it and Resolve
  ([#8092](https://github.com/ReviewStage/vespin/pull/8092),
  [#8128](https://github.com/ReviewStage/vespin/pull/8128),
  [#8129](https://github.com/ReviewStage/vespin/pull/8129))
- Preferences now has its own settings page
  ([#8197](https://github.com/ReviewStage/vespin/pull/8197),
  [#8156](https://github.com/ReviewStage/vespin/pull/8156))
- Shared ports show what's running on them
  ([#8176](https://github.com/ReviewStage/vespin/pull/8176),
  [#8274](https://github.com/ReviewStage/vespin/pull/8274))
- Shared preview links and the sign-in page show link previews
  ([#8320](https://github.com/ReviewStage/vespin/pull/8320))
- Every agent belongs to a task, and canceling a task archives its agents
  ([#7999](https://github.com/ReviewStage/vespin/pull/7999),
  [#8115](https://github.com/ReviewStage/vespin/pull/8115))
- Agents leave marking a task Done to you unless they're sure
  ([#8114](https://github.com/ReviewStage/vespin/pull/8114),
  [#8276](https://github.com/ReviewStage/vespin/pull/8276))
- New automations archive their finished runs
  ([#8110](https://github.com/ReviewStage/vespin/pull/8110))
- Admins can bypass merge requirements on a pull request
  ([#7912](https://github.com/ReviewStage/vespin/pull/7912))
- Vespin's MCP server and CLI cover far more: workspaces, members, agents,
  tasks, and more
  ([#8038](https://github.com/ReviewStage/vespin/pull/8038),
  [#8040](https://github.com/ReviewStage/vespin/pull/8040),
  [#8048](https://github.com/ReviewStage/vespin/pull/8048),
  [#8051](https://github.com/ReviewStage/vespin/pull/8051),
  [#8052](https://github.com/ReviewStage/vespin/pull/8052),
  [#8057](https://github.com/ReviewStage/vespin/pull/8057),
  [#8058](https://github.com/ReviewStage/vespin/pull/8058),
  [#8059](https://github.com/ReviewStage/vespin/pull/8059),
  [#8071](https://github.com/ReviewStage/vespin/pull/8071),
  [#8084](https://github.com/ReviewStage/vespin/pull/8084),
  [#8100](https://github.com/ReviewStage/vespin/pull/8100),
  [#8104](https://github.com/ReviewStage/vespin/pull/8104),
  [#8106](https://github.com/ReviewStage/vespin/pull/8106),
  [#8108](https://github.com/ReviewStage/vespin/pull/8108),
  [#8133](https://github.com/ReviewStage/vespin/pull/8133))
- Vespin asks you to update when your version is no longer supported
  ([#8330](https://github.com/ReviewStage/vespin/pull/8330),
  [#8331](https://github.com/ReviewStage/vespin/pull/8331),
  [#8335](https://github.com/ReviewStage/vespin/pull/8335))

### Fixes

- Fixed ⌘W closing the window while a dialog was open or text was composing
  ([#8174](https://github.com/ReviewStage/vespin/pull/8174),
  [#8192](https://github.com/ReviewStage/vespin/pull/8192),
  [#8165](https://github.com/ReviewStage/vespin/pull/8165))
- Fixed ⌘S on non-Latin keyboard layouts
  ([#8221](https://github.com/ReviewStage/vespin/pull/8221))
- Fixed wrapped line numbers and stray quotes in code blocks
  ([#8349](https://github.com/ReviewStage/vespin/pull/8349),
  [#8348](https://github.com/ReviewStage/vespin/pull/8348))
- Fixed a failed send losing your message and files
  ([#8131](https://github.com/ReviewStage/vespin/pull/8131))
- Fixed pull request title edits getting lost while saving
  ([#8042](https://github.com/ReviewStage/vespin/pull/8042),
  [#8253](https://github.com/ReviewStage/vespin/pull/8253))
- Fixed an agent's reply collapsing in a finished turn
  ([#8072](https://github.com/ReviewStage/vespin/pull/8072))
- Fixed Stop showing before a turn started
  ([#8260](https://github.com/ReviewStage/vespin/pull/8260))
- Fixed archived agents' pages staying open
  ([#8259](https://github.com/ReviewStage/vespin/pull/8259))
- Fixed several `@` list glitches
  ([#8170](https://github.com/ReviewStage/vespin/pull/8170),
  [#8098](https://github.com/ReviewStage/vespin/pull/8098),
  [#8090](https://github.com/ReviewStage/vespin/pull/8090),
  [#8143](https://github.com/ReviewStage/vespin/pull/8143))
- Fixed ⌘K's This task filter showing with no task open
  ([#8428](https://github.com/ReviewStage/vespin/pull/8428))
- Fixed read notices still counting as unread
  ([#7947](https://github.com/ReviewStage/vespin/pull/7947))
- Fixed links hiding part of their address
  ([#7887](https://github.com/ReviewStage/vespin/pull/7887))
- Fixed Codex dropping a message sent while stopping
  ([#8235](https://github.com/ReviewStage/vespin/pull/8235))
- Fixed an expired Codex sign-in message not matching Integrations
  ([#8200](https://github.com/ReviewStage/vespin/pull/8200))
- Fixed Claude Code turns failing when a session couldn't resume
  ([#7974](https://github.com/ReviewStage/vespin/pull/7974))
- Fixed agents getting odd auto-generated titles
  ([#8169](https://github.com/ReviewStage/vespin/pull/8169))
- Fixed deleted GitHub installations coming back
  ([#8242](https://github.com/ReviewStage/vespin/pull/8242))
- Fixed the web app flashing unstyled while loading
  ([#8213](https://github.com/ReviewStage/vespin/pull/8213))

### Misc

- Updated the Claude Agent SDK and Codex, and agents' wakeups
  ([#8002](https://github.com/ReviewStage/vespin/pull/8002),
  [#8277](https://github.com/ReviewStage/vespin/pull/8277),
  [#8288](https://github.com/ReviewStage/vespin/pull/8288))
- Updated agents to stay out of `~/Music`, and explained macOS access prompts
  ([#7989](https://github.com/ReviewStage/vespin/pull/7989))

## 0.31.0 — 2026-11-09

### Several plans and keys, used in order

Add multiple plans and API keys in Settings › Agents, and drag them into
order. When one hits its limit, Vespin switches to the next automatically.
([#7980](https://github.com/ReviewStage/vespin/pull/7980),
[#8007](https://github.com/ReviewStage/vespin/pull/8007),
[#7945](https://github.com/ReviewStage/vespin/pull/7945),
[#7963](https://github.com/ReviewStage/vespin/pull/7963),
[#8006](https://github.com/ReviewStage/vespin/pull/8006),
[#7990](https://github.com/ReviewStage/vespin/pull/7990),
[#7995](https://github.com/ReviewStage/vespin/pull/7995))

![Settings › Agents, Plans and API keys are used in the order listed: under Claude, Claude Max at its limit until 11:28 PM, Claude Pro with 23% of its 5-hour limit used, the acme team key, and a second API key, each with a drag handle; under Codex, the dean@acme.dev ChatGPT plan with 41% of its weekly limit used and an OpenAI API key](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.31.0/several-plans-and-keys.png)

### Shared previews wake their agent

Opening a shared preview link now wakes a sleeping sandbox and restarts its
dev server. Cloud agents can also share their own ports.
([#8003](https://github.com/ReviewStage/vespin/pull/8003),
[#7931](https://github.com/ReviewStage/vespin/pull/7931),
[#7939](https://github.com/ReviewStage/vespin/pull/7939),
[#7998](https://github.com/ReviewStage/vespin/pull/7998),
[#8049](https://github.com/ReviewStage/vespin/pull/8049))

### More of Vespin from the CLI

The `vespin` CLI can now manage agents, tasks, keys, sections, automations, and
workspaces, and the MCP server reads full transcripts and task files.
([#7916](https://github.com/ReviewStage/vespin/pull/7916),
[#7930](https://github.com/ReviewStage/vespin/pull/7930),
[#7932](https://github.com/ReviewStage/vespin/pull/7932),
[#8031](https://github.com/ReviewStage/vespin/pull/8031),
[#8033](https://github.com/ReviewStage/vespin/pull/8033),
[#8035](https://github.com/ReviewStage/vespin/pull/8035),
[#8062](https://github.com/ReviewStage/vespin/pull/8062),
[#8041](https://github.com/ReviewStage/vespin/pull/8041),
[#8055](https://github.com/ReviewStage/vespin/pull/8055),
[#8043](https://github.com/ReviewStage/vespin/pull/8043),
[#8064](https://github.com/ReviewStage/vespin/pull/8064))

### Improvements

- A bare `@` suggests the task's own agents, threads, pull requests, and pages
  ([#7986](https://github.com/ReviewStage/vespin/pull/7986),
  [#7982](https://github.com/ReviewStage/vespin/pull/7982))
- `@` and `/` work in automation prompts
  ([#7904](https://github.com/ReviewStage/vespin/pull/7904))
- File paths and URLs in an agent's code snippets are clickable
  ([#8022](https://github.com/ReviewStage/vespin/pull/8022))
- `mermaid` diagrams render in replies and Inbox threads
  ([#8010](https://github.com/ReviewStage/vespin/pull/8010))
- If the model refuses a turn, you can continue on another model
  ([#8017](https://github.com/ReviewStage/vespin/pull/8017))
- Forking at a message is faster and more faithful to the original session
  ([#7957](https://github.com/ReviewStage/vespin/pull/7957),
  [#7953](https://github.com/ReviewStage/vespin/pull/7953),
  [#7976](https://github.com/ReviewStage/vespin/pull/7976),
  [#7985](https://github.com/ReviewStage/vespin/pull/7985))
- Select several agents at once to archive or delete them
  ([#7959](https://github.com/ReviewStage/vespin/pull/7959))
- Inbox shortcuts act on the open thread
  ([#7994](https://github.com/ReviewStage/vespin/pull/7994))
- ⌃Tab steps through the same screens as Back
  ([#7954](https://github.com/ReviewStage/vespin/pull/7954))
- Edit cloud setup scripts in place, with syntax highlighting
  ([#7891](https://github.com/ReviewStage/vespin/pull/7891))
- On the web, middle-click opens sidebar items in a new tab
  ([#7889](https://github.com/ReviewStage/vespin/pull/7889))
- Cleaner sidebar: icons are back and My tasks has its own controls
  ([#8065](https://github.com/ReviewStage/vespin/pull/8065))
- A simpler agent composer and New task button
  ([#7970](https://github.com/ReviewStage/vespin/pull/7970),
  [#7987](https://github.com/ReviewStage/vespin/pull/7987))
- Agents can read a teammate agent's whole conversation
  ([#7918](https://github.com/ReviewStage/vespin/pull/7918))
- Agents can keep any number of Inbox threads open
  ([#7956](https://github.com/ReviewStage/vespin/pull/7956))

### Fixes

- Fixed transcripts opening partway up or jumping while scrolling
  ([#7972](https://github.com/ReviewStage/vespin/pull/7972),
  [#8030](https://github.com/ReviewStage/vespin/pull/8030))
- Fixed usage limits showing as a failure or a raw error
  ([#8024](https://github.com/ReviewStage/vespin/pull/8024),
  [#8004](https://github.com/ReviewStage/vespin/pull/8004),
  [#8036](https://github.com/ReviewStage/vespin/pull/8036),
  [#8045](https://github.com/ReviewStage/vespin/pull/8045))
- Fixed agents sitting idle after switching to an API key
  ([#7979](https://github.com/ReviewStage/vespin/pull/7979),
  [#8011](https://github.com/ReviewStage/vespin/pull/8011),
  [#8015](https://github.com/ReviewStage/vespin/pull/8015))
- Fixed Mac agents stalling on certain command output
  ([#7929](https://github.com/ReviewStage/vespin/pull/7929))
- Fixed Codex commands missing workspace environment variables
  ([#7934](https://github.com/ReviewStage/vespin/pull/7934))
- Fixed the `@` list showing no people, or the wrong workspace's
  ([#7900](https://github.com/ReviewStage/vespin/pull/7900))
- Fixed chips breaking across lines
  ([#7906](https://github.com/ReviewStage/vespin/pull/7906),
  [#7952](https://github.com/ReviewStage/vespin/pull/7952))
- Fixed a stray separator in the Pull request tab
  ([#7958](https://github.com/ReviewStage/vespin/pull/7958))

### Misc

- Updated agents' instructions on marking tasks Done, Codex workers, memory,
  and `run_on_mac` ([#7933](https://github.com/ReviewStage/vespin/pull/7933))
- Updated `PRIVACY.md` on what a Mac agent's launch sends
  ([#7946](https://github.com/ReviewStage/vespin/pull/7946))

## 0.30.0 — 2026-11-09

### Open pull requests on GitHub

Choose to open pull requests on GitHub instead of in Vespin, in Settings ›
Account › Links. The Pull request tab also has an Open on GitHub button.
([#7913](https://github.com/ReviewStage/vespin/pull/7913),
[#7909](https://github.com/ReviewStage/vespin/pull/7909))

### Share an agent's port from the web and the CLI

Share an agent's port from the web app or with `vespin agent share`. Shared
links only open for signed-in members who can see the agent.
([#7927](https://github.com/ReviewStage/vespin/pull/7927),
[#7921](https://github.com/ReviewStage/vespin/pull/7921),
[#7920](https://github.com/ReviewStage/vespin/pull/7920))

### Connect agents and GitHub in place

Connect, replace, or disconnect plans, API keys, and GitHub repositories right
from setup and Settings.
([#7915](https://github.com/ReviewStage/vespin/pull/7915),
[#7910](https://github.com/ReviewStage/vespin/pull/7910),
[#7890](https://github.com/ReviewStage/vespin/pull/7890))

### Improvements

- When a plan hits its limit, turns run on your saved API key instead
  ([#7928](https://github.com/ReviewStage/vespin/pull/7928),
  [#7926](https://github.com/ReviewStage/vespin/pull/7926),
  [#7922](https://github.com/ReviewStage/vespin/pull/7922))
- Every agent row has the same menu, and History dims archived agents
  ([#7917](https://github.com/ReviewStage/vespin/pull/7917))
- Archived agents show a simple Unarchive option
  ([#7886](https://github.com/ReviewStage/vespin/pull/7886))
- Automations named by agents are clickable
  ([#7898](https://github.com/ReviewStage/vespin/pull/7898))
- On a phone, blocked merges show why, including missing reviews
  ([#7907](https://github.com/ReviewStage/vespin/pull/7907))
- Settings rows fit better on a phone
  ([#7824](https://github.com/ReviewStage/vespin/pull/7824))
- Bigger tap targets for group headings on touch screens
  ([#7884](https://github.com/ReviewStage/vespin/pull/7884))
- Sign-in's Cancel no longer shifts the card
  ([#7723](https://github.com/ReviewStage/vespin/pull/7723))
- A simpler team step in setup
  ([#7724](https://github.com/ReviewStage/vespin/pull/7724))
- The sidebar's view menu reads Show completed sub-tasks, matching Tasks
  ([#7883](https://github.com/ReviewStage/vespin/pull/7883))
- The sidebar groups tasks by repository or not at all
  ([#7899](https://github.com/ReviewStage/vespin/pull/7899))

### Fixes

- Fixed transcripts sometimes opening above the newest message
  ([#7908](https://github.com/ReviewStage/vespin/pull/7908))
- Fixed dragging a sidebar row dragging the rows below it
  ([#7894](https://github.com/ReviewStage/vespin/pull/7894))
- Fixed empty icon space in menus without icons
  ([#7902](https://github.com/ReviewStage/vespin/pull/7902))

### Misc

- Updated cloud sandboxes to stop three minutes after last use
  ([#7914](https://github.com/ReviewStage/vespin/pull/7914))
- Updated session replay to mask tabs, panes, dialogs, and Settings instead of
  blanking them ([#7903](https://github.com/ReviewStage/vespin/pull/7903))

## 0.29.0 — 2026-11-09

### The sidebar, redesigned

The sidebar now opens with the workspace switcher and New task, with Search,
Home, Inbox, Tasks, and Automations below. My tasks picks whose tasks show,
grouped by repository, by progress, or not at all.

[#7796](https://github.com/ReviewStage/vespin/pull/7796),
[#7797](https://github.com/ReviewStage/vespin/pull/7797),
[#7798](https://github.com/ReviewStage/vespin/pull/7798),
[#7804](https://github.com/ReviewStage/vespin/pull/7804),
[#7806](https://github.com/ReviewStage/vespin/pull/7806),
[#7801](https://github.com/ReviewStage/vespin/pull/7801),
[#7795](https://github.com/ReviewStage/vespin/pull/7795)

### Each agent keeps its own side panel

Each agent on a task now has its own side panel with its pull request, Terminal,
Browser, and files. Coming back to an agent returns you to the tab you left.

[#7441](https://github.com/ReviewStage/vespin/pull/7441),
[#7445](https://github.com/ReviewStage/vespin/pull/7445),
[#7446](https://github.com/ReviewStage/vespin/pull/7446),
[#7451](https://github.com/ReviewStage/vespin/pull/7451),
[#7472](https://github.com/ReviewStage/vespin/pull/7472),
[#7688](https://github.com/ReviewStage/vespin/pull/7688),
[#7690](https://github.com/ReviewStage/vespin/pull/7690),
[#7698](https://github.com/ReviewStage/vespin/pull/7698)

### Sounds when an agent needs you

Vespin can play a sound when an agent finishes or asks you something, and
optionally show a notification. Pick from fourteen sounds in Settings › Account
› Sounds.

[#7537](https://github.com/ReviewStage/vespin/pull/7537),
[#7539](https://github.com/ReviewStage/vespin/pull/7539),
[#7541](https://github.com/ReviewStage/vespin/pull/7541),
[#7542](https://github.com/ReviewStage/vespin/pull/7542)

![Settings › Account › Sounds with Play a sound set to Always, Marimba chosen as the sound, and Show a notification switched on; the Sound picker is open on its list of sounds, Chime, Ping, Marimba (checked), Pop, Bell, Glass, Droplet, and Soft, with more below.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.29.0/sounds-when-an-agent-needs-you.png)

### Share a cloud agent's port

Open a cloud agent's ports on your Mac, or share them with a public link that
lasts while its sandbox runs. Forwarding to localhost is off until you turn it
on.

[#7473](https://github.com/ReviewStage/vespin/pull/7473),
[#7474](https://github.com/ReviewStage/vespin/pull/7474),
[#7577](https://github.com/ReviewStage/vespin/pull/7577),
[#7677](https://github.com/ReviewStage/vespin/pull/7677),
[#7715](https://github.com/ReviewStage/vespin/pull/7715),
[#7717](https://github.com/ReviewStage/vespin/pull/7717),
[#7720](https://github.com/ReviewStage/vespin/pull/7720),
[#7726](https://github.com/ReviewStage/vespin/pull/7726),
[#7727](https://github.com/ReviewStage/vespin/pull/7727),
[#7732](https://github.com/ReviewStage/vespin/pull/7732),
[#7676](https://github.com/ReviewStage/vespin/pull/7676),
[#7704](https://github.com/ReviewStage/vespin/pull/7704)

![The Add teammate invitations agent has started relay's dev server on port 3000 and the invite email's preview on port 3001; its box's plug menu shows Forward to localhost switched on with localhost:3000 and localhost:3001, and localhost:3000's own menu, shared by a public link, offers Open, Open link, Copy link, and Stop sharing.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.29.0/share-a-cloud-agents-port.png)

### Set up cloud agents' sandboxes

Add workspace environment variables, an install script, and per-repository setup
scripts in Settings. New cloud agents run them before they start working.

[#7406](https://github.com/ReviewStage/vespin/pull/7406),
[#7415](https://github.com/ReviewStage/vespin/pull/7415),
[#7427](https://github.com/ReviewStage/vespin/pull/7427),
[#7692](https://github.com/ReviewStage/vespin/pull/7692),
[#7710](https://github.com/ReviewStage/vespin/pull/7710),
[#7725](https://github.com/ReviewStage/vespin/pull/7725)

![Settings › Cloud setup in the acme workspace: an install script that installs the Postgres client, redis-tools, the Stripe CLI, and pnpm, and setup scripts that install each repository's dependencies and start its database, then migrate acme/ledger and load its Stripe fixtures, and migrate and seed acme/relay.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.29.0/set-up-cloud-agents-sandboxes.png)

### Delete a workspace

Owners can now delete a team workspace and everything in it from Settings ›
Workspace.

[#7438](https://github.com/ReviewStage/vespin/pull/7438),
[#7786](https://github.com/ReviewStage/vespin/pull/7786),
[#7788](https://github.com/ReviewStage/vespin/pull/7788),
[#7789](https://github.com/ReviewStage/vespin/pull/7789),
[#7803](https://github.com/ReviewStage/vespin/pull/7803),
[#7805](https://github.com/ReviewStage/vespin/pull/7805)

### Improvements

- Deleting your account deletes workspaces only you are in and hands shared ones
  you own to another admin or member
  ([#6960](https://github.com/ReviewStage/vespin/pull/6960),
  [#6963](https://github.com/ReviewStage/vespin/pull/6963),
  [#7457](https://github.com/ReviewStage/vespin/pull/7457),
  [#7748](https://github.com/ReviewStage/vespin/pull/7748),
  [#7764](https://github.com/ReviewStage/vespin/pull/7764),
  [#7780](https://github.com/ReviewStage/vespin/pull/7780),
  [#7783](https://github.com/ReviewStage/vespin/pull/7783),
  [#7785](https://github.com/ReviewStage/vespin/pull/7785),
  [#7802](https://github.com/ReviewStage/vespin/pull/7802),
  [#7810](https://github.com/ReviewStage/vespin/pull/7810))
- Members who leave a workspace stay on their tasks, grayed out
  ([#7807](https://github.com/ReviewStage/vespin/pull/7807))
- ⌘Z and ⇧⌘Z now undo anything a toast offers to undo
  ([#7745](https://github.com/ReviewStage/vespin/pull/7745),
  [#7752](https://github.com/ReviewStage/vespin/pull/7752),
  [#7753](https://github.com/ReviewStage/vespin/pull/7753),
  [#7754](https://github.com/ReviewStage/vespin/pull/7754),
  [#7755](https://github.com/ReviewStage/vespin/pull/7755),
  [#7756](https://github.com/ReviewStage/vespin/pull/7756),
  [#7781](https://github.com/ReviewStage/vespin/pull/7781))
- Task and agent rows look the same everywhere, with finished tasks muted
  ([#7782](https://github.com/ReviewStage/vespin/pull/7782),
  [#7816](https://github.com/ReviewStage/vespin/pull/7816))
- Agents with several pull requests show them all, and the task stays open until
  they close
  ([#7813](https://github.com/ReviewStage/vespin/pull/7813),
  [#7767](https://github.com/ReviewStage/vespin/pull/7767))
- Replying to an agent's question without picking an option hands the turn back
  to the agent ([#7794](https://github.com/ReviewStage/vespin/pull/7794))
- Cleaner Pull request tab header
  ([#7740](https://github.com/ReviewStage/vespin/pull/7740),
  [#7811](https://github.com/ReviewStage/vespin/pull/7811))
- The Pull request tab's view picker fits narrow side panels
  ([#7694](https://github.com/ReviewStage/vespin/pull/7694))
- GitHub comments in a transcript look like they do on GitHub, tables and
  pictures included
  ([#7532](https://github.com/ReviewStage/vespin/pull/7532),
  [#7682](https://github.com/ReviewStage/vespin/pull/7682),
  [#7759](https://github.com/ReviewStage/vespin/pull/7759))
- Inbox search, Mark all read, and View options now sit in one row
  ([#7799](https://github.com/ReviewStage/vespin/pull/7799))
- Clicking an agent in an Inbox thread opens it in its own tab
  ([#7681](https://github.com/ReviewStage/vespin/pull/7681))
- Archived agents open read-only, and History shows closed and archived agents
  ([#7340](https://github.com/ReviewStage/vespin/pull/7340),
  [#7463](https://github.com/ReviewStage/vespin/pull/7463))
- Automation runs open on their task, under ⚡ Automations
  ([#7703](https://github.com/ReviewStage/vespin/pull/7703),
  [#7678](https://github.com/ReviewStage/vespin/pull/7678))
- Right-click a task's name in the topbar for its menu
  ([#7538](https://github.com/ReviewStage/vespin/pull/7538))
- Rename tasks, agents, and tabs in place
  ([#7673](https://github.com/ReviewStage/vespin/pull/7673))
- Change a section's icon and its color from its menu
  ([#7672](https://github.com/ReviewStage/vespin/pull/7672))
- Removed the sidebar's "N more in Done, Canceled" line
  ([#7679](https://github.com/ReviewStage/vespin/pull/7679),
  [#7686](https://github.com/ReviewStage/vespin/pull/7686))
- Unsent page comments are kept as drafts, and hovering a pin shows the full
  comment
  ([#7791](https://github.com/ReviewStage/vespin/pull/7791),
  [#7774](https://github.com/ReviewStage/vespin/pull/7774))
- Cloud agents start and reply faster
  ([#7490](https://github.com/ReviewStage/vespin/pull/7490),
  [#7564](https://github.com/ReviewStage/vespin/pull/7564),
  [#7568](https://github.com/ReviewStage/vespin/pull/7568),
  [#7695](https://github.com/ReviewStage/vespin/pull/7695),
  [#7696](https://github.com/ReviewStage/vespin/pull/7696),
  [#7702](https://github.com/ReviewStage/vespin/pull/7702),
  [#7705](https://github.com/ReviewStage/vespin/pull/7705),
  [#7706](https://github.com/ReviewStage/vespin/pull/7706))
- Cloud agents stay warm while on screen, so their Local tab is ready right away
  ([#7479](https://github.com/ReviewStage/vespin/pull/7479),
  [#7484](https://github.com/ReviewStage/vespin/pull/7484),
  [#7768](https://github.com/ReviewStage/vespin/pull/7768))
- Terminal and Browser tabs connect as soon as the sandbox is up
  ([#7369](https://github.com/ReviewStage/vespin/pull/7369),
  [#7448](https://github.com/ReviewStage/vespin/pull/7448),
  [#7495](https://github.com/ReviewStage/vespin/pull/7495))
- Clearer Starting…, Stopping…, and failed states for agents
  ([#7549](https://github.com/ReviewStage/vespin/pull/7549),
  [#7551](https://github.com/ReviewStage/vespin/pull/7551),
  [#7556](https://github.com/ReviewStage/vespin/pull/7556),
  [#7557](https://github.com/ReviewStage/vespin/pull/7557),
  [#7561](https://github.com/ReviewStage/vespin/pull/7561),
  [#7569](https://github.com/ReviewStage/vespin/pull/7569),
  [#7574](https://github.com/ReviewStage/vespin/pull/7574),
  [#7721](https://github.com/ReviewStage/vespin/pull/7721))
- Queued messages send as soon as the agent's turn ends, even after a stop or
  failure
  ([#7475](https://github.com/ReviewStage/vespin/pull/7475),
  [#7481](https://github.com/ReviewStage/vespin/pull/7481))
- Cloud agents can run Docker and `sudo`
  ([#7488](https://github.com/ReviewStage/vespin/pull/7488))
- A cloud agent's Runs on card shows whose Mac `run_on_mac` uses and if it's
  online ([#7347](https://github.com/ReviewStage/vespin/pull/7347))
- The Run on this Mac? prompt shows the command with Copy and leads with Always
  allow ([#7527](https://github.com/ReviewStage/vespin/pull/7527))
- A toast with Restart tells you when an update is downloaded
  ([#7482](https://github.com/ReviewStage/vespin/pull/7482),
  [#7515](https://github.com/ReviewStage/vespin/pull/7515))
- Vespin suggests checking your connection when a request gets no answer
  ([#7518](https://github.com/ReviewStage/vespin/pull/7518),
  [#7519](https://github.com/ReviewStage/vespin/pull/7519),
  [#7522](https://github.com/ReviewStage/vespin/pull/7522))
- Setup asks three optional questions about how you found Vespin
  ([#7674](https://github.com/ReviewStage/vespin/pull/7674))
- Invite explains what the Member and Admin roles can do
  ([#7714](https://github.com/ReviewStage/vespin/pull/7714))
- Simpler Inbox hover cards and expired-integration toasts
  ([#7534](https://github.com/ReviewStage/vespin/pull/7534),
  [#7716](https://github.com/ReviewStage/vespin/pull/7716))
- Connecting a ChatGPT plan no longer shows a notice to dismiss
  ([#7744](https://github.com/ReviewStage/vespin/pull/7744))
- Mention chips wrap with the text around them and fade instead of truncating
  ([#7817](https://github.com/ReviewStage/vespin/pull/7817))

### Fixes

- Fixed terminals, tabs, drafts, and toasts from one account showing to the next
  account to sign in
  ([#7434](https://github.com/ReviewStage/vespin/pull/7434),
  [#7444](https://github.com/ReviewStage/vespin/pull/7444),
  [#7450](https://github.com/ReviewStage/vespin/pull/7450),
  [#7453](https://github.com/ReviewStage/vespin/pull/7453))
- Fixed messages to a cloud agent sometimes never starting a turn
  ([#7544](https://github.com/ReviewStage/vespin/pull/7544),
  [#7547](https://github.com/ReviewStage/vespin/pull/7547),
  [#7587](https://github.com/ReviewStage/vespin/pull/7587),
  [#7590](https://github.com/ReviewStage/vespin/pull/7590))
- Fixed cloud agents failing during long, silent commands
  ([#7792](https://github.com/ReviewStage/vespin/pull/7792),
  [#7769](https://github.com/ReviewStage/vespin/pull/7769))
- Fixed agents with a hung CLI showing as working forever
  ([#7548](https://github.com/ReviewStage/vespin/pull/7548))
- Fixed cloud agents resuming with part of their conversation missing
  ([#7563](https://github.com/ReviewStage/vespin/pull/7563),
  [#7571](https://github.com/ReviewStage/vespin/pull/7571))
- Fixed agents idle for over a week failing to start
  ([#7712](https://github.com/ReviewStage/vespin/pull/7712))
- Fixed Try again sending "Try again" instead of your first message
  ([#7439](https://github.com/ReviewStage/vespin/pull/7439))
- Fixed Stop missing on agents that were still starting
  ([#7543](https://github.com/ReviewStage/vespin/pull/7543))
- Fixed the Mac mirror of a cloud agent losing files
  ([#7507](https://github.com/ReviewStage/vespin/pull/7507),
  [#7511](https://github.com/ReviewStage/vespin/pull/7511),
  [#7512](https://github.com/ReviewStage/vespin/pull/7512),
  [#7513](https://github.com/ReviewStage/vespin/pull/7513))
- Fixed a Local terminal going quiet after Retry
  ([#7477](https://github.com/ReviewStage/vespin/pull/7477))
- Fixed Browser and Terminal tabs timing out while the agent image was prepared
  ([#7449](https://github.com/ReviewStage/vespin/pull/7449))
- Fixed sub-tasks of finished tasks showing or hiding incorrectly in the sidebar
  ([#7718](https://github.com/ReviewStage/vespin/pull/7718),
  [#7777](https://github.com/ReviewStage/vespin/pull/7777),
  [#7818](https://github.com/ReviewStage/vespin/pull/7818))
- Fixed empty sections on the Tasks page
  ([#7733](https://github.com/ReviewStage/vespin/pull/7733))
- Fixed Choose a repository and Change repository not working
  ([#7815](https://github.com/ReviewStage/vespin/pull/7815))
- Fixed ⇧⌘T discarding unsaved work and reopening tabs already open
  ([#7416](https://github.com/ReviewStage/vespin/pull/7416))
- Fixed a related task's pull request opening in the wrong agent's tab
  ([#7408](https://github.com/ReviewStage/vespin/pull/7408))
- Fixed the Inbox reply box scrolling out of view after replying
  ([#7750](https://github.com/ReviewStage/vespin/pull/7750),
  [#7739](https://github.com/ReviewStage/vespin/pull/7739))
- Fixed the Reply button jumping away from selected text while scrolling
  ([#7730](https://github.com/ReviewStage/vespin/pull/7730))
- Fixed threads you resolved later saying "Someone resolved"
  ([#7743](https://github.com/ReviewStage/vespin/pull/7743))
- Fixed a stray "The inbox could not be read." under loaded threads
  ([#7412](https://github.com/ReviewStage/vespin/pull/7412))
- Fixed stale Inbox rows drawing over current ones
  ([#7555](https://github.com/ReviewStage/vespin/pull/7555))
- Fixed a second composer appearing on Home after a refused start
  ([#7689](https://github.com/ReviewStage/vespin/pull/7689))
- Fixed messages flashing as empty bubbles after a reload
  ([#7529](https://github.com/ReviewStage/vespin/pull/7529))
- Fixed blank lines disappearing from pull request descriptions
  ([#7485](https://github.com/ReviewStage/vespin/pull/7485))
- Fixed the Pull request tab showing an error in every section
  ([#7520](https://github.com/ReviewStage/vespin/pull/7520))
- Fixed layout glitches in the Pull request tab
  ([#7814](https://github.com/ReviewStage/vespin/pull/7814),
  [#7525](https://github.com/ReviewStage/vespin/pull/7525))
- Fixed highlighted rows in menus scrolling out of view
  ([#7737](https://github.com/ReviewStage/vespin/pull/7737))
- Fixed the MCP menu's search ignoring typing when reopened
  ([#7466](https://github.com/ReviewStage/vespin/pull/7466))
- Fixed icon sizes and alignment in terminal rows, mention pills, and the title
  bar
  ([#7429](https://github.com/ReviewStage/vespin/pull/7429),
  [#7761](https://github.com/ReviewStage/vespin/pull/7761),
  [#7728](https://github.com/ReviewStage/vespin/pull/7728),
  [#7736](https://github.com/ReviewStage/vespin/pull/7736))
- Fixed task names cut short in hover cards and side panel tabs
  ([#7809](https://github.com/ReviewStage/vespin/pull/7809),
  [#7808](https://github.com/ReviewStage/vespin/pull/7808))
- Fixed a terminal tab's status bar cutting off its text
  ([#7693](https://github.com/ReviewStage/vespin/pull/7693))
- Fixed an invalid pasted key saying "Try again"
  ([#7683](https://github.com/ReviewStage/vespin/pull/7683))
- Fixed losing an unsaved automation edit when reopening it from ⌘K
  ([#7582](https://github.com/ReviewStage/vespin/pull/7582))
- Fixed slow links opening over the page you'd moved on to
  ([#7506](https://github.com/ReviewStage/vespin/pull/7506))

### Misc

- Updated cloud agents to boot from a daily-refreshed copy of their repository
  with dependencies installed
  ([#7447](https://github.com/ReviewStage/vespin/pull/7447),
  [#7580](https://github.com/ReviewStage/vespin/pull/7580),
  [#7675](https://github.com/ReviewStage/vespin/pull/7675),
  [#7700](https://github.com/ReviewStage/vespin/pull/7700),
  [#7713](https://github.com/ReviewStage/vespin/pull/7713))
- Updated cloud sandboxes to stop five minutes after last use
  ([#7576](https://github.com/ReviewStage/vespin/pull/7576),
  [#7578](https://github.com/ReviewStage/vespin/pull/7578),
  [#7562](https://github.com/ReviewStage/vespin/pull/7562))
- Updated deleting a task or agent to delete its transcripts right away
  ([#7468](https://github.com/ReviewStage/vespin/pull/7468))
- Updated the landing page with a darker look
  ([#7398](https://github.com/ReviewStage/vespin/pull/7398),
  [#7535](https://github.com/ReviewStage/vespin/pull/7535),
  [#7680](https://github.com/ReviewStage/vespin/pull/7680))

## 0.28.0 — 2026-11-06

### Cloud agents on your Mac

A cloud agent's files now mirror to your Mac, so you can open local shells in
them. Its ports forward to your localhost while its tab is open.

[#7031](https://github.com/ReviewStage/vespin/pull/7031),
[#7035](https://github.com/ReviewStage/vespin/pull/7035),
[#7060](https://github.com/ReviewStage/vespin/pull/7060),
[#7226](https://github.com/ReviewStage/vespin/pull/7226),
[#7225](https://github.com/ReviewStage/vespin/pull/7225),
[#7049](https://github.com/ReviewStage/vespin/pull/7049),
[#7062](https://github.com/ReviewStage/vespin/pull/7062),
[#7065](https://github.com/ReviewStage/vespin/pull/7065),
[#7216](https://github.com/ReviewStage/vespin/pull/7216),
[#7292](https://github.com/ReviewStage/vespin/pull/7292)

![Vespin's window on the Add teammate invitations agent, which ran in the cloud and says relay's dev server is up on port 3000; its box's plug menu shows Forward to localhost switched on with localhost:3000, and the side panel's Local 1 terminal is a shell on the Mac in the agent's mirror, its curl of localhost:3000/invites listing three pending invites.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.28.0/cloud-agents-on-your-mac.png)

### Review a page in one message

Batch your comments on a page into a review and send them to the agent as one
message.

[#7030](https://github.com/ReviewStage/vespin/pull/7030),
[#7261](https://github.com/ReviewStage/vespin/pull/7261),
[#7265](https://github.com/ReviewStage/vespin/pull/7265),
[#7307](https://github.com/ReviewStage/vespin/pull/7307)

![Relay's Invite teammates page with three of Dean's comments pinned on it, and the Finish your review panel listing them as pending above a summary box, Discard, Cancel, and Send review.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.28.0/review-a-page-in-one-message.png)

### The Vespin CLI

The `vespin` command lets you work with tasks, agents, and the Inbox from your
terminal, and installs Vespin's MCP server into your coding agents. Install it
from Settings › Vespin CLI.

[#6959](https://github.com/ReviewStage/vespin/pull/6959),
[#6962](https://github.com/ReviewStage/vespin/pull/6962),
[#6965](https://github.com/ReviewStage/vespin/pull/6965),
[#6966](https://github.com/ReviewStage/vespin/pull/6966),
[#6983](https://github.com/ReviewStage/vespin/pull/6983),
[#7168](https://github.com/ReviewStage/vespin/pull/7168)

![vespin cli in light monospace, its cli in copper, on Vespin's graphite, with the landing page's gray square dots gathering softly in the top-left and bottom-right corners.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.28.0/the-vespin-cli.png)

### Several repositories

Cloud agents can now work across several repositories at once. Pick them
together in New task's repository chip.

[#7117](https://github.com/ReviewStage/vespin/pull/7117)

![New task's repository chip reading relay, web, its menu open over the composer with relay ticked as Primary and web ticked beside it.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.28.0/several-repositories.png)

### Improvements

- One orange count of what needs you, matching across the Inbox, Home, ⌘K, and
  the Dock
  ([#7276](https://github.com/ReviewStage/vespin/pull/7276),
  [#7280](https://github.com/ReviewStage/vespin/pull/7280),
  [#7281](https://github.com/ReviewStage/vespin/pull/7281),
  [#7283](https://github.com/ReviewStage/vespin/pull/7283))
- Select several Inbox threads to act on them at once, and undo Resolve
  ([#7189](https://github.com/ReviewStage/vespin/pull/7189),
  [#7243](https://github.com/ReviewStage/vespin/pull/7243),
  [#7202](https://github.com/ReviewStage/vespin/pull/7202))
- Snooze any Inbox thread, separately from marking it read
  ([#6990](https://github.com/ReviewStage/vespin/pull/6990),
  [#7019](https://github.com/ReviewStage/vespin/pull/7019))
- An agent's waiting threads show above its message box
  ([#7173](https://github.com/ReviewStage/vespin/pull/7173),
  [#7272](https://github.com/ReviewStage/vespin/pull/7272),
  [#7401](https://github.com/ReviewStage/vespin/pull/7401))
- Use Codex with a ChatGPT plan, Business plans included
  ([#7032](https://github.com/ReviewStage/vespin/pull/7032),
  [#7036](https://github.com/ReviewStage/vespin/pull/7036),
  [#7037](https://github.com/ReviewStage/vespin/pull/7037))
- Each terminal gets its own tab, and cloud terminals stay connected until
  closed
  ([#7260](https://github.com/ReviewStage/vespin/pull/7260),
  [#7245](https://github.com/ReviewStage/vespin/pull/7245),
  [#7331](https://github.com/ReviewStage/vespin/pull/7331),
  [#7287](https://github.com/ReviewStage/vespin/pull/7287))
- Tasks open on their agents, with a quieter topbar and right-click menus
  ([#7116](https://github.com/ReviewStage/vespin/pull/7116),
  [#7170](https://github.com/ReviewStage/vespin/pull/7170))
- Task plans are now Task descriptions, in Settings › Experimental
  ([#6984](https://github.com/ReviewStage/vespin/pull/6984),
  [#7096](https://github.com/ReviewStage/vespin/pull/7096),
  [#7130](https://github.com/ReviewStage/vespin/pull/7130))
- "+" starts a new agent, and History lists closed and archived ones
  ([#7252](https://github.com/ReviewStage/vespin/pull/7252))
- Failed turns end with Try again
  ([#7264](https://github.com/ReviewStage/vespin/pull/7264))
- The Inbox's questions-only view is now called Questions
  ([#7269](https://github.com/ReviewStage/vespin/pull/7269),
  [#7246](https://github.com/ReviewStage/vespin/pull/7246))
- Choose which model writes a pull request's chapters
  ([#7027](https://github.com/ReviewStage/vespin/pull/7027),
  [#7179](https://github.com/ReviewStage/vespin/pull/7179),
  [#7187](https://github.com/ReviewStage/vespin/pull/7187))
- Every task now gets a generated title
  ([#7008](https://github.com/ReviewStage/vespin/pull/7008))
- Simpler two-step flow for pasting credentials
  ([#6986](https://github.com/ReviewStage/vespin/pull/6986))
- Clearer setup that remembers your place across devices
  ([#7093](https://github.com/ReviewStage/vespin/pull/7093),
  [#7094](https://github.com/ReviewStage/vespin/pull/7094),
  [#7095](https://github.com/ReviewStage/vespin/pull/7095),
  [#7186](https://github.com/ReviewStage/vespin/pull/7186))
- New workspace now uses setup's step-by-step cards
  ([#6992](https://github.com/ReviewStage/vespin/pull/6992),
  [#7076](https://github.com/ReviewStage/vespin/pull/7076),
  [#7090](https://github.com/ReviewStage/vespin/pull/7090),
  [#7110](https://github.com/ReviewStage/vespin/pull/7110))
- Home flags missing agents or repositories, and hides an empty Inbox
  ([#7188](https://github.com/ReviewStage/vespin/pull/7188),
  [#7102](https://github.com/ReviewStage/vespin/pull/7102))
- An empty repository menu offers to connect GitHub
  ([#6996](https://github.com/ReviewStage/vespin/pull/6996))
- Settings › Integrations lists MCP servers with Reconnect and Retry
  ([#7305](https://github.com/ReviewStage/vespin/pull/7305),
  [#7255](https://github.com/ReviewStage/vespin/pull/7255),
  [#7112](https://github.com/ReviewStage/vespin/pull/7112))
- Navigate Settings search from the keyboard
  ([#7108](https://github.com/ReviewStage/vespin/pull/7108))
- Workspace connections are collapsed by default
  ([#6977](https://github.com/ReviewStage/vespin/pull/6977))
- The collapsed sidebar now floats over your work
  ([#6975](https://github.com/ReviewStage/vespin/pull/6975))
- Search in long menus, and faster long lists
  ([#7068](https://github.com/ReviewStage/vespin/pull/7068),
  [#7118](https://github.com/ReviewStage/vespin/pull/7118),
  [#7122](https://github.com/ReviewStage/vespin/pull/7122),
  [#7123](https://github.com/ReviewStage/vespin/pull/7123))

### Fixes

- Fixed notices marked unread not returning to the Inbox
  ([#6968](https://github.com/ReviewStage/vespin/pull/6968))
- Fixed a flood of old threads landing in the Inbox at once
  ([#6997](https://github.com/ReviewStage/vespin/pull/6997))
- Fixed snoozed threads counting toward a task and Home
  ([#7284](https://github.com/ReviewStage/vespin/pull/7284))
- Fixed losing your place in the Inbox when coming back
  ([#7419](https://github.com/ReviewStage/vespin/pull/7419),
  [#7018](https://github.com/ReviewStage/vespin/pull/7018))
- Fixed undelivered messages quietly returning to the message box
  ([#7001](https://github.com/ReviewStage/vespin/pull/7001))
- Fixed tasks keeping a failed mark after a new agent started
  ([#7300](https://github.com/ReviewStage/vespin/pull/7300))
- Fixed threads jumping when their content briefly shrank
  ([#7025](https://github.com/ReviewStage/vespin/pull/7025))
- Fixed code blocks coloring before they finished streaming
  ([#7046](https://github.com/ReviewStage/vespin/pull/7046))
- Fixed inline pictures breaking onto their own line
  ([#7313](https://github.com/ReviewStage/vespin/pull/7313))
- Fixed quotes and checklists looking different in the editor
  ([#6932](https://github.com/ReviewStage/vespin/pull/6932))
- Fixed New task navigating away from the current page
  ([#7244](https://github.com/ReviewStage/vespin/pull/7244))
- Fixed setup's Just me keeping a team workspace
  ([#7192](https://github.com/ReviewStage/vespin/pull/7192))
- Fixed Back and Forward over the floating sidebar
  ([#7074](https://github.com/ReviewStage/vespin/pull/7074))
- Fixed the sidebar's look when the window isn't focused
  ([#7086](https://github.com/ReviewStage/vespin/pull/7086))
- Fixed older automation runs losing their agent
  ([#7172](https://github.com/ReviewStage/vespin/pull/7172))
- Fixed Codex errors on ChatGPT plans going missing
  ([#6988](https://github.com/ReviewStage/vespin/pull/6988))
- Fixed retired clients showing as connected agents
  ([#6971](https://github.com/ReviewStage/vespin/pull/6971))

### Misc

- Added docs at vespin.dev/docs
  ([#7069](https://github.com/ReviewStage/vespin/pull/7069))
- Updated cloud agents to boot from a custom image and per-repository snapshot
  ([#7045](https://github.com/ReviewStage/vespin/pull/7045),
  [#7373](https://github.com/ReviewStage/vespin/pull/7373))
- Updated the landing page to show the Inbox in action
  ([#7209](https://github.com/ReviewStage/vespin/pull/7209),
  [#7161](https://github.com/ReviewStage/vespin/pull/7161))

## 0.27.0 — 2026-11-05

### Vespin on your phone

Vespin now fits your phone, opening on the Inbox with a floating bar for Inbox,
Tasks, and Search.
([#6909](https://github.com/ReviewStage/vespin/pull/6909),
[#6939](https://github.com/ReviewStage/vespin/pull/6939))

### Cloud or Mac, on every start

Choose whether each new task or agent runs in the cloud or on one of your Macs,
and move a running agent from its menu. Starts made offline go out once you're
back online.
([#6879](https://github.com/ReviewStage/vespin/pull/6879),
[#6885](https://github.com/ReviewStage/vespin/pull/6885),
[#6886](https://github.com/ReviewStage/vespin/pull/6886),
[#6828](https://github.com/ReviewStage/vespin/pull/6828))

### Improvements

- New Needs me filter in the Inbox for threads waiting on you
  ([#6797](https://github.com/ReviewStage/vespin/pull/6797))
- Resolving an ask adds it to your draft, so it reaches the agent with your note
  ([#6783](https://github.com/ReviewStage/vespin/pull/6783),
  [#6851](https://github.com/ReviewStage/vespin/pull/6851))
- Select text in an inline page to reply to it
  ([#6866](https://github.com/ReviewStage/vespin/pull/6866))
- A page's comments open in a resizable side pane
  ([#6864](https://github.com/ReviewStage/vespin/pull/6864))
- Tasks open on their plan, and the sidebar, ⌘K, and Recent resume on the agent
  ([#6916](https://github.com/ReviewStage/vespin/pull/6916),
  [#6924](https://github.com/ReviewStage/vespin/pull/6924))
- Start an agent on a task with no repository from anywhere
  ([#6842](https://github.com/ReviewStage/vespin/pull/6842))
- Choose who authors your agents' commits in Settings
  ([#6898](https://github.com/ReviewStage/vespin/pull/6898))
- Settings › Vespin MCP has its own page, with a clearer connection page
  ([#6833](https://github.com/ReviewStage/vespin/pull/6833),
  [#6915](https://github.com/ReviewStage/vespin/pull/6915),
  [#6919](https://github.com/ReviewStage/vespin/pull/6919))
- Added a Resend integration
  ([#6893](https://github.com/ReviewStage/vespin/pull/6893))
- Invite teammates from the Members heading
  ([#6860](https://github.com/ReviewStage/vespin/pull/6860))
- Workspace settings list each GitHub account's repositories
  ([#6801](https://github.com/ReviewStage/vespin/pull/6801))
- Vespin shows one offline notice and reconnects everything at once when back
  online ([#6836](https://github.com/ReviewStage/vespin/pull/6836),
  [#6870](https://github.com/ReviewStage/vespin/pull/6870),
  [#6834](https://github.com/ReviewStage/vespin/pull/6834))
- Expired MCP sign-ins show as one toast per server
  ([#6906](https://github.com/ReviewStage/vespin/pull/6906))
- Step videos frame by frame and change their speed
  ([#6827](https://github.com/ReviewStage/vespin/pull/6827))
- Setup asks for an agent and GitHub, and lets you sign out
  ([#6947](https://github.com/ReviewStage/vespin/pull/6947))
- Agents on a Mac run in git worktrees of a shared clone
  ([#6786](https://github.com/ReviewStage/vespin/pull/6786))
- Send feedback now sits beside the settings gear
  ([#6772](https://github.com/ReviewStage/vespin/pull/6772))
- Menu bar items that can't run right now are dimmed
  ([#6934](https://github.com/ReviewStage/vespin/pull/6934))

### Fixes

- Fixed new accounts missing their personal workspace
  ([#6778](https://github.com/ReviewStage/vespin/pull/6778))
- Fixed archived agents staying archived after a new message on their thread
  ([#6923](https://github.com/ReviewStage/vespin/pull/6923))
- Fixed New task defaulting to a repository the workspace can't reach
  ([#6948](https://github.com/ReviewStage/vespin/pull/6948))
- Fixed the plan keeping the previous task's title
  ([#6799](https://github.com/ReviewStage/vespin/pull/6799))
- Fixed checkboxes on plan items with nested lists
  ([#6858](https://github.com/ReviewStage/vespin/pull/6858))
- Fixed the context ring missing Claude Code's own compaction
  ([#6918](https://github.com/ReviewStage/vespin/pull/6918))
- Fixed submenus closing when you moved toward them slowly
  ([#6794](https://github.com/ReviewStage/vespin/pull/6794))
- Fixed failed pictures showing nothing; they now offer Retry
  ([#6823](https://github.com/ReviewStage/vespin/pull/6823))
- Fixed scrolling up over an inline page in the transcript
  ([#6843](https://github.com/ReviewStage/vespin/pull/6843))

### Misc

- Updated cloud sandboxes to keep agents' credentials at the firewall
  ([#6812](https://github.com/ReviewStage/vespin/pull/6812),
  [#6816](https://github.com/ReviewStage/vespin/pull/6816),
  [#6817](https://github.com/ReviewStage/vespin/pull/6817),
  [#6818](https://github.com/ReviewStage/vespin/pull/6818))
- Updated the desktop app to require host 0.9.0
  ([#6795](https://github.com/ReviewStage/vespin/pull/6795))

## 0.26.0 — 2026-11-04

### Your agents can work Vespin

Claude Code, Codex, Claude.ai, and ChatGPT can now use Vespin for you through
its MCP server at vespin.dev/api/mcp: start tasks and agents, edit plans, answer
the Inbox, and more. You approve each one, and can revoke it in Settings ›
Integrations.
([#6596](https://github.com/ReviewStage/vespin/pull/6596),
[#6601](https://github.com/ReviewStage/vespin/pull/6601),
[#6613](https://github.com/ReviewStage/vespin/pull/6613),
[#6620](https://github.com/ReviewStage/vespin/pull/6620),
[#6621](https://github.com/ReviewStage/vespin/pull/6621),
[#6623](https://github.com/ReviewStage/vespin/pull/6623),
[#6630](https://github.com/ReviewStage/vespin/pull/6630),
[#6631](https://github.com/ReviewStage/vespin/pull/6631),
[#6632](https://github.com/ReviewStage/vespin/pull/6632),
[#6690](https://github.com/ReviewStage/vespin/pull/6690))

![vespin.dev/api/mcp in light monospace, its mcp in copper, on Vespin's graphite, with the landing page's gray square dots gathering softly in the top-left and bottom-right corners.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.26.0/your-agents-can-work-vespin.png)

### Places and things

Places now open in the middle of the window and things open on the right. A task
opens on its Overview with a tab for each agent, and pages, files, and pull
requests open beside you with Back and Forward.
([#6584](https://github.com/ReviewStage/vespin/pull/6584),
[#6612](https://github.com/ReviewStage/vespin/pull/6612))

![Vespin's whole window on the Teammate invitations task: its Overview and two agents' tabs on the top row, the Add teammate invitations agent's conversation in the middle, and Usage this month, a page from the Usage-based billing task, open on the right under a line naming that task with Open task.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.26.0/places-and-things.png)

### Pages in the conversation

Pages agents show now appear right in the transcript and Inbox threads, in
Vespin's own look, with Full screen and Open in panel. Pages can be up to 1 MB.
([#6572](https://github.com/ReviewStage/vespin/pull/6572),
[#6670](https://github.com/ReviewStage/vespin/pull/6670),
[#6675](https://github.com/ReviewStage/vespin/pull/6675),
[#6677](https://github.com/ReviewStage/vespin/pull/6677),
[#6679](https://github.com/ReviewStage/vespin/pull/6679))

![An agent's transcript where Showed a page draws the Invite funnel, beta week dashboard inline at its whole height in Vespin's dark theme: four stat tiles, a stacked bar chart of invites by day, and a table of where the rest stand, then the agent's answer.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.26.0/pages-in-the-conversation.png)

### Snooze

Press H on an Inbox thread to snooze it for an hour, a day, a week, or until a
time you pick. It comes back unread, or sooner if someone replies.
([#6686](https://github.com/ReviewStage/vespin/pull/6686))

![The Inbox with the Teammate invitations question chosen and its Snooze menu open over the list: In 1 hour, Tomorrow, and Next week, each with its time, then Pick a date and time….](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.26.0/snooze.png)

### Every agent works on a task

Automation runs and agents started by other agents now each get their own
task, keeping their work together. Run tasks mark themselves Done when
they finish cleanly.
([#6673](https://github.com/ReviewStage/vespin/pull/6673),
[#6676](https://github.com/ReviewStage/vespin/pull/6676),
[#6678](https://github.com/ReviewStage/vespin/pull/6678),
[#6682](https://github.com/ReviewStage/vespin/pull/6682),
[#6695](https://github.com/ReviewStage/vespin/pull/6695),
[#6707](https://github.com/ReviewStage/vespin/pull/6707),
[#6720](https://github.com/ReviewStage/vespin/pull/6720))

### Instant, even offline

Changes now show the moment you make them, even offline, and sync once you're
back online. ⌘Z undoes your last change to a task or agent, and ⇧⌘Z redoes it.
([#6642](https://github.com/ReviewStage/vespin/pull/6642),
[#6698](https://github.com/ReviewStage/vespin/pull/6698),
[#6700](https://github.com/ReviewStage/vespin/pull/6700),
[#6701](https://github.com/ReviewStage/vespin/pull/6701),
[#6702](https://github.com/ReviewStage/vespin/pull/6702),
[#6705](https://github.com/ReviewStage/vespin/pull/6705),
[#6706](https://github.com/ReviewStage/vespin/pull/6706),
[#6713](https://github.com/ReviewStage/vespin/pull/6713),
[#6725](https://github.com/ReviewStage/vespin/pull/6725),
[#6726](https://github.com/ReviewStage/vespin/pull/6726),
[#6731](https://github.com/ReviewStage/vespin/pull/6731),
[#6742](https://github.com/ReviewStage/vespin/pull/6742),
[#6743](https://github.com/ReviewStage/vespin/pull/6743),
[#6744](https://github.com/ReviewStage/vespin/pull/6744),
[#6745](https://github.com/ReviewStage/vespin/pull/6745),
[#6746](https://github.com/ReviewStage/vespin/pull/6746))

### Improvements

- Settings › Agents shows which credential Claude and Codex use, with fixes for
  problems ([#6609](https://github.com/ReviewStage/vespin/pull/6609),
  [#6614](https://github.com/ReviewStage/vespin/pull/6614))
- Connect a Claude or Codex plan or API key and choose which one new agents use
  ([#6618](https://github.com/ReviewStage/vespin/pull/6618),
  [#6625](https://github.com/ReviewStage/vespin/pull/6625),
  [#6672](https://github.com/ReviewStage/vespin/pull/6672))
- The model menu shows who pays, and what an API key has cost so far
  ([#6605](https://github.com/ReviewStage/vespin/pull/6605))
- Codex agents can run GPT models on Fast, and some on Ultrafast with an API key
  ([#6573](https://github.com/ReviewStage/vespin/pull/6573),
  [#6577](https://github.com/ReviewStage/vespin/pull/6577),
  [#6587](https://github.com/ReviewStage/vespin/pull/6587))
- New Runs on chip shows where an agent runs and whether it's online
  ([#6734](https://github.com/ReviewStage/vespin/pull/6734))
- Agents re-queue pull requests the merge queue drops, or tell you why they
  can't ([#6568](https://github.com/ReviewStage/vespin/pull/6568))
- Agents' pointers are amber and show their keypresses in recordings
  ([#6542](https://github.com/ReviewStage/vespin/pull/6542),
  [#6549](https://github.com/ReviewStage/vespin/pull/6549))
- @ now suggests automations, and their chips show their last run
  ([#6636](https://github.com/ReviewStage/vespin/pull/6636),
  [#6688](https://github.com/ReviewStage/vespin/pull/6688))
- Agents link automations they create
  ([#6635](https://github.com/ReviewStage/vespin/pull/6635))
- @ suggestions show the same hover card as their chips
  ([#6671](https://github.com/ReviewStage/vespin/pull/6671))
- The Tasks page opens instantly, however many tasks you have
  ([#6599](https://github.com/ReviewStage/vespin/pull/6599),
  [#6622](https://github.com/ReviewStage/vespin/pull/6622),
  [#6680](https://github.com/ReviewStage/vespin/pull/6680),
  [#6683](https://github.com/ReviewStage/vespin/pull/6683),
  [#6697](https://github.com/ReviewStage/vespin/pull/6697))
- Home's Recent and a person's tasks use the Tasks page's rows
  ([#6729](https://github.com/ReviewStage/vespin/pull/6729))
- Repositories show consistently, with the owner's picture and name
  ([#6733](https://github.com/ReviewStage/vespin/pull/6733))
- Agent and pull request hover cards open instantly
  ([#6595](https://github.com/ReviewStage/vespin/pull/6595))
- Pull request Chapters appear on their own once generated
  ([#6603](https://github.com/ReviewStage/vespin/pull/6603),
  [#6627](https://github.com/ReviewStage/vespin/pull/6627))
- Smoother scrolling through long pull requests
  ([#6589](https://github.com/ReviewStage/vespin/pull/6589))
- Working agents are blue again, apart from copper for ones that need you
  ([#6600](https://github.com/ReviewStage/vespin/pull/6600))
- Recommended and Needs you are now quiet labels instead of badges
  ([#6674](https://github.com/ReviewStage/vespin/pull/6674))
- Long names in chips end in an ellipsis
  ([#6723](https://github.com/ReviewStage/vespin/pull/6723))
- Setup's buttons line up and its step count holds still
  ([#6574](https://github.com/ReviewStage/vespin/pull/6574))

### Fixes

- Fixed new accounts getting no workspace, which blocked Start and GitHub
  ([#6753](https://github.com/ReviewStage/vespin/pull/6753))
- Fixed duplicate Inbox threads
  ([#6762](https://github.com/ReviewStage/vespin/pull/6762))
- Fixed archived agents not opening
  ([#6761](https://github.com/ReviewStage/vespin/pull/6761))
- Fixed failed turns offering Continue in new agent when not needed
  ([#6757](https://github.com/ReviewStage/vespin/pull/6757))
- Fixed hover cards opening off screen on phones
  ([#6760](https://github.com/ReviewStage/vespin/pull/6760))
- Fixed the web app failing to load after a dropped connection
  ([#6754](https://github.com/ReviewStage/vespin/pull/6754),
  [#6756](https://github.com/ReviewStage/vespin/pull/6756))
- Fixed updates failing when run from the disk image; Vespin now offers to move
  to Applications ([#6593](https://github.com/ReviewStage/vespin/pull/6593))
- Fixed setup showing again on a new device
  ([#6557](https://github.com/ReviewStage/vespin/pull/6557),
  [#6580](https://github.com/ReviewStage/vespin/pull/6580))
- Fixed some automation runs failing to start
  ([#6565](https://github.com/ReviewStage/vespin/pull/6565))
- Fixed wrapped Claude setup-tokens being rejected
  ([#6564](https://github.com/ReviewStage/vespin/pull/6564))
- Fixed model menus offering batch models no agent can run
  ([#6575](https://github.com/ReviewStage/vespin/pull/6575))
- Fixed Pull request tab controls flicking back after a press
  ([#6567](https://github.com/ReviewStage/vespin/pull/6567))
- Fixed plan sections jumping when you start editing
  ([#6556](https://github.com/ReviewStage/vespin/pull/6556))
- Fixed Tasks cards snapping back while a quick add was open
  ([#6653](https://github.com/ReviewStage/vespin/pull/6653))
- Fixed small Inbox pictures looking blurry
  ([#6594](https://github.com/ReviewStage/vespin/pull/6594))
- Fixed Reply missing after triple-clicking an Inbox message
  ([#6579](https://github.com/ReviewStage/vespin/pull/6579))
- Fixed hover cards vanishing while taking a screenshot
  ([#6585](https://github.com/ReviewStage/vespin/pull/6585))
- Fixed square hover corners in Inbox threads and comments
  ([#6561](https://github.com/ReviewStage/vespin/pull/6561))
- Fixed the automation icon sitting off center in the sidebar
  ([#6640](https://github.com/ReviewStage/vespin/pull/6640))
- Fixed phones zooming on double tap, bouncing, and keeping buttons lit
  ([#6681](https://github.com/ReviewStage/vespin/pull/6681),
  [#6689](https://github.com/ReviewStage/vespin/pull/6689))
- Fixed controls too small or close together to tap on phones
  ([#6684](https://github.com/ReviewStage/vespin/pull/6684),
  [#6714](https://github.com/ReviewStage/vespin/pull/6714),
  [#6722](https://github.com/ReviewStage/vespin/pull/6722))
- Fixed dialogs and ⌘K under the notch and home indicator
  ([#6691](https://github.com/ReviewStage/vespin/pull/6691))
- Fixed the iPhone keyboard covering the message box
  ([#6727](https://github.com/ReviewStage/vespin/pull/6727))
- Fixed phones autocorrecting search and name fields
  ([#6687](https://github.com/ReviewStage/vespin/pull/6687))
- Fixed New task's box wrapping on phones
  ([#6693](https://github.com/ReviewStage/vespin/pull/6693))
- Fixed the web app's loading mark sitting off center on phones
  ([#6736](https://github.com/ReviewStage/vespin/pull/6736))

### Misc

- Updated vespin.dev's top bar, devices, and Bring your own keys sections
  ([#6555](https://github.com/ReviewStage/vespin/pull/6555),
  [#6571](https://github.com/ReviewStage/vespin/pull/6571),
  [#6611](https://github.com/ReviewStage/vespin/pull/6611),
  [#6641](https://github.com/ReviewStage/vespin/pull/6641),
  [#6664](https://github.com/ReviewStage/vespin/pull/6664))
- Updated `PRIVACY.md` on what stays on your Mac when you leave a workspace
  ([#6749](https://github.com/ReviewStage/vespin/pull/6749))

## 0.25.1 — 2026-11-03

### Setting up a new account

New accounts now get a guided setup: your team, an agent, GitHub, and tools like
Linear and Slack. Anything you skip waits on Home as Finish setting up.
([#6394](https://github.com/ReviewStage/vespin/pull/6394))

### Improvements

- GitHub personal access tokens work without linking a GitHub account
  ([#6394](https://github.com/ReviewStage/vespin/pull/6394))
- New task on Home focuses Home's own message box
  ([#6498](https://github.com/ReviewStage/vespin/pull/6498))
- GitHub lines in transcripts show the sender's avatar
  ([#6482](https://github.com/ReviewStage/vespin/pull/6482))
- Windows that fail to load show a clean error with Reload
  ([#6496](https://github.com/ReviewStage/vespin/pull/6496))
- Recordings show the same pointer as the live browser view
  ([#6532](https://github.com/ReviewStage/vespin/pull/6532))

### Fixes

- Fixed menu shortcuts not working while the menu was open
  ([#6480](https://github.com/ReviewStage/vespin/pull/6480))
- Fixed Inbox threads with many pictures crashing phone browsers
  ([#6440](https://github.com/ReviewStage/vespin/pull/6440))
- Fixed agents failing to start on empty repositories
  ([#6504](https://github.com/ReviewStage/vespin/pull/6504))
- Fixed failed Settings pages sitting off center
  ([#6491](https://github.com/ReviewStage/vespin/pull/6491))
- Fixed old sub-tasks lingering after switching tasks
  ([#6548](https://github.com/ReviewStage/vespin/pull/6548))

### Misc

- Updated vespin.dev and the README to download Vespin.dmg
  ([#6481](https://github.com/ReviewStage/vespin/pull/6481))
- Updated vespin.dev's layout on wide windows and its search listing
  ([#6486](https://github.com/ReviewStage/vespin/pull/6486),
  [#6495](https://github.com/ReviewStage/vespin/pull/6495))

## 0.25.0 — 2026-11-03

### Luke is now Vespin

Luke is now Vespin, with a new Copper look and Keel mark. Vespin installs as a
new app beside Luke, so sign in once and delete Luke when you're ready. Old
links still work.
([#6233](https://github.com/ReviewStage/vespin/pull/6233),
[#6252](https://github.com/ReviewStage/vespin/pull/6252),
[#6255](https://github.com/ReviewStage/vespin/pull/6255),
[#6242](https://github.com/ReviewStage/vespin/pull/6242),
[#6261](https://github.com/ReviewStage/vespin/pull/6261),
[#6257](https://github.com/ReviewStage/vespin/pull/6257),
[#6327](https://github.com/ReviewStage/vespin/pull/6327),
[#6332](https://github.com/ReviewStage/vespin/pull/6332),
[#6348](https://github.com/ReviewStage/vespin/pull/6348),
[#6350](https://github.com/ReviewStage/vespin/pull/6350),
[#6366](https://github.com/ReviewStage/vespin/pull/6366),
[#6407](https://github.com/ReviewStage/vespin/pull/6407),
[#6458](https://github.com/ReviewStage/vespin/pull/6458))

![Vespin's Keel mark from the landing page at vespin.dev: a copper disc cut by a V that cradles an island, drawn in metal on the site's near-black ground.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.25.0/luke-is-now-vespin.png)

### Home is back

With no task open, Vespin shows Home again: New task, what's waiting on you, and
your recent tasks. Get there from the sidebar, ⇧⌘H, or ⌘K.
([#6424](https://github.com/ReviewStage/vespin/pull/6424),
[#6439](https://github.com/ReviewStage/vespin/pull/6439))

![Vespin's whole window in Copper with the sidebar open on Home: "Welcome back, Dean" over New task on acme/relay, an Inbox of three items waiting on Dean across Teammate invitations, Usage-based billing, and Webhook retries, and acme's six most recent tasks.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.25.0/home-is-back.png)

### Cleaner links

Links are now short and readable, like vespin.dev/acme/task/54, and old links
still work. Owners can change a workspace's address in Settings › Workspace.
([#6416](https://github.com/ReviewStage/vespin/pull/6416),
[#6418](https://github.com/ReviewStage/vespin/pull/6418),
[#6419](https://github.com/ReviewStage/vespin/pull/6419),
[#6425](https://github.com/ReviewStage/vespin/pull/6425),
[#6426](https://github.com/ReviewStage/vespin/pull/6426),
[#6427](https://github.com/ReviewStage/vespin/pull/6427),
[#6428](https://github.com/ReviewStage/vespin/pull/6428),
[#6430](https://github.com/ReviewStage/vespin/pull/6430),
[#6432](https://github.com/ReviewStage/vespin/pull/6432),
[#6433](https://github.com/ReviewStage/vespin/pull/6433),
[#6434](https://github.com/ReviewStage/vespin/pull/6434))

### Comments on pages

Comment on any part of a page an agent showed, and the agent revises it and
replies. Mention another agent to bring it in.
([#6321](https://github.com/ReviewStage/vespin/pull/6321),
[#6372](https://github.com/ReviewStage/vespin/pull/6372),
[#6373](https://github.com/ReviewStage/vespin/pull/6373),
[#6375](https://github.com/ReviewStage/vespin/pull/6375),
[#6378](https://github.com/ReviewStage/vespin/pull/6378))

![Relay's Invite teammates page full screen in the side panel, a comment pin on Send invite and another on Pending invites, and the comment column open on Dean's question about the button, answered by the Add teammate invitations agent, above Dana's comment on the pending list.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.25.0/comments-on-pages.png)

### Improvements

- Relate tasks from any task menu, and Relations lead with the type
  ([#6303](https://github.com/ReviewStage/vespin/pull/6303),
  [#6403](https://github.com/ReviewStage/vespin/pull/6403))
- New task can start related to other tasks
  ([#6200](https://github.com/ReviewStage/vespin/pull/6200),
  [#6299](https://github.com/ReviewStage/vespin/pull/6299),
  [#6305](https://github.com/ReviewStage/vespin/pull/6305),
  [#6311](https://github.com/ReviewStage/vespin/pull/6311),
  [#6313](https://github.com/ReviewStage/vespin/pull/6313))
- Cards and rows show sub-task progress as a ring
  ([#6182](https://github.com/ReviewStage/vespin/pull/6182),
  [#6183](https://github.com/ReviewStage/vespin/pull/6183),
  [#6194](https://github.com/ReviewStage/vespin/pull/6194))
- The sidebar's task list is labeled My tasks, Everyone's tasks, or a teammate's
  ([#6249](https://github.com/ReviewStage/vespin/pull/6249))
- Invitations now arrive by email
  ([#6262](https://github.com/ReviewStage/vespin/pull/6262),
  [#6288](https://github.com/ReviewStage/vespin/pull/6288),
  [#6349](https://github.com/ReviewStage/vespin/pull/6349))
- Installing the GitHub App links your GitHub account too
  ([#6391](https://github.com/ReviewStage/vespin/pull/6391))
- Settings › Integrations shows which account each integration uses
  ([#6323](https://github.com/ReviewStage/vespin/pull/6323),
  [#6368](https://github.com/ReviewStage/vespin/pull/6368),
  [#6388](https://github.com/ReviewStage/vespin/pull/6388),
  [#6390](https://github.com/ReviewStage/vespin/pull/6390),
  [#6395](https://github.com/ReviewStage/vespin/pull/6395))
- The message box calls servers Integrations, matching Settings
  ([#6344](https://github.com/ReviewStage/vespin/pull/6344))
- Automations can run without a repository and start their own agent
  ([#6271](https://github.com/ReviewStage/vespin/pull/6271),
  [#6334](https://github.com/ReviewStage/vespin/pull/6334),
  [#6382](https://github.com/ReviewStage/vespin/pull/6382))
- Every automation run opens when clicked
  ([#6274](https://github.com/ReviewStage/vespin/pull/6274))
- Agent pages open in the web app and on phones, with Open in browser
  ([#6230](https://github.com/ReviewStage/vespin/pull/6230),
  [#6232](https://github.com/ReviewStage/vespin/pull/6232),
  [#6241](https://github.com/ReviewStage/vespin/pull/6241),
  [#6244](https://github.com/ReviewStage/vespin/pull/6244),
  [#6259](https://github.com/ReviewStage/vespin/pull/6259),
  [#6285](https://github.com/ReviewStage/vespin/pull/6285))
- Files changed counts viewed files, and Chapters shows its progress
  ([#6276](https://github.com/ReviewStage/vespin/pull/6276),
  [#6278](https://github.com/ReviewStage/vespin/pull/6278),
  [#6330](https://github.com/ReviewStage/vespin/pull/6330))
- @ lists agents and tasks first and suggests Inbox threads
  ([#6192](https://github.com/ReviewStage/vespin/pull/6192),
  [#6195](https://github.com/ReviewStage/vespin/pull/6195),
  [#6229](https://github.com/ReviewStage/vespin/pull/6229))
- To-do commands show as code blocks with Copy
  ([#6472](https://github.com/ReviewStage/vespin/pull/6472))
- Withdrawn or replaced asks show in their thread
  ([#6283](https://github.com/ReviewStage/vespin/pull/6283))
- Agents that mark a task Done settle its open asks
  ([#6310](https://github.com/ReviewStage/vespin/pull/6310),
  [#6312](https://github.com/ReviewStage/vespin/pull/6312))
- Agents hear the final message of agents they started
  ([#6213](https://github.com/ReviewStage/vespin/pull/6213))
- Failed turns on your API key say so and offer a fix
  ([#6176](https://github.com/ReviewStage/vespin/pull/6176),
  [#6301](https://github.com/ReviewStage/vespin/pull/6301))
- Tasks and automations follow renamed or transferred repositories
  ([#6279](https://github.com/ReviewStage/vespin/pull/6279))
- To-do lists start folded, and conversations have more breathing room
  ([#6202](https://github.com/ReviewStage/vespin/pull/6202),
  [#6258](https://github.com/ReviewStage/vespin/pull/6258))
- ⌘0 reopens the window you closed
  ([#6369](https://github.com/ReviewStage/vespin/pull/6369))
- The sidebar and side panel open and close smoothly
  ([#6208](https://github.com/ReviewStage/vespin/pull/6208),
  [#6384](https://github.com/ReviewStage/vespin/pull/6384))
- Escape closes New task and keeps your draft
  ([#6243](https://github.com/ReviewStage/vespin/pull/6243))
- Smoother folding and fading animations
  ([#6217](https://github.com/ReviewStage/vespin/pull/6217),
  [#6220](https://github.com/ReviewStage/vespin/pull/6220),
  [#6224](https://github.com/ReviewStage/vespin/pull/6224),
  [#6314](https://github.com/ReviewStage/vespin/pull/6314))
- All Inbox counts use one needs-you color
  ([#6191](https://github.com/ReviewStage/vespin/pull/6191))
- Better video and picture previews in the media viewer
  ([#6209](https://github.com/ReviewStage/vespin/pull/6209),
  [#6364](https://github.com/ReviewStage/vespin/pull/6364),
  [#6396](https://github.com/ReviewStage/vespin/pull/6396))
- On phones, long-press for menus and swipe between files
  ([#6205](https://github.com/ReviewStage/vespin/pull/6205),
  [#6246](https://github.com/ReviewStage/vespin/pull/6246),
  [#6250](https://github.com/ReviewStage/vespin/pull/6250),
  [#6251](https://github.com/ReviewStage/vespin/pull/6251),
  [#6256](https://github.com/ReviewStage/vespin/pull/6256),
  [#6275](https://github.com/ReviewStage/vespin/pull/6275))
- The Pull request header folds smoothly as you scroll on phones
  ([#6459](https://github.com/ReviewStage/vespin/pull/6459))
- Sentry in Settings › Workspace explains alerts and offers Disconnect
  ([#6335](https://github.com/ReviewStage/vespin/pull/6335),
  [#6414](https://github.com/ReviewStage/vespin/pull/6414))

### Fixes

- Fixed Inbox actions failing from a window still on tryluke.dev
  ([#6413](https://github.com/ReviewStage/vespin/pull/6413))
- Fixed agent wakeups showing as messages from the app
  ([#6371](https://github.com/ReviewStage/vespin/pull/6371))
- Fixed agent videos opening on a loading page
  ([#6219](https://github.com/ReviewStage/vespin/pull/6219))
- Fixed sandboxes failing to relaunch after an interrupted start
  ([#6150](https://github.com/ReviewStage/vespin/pull/6150))
- Fixed form errors showing in browser bubbles
  ([#6343](https://github.com/ReviewStage/vespin/pull/6343))
- Fixed missing Undo when moving tasks between sections, and sections looking
  empty ([#6239](https://github.com/ReviewStage/vespin/pull/6239),
  [#6245](https://github.com/ReviewStage/vespin/pull/6245))
- Fixed sidebar icons shifting and names fading too early
  ([#6184](https://github.com/ReviewStage/vespin/pull/6184),
  [#6207](https://github.com/ReviewStage/vespin/pull/6207),
  [#6216](https://github.com/ReviewStage/vespin/pull/6216),
  [#6300](https://github.com/ReviewStage/vespin/pull/6300))
- Fixed Tasks rows shifting on hover
  ([#6181](https://github.com/ReviewStage/vespin/pull/6181))
- Fixed the Inbox picture viewer closing on new threads, and missing Reply
  ([#6227](https://github.com/ReviewStage/vespin/pull/6227),
  [#6374](https://github.com/ReviewStage/vespin/pull/6374))
- Fixed plan links looking different while editing
  ([#6298](https://github.com/ReviewStage/vespin/pull/6298))
- Fixed clipped zoomed pictures and oversized full-screen videos
  ([#6280](https://github.com/ReviewStage/vespin/pull/6280),
  [#6292](https://github.com/ReviewStage/vespin/pull/6292))
- Fixed overlapping text on GitHub cards in narrow transcripts
  ([#6367](https://github.com/ReviewStage/vespin/pull/6367))
- Fixed title bar paths staying truncated after widening
  ([#6263](https://github.com/ReviewStage/vespin/pull/6263))
- Fixed Settings › Integrations shifting while loading
  ([#6253](https://github.com/ReviewStage/vespin/pull/6253))
- Fixed square focus rings and needlessly truncated labels
  ([#6171](https://github.com/ReviewStage/vespin/pull/6171),
  [#6187](https://github.com/ReviewStage/vespin/pull/6187),
  [#6223](https://github.com/ReviewStage/vespin/pull/6223))
- Fixed missing expand arrows and mismatched comment backgrounds in diffs
  ([#6325](https://github.com/ReviewStage/vespin/pull/6325))
- Fixed loading pages flashing white in dark mode
  ([#6444](https://github.com/ReviewStage/vespin/pull/6444))
- Fixed banner buttons wrapping on phones
  ([#6449](https://github.com/ReviewStage/vespin/pull/6449))
- Fixed the dictation waveform staying flat on iPhone
  ([#6417](https://github.com/ReviewStage/vespin/pull/6417))
- Fixed phone sheets running off screen and other layout issues
  ([#6180](https://github.com/ReviewStage/vespin/pull/6180),
  [#6206](https://github.com/ReviewStage/vespin/pull/6206),
  [#6381](https://github.com/ReviewStage/vespin/pull/6381),
  [#6412](https://github.com/ReviewStage/vespin/pull/6412))
- Fixed links in automation Inbox items navigating away
  ([#6379](https://github.com/ReviewStage/vespin/pull/6379))
- Fixed disconnecting an integration's only account not saying what's removed
  ([#6179](https://github.com/ReviewStage/vespin/pull/6179))

### Misc

- Removed Run on this Mac and Repositories on this Mac
  ([#6338](https://github.com/ReviewStage/vespin/pull/6338))
- Removed eve as an agent runtime; agents left on it are archived
  ([#6289](https://github.com/ReviewStage/vespin/pull/6289),
  [#6290](https://github.com/ReviewStage/vespin/pull/6290),
  [#6293](https://github.com/ReviewStage/vespin/pull/6293))
- Updated vespin.dev with a new landing page and matching pages
  ([#6407](https://github.com/ReviewStage/vespin/pull/6407),
  [#6421](https://github.com/ReviewStage/vespin/pull/6421),
  [#6423](https://github.com/ReviewStage/vespin/pull/6423),
  [#6452](https://github.com/ReviewStage/vespin/pull/6452))
- Updated session replay to leave out anything that could carry words
  ([#6302](https://github.com/ReviewStage/vespin/pull/6302),
  [#6322](https://github.com/ReviewStage/vespin/pull/6322))
- Updated the repository's links to ReviewStage/vespin
  ([#6342](https://github.com/ReviewStage/vespin/pull/6342))

## 0.24.0 — 2026-10-31

### Sub-tasks and blocked tasks

Break a task down with New sub-task, from its menu or ⌘K, which opens New
task under it in its workspace and repository; its sub-tasks nest under it in
the sidebar, folded until you open them, and take its assignee unless you name
another. A task's head groups its sub-tasks and the tasks it waits on or holds
up, Relations in its menus and Add relation in ⌘K add any of them, a blocked
task wears a stop sign, a ring counts the sub-tasks done, and agents can make
sub-tasks and set blocks too.
([#5931](https://github.com/ReviewStage/luke/pull/5931),
[#5934](https://github.com/ReviewStage/luke/pull/5934),
[#5937](https://github.com/ReviewStage/luke/pull/5937),
[#5939](https://github.com/ReviewStage/luke/pull/5939),
[#5941](https://github.com/ReviewStage/luke/pull/5941),
[#5944](https://github.com/ReviewStage/luke/pull/5944),
[#5945](https://github.com/ReviewStage/luke/pull/5945),
[#5948](https://github.com/ReviewStage/luke/pull/5948),
[#5951](https://github.com/ReviewStage/luke/pull/5951),
[#5952](https://github.com/ReviewStage/luke/pull/5952),
[#5957](https://github.com/ReviewStage/luke/pull/5957),
[#5980](https://github.com/ReviewStage/luke/pull/5980),
[#5982](https://github.com/ReviewStage/luke/pull/5982),
[#5993](https://github.com/ReviewStage/luke/pull/5993),
[#6084](https://github.com/ReviewStage/luke/pull/6084),
[#6085](https://github.com/ReviewStage/luke/pull/6085),
[#6106](https://github.com/ReviewStage/luke/pull/6106),
[#6110](https://github.com/ReviewStage/luke/pull/6110),
[#6116](https://github.com/ReviewStage/luke/pull/6116),
[#6118](https://github.com/ReviewStage/luke/pull/6118),
[#6141](https://github.com/ReviewStage/luke/pull/6141),
[#6163](https://github.com/ReviewStage/luke/pull/6163),
[#6164](https://github.com/ReviewStage/luke/pull/6164))

![Luke's whole window with the sidebar open on Teammate invitations, unfolded over its sub-tasks Invite emails through Postmark, wearing the stop sign, Accept page, and Expire invite links after 7 days, its ring reading 2/5; beside it the task's head groups five sub-tasks, ACME-54 to ACME-57 and ACME-46, under Sub-tasks 2/5, and Members page empty state, Resend an expired invite, and Handle Postmark bounces under Relations.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.24.0/sub-tasks-and-blocked-tasks.png)

### Queue a message behind a turn

While an agent works, ⌘↩, or Send with ⌘ held, queues your message rather
than steering the turn: Luke holds it over the message box and sends it as the
next turn once this one ends. Drag queued messages into another order, edit or
delete one, or steer it into the running turn, and a Stop pauses the queue
until you press Resume. Settings › Account › Follow-up behavior makes Enter
queue and ⌘↩ steer instead, and on a phone or tablet, holding Send sends the
other way.
([#5854](https://github.com/ReviewStage/luke/pull/5854),
[#6107](https://github.com/ReviewStage/luke/pull/6107),
[#6121](https://github.com/ReviewStage/luke/pull/6121),
[#6124](https://github.com/ReviewStage/luke/pull/6124))

![The Invite emails agent close up, Working… 20s into a turn after Dean asked for a plain-text fallback, with three messages queued over its message box below #216, the second under the pointer offering Steer, Edit, and Delete.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.24.0/queue-a-message-behind-a-turn.png)

### Tool calls in plain words

An agent's tool calls read as words rather than JSON: their input and output
as plain lines, a command as one Terminal card with what it printed, and a
message to another agent as a quote. A call names the file it read or wrote,
the page it fetched, or the plan, thread, task, or pull request it made by its
chip, which opens it, and a bare web address in an agent's words is a chip
naming its site.
([#6005](https://github.com/ReviewStage/luke/pull/6005),
[#6010](https://github.com/ReviewStage/luke/pull/6010),
[#6013](https://github.com/ReviewStage/luke/pull/6013),
[#6015](https://github.com/ReviewStage/luke/pull/6015))

### A faster Inbox

The Inbox comes back in its first frame just as you left it, its rows,
scroll, view, and search in place, and draws a thread the moment you press its
row or step to it with K and J. Luke draws only the rows in view, so a long
list stays smooth, and what you mark read, answer, or send shows at once while
Luke confirms it.
([#6034](https://github.com/ReviewStage/luke/pull/6034),
[#6038](https://github.com/ReviewStage/luke/pull/6038),
[#6040](https://github.com/ReviewStage/luke/pull/6040),
[#6061](https://github.com/ReviewStage/luke/pull/6061),
[#6067](https://github.com/ReviewStage/luke/pull/6067),
[#6068](https://github.com/ReviewStage/luke/pull/6068),
[#6073](https://github.com/ReviewStage/luke/pull/6073))

### Chapters under one bar

A pull request's Chapters view puts each chapter under one bar: its title and
risk, a Viewed box counting its files, a "1 of 8" pager beside ← and →, and
the file list's own view options. The rail lists chapters as the Inbox lists
threads, with the lines each changes and its review threads, and a chapter's
summary folds under its heading, each key change a file pill that brings its
lines into view.
([#6096](https://github.com/ReviewStage/luke/pull/6096),
[#6101](https://github.com/ReviewStage/luke/pull/6101),
[#6102](https://github.com/ReviewStage/luke/pull/6102),
[#6108](https://github.com/ReviewStage/luke/pull/6108),
[#6137](https://github.com/ReviewStage/luke/pull/6137),
[#6144](https://github.com/ReviewStage/luke/pull/6144),
[#6148](https://github.com/ReviewStage/luke/pull/6148))

### One shape for every hover card

Every hover card opens the same way: its subject's mark, its name with a line
under it, and its age or how it ended in the corner, and a row's card hangs
beside the row. A pull request shows one card wherever it appears, listing
every reviewer and where each stands; a task's card reads like its card on
the Tasks page's Columns; an agent's card says who started it and when; and a
finished turn's "Worked for" card gives its clock and its tokens.
([#5861](https://github.com/ReviewStage/luke/pull/5861),
[#5863](https://github.com/ReviewStage/luke/pull/5863),
[#5864](https://github.com/ReviewStage/luke/pull/5864),
[#5865](https://github.com/ReviewStage/luke/pull/5865),
[#5866](https://github.com/ReviewStage/luke/pull/5866),
[#5868](https://github.com/ReviewStage/luke/pull/5868),
[#5869](https://github.com/ReviewStage/luke/pull/5869),
[#5870](https://github.com/ReviewStage/luke/pull/5870),
[#5871](https://github.com/ReviewStage/luke/pull/5871),
[#5876](https://github.com/ReviewStage/luke/pull/5876))

### Improvements

- A task's head reads as a path of its repository, parent, and key over its
  title, then its status, priority, and assignee on one line, then "Edited 2h
  ago", whose time opens Version history, above a folded Agents group
  ([#6104](https://github.com/ReviewStage/luke/pull/6104))
- The sidebar's Tasks opens on your own tasks to do and in progress, newest
  updated first, its View options down to Group by and Assigned to, and its
  head carries a New section button in place of its ⋯
  ([#6089](https://github.com/ReviewStage/luke/pull/6089),
  [#6123](https://github.com/ReviewStage/luke/pull/6123))
- New section and a section's Rename name the section in place in the sidebar,
  and its icon comes from a popover that searches icons and emoji together
  ([#6155](https://github.com/ReviewStage/luke/pull/6155))
- When you or an agent mark a task Done, Luke archives its agents, a working
  one once its turn ends, and moving the task off Done, Undo included, brings
  them back
  ([#6145](https://github.com/ReviewStage/luke/pull/6145),
  [#6154](https://github.com/ReviewStage/luke/pull/6154))
- In an agent's transcript, every message but yours, a teammate's, an
  automation's, Luke's, or another agent's, stands at the left under its
  sender's name, with its time and actions beneath it
  ([#6011](https://github.com/ReviewStage/luke/pull/6011),
  [#6055](https://github.com/ReviewStage/luke/pull/6055))
- A GitHub review, comment, or check run in an agent's transcript is a closed
  card saying who did what to which pull request, such as "2 of 3 checks
  failed on #214", that opens on the reviewer's words or each check's result
  ([#6012](https://github.com/ReviewStage/luke/pull/6012),
  [#6021](https://github.com/ReviewStage/luke/pull/6021),
  [#6128](https://github.com/ReviewStage/luke/pull/6128))
- A code block in an agent's message is headed by its language's name, such
  as TypeScript or Shell, and its file icon
  ([#6007](https://github.com/ReviewStage/luke/pull/6007))
- A pull request's chip names its number, its state, and its colored mark,
  leaving its title to its hover card and to rows with room for it
  ([#6016](https://github.com/ReviewStage/luke/pull/6016))
- Agents write every pull request they name as a mention, which draws as a
  chip, even one they know only by its number
  ([#5857](https://github.com/ReviewStage/luke/pull/5857))
- Any agent, one on no task or an automation's included, can edit another
  task's plan in its workspace, look at its pictures, and reply to, resolve,
  or reopen its comments, its transcript row opening the task it acted on
  ([#6088](https://github.com/ReviewStage/luke/pull/6088),
  [#6099](https://github.com/ReviewStage/luke/pull/6099))
- A failure wears one mark everywhere, a red circled exclamation in place of
  the triangle, and a failed call's mark in a transcript stands right after
  its name rather than at the row's end
  ([#6008](https://github.com/ReviewStage/luke/pull/6008))
- An error notice, and an error drawn in place such as a load or save that
  failed, offers Copy details, which copies what went wrong with Luke's
  version and the report's id for you to paste into a bug report
  ([#5977](https://github.com/ReviewStage/luke/pull/5977),
  [#5986](https://github.com/ReviewStage/luke/pull/5986))
- An agent's MCP popover heads its servers with Luke's own tools under Built
  in, each listed under its group, and says why run_on_mac is off, with Open
  Settings where Settings › This Mac turned it off
  ([#5846](https://github.com/ReviewStage/luke/pull/5846))
- The prompt before an agent runs a command on your Mac calls its middle
  answer Allow all commands and says it lets every agent run commands without
  asking until you change Settings › This Mac
  ([#6043](https://github.com/ReviewStage/luke/pull/6043))
- A started agent's message box asks you to "Send a follow up" again, and a
  new agent's to "Ask to make changes", in place of "Message" and its name
  ([#5911](https://github.com/ReviewStage/luke/pull/5911))
- Every Inbox row leads with its task or agent in bold on its first line, the
  time at that line's end, then its title and preview, and the open row is
  tinted in the accent color, in place of the view menu's Second line switch
  ([#6003](https://github.com/ReviewStage/luke/pull/6003),
  [#6019](https://github.com/ReviewStage/luke/pull/6019),
  [#6083](https://github.com/ReviewStage/luke/pull/6083))
- The Inbox's view menu comes down to Show (Open or All) and Addressed to
  (Anyone, Me, or a teammate), listing threads flat and newest first in place
  of Group by and Order by
  ([#6086](https://github.com/ReviewStage/luke/pull/6086))
- Mark all as read moves from the Inbox's View options to a ⋯ and right-click
  menu on the sidebar's Inbox row, ⌘K, and a phone's ⋯, and a task's Inbox tab
  lists every thread with no View options
  ([#6093](https://github.com/ReviewStage/luke/pull/6093),
  [#6109](https://github.com/ReviewStage/luke/pull/6109))
- A reply in an Inbox thread or a plan comment thread leaves its box at once,
  marked Sending, so you can write the next while it goes, and one Luke didn't
  hear back on says to try again and reaches the agent only once
  ([#5908](https://github.com/ReviewStage/luke/pull/5908),
  [#6062](https://github.com/ReviewStage/luke/pull/6062),
  [#6095](https://github.com/ReviewStage/luke/pull/6095),
  [#6100](https://github.com/ReviewStage/luke/pull/6100))
- A thread resolved without an answer ends in a line saying who resolved it
  and when, with their face, as a resolved plan comment does
  ([#6064](https://github.com/ReviewStage/luke/pull/6064))
- With nothing chosen in the Inbox, J chooses the first item and K the last,
  as the empty pane beside the list now says
  ([#5922](https://github.com/ReviewStage/luke/pull/5922))
- The Inbox keeps listing an agent with no task, such as an automation's, once
  its threads settle, and a settled thread you haven't read still waits on you
  ([#5872](https://github.com/ReviewStage/luke/pull/5872))
- An agent's own page has an Inbox tab in its side panel, as a task's does,
  and an Inbox call in its transcript opens that tab on its thread
  ([#5874](https://github.com/ReviewStage/luke/pull/5874))
- The agent's chip in an Inbox reply box's Send as a new thread opens that
  agent rather than ticking the box
  ([#6115](https://github.com/ReviewStage/luke/pull/6115))
- On an agent with no task, @ offers the pages it showed and the pull request
  it opened, and a GitHub link to its pull request opens its Pull request tab
  rather than the browser
  ([#5873](https://github.com/ReviewStage/luke/pull/5873))
- An agent you pin from a task stays pinned on your account, wherever you sign
  in, rather than on this Mac alone, and an agent's own page pins its tabs to
  the sidebar too ([#5875](https://github.com/ReviewStage/luke/pull/5875))
- ⌘K lists your workspace's automations under Automations, found by name, by
  what fires them, or by their task's name, and opens the one you choose
  ([#5912](https://github.com/ReviewStage/luke/pull/5912))
- Chapters split a large pull request rather than refusing it as too big, and
  read past the schema snapshots Drizzle writes beside each migration
  ([#6075](https://github.com/ReviewStage/luke/pull/6075),
  [#6079](https://github.com/ReviewStage/luke/pull/6079))
- The Pull request tab's Run moves from beside its merge control into the side
  panel's ⋯ as Run on this Mac, as on a phone
  ([#6130](https://github.com/ReviewStage/luke/pull/6130))
- A plan saved while you have it open redraws in place at once, rather than
  typing in the change behind a caret that held back its comments,
  checkboxes, and dates
  ([#6056](https://github.com/ReviewStage/luke/pull/6056))
- On a phone, a searchable menu, such as the model or repository chip or a
  Settings picker, rises as a sheet from the bottom of the window and raises
  no keyboard until you tap its field
  ([#6022](https://github.com/ReviewStage/luke/pull/6022))
- On a phone, Inbox rows leave out their ⋯, their menu a long press away
  ([#6047](https://github.com/ReviewStage/luke/pull/6047))
- Stripe joins Settings › Integrations, so agents can read and change your
  customers, payments, subscriptions, and invoices, a refund or other movement
  of money waiting for your approval in Stripe
  ([#6112](https://github.com/ReviewStage/luke/pull/6112))

### Fixes

- Fixed an account with only Codex connected defaulting to Opus, so every
  Start was refused with "Connect Claude", and Fast choosing a model none of
  its keys paid for
  ([#6018](https://github.com/ReviewStage/luke/pull/6018),
  [#6020](https://github.com/ReviewStage/luke/pull/6020))
- Fixed New task starting on the default model it read when its card opened,
  rather than the one you had set since, when you left its model chip
  untouched ([#6017](https://github.com/ReviewStage/luke/pull/6017))
- Fixed New task, opened again before a start answered, holding the words you
  had just sent, and a slow start pulling you back to its task after you moved
  on ([#5714](https://github.com/ReviewStage/luke/pull/5714))
- Fixed an agent whose start or launch failed before its first turn being
  left as though it had never started, rather than showing a failed turn
  ([#5969](https://github.com/ReviewStage/luke/pull/5969),
  [#5972](https://github.com/ReviewStage/luke/pull/5972))
- Fixed the first message after a Stop sometimes getting no reply and no error
  ([#6132](https://github.com/ReviewStage/luke/pull/6132))
- Fixed a message sent to an agent waiting to show its time, its working line
  counting from the turn before ("Starting… 1h 3m"), and a message steering a
  turn drawing that turn as finished
  ([#6127](https://github.com/ReviewStage/luke/pull/6127))
- Fixed a turn's fold of tool calls wearing a red failed mark when the agent
  went on past the failed call and finished
  ([#6173](https://github.com/ReviewStage/luke/pull/6173))
- Fixed an agent that posted a to-do and then marked its task done
  withdrawing the to-do before you could answer it
  ([#6138](https://github.com/ReviewStage/luke/pull/6138))
- Fixed an agent on a task your GitHub access keeps from you still opening,
  and taking your messages, from a link to it
  ([#5812](https://github.com/ReviewStage/luke/pull/5812))
- Fixed a pull request in the merge queue showing as open on its task's row
  icon, and in the Pull request tab's pill until the tab finished loading
  ([#6111](https://github.com/ReviewStage/luke/pull/6111),
  [#6134](https://github.com/ReviewStage/luke/pull/6134))
- Fixed the Pull request tab's Chapters waiting on several requests to GitHub
  before showing anything, even on a pull request with none
  ([#5858](https://github.com/ReviewStage/luke/pull/5858))
- Fixed an update you hadn't read leaving your Inbox and its count when its
  task was marked done or canceled or its agent archived
  ([#6082](https://github.com/ReviewStage/luke/pull/6082))
- Fixed the Inbox's rows keeping their order for as long as it stood open,
  rather than sorting anew once the pointer leaves the list
  ([#5753](https://github.com/ReviewStage/luke/pull/5753))
- Fixed hovering or choosing an Inbox row cutting its title short behind Mark
  as read and Resolve without answering, which stay in its ⋯ and right-click
  menus ([#5920](https://github.com/ReviewStage/luke/pull/5920))
- Fixed the keyboard losing its place when the Inbox pager's arrows reached
  either end of the list
  ([#5910](https://github.com/ReviewStage/luke/pull/5910))
- Fixed an empty Inbox saying "Nothing needs you" twice, in its list and in
  the pane beside it ([#6044](https://github.com/ReviewStage/luke/pull/6044))
- Fixed an Inbox answer box that couldn't load offering no Retry, short of
  reloading the window
  ([#6042](https://github.com/ReviewStage/luke/pull/6042))
- Fixed a screen reader reading out an Inbox row's whole latest message, code
  blocks and all, and losing its Unread once focus reached the row's ⋯
  ([#6052](https://github.com/ReviewStage/luke/pull/6052))
- Fixed an Inbox ask's numbered choices showing their number keys on a phone,
  where they wrapped onto a line of their own
  ([#5909](https://github.com/ReviewStage/luke/pull/5909))
- Fixed an empty rounded tile standing in for an agent's mark at the head of
  its messages and in the Inbox's Send as a new thread chip
  ([#6045](https://github.com/ReviewStage/luke/pull/6045))
- Fixed a hover card, such as a sidebar task's, never showing while the
  pointer rested on its cut-short name
  ([#5777](https://github.com/ReviewStage/luke/pull/5777))
- Fixed the submenus of Filter, View options, and other menus vanishing as
  you moved the pointer diagonally toward them
  ([#6087](https://github.com/ReviewStage/luke/pull/6087))
- Fixed the shortcut, face, or note at the end of a menu row, such as the
  model picker's Connect …, stopping a column short of the edge in a list with
  a ticked row ([#5856](https://github.com/ReviewStage/luke/pull/5856))
- Fixed code in the dark appearance standing on a bluer ground than the page
  around it, and a failed agent's last line reading "Failed" before its reason
  arrived ([#6006](https://github.com/ReviewStage/luke/pull/6006))
- Fixed the format toolbar standing far above the message box after you
  selected all of a long draft scrolled inside it
  ([#5978](https://github.com/ReviewStage/luke/pull/5978))
- Fixed a picture flashing zoomed in as you stepped through pictures in the
  viewer ([#6098](https://github.com/ReviewStage/luke/pull/6098))
- Fixed a Settings row on a phone squeezing its name to a letter a line beside
  two wide buttons, as Workspace connections' GitHub row did
  ([#6023](https://github.com/ReviewStage/luke/pull/6023))
- Fixed the sidebar's trailing buttons, counts, and times standing a few
  pixels off one another's columns
  ([#6129](https://github.com/ReviewStage/luke/pull/6129))
- Fixed a file header's chevron in Changes, Files changed, and Chapters
  standing nearer its card's edge than the Viewed box at its other end
  ([#6153](https://github.com/ReviewStage/luke/pull/6153))

### Misc

- Moved Skills behind Settings › Experimental: until you turn it on,
  Settings › Skills, the / list in an agent's message box, and your installed
  skills are hidden, while agents still read a repository's own skills
  ([#6053](https://github.com/ReviewStage/luke/pull/6053))
- Updated Luke's words to say "agent" where they said "coding agent", such as
  a transcript's "Started an agent", Settings › Agents, and the terminal picker
  ([#5879](https://github.com/ReviewStage/luke/pull/5879))
- Removed a task's Open on GitHub, which opened only its repository's home
  page, and the ⋯ on a pull request's description, whose Copy GitHub link
  moves to the Pull request tab's ⋯
  ([#6152](https://github.com/ReviewStage/luke/pull/6152))
- Removed the Next bar under a settled Inbox thread, while J and K still step
  through the list
  ([#6105](https://github.com/ReviewStage/luke/pull/6105))
- Removed swiping an Inbox row to mark it read or unread, which its hover
  button, its menu, and U still do
  ([#5903](https://github.com/ReviewStage/luke/pull/5903))
- Removed the Inbox rows' media previews and the view menu's Media previews
  switch ([#6000](https://github.com/ReviewStage/luke/pull/6000))
- Removed ⌥↓ into a hover card and a row menu's Show details, so a hover card
  is again a preview under the pointer, which a long press opens on a phone
  ([#5893](https://github.com/ReviewStage/luke/pull/5893))
- Updated PRIVACY.md to say that Luke's error reports name your Luke account
  by its id, include the errors the app shows you, and carry the ids and trace
  a request was logged under
  ([#5968](https://github.com/ReviewStage/luke/pull/5968),
  [#5973](https://github.com/ReviewStage/luke/pull/5973),
  [#5975](https://github.com/ReviewStage/luke/pull/5975),
  [#5976](https://github.com/ReviewStage/luke/pull/5976))
- Updated PRIVACY.md for session replay, which records only while you're
  signed in and is filed under your name and email, and for usage counts, each
  labeled with the platform it came from
  ([#6046](https://github.com/ReviewStage/luke/pull/6046),
  [#6048](https://github.com/ReviewStage/luke/pull/6048),
  [#6049](https://github.com/ReviewStage/luke/pull/6049),
  [#6050](https://github.com/ReviewStage/luke/pull/6050),
  [#6051](https://github.com/ReviewStage/luke/pull/6051))

## 0.23.0 — 2026-10-28

### The Browser tab

Watch an agent's cloud browser live in a Browser tab beside your plan, its
pointer drawn as it clicks and types, and press Take over to sign in or steer
it with back, forward, reload, and the address bar, then Hand back. A task's
side panel holds every tab its agents have open, an agent's own page holds
that agent's, and New browser tab, from the panel's "+" or ⌘K, opens an
address in an agent's browser for you.
([#5695](https://github.com/ReviewStage/luke/pull/5695),
[#5794](https://github.com/ReviewStage/luke/pull/5794))

![The side panel filling the window on a Browser tab beside the plan's, the Invite emails agent's cloud browser showing Relay's Join acme on Relay page at acme.relay.dev with the agent's pointer on Accept invite, under the address bar, Invite emails is using this tab, and Take over.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.23.0/the-browser-tab.png)

### One mark for how a task stands

Every task row, in the sidebar, Recent, ⌘K, and the Tasks page's List and
Columns, wears one icon for how its agents stand: failed as a red triangle,
working, or its pull request in GitHub's color, a closed one included. It
takes the place of the Tasks page's working count and pull request chips.
([#5601](https://github.com/ReviewStage/luke/pull/5601),
[#5605](https://github.com/ReviewStage/luke/pull/5605),
[#5636](https://github.com/ReviewStage/luke/pull/5636),
[#5799](https://github.com/ReviewStage/luke/pull/5799))

### One menu, in one order

Every menu keeps one order, Copy link first and Permanently delete last, and
an agent's menu is the same on its tab, its row, its page, and beside an Inbox
thread, where it adds Open in task (⌘O). Copy link always copies a Luke link,
a pull request's own address is Copy GitHub link, the plan's title and
sections show a Copy link button, and a Settings row with a single act shows
it as a button.
([#5754](https://github.com/ReviewStage/luke/pull/5754),
[#5756](https://github.com/ReviewStage/luke/pull/5756),
[#5758](https://github.com/ReviewStage/luke/pull/5758),
[#5763](https://github.com/ReviewStage/luke/pull/5763),
[#5766](https://github.com/ReviewStage/luke/pull/5766),
[#5772](https://github.com/ReviewStage/luke/pull/5772))

### Improvements

- The sidebar, the Inbox, the task list, a task's page and transcript,
  automations, and a workspace's people update the moment a change lands, from
  another window or a teammate, rather than on Luke's next look
  ([#5666](https://github.com/ReviewStage/luke/pull/5666),
  [#5672](https://github.com/ReviewStage/luke/pull/5672),
  [#5686](https://github.com/ReviewStage/luke/pull/5686),
  [#5724](https://github.com/ReviewStage/luke/pull/5724),
  [#5725](https://github.com/ReviewStage/luke/pull/5725),
  [#5726](https://github.com/ReviewStage/luke/pull/5726),
  [#5727](https://github.com/ReviewStage/luke/pull/5727),
  [#5731](https://github.com/ReviewStage/luke/pull/5731),
  [#5796](https://github.com/ReviewStage/luke/pull/5796),
  [#5798](https://github.com/ReviewStage/luke/pull/5798))
- The Inbox draws at once when you come back to it, rather than filling in
  task by task, and stays current from one feed for your whole account
  ([#5807](https://github.com/ReviewStage/luke/pull/5807),
  [#5809](https://github.com/ReviewStage/luke/pull/5809),
  [#5818](https://github.com/ReviewStage/luke/pull/5818),
  [#5827](https://github.com/ReviewStage/luke/pull/5827))
- The sidebar's Inbox count draws in the unread blue and reads "N for you",
  counting the same threads For you lists: each question waiting on you and
  each update you haven't opened
  ([#5784](https://github.com/ReviewStage/luke/pull/5784),
  [#5825](https://github.com/ReviewStage/luke/pull/5825))
- The Dock badge and a task's count on the Tasks page count only the questions
  waiting on you, so they can reach zero
  ([#5602](https://github.com/ReviewStage/luke/pull/5602),
  [#5624](https://github.com/ReviewStage/luke/pull/5624))
- An Inbox item settles on its own once its task is marked done or canceled or
  its agent is archived
  ([#5609](https://github.com/ReviewStage/luke/pull/5609))
- A question waiting on you has × on its card to resolve it without answering
  ([#5615](https://github.com/ReviewStage/luke/pull/5615))
- An Inbox item's reply box, under an open question too, starts a new thread
  to its agent when you tick Send as a new thread, in place of the New thread
  button atop the Inbox
  ([#5757](https://github.com/ReviewStage/luke/pull/5757),
  [#5842](https://github.com/ReviewStage/luke/pull/5842))
- An ask an agent addressed to someone by name says so, "To you" or "To" with
  their face and name, on its message and its Inbox row
  ([#5665](https://github.com/ReviewStage/luke/pull/5665))
- A thread's chip leads with what it asks, a decision, a to-do, or an answer,
  rather than its agent's tile
  ([#5626](https://github.com/ReviewStage/luke/pull/5626))
- An Inbox question's Mark done, Couldn't do it, Approve, and Request changes
  wear their icons before you answer, not only after
  ([#5786](https://github.com/ReviewStage/luke/pull/5786))
- ⌘K opens and narrows at once, even over thousands of tasks and a long Inbox
  ([#5625](https://github.com/ReviewStage/luke/pull/5625),
  [#5633](https://github.com/ReviewStage/luke/pull/5633),
  [#5640](https://github.com/ReviewStage/luke/pull/5640),
  [#5651](https://github.com/ReviewStage/luke/pull/5651))
- Menu actions take one set of shortcuts: ⇧⌘C copies a link, ⌥⌘C the plan or
  an agent's concise transcript and ⌥⇧⌘C its full one, ⌥⇧⌘H opens Version
  history, ⇧⌘O opens on GitHub, ⌥⌘W closes other tabs, and U and P mark the
  focused row read and pin it
  ([#5762](https://github.com/ReviewStage/luke/pull/5762))
- A task's row menu, a group header, and a selection offer Status ▸,
  Priority ▸, and Assignee ▸ in place of Mark done and Cancel task, and S opens
  Status on the focused or chosen tasks
  ([#5797](https://github.com/ReviewStage/luke/pull/5797),
  [#5841](https://github.com/ReviewStage/luke/pull/5841))
- A row in the Tasks page's List and a Columns card show a checkbox that
  chooses them, X chooses the focused task, and the sidebar chooses tasks with
  ⌘-click and ⇧-click so a right-click acts on them all
  ([#5761](https://github.com/ReviewStage/luke/pull/5761),
  [#5845](https://github.com/ReviewStage/luke/pull/5845))
- The task's ⋯ moves from the column's toolbar to its Plan tab, with Copy
  plan, Version history, Move to section, Move to workspace, and Open on
  GitHub ([#5789](https://github.com/ReviewStage/luke/pull/5789))
- Turning off Open a task once it starts, under Settings › Account, keeps you
  where you were when New task starts a task, with a toast to open it
  ([#5850](https://github.com/ReviewStage/luke/pull/5850))
- A task's plan lists its agents at the top, working ones first, each opening
  its agent and showing its pull request as a chip
  ([#5603](https://github.com/ReviewStage/luke/pull/5603))
- A task's sidebar row turns unread when its agents finish, fail, or open a
  pull request, not only when its plan changes
  ([#5612](https://github.com/ReviewStage/luke/pull/5612))
- A task summary's Tabs, Agents, Pull requests, and Pages fold as the
  sidebar's groups do, counting what they hide, and stay folded from task to
  task ([#5741](https://github.com/ReviewStage/luke/pull/5741))
- Selecting words you can edit in a plan, or in a pull request's description,
  raises the full format toolbar rather than Comment alone
  ([#5720](https://github.com/ReviewStage/luke/pull/5720))
- The file viewer shows Previous and Next arrows beside its card and a strip of
  every file's preview beneath it
  ([#5600](https://github.com/ReviewStage/luke/pull/5600),
  [#5667](https://github.com/ReviewStage/luke/pull/5667))
- The file viewer draws a Mermaid file (.mmd or .mermaid) as its diagram, which
  you can zoom and copy like a picture
  ([#5829](https://github.com/ReviewStage/luke/pull/5829))
- In an agent's transcript, a GitHub review, comment, or failed check reads as
  a card saying who did what on the pull request, and a thread message stands
  under its thread's chip rather than as raw prompt text
  ([#5682](https://github.com/ReviewStage/luke/pull/5682),
  [#5685](https://github.com/ReviewStage/luke/pull/5685))
- An agent's transcript draws as soon as you open its tab, rather than waiting
  on its pull request, which joins once GitHub answers
  ([#5588](https://github.com/ReviewStage/luke/pull/5588))
- A task's pull request card names who opened it, with their face
  ([#5652](https://github.com/ReviewStage/luke/pull/5652))
- On a phone, the Pull request tab's Conversation filters fold into one chip
  whose menu holds Hide resolved and Hide bots with their counts
  ([#5594](https://github.com/ReviewStage/luke/pull/5594))
- An automation's finished runs leave the sidebar's Tasks, a run staying only
  while it works, failed, ended unseen, waits on you, or has a pull request
  open ([#5637](https://github.com/ReviewStage/luke/pull/5637))
- Automations, an automation's card, and its Sharing settings name who made
  it, whose GitHub access, model keys, and integrations its runs use
  ([#5639](https://github.com/ReviewStage/luke/pull/5639))
- A coding agent knows which teammate sent each message, rather than taking a
  teammate's words as its starter's
  ([#5611](https://github.com/ReviewStage/luke/pull/5611))
- An agent hears when an agent it started fails, is stopped, or is archived,
  rather than waiting on a report that will never come
  ([#5779](https://github.com/ReviewStage/luke/pull/5779),
  [#5792](https://github.com/ReviewStage/luke/pull/5792))
- A file chip or code block from an agent with no task, such as an
  automation's, opens its file in Luke
  ([#5780](https://github.com/ReviewStage/luke/pull/5780),
  [#5788](https://github.com/ReviewStage/luke/pull/5788))
- Claude Code agents search with Glob and Grep, keep a to-do list, and hand
  read-only jobs to a worker
  ([#5533](https://github.com/ReviewStage/luke/pull/5533),
  [#5563](https://github.com/ReviewStage/luke/pull/5563))
- An agent's tool descriptions say what its tools actually do
  ([#5541](https://github.com/ReviewStage/luke/pull/5541))
- Toasts stand in the window's bottom-right corner rather than rising above
  the message box ([#5630](https://github.com/ReviewStage/luke/pull/5630))

### Fixes

- Fixed a message or Stop sent to a cloud agent counting as delivered when the
  agent never read it
  ([#5781](https://github.com/ReviewStage/luke/pull/5781),
  [#5813](https://github.com/ReviewStage/luke/pull/5813))
- Fixed a Claude Code agent not taking your messages or Stop for up to an
  hour, and Stop leaving a stuck agent running
  ([#5716](https://github.com/ReviewStage/luke/pull/5716))
- Fixed a message to a cloud agent answering "Luke didn't hear back." while
  the agent was still starting or its sandbox was stopping
  ([#5728](https://github.com/ReviewStage/luke/pull/5728),
  [#5816](https://github.com/ReviewStage/luke/pull/5816),
  [#5838](https://github.com/ReviewStage/luke/pull/5838))
- Fixed a Claude Code or Codex agent's turn failing after it lost touch with
  Luke for about ten minutes
  ([#5708](https://github.com/ReviewStage/luke/pull/5708))
- Fixed editing a message to a cloud agent while it was still sending saying
  "This agent no longer exists."
  ([#5730](https://github.com/ReviewStage/luke/pull/5730))
- Fixed an agent being able to run a command on your Mac after an automation's
  event, or someone else's review or comment on its pull request, put an
  outsider's words in its conversation
  ([#5737](https://github.com/ReviewStage/luke/pull/5737),
  [#5793](https://github.com/ReviewStage/luke/pull/5793))
- Fixed an agent's commands on your Mac answering that your Mac did not say
  what they did in time, until you restarted Luke
  ([#5598](https://github.com/ReviewStage/luke/pull/5598))
- Fixed an agent doing what you asked on a thread without replying there
  ([#5653](https://github.com/ReviewStage/luke/pull/5653))
- Fixed screenshots and pages a Claude Code agent saved to its temporary
  folder never reaching you
  ([#5641](https://github.com/ReviewStage/luke/pull/5641))
- Fixed an agent's commands finding no Playwright or Chromium in its cloud
  sandbox ([#5662](https://github.com/ReviewStage/luke/pull/5662))
- Fixed opening a task freezing the app for seconds at a time
  ([#5564](https://github.com/ReviewStage/luke/pull/5564))
- Fixed the sidebar's tasks and the Tasks page loading slowly
  ([#5619](https://github.com/ReviewStage/luke/pull/5619))
- Fixed the sidebar and other live lists freezing until you relaunched Luke
  after its service briefly couldn't check your sign-in
  ([#5663](https://github.com/ReviewStage/luke/pull/5663))
- Fixed the sidebar's tasks keeping their order until you relaunched Luke,
  rather than sorting anew once the pointer leaves the sidebar
  ([#5646](https://github.com/ReviewStage/luke/pull/5646))
- Fixed a task in the sidebar jumping to the top of Updated when one of its
  agents only started a turn
  ([#5830](https://github.com/ReviewStage/luke/pull/5830))
- Fixed New task with an agent opening a stray New agent draft or the task's
  plan beside the agent
  ([#5613](https://github.com/ReviewStage/luke/pull/5613),
  [#5628](https://github.com/ReviewStage/luke/pull/5628))
- Fixed an automation's Archive finished runs archiving an agent whose pull
  request was still open
  ([#5635](https://github.com/ReviewStage/luke/pull/5635))
- Fixed a narrow Inbox opening straight onto a thread, or on a phone with its
  first row's buttons showing, and a task's Inbox tab with one thread leaving
  no way back to its list
  ([#5657](https://github.com/ReviewStage/luke/pull/5657),
  [#5748](https://github.com/ReviewStage/luke/pull/5748))
- Fixed the Inbox choosing a thread on its own when opened, then dropping back
  to its list when you opened a page from that thread
  ([#5765](https://github.com/ReviewStage/luke/pull/5765))
- Fixed an Inbox thread on a phone repeating its title in the bar above it
  ([#5746](https://github.com/ReviewStage/luke/pull/5746))
- Fixed the agent's recommendation disappearing from a yes/no ask
  ([#5749](https://github.com/ReviewStage/luke/pull/5749))
- Fixed a to-do step in an ask showing its Markdown as raw asterisks and
  backticks ([#5743](https://github.com/ReviewStage/luke/pull/5743))
- Fixed words in an Inbox ask or answer that wouldn't select or quote into a
  reply ([#5760](https://github.com/ReviewStage/luke/pull/5760))
- Fixed Send doing nothing, without saying why, on an unfinished answer
  ([#5745](https://github.com/ReviewStage/luke/pull/5745))
- Fixed the Pull request tab's + Reviewer saying "Nobody else may be asked."
  when your teammates reach the repository through its organization
  ([#5773](https://github.com/ReviewStage/luke/pull/5773))
- Fixed the Tasks page's Filter menu choosing nothing for every field but
  Status in the desktop app
  ([#5580](https://github.com/ReviewStage/luke/pull/5580))
- Fixed the rows beneath showing through the Tasks page's selection bar in the
  dark appearance ([#5833](https://github.com/ReviewStage/luke/pull/5833))
- Fixed a menu opened inside a scrolling card, such as the diff's Changed
  words menu, being cut off by that card
  ([#5656](https://github.com/ReviewStage/luke/pull/5656))
- Fixed the file tree's resize edge drawing over, and taking presses from, the
  diff's View options menu
  ([#5848](https://github.com/ReviewStage/luke/pull/5848))
- Fixed View options' rows sitting on their cards' edges, and a file's or
  page's source drawing as a gray card inside its tab
  ([#5579](https://github.com/ReviewStage/luke/pull/5579))
- Fixed ticked task lists in a pull request's description, a review comment,
  or an agent's message fading to pale gray in the light theme
  ([#5585](https://github.com/ReviewStage/luke/pull/5585))
- Fixed the Pull request tab's Conversation heading being cut mid-word on a
  phone, and its folded title sliding sideways to its Edit title pencil
  ([#5586](https://github.com/ReviewStage/luke/pull/5586),
  [#5592](https://github.com/ReviewStage/luke/pull/5592))
- Fixed the Pull request tab's folded Conversation, Checks, and Chapters icons
  naming nothing on hover in a narrow side panel
  ([#5595](https://github.com/ReviewStage/luke/pull/5595))
- Fixed the automation crumb at the head of an automation agent's page doing
  nothing when clicked in the desktop app
  ([#5627](https://github.com/ReviewStage/luke/pull/5627))
- Fixed a Mermaid flowchart with a line break in a label saying "This diagram
  could not be drawn." ([#5801](https://github.com/ReviewStage/luke/pull/5801))
- Fixed GitHub and Linear chips in a plan flickering to their bare address
  each time a section opened or closed
  ([#5705](https://github.com/ReviewStage/luke/pull/5705))
- Fixed a transcript's thread and pull request chips cutting their title short
  with room to spare
  ([#5834](https://github.com/ReviewStage/luke/pull/5834))
- Fixed a button's trailing chevron, such as the format toolbar's Turn into ▾,
  sitting above the middle of its words
  ([#5769](https://github.com/ReviewStage/luke/pull/5769))
- Fixed VoiceOver repeating an agent's past failures as you scrolled, and two
  load failures leaving you no Retry or Open Settings
  ([#5593](https://github.com/ReviewStage/luke/pull/5593))
- Fixed a screen reader announcing a row's Mark as read, Resolve without
  answering, Pin, or Mark done without the row it acts on
  ([#5692](https://github.com/ReviewStage/luke/pull/5692))
- Fixed a running turn's calls reading "3 tools called" and rewording to
  "3 tool calls" once it finished
  ([#5085](https://github.com/ReviewStage/luke/pull/5085))
- Fixed a message box's length counter writing 3420/4000 rather than
  3,420/4,000 ([#5086](https://github.com/ReviewStage/luke/pull/5086))

### Misc

- Removed voice calls: an agent's Call button, New voice chat, the call
  window, past calls in transcripts, and the tools agents used on a call,
  while Dictate stays
  ([#5704](https://github.com/ReviewStage/luke/pull/5704),
  [#5706](https://github.com/ReviewStage/luke/pull/5706),
  [#5712](https://github.com/ReviewStage/luke/pull/5712),
  [#5721](https://github.com/ReviewStage/luke/pull/5721),
  [#5736](https://github.com/ReviewStage/luke/pull/5736),
  [#5750](https://github.com/ReviewStage/luke/pull/5750),
  [#5764](https://github.com/ReviewStage/luke/pull/5764),
  [#5778](https://github.com/ReviewStage/luke/pull/5778),
  [#5803](https://github.com/ReviewStage/luke/pull/5803),
  [#5805](https://github.com/ReviewStage/luke/pull/5805),
  [#5822](https://github.com/ReviewStage/luke/pull/5822))
- Removed the side panel's Code tab and the code agents showed in it
  ([#5701](https://github.com/ReviewStage/luke/pull/5701),
  [#5703](https://github.com/ReviewStage/luke/pull/5703),
  [#5735](https://github.com/ReviewStage/luke/pull/5735))
- Removed the task whiteboard and its Board tab in the side panel
  ([#5700](https://github.com/ReviewStage/luke/pull/5700),
  [#5701](https://github.com/ReviewStage/luke/pull/5701),
  [#5742](https://github.com/ReviewStage/luke/pull/5742))
- Removed linking issues to a task: the task page's Linked issues, New task's
  Issue chip, and the issue tags on Columns cards
  ([#5698](https://github.com/ReviewStage/luke/pull/5698),
  [#5701](https://github.com/ReviewStage/luke/pull/5701),
  [#5759](https://github.com/ReviewStage/luke/pull/5759))
- Removed the plan template and Settings › Plan template, so a new plan starts
  empty ([#5723](https://github.com/ReviewStage/luke/pull/5723))
- Removed the workspace Linear connection, so agents use each member's own
  Linear connection
  ([#5771](https://github.com/ReviewStage/luke/pull/5771))
- Removed the task toolbar's Start, since the "+" menu's New agent starts an
  agent ([#5566](https://github.com/ReviewStage/luke/pull/5566))
- Added screenshots to the 0.20.0, 0.21.0, and 0.22.0 entries
  ([#5717](https://github.com/ReviewStage/luke/pull/5717))
- Updated PRIVACY.md to say which Inbox questions the sidebar and the Dock
  count ([#5610](https://github.com/ReviewStage/luke/pull/5610))

## 0.22.0 — 2026-10-26

### Menus rise from the bottom on a phone

On a phone, or in a window small enough to draw the phone layout, a row's ⋯,
a long press, and a right-click open their menu as a sheet from the bottom of
the screen, every item in reach, rather than a menu floating over the page.
([#5552](https://github.com/ReviewStage/luke/pull/5552))

![Luke's web app in Safari on an iPhone, its Tasks page dimmed under a sheet risen from the bottom for Rotate webhook signing secrets: Copy link, Mark as unread, Rename, Version history, Pin, Mark done, Cancel task, Move to section, Change repository, Open on GitHub, and Permanently delete, each a full-width row.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.22.0/menus-rise-from-the-bottom-on-a-phone.png)

### Long transcripts stay fast

An agent that has run for days, thousands of tool calls and dozens of workers
long, scrolls and streams as smoothly as a fresh one: Luke draws only the part
of a long turn you can see, and a row arriving no longer restyles the whole
window.
([#5499](https://github.com/ReviewStage/luke/pull/5499),
[#5503](https://github.com/ReviewStage/luke/pull/5503))

### Improvements

- A Claude Code agent's to-dos draw as its docked to-do list, as other agents'
  do ([#5555](https://github.com/ReviewStage/luke/pull/5555))
- Claude Code and Codex agents hear what was said on a call, your time, and
  what changed on their task, as Luke's own agents do
  ([#5549](https://github.com/ReviewStage/luke/pull/5549))
- An agent working without a repository can write files
  ([#5539](https://github.com/ReviewStage/luke/pull/5539))
- An Inbox chip in a transcript opens its item in its task's Inbox tab
  ([#5532](https://github.com/ReviewStage/luke/pull/5532))
- Settings on a phone or a small window names its page in the bar beside Back,
  with no empty band under it
  ([#5495](https://github.com/ReviewStage/luke/pull/5495))
- A row's ⋯ lights only its dots, and on the web a row whose menu is open
  wears a softer outline ([#5553](https://github.com/ReviewStage/luke/pull/5553))
- Automations and Runs rows look and light like every other list's, and an
  automation agent's run bar is a bar like every tab's
  ([#5526](https://github.com/ReviewStage/luke/pull/5526),
  [#5520](https://github.com/ReviewStage/luke/pull/5520),
  [#5531](https://github.com/ReviewStage/luke/pull/5531))
- New thread's Subject sits on the same ground as its message box, and Link
  issue stands at the title's edge
  ([#5527](https://github.com/ReviewStage/luke/pull/5527))

### Fixes

- Fixed a message to a finished agent looking sent when it never reached the
  agent ([#5550](https://github.com/ReviewStage/luke/pull/5550))
- Fixed a Claude Code or Codex agent starting a second agent or sending a
  message twice when it retried
  ([#5548](https://github.com/ReviewStage/luke/pull/5548))
- Fixed Claude Code and Codex agents editing the plan past the cap on notes a
  turn ([#5540](https://github.com/ReviewStage/luke/pull/5540))
- Fixed an agent's worker being able to push or write to GitHub
  ([#5554](https://github.com/ReviewStage/luke/pull/5554))
- Fixed an agent sending a call's last, unheard line as though it was spoken
  ([#5542](https://github.com/ReviewStage/luke/pull/5542))
- Fixed Run now on an automation promising its agent an event that never
  came ([#5538](https://github.com/ReviewStage/luke/pull/5538))
- Fixed an agent starting from a long conversation working from a cut-off
  summary of it ([#5535](https://github.com/ReviewStage/luke/pull/5535))
- Fixed a log scrolling away from its newest line on its own
  ([#5492](https://github.com/ReviewStage/luke/pull/5492),
  [#5524](https://github.com/ReviewStage/luke/pull/5524))
- Fixed a path cutting its crumbs short when it had room to fold them
  ([#5547](https://github.com/ReviewStage/luke/pull/5547))
- Fixed a tab narrowing while its menu was open
  ([#5522](https://github.com/ReviewStage/luke/pull/5522))

### Misc

- Updated screen copy to cut lines that describe rather than instruct
  ([#5506](https://github.com/ReviewStage/luke/pull/5506))

## 0.21.0 — 2026-10-25

### Undo, not "Are you sure?"

An act you can take back that touches only you now happens at once and offers
Undo: deleting a section, renaming or archiving an agent, flipping an
automation on or off, resetting the plan template, signing out, and starting a
call while another stands. Luke asks first only where the act reaches others,
its act in the accent, or cannot be undone, its act in red, and inside a
Settings dialog it asks in the dialog's own foot.
([#4998](https://github.com/ReviewStage/luke/pull/4998),
[#5051](https://github.com/ReviewStage/luke/pull/5051),
[#5061](https://github.com/ReviewStage/luke/pull/5061),
[#5063](https://github.com/ReviewStage/luke/pull/5063),
[#5080](https://github.com/ReviewStage/luke/pull/5080),
[#5089](https://github.com/ReviewStage/luke/pull/5089),
[#5099](https://github.com/ReviewStage/luke/pull/5099),
[#5112](https://github.com/ReviewStage/luke/pull/5112),
[#5159](https://github.com/ReviewStage/luke/pull/5159),
[#5174](https://github.com/ReviewStage/luke/pull/5174),
[#5177](https://github.com/ReviewStage/luke/pull/5177),
[#5185](https://github.com/ReviewStage/luke/pull/5185),
[#5197](https://github.com/ReviewStage/luke/pull/5197),
[#5209](https://github.com/ReviewStage/luke/pull/5209),
[#5264](https://github.com/ReviewStage/luke/pull/5264))

### Select several at once

Choose tasks on the Tasks page and items in the Inbox the way a Mac list does,
with ⌘-click, ⇧-click, ⇧↑ and ⇧↓, ⌘A, and Esc. A bar at the foot of the Tasks
page marks the chosen tasks done, sets their status, or moves them to a
section, with Undo, a right-click inside a selection acts on every task in it,
and the Inbox marks its chosen items read or resolves them together.
([#5052](https://github.com/ReviewStage/luke/pull/5052),
[#5067](https://github.com/ReviewStage/luke/pull/5067),
[#5092](https://github.com/ReviewStage/luke/pull/5092),
[#5124](https://github.com/ReviewStage/luke/pull/5124))

![The Tasks page's List, close up, with four Todo tasks chosen and the bar at its foot reading 4 selected, Mark done, Set status, Move to section, and Clear.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.21.0/select-several-at-once.png)

### Nothing you write is lost

Esc, closing, or clicking away keeps your words in a message's Edit box, a
plan comment, a review reply, New thread, and Settings fields, and closing a
draft agent's tab offers Undo. Luke asks before it quits, restarts to update,
signs out, or closes a web tab while unsaved words, a call, or a Mac terminal
would be lost, and before an edited message cuts the ones after it. A
teammate's plan edit reaches your open editor, a conflict names who wrote it,
and Keep mine lays your change over theirs.
([#4952](https://github.com/ReviewStage/luke/pull/4952),
[#4953](https://github.com/ReviewStage/luke/pull/4953),
[#4954](https://github.com/ReviewStage/luke/pull/4954),
[#4956](https://github.com/ReviewStage/luke/pull/4956),
[#4966](https://github.com/ReviewStage/luke/pull/4966),
[#4974](https://github.com/ReviewStage/luke/pull/4974),
[#4977](https://github.com/ReviewStage/luke/pull/4977),
[#4978](https://github.com/ReviewStage/luke/pull/4978),
[#4980](https://github.com/ReviewStage/luke/pull/4980),
[#4983](https://github.com/ReviewStage/luke/pull/4983),
[#4986](https://github.com/ReviewStage/luke/pull/4986),
[#4987](https://github.com/ReviewStage/luke/pull/4987),
[#4990](https://github.com/ReviewStage/luke/pull/4990),
[#4993](https://github.com/ReviewStage/luke/pull/4993),
[#4995](https://github.com/ReviewStage/luke/pull/4995))

### When something fails, Luke says so

A list, picker, or Settings row whose read failed says it could not be read,
with Retry, rather than showing an empty list or a ring that never stops, and
a failed refresh keeps the last good rows. A press your Mac refuses raises a
toast, live updates say when they break and catch up after sleep, and a
window that crashes or cannot draw offers Reload rather than staying blank.
Voice failures, a refused or unfunded OpenAI key, and a failed sign-in each
say why and what to do.
([#4950](https://github.com/ReviewStage/luke/pull/4950),
[#4955](https://github.com/ReviewStage/luke/pull/4955),
[#4957](https://github.com/ReviewStage/luke/pull/4957),
[#4958](https://github.com/ReviewStage/luke/pull/4958),
[#4960](https://github.com/ReviewStage/luke/pull/4960),
[#4963](https://github.com/ReviewStage/luke/pull/4963),
[#4964](https://github.com/ReviewStage/luke/pull/4964),
[#4965](https://github.com/ReviewStage/luke/pull/4965),
[#4968](https://github.com/ReviewStage/luke/pull/4968),
[#4969](https://github.com/ReviewStage/luke/pull/4969),
[#4970](https://github.com/ReviewStage/luke/pull/4970),
[#4971](https://github.com/ReviewStage/luke/pull/4971),
[#4972](https://github.com/ReviewStage/luke/pull/4972),
[#4975](https://github.com/ReviewStage/luke/pull/4975),
[#4976](https://github.com/ReviewStage/luke/pull/4976),
[#4979](https://github.com/ReviewStage/luke/pull/4979),
[#4981](https://github.com/ReviewStage/luke/pull/4981),
[#4984](https://github.com/ReviewStage/luke/pull/4984),
[#4985](https://github.com/ReviewStage/luke/pull/4985),
[#4988](https://github.com/ReviewStage/luke/pull/4988),
[#4991](https://github.com/ReviewStage/luke/pull/4991),
[#4992](https://github.com/ReviewStage/luke/pull/4992))

### Automation runs

Automations has a Runs tab beside its list, every run of your workspace's
automations newest first, archived ones among them, with Running and Failed
counts, and the sidebar's Automations row counts the runs still working. An
automation's agent page leads with Automations › its automation › the agent,
and its arrows step through that automation's runs.
([#5422](https://github.com/ReviewStage/luke/pull/5422),
[#5448](https://github.com/ReviewStage/luke/pull/5448),
[#5450](https://github.com/ReviewStage/luke/pull/5450),
[#5459](https://github.com/ReviewStage/luke/pull/5459))

![Automations on its Runs tab over the whole window: acme's runs newest first, three working and two failed, fired by Sentry issues and alerts, schedules, GitHub, and a webhook, with Running 3 and Failed 2 beside All and the sidebar's Automations row counting 3.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.21.0/automation-runs.png)

### Write on pull requests as you write plans

Click into a pull request's description in its tab to edit it in place, and
write review comments in the plan's editor, with its toolbar, / menu, and
shortcuts, and a Suggestion block in a line comment.
([#4937](https://github.com/ReviewStage/luke/pull/4937),
[#4940](https://github.com/ReviewStage/luke/pull/4940))

### Tabs on the window's frame

On a task, an agent's page, and the Inbox, the tab rows stand on the window's
frame, level with the traffic lights, and the page and the side panel each sit
in a sheet of their own beneath them. The chosen tab is a raised pill, drawn
as the sidebar's open place is.
([#5324](https://github.com/ReviewStage/luke/pull/5324),
[#4938](https://github.com/ReviewStage/luke/pull/4938))

![Teammate invitations on its Add teammate invitations agent, its tab row level with the traffic lights, beside #214's Files changed in the side panel, the page and the panel each in a sheet of its own.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.21.0/tabs-on-the-windows-frame.png)

### Menus and arrow keys on every row

Every row with a menu, in the sidebar, the Inbox, the Tasks page, Automations
and its runs, and Settings, opens it alike from its ⋯, a right-click, or the
menu key. Each list is one Tab stop that you walk with ↑ and ↓, Home, and End,
and Move up and Move down are in a reorderable row's menu, as ⇧⌘↑ and ⇧⌘↓.
⌘K and the menus read one list of commands, so a command has the same words,
icon, and shortcut everywhere.
([#5004](https://github.com/ReviewStage/luke/pull/5004),
[#5006](https://github.com/ReviewStage/luke/pull/5006),
[#5011](https://github.com/ReviewStage/luke/pull/5011),
[#5014](https://github.com/ReviewStage/luke/pull/5014),
[#5021](https://github.com/ReviewStage/luke/pull/5021),
[#5024](https://github.com/ReviewStage/luke/pull/5024),
[#5025](https://github.com/ReviewStage/luke/pull/5025),
[#5026](https://github.com/ReviewStage/luke/pull/5026),
[#5033](https://github.com/ReviewStage/luke/pull/5033),
[#5050](https://github.com/ReviewStage/luke/pull/5050),
[#5069](https://github.com/ReviewStage/luke/pull/5069),
[#5111](https://github.com/ReviewStage/luke/pull/5111),
[#5115](https://github.com/ReviewStage/luke/pull/5115))

![The sidebar, close up, with the pinned Teammate invitations row's menu open: Move up and Move down with ⇧⌘↑ and ⇧⌘↓, then Copy plan, Copy link, Unpin, Mark done, Move to section, and the rest with their shortcuts.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.21.0/menus-and-arrow-keys-on-every-row.png)

### Luke with a screen reader

VoiceOver reads an agent's reply once it is whole rather than in fragments,
says new Inbox items as they arrive, and hears every hint, menu, tab, picker,
form field, notice, and refusal from the moment focus lands, cut names read
whole. Press ⌥↓ on anything that shows a hover card to move into it and Esc to
come back, Tab into a list lands on its open row, and focus rings show only
when you use the keyboard.
([#5084](https://github.com/ReviewStage/luke/pull/5084),
[#5108](https://github.com/ReviewStage/luke/pull/5108),
[#5113](https://github.com/ReviewStage/luke/pull/5113),
[#5225](https://github.com/ReviewStage/luke/pull/5225),
[#5226](https://github.com/ReviewStage/luke/pull/5226),
[#5235](https://github.com/ReviewStage/luke/pull/5235),
[#5249](https://github.com/ReviewStage/luke/pull/5249),
[#5266](https://github.com/ReviewStage/luke/pull/5266),
[#5281](https://github.com/ReviewStage/luke/pull/5281),
[#5286](https://github.com/ReviewStage/luke/pull/5286),
[#5288](https://github.com/ReviewStage/luke/pull/5288),
[#5323](https://github.com/ReviewStage/luke/pull/5323),
[#5326](https://github.com/ReviewStage/luke/pull/5326),
[#5327](https://github.com/ReviewStage/luke/pull/5327),
[#5331](https://github.com/ReviewStage/luke/pull/5331),
[#5337](https://github.com/ReviewStage/luke/pull/5337),
[#5352](https://github.com/ReviewStage/luke/pull/5352),
[#5357](https://github.com/ReviewStage/luke/pull/5357))

### Improvements

- Every box sends on Enter and adds a line on Shift+Enter, the Inbox's and
  GitHub's included ([#5477](https://github.com/ReviewStage/luke/pull/5477),
  [#5045](https://github.com/ReviewStage/luke/pull/5045),
  [#5054](https://github.com/ReviewStage/luke/pull/5054))
- Messaging or starting an agent answers at once, Claude Code and Codex agents
  stay warm for ten minutes after a turn, and opening a task waits on fewer
  reads ([#4895](https://github.com/ReviewStage/luke/pull/4895),
  [#4925](https://github.com/ReviewStage/luke/pull/4925),
  [#4885](https://github.com/ReviewStage/luke/pull/4885),
  [#4889](https://github.com/ReviewStage/luke/pull/4889),
  [#4894](https://github.com/ReviewStage/luke/pull/4894),
  [#4891](https://github.com/ReviewStage/luke/pull/4891),
  [#4860](https://github.com/ReviewStage/luke/pull/4860),
  [#4864](https://github.com/ReviewStage/luke/pull/4864))
- Diffs, File tabs, and code cards open faster, on a script a tenth the size
  ([#4870](https://github.com/ReviewStage/luke/pull/4870))
- Luke no longer raises a toast or a macOS notification when an agent
  finishes, an Inbox item opens, or a run fails, and Settings › Notifications
  is gone ([#5454](https://github.com/ReviewStage/luke/pull/5454))
- Add a task in place from the + on a Tasks page group or column, its status,
  priority, and assignee taken from the group
  ([#5391](https://github.com/ReviewStage/luke/pull/5391))
- The Tasks page's Board is now Columns, its cards laid out like Linear's with
  a hover card on each pull request, issue, person, and agent, and hover cards
  list everything rather than cutting it short
  ([#4824](https://github.com/ReviewStage/luke/pull/4824),
  [#5154](https://github.com/ReviewStage/luke/pull/5154),
  [#5178](https://github.com/ReviewStage/luke/pull/5178),
  [#5195](https://github.com/ReviewStage/luke/pull/5195))
- The sidebar's tasks and the Tasks page hold still while you read, moving a
  row only when you act on it or change the view
  ([#5150](https://github.com/ReviewStage/luke/pull/5150),
  [#5170](https://github.com/ReviewStage/luke/pull/5170))
- Luke remembers your folds, the Comments tab's filter, and where each Tasks
  view was scrolled ([#5100](https://github.com/ReviewStage/luke/pull/5100))
- The sidebar's page rows scroll with its tasks, Pinned shows only once you
  pin something or drag a row, the Tasks heading keeps its actions for hover,
  and a workspace of one draws no unassigned mark
  ([#5430](https://github.com/ReviewStage/luke/pull/5430),
  [#5375](https://github.com/ReviewStage/luke/pull/5375),
  [#5374](https://github.com/ReviewStage/luke/pull/5374),
  [#5373](https://github.com/ReviewStage/luke/pull/5373))
- ⌘K and @ rank a row by how it matched and mark why, never make you wait on
  the search, and ⌘K lists the open task's and agent's commands and open files
  first ([#5176](https://github.com/ReviewStage/luke/pull/5176),
  [#5151](https://github.com/ReviewStage/luke/pull/5151),
  [#5218](https://github.com/ReviewStage/luke/pull/5218),
  [#5190](https://github.com/ReviewStage/luke/pull/5190),
  [#5244](https://github.com/ReviewStage/luke/pull/5244),
  [#5317](https://github.com/ReviewStage/luke/pull/5317))
- Pickers and Settings search rank what you type and mark where it matched,
  and Settings search finds every row
  ([#5297](https://github.com/ReviewStage/luke/pull/5297),
  [#5265](https://github.com/ReviewStage/luke/pull/5265))
- The Inbox's To do is now For you, and every view menu reads Group by and
  Order by ([#5192](https://github.com/ReviewStage/luke/pull/5192),
  [#5182](https://github.com/ReviewStage/luke/pull/5182))
- An Inbox row reads on three lines, its title and time, its task, and its
  preview or ask, and your reply stands in its thread while it sends
  ([#4913](https://github.com/ReviewStage/luke/pull/4913),
  [#5336](https://github.com/ReviewStage/luke/pull/5336))
- A done task is green, orange means only that something needs you, and the
  sidebar's Inbox count wears the same color
  ([#4934](https://github.com/ReviewStage/luke/pull/4934))
- The open task shows its live status, assignee, and repository, and an open
  Pull request tab re-reads its checks and merge box as its pull request moves
  ([#4962](https://github.com/ReviewStage/luke/pull/4962),
  [#4961](https://github.com/ReviewStage/luke/pull/4961))
- Reviewers, labels, and a task dropped on a Status, Priority, or Assignee
  group change at once and go back if the change is refused
  ([#5242](https://github.com/ReviewStage/luke/pull/5242),
  [#5213](https://github.com/ReviewStage/luke/pull/5213))
- A button that waits on the server shows it is working and takes no second
  press ([#5007](https://github.com/ReviewStage/luke/pull/5007),
  [#5017](https://github.com/ReviewStage/luke/pull/5017),
  [#5015](https://github.com/ReviewStage/luke/pull/5015),
  [#5039](https://github.com/ReviewStage/luke/pull/5039))
- Every block of code, in transcripts, the Inbox, and the Code tab, has one
  header and Copy code, and folds past 40 lines behind Show all
  ([#5018](https://github.com/ReviewStage/luke/pull/5018),
  [#5028](https://github.com/ReviewStage/luke/pull/5028),
  [#5044](https://github.com/ReviewStage/luke/pull/5044),
  [#5062](https://github.com/ReviewStage/luke/pull/5062),
  [#5060](https://github.com/ReviewStage/luke/pull/5060),
  [#5073](https://github.com/ReviewStage/luke/pull/5073))
- Every tool call in a transcript has its own verb and icon, an opened pull
  request reads as its own line, and a tool's pictures draw as one set of
  tiles ([#4959](https://github.com/ReviewStage/luke/pull/4959),
  [#4967](https://github.com/ReviewStage/luke/pull/4967),
  [#5303](https://github.com/ReviewStage/luke/pull/5303),
  [#5332](https://github.com/ReviewStage/luke/pull/5332))
- Luke's lines from a call, GitHub's, and other agents' stand at the left of
  an agent's transcript, with only yours on the right
  ([#5134](https://github.com/ReviewStage/luke/pull/5134))
- While a call is up, the agent box shows On call, how long it has run, and
  whether you are muted, End call is one red button everywhere, and voice
  notices show as toasts
  ([#5076](https://github.com/ReviewStage/luke/pull/5076),
  [#5040](https://github.com/ReviewStage/luke/pull/5040),
  [#5057](https://github.com/ReviewStage/luke/pull/5057))
- Every chip hangs the card its tab hangs and wears the same mark whether it
  was written as a mention or a link, and the toolbar picks up a document's
  name once you scroll past its header
  ([#4949](https://github.com/ReviewStage/luke/pull/4949),
  [#4948](https://github.com/ReviewStage/luke/pull/4948),
  [#5071](https://github.com/ReviewStage/luke/pull/5071),
  [#5053](https://github.com/ReviewStage/luke/pull/5053),
  [#5058](https://github.com/ReviewStage/luke/pull/5058))
- In a narrow panel, the file tree, the terminal's shells, and the chapter
  rail slide in and out over the tab
  ([#5023](https://github.com/ReviewStage/luke/pull/5023),
  [#5043](https://github.com/ReviewStage/luke/pull/5043))
- Dialogs, popovers, submenus, the @ and / lists, the tab switcher, and the
  find bar fade out as they close, groups and filter chips slide away with
  their rows, and the place a link lands on lights the same way everywhere
  ([#5088](https://github.com/ReviewStage/luke/pull/5088),
  [#5110](https://github.com/ReviewStage/luke/pull/5110),
  [#5098](https://github.com/ReviewStage/luke/pull/5098),
  [#5096](https://github.com/ReviewStage/luke/pull/5096),
  [#5191](https://github.com/ReviewStage/luke/pull/5191),
  [#5106](https://github.com/ReviewStage/luke/pull/5106),
  [#5118](https://github.com/ReviewStage/luke/pull/5118),
  [#5196](https://github.com/ReviewStage/luke/pull/5196),
  [#5212](https://github.com/ReviewStage/luke/pull/5212),
  [#5005](https://github.com/ReviewStage/luke/pull/5005))
- An automation's tile wears what fires it, GitHub's or Sentry's mark, a hook
  for a webhook, or a clock for a schedule, and you can delete one from its
  row ([#5141](https://github.com/ReviewStage/luke/pull/5141),
  [#5228](https://github.com/ReviewStage/luke/pull/5228))
- A line comment you are writing in Files changed survives closing the tab, a
  reload, and a relaunch
  ([#5166](https://github.com/ReviewStage/luke/pull/5166))
- Picture and video previews open as large as the window, clear of the
  traffic lights, and Previous, Next, and Close name ←, →, and Esc
  ([#5464](https://github.com/ReviewStage/luke/pull/5464),
  [#5350](https://github.com/ReviewStage/luke/pull/5350))
- A composer shows its attachments above your words, where the sent message
  shows them ([#5401](https://github.com/ReviewStage/luke/pull/5401))
- The ask before an agent runs a command on your Mac shows just the command
  beside Deny, Always allow, and Allow once, and stopping a terminal on your
  Mac or closing its tab asks first
  ([#5386](https://github.com/ReviewStage/luke/pull/5386),
  [#5252](https://github.com/ReviewStage/luke/pull/5252))
- Copy link is on a published pull request's menu and on a member in Settings
  › Workspace, the card a transcript opens on has Copy, and an invitation
  offers Copy invite link
  ([#5299](https://github.com/ReviewStage/luke/pull/5299),
  [#5240](https://github.com/ReviewStage/luke/pull/5240),
  [#5280](https://github.com/ReviewStage/luke/pull/5280))
- The person page's task, agent, and automation rows have the sidebar's
  menus, and its sidebar button reads Show my tasks in the sidebar
  ([#5307](https://github.com/ReviewStage/luke/pull/5307),
  [#5328](https://github.com/ReviewStage/luke/pull/5328))
- A model with no credential offers Connect in the model menu, Luke says when
  your default model has nothing to run it, and a missing agent key offers
  Connect Claude or Connect Codex
  ([#5219](https://github.com/ReviewStage/luke/pull/5219),
  [#5128](https://github.com/ReviewStage/luke/pull/5128))
- An expired integration says Sign-in expired with Reconnect, and a sign-in
  begun in Settings shows at once in the composer
  ([#5148](https://github.com/ReviewStage/luke/pull/5148))
- Each Settings page says whether it is kept on this Mac, with your account,
  or with your workspace, Profile is now Account, and Settings says what a
  GitHub token is for and that saving a token or key replaces the one Luke
  holds ([#5202](https://github.com/ReviewStage/luke/pull/5202),
  [#5187](https://github.com/ReviewStage/luke/pull/5187),
  [#5275](https://github.com/ReviewStage/luke/pull/5275),
  [#5236](https://github.com/ReviewStage/luke/pull/5236),
  [#5220](https://github.com/ReviewStage/luke/pull/5220),
  [#5276](https://github.com/ReviewStage/luke/pull/5276),
  [#5263](https://github.com/ReviewStage/luke/pull/5263),
  [#5223](https://github.com/ReviewStage/luke/pull/5223),
  [#5248](https://github.com/ReviewStage/luke/pull/5248),
  [#5221](https://github.com/ReviewStage/luke/pull/5221))
- Connected services are called Integrations everywhere, and a paid Claude or
  ChatGPT sign-in is a subscription, apart from Luke's plans
  ([#5272](https://github.com/ReviewStage/luke/pull/5272),
  [#5291](https://github.com/ReviewStage/luke/pull/5291),
  [#5245](https://github.com/ReviewStage/luke/pull/5245))
- Token and API key fields have Show and Hide, and an optional field says so
  ([#5035](https://github.com/ReviewStage/luke/pull/5035),
  [#5042](https://github.com/ReviewStage/luke/pull/5042),
  [#5059](https://github.com/ReviewStage/luke/pull/5059))
- The menu bar's Go menu offers ⌘K, Move Tab Left, and Move Tab Right, ⌘R
  reloads the window, and the Keyboard shortcuts page adds the keys that work
  in one place only ([#5338](https://github.com/ReviewStage/luke/pull/5338),
  [#5133](https://github.com/ReviewStage/luke/pull/5133),
  [#5309](https://github.com/ReviewStage/luke/pull/5309))
- Back and Forward list their steps from the keyboard, a tab's × names what
  it closes, and queued, unread, and a full context differ by more than
  color ([#5201](https://github.com/ReviewStage/luke/pull/5201),
  [#5204](https://github.com/ReviewStage/luke/pull/5204))
- Every phone page has at most one control in each top corner and its title
  centered, and the Inbox and every list screen open on their list
  ([#4914](https://github.com/ReviewStage/luke/pull/4914),
  [#4907](https://github.com/ReviewStage/luke/pull/4907),
  [#4912](https://github.com/ReviewStage/luke/pull/4912),
  [#5475](https://github.com/ReviewStage/luke/pull/5475))
- An agent can name an Inbox thread, which draws as its chip
  ([#5435](https://github.com/ReviewStage/luke/pull/5435))
- Revert to here and edit-and-resend name the teammates whose messages they
  would drop ([#5289](https://github.com/ReviewStage/luke/pull/5289))
- An empty plan says Write the plan, New task says that ⌘⏎ on an empty box
  starts a task with no agent, and Appearance › Diffs groups its settings as
  Files changed's View options does
  ([#5340](https://github.com/ReviewStage/luke/pull/5340),
  [#5285](https://github.com/ReviewStage/luke/pull/5285),
  [#5282](https://github.com/ReviewStage/luke/pull/5282))
- The desktop app shows the Mac's arrow over controls and the web app the
  pointing hand ([#5429](https://github.com/ReviewStage/luke/pull/5429))
- Luke purges a deleted task's or agent's conversations seven days after the
  delete, not thirty ([#5132](https://github.com/ReviewStage/luke/pull/5132))

### Fixes

- Fixed any member being able to delete a teammate's plan comment thread,
  replies and all ([#5168](https://github.com/ReviewStage/luke/pull/5168))
- Fixed a task with many agents tripping GitHub's rate limit, which left
  messages, Start, and pull request tabs failing for minutes
  ([#5460](https://github.com/ReviewStage/luke/pull/5460),
  [#5471](https://github.com/ReviewStage/luke/pull/5471),
  [#5472](https://github.com/ReviewStage/luke/pull/5472),
  [#5473](https://github.com/ReviewStage/luke/pull/5473),
  [#5474](https://github.com/ReviewStage/luke/pull/5474),
  [#5481](https://github.com/ReviewStage/luke/pull/5481))
- Fixed Luke crashing when the Inbox switched from To do to All
  ([#5396](https://github.com/ReviewStage/luke/pull/5396))
- Fixed a page that failed to load taking the whole window down
  ([#5227](https://github.com/ReviewStage/luke/pull/5227))
- Fixed a coding agent idle for over a week never starting again
  ([#5461](https://github.com/ReviewStage/luke/pull/5461))
- Fixed a Claude Code or Codex agent's sandbox stopping under a new message,
  or a command starting twice
  ([#4876](https://github.com/ReviewStage/luke/pull/4876))
- Fixed an agent failing to start on a saved API key Luke could not open, with
  only Retry and no word of why
  ([#4737](https://github.com/ReviewStage/luke/pull/4737))
- Fixed an agent's context ring reading far past full
  ([#5456](https://github.com/ReviewStage/luke/pull/5456))
- Fixed a GitHub account that Luke was uninstalled from staying tied to its
  old workspace ([#5171](https://github.com/ReviewStage/luke/pull/5171))
- Fixed the web app's shortcuts not working on Windows and Linux, where they
  now answer Ctrl and say so
  ([#5256](https://github.com/ReviewStage/luke/pull/5256))
- Fixed ⌘+, ⌘−, and ⌘0 blocking the browser's own zoom in the web app
  ([#4994](https://github.com/ReviewStage/luke/pull/4994))
- Fixed a web app tab left open across an update showing "could not be shown"
  with a Retry that never worked
  ([#5490](https://github.com/ReviewStage/luke/pull/5490))
- Fixed an open Terminal tab losing its screen and scrollback moments after it
  opened, and a connecting terminal on a phone showing a bare cursor
  ([#5321](https://github.com/ReviewStage/luke/pull/5321),
  [#5313](https://github.com/ReviewStage/luke/pull/5313))
- Fixed terminal notices unreadable in dark, and an exited shell not saying
  so ([#5403](https://github.com/ReviewStage/luke/pull/5403))
- Fixed a draft cleared from a composer when a new message arrived, or when
  your account learned its id
  ([#5406](https://github.com/ReviewStage/luke/pull/5406),
  [#5369](https://github.com/ReviewStage/luke/pull/5369))
- Fixed Cancel in Send feedback throwing the note away, and its box stopping
  at its limit without saying so
  ([#5311](https://github.com/ReviewStage/luke/pull/5311),
  [#5344](https://github.com/ReviewStage/luke/pull/5344))
- Fixed a refused rename throwing away the name you typed, and a task keeping
  the name or status you set after the service trimmed it or a teammate
  changed it ([#5139](https://github.com/ReviewStage/luke/pull/5139),
  [#5129](https://github.com/ReviewStage/luke/pull/5129))
- Fixed refused sends, marks, reads, and presses that said nothing, lost your
  words, showed a raw network error, or waited with no sign they were working
  ([#5343](https://github.com/ReviewStage/luke/pull/5343),
  [#5333](https://github.com/ReviewStage/luke/pull/5333),
  [#5341](https://github.com/ReviewStage/luke/pull/5341),
  [#5243](https://github.com/ReviewStage/luke/pull/5243),
  [#5238](https://github.com/ReviewStage/luke/pull/5238),
  [#5315](https://github.com/ReviewStage/luke/pull/5315),
  [#5230](https://github.com/ReviewStage/luke/pull/5230),
  [#5247](https://github.com/ReviewStage/luke/pull/5247),
  [#5229](https://github.com/ReviewStage/luke/pull/5229),
  [#5186](https://github.com/ReviewStage/luke/pull/5186),
  [#5181](https://github.com/ReviewStage/luke/pull/5181),
  [#5353](https://github.com/ReviewStage/luke/pull/5353))
- Fixed a diff, file, Terminal tab, or board that failed to load offering no
  Retry ([#5216](https://github.com/ReviewStage/luke/pull/5216))
- Fixed ⋯ › Rename doing nothing on a task in a wide window
  ([#5231](https://github.com/ReviewStage/luke/pull/5231))
- Fixed ⌘-click in the Changes tree not opening the file in a tab
  ([#5194](https://github.com/ReviewStage/luke/pull/5194))
- Fixed ⌘F in a transcript missing matches in calls not yet scrolled to
  ([#5251](https://github.com/ReviewStage/luke/pull/5251))
- Fixed a transcript slipping off its newest line when the window grew as
  lines arrived, and an open fold repeating its words above its body
  ([#5470](https://github.com/ReviewStage/luke/pull/5470),
  [#5126](https://github.com/ReviewStage/luke/pull/5126))
- Fixed a replayed conversation losing its tools' marks, command
  descriptions, and Copy
  ([#5304](https://github.com/ReviewStage/luke/pull/5304))
- Fixed a turn that ran out of time reading Abandoned rather than Failed
  ([#5239](https://github.com/ReviewStage/luke/pull/5239))
- Fixed chips showing the name written when a thing was mentioned, or
  Untitled, rather than its name now, and a pull request or issue chip
  reading as its raw address when GitHub did not answer
  ([#4908](https://github.com/ReviewStage/luke/pull/4908),
  [#5368](https://github.com/ReviewStage/luke/pull/5368))
- Fixed a task's Inbox count including items that wait on a teammate
  ([#4982](https://github.com/ReviewStage/luke/pull/4982))
- Fixed "Posted to your inbox" opening the whole Inbox rather than its item, a
  worker's transcript rows opening nothing, and a file mentioned in an Inbox
  item not opening ([#5160](https://github.com/ReviewStage/luke/pull/5160),
  [#5206](https://github.com/ReviewStage/luke/pull/5206),
  [#5301](https://github.com/ReviewStage/luke/pull/5301))
- Fixed an Inbox answer of no drawn in red, closed items filed as answered,
  and every row's mail button naming U
  ([#5279](https://github.com/ReviewStage/luke/pull/5279),
  [#5222](https://github.com/ReviewStage/luke/pull/5222))
- Fixed Close on a queued pull request closing it without asking
  ([#4989](https://github.com/ReviewStage/luke/pull/4989))
- Fixed Files changed sitting blank while its diff loaded, the file tree
  drawing its open file as a selection or crowding the diff out of the side
  panel, and Chapters' foot drawing over its files
  ([#5298](https://github.com/ReviewStage/luke/pull/5298),
  [#5339](https://github.com/ReviewStage/luke/pull/5339),
  [#5398](https://github.com/ReviewStage/luke/pull/5398),
  [#5442](https://github.com/ReviewStage/luke/pull/5442))
- Fixed an open plan comment card running off the window, its marks not
  following threads opened or closed while you edit, the plan's headings
  reading at two scales, and typing in a long plan slowing down
  ([#5395](https://github.com/ReviewStage/luke/pull/5395),
  [#5354](https://github.com/ReviewStage/luke/pull/5354),
  [#5224](https://github.com/ReviewStage/luke/pull/5224),
  [#5347](https://github.com/ReviewStage/luke/pull/5347))
- Fixed the plan's board keeping its old size after a resize, and running
  under its toolbars on a phone
  ([#5465](https://github.com/ReviewStage/luke/pull/5465),
  [#5446](https://github.com/ReviewStage/luke/pull/5446))
- Fixed a Tasks card's status and priority marks standing at different sizes,
  and a column that fits its cards scrolling anyway
  ([#5258](https://github.com/ReviewStage/luke/pull/5258),
  [#5314](https://github.com/ReviewStage/luke/pull/5314),
  [#5255](https://github.com/ReviewStage/luke/pull/5255))
- Fixed the Workspace page's Sentry row vanishing when it could not be read,
  and the automation editor showing a Sentry filter's problem on the wrong
  row ([#5173](https://github.com/ReviewStage/luke/pull/5173),
  [#5146](https://github.com/ReviewStage/luke/pull/5146))
- Fixed Automations' runs drawn out of line, and an automation started by an
  event reading Not scheduled
  ([#5407](https://github.com/ReviewStage/luke/pull/5407),
  [#5444](https://github.com/ReviewStage/luke/pull/5444))
- Fixed ⇧⌘M and ⇧⌘S doing nothing in the floating call window, and the mute
  button naming ⇧⌘M before macOS granted the microphone
  ([#4973](https://github.com/ReviewStage/luke/pull/4973),
  [#5200](https://github.com/ReviewStage/luke/pull/5200))
- Fixed Esc in a field ending a live call, an input method's Enter confirming
  a dialog, and Safari's input method keys reaching a dialog mid-word
  ([#4951](https://github.com/ReviewStage/luke/pull/4951),
  [#5342](https://github.com/ReviewStage/luke/pull/5342))
- Fixed focus lost to the window after a dialog's opener went away or on
  leaving Settings, and Settings dialogs not opening on their field
  ([#5172](https://github.com/ReviewStage/luke/pull/5172),
  [#5269](https://github.com/ReviewStage/luke/pull/5269),
  [#5205](https://github.com/ReviewStage/luke/pull/5205))
- Fixed pinned agent tabs, Back and Forward, and ⌃Tab showing a renamed
  thing's old name ([#5268](https://github.com/ReviewStage/luke/pull/5268))
- Fixed the default model, effort, context, and chapters model rows never
  showing Saved ([#5277](https://github.com/ReviewStage/luke/pull/5277))
- Fixed toasts covering an agent's composer, an Inbox reply box, or the
  phone's tab bar, and the call card covering a pull request's tabs on a
  phone ([#5405](https://github.com/ReviewStage/luke/pull/5405),
  [#5439](https://github.com/ReviewStage/luke/pull/5439),
  [#5463](https://github.com/ReviewStage/luke/pull/5463),
  [#5451](https://github.com/ReviewStage/luke/pull/5451),
  [#5462](https://github.com/ReviewStage/luke/pull/5462))
- Fixed code and diffs drawn oversized on an iPhone, a File tab's tree
  shifted off a phone's screen, and icons overlapping task names on the Tasks
  list in Safari on an iPad
  ([#5482](https://github.com/ReviewStage/luke/pull/5482),
  [#5487](https://github.com/ReviewStage/luke/pull/5487),
  [#5384](https://github.com/ReviewStage/luke/pull/5384))
- Fixed the composer, the to-do list, ⌘K, a dialog's buttons, and the welcome
  filling or running off a short window
  ([#5155](https://github.com/ReviewStage/luke/pull/5155),
  [#4996](https://github.com/ReviewStage/luke/pull/4996))
- Fixed screens, lists, rows, breadcrumbs, menus, and titles that split,
  folded, wrapped, or cut short by the window's width rather than their own,
  in a small window, at phone width, and in the side panel
  ([#5246](https://github.com/ReviewStage/luke/pull/5246),
  [#5233](https://github.com/ReviewStage/luke/pull/5233),
  [#5261](https://github.com/ReviewStage/luke/pull/5261),
  [#5294](https://github.com/ReviewStage/luke/pull/5294),
  [#5302](https://github.com/ReviewStage/luke/pull/5302),
  [#5312](https://github.com/ReviewStage/luke/pull/5312),
  [#5257](https://github.com/ReviewStage/luke/pull/5257),
  [#5296](https://github.com/ReviewStage/luke/pull/5296),
  [#5310](https://github.com/ReviewStage/luke/pull/5310),
  [#5308](https://github.com/ReviewStage/luke/pull/5308),
  [#5250](https://github.com/ReviewStage/luke/pull/5250),
  [#5325](https://github.com/ReviewStage/luke/pull/5325),
  [#5292](https://github.com/ReviewStage/luke/pull/5292),
  [#5232](https://github.com/ReviewStage/luke/pull/5232),
  [#5349](https://github.com/ReviewStage/luke/pull/5349),
  [#5402](https://github.com/ReviewStage/luke/pull/5402),
  [#5443](https://github.com/ReviewStage/luke/pull/5443),
  [#5466](https://github.com/ReviewStage/luke/pull/5466),
  [#5467](https://github.com/ReviewStage/luke/pull/5467),
  [#5404](https://github.com/ReviewStage/luke/pull/5404),
  [#5423](https://github.com/ReviewStage/luke/pull/5423))
- Fixed square corners atop the side panel, title-bar buttons flashing light
  on hover, the side panel's toggle and the plan's tab sitting off their
  marks, and names cut short beside the Restart pill and in a pull request's
  base branch ([#5410](https://github.com/ReviewStage/luke/pull/5410),
  [#5142](https://github.com/ReviewStage/luke/pull/5142),
  [#5131](https://github.com/ReviewStage/luke/pull/5131),
  [#4931](https://github.com/ReviewStage/luke/pull/4931),
  [#5397](https://github.com/ReviewStage/luke/pull/5397),
  [#5491](https://github.com/ReviewStage/luke/pull/5491))
- Fixed integrations, MCP servers, and folds that jumped rather than glided,
  dictation's Transcribing word arriving before its ring, and the working
  mark beside a busy agent reading as a stray dot
  ([#5274](https://github.com/ReviewStage/luke/pull/5274),
  [#5267](https://github.com/ReviewStage/luke/pull/5267),
  [#5283](https://github.com/ReviewStage/luke/pull/5283),
  [#5330](https://github.com/ReviewStage/luke/pull/5330),
  [#5351](https://github.com/ReviewStage/luke/pull/5351),
  [#5409](https://github.com/ReviewStage/luke/pull/5409))
- Fixed a sidebar task's status, a chip's kind, and a missing picture going
  unheard by a screen reader
  ([#5370](https://github.com/ReviewStage/luke/pull/5370),
  [#5355](https://github.com/ReviewStage/luke/pull/5355),
  [#5367](https://github.com/ReviewStage/luke/pull/5367))
- Fixed New thread's Subject reading as a blank, and small layout faults in
  chips, New task, Skills, Admin, and Settings rows
  ([#5468](https://github.com/ReviewStage/luke/pull/5468),
  [#5449](https://github.com/ReviewStage/luke/pull/5449),
  [#5399](https://github.com/ReviewStage/luke/pull/5399))
- Fixed icons that borrowed another meaning's glyph, and icon buttons with no
  hint or one unlike their name
  ([#5122](https://github.com/ReviewStage/luke/pull/5122),
  [#5145](https://github.com/ReviewStage/luke/pull/5145),
  [#5153](https://github.com/ReviewStage/luke/pull/5153),
  [#5161](https://github.com/ReviewStage/luke/pull/5161),
  [#5199](https://github.com/ReviewStage/luke/pull/5199),
  [#5140](https://github.com/ReviewStage/luke/pull/5140),
  [#5188](https://github.com/ReviewStage/luke/pull/5188),
  [#5125](https://github.com/ReviewStage/luke/pull/5125),
  [#5253](https://github.com/ReviewStage/luke/pull/5253),
  [#5217](https://github.com/ReviewStage/luke/pull/5217))
- Fixed headings, paths, inline code, in-app links, and the / and @ menus'
  keys drawn several ways, and version history's Back rows naming the wrong
  key ([#5130](https://github.com/ReviewStage/luke/pull/5130),
  [#5179](https://github.com/ReviewStage/luke/pull/5179),
  [#5156](https://github.com/ReviewStage/luke/pull/5156),
  [#5234](https://github.com/ReviewStage/luke/pull/5234),
  [#5254](https://github.com/ReviewStage/luke/pull/5254))
- Fixed menus, confirms, placeholders, and errors that worded one thing
  several ways, or repeated what the button beside them says
  ([#5175](https://github.com/ReviewStage/luke/pull/5175),
  [#5165](https://github.com/ReviewStage/luke/pull/5165),
  [#5183](https://github.com/ReviewStage/luke/pull/5183),
  [#5180](https://github.com/ReviewStage/luke/pull/5180),
  [#5193](https://github.com/ReviewStage/luke/pull/5193),
  [#5158](https://github.com/ReviewStage/luke/pull/5158),
  [#5144](https://github.com/ReviewStage/luke/pull/5144),
  [#5211](https://github.com/ReviewStage/luke/pull/5211),
  [#5210](https://github.com/ReviewStage/luke/pull/5210),
  [#5123](https://github.com/ReviewStage/luke/pull/5123),
  [#5198](https://github.com/ReviewStage/luke/pull/5198),
  [#5169](https://github.com/ReviewStage/luke/pull/5169),
  [#5214](https://github.com/ReviewStage/luke/pull/5214),
  [#5215](https://github.com/ReviewStage/luke/pull/5215),
  [#5184](https://github.com/ReviewStage/luke/pull/5184),
  [#5469](https://github.com/ReviewStage/luke/pull/5469),
  [#5476](https://github.com/ReviewStage/luke/pull/5476),
  [#5361](https://github.com/ReviewStage/luke/pull/5361))
- Fixed the voice's notes calling its own backend Luke
  ([#5334](https://github.com/ReviewStage/luke/pull/5334))

### Misc

- Added Open Luke on the web to tryluke.dev and the page a joined invitation
  ends on ([#5345](https://github.com/ReviewStage/luke/pull/5345))

## 0.20.0 — 2026-10-23

### Coding agents on your Claude or ChatGPT plan

Run Luke's coding agents on Claude Code or Codex, paid by your own Claude or
ChatGPT plan or your own API key. Settings › Agents has one row for each
provider, where you choose what pays, and the composer names the plan it runs
on and when a limit resets. Every model call Luke makes, calls, dictation, and
titles among them, now runs on your own subscription or key, never Luke's.
([#4405](https://github.com/ReviewStage/luke/pull/4405),
[#4243](https://github.com/ReviewStage/luke/pull/4243),
[#4298](https://github.com/ReviewStage/luke/pull/4298),
[#4334](https://github.com/ReviewStage/luke/pull/4334),
[#4313](https://github.com/ReviewStage/luke/pull/4313),
[#4330](https://github.com/ReviewStage/luke/pull/4330),
[#4331](https://github.com/ReviewStage/luke/pull/4331),
[#4356](https://github.com/ReviewStage/luke/pull/4356),
[#4385](https://github.com/ReviewStage/luke/pull/4385),
[#4410](https://github.com/ReviewStage/luke/pull/4410),
[#4421](https://github.com/ReviewStage/luke/pull/4421),
[#4438](https://github.com/ReviewStage/luke/pull/4438),
[#4473](https://github.com/ReviewStage/luke/pull/4473),
[#4494](https://github.com/ReviewStage/luke/pull/4494),
[#4534](https://github.com/ReviewStage/luke/pull/4534),
[#4586](https://github.com/ReviewStage/luke/pull/4586),
[#4606](https://github.com/ReviewStage/luke/pull/4606),
[#4628](https://github.com/ReviewStage/luke/pull/4628),
[#4632](https://github.com/ReviewStage/luke/pull/4632),
[#4636](https://github.com/ReviewStage/luke/pull/4636),
[#4638](https://github.com/ReviewStage/luke/pull/4638),
[#4656](https://github.com/ReviewStage/luke/pull/4656),
[#4660](https://github.com/ReviewStage/luke/pull/4660),
[#4661](https://github.com/ReviewStage/luke/pull/4661),
[#4803](https://github.com/ReviewStage/luke/pull/4803))

![Settings › Agents over the whole window: Claude and Codex each Connected via subscription, the default model Opus 5.5 at High effort, and Chapters on Sonnet 5.5.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.20.0/coding-agents-on-your-plan.png)

### Installed skills

Install skills for your coding agents from Settings › Skills: paste an
`npx skills add` command, a GitHub repository, or a skill's own text, and keep
it for yourself or the whole workspace. Every agent is handed your installed
skills beside the repository's, and the / picker offers them with a Repo,
Workspace, or Personal badge.
([#4583](https://github.com/ReviewStage/luke/pull/4583),
[#4585](https://github.com/ReviewStage/luke/pull/4585),
[#4587](https://github.com/ReviewStage/luke/pull/4587),
[#4592](https://github.com/ReviewStage/luke/pull/4592),
[#4598](https://github.com/ReviewStage/luke/pull/4598),
[#4599](https://github.com/ReviewStage/luke/pull/4599),
[#4601](https://github.com/ReviewStage/luke/pull/4601),
[#4751](https://github.com/ReviewStage/luke/pull/4751),
[#4752](https://github.com/ReviewStage/luke/pull/4752),
[#4754](https://github.com/ReviewStage/luke/pull/4754),
[#4757](https://github.com/ReviewStage/luke/pull/4757),
[#4830](https://github.com/ReviewStage/luke/pull/4830),
[#4901](https://github.com/ReviewStage/luke/pull/4901))

![A coding agent's message box with / typed, close up: its picker lists db-migration and members-tests marked Repo, acme-style, postmortem, and email-preview marked Workspace, and pr-description marked Personal.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.20.0/installed-skills.png)

### A new look, in motion

Luke wears a Scandinavian palette: warm paper grounds in the light, a slate
night in the dark, and one muted fjord-blue accent, with the Mac's own frosted
sidebar behind the window. Controls sink and spring back as you press them,
list rows slide in and glide as they move, and toasts count down and swipe
away, all held still under reduced motion.
([#4705](https://github.com/ReviewStage/luke/pull/4705),
[#4745](https://github.com/ReviewStage/luke/pull/4745),
[#4877](https://github.com/ReviewStage/luke/pull/4877),
[#4888](https://github.com/ReviewStage/luke/pull/4888),
[#4902](https://github.com/ReviewStage/luke/pull/4902),
[#4635](https://github.com/ReviewStage/luke/pull/4635),
[#4680](https://github.com/ReviewStage/luke/pull/4680),
[#4681](https://github.com/ReviewStage/luke/pull/4681),
[#4682](https://github.com/ReviewStage/luke/pull/4682),
[#4686](https://github.com/ReviewStage/luke/pull/4686),
[#4703](https://github.com/ReviewStage/luke/pull/4703),
[#4715](https://github.com/ReviewStage/luke/pull/4715),
[#4720](https://github.com/ReviewStage/luke/pull/4720),
[#4722](https://github.com/ReviewStage/luke/pull/4722),
[#4736](https://github.com/ReviewStage/luke/pull/4736),
[#4746](https://github.com/ReviewStage/luke/pull/4746),
[#4749](https://github.com/ReviewStage/luke/pull/4749),
[#4750](https://github.com/ReviewStage/luke/pull/4750),
[#4800](https://github.com/ReviewStage/luke/pull/4800))

### The Tasks page, assignees, and Mark done

The sidebar's Tasks row (⇧⌘B) opens the Tasks page, a List beside the Board,
which filters, groups, and orders by status, priority, creator, repository, or
assignee, with each property in a column of its own. Tasks have an assignee,
whose face the Board, the List, and the sidebar show. A task is no longer
archived: Mark done (⇧⌘A) or Cancel task settles it, and Luke marks it Done by
itself once its pull request merges and nothing waits on you.
([#4209](https://github.com/ReviewStage/luke/pull/4209),
[#4222](https://github.com/ReviewStage/luke/pull/4222),
[#4126](https://github.com/ReviewStage/luke/pull/4126),
[#4142](https://github.com/ReviewStage/luke/pull/4142),
[#4306](https://github.com/ReviewStage/luke/pull/4306),
[#4379](https://github.com/ReviewStage/luke/pull/4379),
[#4414](https://github.com/ReviewStage/luke/pull/4414),
[#4415](https://github.com/ReviewStage/luke/pull/4415),
[#4416](https://github.com/ReviewStage/luke/pull/4416),
[#4420](https://github.com/ReviewStage/luke/pull/4420),
[#4448](https://github.com/ReviewStage/luke/pull/4448),
[#4450](https://github.com/ReviewStage/luke/pull/4450),
[#4522](https://github.com/ReviewStage/luke/pull/4522),
[#4673](https://github.com/ReviewStage/luke/pull/4673),
[#4678](https://github.com/ReviewStage/luke/pull/4678),
[#4679](https://github.com/ReviewStage/luke/pull/4679),
[#4816](https://github.com/ReviewStage/luke/pull/4816),
[#4886](https://github.com/ReviewStage/luke/pull/4886))

![The Tasks page's List beside the sidebar: acme's tasks grouped In progress, Todo, Backlog, and Done, each row with its priority, key such as ACME-42, repository, its assignee's face, and its creator's face.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.20.0/the-tasks-page.png)

### Sections

Sections leave Experimental for every account. Sort the sidebar's tasks and
agents into sections of your own, move one with Move to section or a drag, and
group the Tasks page by them.
([#4250](https://github.com/ReviewStage/luke/pull/4250),
[#3960](https://github.com/ReviewStage/luke/pull/3960),
[#4464](https://github.com/ReviewStage/luke/pull/4464))

### An Inbox that reads like a thread

An Inbox thread reads like an issue's comments, each message under its
writer's chip, opening at the newest with your reply as a draft at its end.
While an agent waits on an ask, its choices, steps, or fields are your reply
box, and the row shows the ask itself. Search the Inbox from ⌘K or its own
field, and start a thread with any agent from New thread.
([#4194](https://github.com/ReviewStage/luke/pull/4194),
[#4224](https://github.com/ReviewStage/luke/pull/4224),
[#4241](https://github.com/ReviewStage/luke/pull/4241),
[#4248](https://github.com/ReviewStage/luke/pull/4248),
[#4252](https://github.com/ReviewStage/luke/pull/4252),
[#4264](https://github.com/ReviewStage/luke/pull/4264),
[#4270](https://github.com/ReviewStage/luke/pull/4270),
[#4279](https://github.com/ReviewStage/luke/pull/4279),
[#4289](https://github.com/ReviewStage/luke/pull/4289),
[#4297](https://github.com/ReviewStage/luke/pull/4297),
[#4301](https://github.com/ReviewStage/luke/pull/4301),
[#4316](https://github.com/ReviewStage/luke/pull/4316),
[#4336](https://github.com/ReviewStage/luke/pull/4336),
[#4364](https://github.com/ReviewStage/luke/pull/4364),
[#4406](https://github.com/ReviewStage/luke/pull/4406),
[#4484](https://github.com/ReviewStage/luke/pull/4484),
[#4700](https://github.com/ReviewStage/luke/pull/4700),
[#4909](https://github.com/ReviewStage/luke/pull/4909))

### Calls on agents

Call any agent from its tab, or start one with a call from the composer's
Call. The transcript keeps the call's spoken lines between markers, folded
over the agent's work, and a line you type while the call is up goes to it.
([#4183](https://github.com/ReviewStage/luke/pull/4183),
[#4195](https://github.com/ReviewStage/luke/pull/4195),
[#4246](https://github.com/ReviewStage/luke/pull/4246),
[#4260](https://github.com/ReviewStage/luke/pull/4260),
[#4300](https://github.com/ReviewStage/luke/pull/4300),
[#4307](https://github.com/ReviewStage/luke/pull/4307),
[#4337](https://github.com/ReviewStage/luke/pull/4337),
[#4338](https://github.com/ReviewStage/luke/pull/4338),
[#4340](https://github.com/ReviewStage/luke/pull/4340),
[#4362](https://github.com/ReviewStage/luke/pull/4362),
[#4401](https://github.com/ReviewStage/luke/pull/4401),
[#4455](https://github.com/ReviewStage/luke/pull/4455),
[#4467](https://github.com/ReviewStage/luke/pull/4467),
[#4495](https://github.com/ReviewStage/luke/pull/4495))

![Add teammate invitations on a call: an earlier call between its Call started and Call ended markers, the standing one marked Live, each spoken answer over its folded tool calls, and the call's mute and end controls in the message box.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.20.0/calls-on-agents.png)

### Formatting in plans and messages

Format a plan from a toolbar over your selection, or type / to insert a
heading, list, table, Mermaid diagram, divider, or picture. The agent, Inbox,
and comment boxes take bold, italic, strikethrough, code, and links, typed as
Markdown, by shortcut, or from the toolbar.
([#4819](https://github.com/ReviewStage/luke/pull/4819),
[#4820](https://github.com/ReviewStage/luke/pull/4820),
[#4821](https://github.com/ReviewStage/luke/pull/4821),
[#4831](https://github.com/ReviewStage/luke/pull/4831),
[#4835](https://github.com/ReviewStage/luke/pull/4835),
[#4838](https://github.com/ReviewStage/luke/pull/4838),
[#4841](https://github.com/ReviewStage/luke/pull/4841),
[#4844](https://github.com/ReviewStage/luke/pull/4844))

![The Teammate invitations plan open to edit, close up, with / typed under its Context and the insert menu showing Quote, Code block, Diagram, Table, Divider, Picture, and Mention.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.20.0/formatting-in-plans-and-messages.png)

### Preview tabs

A link you press opens in the side panel's one preview tab, its name in
italics, and the next link replaces it. Double-click it or type into it to keep
it, or ⌘-click a link for a tab of its own. Tabs you have not looked at for a
day close themselves, and ⇧⌘T brings them back.
([#4490](https://github.com/ReviewStage/luke/pull/4490),
[#4496](https://github.com/ReviewStage/luke/pull/4496))

### Automations on Sentry, set up by agents

Install Luke's Sentry integration in Settings › Workspace › Integrations, and
a new Sentry issue or alert starts the automations that match it, whose agent
reads the event. Coding agents can create, change, pause, and run your
automations, and the Automations page's Create with an agent starts one that
sets it up.
([#3754](https://github.com/ReviewStage/luke/pull/3754),
[#3769](https://github.com/ReviewStage/luke/pull/3769),
[#3770](https://github.com/ReviewStage/luke/pull/3770),
[#3776](https://github.com/ReviewStage/luke/pull/3776),
[#4685](https://github.com/ReviewStage/luke/pull/4685),
[#4692](https://github.com/ReviewStage/luke/pull/4692),
[#4714](https://github.com/ReviewStage/luke/pull/4714),
[#4716](https://github.com/ReviewStage/luke/pull/4716))

### Improvements

- Luke opens on the Inbox when no task is open, and Home, its sidebar row,
  and ⇧⌘H are gone ([#4311](https://github.com/ReviewStage/luke/pull/4311))
- Edit one of your messages to an agent and send it again, or Revert to here
  on a reply, and Luke takes the conversation back to that point
  ([#4721](https://github.com/ReviewStage/luke/pull/4721))
- Find a task by its key in ⌘K and the @ list, and a key written anywhere
  draws as the task's chip
  ([#4801](https://github.com/ReviewStage/luke/pull/4801),
  [#4900](https://github.com/ReviewStage/luke/pull/4900),
  [#4916](https://github.com/ReviewStage/luke/pull/4916),
  [#4920](https://github.com/ReviewStage/luke/pull/4920))
- An agent can record its cloud browser as a video, with its pointer and
  clicks, and play it in its transcript, the Inbox, or the plan
  ([#4539](https://github.com/ReviewStage/luke/pull/4539),
  [#4589](https://github.com/ReviewStage/luke/pull/4589),
  [#4596](https://github.com/ReviewStage/luke/pull/4596),
  [#4763](https://github.com/ReviewStage/luke/pull/4763),
  [#4766](https://github.com/ReviewStage/luke/pull/4766),
  [#4773](https://github.com/ReviewStage/luke/pull/4773),
  [#4788](https://github.com/ReviewStage/luke/pull/4788),
  [#4883](https://github.com/ReviewStage/luke/pull/4883))
- Code draws one way everywhere, file tabs and the Code tab included, as
  Files changed draws a diff, and ⌘F searches the whole file
  ([#4262](https://github.com/ReviewStage/luke/pull/4262),
  [#4283](https://github.com/ReviewStage/luke/pull/4283),
  [#4285](https://github.com/ReviewStage/luke/pull/4285),
  [#4293](https://github.com/ReviewStage/luke/pull/4293),
  [#4653](https://github.com/ReviewStage/luke/pull/4653))
- Review threads and Luke's notes share one comment card, which View settings
  can minimize to a chip
  ([#4203](https://github.com/ReviewStage/luke/pull/4203),
  [#4214](https://github.com/ReviewStage/luke/pull/4214),
  [#4225](https://github.com/ReviewStage/luke/pull/4225))
- Settings › This Mac asks before an agent runs a command on your Mac, with
  Allow once, Always allow, and Deny
  ([#4862](https://github.com/ReviewStage/luke/pull/4862))
- The merge control names what holds the merge up beside the one action you
  can take, and a pull request in the merge queue shows as Queued everywhere
  ([#4159](https://github.com/ReviewStage/luke/pull/4159),
  [#4584](https://github.com/ReviewStage/luke/pull/4584),
  [#4607](https://github.com/ReviewStage/luke/pull/4607),
  [#4611](https://github.com/ReviewStage/luke/pull/4611),
  [#4613](https://github.com/ReviewStage/luke/pull/4613),
  [#4812](https://github.com/ReviewStage/luke/pull/4812))
- The Pull request tab offers Run on its branch and Preview for its head
  commit's deployments in its header
  ([#4326](https://github.com/ReviewStage/luke/pull/4326),
  [#4758](https://github.com/ReviewStage/luke/pull/4758),
  [#4791](https://github.com/ReviewStage/luke/pull/4791))
- Review is offered on a merged or closed pull request, and a fork's branch
  reads owner:branch
  ([#4200](https://github.com/ReviewStage/luke/pull/4200),
  [#4165](https://github.com/ReviewStage/luke/pull/4165))
- Hover cards hang from task, agent, person, repository, page, file, and pull
  request rows across the Board, ⌘K, menus, and the tab switcher
  ([#4688](https://github.com/ReviewStage/luke/pull/4688),
  [#4760](https://github.com/ReviewStage/luke/pull/4760),
  [#4768](https://github.com/ReviewStage/luke/pull/4768),
  [#4769](https://github.com/ReviewStage/luke/pull/4769),
  [#4772](https://github.com/ReviewStage/luke/pull/4772),
  [#4775](https://github.com/ReviewStage/luke/pull/4775),
  [#4782](https://github.com/ReviewStage/luke/pull/4782),
  [#4787](https://github.com/ReviewStage/luke/pull/4787),
  [#4789](https://github.com/ReviewStage/luke/pull/4789),
  [#4794](https://github.com/ReviewStage/luke/pull/4794),
  [#4795](https://github.com/ReviewStage/luke/pull/4795),
  [#4810](https://github.com/ReviewStage/luke/pull/4810),
  [#4868](https://github.com/ReviewStage/luke/pull/4868),
  [#4917](https://github.com/ReviewStage/luke/pull/4917))
- Pull request and issue chips read as their number and live title, and
  Google, YouTube, and X links draw as chips with their brand's mark
  ([#4911](https://github.com/ReviewStage/luke/pull/4911),
  [#4704](https://github.com/ReviewStage/luke/pull/4704),
  [#4709](https://github.com/ReviewStage/luke/pull/4709))
- Repositories are listed with their owner's picture and name wherever you
  pick one ([#4828](https://github.com/ReviewStage/luke/pull/4828),
  [#4689](https://github.com/ReviewStage/luke/pull/4689))
- ⌃Tab switches between your recently used screens, and a long press on Back
  or Forward lists their steps
  ([#4411](https://github.com/ReviewStage/luke/pull/4411),
  [#4493](https://github.com/ReviewStage/luke/pull/4493),
  [#4408](https://github.com/ReviewStage/luke/pull/4408),
  [#4409](https://github.com/ReviewStage/luke/pull/4409))
- Agent transcripts open at their newest messages and load older ones as you
  scroll up ([#4381](https://github.com/ReviewStage/luke/pull/4381),
  [#4404](https://github.com/ReviewStage/luke/pull/4404),
  [#4425](https://github.com/ReviewStage/luke/pull/4425),
  [#4428](https://github.com/ReviewStage/luke/pull/4428))
- An agent with no task can be continued, forked, called, pinned, renamed,
  moved to a section, and show pages, and any agent can be deleted
  ([#4152](https://github.com/ReviewStage/luke/pull/4152),
  [#4245](https://github.com/ReviewStage/luke/pull/4245),
  [#4247](https://github.com/ReviewStage/luke/pull/4247),
  [#4278](https://github.com/ReviewStage/luke/pull/4278),
  [#4456](https://github.com/ReviewStage/luke/pull/4456),
  [#4471](https://github.com/ReviewStage/luke/pull/4471),
  [#4503](https://github.com/ReviewStage/luke/pull/4503),
  [#4538](https://github.com/ReviewStage/luke/pull/4538),
  [#4540](https://github.com/ReviewStage/luke/pull/4540))
- A message to an agent whose session ended picks up where it left off, and
  an agent can run with no repository
  ([#4177](https://github.com/ReviewStage/luke/pull/4177))
- Coding agents keep their task's status current, report to the agent that
  started them, and post on Inbox threads only what is ready for you
  ([#4144](https://github.com/ReviewStage/luke/pull/4144),
  [#4151](https://github.com/ReviewStage/luke/pull/4151),
  [#4561](https://github.com/ReviewStage/luke/pull/4561))
- Attach pictures, PDFs, and text files to a plan comment, and copy a picture
  from the file viewer
  ([#4281](https://github.com/ReviewStage/luke/pull/4281),
  [#4295](https://github.com/ReviewStage/luke/pull/4295),
  [#4303](https://github.com/ReviewStage/luke/pull/4303))
- Right-click any link to open or copy it
  ([#4191](https://github.com/ReviewStage/luke/pull/4191))
- ⌘F finds in a page an agent drew
  ([#4193](https://github.com/ReviewStage/luke/pull/4193),
  [#4204](https://github.com/ReviewStage/luke/pull/4204))
- Select words in an Inbox ask and Reply quotes them, an ask can recommend
  several options, and a withdrawn ask keeps its options, muted
  ([#4713](https://github.com/ReviewStage/luke/pull/4713),
  [#4808](https://github.com/ReviewStage/luke/pull/4808),
  [#4536](https://github.com/ReviewStage/luke/pull/4536),
  [#4771](https://github.com/ReviewStage/luke/pull/4771))
- Ticking every step of an Inbox to-do counts as Mark done
  ([#4275](https://github.com/ReviewStage/luke/pull/4275))
- When GitHub refuses your token, Luke offers Update GitHub token, or
  Authorize token for an organization with single sign-on
  ([#4164](https://github.com/ReviewStage/luke/pull/4164))
- The web app has the Terminal tab
  ([#4357](https://github.com/ReviewStage/luke/pull/4357),
  [#4360](https://github.com/ReviewStage/luke/pull/4360))
- On a phone, a bar along the foot of the screen holds the Inbox, Tasks, and
  More, and each screen has one header with a way back
  ([#4545](https://github.com/ReviewStage/luke/pull/4545),
  [#4546](https://github.com/ReviewStage/luke/pull/4546),
  [#4560](https://github.com/ReviewStage/luke/pull/4560),
  [#4570](https://github.com/ReviewStage/luke/pull/4570),
  [#4593](https://github.com/ReviewStage/luke/pull/4593),
  [#4747](https://github.com/ReviewStage/luke/pull/4747))
- Muted and accent text read at AA contrast
  ([#4352](https://github.com/ReviewStage/luke/pull/4352),
  [#4372](https://github.com/ReviewStage/luke/pull/4372),
  [#4373](https://github.com/ReviewStage/luke/pull/4373))
- Settings › Account's Share usage data turns product analytics off
  ([#4796](https://github.com/ReviewStage/luke/pull/4796))
- New task no longer offers File for later
  ([#4843](https://github.com/ReviewStage/luke/pull/4843))

### Fixes

- Fixed a teammate who messaged your agent being able to have it run a
  command on your Mac ([#4770](https://github.com/ReviewStage/luke/pull/4770))
- Fixed model inputs, outputs, and request bodies sent to Sentry from Luke's
  service ([#4792](https://github.com/ReviewStage/luke/pull/4792))
- Fixed an answer never reaching an agent whose turn had ended
  ([#4258](https://github.com/ReviewStage/luke/pull/4258))
- Fixed agents answering an Inbox thread in their transcript
  ([#4249](https://github.com/ReviewStage/luke/pull/4249))
- Fixed a message to a busy agent hanging for minutes
  ([#4463](https://github.com/ReviewStage/luke/pull/4463),
  [#4568](https://github.com/ReviewStage/luke/pull/4568))
- Fixed an Inbox reply draft lost when the agent posted again
  ([#4579](https://github.com/ReviewStage/luke/pull/4579))
- Fixed the sidebar's Inbox count not matching To do
  ([#4516](https://github.com/ReviewStage/luke/pull/4516))
- Fixed a picture drawn twice in an Inbox thread
  ([#4186](https://github.com/ReviewStage/luke/pull/4186))
- Fixed a pull request vanishing from its task once its agent was archived
  ([#4687](https://github.com/ReviewStage/luke/pull/4687))
- Fixed a token repository chosen in New task not staying chosen
  ([#4287](https://github.com/ReviewStage/luke/pull/4287))
- Fixed ⌘K and @-mentions finding nothing for several short words, and agent
  search missing agents by their shown name
  ([#4351](https://github.com/ReviewStage/luke/pull/4351),
  [#4767](https://github.com/ReviewStage/luke/pull/4767),
  [#4827](https://github.com/ReviewStage/luke/pull/4827))
- Fixed Escape on a task always leaving for home rather than stepping back
  ([#4308](https://github.com/ReviewStage/luke/pull/4308))
- Fixed a transcript opening a few rows above its newest line
  ([#4837](https://github.com/ReviewStage/luke/pull/4837))
- Fixed loading placeholders that jumped when content arrived
  ([#4797](https://github.com/ReviewStage/luke/pull/4797),
  [#4813](https://github.com/ReviewStage/luke/pull/4813),
  [#4815](https://github.com/ReviewStage/luke/pull/4815),
  [#4817](https://github.com/ReviewStage/luke/pull/4817),
  [#4822](https://github.com/ReviewStage/luke/pull/4822),
  [#4823](https://github.com/ReviewStage/luke/pull/4823))
- Fixed menus and submenus running past a narrow panel's edge
  ([#4639](https://github.com/ReviewStage/luke/pull/4639),
  [#4649](https://github.com/ReviewStage/luke/pull/4649))
- Fixed code blocks drawn without color after the coloring process exited
  ([#4394](https://github.com/ReviewStage/luke/pull/4394))
- Fixed app.notion.com links drawn as plain links
  ([#4602](https://github.com/ReviewStage/luke/pull/4602))
- Fixed the page sliding away from the caret when the iPhone keyboard opened
  ([#4171](https://github.com/ReviewStage/luke/pull/4171))
- Fixed a shortened chip name losing its last characters
  ([#4185](https://github.com/ReviewStage/luke/pull/4185))

### Misc

- Updated the Mac app with Electron fuses, so no other process can run its
  own code under Luke's permissions
  ([#4784](https://github.com/ReviewStage/luke/pull/4784))

## 0.19.0 — 2026-10-20

### Luke in your browser and on your phone

Open Luke at tryluke.dev/app and work on your tasks in a browser tab, signed in
as you are on the Mac. The tab keeps its own history and deep links, follows
dark mode, shows notifications, connects GitHub and your integrations, and
installs as an app on your phone's home screen. On a narrow screen Luke draws
one pane at a time, with finger-sized targets, swipes, long presses, and
touch reordering, and plans, diffs, the task board, and the composers all fit.
([#3836](https://github.com/ReviewStage/luke/pull/3836),
[#3875](https://github.com/ReviewStage/luke/pull/3875),
[#3894](https://github.com/ReviewStage/luke/pull/3894),
[#3869](https://github.com/ReviewStage/luke/pull/3869),
[#3854](https://github.com/ReviewStage/luke/pull/3854),
[#3953](https://github.com/ReviewStage/luke/pull/3953),
[#3975](https://github.com/ReviewStage/luke/pull/3975),
[#3938](https://github.com/ReviewStage/luke/pull/3938),
[#3927](https://github.com/ReviewStage/luke/pull/3927),
[#3832](https://github.com/ReviewStage/luke/pull/3832),
[#3840](https://github.com/ReviewStage/luke/pull/3840),
[#3843](https://github.com/ReviewStage/luke/pull/3843),
[#3844](https://github.com/ReviewStage/luke/pull/3844),
[#3835](https://github.com/ReviewStage/luke/pull/3835),
[#3821](https://github.com/ReviewStage/luke/pull/3821),
[#4069](https://github.com/ReviewStage/luke/pull/4069),
[#4048](https://github.com/ReviewStage/luke/pull/4048),
[#4049](https://github.com/ReviewStage/luke/pull/4049),
[#4054](https://github.com/ReviewStage/luke/pull/4054),
[#4056](https://github.com/ReviewStage/luke/pull/4056),
[#4058](https://github.com/ReviewStage/luke/pull/4058),
[#4059](https://github.com/ReviewStage/luke/pull/4059))

### Pull request chapters

Read an agent's pull request as chapters. The Pull request tab's Chapters tab
generates a short outline of the change and shows each chapter's own hunks,
in Files changed's view, one chapter at a time. Settings › Coding agents
picks the model chapters run on.
([#3955](https://github.com/ReviewStage/luke/pull/3955),
[#3950](https://github.com/ReviewStage/luke/pull/3950),
[#3974](https://github.com/ReviewStage/luke/pull/3974),
[#3983](https://github.com/ReviewStage/luke/pull/3983),
[#3998](https://github.com/ReviewStage/luke/pull/3998),
[#4088](https://github.com/ReviewStage/luke/pull/4088))

![#214's Chapters tab over the whole window: four chapters in the rail with their risk and lines, the first viewed, beside "Invite, withdraw, accept", high risk, with its summary, what to review, and its own hunks.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.19.0/pull-request-chapters.png)

### Task status, priority, and the Board

Every task has a key such as ACME-42, a status, and a priority, set from its
page. The Board lays the workspace's tasks out by status, the sidebar filters
by status, and New task's File for later adds a task to the backlog without
starting it. Link GitHub issues
beside Linear's from New task or a task's page, each marked Closes or Part of,
and agents link them too.
([#3966](https://github.com/ReviewStage/luke/pull/3966),
[#3982](https://github.com/ReviewStage/luke/pull/3982),
[#3972](https://github.com/ReviewStage/luke/pull/3972),
[#3979](https://github.com/ReviewStage/luke/pull/3979),
[#3995](https://github.com/ReviewStage/luke/pull/3995))

![The Board beside the sidebar: acme's tasks in Backlog, Todo, In progress, and Done, each card with its key such as ACME-42, its creator, priority, status, and repository, and the sidebar's rows wearing their status marks.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.19.0/task-status-priority-and-the-board.png)

### Inbox asks

An agent's Inbox message can end with an ask: a choice to decide, with the
option it recommends, a to-do to tick through, or a form to answer. Answer
in the thread or just reply, close an item from its row or its ⋯ menu without
answering, and see pictures, side-by-side pairs, and link cards drawn in the
message itself.
([#3967](https://github.com/ReviewStage/luke/pull/3967),
[#3978](https://github.com/ReviewStage/luke/pull/3978),
[#3992](https://github.com/ReviewStage/luke/pull/3992),
[#4012](https://github.com/ReviewStage/luke/pull/4012),
[#4006](https://github.com/ReviewStage/luke/pull/4006),
[#4017](https://github.com/ReviewStage/luke/pull/4017),
[#4020](https://github.com/ReviewStage/luke/pull/4020),
[#3932](https://github.com/ReviewStage/luke/pull/3932),
[#4003](https://github.com/ReviewStage/luke/pull/4003),
[#3886](https://github.com/ReviewStage/luke/pull/3886),
[#3969](https://github.com/ReviewStage/luke/pull/3969),
[#3865](https://github.com/ReviewStage/luke/pull/3865))

![An agent's Inbox message asking which invite email should ship: the two emails side by side, #216's card, and a Pick one of three options with The card, plain text as its fallback recommended, waiting on you.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.19.0/inbox-asks.png)

### Files changed, reworked

Files changed draws each file as a card, with a tree you show or hide with
⇧F, drag wider, and read Viewed marks, thread counts, and lines left to
review from. Select code to comment on it, keep several line comments open at
once, and edit or delete your pending review's comments on their lines.
Expand a whole file from its header, copy its path, and fold every file with
⌥. Open any pull request of the task's repository in a Pull request tab, and
follow a link straight to one of its review threads.
([#3794](https://github.com/ReviewStage/luke/pull/3794),
[#3796](https://github.com/ReviewStage/luke/pull/3796),
[#3797](https://github.com/ReviewStage/luke/pull/3797),
[#3798](https://github.com/ReviewStage/luke/pull/3798),
[#3799](https://github.com/ReviewStage/luke/pull/3799),
[#3802](https://github.com/ReviewStage/luke/pull/3802),
[#3818](https://github.com/ReviewStage/luke/pull/3818),
[#3971](https://github.com/ReviewStage/luke/pull/3971),
[#4008](https://github.com/ReviewStage/luke/pull/4008),
[#4015](https://github.com/ReviewStage/luke/pull/4015),
[#3823](https://github.com/ReviewStage/luke/pull/3823),
[#3884](https://github.com/ReviewStage/luke/pull/3884),
[#3887](https://github.com/ReviewStage/luke/pull/3887))

### Improvements

- Automations leave Experimental, for every account
  ([#3853](https://github.com/ReviewStage/luke/pull/3853))
- The Call's tab leads a task's column beside its agents, and the plan and the
  task's Inbox open in the side panel
  ([#3830](https://github.com/ReviewStage/luke/pull/3830))
- Run on this Mac shows the run's output with Run, Stop, and Open in
  Terminal, and keeps its clones and worktrees under ~/.luke
  ([#3897](https://github.com/ReviewStage/luke/pull/3897),
  [#3890](https://github.com/ReviewStage/luke/pull/3890))
- @-mention a date, a time, or a range, and click a date chip to change it
  ([#3879](https://github.com/ReviewStage/luke/pull/3879),
  [#3944](https://github.com/ReviewStage/luke/pull/3944),
  [#3959](https://github.com/ReviewStage/luke/pull/3959))
- Settings plays each voice before you choose it, and offers every Live voice
  ([#3885](https://github.com/ReviewStage/luke/pull/3885))
- Settings chooses whether Luke links open in the browser or the Mac app
  ([#3856](https://github.com/ReviewStage/luke/pull/3856))
- Luke knows your time zone
  ([#3952](https://github.com/ReviewStage/luke/pull/3952))
- New task offers @-mentions, keeps its unsent words as a draft per workspace,
  and holds the repository picker in its head row
  ([#3815](https://github.com/ReviewStage/luke/pull/3815),
  [#3814](https://github.com/ReviewStage/luke/pull/3814),
  [#3917](https://github.com/ReviewStage/luke/pull/3917),
  [#3810](https://github.com/ReviewStage/luke/pull/3810),
  [#3806](https://github.com/ReviewStage/luke/pull/3806))
- ⌥⌘M comments on a plan's selected words, and R replies to an agent's
  ([#3872](https://github.com/ReviewStage/luke/pull/3872),
  [#3867](https://github.com/ReviewStage/luke/pull/3867))
- A task's tabs that hold a draft wear the Draft pencil
  ([#4076](https://github.com/ReviewStage/luke/pull/4076))
- File tabs and a page's source follow View settings' type and syntax theme
  ([#3824](https://github.com/ReviewStage/luke/pull/3824),
  [#3848](https://github.com/ReviewStage/luke/pull/3848),
  [#3851](https://github.com/ReviewStage/luke/pull/3851))
- The pull request header is compact, with the merge control in its title row
  and a picture in its words opening over the window
  ([#3957](https://github.com/ReviewStage/luke/pull/3957),
  [#3874](https://github.com/ReviewStage/luke/pull/3874),
  [#3880](https://github.com/ReviewStage/luke/pull/3880))
- Agents make tasks with create_task and change agents and tasks with
  update_agent and update_task
  ([#3803](https://github.com/ReviewStage/luke/pull/3803),
  [#3829](https://github.com/ReviewStage/luke/pull/3829))
- A form's filled fields go with your Inbox reply, with no Submit, and an
  answered ask stays drawn as it was filled in
  ([#4141](https://github.com/ReviewStage/luke/pull/4141),
  [#4139](https://github.com/ReviewStage/luke/pull/4139))
- Inbox rows read and hover as the sidebar's task rows do, with the asking
  agent's card beside them
  ([#4143](https://github.com/ReviewStage/luke/pull/4143))
- Branch names in the Pull request tab are chips that copy on click, in a
  tidier header, with section headings and filters drawn as the app's own
  ([#4156](https://github.com/ReviewStage/luke/pull/4156),
  [#4166](https://github.com/ReviewStage/luke/pull/4166),
  [#4162](https://github.com/ReviewStage/luke/pull/4162))
- Each version history entry carries its Luke link
  ([#3820](https://github.com/ReviewStage/luke/pull/3820))
- Luke starts faster and spends less while its windows are hidden
  ([#3808](https://github.com/ReviewStage/luke/pull/3808),
  [#4079](https://github.com/ReviewStage/luke/pull/4079),
  [#4080](https://github.com/ReviewStage/luke/pull/4080),
  [#4084](https://github.com/ReviewStage/luke/pull/4084),
  [#4127](https://github.com/ReviewStage/luke/pull/4127),
  [#4168](https://github.com/ReviewStage/luke/pull/4168))

### Fixes

- Fixed menus and popovers drawn past the edge of the window
  ([#3850](https://github.com/ReviewStage/luke/pull/3850))
- Fixed the line breaks typed in a message dropped when it was sent
  ([#3870](https://github.com/ReviewStage/luke/pull/3870))
- Fixed a comment's suggested change not drawn as Files changed draws a diff
  ([#3838](https://github.com/ReviewStage/luke/pull/3838))
- Fixed a pull request's mark not wearing its state's color
  ([#3864](https://github.com/ReviewStage/luke/pull/3864))
- Fixed Open on this Mac on a merged pull request whose branch was deleted, and
  two opens at once clashing over the clone
  ([#3877](https://github.com/ReviewStage/luke/pull/3877),
  [#3986](https://github.com/ReviewStage/luke/pull/3986))
- Fixed an empty side panel left open over the Inbox
  ([#3801](https://github.com/ReviewStage/luke/pull/3801),
  [#4063](https://github.com/ReviewStage/luke/pull/4063),
  [#4065](https://github.com/ReviewStage/luke/pull/4065))
- Fixed New task's older draft replacing words typed while Luke started
  ([#3828](https://github.com/ReviewStage/luke/pull/3828))
- Fixed coding agents not offered the plan's comment and edit tools
  ([#3965](https://github.com/ReviewStage/luke/pull/3965),
  [#3973](https://github.com/ReviewStage/luke/pull/3973))
- Fixed an integration's sign-in left unsettled
  ([#3822](https://github.com/ReviewStage/luke/pull/3822))
- Fixed settings that a reset, a failed write, or another tab left out of step
  ([#3882](https://github.com/ReviewStage/luke/pull/3882),
  [#4023](https://github.com/ReviewStage/luke/pull/4023),
  [#4060](https://github.com/ReviewStage/luke/pull/4060))
- Fixed account actions that stopped working instead of refusing
  ([#4029](https://github.com/ReviewStage/luke/pull/4029))
- Fixed a review thread landing where it could not be seen
  ([#3896](https://github.com/ReviewStage/luke/pull/3896))
- Fixed the tab strip's fades drawn when it does not scroll
  ([#3994](https://github.com/ReviewStage/luke/pull/3994))
- Fixed the Inbox reply box keeping your words after a reply was sent
  ([#4147](https://github.com/ReviewStage/luke/pull/4147))
- Fixed the call card's controls spaced and aligned unevenly
  ([#4173](https://github.com/ReviewStage/luke/pull/4173))
- Fixed a finished turn's lone tool call drawn inside the row above it
  ([#4153](https://github.com/ReviewStage/luke/pull/4153))
- Fixed a forked draft's chip breaking across two lines
  ([#4158](https://github.com/ReviewStage/luke/pull/4158))
- Fixed cut labels in the task view ending in an ellipsis rather than fading
  ([#4136](https://github.com/ReviewStage/luke/pull/4136))

### Misc

- Updated the hosted service and the app to speak to each other over one typed
  oRPC contract
  ([#3860](https://github.com/ReviewStage/luke/pull/3860),
  [#3868](https://github.com/ReviewStage/luke/pull/3868),
  [#4033](https://github.com/ReviewStage/luke/pull/4033),
  [#4034](https://github.com/ReviewStage/luke/pull/4034))
- Updated the web app with security headers on every page and a narrower
  content security policy
  ([#4043](https://github.com/ReviewStage/luke/pull/4043),
  [#4044](https://github.com/ReviewStage/luke/pull/4044),
  [#4045](https://github.com/ReviewStage/luke/pull/4045))
- Updated `PRIVACY.md` for Neon Realtime, the web app's crash reports, and
  where links open
  ([#4036](https://github.com/ReviewStage/luke/pull/4036))

## 0.18.0 — 2026-10-19

### Continue and fork an agent

Continue a coding agent that failed or ended in a new agent, or fork one at
any of its messages. The new agent starts on a branch holding its source's
work up to that point, keeps its start branch and pull request, and reads its
source's transcript whole, with Luke's summary of whatever does not fit. A
card at the top of its transcript says what it continued or forked from, and
Continue opens as a draft you can edit before it starts.
([#3312](https://github.com/ReviewStage/luke/pull/3312),
[#3328](https://github.com/ReviewStage/luke/pull/3328),
[#3330](https://github.com/ReviewStage/luke/pull/3330),
[#3332](https://github.com/ReviewStage/luke/pull/3332),
[#3333](https://github.com/ReviewStage/luke/pull/3333),
[#3341](https://github.com/ReviewStage/luke/pull/3341),
[#3370](https://github.com/ReviewStage/luke/pull/3370),
[#3385](https://github.com/ReviewStage/luke/pull/3385),
[#3397](https://github.com/ReviewStage/luke/pull/3397),
[#3472](https://github.com/ReviewStage/luke/pull/3472),
[#3476](https://github.com/ReviewStage/luke/pull/3476),
[#3477](https://github.com/ReviewStage/luke/pull/3477),
[#3481](https://github.com/ReviewStage/luke/pull/3481),
[#3490](https://github.com/ReviewStage/luke/pull/3490),
[#3495](https://github.com/ReviewStage/luke/pull/3495),
[#3519](https://github.com/ReviewStage/luke/pull/3519),
[#3635](https://github.com/ReviewStage/luke/pull/3635))

![The end of Add teammate invitations' last reply, close up: its actions drawn, Copy, Copy link, and Fork to new agent with its tooltip.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.18.0/continue-and-fork-an-agent.png)

### Review in the Pull request tab

Review an agent's pull request without leaving Luke. Comment on lines in Files
changed, see the pending review's count, and submit or discard it. Files
changed lists every file with a filter and Collapse all, draws review threads
on their lines, shows changed images before and after, and keeps its Viewed
boxes in step with GitHub. Merge, close, reopen, and retitle the pull request,
pick its reviewers and labels, and react or comment in its Conversation, all
as yourself. The agent's pull request now stands as a row over its composer,
and every pull request chip opens its agent's tab.
([#3245](https://github.com/ReviewStage/luke/pull/3245),
[#3268](https://github.com/ReviewStage/luke/pull/3268),
[#3286](https://github.com/ReviewStage/luke/pull/3286),
[#3294](https://github.com/ReviewStage/luke/pull/3294),
[#3304](https://github.com/ReviewStage/luke/pull/3304),
[#3305](https://github.com/ReviewStage/luke/pull/3305),
[#3309](https://github.com/ReviewStage/luke/pull/3309),
[#3313](https://github.com/ReviewStage/luke/pull/3313),
[#3348](https://github.com/ReviewStage/luke/pull/3348),
[#3607](https://github.com/ReviewStage/luke/pull/3607),
[#3619](https://github.com/ReviewStage/luke/pull/3619),
[#3624](https://github.com/ReviewStage/luke/pull/3624),
[#3638](https://github.com/ReviewStage/luke/pull/3638),
[#3643](https://github.com/ReviewStage/luke/pull/3643),
[#3645](https://github.com/ReviewStage/luke/pull/3645),
[#3646](https://github.com/ReviewStage/luke/pull/3646))

![#214's Pull request tab over the whole window on its Conversation: Ready to merge with Squash and merge, two labels and the reviewers in its head, the description with its reactions, and Dana's approving review with her thread on invite.ts.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.18.0/review-in-the-pull-request-tab.png)

### Inbox threads

Every Inbox item is a thread of messages under its title, and the agent reads
and replies on it. Answer an approval, a to-do, a note, or a choice right in
the thread or in the agent's message box, quote the agent's words, and attach
files. Open an item's files, pages, and pull requests in the side panel beside
it. Each row reads as two lines, the last word in its thread under its title,
and you mark it read or unread, or swipe it right to do so.
([#3230](https://github.com/ReviewStage/luke/pull/3230),
[#3279](https://github.com/ReviewStage/luke/pull/3279),
[#3331](https://github.com/ReviewStage/luke/pull/3331),
[#3337](https://github.com/ReviewStage/luke/pull/3337),
[#3340](https://github.com/ReviewStage/luke/pull/3340),
[#3469](https://github.com/ReviewStage/luke/pull/3469),
[#3482](https://github.com/ReviewStage/luke/pull/3482),
[#3486](https://github.com/ReviewStage/luke/pull/3486),
[#3612](https://github.com/ReviewStage/luke/pull/3612),
[#3618](https://github.com/ReviewStage/luke/pull/3618),
[#3633](https://github.com/ReviewStage/luke/pull/3633),
[#3641](https://github.com/ReviewStage/luke/pull/3641),
[#3653](https://github.com/ReviewStage/luke/pull/3653),
[#3657](https://github.com/ReviewStage/luke/pull/3657),
[#3662](https://github.com/ReviewStage/luke/pull/3662),
[#3665](https://github.com/ReviewStage/luke/pull/3665))

![The Inbox over the whole window with "Who may withdraw a pending invite?" as a thread: Dean's answer quoting the agent with member-roles.pdf attached, the agent's reply naming #214, Dana's follow-up, and the agent's last word, beside rows of two lines with unread dots.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.18.0/inbox-threads.png)

### Improvements

- Agents start other agents on a new task, a branch, or a title, continue or
  fork another agent, stop one, and list the models and efforts they may use
  ([#3299](https://github.com/ReviewStage/luke/pull/3299),
  [#3307](https://github.com/ReviewStage/luke/pull/3307),
  [#3310](https://github.com/ReviewStage/luke/pull/3310),
  [#3458](https://github.com/ReviewStage/luke/pull/3458),
  [#3460](https://github.com/ReviewStage/luke/pull/3460),
  [#3501](https://github.com/ReviewStage/luke/pull/3501))
- Coding agents open a pull request against the base branch you name
  ([#3301](https://github.com/ReviewStage/luke/pull/3301))
- Coding agents get the Linear issue their plan started from
  ([#3283](https://github.com/ReviewStage/luke/pull/3283))
- The sidebar says when the Mac is offline
  ([#3523](https://github.com/ReviewStage/luke/pull/3523))
- A task's plan says who created it and who last edited it under its title
  ([#3622](https://github.com/ReviewStage/luke/pull/3622))
- Tick a plan's checkbox without opening the editor, drawn in the accent
  ([#3450](https://github.com/ReviewStage/luke/pull/3450),
  [#3453](https://github.com/ReviewStage/luke/pull/3453))
- The sidebar scrolls while you drag a row at its edge
  ([#3616](https://github.com/ReviewStage/luke/pull/3616))
- An Inbox row whose box holds a draft wears the Draft pencil, and a form's
  fields stack like the message box
  ([#3661](https://github.com/ReviewStage/luke/pull/3661),
  [#3672](https://github.com/ReviewStage/luke/pull/3672))
- The window's words are selectable and its controls' are not
  ([#3455](https://github.com/ReviewStage/luke/pull/3455))
- A toast's dismiss sits as a badge on its corner
  ([#3652](https://github.com/ReviewStage/luke/pull/3652))

### Fixes

- Fixed pages, lists, and panels showing an empty or false state while they
  load, or a red sentence when a read fails
  ([#3345](https://github.com/ReviewStage/luke/pull/3345),
  [#3451](https://github.com/ReviewStage/luke/pull/3451),
  [#3608](https://github.com/ReviewStage/luke/pull/3608),
  [#3626](https://github.com/ReviewStage/luke/pull/3626),
  [#3627](https://github.com/ReviewStage/luke/pull/3627),
  [#3629](https://github.com/ReviewStage/luke/pull/3629),
  [#3634](https://github.com/ReviewStage/luke/pull/3634),
  [#3639](https://github.com/ReviewStage/luke/pull/3639),
  [#3640](https://github.com/ReviewStage/luke/pull/3640),
  [#3644](https://github.com/ReviewStage/luke/pull/3644),
  [#3647](https://github.com/ReviewStage/luke/pull/3647))
- Fixed an agent whose session ended for good, or whose message no turn took,
  not reading as failed
  ([#3470](https://github.com/ReviewStage/luke/pull/3470),
  [#3520](https://github.com/ReviewStage/luke/pull/3520),
  [#3620](https://github.com/ReviewStage/luke/pull/3620))
- Fixed stopped agents leaving their sandboxes held, and a coding sandbox
  running past three hours
  ([#3478](https://github.com/ReviewStage/luke/pull/3478),
  [#3521](https://github.com/ReviewStage/luke/pull/3521),
  [#3597](https://github.com/ReviewStage/luke/pull/3597))
- Fixed a finished coding agent's run lost to Vercel's retention
  ([#3617](https://github.com/ReviewStage/luke/pull/3617))
- Fixed a dragged sidebar row jumping back into its list or leaving the
  sidebar
  ([#3611](https://github.com/ReviewStage/luke/pull/3611),
  [#3649](https://github.com/ReviewStage/luke/pull/3649))
- Fixed an Inbox answer's files not reaching the agent, and a first message's
  files left uncounted
  ([#3359](https://github.com/ReviewStage/luke/pull/3359),
  [#3475](https://github.com/ReviewStage/luke/pull/3475),
  [#3484](https://github.com/ReviewStage/luke/pull/3484))
- Fixed a teammate's items of agents with no task missing from the Inbox
  ([#3668](https://github.com/ReviewStage/luke/pull/3668))
- Fixed an agent's mention, card, chip, and Inbox row not wearing its
  harness's mark
  ([#3125](https://github.com/ReviewStage/luke/pull/3125),
  [#3637](https://github.com/ReviewStage/luke/pull/3637))
- Fixed a bot co-author drawn without its App's logo
  ([#3623](https://github.com/ReviewStage/luke/pull/3623))
- Fixed a failed or stopped agent's end line showing a per-turn price
  ([#3654](https://github.com/ReviewStage/luke/pull/3654))
- Fixed an agent's live to-do list not running its working mark
  ([#3329](https://github.com/ReviewStage/luke/pull/3329))
- Fixed pull request tabs not named by their number and title
  ([#3334](https://github.com/ReviewStage/luke/pull/3334))
- Fixed the plan editor breaking a task item's checkbox, its layout, or a list
  mixing bullets and task items
  ([#3350](https://github.com/ReviewStage/luke/pull/3350),
  [#3452](https://github.com/ReviewStage/luke/pull/3452),
  [#3610](https://github.com/ReviewStage/luke/pull/3610))
- Fixed the space after a chosen mention not drawn in the message box
  ([#3448](https://github.com/ReviewStage/luke/pull/3448))
- Fixed a joined invitation reading as spent
  ([#3335](https://github.com/ReviewStage/luke/pull/3335))
- Fixed the new-workspace dialog closing after a refused name
  ([#3374](https://github.com/ReviewStage/luke/pull/3374))
- Fixed vertical scrollers scrolling sideways, and an empty, loading column
  drawn as a box
  ([#3461](https://github.com/ReviewStage/luke/pull/3461),
  [#3677](https://github.com/ReviewStage/luke/pull/3677))
- Fixed the bars under a tab strip standing at different heights
  ([#3320](https://github.com/ReviewStage/luke/pull/3320))

### Misc

- Updated the hosted service to accept the cookie session behind an origin
  guard, and to keep its JSON answers private and uncached
  ([#3355](https://github.com/ReviewStage/luke/pull/3355),
  [#3365](https://github.com/ReviewStage/luke/pull/3365),
  [#3479](https://github.com/ReviewStage/luke/pull/3479))
- Updated agent sandboxes to keep one snapshot each and ship Chromium's
  headless shell alone
  ([#3595](https://github.com/ReviewStage/luke/pull/3595),
  [#3601](https://github.com/ReviewStage/luke/pull/3601))

## 0.17.0 — 2026-10-16

### A Pull request tab for every agent

An agent's pull request opens in a tab of its own, a fixed header over
Conversation, Checks, and Files changed. Conversation loads piece by piece,
previews each review thread with its diff, and can hide bots and resolved
threads. Checks run live, show their App, fold, and list the pull request's
deployments. Files changed draws the diff unified or split, with every diff
setting in a popover. Reply on, resolve, and unresolve a thread, submit a
review, or change the pull request as yourself. A review or a comment on the
pull request reaches the agent with what it says.
([#3030](https://github.com/ReviewStage/luke/pull/3030),
[#3116](https://github.com/ReviewStage/luke/pull/3116),
[#3206](https://github.com/ReviewStage/luke/pull/3206),
[#3221](https://github.com/ReviewStage/luke/pull/3221),
[#3229](https://github.com/ReviewStage/luke/pull/3229),
[#3233](https://github.com/ReviewStage/luke/pull/3233),
[#3238](https://github.com/ReviewStage/luke/pull/3238),
[#3239](https://github.com/ReviewStage/luke/pull/3239),
[#3250](https://github.com/ReviewStage/luke/pull/3250),
[#3258](https://github.com/ReviewStage/luke/pull/3258),
[#3261](https://github.com/ReviewStage/luke/pull/3261),
[#3272](https://github.com/ReviewStage/luke/pull/3272),
[#3275](https://github.com/ReviewStage/luke/pull/3275),
[#3292](https://github.com/ReviewStage/luke/pull/3292),
[#3308](https://github.com/ReviewStage/luke/pull/3308))

![#214's Pull request tab in a wide side panel on its Conversation: open and ready to merge, Dana's approving review with her thread on src/members/invite.ts previewed with its diff and your reply, and Vercel's bot comment with its badge.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.17.0/pull-request-tab.png)

### Cards on every chip

Every chip shows a card of what it names when you point at it. An agent's
card works on any task of the workspace. A page's card previews the page and
names who showed each version. A pull request's card gives its files, age,
branches, labels, counts, and the lines it adds and removes. A pull request's
or an issue's card names its author by their GitHub face, and a Linear
issue's card names its assignee.
([#3102](https://github.com/ReviewStage/luke/pull/3102),
[#3106](https://github.com/ReviewStage/luke/pull/3106),
[#3109](https://github.com/ReviewStage/luke/pull/3109),
[#3126](https://github.com/ReviewStage/luke/pull/3126),
[#3140](https://github.com/ReviewStage/luke/pull/3140),
[#3161](https://github.com/ReviewStage/luke/pull/3161),
[#3191](https://github.com/ReviewStage/luke/pull/3191),
[#3234](https://github.com/ReviewStage/luke/pull/3234))

![A coding agent's closing words with its relay#214 chip's card open: Open, +412 −38 in 9 files, opened by dastratakos 31 minutes ago, main ← luke/teammate-invitations, three labels, and its comment and commit counts.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.17.0/cards-on-every-chip.png)

### Improvements

- Mention a workspace's people with @
  ([#3170](https://github.com/ReviewStage/luke/pull/3170))
- Select words in an agent's message and Reply to quote them in the message box
  ([#3025](https://github.com/ReviewStage/luke/pull/3025))
- Open an agent's pushed branch on this Mac in a terminal inside Luke
  ([#3137](https://github.com/ReviewStage/luke/pull/3137))
- Coding agents run an Electron app in their sandbox
  ([#3185](https://github.com/ReviewStage/luke/pull/3185))
- Coding agents send what is ready for review to your Inbox, and Inbox items
  say whose agent asks them
  ([#3162](https://github.com/ReviewStage/luke/pull/3162),
  [#3198](https://github.com/ReviewStage/luke/pull/3198))
- A plan's comment threads stay anchored to their words through every save
  ([#3034](https://github.com/ReviewStage/luke/pull/3034))
- Zoom and pan a picture in the image preview
  ([#3205](https://github.com/ReviewStage/luke/pull/3205))
- Drag the sidebar's pins into the order you want
  ([#3131](https://github.com/ReviewStage/luke/pull/3131))
- New task opens its dialog at once, its name field matches Linear issues,
  and its issue picker searches Linear
  ([#3149](https://github.com/ReviewStage/luke/pull/3149),
  [#3300](https://github.com/ReviewStage/luke/pull/3300))
- Go back and forward with a mouse's side buttons under Logi Options+
  ([#3316](https://github.com/ReviewStage/luke/pull/3316))
- Coding agents read another agent with `read_agent`, and have the `gh stack`
  extension in their sandbox
  ([#3291](https://github.com/ReviewStage/luke/pull/3291),
  [#3296](https://github.com/ReviewStage/luke/pull/3296))
- A coding agent's model is sent only its newest pictures
  ([#3253](https://github.com/ReviewStage/luke/pull/3253))
- A new task opens with the side panel hidden, closing the last tab shuts the
  panel, and Show panel opens the tab you last closed
  ([#3123](https://github.com/ReviewStage/luke/pull/3123),
  [#3159](https://github.com/ReviewStage/luke/pull/3159),
  [#3166](https://github.com/ReviewStage/luke/pull/3166))
- The plan's tab closes beside another tab
  ([#3204](https://github.com/ReviewStage/luke/pull/3204))
- A plan's document opens on its "Edited by" line
  ([#3240](https://github.com/ReviewStage/luke/pull/3240))
- An agent's plan card draws the plan's pictures
  ([#3186](https://github.com/ReviewStage/luke/pull/3186))
- ⌘K finds the open task's archived agents and opens each on its own page
  ([#3107](https://github.com/ReviewStage/luke/pull/3107))
- Settings opens with the caret in its search
  ([#3129](https://github.com/ReviewStage/luke/pull/3129))
- Workspace integrations show each GitHub account's photo
  ([#3139](https://github.com/ReviewStage/luke/pull/3139))
- A call's row names the agent it is about by its chip
  ([#3114](https://github.com/ReviewStage/luke/pull/3114))
- An agent turn's Copy and Copy link sit at its foot
  ([#3178](https://github.com/ReviewStage/luke/pull/3178))
- The window and every web page draw from shared themes
  ([#3119](https://github.com/ReviewStage/luke/pull/3119),
  [#3138](https://github.com/ReviewStage/luke/pull/3138),
  [#3142](https://github.com/ReviewStage/luke/pull/3142))

### Fixes

- Fixed Linear refusing a workspace's connection
  ([#3124](https://github.com/ReviewStage/luke/pull/3124))
- Fixed a refused sign-in renewal waiting on teardown before signing out
  ([#3082](https://github.com/ReviewStage/luke/pull/3082))
- Fixed an agent's pull request chip showing only after the next message
  ([#3081](https://github.com/ReviewStage/luke/pull/3081))
- Fixed toasts standing away from the window's bottom-right corner, and an
  agent's news staying until dismissed
  ([#3180](https://github.com/ReviewStage/luke/pull/3180))
- Fixed the agent's message box losing the caret after a send
  ([#3220](https://github.com/ReviewStage/luke/pull/3220))
- Fixed the @ list staying open when words past a space match nothing
  ([#3241](https://github.com/ReviewStage/luke/pull/3241))
- Fixed Luke's own GitHub App bot drawn as a person
  ([#3208](https://github.com/ReviewStage/luke/pull/3208))
- Fixed Escape leaving the Inbox, and the Inbox opening on a different item
  than the one last chosen
  ([#3183](https://github.com/ReviewStage/luke/pull/3183),
  [#3184](https://github.com/ReviewStage/luke/pull/3184))
- Fixed an Inbox image that lands before its item not being drawn
  ([#3177](https://github.com/ReviewStage/luke/pull/3177))
- Fixed the Draft pencil marking the task that is open
  ([#3145](https://github.com/ReviewStage/luke/pull/3145))
- Fixed the sender of a plan or task not named under its card
  ([#3158](https://github.com/ReviewStage/luke/pull/3158))
- Fixed a section's byline crowding its heading
  ([#3228](https://github.com/ReviewStage/luke/pull/3228))
- Fixed a reply quote in the message box set off differently from a sent quote
  ([#3143](https://github.com/ReviewStage/luke/pull/3143))
- Fixed a chip, an Inbox crumb, or a missing picture keeping a wide gap
  ([#3117](https://github.com/ReviewStage/luke/pull/3117))
- Fixed a tab shown as its glyph losing the glyph under the pointer
  ([#3127](https://github.com/ReviewStage/luke/pull/3127))
- Fixed the plan editor and the message box writing styles the panel refuses
  ([#3136](https://github.com/ReviewStage/luke/pull/3136))

### Misc

- Updated Sentry to its official setup, tracing one request in ten
  ([#3169](https://github.com/ReviewStage/luke/pull/3169),
  [#3247](https://github.com/ReviewStage/luke/pull/3247))

## 0.16.0 — 2026-10-16

### Links that say what they point at

Every Luke link in a plan, a transcript, an Inbox item, or the Call tab is a
chip named for its place: the task's, agent's, page's, or person's own name,
wearing its glyph. A Luke address pasted into a box becomes its chip, and a bare
one in a message is handed to the agent as its mention. A pull request's, a
GitHub issue's, or a Linear issue's link says its title and state, read through
the workspace's own GitHub App or Linear, in an Inbox item through that item's
own workspace. A Luke link pasted into Slack, iMessage, or X unfurls as Luke's
card.
([#3036](https://github.com/ReviewStage/luke/pull/3036),
[#3038](https://github.com/ReviewStage/luke/pull/3038),
[#3047](https://github.com/ReviewStage/luke/pull/3047),
[#3049](https://github.com/ReviewStage/luke/pull/3049),
[#3071](https://github.com/ReviewStage/luke/pull/3071),
[#3074](https://github.com/ReviewStage/luke/pull/3074),
[#3098](https://github.com/ReviewStage/luke/pull/3098))

![An Inbox item whose words carry chips: relay#217 Open, the Linear issue REL-142 In Progress, the Teammate invitations task, relay#209 Merged, relay#214 and #216 with their states, and Dana Moreno, around the lines of code it changes.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.16.0/links.png)

### Agents that start, mention, and archive agents

A coding agent starts another coding agent on its own task or on any task of
its workspace, which `list_tasks` finds, and the new agent reports back to it.
The @ list offers every coding agent of the workspace, labeled by its task,
and coding agents write mentions too. Luke and coding agents read any page of
the workspace with `read_page`, so a page mention points at the page rather
than carrying it. An agent can archive or unarchive another, and the archived
agent's card and banner say who archived it and why. A message from another
coding agent is drawn under that agent's mark.
([#3028](https://github.com/ReviewStage/luke/pull/3028),
[#3029](https://github.com/ReviewStage/luke/pull/3029),
[#3064](https://github.com/ReviewStage/luke/pull/3064),
[#3067](https://github.com/ReviewStage/luke/pull/3067),
[#3068](https://github.com/ReviewStage/luke/pull/3068),
[#3076](https://github.com/ReviewStage/luke/pull/3076),
[#3078](https://github.com/ReviewStage/luke/pull/3078),
[#3088](https://github.com/ReviewStage/luke/pull/3088),
[#3093](https://github.com/ReviewStage/luke/pull/3093))

![A coding agent's transcript: asked to hand the invite email on, it starts a coding agent; Invite emails reports back under its own name; the agent mentions it as a chip and archives the Postmark spike.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.16.0/agents-that-start-agents.png)

### Start a task without planning

New task has a Plan switch. Turn it off and the task starts with an empty
plan and no call, and the switch stays as you left it next time.
([#3083](https://github.com/ReviewStage/luke/pull/3083))

### Luke at any width

A narrow window or side panel keeps everything in reach. A side panel's file
tree, Changes tree, and Terminal shells float over a skinny tab, peeked by hover
and opened by their toggle, as the main sidebar does. Tab strips shrink, then
fold to glyphs, then scroll with the chosen tab in view. The plan, an agent's
transcript, the call bar, Settings, Home, the Inbox, and the sidebar's foot all
read in a narrow column, and toasts, dialogs, and menus stay on screen in a
short window.
([#3089](https://github.com/ReviewStage/luke/pull/3089),
[#3090](https://github.com/ReviewStage/luke/pull/3090),
[#3079](https://github.com/ReviewStage/luke/pull/3079),
[#3056](https://github.com/ReviewStage/luke/pull/3056),
[#3055](https://github.com/ReviewStage/luke/pull/3055),
[#3058](https://github.com/ReviewStage/luke/pull/3058),
[#3052](https://github.com/ReviewStage/luke/pull/3052),
[#3053](https://github.com/ReviewStage/luke/pull/3053),
[#3054](https://github.com/ReviewStage/luke/pull/3054),
[#3050](https://github.com/ReviewStage/luke/pull/3050),
[#3043](https://github.com/ReviewStage/luke/pull/3043),
[#3051](https://github.com/ReviewStage/luke/pull/3051),
[#3059](https://github.com/ReviewStage/luke/pull/3059))

![A side panel 340 points wide: its tab strip folded to glyphs beside the chosen invite.ts, and the file tree floating over the code.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.16.0/luke-at-any-width.png)

### Improvements

- An MCP server's chip shows the server's row and tools, and says whether the
  turn is handed it ([#3097](https://github.com/ReviewStage/luke/pull/3097))
- What scrolls fades beneath every pinned bar, banner, and call timer
  ([#3057](https://github.com/ReviewStage/luke/pull/3057))
- The keyboard's focus ring is drawn once, whole, on the shape you see, and
  scrolls its control in with room to spare
  ([#3044](https://github.com/ReviewStage/luke/pull/3044),
  [#3045](https://github.com/ReviewStage/luke/pull/3045),
  [#3046](https://github.com/ReviewStage/luke/pull/3046),
  [#3069](https://github.com/ReviewStage/luke/pull/3069))
- Settings, dialogs, and empty states say less and only what helps
  ([#3096](https://github.com/ReviewStage/luke/pull/3096))

### Fixes

- Fixed Open in Luke opening a bare Electron rather than Luke
  ([#3063](https://github.com/ReviewStage/luke/pull/3063))
- Fixed Reopen on an account still signing in adding a new account, and a
  disconnect deleting an account added under the same name
  ([#3039](https://github.com/ReviewStage/luke/pull/3039))
- Fixed an agent whose harness is not yet known wearing a stray glyph
  ([#3094](https://github.com/ReviewStage/luke/pull/3094))
- Fixed a plan picture's last editor drawn over the text rather than in the
  viewer ([#3073](https://github.com/ReviewStage/luke/pull/3073))
- Fixed an empty plan drawing a summary and its button
  ([#3072](https://github.com/ReviewStage/luke/pull/3072))
- Fixed a click on an empty plan's panel not putting the caret in its text
  ([#3075](https://github.com/ReviewStage/luke/pull/3075))
- Fixed an Inbox picture standing taller than a screenful
  ([#3065](https://github.com/ReviewStage/luke/pull/3065))
- Fixed a chip parting from the punctuation after it at a line's end
  ([#3060](https://github.com/ReviewStage/luke/pull/3060))

### Misc

- Added a View › Developer menu and named side-by-side instances to development
  builds ([#3080](https://github.com/ReviewStage/luke/pull/3080),
  [#3087](https://github.com/ReviewStage/luke/pull/3087))

## 0.15.0 — 2026-10-16

### Pictures in plans

Paste or drop a picture into a plan, or insert one with ⌥⌘I: it shows at
once while it uploads, with its alt text and caption in place, and a failed
upload offers Retry. A plan's pictures are drawn on its page and in its
versions, open over the window, and are served only to its workspace's
members. A coding agent adds a screenshot from its sandbox to the plan, and
coding agents and Luke look at a plan's pictures when the alt text is not
enough.
([#2895](https://github.com/ReviewStage/luke/pull/2895),
[#2913](https://github.com/ReviewStage/luke/pull/2913),
[#2914](https://github.com/ReviewStage/luke/pull/2914),
[#2943](https://github.com/ReviewStage/luke/pull/2943),
[#2945](https://github.com/ReviewStage/luke/pull/2945),
[#2991](https://github.com/ReviewStage/luke/pull/2991),
[#3008](https://github.com/ReviewStage/luke/pull/3008))

![The Teammate invitations plan over the whole window, its Goal holding Dana's design of the invite dialog as a picture with its caption under it.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.15.0/pictures-in-plans.png)

### Pictures from coding agents

A coding agent or its worker shows you pictures from its sandbox, such as a
screenshot of what it built, taken in the sandbox's own Chromium after a
change to anything visible, and its transcript draws them
in place: one picture large, a few in a row, many as thumbnails. An
integration's pictures stand as chips under its call. A picture opens in a
viewer that walks the whole set, and Add to plan puts it in the agent's plan,
with Undo.
([#2911](https://github.com/ReviewStage/luke/pull/2911),
[#2906](https://github.com/ReviewStage/luke/pull/2906),
[#2919](https://github.com/ReviewStage/luke/pull/2919),
[#2927](https://github.com/ReviewStage/luke/pull/2927),
[#2979](https://github.com/ReviewStage/luke/pull/2979),
[#3004](https://github.com/ReviewStage/luke/pull/3004))

![The picture viewer open over a coding agent's transcript on the second of three screenshots it took of Relay's members page, with Add to plan in its head.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.15.0/pictures-from-coding-agents.png)

### A person's page

Press a person anywhere to open their page in the workspace: what they are
working on now, what waits on their answer, the tasks they created, and their
other agents. ⌘K's People filter, Settings › Workspace › Members, and Your
profile in the account menu lead there too. Their tasks in sidebar filters the
sidebar to them, and Copy link copies a link to their page. A member who left
keeps their picture, grayed, and their name says they left.
([#2982](https://github.com/ReviewStage/luke/pull/2982),
[#2983](https://github.com/ReviewStage/luke/pull/2983),
[#2984](https://github.com/ReviewStage/luke/pull/2984),
[#2985](https://github.com/ReviewStage/luke/pull/2985),
[#2986](https://github.com/ReviewStage/luke/pull/2986),
[#2995](https://github.com/ReviewStage/luke/pull/2995),
[#3001](https://github.com/ReviewStage/luke/pull/3001),
[#3015](https://github.com/ReviewStage/luke/pull/3015))

![Dana Moreno's page in acme: what she has working now, two questions waiting on her answer, the tasks she created, and her other agents, its ⋯ menu open on Copy link.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.15.0/a-persons-page.png)

### Copy link to anything

Copy link now reaches nearly every place in Luke: an agent, its worker, its
Changes, a message in its transcript, a page, the Call tab, a version, an Inbox
item, and a Settings page. ⌥⌘C copies the link of what is open, ⌘K offers Copy
link to each thing at hand, and every copy says Link copied. A Luke link opens
its place in the window, and a place the reader cannot reach is Not found.
([#2950](https://github.com/ReviewStage/luke/pull/2950),
[#2969](https://github.com/ReviewStage/luke/pull/2969),
[#2970](https://github.com/ReviewStage/luke/pull/2970),
[#2971](https://github.com/ReviewStage/luke/pull/2971),
[#2972](https://github.com/ReviewStage/luke/pull/2972),
[#2973](https://github.com/ReviewStage/luke/pull/2973),
[#2974](https://github.com/ReviewStage/luke/pull/2974),
[#2975](https://github.com/ReviewStage/luke/pull/2975),
[#3017](https://github.com/ReviewStage/luke/pull/3017))

### Pull requests as you

A coding agent you start commits as you, with Luke as co-author, and its pull
request is opened as you, so it is yours on GitHub. The Changes tab names Luke
beside you, and where an agent had to write as the GitHub App, it says why.
([#2952](https://github.com/ReviewStage/luke/pull/2952),
[#2963](https://github.com/ReviewStage/luke/pull/2963),
[#2976](https://github.com/ReviewStage/luke/pull/2976))

### Start a task from Linear

An owner or admin connects Linear once for the whole workspace in Settings ›
Workspace › Integrations. Then New task in the sidebar offers the workspace's
Linear issues, and picking one starts the task with that issue as Luke's
context. Agents in the workspace use its Linear connection.
([#2859](https://github.com/ReviewStage/luke/pull/2859))

![The sidebar with New task's picker open on acme's Linear issues, each with its key and state, a search field above them and Blank task below.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.15.0/start-a-task-from-linear.png)

### Several accounts at one integration

Connect more than one account at a provider, such as a work and a personal
Notion, in Settings › Integrations. Each stands as a row of its own, named for
its workspace there, in Settings and in the MCP popover, and agents are handed
each as a connection of its own, asking which one you mean where you have not
said.
([#2858](https://github.com/ReviewStage/luke/pull/2858),
[#2864](https://github.com/ReviewStage/luke/pull/2864),
[#2867](https://github.com/ReviewStage/luke/pull/2867),
[#2868](https://github.com/ReviewStage/luke/pull/2868),
[#2869](https://github.com/ReviewStage/luke/pull/2869),
[#2896](https://github.com/ReviewStage/luke/pull/2896),
[#2897](https://github.com/ReviewStage/luke/pull/2897),
[#2915](https://github.com/ReviewStage/luke/pull/2915),
[#2994](https://github.com/ReviewStage/luke/pull/2994))

### Agents that talk to each other

On a call, Luke lists, reads, and messages every coding agent in the task's
workspace, each named with its task, and coding agents list and message the
other coding agents of their workspace. In an agent's box, @ also offers the
task's pages and its other agents.
([#3026](https://github.com/ReviewStage/luke/pull/3026),
[#3027](https://github.com/ReviewStage/luke/pull/3027),
[#2822](https://github.com/ReviewStage/luke/pull/2822),
[#3031](https://github.com/ReviewStage/luke/pull/3031))

### Drafts kept

What you type in an agent's box or an Inbox answer stays when you switch tabs
or tasks, kept per agent, task, and item on this Mac, and a pencil marks
a draft waiting out of sight.
([#2925](https://github.com/ReviewStage/luke/pull/2925),
[#2948](https://github.com/ReviewStage/luke/pull/2948),
[#3005](https://github.com/ReviewStage/luke/pull/3005))

### Improvements

- A review, a comment, or a later failed check on an agent's pull request
  reaches the agent as a message from GitHub
  ([#3007](https://github.com/ReviewStage/luke/pull/3007))
- A coding agent waits on its checks or a deploy without spending a model step
  on each look ([#3000](https://github.com/ReviewStage/luke/pull/3000))
- Settings › Notifications sends a test notification and says when macOS has
  Luke's notifications off
  ([#3011](https://github.com/ReviewStage/luke/pull/3011))
- ⌘F finds on every page that stands in the window
  ([#2964](https://github.com/ReviewStage/luke/pull/2964))
- ⌘K groups, orders, and filters the sidebar's tasks, and archived tasks are a
  view of the sidebar's list rather than a group at its foot
  ([#2904](https://github.com/ReviewStage/luke/pull/2904),
  [#2905](https://github.com/ReviewStage/luke/pull/2905),
  [#2966](https://github.com/ReviewStage/luke/pull/2966))
- Luke and coding agents edit anywhere in the plan, headings included, and a
  batch of their edits lands whole or not at all
  ([#2916](https://github.com/ReviewStage/luke/pull/2916))
- ⌘K offers Pin task or Unpin task for the task on screen
  ([#3021](https://github.com/ReviewStage/luke/pull/3021))
- A GitHub bot wears a bot badge beside its own GitHub picture
  ([#3022](https://github.com/ReviewStage/luke/pull/3022))
- Mark a task unread from its menus and ⌘K, and read again
  ([#2961](https://github.com/ReviewStage/luke/pull/2961))
- A task's last update counts its agents' finished turns, so a task moves up
  the sidebar when its agent finishes
  ([#2935](https://github.com/ReviewStage/luke/pull/2935))
- A task row grouped by creator names no repository
  ([#3003](https://github.com/ReviewStage/luke/pull/3003))
- A note typed on an Inbox item that asks nothing back reaches the agent, and
  the box says so ([#2946](https://github.com/ReviewStage/luke/pull/2946))
- A task's Inbox heads its list with the Inbox's name and Needs you, as the
  window's Inbox does ([#2918](https://github.com/ReviewStage/luke/pull/2918))
- An integration's MCP call wears its logo and names its own tool
  ([#2934](https://github.com/ReviewStage/luke/pull/2934))
- New task's workspace and repository chips are the searchable pickers
  Settings uses, and the repository list drops its "on GitHub" heading
  ([#2930](https://github.com/ReviewStage/luke/pull/2930),
  [#2928](https://github.com/ReviewStage/luke/pull/2928))
- Luke's and an agent's marks stand bare where nothing overlaps them
  ([#2990](https://github.com/ReviewStage/luke/pull/2990),
  [#3014](https://github.com/ReviewStage/luke/pull/3014))
- A hover card offers no Open of its own, since a press on what it hangs from
  opens it ([#2992](https://github.com/ReviewStage/luke/pull/2992))

### Fixes

- Fixed the agent composer's and the Inbox answer box's controls piling on
  each other in a narrow column, a ⋯ now taking in what does not fit
  ([#3013](https://github.com/ReviewStage/luke/pull/3013))
- Fixed Needs you keeping an answered item in the list, and it now says when
  nothing needs you ([#3002](https://github.com/ReviewStage/luke/pull/3002))
- Fixed a message that reached an agent mid-turn being drawn above the turn
  rather than where it arrived
  ([#3023](https://github.com/ReviewStage/luke/pull/3023))
- Fixed a coding agent sometimes never getting its title
  ([#3024](https://github.com/ReviewStage/luke/pull/3024))
- Fixed a quote in a transcript or plan standing far indented and in italics
  ([#3033](https://github.com/ReviewStage/luke/pull/3033))
- Fixed the page a pasted Luke link opens, and the sign-in pages, showing no
  icon in the browser's tab
  ([#3035](https://github.com/ReviewStage/luke/pull/3035))
- Fixed a message to a coding agent started before October 15 staying at
  Starting ([#3010](https://github.com/ReviewStage/luke/pull/3010))

### Misc

- Added repository checks that keep logic out of the agents' apps and refuse a
  tracked literal shaped like a provider's credential
  ([#2889](https://github.com/ReviewStage/luke/pull/2889),
  [#2988](https://github.com/ReviewStage/luke/pull/2988))

## 0.14.0 — 2026-10-15

### The Terminal tab

Every coding agent has a Terminal tab: a shell in the agent's own sandbox,
with its repository checked out and its GitHub sign-in kept fresh. Start,
rename, and end more shells beside it, each marked while it runs, and ⌘F
finds in a shell's scrollback. ⌘J, ⌘K's New terminal, the panel's +, and an
agent's ⋯ and right-click open one. A shell Luke cannot reach says why, and
the sandbox stays up while a terminal is open, stopping five idle minutes
after.
([#2575](https://github.com/ReviewStage/luke/pull/2575),
[#2592](https://github.com/ReviewStage/luke/pull/2592),
[#2599](https://github.com/ReviewStage/luke/pull/2599),
[#2591](https://github.com/ReviewStage/luke/pull/2591),
[#2639](https://github.com/ReviewStage/luke/pull/2639),
[#2600](https://github.com/ReviewStage/luke/pull/2600),
[#2611](https://github.com/ReviewStage/luke/pull/2611),
[#2622](https://github.com/ReviewStage/luke/pull/2622),
[#2640](https://github.com/ReviewStage/luke/pull/2640),
[#2703](https://github.com/ReviewStage/luke/pull/2703),
[#2814](https://github.com/ReviewStage/luke/pull/2814),
[#2817](https://github.com/ReviewStage/luke/pull/2817))

![A coding agent's Terminal tab full screen: pnpm test src/members has just passed 54 tests in the agent's sandbox, beside its shells, tests, a running dev server, and psql.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.14.0/the-terminal-tab.png)

### @-mentions

Type @ in the plan or in a coding agent's message box to mention a file, a
folder, or one of the plan's sections; in the agent's box, @ also offers the
repository's skills and your MCP servers and their tools. A mention is a chip
wherever it is drawn, a renamed heading renames its mentions, and Luke never
drops one when he corrects the plan. The agent is handed what it cannot read
itself, and a server or tool mentioned rides along on the next turn alone. In
a File tab, ⌥⌘K mentions the selected lines, pinned to their commit, and a
pasted link to an integration's page is a chip that brings its server along.
([#2593](https://github.com/ReviewStage/luke/pull/2593),
[#2603](https://github.com/ReviewStage/luke/pull/2603),
[#2586](https://github.com/ReviewStage/luke/pull/2586),
[#2624](https://github.com/ReviewStage/luke/pull/2624),
[#2653](https://github.com/ReviewStage/luke/pull/2653),
[#2664](https://github.com/ReviewStage/luke/pull/2664),
[#2643](https://github.com/ReviewStage/luke/pull/2643),
[#2668](https://github.com/ReviewStage/luke/pull/2668),
[#2683](https://github.com/ReviewStage/luke/pull/2683),
[#2721](https://github.com/ReviewStage/luke/pull/2721),
[#2792](https://github.com/ReviewStage/luke/pull/2792),
[#2795](https://github.com/ReviewStage/luke/pull/2795))

![An agent's message box with a memberships.ts chip and @migr typed, its @ list offering the migrations folder and a migration file, the plan's Migration section, the db-migrations skill, and Neon's migration tools.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.14.0/at-mentions.png)

### Who did what

Everyone is drawn one way: a person on a circle with their picture, and Luke or
a coding agent on a rounded square. A plan's "Edited by" line and its section
bylines name whoever wrote it, the time opening the history, and a task's ⋯ menu
ends with who created and last edited it. A teammate's call is headed by their
face and name, their messages in an agent's tab carry it, and an agent a
teammate started, an Inbox answer, and a command run on someone's Mac each say
whose it was. A task someone else created wears their face in the sidebar, and
its card, crumb, Home, and ⌘K name who created it.
([#2784](https://github.com/ReviewStage/luke/pull/2784),
[#2794](https://github.com/ReviewStage/luke/pull/2794),
[#2796](https://github.com/ReviewStage/luke/pull/2796),
[#2793](https://github.com/ReviewStage/luke/pull/2793),
[#2779](https://github.com/ReviewStage/luke/pull/2779),
[#2774](https://github.com/ReviewStage/luke/pull/2774),
[#2775](https://github.com/ReviewStage/luke/pull/2775),
[#2773](https://github.com/ReviewStage/luke/pull/2773),
[#2742](https://github.com/ReviewStage/luke/pull/2742),
[#2748](https://github.com/ReviewStage/luke/pull/2748),
[#2702](https://github.com/ReviewStage/luke/pull/2702),
[#2715](https://github.com/ReviewStage/luke/pull/2715),
[#2638](https://github.com/ReviewStage/luke/pull/2638),
[#2853](https://github.com/ReviewStage/luke/pull/2853),
[#2854](https://github.com/ReviewStage/luke/pull/2854),
[#2873](https://github.com/ReviewStage/luke/pull/2873),
[#2875](https://github.com/ReviewStage/luke/pull/2875),
[#2877](https://github.com/ReviewStage/luke/pull/2877))

![The Teammate invitations plan, edited by Dana Moreno on her face under its acme › relay crumb and the five who can edit it, its sections signed by Dana, Luke during your call, a coding agent, and Jordan Lee.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.14.0/who-did-what.png)

### Workspaces, clearer

The workspace heads the sidebar by its tile, its photo or first letter, and
who shares it, and the window's title, New task, and a task's crumbs say
where you are: "acme › relay" and "5 can edit" over its title. Switching
workspaces opens its last task or its home, the Inbox follows, and Search
names the others. A personal workspace takes your name. Owners and admins
rename a workspace and set its photo, the owner makes members admins and hands
the workspace over to leave it, and an invite stays good after whoever sent it
leaves. A task whose repository its workspace cannot reach says so over every
tab and offers Move to workspace, which says who loses and gains it.
([#2718](https://github.com/ReviewStage/luke/pull/2718),
[#2712](https://github.com/ReviewStage/luke/pull/2712),
[#2802](https://github.com/ReviewStage/luke/pull/2802),
[#2719](https://github.com/ReviewStage/luke/pull/2719),
[#2723](https://github.com/ReviewStage/luke/pull/2723),
[#2730](https://github.com/ReviewStage/luke/pull/2730),
[#2808](https://github.com/ReviewStage/luke/pull/2808),
[#2733](https://github.com/ReviewStage/luke/pull/2733),
[#2736](https://github.com/ReviewStage/luke/pull/2736),
[#2741](https://github.com/ReviewStage/luke/pull/2741),
[#2764](https://github.com/ReviewStage/luke/pull/2764),
[#2786](https://github.com/ReviewStage/luke/pull/2786),
[#2788](https://github.com/ReviewStage/luke/pull/2788),
[#2789](https://github.com/ReviewStage/luke/pull/2789),
[#2772](https://github.com/ReviewStage/luke/pull/2772),
[#2749](https://github.com/ReviewStage/luke/pull/2749),
[#2750](https://github.com/ReviewStage/luke/pull/2750),
[#2757](https://github.com/ReviewStage/luke/pull/2757),
[#2820](https://github.com/ReviewStage/luke/pull/2820),
[#2824](https://github.com/ReviewStage/luke/pull/2824),
[#2840](https://github.com/ReviewStage/luke/pull/2840),
[#2845](https://github.com/ReviewStage/luke/pull/2845),
[#2761](https://github.com/ReviewStage/luke/pull/2761),
[#2771](https://github.com/ReviewStage/luke/pull/2771),
[#2803](https://github.com/ReviewStage/luke/pull/2803),
[#2804](https://github.com/ReviewStage/luke/pull/2804),
[#2870](https://github.com/ReviewStage/luke/pull/2870))

![The sidebar headed by acme's mark and its five members, its switcher open on Dean's personal workspace, acme, and Harbor Labs, over acme's tasks.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.14.0/workspaces-clearer.png)

### Tasks

What you work through with Luke is now a task, and the plan is the document
inside it: the sidebar, New task, ⌘K, the Tasks menu, and every notice say
so. A coding agent's own instructions are its Prompt.
([#2835](https://github.com/ReviewStage/luke/pull/2835),
[#2841](https://github.com/ReviewStage/luke/pull/2841),
[#2844](https://github.com/ReviewStage/luke/pull/2844),
[#2848](https://github.com/ReviewStage/luke/pull/2848))

### Luke links

Copy link to task, in a task's ⋯ menu or the ⋯ beside its title, copies a
link that opens the task in Luke at its section: pressed in the window, from
another app through tryluke://, or from a browser through a page whose one
press opens Luke and which says what to check when nothing opens.
([#2695](https://github.com/ReviewStage/luke/pull/2695),
[#2696](https://github.com/ReviewStage/luke/pull/2696),
[#2697](https://github.com/ReviewStage/luke/pull/2697),
[#2819](https://github.com/ReviewStage/luke/pull/2819),
[#2831](https://github.com/ReviewStage/luke/pull/2831))

### Improvements

- The sidebar lists tasks in one section, grouped by repository, by creator,
  or not at all, in the order you choose, and filters them by who created them
  ([#2893](https://github.com/ReviewStage/luke/pull/2893),
  [#2899](https://github.com/ReviewStage/luke/pull/2899))
- The Changes tab and card name who opened the pull request, its reviewers by
  where each stands, its commit authors, and its review comments
  ([#2862](https://github.com/ReviewStage/luke/pull/2862),
  [#2863](https://github.com/ReviewStage/luke/pull/2863),
  [#2865](https://github.com/ReviewStage/luke/pull/2865),
  [#2878](https://github.com/ReviewStage/luke/pull/2878))
- A Mermaid fence in a plan draws as its diagram, in the read view and under
  its code in the editor
  ([#2890](https://github.com/ReviewStage/luke/pull/2890))
- A workspace holds several GitHub installations, listed in Settings ›
  Workspace and managed on GitHub
  ([#2642](https://github.com/ReviewStage/luke/pull/2642),
  [#2644](https://github.com/ReviewStage/luke/pull/2644))
- Start a task without a name: it stands as Untitled until you name it
  ([#2888](https://github.com/ReviewStage/luke/pull/2888))
- An Inbox item standing alone says where it stands, 2 of 8, and steps through
  the list by its arrows, J, and K, and a settled one offers the next that
  needs you where its box stood
  ([#2882](https://github.com/ReviewStage/luke/pull/2882),
  [#2885](https://github.com/ReviewStage/luke/pull/2885))
- A task counts as read the moment it opens, on whichever of its tabs
  ([#2900](https://github.com/ReviewStage/luke/pull/2900))
- A pinned task is pinned for you alone, not for the whole workspace
  ([#2901](https://github.com/ReviewStage/luke/pull/2901))
- Luke answers sooner on a call, his replies waiting on nothing earlier, and a
  call greets you from where the last one left off
  ([#2623](https://github.com/ReviewStage/luke/pull/2623))
- A link is one quiet underline, a bare address says its host and path with a
  ↗, and cards, Inbox rows, and notifications name a link rather than print it
  ([#2800](https://github.com/ReviewStage/luke/pull/2800),
  [#2815](https://github.com/ReviewStage/luke/pull/2815),
  [#2798](https://github.com/ReviewStage/luke/pull/2798),
  [#2797](https://github.com/ReviewStage/luke/pull/2797))
- Executor joins Settings › Integrations, every tool offered and its approvals
  put to you ([#2590](https://github.com/ReviewStage/luke/pull/2590))
- Settings › Integrations searches integrations and tools on its own, and a
  tool opens onto a page of its own there and in the MCP popover
  ([#2635](https://github.com/ReviewStage/luke/pull/2635),
  [#2700](https://github.com/ReviewStage/luke/pull/2700))
- A window too narrow for the sidebar folds it to float over the work, and a
  narrow Inbox opens on its item, the list a press of ‹ Inbox away
  ([#2679](https://github.com/ReviewStage/luke/pull/2679),
  [#2680](https://github.com/ReviewStage/luke/pull/2680),
  [#2879](https://github.com/ReviewStage/luke/pull/2879))
- An Inbox option the agent recommends wears a Recommended badge
  ([#2881](https://github.com/ReviewStage/luke/pull/2881))
- A repository out of reach says why under the composer and offers what mends
  it ([#2573](https://github.com/ReviewStage/luke/pull/2573),
  [#2588](https://github.com/ReviewStage/luke/pull/2588))
- A sign-in Connect canceled or refused says so, with Try again
  ([#2595](https://github.com/ReviewStage/luke/pull/2595),
  [#2604](https://github.com/ReviewStage/luke/pull/2604))
- The repository chip says when a workspace's GitHub was removed or suspended
  on GitHub, rather than that none is connected
  ([#2834](https://github.com/ReviewStage/luke/pull/2834))
- Each column's ⋯ offers the chosen tab's actions, and tab housekeeping stays
  on the right-click ([#2783](https://github.com/ReviewStage/luke/pull/2783))
- The sidebar sets an unread task in semibold and a read one in a quieter ink,
  every row 30px tall ([#2801](https://github.com/ReviewStage/luke/pull/2801))
- Every window draws its words without the Mac's font smoothing
  ([#2807](https://github.com/ReviewStage/luke/pull/2807))
- The sign-in's buttons stand taller and wear "Last used" on the corner of the
  one it marks ([#2782](https://github.com/ReviewStage/luke/pull/2782),
  [#2785](https://github.com/ReviewStage/luke/pull/2785))
- A tool-call group leads with its fold's chevron, wears the failed mark where
  a call it holds failed, and a subagent's tab groups its calls as its agent's
  does ([#2892](https://github.com/ReviewStage/luke/pull/2892),
  [#2907](https://github.com/ReviewStage/luke/pull/2907))
- No button, menu item, or command ends its name with an ellipsis
  ([#2821](https://github.com/ReviewStage/luke/pull/2821))

### Fixes

- Fixed a sidebar group not listing its tasks newest updated first
  ([#2818](https://github.com/ReviewStage/luke/pull/2818))
- Fixed Settings saying Connected for a GitHub installation that GitHub
  removed or suspended
  ([#2828](https://github.com/ReviewStage/luke/pull/2828),
  [#2829](https://github.com/ReviewStage/luke/pull/2829))
- Fixed an agent's terminals failing to list in a busy account
  ([#2809](https://github.com/ReviewStage/luke/pull/2809))
- Fixed "Changed since you last looked" missing a teammate's saves
  ([#2689](https://github.com/ReviewStage/luke/pull/2689))
- Fixed Home missing a teammate's agent's open items
  ([#2755](https://github.com/ReviewStage/luke/pull/2755))
- Fixed the Call tab not naming a teammate's call
  ([#2694](https://github.com/ReviewStage/luke/pull/2694))
- Fixed Choose a model's menu hanging away from its button and showing a stale
  catalog ([#2763](https://github.com/ReviewStage/luke/pull/2763))
- Fixed an open popover jumping as its button grew or shrank
  ([#2629](https://github.com/ReviewStage/luke/pull/2629))
- Fixed a call's card floating over a version history's versions
  ([#2816](https://github.com/ReviewStage/luke/pull/2816))
- Fixed Contact us opening inside the account menu rather than beside it
  ([#2649](https://github.com/ReviewStage/luke/pull/2649))
- Fixed Settings › Profile and Settings › Workspace drawing you unlike the rest
  of the window, and offering Remove on your own row
  ([#2810](https://github.com/ReviewStage/luke/pull/2810),
  [#2813](https://github.com/ReviewStage/luke/pull/2813))
- Fixed a transparent workspace photo showing its letter tile behind it
  ([#2769](https://github.com/ReviewStage/luke/pull/2769))
- Fixed a picture on its own line opening in the plan editor as something you
  could not edit ([#2886](https://github.com/ReviewStage/luke/pull/2886))
- Fixed a menu's second submenu item not opening its submenu on hover
  ([#2917](https://github.com/ReviewStage/luke/pull/2917))
- Fixed Luke's face moving on the sign-in screen
  ([#2891](https://github.com/ReviewStage/luke/pull/2891))
- Fixed an agent's to-do list sitting off its rows' text, its item in progress
  now wearing the working mark
  ([#2874](https://github.com/ReviewStage/luke/pull/2874))
- Fixed an inline chip sitting off its line's baseline, a section's byline
  sitting off its ⋯, and a page's empty state sitting low
  ([#2856](https://github.com/ReviewStage/luke/pull/2856),
  [#2658](https://github.com/ReviewStage/luke/pull/2658),
  [#2832](https://github.com/ReviewStage/luke/pull/2832))

### Misc

- Updated the renderer to load Settings, analytics, and the markdown parser as
  chunks of their own, its main bundle 18% smaller
  ([#2738](https://github.com/ReviewStage/luke/pull/2738),
  [#2743](https://github.com/ReviewStage/luke/pull/2743))
- Updated the code's layout so application logic lives in `packages/`, under
  one `@luke/*` scope ([#2648](https://github.com/ReviewStage/luke/pull/2648),
  [#2652](https://github.com/ReviewStage/luke/pull/2652),
  [#2654](https://github.com/ReviewStage/luke/pull/2654),
  [#2659](https://github.com/ReviewStage/luke/pull/2659),
  [#2728](https://github.com/ReviewStage/luke/pull/2728))
- Added screenshots to 0.13.0 from its own build
  ([#2645](https://github.com/ReviewStage/luke/pull/2645))

## 0.13.0 — 2026-10-14

### Workspaces

Plans now live in workspaces you share with your team. Every account starts
with a personal workspace, and the sidebar switches between workspaces and
creates new ones. A workspace's members read and write its plans, its coding
agents, and their calls. Settings › Workspace invites people by link, lists
the invites still pending, removes members, and connects the workspace's own
GitHub organization, whose installation is the only source of its
repositories. Your personal GitHub link moves to Settings › Integrations, and
the Mac signs in once and holds a session of its own.
([#2110](https://github.com/ReviewStage/luke/pull/2110),
[#2111](https://github.com/ReviewStage/luke/pull/2111),
[#2122](https://github.com/ReviewStage/luke/pull/2122),
[#2133](https://github.com/ReviewStage/luke/pull/2133),
[#2151](https://github.com/ReviewStage/luke/pull/2151),
[#2152](https://github.com/ReviewStage/luke/pull/2152),
[#2124](https://github.com/ReviewStage/luke/pull/2124),
[#2250](https://github.com/ReviewStage/luke/pull/2250),
[#2268](https://github.com/ReviewStage/luke/pull/2268),
[#2274](https://github.com/ReviewStage/luke/pull/2274),
[#2396](https://github.com/ReviewStage/luke/pull/2396),
[#2135](https://github.com/ReviewStage/luke/pull/2135),
[#2153](https://github.com/ReviewStage/luke/pull/2153),
[#2414](https://github.com/ReviewStage/luke/pull/2414),
[#2418](https://github.com/ReviewStage/luke/pull/2418),
[#2427](https://github.com/ReviewStage/luke/pull/2427),
[#2500](https://github.com/ReviewStage/luke/pull/2500),
[#2501](https://github.com/ReviewStage/luke/pull/2501),
[#2502](https://github.com/ReviewStage/luke/pull/2502),
[#2503](https://github.com/ReviewStage/luke/pull/2503),
[#2504](https://github.com/ReviewStage/luke/pull/2504),
[#2505](https://github.com/ReviewStage/luke/pull/2505),
[#2508](https://github.com/ReviewStage/luke/pull/2508),
[#2524](https://github.com/ReviewStage/luke/pull/2524),
[#2539](https://github.com/ReviewStage/luke/pull/2539),
[#2566](https://github.com/ReviewStage/luke/pull/2566))

![Settings › Workspace on acme: Dean is its owner, five members and a pending invite to sam@acme.dev with its link to copy, and acme's GitHub organization connected for its repositories.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.13.0/workspaces.png)

### Eight more integrations

GitHub, Granola, Mercury, Neon, PostHog, Supabase, Vercel, and Y Combinator
join Linear, Notion, Sentry, and Slack in Settings › Integrations. Every tool
a server offers is now offered to Luke and coding agents, Slack's writes
included. GitHub connects through your own GitHub sign-in. An integration
reads Connected only once its server answers with tools, and says the server's
own reason when it does not.
([#2495](https://github.com/ReviewStage/luke/pull/2495),
[#2499](https://github.com/ReviewStage/luke/pull/2499),
[#2479](https://github.com/ReviewStage/luke/pull/2479),
[#2490](https://github.com/ReviewStage/luke/pull/2490),
[#2532](https://github.com/ReviewStage/luke/pull/2532))

![Settings › Integrations with all twelve integrations connected, from GitHub to Y Combinator, each saying how many tools its server offers.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.13.0/eight-more-integrations.png)

### The MCP popover

The MCP button in a coding agent's message box searches servers and their
tools, lists Connected apart from Not connected, and opens a server onto its
tools in place, each tool onto its whole description. Settings › Integrations
searches the same way, and a connected row opens onto its tools.
([#2527](https://github.com/ReviewStage/luke/pull/2527),
[#2528](https://github.com/ReviewStage/luke/pull/2528),
[#2542](https://github.com/ReviewStage/luke/pull/2542),
[#2554](https://github.com/ReviewStage/luke/pull/2554))

![The MCP popover open over a coding agent's message box: its servers under Connected with their tool counts and this agent's switches, PostHog's off, and Mercury and Y Combinator under Not connected with Connect.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.13.0/the-mcp-popover.png)

### Home

With no plan open, Luke rests on a home page that greets you with New plan,
what needs you, and your recent plans, which ↑ and ↓ move through. The
sidebar's Home row and ⇧⌘H go there. A launch reopens the plan you last had
open, its tabs and side panel as they were. New plan is now a dialog over the
window with the plan's name and a repository chip.
([#2468](https://github.com/ReviewStage/luke/pull/2468),
[#2485](https://github.com/ReviewStage/luke/pull/2485),
[#2494](https://github.com/ReviewStage/luke/pull/2494),
[#2543](https://github.com/ReviewStage/luke/pull/2543),
[#2550](https://github.com/ReviewStage/luke/pull/2550),
[#2562](https://github.com/ReviewStage/luke/pull/2562))

![The home page with no plan open: Welcome back, Dean, with New plan, five Inbox items waiting with their plans, and six recent plans with their repositories, beside the sidebar's acme workspace.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.13.0/home.png)

### The Inbox, one item at a time

The Inbox reads one item at a time beside a list grouped by plan or newest
first. What needs you wears a dot and a bold title, and the Needs you toggle
narrows the list to it. A settled item shows what it offered with your pick
marked, and the list resizes.
([#2442](https://github.com/ReviewStage/luke/pull/2442),
[#2465](https://github.com/ReviewStage/luke/pull/2465),
[#2497](https://github.com/ReviewStage/luke/pull/2497),
[#2551](https://github.com/ReviewStage/luke/pull/2551))

![The Inbox with the sidebar folded: items grouped by plan, three needing you marked with a dot, and a settled decision read beside them with 7 days marked as your pick and your reply under it.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.13.0/the-inbox-one-item-at-a-time.png)

### Fast on your own key

Saving an Anthropic key asks once whether its organization runs fast mode, and
Fast is offered on any key that does. When the organization was never granted
fast mode, the Fast row says so and links to where you ask for it. A fast step
Anthropic refuses runs again at standard speed, and its turn's card says so.
([#2544](https://github.com/ReviewStage/luke/pull/2544),
[#2552](https://github.com/ReviewStage/luke/pull/2552),
[#2555](https://github.com/ReviewStage/luke/pull/2555),
[#2556](https://github.com/ReviewStage/luke/pull/2556))

### Improvements

- ⇧⌘T reopens the tabs you closed, the latest first, each where it stood
  ([#2429](https://github.com/ReviewStage/luke/pull/2429))
- The update pill shows only what there is to press, a failed check says so,
  and Luke's menu can check for updates
  ([#2428](https://github.com/ReviewStage/luke/pull/2428))
- An agent's GitHub error offers the GitHub sign-in, and the start or message
  goes through once you sign in
  ([#2415](https://github.com/ReviewStage/luke/pull/2415))
- An integration's sign-in waits with Reopen and Cancel, and says when it
  failed or did not finish
  ([#2521](https://github.com/ReviewStage/luke/pull/2521))
- Every setting has one home in Settings, and Open Settings mends every GitHub
  and integration refusal
  ([#2418](https://github.com/ReviewStage/luke/pull/2418),
  [#2501](https://github.com/ReviewStage/luke/pull/2501))
- ⌘K lists the Settings pages, and steps its filters with ⌘[ and ⌘], or ← and
  → while the field is empty
  ([#2489](https://github.com/ReviewStage/luke/pull/2489),
  [#2496](https://github.com/ReviewStage/luke/pull/2496))
- A tool row about a page, the board, an agent, code, the plan, or the Inbox
  opens it ([#2484](https://github.com/ReviewStage/luke/pull/2484))
- An agent named anywhere, in the Inbox, a transcript, ⌘K, or the archived
  list, hangs its card and opens its tab
  ([#2523](https://github.com/ReviewStage/luke/pull/2523))
- A file is named one way wherever it stands, hangs its card, and opens in the
  side panel ([#2559](https://github.com/ReviewStage/luke/pull/2559))
- Copy a link to a plan section from its heading's ⋯, and a mention of it in
  the plan opens it ([#2577](https://github.com/ReviewStage/luke/pull/2577))
- A page tab's code toggle shows its version's HTML as a File tab draws a file
  ([#2487](https://github.com/ReviewStage/luke/pull/2487))
- An agent's Changes tab is kept, pinned, and named for its agent like the
  side panel's other tabs
  ([#2439](https://github.com/ReviewStage/luke/pull/2439))
- A press on a skill's chip opens its SKILL.md, and a coding agent's Loaded
  skill row names the skill as /name with its card
  ([#2473](https://github.com/ReviewStage/luke/pull/2473),
  [#2557](https://github.com/ReviewStage/luke/pull/2557),
  [#2578](https://github.com/ReviewStage/luke/pull/2578))
- The Call tab stands a call's first ask and opening look-around where they
  happened, and folds a spoken turn's words with its work
  ([#2433](https://github.com/ReviewStage/luke/pull/2433),
  [#2486](https://github.com/ReviewStage/luke/pull/2486),
  [#2436](https://github.com/ReviewStage/luke/pull/2436),
  [#2437](https://github.com/ReviewStage/luke/pull/2437),
  [#2453](https://github.com/ReviewStage/luke/pull/2453),
  [#2449](https://github.com/ReviewStage/luke/pull/2449))
- The notetaker writes a correction in place of exactly what it names, and may
  write a point's parts as sub-bullets
  ([#2460](https://github.com/ReviewStage/luke/pull/2460),
  [#2463](https://github.com/ReviewStage/luke/pull/2463),
  [#2459](https://github.com/ReviewStage/luke/pull/2459))
- Switches turn on in the accent blue
  ([#2518](https://github.com/ReviewStage/luke/pull/2518))
- Every menu, modal, hover card, tab, fold, chip, and segmented control is drawn
  one way across the app
  ([#2536](https://github.com/ReviewStage/luke/pull/2536),
  [#2538](https://github.com/ReviewStage/luke/pull/2538),
  [#2549](https://github.com/ReviewStage/luke/pull/2549),
  [#2553](https://github.com/ReviewStage/luke/pull/2553),
  [#2558](https://github.com/ReviewStage/luke/pull/2558),
  [#2560](https://github.com/ReviewStage/luke/pull/2560),
  [#2531](https://github.com/ReviewStage/luke/pull/2531))
- Working, failed, unread, a pull request, a provider, and a time each wear one
  mark wherever they are drawn
  ([#2526](https://github.com/ReviewStage/luke/pull/2526),
  [#2530](https://github.com/ReviewStage/luke/pull/2530),
  [#2535](https://github.com/ReviewStage/luke/pull/2535),
  [#2546](https://github.com/ReviewStage/luke/pull/2546))
- A read that did not land says so the same way everywhere, then offers Retry
  ([#2534](https://github.com/ReviewStage/luke/pull/2534))
- Fewer lines describe the screen back to you
  ([#2567](https://github.com/ReviewStage/luke/pull/2567))

### Fixes

- Fixed a goodbye's turn reading as failed rather than settled
  ([#2433](https://github.com/ReviewStage/luke/pull/2433))
- Fixed the voice and call windows being sent the planning conversation
  ([#2464](https://github.com/ReviewStage/luke/pull/2464))
- Fixed Settings pages drawing at the wrong size on their first frame
  ([#2425](https://github.com/ReviewStage/luke/pull/2425))
- Fixed menus scrolling sideways and the MCP popover's title sitting off
  ([#2475](https://github.com/ReviewStage/luke/pull/2475))
- Fixed the Inbox's crumbs and name drawn out of place, in a window and in full
  screen ([#2488](https://github.com/ReviewStage/luke/pull/2488),
  [#2493](https://github.com/ReviewStage/luke/pull/2493))
- Fixed the account menu and the in-place GitHub and integration remedies
  missing after the workspaces change
  ([#2517](https://github.com/ReviewStage/luke/pull/2517),
  [#2520](https://github.com/ReviewStage/luke/pull/2520))
- Fixed Granola's and PostHog's marks
  ([#2519](https://github.com/ReviewStage/luke/pull/2519),
  [#2529](https://github.com/ReviewStage/luke/pull/2529))

### Misc

- Updated PRIVACY.md to describe what shipped on 13 October and what the new
  integrations can do ([#2462](https://github.com/ReviewStage/luke/pull/2462),
  [#2495](https://github.com/ReviewStage/luke/pull/2495))
- Updated Better Auth to 1.7.7, Effect to 4.0.4, and Drizzle to v1
  ([#2409](https://github.com/ReviewStage/luke/pull/2409),
  [#2412](https://github.com/ReviewStage/luke/pull/2412),
  [#2424](https://github.com/ReviewStage/luke/pull/2424))
- Updated the renderer to ship as ES modules, with a smaller bundle
  ([#2506](https://github.com/ReviewStage/luke/pull/2506))
- Added screenshots to 0.12.0 and retook 0.2.0 through 0.11.0's from each
  release's own build
  ([#2435](https://github.com/ReviewStage/luke/pull/2435),
  [#2481](https://github.com/ReviewStage/luke/pull/2481),
  [#2482](https://github.com/ReviewStage/luke/pull/2482),
  [#2492](https://github.com/ReviewStage/luke/pull/2492))
- Added changelog pages ten releases at a time, a page for each release, and an
  RSS feed ([#2498](https://github.com/ReviewStage/luke/pull/2498),
  [#2507](https://github.com/ReviewStage/luke/pull/2507))

## 0.12.0 — 2026-10-13

### The Call tab

Each plan's calls now read as one thread in the Call tab, which takes the place
of Transcript and Work. What you and Luke said stand as messages, and the work
Luke did for a line, his thinking, commands, and subagents, sits right under the
line that asked for it, drawn as a coding agent's turn is. Each call ends on how
long it ran, and its card says why it ended and the model it ran on.
([#2365](https://github.com/ReviewStage/luke/pull/2365),
[#2368](https://github.com/ReviewStage/luke/pull/2368),
[#2369](https://github.com/ReviewStage/luke/pull/2369),
[#2378](https://github.com/ReviewStage/luke/pull/2378),
[#2404](https://github.com/ReviewStage/luke/pull/2404),
[#2242](https://github.com/ReviewStage/luke/pull/2242),
[#2246](https://github.com/ReviewStage/luke/pull/2246),
[#2410](https://github.com/ReviewStage/luke/pull/2410),
[#2417](https://github.com/ReviewStage/luke/pull/2417))

![The Call tab over the whole window: yesterday's call closing on how long it ran, with Luke's reading, a subagent, and a command On your Mac folded under the question that asked for them, then today's call live.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/the-call-tab.png)

### The plan is one document

A plan is now one Markdown document you edit in place, its title inline, and the
tab, the sidebar, and ⌘K follow the title as you type. New plans start as a copy
of your account's template, which you write in Settings › Plan template, with a
version history of its own. The default template reads like a design doc between
teammates: context, goal, approach, interfaces, alternatives, hard parts,
testing, and open questions. Luke writes each note under whichever of your
headings it belongs to, and plans from earlier releases carry over as documents.
([#2114](https://github.com/ReviewStage/luke/pull/2114),
[#2182](https://github.com/ReviewStage/luke/pull/2182),
[#2186](https://github.com/ReviewStage/luke/pull/2186),
[#2190](https://github.com/ReviewStage/luke/pull/2190),
[#2193](https://github.com/ReviewStage/luke/pull/2193),
[#2219](https://github.com/ReviewStage/luke/pull/2219),
[#2220](https://github.com/ReviewStage/luke/pull/2220),
[#2226](https://github.com/ReviewStage/luke/pull/2226),
[#2248](https://github.com/ReviewStage/luke/pull/2248),
[#2275](https://github.com/ReviewStage/luke/pull/2275),
[#2315](https://github.com/ReviewStage/luke/pull/2315),
[#2317](https://github.com/ReviewStage/luke/pull/2317),
[#2320](https://github.com/ReviewStage/luke/pull/2320),
[#2331](https://github.com/ReviewStage/luke/pull/2331))

![A plan as one document, its title inline and the default template's headings filled in, with the plan's coding agents as tabs beside it.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/the-plan-is-one-document.png)

### Version history

Every save to a plan is kept. Version history, in the plan's ⋯ menu, takes the
whole window the way Settings does: each version stands under who wrote it, a
version of several changes opens the sections it changed, Open goes to where it
was written, and Restore puts it back as a new version, so a restore can be
undone too. Each section says who last edited it, and that line opens the
version.
([#2011](https://github.com/ReviewStage/luke/pull/2011),
[#2017](https://github.com/ReviewStage/luke/pull/2017),
[#2025](https://github.com/ReviewStage/luke/pull/2025),
[#2042](https://github.com/ReviewStage/luke/pull/2042),
[#2063](https://github.com/ReviewStage/luke/pull/2063),
[#2147](https://github.com/ReviewStage/luke/pull/2147),
[#2254](https://github.com/ReviewStage/luke/pull/2254),
[#2261](https://github.com/ReviewStage/luke/pull/2261),
[#2272](https://github.com/ReviewStage/luke/pull/2272),
[#2292](https://github.com/ReviewStage/luke/pull/2292))

![Version history over the whole window: versions under you, Luke, and a coding agent, one of them restored, and the agent's version open with its changes marked.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/version-history.png)

### The Inbox

Coding agents post what they need from you, a decision, a manual step, or a
question, to the plan's Inbox rather than leaving it in a transcript. An item
can carry text, links, exact lines of the repository, and pictures the agent
took in its sandbox, and you answer it in the plan's Inbox tab. The sidebar's
Inbox lists every plan with items waiting and counts them, and a new item raises
a notification and a badge on Luke's Dock icon.
([#2161](https://github.com/ReviewStage/luke/pull/2161),
[#2162](https://github.com/ReviewStage/luke/pull/2162),
[#2163](https://github.com/ReviewStage/luke/pull/2163),
[#2216](https://github.com/ReviewStage/luke/pull/2216),
[#2218](https://github.com/ReviewStage/luke/pull/2218),
[#2228](https://github.com/ReviewStage/luke/pull/2228),
[#2238](https://github.com/ReviewStage/luke/pull/2238),
[#2258](https://github.com/ReviewStage/luke/pull/2258),
[#2288](https://github.com/ReviewStage/luke/pull/2288),
[#2312](https://github.com/ReviewStage/luke/pull/2312),
[#2327](https://github.com/ReviewStage/luke/pull/2327),
[#2392](https://github.com/ReviewStage/luke/pull/2392))

![A plan's Inbox tab with a coding agent's decision over the lines of code it is about, and a question carrying a picture the agent took, while the sidebar's Inbox counts three.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/the-inbox.png)

### The Changes tab

Once a coding agent opens a pull request, its Changes tab shows the diff file by
file, beside the file tree narrowed to the changed files, with the file count,
the lines added and removed, and a link to the files on GitHub. Open it from the
agent's Changes chip, the side panel's +, the summary, or ⌘K.
([#2307](https://github.com/ReviewStage/luke/pull/2307),
[#2395](https://github.com/ReviewStage/luke/pull/2395))

![A finished coding agent beside its Changes tab: a migration's diff and the file tree narrowed to the pull request's nine changed files.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/the-changes-tab.png)

### Skills

Type / in a coding agent's message box to list the agent skills in the plan's
repository (.agents/skills and .claude/skills). The one you pick is a chip the
agent loads, and a chip in a sent message opens the skill's SKILL.md in a File
tab. Luke and coding agents are offered the repository's skills on their own
too, and load one when it fits.
([#2325](https://github.com/ReviewStage/luke/pull/2325),
[#2334](https://github.com/ReviewStage/luke/pull/2334),
[#2337](https://github.com/ReviewStage/luke/pull/2337),
[#2375](https://github.com/ReviewStage/luke/pull/2375),
[#2394](https://github.com/ReviewStage/luke/pull/2394))

![A coding agent's message box with / typed and the repository's skills listed above it.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/skills.png)

### Commands on your Mac

Luke, coding agents, and their subagents can run a shell command on your Mac. It
runs in your login shell from your home folder, with no approval step, and draws
in the transcript as a command row tagged On your Mac, with what it printed. It
is on by default, and Settings › General › Let agents run commands on this Mac
turns it off.
([#2359](https://github.com/ReviewStage/luke/pull/2359),
[#2374](https://github.com/ReviewStage/luke/pull/2374),
[#2376](https://github.com/ReviewStage/luke/pull/2376),
[#2388](https://github.com/ReviewStage/luke/pull/2388))

### Luke and coding agents share one runtime

Luke's planning model now runs on the same agent runtime as coding agents, so
both have the same tools: the repository's skills, your integrations, the web,
commands on your Mac, and pages. Both hand work to subagents the same way:
Luke's subagents run in the background so the call keeps going, and a coding
agent can wait on its subagent or work beside it. A message to a coding agent no
longer stops a subagent it is waiting on, and every subagent row names the model
and effort it ran on. Every model call on Luke's key, a coding agent's and each
generated title included, now counts toward your account's usage.
([#2132](https://github.com/ReviewStage/luke/pull/2132),
[#2244](https://github.com/ReviewStage/luke/pull/2244),
[#2363](https://github.com/ReviewStage/luke/pull/2363),
[#2365](https://github.com/ReviewStage/luke/pull/2365),
[#2367](https://github.com/ReviewStage/luke/pull/2367),
[#2372](https://github.com/ReviewStage/luke/pull/2372),
[#2386](https://github.com/ReviewStage/luke/pull/2386),
[#2387](https://github.com/ReviewStage/luke/pull/2387),
[#2402](https://github.com/ReviewStage/luke/pull/2402),
[#2403](https://github.com/ReviewStage/luke/pull/2403))

### Pages

Luke and coding agents can show you an interactive page, such as a mockup or a
comparison, in a Page tab in the side panel, drawn in a sandboxed frame. Each
page keeps its versions, and the side panel's + lists the plan's pages.
([#2360](https://github.com/ReviewStage/luke/pull/2360),
[#2362](https://github.com/ReviewStage/luke/pull/2362),
[#2364](https://github.com/ReviewStage/luke/pull/2364),
[#2370](https://github.com/ReviewStage/luke/pull/2370))

![A Page tab beside the plan showing version 2 of an interactive mockup of the invite flow.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/pages.png)

### Integrations

Connect Linear, Notion, and Sentry in Settings › Integrations, and Luke, coding
agents, and their subagents use them through each service's own MCP server. The
MCP button in a coding agent's message box lists each server's tools, switches a
server off for that chat, and connects one in place.
([#2070](https://github.com/ReviewStage/luke/pull/2070),
[#2319](https://github.com/ReviewStage/luke/pull/2319),
[#2328](https://github.com/ReviewStage/luke/pull/2328),
[#2329](https://github.com/ReviewStage/luke/pull/2329),
[#2333](https://github.com/ReviewStage/luke/pull/2333),
[#2336](https://github.com/ReviewStage/luke/pull/2336),
[#2358](https://github.com/ReviewStage/luke/pull/2358))

![Settings › Integrations with every integration connected.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/integrations.png)

### The call follows you

A call keeps going when you switch plans, open Settings, or leave Luke. While
its plan is out of sight, the call bar stands at the foot of the sidebar, in the
window's corner, or in a floating window over other apps, with a button back to
the call's plan. Starting a call on another plan asks first.
([#2123](https://github.com/ReviewStage/luke/pull/2123),
[#2136](https://github.com/ReviewStage/luke/pull/2136),
[#2169](https://github.com/ReviewStage/luke/pull/2169),
[#2185](https://github.com/ReviewStage/luke/pull/2185),
[#2209](https://github.com/ReviewStage/luke/pull/2209),
[#2224](https://github.com/ReviewStage/luke/pull/2224),
[#2251](https://github.com/ReviewStage/luke/pull/2251))

### Pin, archive, and group plans

The sidebar groups plans by repository, each row with when it last changed, and
each repository has a + that starts a plan on it. Pin a plan or a repository to
keep it on top on every Mac you sign in on, and archive a plan to put it away
read-only; Delete is now Permanently delete. A plan's hover card shows its
repository, its coding agents, and their pull requests.
([#1992](https://github.com/ReviewStage/luke/pull/1992),
[#2001](https://github.com/ReviewStage/luke/pull/2001),
[#2027](https://github.com/ReviewStage/luke/pull/2027),
[#2028](https://github.com/ReviewStage/luke/pull/2028),
[#2034](https://github.com/ReviewStage/luke/pull/2034),
[#2060](https://github.com/ReviewStage/luke/pull/2060),
[#2064](https://github.com/ReviewStage/luke/pull/2064),
[#2068](https://github.com/ReviewStage/luke/pull/2068),
[#2074](https://github.com/ReviewStage/luke/pull/2074),
[#2120](https://github.com/ReviewStage/luke/pull/2120))

![The sidebar with a pinned plan and a pinned repository, plans grouped by repository with when each last changed, and a pinned plan's card listing its coding agents and their pull requests.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/pin-archive-and-group-plans.png)

### A command palette

⌘K opens any plan, coding agent, subagent, setting, or command, and any file in
the open plan's repository, with a filter for each kind.
([#2010](https://github.com/ReviewStage/luke/pull/2010),
[#2192](https://github.com/ReviewStage/luke/pull/2192),
[#2212](https://github.com/ReviewStage/luke/pull/2212),
[#2399](https://github.com/ReviewStage/luke/pull/2399))

![The ⌘K command palette open over a plan, searching "invite" across plans, coding agents, and files.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.12.0/a-command-palette.png)

### Improvements

- Coding agents open as tabs in the plan's own column, beside the plan, with a +
  of their own ([#2076](https://github.com/ReviewStage/luke/pull/2076),
  [#2077](https://github.com/ReviewStage/luke/pull/2077))
- A summary at the plan column's right lists its tabs, coding agents, subagents,
  and files, pinned open, folded to a rail, or hung as a card
  ([#2105](https://github.com/ReviewStage/luke/pull/2105),
  [#2115](https://github.com/ReviewStage/luke/pull/2115),
  [#2318](https://github.com/ReviewStage/luke/pull/2318))
- Attach files to a message to a coding agent with the + beside Send, by
  pasting, or by dropping them
  ([#2083](https://github.com/ReviewStage/luke/pull/2083),
  [#2085](https://github.com/ReviewStage/luke/pull/2085),
  [#2116](https://github.com/ReviewStage/luke/pull/2116),
  [#2159](https://github.com/ReviewStage/luke/pull/2159))
- Dictate into a coding agent's message box or the new-plan composer with the
  mic button ([#2106](https://github.com/ReviewStage/luke/pull/2106),
  [#2107](https://github.com/ReviewStage/luke/pull/2107))
- A coding agent keeps a live to-do list in its transcript
  ([#2075](https://github.com/ReviewStage/luke/pull/2075))
- A coding agent watches its pull request's CI and fixes what fails, where the
  GitHub App may read the checks
  ([#2058](https://github.com/ReviewStage/luke/pull/2058))
- Archive a coding agent from its tab or the summary, and bring it back from the
  summary's Archived fold
  ([#2252](https://github.com/ReviewStage/luke/pull/2252),
  [#2276](https://github.com/ReviewStage/luke/pull/2276))
- Settings › Coding agents takes your own Anthropic and OpenAI API keys, and
  coding agents run on them
  ([#2078](https://github.com/ReviewStage/luke/pull/2078),
  [#2079](https://github.com/ReviewStage/luke/pull/2079),
  [#2080](https://github.com/ReviewStage/luke/pull/2080),
  [#2335](https://github.com/ReviewStage/luke/pull/2335))
- The model picker offers a model's smaller context window, per agent or as the
  default ([#2046](https://github.com/ReviewStage/luke/pull/2046),
  [#2047](https://github.com/ReviewStage/luke/pull/2047))
- The File tab has a file tree that searches the whole repository, breadcrumbs,
  back and forward, copy and download, and a link to the file on GitHub
  ([#2051](https://github.com/ReviewStage/luke/pull/2051),
  [#2081](https://github.com/ReviewStage/luke/pull/2081),
  [#2082](https://github.com/ReviewStage/luke/pull/2082),
  [#2086](https://github.com/ReviewStage/luke/pull/2086),
  [#2125](https://github.com/ReviewStage/luke/pull/2125),
  [#2131](https://github.com/ReviewStage/luke/pull/2131),
  [#2139](https://github.com/ReviewStage/luke/pull/2139),
  [#2154](https://github.com/ReviewStage/luke/pull/2154))
- A file Luke showed opens with his note over the lines he showed
  ([#2264](https://github.com/ReviewStage/luke/pull/2264))
- ⌘F finds within the tab you are in
  ([#2156](https://github.com/ReviewStage/luke/pull/2156))
- A Zoom setting under Settings › Appearance, stepped by ⌘+, ⌘−, and ⌘0
  ([#2053](https://github.com/ReviewStage/luke/pull/2053))
- The window reopens where you left it, ⌘W with no tab open closes it, ⌃⌘F goes
  full screen, and Quit asks first during a call
  ([#2160](https://github.com/ReviewStage/luke/pull/2160))
- Settings pages name themselves at their top and group their rows in cards, and
  anything that cannot be undone asks in a dialog
  ([#2340](https://github.com/ReviewStage/luke/pull/2340),
  [#2346](https://github.com/ReviewStage/luke/pull/2346),
  [#2347](https://github.com/ReviewStage/luke/pull/2347),
  [#2348](https://github.com/ReviewStage/luke/pull/2348),
  [#2349](https://github.com/ReviewStage/luke/pull/2349))
- The sidebar's account opens a menu with Settings, the changelog, and feedback,
  and the gear beside it goes straight to Settings
  ([#2232](https://github.com/ReviewStage/luke/pull/2232))
- Toasts stack in the window's corner, and archiving, deleting, and an agent's
  end offer an action in theirs
  ([#2013](https://github.com/ReviewStage/luke/pull/2013),
  [#2118](https://github.com/ReviewStage/luke/pull/2118))
- Side panel tabs drag to any place, have a right-click menu, and pin to the
  sidebar ([#1991](https://github.com/ReviewStage/luke/pull/1991),
  [#2057](https://github.com/ReviewStage/luke/pull/2057),
  [#2061](https://github.com/ReviewStage/luke/pull/2061))
- Each coding agent wears its harness's mark and each subagent its model's, with
  a ring while it works and an alert when it fails
  ([#2067](https://github.com/ReviewStage/luke/pull/2067),
  [#2189](https://github.com/ReviewStage/luke/pull/2189),
  [#2290](https://github.com/ReviewStage/luke/pull/2290))
- An agent's tab hovers a card with its model, its latest step, and when it last
  moved ([#2049](https://github.com/ReviewStage/luke/pull/2049))
- A finished turn says how long it worked, and that line's card names its model,
  its tokens, and what it cached
  ([#1986](https://github.com/ReviewStage/luke/pull/1986),
  [#2038](https://github.com/ReviewStage/luke/pull/2038),
  [#2155](https://github.com/ReviewStage/luke/pull/2155),
  [#2167](https://github.com/ReviewStage/luke/pull/2167))
- A context ring beside the agent's model shows how full its context window is
  ([#2014](https://github.com/ReviewStage/luke/pull/2014))
- The model picker shows the newest model of each family until you search
  ([#2031](https://github.com/ReviewStage/luke/pull/2031))
- Coding agents are titled from their first exchange, and subagents get short
  titles too ([#2069](https://github.com/ReviewStage/luke/pull/2069),
  [#2150](https://github.com/ReviewStage/luke/pull/2150))
- Luke asks one question at a time on a call
  ([#1994](https://github.com/ReviewStage/luke/pull/1994))
- Links in a transcript or an Inbox item open in your browser
  ([#2300](https://github.com/ReviewStage/luke/pull/2300),
  [#2352](https://github.com/ReviewStage/luke/pull/2352))
- Folds and popovers open and close with motion, and every scroller draws one
  thin scrollbar ([#2253](https://github.com/ReviewStage/luke/pull/2253),
  [#2311](https://github.com/ReviewStage/luke/pull/2311),
  [#2321](https://github.com/ReviewStage/luke/pull/2321))
- One focus ring for every control and every field
  ([#2304](https://github.com/ReviewStage/luke/pull/2304),
  [#2357](https://github.com/ReviewStage/luke/pull/2357))
- Settings › Updates names the commit a build was cut from
  ([#2408](https://github.com/ReviewStage/luke/pull/2408))
- A repository is drawn with its owner's picture
  ([#2026](https://github.com/ReviewStage/luke/pull/2026))
- Actions in Luke's own menus are named without a trailing ellipsis
  ([#2416](https://github.com/ReviewStage/luke/pull/2416))

### Fixes

- Fixed a coding agent on Fast failing at its first step: Fast now runs on
  Luke's Anthropic key, and says it is unavailable on your own key
  ([#2239](https://github.com/ReviewStage/luke/pull/2239),
  [#2366](https://github.com/ReviewStage/luke/pull/2366))
- Fixed Luke not ending the call when you asked him to
  ([#2054](https://github.com/ReviewStage/luke/pull/2054))
- Fixed the notetaker leaving out what a call settled unless you said yes to it
  ([#2040](https://github.com/ReviewStage/luke/pull/2040))
- Fixed coding agent notifications not arriving
  ([#2052](https://github.com/ReviewStage/luke/pull/2052))
- Fixed a deleted plan keeping its calls, its running coding agents, and their
  sandboxes ([#2298](https://github.com/ReviewStage/luke/pull/2298),
  [#2303](https://github.com/ReviewStage/luke/pull/2303),
  [#2326](https://github.com/ReviewStage/luke/pull/2326))
- Fixed a deleted account keeping its Linear grant
  ([#2299](https://github.com/ReviewStage/luke/pull/2299))
- Fixed a coding agent started with only a file never starting
  ([#2119](https://github.com/ReviewStage/luke/pull/2119))
- Fixed a coding agent reading as running after its messages were merged into
  one ([#2048](https://github.com/ReviewStage/luke/pull/2048))
- Fixed asking for a coding agent also starting a background worker
  ([#2127](https://github.com/ReviewStage/luke/pull/2127))
- Fixed a File tab that could not read its file
  ([#2030](https://github.com/ReviewStage/luke/pull/2030))
- Fixed a file Luke showed opening at main's head rather than the commit he read
  ([#2316](https://github.com/ReviewStage/luke/pull/2316))
- Fixed the File tab copying line numbers with the code
  ([#2330](https://github.com/ReviewStage/luke/pull/2330))
- Fixed a coding agent's sandbox too small to run the repository's linter
  ([#2016](https://github.com/ReviewStage/luke/pull/2016))
- Fixed the sidebar saying there were no plans before the list was read
  ([#2294](https://github.com/ReviewStage/luke/pull/2294))
- Fixed popovers opening under the whiteboard
  ([#2045](https://github.com/ReviewStage/luke/pull/2045))
- Fixed the message box's popovers opening away from their button
  ([#2037](https://github.com/ReviewStage/luke/pull/2037))
- Fixed Luke failing to read a newer service's answers
  ([#2210](https://github.com/ReviewStage/luke/pull/2210))

### Misc

- Updated the avatar set with room around the face for profile photos
  ([#2021](https://github.com/ReviewStage/luke/pull/2021))
- Added screenshots to the 0.7.0 through 0.11.0 entries, and linked every entry
  to its pull requests ([#2041](https://github.com/ReviewStage/luke/pull/2041),
  [#2062](https://github.com/ReviewStage/luke/pull/2062))
- Updated PRIVACY.md to describe what Luke keeps today
  ([#2287](https://github.com/ReviewStage/luke/pull/2287))
- Updated the service to delete a finished agent run's history at once, and to
  log a failure's kind but never its detail
  ([#2310](https://github.com/ReviewStage/luke/pull/2310),
  [#2332](https://github.com/ReviewStage/luke/pull/2332))

## 0.11.0 — 2026-10-11

### Coding agents work alongside you

Ask Luke in a planning call how a coding agent is doing, or tell one what to
do, and Luke answers or steers the right agent. A coding agent can now edit
the plan the way Luke's notetaker does, and the plan says which agent made
each edit. New coding agent in the side panel's + opens a draft agent whose
first message is its task, so it starts on your task instead of the plan.
Each agent gets a generated title, and you can rename it from its tab's
right-click menu.
([#1958](https://github.com/ReviewStage/luke/pull/1958),
[#1959](https://github.com/ReviewStage/luke/pull/1959),
[#1960](https://github.com/ReviewStage/luke/pull/1960),
[#1962](https://github.com/ReviewStage/luke/pull/1962),
[#1964](https://github.com/ReviewStage/luke/pull/1964))

![A coding agent's tab, titled for its work beside a second agent's, over its transcript where it updated the plan and opened #214.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.11.0/coding-agents-work-alongside-you.png)

### Subagents

A coding agent hands scoped work to read-only workers and picks each one's
model and effort. Each worker draws as a subagent row in the agent's
transcript, and the row opens the worker's own tab in the side panel.
([#1954](https://github.com/ReviewStage/luke/pull/1954),
[#1961](https://github.com/ReviewStage/luke/pull/1961))

![A coding agent's transcript with two subagent rows, each naming its model and effort, and one worker open in a tab of its own beside the plan.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.11.0/subagents.png)

### Improvements

- Each coding agent shows what it costs in tokens and dollars
  ([#1957](https://github.com/ReviewStage/luke/pull/1957))
- The pull request pill shows the pull request of the branch checked out in
  the agent's sandbox, whatever branches it moved through
  ([#1965](https://github.com/ReviewStage/luke/pull/1965))
- The Code tab shows every snippet Luke showed on the plan, and a snippet
  opens its whole file in a File tab
  ([#1956](https://github.com/ReviewStage/luke/pull/1956),
  [#1967](https://github.com/ReviewStage/luke/pull/1967))
- The side panel's + opens and closes coding agent and subagent tabs, with
  the same searchable menu the pickers use
  ([#1950](https://github.com/ReviewStage/luke/pull/1950),
  [#1952](https://github.com/ReviewStage/luke/pull/1952))
- Side panel tabs scroll sideways instead of shrinking to icons, and the tab
  strip fades only an edge that hides a tab
  ([#1947](https://github.com/ReviewStage/luke/pull/1947),
  [#1955](https://github.com/ReviewStage/luke/pull/1955))
- Every transcript uses the Work tab's style
  ([#1943](https://github.com/ReviewStage/luke/pull/1943))
- The agent's model shows in the message box
  ([#1944](https://github.com/ReviewStage/luke/pull/1944))
- Luke starts reading the plan's repository the moment a call starts, while
  he greets you ([#1938](https://github.com/ReviewStage/luke/pull/1938))
- Luke always shows in the Dock and ⌘Tab
  ([#1941](https://github.com/ReviewStage/luke/pull/1941))
- The theme defaults to System
  ([#1949](https://github.com/ReviewStage/luke/pull/1949))

### Fixes

- Fixed the Code tab jittering as it scrolled
  ([#1972](https://github.com/ReviewStage/luke/pull/1972))
- Fixed the Work and Code tabs losing a plan's work after a restart
  ([#1951](https://github.com/ReviewStage/luke/pull/1951))
- Fixed a dragged tab stopping short of either end of the tab strip
  ([#1955](https://github.com/ReviewStage/luke/pull/1955))
- Fixed a coding agent's shell starting outside its checkout
  ([#1946](https://github.com/ReviewStage/luke/pull/1946))
- Fixed a shadow behind the composer's card
  ([#1939](https://github.com/ReviewStage/luke/pull/1939))

### Misc

- Removed the Show Luke in the Dock setting
  ([#1941](https://github.com/ReviewStage/luke/pull/1941))
- Removed the PostHog extensions Luke never used from the app bundle
  ([#1969](https://github.com/ReviewStage/luke/pull/1969))

## 0.10.0 — 2026-10-09

### Coding agents

Start a coding agent from a plan. Start in the plan toolbar hands the plan to
an agent working in a cloud sandbox on the plan's repository, on your default
model, and its chevron picks the model, its effort, and Fast for this run from
the Anthropic and OpenAI models on offer. Each agent gets a tab in the side
panel beside Board, Code, and Transcript, with a live transcript of what it
thought, ran, and wrote, a message box under it that steers the agent
mid-run, and Stop. The tab's head wears the agent's branch, then its pull
request with its state and checks, and offers Open pull request, Copy branch
name, Copy checkout command, and View changes on GitHub. A macOS notification
says when an agent finishes and names the pull request it opened, and its tab
wears a dot until you look. Settings › Coding agents holds the default model
and effort.
([#1862](https://github.com/ReviewStage/luke/pull/1862),
[#1871](https://github.com/ReviewStage/luke/pull/1871),
[#1872](https://github.com/ReviewStage/luke/pull/1872),
[#1877](https://github.com/ReviewStage/luke/pull/1877),
[#1899](https://github.com/ReviewStage/luke/pull/1899),
[#1900](https://github.com/ReviewStage/luke/pull/1900),
[#1903](https://github.com/ReviewStage/luke/pull/1903),
[#1906](https://github.com/ReviewStage/luke/pull/1906),
[#1907](https://github.com/ReviewStage/luke/pull/1907),
[#1919](https://github.com/ReviewStage/luke/pull/1919))

![A coding agent's tab full screen, mid-run, with what it read, edited, and tested, a steer from the developer, its pull request in the head, and the message box with Stop.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.10.0/coding-agents.png)

### Planning on a GitHub repository

Each plan is about a GitHub repository, reached through the Luke GitHub App.
The new-plan composer's chip picks it, with your recent repositories, a search
over every repository the App reaches, and a link to install the App; the
plan menu offers Change repository… and Open on GitHub. Luke reads the
repository and shows its code from a checkout in the cloud, so planning no
longer runs commands on your Mac. The local-folder path is gone: a plan from
an earlier release opens on the repository picker. Sign in with GitHub now
goes through the Luke GitHub App too.
([#1863](https://github.com/ReviewStage/luke/pull/1863),
[#1866](https://github.com/ReviewStage/luke/pull/1866),
[#1868](https://github.com/ReviewStage/luke/pull/1868),
[#1870](https://github.com/ReviewStage/luke/pull/1870),
[#1877](https://github.com/ReviewStage/luke/pull/1877),
[#1885](https://github.com/ReviewStage/luke/pull/1885))

![The new-plan composer with its repository picker open on acme's repositories, a search field, and a link to GitHub.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.10.0/planning-on-a-github-repository.png)

### Improvements

- Back and forward through plans and Settings, with ⌘[ and ⌘], title-bar
  buttons, a Go menu, and the mouse's back and forward buttons
  ([#1921](https://github.com/ReviewStage/luke/pull/1921))
- A Theme setting under Settings › Appearance: Light, Dark, or System
  ([#1934](https://github.com/ReviewStage/luke/pull/1934))
- A light palette for the window, the code, and the whiteboard
  ([#1936](https://github.com/ReviewStage/luke/pull/1936))
- Drag the side panel's tabs into a new order, or move one with ⇧⌘← and ⇧⌘→
  ([#1935](https://github.com/ReviewStage/luke/pull/1935))
- The side panel drags out until the document's floor, and full screen asks a
  longer pull ([#1923](https://github.com/ReviewStage/luke/pull/1923))
- A sleeker sign-in that waits in place while the browser answers, with Cancel
  ([#1926](https://github.com/ReviewStage/luke/pull/1926))
- Send feedback and Suggest a feature open a standard dialog, with screenshots
  attached, pasted, or dropped
  ([#1928](https://github.com/ReviewStage/luke/pull/1928))
- Escape leaves Settings
  ([#1921](https://github.com/ReviewStage/luke/pull/1921))
- Every Settings pop-up is the app's own searchable menu, and the effort is a
  segmented control ([#1877](https://github.com/ReviewStage/luke/pull/1877),
  [#1888](https://github.com/ReviewStage/luke/pull/1888))
- The voice transcript reads as a conversation, each call from a divider with
  its day and time ([#1877](https://github.com/ReviewStage/luke/pull/1877),
  [#1898](https://github.com/ReviewStage/luke/pull/1898))
- New plan and the agent's message box share one composer
  ([#1877](https://github.com/ReviewStage/luke/pull/1877),
  [#1933](https://github.com/ReviewStage/luke/pull/1933))
- Copy plan moved into the plan's ⋯ menu and keeps ⇧⌘C
  ([#1872](https://github.com/ReviewStage/luke/pull/1872),
  [#1877](https://github.com/ReviewStage/luke/pull/1877))

### Fixes

- Fixed Settings' toolbar ending Reset to defaults short of the edge
  ([#1925](https://github.com/ReviewStage/luke/pull/1925))
- Fixed glyph and labeled buttons drawing in several styles across the window
  ([#1929](https://github.com/ReviewStage/luke/pull/1929))

### Misc

- Removed the last of the notch-era window: its modes, hover machinery, and
  presentation ([#1927](https://github.com/ReviewStage/luke/pull/1927),
  [#1932](https://github.com/ReviewStage/luke/pull/1932))

## 0.9.0 — 2026-10-09

### A Work tab for what Luke thought and ran

A new Work tab in the side panel shows each planning turn like an agent
transcript: what Luke's planning model thought, the tools it called, and what
it wrote. A background worker's whole session opens from its call in the tab.
([#1893](https://github.com/ReviewStage/luke/pull/1893),
[#1894](https://github.com/ReviewStage/luke/pull/1894),
[#1895](https://github.com/ReviewStage/luke/pull/1895),
[#1901](https://github.com/ReviewStage/luke/pull/1901),
[#1904](https://github.com/ReviewStage/luke/pull/1904),
[#1905](https://github.com/ReviewStage/luke/pull/1905))

![The Work tab with a finished planning turn above the current one: Luke's thought, his background worker, and the commands he is running.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.9.0/a-work-tab.png)

### Improvements

- The plan column and the side panel use Cursor-style tabs that go icon-only
  when narrow ([#1902](https://github.com/ReviewStage/luke/pull/1902),
  [#1910](https://github.com/ReviewStage/luke/pull/1910))
- The window uses one spacing scale throughout
  ([#1913](https://github.com/ReviewStage/luke/pull/1913))
- Transcript call headers stick flush to the top of the scroll area
  ([#1909](https://github.com/ReviewStage/luke/pull/1909))
- A tab's close button draws full size, dim at rest and brighter on hover
  ([#1912](https://github.com/ReviewStage/luke/pull/1912))

### Fixes

- Fixed Luke falling silent or losing the lead on a planning call
  ([#1908](https://github.com/ReviewStage/luke/pull/1908))
- Fixed the right-panel toggle moving and missing rapid clicks
  ([#1892](https://github.com/ReviewStage/luke/pull/1892))
- Fixed title-bar buttons showing through sliding panes
  ([#1914](https://github.com/ReviewStage/luke/pull/1914))
- Fixed New plan in the folded sidebar not leaving the new-plan page
  ([#1915](https://github.com/ReviewStage/luke/pull/1915))
- Fixed the sidebar's plan row missing its rename pencil
  ([#1915](https://github.com/ReviewStage/luke/pull/1915))

### Misc

- Removed the Quit Luke buttons from sign-in and Settings, since ⌘Q in the
  app menu quits Luke ([#1916](https://github.com/ReviewStage/luke/pull/1916))

## 0.8.0 — 2026-10-09

### A new home for your plans

Luke opens on a composer for a new plan, beside a sidebar that lists your
plans newest first. The sidebar resizes, folds away with ⌘B, and opens Settings
from one account button at its foot. Rename a plan, or delete it after a
standard confirmation, from one plan menu in the toolbar's ⋯ or a right-click
in the sidebar.
([#1826](https://github.com/ReviewStage/luke/pull/1826),
[#1827](https://github.com/ReviewStage/luke/pull/1827),
[#1831](https://github.com/ReviewStage/luke/pull/1831),
[#1835](https://github.com/ReviewStage/luke/pull/1835),
[#1836](https://github.com/ReviewStage/luke/pull/1836),
[#1842](https://github.com/ReviewStage/luke/pull/1842),
[#1847](https://github.com/ReviewStage/luke/pull/1847),
[#1856](https://github.com/ReviewStage/luke/pull/1856))

![The new-plan composer beside the sidebar of plans, one plan's right-click menu open on Rename, Reveal in Finder, Change folder, and Delete plan.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.8.0/a-new-home-for-your-plans.png)

### A side panel for the board, the code, and the transcript

A plan's whiteboard, the code Luke shows, and the transcript of what was said
now sit in a right side panel with tabs. The panel runs full height, goes full
screen, and opens by itself the first time Luke draws or shows code in a plan.
Luke draws on the whiteboard as he talks, lays it out by Excalidraw's guides,
then looks at what he drew and fixes what he sees.
([#1798](https://github.com/ReviewStage/luke/pull/1798),
[#1799](https://github.com/ReviewStage/luke/pull/1799),
[#1816](https://github.com/ReviewStage/luke/pull/1816),
[#1828](https://github.com/ReviewStage/luke/pull/1828),
[#1829](https://github.com/ReviewStage/luke/pull/1829),
[#1833](https://github.com/ReviewStage/luke/pull/1833),
[#1841](https://github.com/ReviewStage/luke/pull/1841),
[#1851](https://github.com/ReviewStage/luke/pull/1851),
[#1864](https://github.com/ReviewStage/luke/pull/1864),
[#1878](https://github.com/ReviewStage/luke/pull/1878))

![The side panel full screen on the whiteboard Luke drew for a plan: the flow from a member's invite to the teammate joining or the link being refused.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.8.0/a-side-panel-for-the-board-the-code-and-the-transcript.png)

### Luke as a planning teammate

Luke plans with you rather than interviewing you: he takes notes live, doesn't
assume you already know what you want to build, and opens each call on what was
said on the plan's earlier calls. He hands slow work to a background worker and
tells you its result at a natural pause, and Stop cancels that work too.
([#1792](https://github.com/ReviewStage/luke/pull/1792),
[#1813](https://github.com/ReviewStage/luke/pull/1813),
[#1815](https://github.com/ReviewStage/luke/pull/1815),
[#1817](https://github.com/ReviewStage/luke/pull/1817),
[#1820](https://github.com/ReviewStage/luke/pull/1820),
[#1824](https://github.com/ReviewStage/luke/pull/1824),
[#1825](https://github.com/ReviewStage/luke/pull/1825))

![The Transcript tab, where today's call opens on what was settled yesterday and Luke reports a background worker's finding at a pause.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.8.0/luke-as-a-planning-teammate.png)

### Improvements

- Keyboard shortcuts cover the whole app and are listed in the menu bar
  ([#1844](https://github.com/ReviewStage/luke/pull/1844))
- Settings has a search field, a Back button, and Reset to defaults beside the
  page title ([#1838](https://github.com/ReviewStage/luke/pull/1838),
  [#1848](https://github.com/ReviewStage/luke/pull/1848),
  [#1859](https://github.com/ReviewStage/luke/pull/1859))
- Planning replies stream sentence by sentence, never ahead of what Luke has
  actually done ([#1802](https://github.com/ReviewStage/luke/pull/1802))
- A planning call picks up where it left off after a lost connection
  ([#1803](https://github.com/ReviewStage/luke/pull/1803))
- The stop key silences Luke at once
  ([#1795](https://github.com/ReviewStage/luke/pull/1795))
- The sidebar and side panel open and close smoothly, and snap when you drag
  past their bounds ([#1850](https://github.com/ReviewStage/luke/pull/1850))
- Usage is still counted, but there is no daily allowance anymore
  ([#1860](https://github.com/ReviewStage/luke/pull/1860))

### Fixes

- Fixed one call's end touching the next call
  ([#1818](https://github.com/ReviewStage/luke/pull/1818))
- Fixed Markdown showing up in Luke's spoken replies
  ([#1793](https://github.com/ReviewStage/luke/pull/1793))
- Fixed answers crossing between two actions run at the same time
  ([#1873](https://github.com/ReviewStage/luke/pull/1873))
- Fixed Stop not reaching a planning turn
  ([#1874](https://github.com/ReviewStage/luke/pull/1874))
- Fixed the voice losing track of a planning turn waiting on background work
  ([#1875](https://github.com/ReviewStage/luke/pull/1875))
- Fixed the window scrolling sideways when the side panel opened on Luke's code
  ([#1884](https://github.com/ReviewStage/luke/pull/1884))
- Fixed a fade band at the top of Settings pages
  ([#1857](https://github.com/ReviewStage/luke/pull/1857))
- Fixed all-caps labels left in the app
  ([#1865](https://github.com/ReviewStage/luke/pull/1865))

### Misc

- Updated the app icon to sit on Apple's macOS icon grid with its shadow
  beneath the tile ([#1845](https://github.com/ReviewStage/luke/pull/1845),
  [#1846](https://github.com/ReviewStage/luke/pull/1846))
- Removed the notch panel, the spoken introduction, the desk voice, calendar,
  the iOS and Apple Watch app, and other features no longer in use
  ([#1806](https://github.com/ReviewStage/luke/pull/1806),
  [#1807](https://github.com/ReviewStage/luke/pull/1807),
  [#1808](https://github.com/ReviewStage/luke/pull/1808),
  [#1809](https://github.com/ReviewStage/luke/pull/1809),
  [#1810](https://github.com/ReviewStage/luke/pull/1810))

## 0.7.1 — 2026-10-06

### Improvements

- Luke speaks first when a planning call opens, starting from what to build
  or from where the plan stands
  ([#1785](https://github.com/ReviewStage/luke/pull/1785))
- Luke stops asking once the plan is enough for an agent to build from, and
  says the plan is complete
  ([#1783](https://github.com/ReviewStage/luke/pull/1783))
- Web search answers faster during a planning call
  ([#1788](https://github.com/ReviewStage/luke/pull/1788))
- Luke fills your pauses with fewer "mhm"s and "okay"s
  ([#1784](https://github.com/ReviewStage/luke/pull/1784))
- You can delete an open plan from its header, after Luke asks you to confirm
  ([#1786](https://github.com/ReviewStage/luke/pull/1786))

### Fixes

- Fixed a web search cut short reading as one that found nothing
  ([#1788](https://github.com/ReviewStage/luke/pull/1788))

### Misc

- Updated the README and tryluke.dev to lead with feature planning
  ([#1787](https://github.com/ReviewStage/luke/pull/1787))

## 0.7.0 — 2026-10-06

### Plan a feature with Luke

The Plans tab holds named feature plans, each on a fixed template written for
a coding agent to pick up. Start a planning call and Luke asks one question at
a time while a notetaker writes the plan as you talk, streaming each draft to
your Mac. Point a plan at a folder on your Mac and Luke reads the code there to
answer his own questions instead of asking you; each command runs in a sandbox
with no network, no writes, and no `.env` files. He can also search the web and
read public pages, and with GitHub connected he reads your repositories.
([#1730](https://github.com/ReviewStage/luke/pull/1730),
[#1734](https://github.com/ReviewStage/luke/pull/1734),
[#1739](https://github.com/ReviewStage/luke/pull/1739),
[#1745](https://github.com/ReviewStage/luke/pull/1745),
[#1749](https://github.com/ReviewStage/luke/pull/1749),
[#1750](https://github.com/ReviewStage/luke/pull/1750),
[#1755](https://github.com/ReviewStage/luke/pull/1755),
[#1760](https://github.com/ReviewStage/luke/pull/1760),
[#1776](https://github.com/ReviewStage/luke/pull/1776),
[#1777](https://github.com/ReviewStage/luke/pull/1777),
[#1779](https://github.com/ReviewStage/luke/pull/1779))

![A plan on its fixed template mid-call, the notetaker writing its change map while Luke asks one question about what he read in the code.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.7.0/plan-a-feature-with-luke.png)

### Luke opens as a Mac app

Luke opens in an ordinary window with a Dock tile instead of the notch panel,
on two tabs: Plans and Settings. For now Luke speaks only on a planning call,
so briefings, the launch greeting, and the talk key outside a plan are off,
onboarding is skipped after sign-in, and the Sessions and Conversation tabs
are hidden.
([#1743](https://github.com/ReviewStage/luke/pull/1743),
[#1755](https://github.com/ReviewStage/luke/pull/1755),
[#1775](https://github.com/ReviewStage/luke/pull/1775),
[#1782](https://github.com/ReviewStage/luke/pull/1782))

### Improvements

- Luke runs on GPT-6.1 Sol
  ([#1772](https://github.com/ReviewStage/luke/pull/1772))
- A planning call survives a dropped connection instead of ending
  ([#1755](https://github.com/ReviewStage/luke/pull/1755),
  [#1756](https://github.com/ReviewStage/luke/pull/1756),
  [#1758](https://github.com/ReviewStage/luke/pull/1758))

### Fixes

- Fixed a planning call's plan losing sections it had already written, leaving
  them Unanswered ([#1780](https://github.com/ReviewStage/luke/pull/1780))
- Fixed the settings search drawing under a nested page's header
  ([#1644](https://github.com/ReviewStage/luke/pull/1644))

### Misc

- Updated session replay to mask every word, so a recording carries layout and
  no text ([#1494](https://github.com/ReviewStage/luke/pull/1494))
- Updated PRIVACY.md for feature plans, the planning call's notetaker, the
  folder Luke reads on your Mac, and the sub-agents Luke opens for himself
  ([#1496](https://github.com/ReviewStage/luke/pull/1496),
  [#1731](https://github.com/ReviewStage/luke/pull/1731),
  [#1749](https://github.com/ReviewStage/luke/pull/1749),
  [#1755](https://github.com/ReviewStage/luke/pull/1755),
  [#1777](https://github.com/ReviewStage/luke/pull/1777))

## 0.6.0 — 2026-09-15

### One brain, running on Luke's service

Luke's replies and announcements come from one brain that remembers across
turns, and it runs on his service rather than on your Mac. Once a minute the
service checks your Conductor sessions and wakes the brain with what changed,
so a session that finished or needs you is noticed whether or not your Mac is
awake. Ask about a session and he reads what it did, including the chat's own
conversation.
([#738](https://github.com/ReviewStage/luke/pull/738),
[#865](https://github.com/ReviewStage/luke/pull/865),
[#1038](https://github.com/ReviewStage/luke/pull/1038),
[#1069](https://github.com/ReviewStage/luke/pull/1069),
[#1079](https://github.com/ReviewStage/luke/pull/1079),
[#972](https://github.com/ReviewStage/luke/pull/972),
[#1421](https://github.com/ReviewStage/luke/pull/1421))

### Voice on your Luke account, and voice alone

Spoken exchanges need no OpenAI key of your own — every call runs through
Luke's service on the account you signed in with, so the Voice page loses its
Provider section and a key an earlier build stored is dropped at launch. Hold
the talk key and the microphone is open for exactly as long as you hold it;
release it and Luke keeps talking until the stop key or Escape. The Voice row
offers all 22 Live voices, with Marin as the default.

The Ask Luke composer, its ⌥L shortcut, and typed asks are gone.
([#933](https://github.com/ReviewStage/luke/pull/933),
[#956](https://github.com/ReviewStage/luke/pull/956),
[#1006](https://github.com/ReviewStage/luke/pull/1006),
[#1013](https://github.com/ReviewStage/luke/pull/1013),
[#1381](https://github.com/ReviewStage/luke/pull/1381),
[#1417](https://github.com/ReviewStage/luke/pull/1417),
[#1166](https://github.com/ReviewStage/luke/pull/1166))

### The Conversation tab

History is now Conversation, and it draws the account's one thread as the
service holds it, so a Clear on any device empties it everywhere. Luke's
replies render as Markdown, each action he took is a row saying what he did
with a chip that opens the session it reached, and several in one turn fold
under a line that counts them. An ellipsis beside each of his messages opens
thumbs up and down; a thumbs down offers a feedback composer with the message
quoted, and nothing leaves your Mac until you press Send.
([#795](https://github.com/ReviewStage/luke/pull/795),
[#977](https://github.com/ReviewStage/luke/pull/977),
[#740](https://github.com/ReviewStage/luke/pull/740),
[#936](https://github.com/ReviewStage/luke/pull/936),
[#939](https://github.com/ReviewStage/luke/pull/939),
[#1473](https://github.com/ReviewStage/luke/pull/1473),
[#1489](https://github.com/ReviewStage/luke/pull/1489),
[#873](https://github.com/ReviewStage/luke/pull/873),
[#747](https://github.com/ReviewStage/luke/pull/747),
[#1029](https://github.com/ReviewStage/luke/pull/1029),
[#1462](https://github.com/ReviewStage/luke/pull/1462))

![The Conversation tab: you ask what needs you, Luke answers about two agents, searches his notebook for what was said about invite expiry, and messages the Add teammate invitations agent to finish #214.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.6.0/the-conversation-tab.png)

### Luke's notebook

Luke keeps a notebook on the service: what he knows about you, the decisions
worth remembering, and a dated note for each day he works. Before answering
about prior work, dates, people, or preferences he searches it and reads only
the lines he needs. A read-only Memory page in Settings shows the notebook as
he wrote it.
([#1475](https://github.com/ReviewStage/luke/pull/1475),
[#1484](https://github.com/ReviewStage/luke/pull/1484),
[#1491](https://github.com/ReviewStage/luke/pull/1491),
[#1477](https://github.com/ReviewStage/luke/pull/1477),
[#1478](https://github.com/ReviewStage/luke/pull/1478),
[#1479](https://github.com/ReviewStage/luke/pull/1479))

![Settings › Memory: the notebook Luke keeps, read-only, with who's who, what was settled on Teammate invitations, and which agent runs where.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.6.0/lukes-notebook.png)

### Your Conductor key lives in the vault

Connect on the Connections row stores your Conductor key in your account's
vault, never on your Mac, and a key an earlier build kept locally is handed
over once and deleted here. Onboarding asks for that key right after your
first sign-in, ahead of any session row and the calendar step.
([#1260](https://github.com/ReviewStage/luke/pull/1260),
[#1267](https://github.com/ReviewStage/luke/pull/1267))

### Improvements

- Luke greets you by first name at every signed-in launch, and the spoken
  introduction waits for your first sign-in instead of greeting a stranger
  ([#1204](https://github.com/ReviewStage/luke/pull/1204),
  [#1254](https://github.com/ReviewStage/luke/pull/1254))
- Briefings are two short sentences at most, subject first, and never a title
  read aloud ([#1378](https://github.com/ReviewStage/luke/pull/1378))
- A voice call opens already knowing your roster, so "anything need me?" is
  answered without a round trip
  ([#1226](https://github.com/ReviewStage/luke/pull/1226))
- A reply that only needed a read is spoken the moment its words form, and
  Luke may read ahead to a session or a notebook search while you are still
  speaking ([#1164](https://github.com/ReviewStage/luke/pull/1164),
  [#1229](https://github.com/ReviewStage/luke/pull/1229))
- Every spoken exchange is kept, including the ones Luke answers himself, so
  your words and his come back after a relaunch
  ([#1318](https://github.com/ReviewStage/luke/pull/1318),
  [#1319](https://github.com/ReviewStage/luke/pull/1319))
- Captions show your own words as you say them, in a quieter tone, and every
  segment of a longer reply rolls up under the housing
  ([#1464](https://github.com/ReviewStage/luke/pull/1464),
  [#883](https://github.com/ReviewStage/luke/pull/883))
- You can stop an ask: a Stop on a waiting ask is honored when its turn
  starts, and a Stop on a running one ends only the turn it was aimed at
  ([#1155](https://github.com/ReviewStage/luke/pull/1155),
  [#1258](https://github.com/ReviewStage/luke/pull/1258))
- The Voice page's Pause announcements switch becomes Announce when sessions
  need you, on by default; switching it back on reads the still-true held ones
  out together ([#686](https://github.com/ReviewStage/luke/pull/686))
- A briefing on offer opens a muted session on your Mac so Luke speaks it here
  when you are present, and is pushed to your phone when you are not
  ([#1404](https://github.com/ReviewStage/luke/pull/1404))
- Pressing a filled thumb takes a rating back, and the message stands unrated
  on every device ([#1467](https://github.com/ReviewStage/luke/pull/1467))
- Luke reads an agent's messages whole instead of the first 400 characters,
  and walks a long Conductor chat to its end
  ([#916](https://github.com/ReviewStage/luke/pull/916))
- Luke's persona is a set of rules with a banned-phrase list rather than
  exemplars, so a day of announcements no longer hardens into stock phrases
  ([#875](https://github.com/ReviewStage/luke/pull/875))
- An action whose effect is uncertain after a crash shows as unknown in the
  Conversation, distinct from a refusal, and Luke never retries it on his own
  ([#943](https://github.com/ReviewStage/luke/pull/943))
- A Conductor workspace can be created with Fable 5.1 or GPT-6 Astra as its
  agent's model ([#758](https://github.com/ReviewStage/luke/pull/758),
  [#759](https://github.com/ReviewStage/luke/pull/759))
- A settings search result lands the keyboard on the row's control rather than
  the page header ([#1428](https://github.com/ReviewStage/luke/pull/1428))
- The Conversation tab's Clear moves beside the tab bar and shows only while
  the thread has lines ([#778](https://github.com/ReviewStage/luke/pull/778))
- tryluke.dev prerenders the landing, About, Changelog, and Privacy pages, so
  link previews and visitors without JavaScript see the page
  ([#716](https://github.com/ReviewStage/luke/pull/716))

### Fixes

- Fixed a workspace created or an agent added through Luke going out with
  Conductor's default agent, model, and effort instead of the pairing you chose
  ([#1443](https://github.com/ReviewStage/luke/pull/1443),
  [#1486](https://github.com/ReviewStage/luke/pull/1486))
- Fixed a voice chosen on the Voice page not taking until the standing call had
  idled out ([#1470](https://github.com/ReviewStage/luke/pull/1470))
- Fixed asking Luke to create a workspace in a Conductor cloud project being
  refused with "No listed project matches that identity"
  ([#876](https://github.com/ReviewStage/luke/pull/876))
- Fixed asking Luke to flip the Captions switch being refused with "Captions
  takes no effort level" ([#895](https://github.com/ReviewStage/luke/pull/895))
- Fixed clearing a setting answering "Could not save that setting on this
  system" and coming back at the next launch
  ([#1252](https://github.com/ReviewStage/luke/pull/1252))
- Fixed Mission Control tiling the notch panel in the middle of the desktop
  after an introduction takeover
  ([#1225](https://github.com/ReviewStage/luke/pull/1225))
- Fixed quitting Luke mid-meeting dropping the meeting hold on announcements
  until the next poll ([#1141](https://github.com/ReviewStage/luke/pull/1141))
- Fixed Luke saying "I couldn't write that ask down" for a follow-up asked
  seconds after a question
  ([#1476](https://github.com/ReviewStage/luke/pull/1476))
- Fixed a spoken ask's row landing one word short of what you said, and a
  spoken line vanishing from the Conversation two seconds after you finished
  ([#1482](https://github.com/ReviewStage/luke/pull/1482),
  [#1465](https://github.com/ReviewStage/luke/pull/1465))
- Fixed a reply drawing above your question when a spoken ask entered a turn
  late, and an aside sorting up into a turn that had settled
  ([#1297](https://github.com/ReviewStage/luke/pull/1297),
  [#1473](https://github.com/ReviewStage/luke/pull/1473))
- Fixed "Still thinking" dots drawing above later replies for an interrupted
  turn ([#1461](https://github.com/ReviewStage/luke/pull/1461))
- Fixed the feedback composer opened from a thumbs down returning to Settings
  instead of the Conversation
  ([#1466](https://github.com/ReviewStage/luke/pull/1466))
- Fixed an announcement's arrival line reading a session title from before the
  pass that named it ([#1407](https://github.com/ReviewStage/luke/pull/1407))
- Fixed the Conversation drawing Luke's reply twice, and what he said aloud
  drifting from the words it recorded
  ([#891](https://github.com/ReviewStage/luke/pull/891),
  [#870](https://github.com/ReviewStage/luke/pull/870))
- Fixed a voice call ending at the provider's hour cap with a red
  "[object RTCErrorEvent]" caption; an idle call now retires itself after five
  minutes ([#854](https://github.com/ReviewStage/luke/pull/854))
- Fixed the key slot and feedback composer popups opening with empty black
  above their words on a Mac without a notch
  ([#715](https://github.com/ReviewStage/luke/pull/715))
- Fixed the lead provider mark hopping left and springing back as the capsule
  unfolded ([#777](https://github.com/ReviewStage/luke/pull/777))

### Misc

- Updated the provider set to Conductor alone: Superset, the local Claude Code,
  Codex, and OMP observers, and the Linear connection are removed
  ([#1200](https://github.com/ReviewStage/luke/pull/1200),
  [#1201](https://github.com/ReviewStage/luke/pull/1201),
  [#1207](https://github.com/ReviewStage/luke/pull/1207))
- Updated a live launch to remove the retired local brain database an earlier
  build left on your Mac
  ([#1294](https://github.com/ReviewStage/luke/pull/1294))
- Updated PRIVACY.md for the scheduled observation of your Conductor sessions,
  voice on the account alone, spoken exchanges kept on the service, the
  read-ahead a spoken ask may make, and the notebook's search
  ([#1069](https://github.com/ReviewStage/luke/pull/1069),
  [#1229](https://github.com/ReviewStage/luke/pull/1229),
  [#1422](https://github.com/ReviewStage/luke/pull/1422),
  [#1480](https://github.com/ReviewStage/luke/pull/1480))
- Updated the landing page's footer to close on a "© 2026 Stage Inc." line
  ([#1380](https://github.com/ReviewStage/luke/pull/1380))
- Updated the third-party notice to name every OpenClaw port the code carries
  ([#1411](https://github.com/ReviewStage/luke/pull/1411))
- Updated the About page portraits to full-resolution JPEGs with their
  metadata stripped ([#673](https://github.com/ReviewStage/luke/pull/673))

## 0.5.0 — 2026-09-03

### Onboarding ends at a calendar

Onboarding now ends by asking for a calendar — your Mac's own or Google — so
meeting quiet can hold announcements from your first sign-in. Skip it and Luke
carries on without one.
([#561](https://github.com/ReviewStage/luke/pull/561))

![The panel at the end of onboarding offering Apple Calendar or Google Calendar, or to set it up later, while Luke says he will keep quiet during your meetings.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.5.0/onboarding-ends-at-a-calendar.png)

### Improvements

- Announcements say what an agent is working on, a short phrase Luke derives
  from the session's transcript, instead of the session's title
  ([#649](https://github.com/ReviewStage/luke/pull/649))
- A Pause announcements switch on the Voice page holds spoken announcements by
  hand; replies in a conversation you opened still speak
  ([#651](https://github.com/ReviewStage/luke/pull/651))
- The Ask Luke composer also sits at the foot of the History tab, so you can
  continue the thread without changing tabs
  ([#643](https://github.com/ReviewStage/luke/pull/643))
- Luke names every workspace he creates — your name when you gave one,
  otherwise a short name for the work — instead of Conductor's random-city
  fallback ([#636](https://github.com/ReviewStage/luke/pull/636))

### Fixes

- Fixed History cutting off any ask or reply longer than 400 characters
  ([#629](https://github.com/ReviewStage/luke/pull/629))
- Fixed the Provider keys section reading "The vault answered with something
  unexpected" for a key stored for a provider Luke no longer carries
  ([#656](https://github.com/ReviewStage/luke/pull/656))
- Fixed the spoken introduction ending on a question you had no chance to
  answer ([#644](https://github.com/ReviewStage/luke/pull/644))

### Misc

- Updated the provider set to Conductor, Superset, Claude Code, Codex, and OMP,
  with Cursor, OpenCode, Copilot, Gemini CLI, and Grok Build staying on as the
  agents a workspace runs ([#645](https://github.com/ReviewStage/luke/pull/645))

## 0.4.0 — 2026-09-02

### Synced provider keys

Enter a cloud provider's API key once and every Mac you sign Luke into has it.
A Sync section in Settings governs it: while on, your account's vault holds
what this Mac's encrypted store holds, and turning it off deletes every synced
copy while the local keys stay. A key your shell configured is never synced —
only one you typed into Luke.
([#574](https://github.com/ReviewStage/luke/pull/574),
[#580](https://github.com/ReviewStage/luke/pull/580))

### A conversation that outlives the app

The History tab now survives a quit. The thread, and the facts you asked Luke
to remember, live in his own application data under a real retention policy —
the 200 most recent lines, nothing older than a fortnight — and Clear still
empties the file along with the screen. Lines draw as they are being said, each
carries its local timestamp, and every chat a line named draws a chip that
opens it, even after the chat is archived.
([#589](https://github.com/ReviewStage/luke/pull/589),
[#614](https://github.com/ReviewStage/luke/pull/614),
[#606](https://github.com/ReviewStage/luke/pull/606),
[#618](https://github.com/ReviewStage/luke/pull/618),
[#613](https://github.com/ReviewStage/luke/pull/613))

### Improvements

- Luke opens at login, a switch under Appearance backed by macOS's own login
  items ([#585](https://github.com/ReviewStage/luke/pull/585))
- Spoken exchanges run on the OpenAI Agents realtime SDK, which owns the
  connection, the session configuration, and the tool round-trips
  ([#635](https://github.com/ReviewStage/luke/pull/635),
  [#630](https://github.com/ReviewStage/luke/pull/630))
- Several sessions changing at once arrive as one announcement instead of a run
  of them ([#623](https://github.com/ReviewStage/luke/pull/623),
  [#628](https://github.com/ReviewStage/luke/pull/628),
  [#625](https://github.com/ReviewStage/luke/pull/625))
- Luke observes local OMP sessions, reading their title, status, recap, current
  tool, and conversation ([#584](https://github.com/ReviewStage/luke/pull/584))
- A keyboard shortcut can be removed outright: the row says None, and Reset
  restores the default ([#587](https://github.com/ReviewStage/luke/pull/587))
- A session's parting words are shown whole on its row and its own screen
  ([#633](https://github.com/ReviewStage/luke/pull/633))
- Luke words his own announcements from the observed fields rather than reading
  a composed sentence ([#588](https://github.com/ReviewStage/luke/pull/588))
- Ask about "that chat" right after an announcement and Luke resolves it to the
  one he just told you about, naming the candidates when nothing settles it
  ([#599](https://github.com/ReviewStage/luke/pull/599))
- Spoken time is no longer metered: the hosted voice quota and the settings it
  needed are gone ([#634](https://github.com/ReviewStage/luke/pull/634))
- Every provider API key hint reads the same way and links to the page that
  issues the key ([#591](https://github.com/ReviewStage/luke/pull/591))

### Fixes

- Fixed the Updates row moving under your cursor while an update downloaded
  ([#581](https://github.com/ReviewStage/luke/pull/581))
- Fixed Luke silently losing the ability to lower and restore Music and
  Spotify, leaving an unkillable helper at full CPU
  ([#582](https://github.com/ReviewStage/luke/pull/582))
- Fixed the landing page drawing its footer hairline across the hero art on
  phones ([#583](https://github.com/ReviewStage/luke/pull/583))
- Fixed the landing page's hero mock spilling outside the phone's screen
  ([#590](https://github.com/ReviewStage/luke/pull/590))

### Misc

- Added Sentry crash reporting: unhandled exceptions from every Electron
  process and native minidumps, carrying no account identity
  ([#632](https://github.com/ReviewStage/luke/pull/632))
- Added the hosted `/api/observe` endpoint, which runs each cloud adapter once
  under the caller's vault keys and answers a bounded roster
  ([#573](https://github.com/ReviewStage/luke/pull/573))
- Added hosted act endpoints for messaging a session and creating a workspace
  ([#571](https://github.com/ReviewStage/luke/pull/571),
  [#611](https://github.com/ReviewStage/luke/pull/611),
  [#620](https://github.com/ReviewStage/luke/pull/620))
- Updated how Luke's persona instructions describe his voice
  ([#639](https://github.com/ReviewStage/luke/pull/639))

## 0.3.13 — 2026-08-28

### History

Luke keeps the conversation you have been having with him. A History tab holds
every line of the current launch — what you asked, what he answered, and the
acts he carried at your request — and each message offers a copy control that
takes exactly the words the bubble shows. Clear empties both the thread you can
see and the context the model still holds, and the whole tab stays out of
session recordings.
([#513](https://github.com/ReviewStage/luke/pull/513),
[#569](https://github.com/ReviewStage/luke/pull/569))

### Improvements

- The notch says which apps hold your work: provider marks take the place of
  the session count beside the housing
  ([#577](https://github.com/ReviewStage/luke/pull/577))
- Luke names each agent by its work and gives you the decision context before
  he asks a question ([#553](https://github.com/ReviewStage/luke/pull/553),
  [#566](https://github.com/ReviewStage/luke/pull/566),
  [#567](https://github.com/ReviewStage/luke/pull/567),
  [#578](https://github.com/ReviewStage/luke/pull/578))
- Luke never asks for folder permission: Cursor and Antigravity sessions no
  longer read a workspace folder to label their branch
  ([#552](https://github.com/ReviewStage/luke/pull/552))
- Rows say when a session is running inside a Herdr pane
  ([#560](https://github.com/ReviewStage/luke/pull/560))
- Music and Spotify are asked for automation consent only mid-exchange, and
  only once that player is audibly playing
  ([#550](https://github.com/ReviewStage/luke/pull/550))
- Settings drop the Usage data section: counting and screen recording follow
  the run mode alone, and PRIVACY.md is the whole of what Luke tells you about
  either ([#563](https://github.com/ReviewStage/luke/pull/563))

### Fixes

- Fixed desktop session recordings never reaching PostHog at all
  ([#535](https://github.com/ReviewStage/luke/pull/535))
- Fixed a red voice error appearing when you cut Luke off mid-reply
  ([#564](https://github.com/ReviewStage/luke/pull/564))
- Fixed a slow cloud write being cut short by the observation pass's shared
  deadline ([#557](https://github.com/ReviewStage/luke/pull/557))
- Fixed the admin roster's last-seen instant ignoring hosted usage
  ([#548](https://github.com/ReviewStage/luke/pull/548))

### Misc

- Added the hosted provider-key vault, which encrypts a stored cloud provider
  key at rest and offers no way to read one back
  ([#568](https://github.com/ReviewStage/luke/pull/568))
- Added the websocket realtime endpoint to the voice mint
  ([#562](https://github.com/ReviewStage/luke/pull/562))
- Added the `entire` CLI's session hooks for Codex, Cursor, and OpenCode
  ([#549](https://github.com/ReviewStage/luke/pull/549))
- Updated an act handler's refusals to name their cause
  ([#572](https://github.com/ReviewStage/luke/pull/572))

## 0.3.12 — 2026-08-26

### Improvements

- Luke uses Echo as his default voice and gives you a short spoken welcome
  after sign-in ([#520](https://github.com/ReviewStage/luke/pull/520),
  [#541](https://github.com/ReviewStage/luke/pull/541))
- Luke keeps his conversation context on the app guide and leaves the tracker's
  issue roster out of it ([#528](https://github.com/ReviewStage/luke/pull/528),
  [#538](https://github.com/ReviewStage/luke/pull/538),
  [#539](https://github.com/ReviewStage/luke/pull/539))
- Replicas workspaces can sleep when their task finishes, and Luke reports
  unexpected wakes as observation diagnostics
  ([#530](https://github.com/ReviewStage/luke/pull/530),
  [#531](https://github.com/ReviewStage/luke/pull/531),
  [#536](https://github.com/ReviewStage/luke/pull/536))
- Development traces capture Luke's local agent traffic and export attention
  reviews in the form the model received
  ([#534](https://github.com/ReviewStage/luke/pull/534),
  [#540](https://github.com/ReviewStage/luke/pull/540))
- Onboarding stays out of the way while macOS asks for microphone access
  ([#524](https://github.com/ReviewStage/luke/pull/524),
  [#533](https://github.com/ReviewStage/luke/pull/533))

### Fixes

- Fixed provider marks disappearing while Luke speaks
  ([#517](https://github.com/ReviewStage/luke/pull/517))
- Fixed update checks giving up while a newly published release is still
  uploading ([#523](https://github.com/ReviewStage/luke/pull/523))
- Fixed voice conversations reseeding history or changing roster context on
  clock ticks ([#526](https://github.com/ReviewStage/luke/pull/526),
  [#527](https://github.com/ReviewStage/luke/pull/527))
- Fixed Conductor reads including archived workspaces or starting from an
  unfiltered workspace list
  ([#525](https://github.com/ReviewStage/luke/pull/525),
  [#537](https://github.com/ReviewStage/luke/pull/537))
- Fixed GitHub releases becoming visible before all six downloadable assets
  finished uploading ([#521](https://github.com/ReviewStage/luke/pull/521))

### Misc

- Added an About page, a contact address, and maintainer credits
  ([#542](https://github.com/ReviewStage/luke/pull/542),
  [#543](https://github.com/ReviewStage/luke/pull/543),
  [#546](https://github.com/ReviewStage/luke/pull/546))
- Updated the hosted macOS release and Replicas lifecycle documentation
  ([#519](https://github.com/ReviewStage/luke/pull/519),
  [#529](https://github.com/ReviewStage/luke/pull/529),
  [#532](https://github.com/ReviewStage/luke/pull/532))
- Updated the product framing across the website and README
  ([#544](https://github.com/ReviewStage/luke/pull/544),
  [#545](https://github.com/ReviewStage/luke/pull/545))

## 0.3.11 — 2026-08-25

### Improvements

- Luke opens Replicas sessions directly in the Replicas desktop app
  ([#516](https://github.com/ReviewStage/luke/pull/516))
- Luke keeps agent updates concise, specific to the work, and available after
  meeting quiet ends ([#514](https://github.com/ReviewStage/luke/pull/514),
  [#515](https://github.com/ReviewStage/luke/pull/515))
- The admin dashboard makes account status, usage, and controls easier to scan
  ([#511](https://github.com/ReviewStage/luke/pull/511))

### Fixes

- Fixed first-launch announcements waiting for an interaction before they could
  be heard ([#477](https://github.com/ReviewStage/luke/pull/477))
- Fixed signed-in users who finished onboarding being offered the introduction
  again ([#512](https://github.com/ReviewStage/luke/pull/512))
- Fixed swallowed admin API failures omitting the upstream 503 cause from logs
  ([#492](https://github.com/ReviewStage/luke/pull/492))
- Fixed hosted macOS releases omitting the PostHog project key and silently
  disabling recording ([#518](https://github.com/ReviewStage/luke/pull/518))

## 0.3.10 — 2026-08-25

### Onboarding

Luke introduces himself to new users.
([#497](https://github.com/ReviewStage/luke/pull/497),
[#508](https://github.com/ReviewStage/luke/pull/508))

![Luke's introduction over the dimmed desktop: his face awake in the middle and his first words, "Hi! I'm Luke.", beneath it.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.3.10/onboarding.png)

### Improvements

- Luke is more conversational and proactive about work that needs your
  attention ([#500](https://github.com/ReviewStage/luke/pull/500))
- Luke draws loading rows while a provider roster is temporarily unreadable
  instead of making those agents disappear
  ([#498](https://github.com/ReviewStage/luke/pull/498))
- The website demonstrates Luke's panel with a live mesh gradient and an
  animated tour of its presentations
  ([#499](https://github.com/ReviewStage/luke/pull/499),
  [#502](https://github.com/ReviewStage/luke/pull/502),
  [#504](https://github.com/ReviewStage/luke/pull/504))

### Fixes

- Fixed Preview deployments failing to complete sign-in
  ([#408](https://github.com/ReviewStage/luke/pull/408))
- Fixed workspace creation losing the provider selected in Settings
  ([#475](https://github.com/ReviewStage/luke/pull/475))
- Fixed the web service omitting the acts package from its runtime wiring
  ([#495](https://github.com/ReviewStage/luke/pull/495))
- Fixed signed-out voice runs reporting the wrong missing credential
  ([#505](https://github.com/ReviewStage/luke/pull/505))
- Fixed workspace-only providers being rejected by the desktop bridge
  ([#507](https://github.com/ReviewStage/luke/pull/507))
- Fixed Apple notarization uploads using the accelerated transfer path that
  could leave incomplete submissions stuck as In Progress
  ([#509](https://github.com/ReviewStage/luke/pull/509))

### Misc

- Updated the README and privacy policy for the current product behavior
  ([#474](https://github.com/ReviewStage/luke/pull/474),
  [#476](https://github.com/ReviewStage/luke/pull/476))
- Updated the account connection pages and the internal animation reference
  ([#488](https://github.com/ReviewStage/luke/pull/488),
  [#501](https://github.com/ReviewStage/luke/pull/501))

## 0.3.9 — 2026-08-23

### More agents, one roster

Luke observes local Antigravity, Grok Build, and Radius Browser agent chats,
alongside Replicas cloud workspaces connected with your own API key. He reads
each provider through its documented local or cloud surface, and providers
without credentials work as before.
([#402](https://github.com/ReviewStage/luke/pull/402),
[#407](https://github.com/ReviewStage/luke/pull/407),
[#462](https://github.com/ReviewStage/luke/pull/462),
[#463](https://github.com/ReviewStage/luke/pull/463))

### Improvements

- You can filter the roster by the app or provider behind each chat
  ([#455](https://github.com/ReviewStage/luke/pull/455))
- Luke can create Conductor workspaces and message the live Superset terminal
  attached to a chat ([#392](https://github.com/ReviewStage/luke/pull/392),
  [#450](https://github.com/ReviewStage/luke/pull/450))
- Luke names, recaps, opens, and messages local Cursor chats through Cursor's
  own records and agent CLI
  ([#383](https://github.com/ReviewStage/luke/pull/383),
  [#387](https://github.com/ReviewStage/luke/pull/387),
  [#390](https://github.com/ReviewStage/luke/pull/390),
  [#400](https://github.com/ReviewStage/luke/pull/400))
- Luke can check for updates or restart into a downloaded update when you ask
  ([#388](https://github.com/ReviewStage/luke/pull/388))

### Fixes

- Fixed archived cloud work continuing to appear in the roster
  ([#385](https://github.com/ReviewStage/luke/pull/385),
  [#427](https://github.com/ReviewStage/luke/pull/427))
- Fixed Luke narrating tool calls and adding filler to spoken updates
  ([#451](https://github.com/ReviewStage/luke/pull/451),
  [#470](https://github.com/ReviewStage/luke/pull/470))
- Fixed Luke inventing a recap segment when a session has no recap
  ([#469](https://github.com/ReviewStage/luke/pull/469))

### Misc

- Updated analytics sharing to include broader product events and unmasked
  session replay, with the recording control governing both
  ([#409](https://github.com/ReviewStage/luke/pull/409))
- Updated the workspace to pnpm 10
  ([#449](https://github.com/ReviewStage/luke/pull/449))

## 0.3.8 — 2026-08-20

### Improvements

- Luke uses Conductor's own chat names and opens each local chat directly
  ([#362](https://github.com/ReviewStage/luke/pull/362))

### Fixes

- Fixed panel content sitting flush against the strip instead of keeping a
  consistent inset ([#377](https://github.com/ReviewStage/luke/pull/377))
- Fixed macOS releases failing while electron-builder assembled the installer
  DMG ([#380](https://github.com/ReviewStage/luke/pull/380))

### Misc

- Updated the macOS release pipeline to use electron-builder alone
  ([#367](https://github.com/ReviewStage/luke/pull/367))
- Updated the README, privacy policy, contribution guide, and security policy
  for launch ([#379](https://github.com/ReviewStage/luke/pull/379))

## 0.3.7 — 2026-08-20

### Improvements

- Luke opens local Cursor chats through Cursor's own agent route
  ([#363](https://github.com/ReviewStage/luke/pull/363))

### Fixes

- Fixed Luke announcing that a chat is waiting when it does not need a reply
  ([#374](https://github.com/ReviewStage/luke/pull/374))
- Fixed the ready-to-install update status using unnecessary extra copy
  ([#373](https://github.com/ReviewStage/luke/pull/373))
- Fixed Developer ID releases omitting native helpers from the packaged app
  ([#375](https://github.com/ReviewStage/luke/pull/375))

## 0.3.6 — 2026-08-20

### Improvements

- An open spoken ask can name the app where its answer belongs
  ([#369](https://github.com/ReviewStage/luke/pull/369))

### Fixes

- Fixed Developer ID releases failing while signing the nested Calendar helper
  ([#370](https://github.com/ReviewStage/luke/pull/370))
- Fixed spoken announcements calling a settled chat "waiting on you" when it
  did not need a reply ([#374](https://github.com/ReviewStage/luke/pull/374))

## 0.3.5 — 2026-08-20

### Improvements

- Luke keeps your voice conversation history across calls, so you can continue
  where you left off ([#354](https://github.com/ReviewStage/luke/pull/354))
- Luke records your spoken turns alongside his replies in the conversation
  history ([#355](https://github.com/ReviewStage/luke/pull/355))
- Luke can search the session list when you ask out loud
  ([#364](https://github.com/ReviewStage/luke/pull/364))
- Superset workspaces without chats show as standing rows you can delete
  ([#365](https://github.com/ReviewStage/luke/pull/365))

### Fixes

- Fixed the session count appearing before the roster finished loading
  ([#361](https://github.com/ReviewStage/luke/pull/361))
- Fixed idle voice calls lingering after their conversation history took over
  ([#356](https://github.com/ReviewStage/luke/pull/356))

### Misc

- Updated every declared Node.js version to match the repository version
  ([#366](https://github.com/ReviewStage/luke/pull/366))

## 0.3.4 — 2026-08-20

### Improvements

- Luke reads your Mac's own calendars to stay quiet while you are in a meeting
  ([#311](https://github.com/ReviewStage/luke/pull/311))
- Luke observes local Gemini CLI sessions alongside your other coding agents
  ([#347](https://github.com/ReviewStage/luke/pull/347))
- Luke opens local Conductor chats at the exact place their notifications point
  ([#349](https://github.com/ReviewStage/luke/pull/349))
- Spoken announcement notices show each session's app marks
  ([#340](https://github.com/ReviewStage/luke/pull/340))
- Luke combines session filters in spoken asks just like the panel chips do
  ([#348](https://github.com/ReviewStage/luke/pull/348))

### Fixes

- Fixed voice replies ending early when audio resumes after draining
  ([#342](https://github.com/ReviewStage/luke/pull/342))
- Fixed the web service failing to load its function sources
  ([#343](https://github.com/ReviewStage/luke/pull/343))
- Fixed unanswered cloud writes appearing to have failed
  ([#345](https://github.com/ReviewStage/luke/pull/345))
- Fixed spoken announcements interrupting your active conversation
  ([#344](https://github.com/ReviewStage/luke/pull/344))
- Fixed spoken panel asks misunderstanding session filters and sort order
  ([#346](https://github.com/ReviewStage/luke/pull/346))
- Fixed status-edge announcements omitting the session name
  ([#350](https://github.com/ReviewStage/luke/pull/350))
- Fixed session-list asks bypassing the panel's session filter
  ([#351](https://github.com/ReviewStage/luke/pull/351))
- Fixed spoken session answers omitting the apps that hold each session
  ([#352](https://github.com/ReviewStage/luke/pull/352))
- Fixed media volume restoration being skipped when Luke quits
  ([#353](https://github.com/ReviewStage/luke/pull/353))

### Misc

- Added the electron-builder release path
  ([#324](https://github.com/ReviewStage/luke/pull/324))
- Updated the installer volume name to Luke Installer
  ([#339](https://github.com/ReviewStage/luke/pull/339))
- Updated the provider documentation around agents, apps, and read/write
  surfaces ([#341](https://github.com/ReviewStage/luke/pull/341))

## 0.3.3 — 2026-08-20

### Improvements

- Luke marks your sessions held by cmux and opens their exact pane
  ([#332](https://github.com/ReviewStage/luke/pull/332))
- Luke keeps your session filter choices across closings and restarts
  ([#336](https://github.com/ReviewStage/luke/pull/336))
- Luke groups your local Orca agents under their worktrees
  ([#333](https://github.com/ReviewStage/luke/pull/333))

### Fixes

- Fixed a stopped voice reply being trimmed past the end of its audio
  ([#335](https://github.com/ReviewStage/luke/pull/335))
- Fixed Spotify volume restoration being skipped when the app is installed in
  its current location ([#329](https://github.com/ReviewStage/luke/pull/329))

## 0.3.2 — 2026-08-20

### Improvements

- Session rows lead with the agent doing the work and show the apps holding
  each session ([#331](https://github.com/ReviewStage/luke/pull/331))

### Fixes

- Fixed automatic updates failing before a download could begin
  ([#327](https://github.com/ReviewStage/luke/pull/327))
- Fixed the Superset sign-in popup looking unlike Luke's other credential
  prompts ([#322](https://github.com/ReviewStage/luke/pull/322))

### Misc

- Added Luke's icon to the mounted installer volume
  ([#326](https://github.com/ReviewStage/luke/pull/326))
- Updated the design contract and package boundaries
  ([#328](https://github.com/ReviewStage/luke/pull/328),
  [#321](https://github.com/ReviewStage/luke/pull/321))

## 0.3.1 — 2026-08-19

### Fixes

- Fixed Luke falling asleep at launch before the first session roster arrived
  ([#319](https://github.com/ReviewStage/luke/pull/319))

## 0.3.0 — 2026-08-19

### Superset workspaces

Luke connects to Superset and puts its managed workspaces alongside every other
coding-agent session. You can create, open, rename, message, and delete settled
workspaces without leaving Luke.
([#274](https://github.com/ReviewStage/luke/pull/274),
[#299](https://github.com/ReviewStage/luke/pull/299),
[#309](https://github.com/ReviewStage/luke/pull/309),
[#310](https://github.com/ReviewStage/luke/pull/310),
[#312](https://github.com/ReviewStage/luke/pull/312),
[#316](https://github.com/ReviewStage/luke/pull/316))

### Usage data

Luke counts how his own features are used — a launch, a provider connected,
sessions observed, a call opened — and sends those counts to his own service,
tied to your account, so we can see what is worth building next. It is on by
default, and the switch is Share usage data in the new Usage data section on
the Settings tab's front page. Every event name and value is fixed by the
build, so nothing about a session and nothing you type or say can travel in
one, and nothing is sent while you are signed out. [Privacy](PRIVACY.md) lists
every event and property by name.
([#289](https://github.com/ReviewStage/luke/pull/289))

### Improvements

- You can search Settings ([#305](https://github.com/ReviewStage/luke/pull/305))
- Luke keeps himself current from the Updates row
  ([#284](https://github.com/ReviewStage/luke/pull/284))
- Luke stays silent for sessions waiting on automation
  ([#298](https://github.com/ReviewStage/luke/pull/298))
- Luke hides archived Claude Code and local Codex sessions
  ([#295](https://github.com/ReviewStage/luke/pull/295),
  [#297](https://github.com/ReviewStage/luke/pull/297))
- Luke's voice and interface speak more directly about agents and their work
  ([#290](https://github.com/ReviewStage/luke/pull/290),
  [#296](https://github.com/ReviewStage/luke/pull/296),
  [#307](https://github.com/ReviewStage/luke/pull/307),
  [#313](https://github.com/ReviewStage/luke/pull/313))
- Settings makes a spent free voice allowance clear everywhere
  ([#308](https://github.com/ReviewStage/luke/pull/308))

### Fixes

- Fixed a typed ask requesting microphone permission
  ([#294](https://github.com/ReviewStage/luke/pull/294))
- Fixed the panel closing when its shape receded past the pointer
  ([#293](https://github.com/ReviewStage/luke/pull/293))
- Fixed delegated Codex chat titles and announcements
  ([#303](https://github.com/ReviewStage/luke/pull/303),
  [#304](https://github.com/ReviewStage/luke/pull/304),
  [#306](https://github.com/ReviewStage/luke/pull/306))
- Fixed voice stop cancellation races
  ([#315](https://github.com/ReviewStage/luke/pull/315))
- Fixed the Superset sign-in code field looking unlike the other key slots
  ([#317](https://github.com/ReviewStage/luke/pull/317))

### Misc

- Added anti-slop Oxlint rules across the repository
  ([#286](https://github.com/ReviewStage/luke/pull/286))

## 0.2.0 — 2026-08-19

### Codex cloud tasks

Luke observes your Codex cloud tasks through the Codex CLI.
([#256](https://github.com/ReviewStage/luke/pull/256),
[#258](https://github.com/ReviewStage/luke/pull/258))

### Previews you can press

Linear issues show as chips under the notch.
([#250](https://github.com/ReviewStage/luke/pull/250),
[#257](https://github.com/ReviewStage/luke/pull/257),
[#271](https://github.com/ReviewStage/luke/pull/271))

### Improvements

- Luke's role is an engineering manager
  ([#265](https://github.com/ReviewStage/luke/pull/265))
- Session rows show the number of files touched and lines changed when
  available ([#260](https://github.com/ReviewStage/luke/pull/260))
- Luke observes local Devin CLI sessions
  ([#255](https://github.com/ReviewStage/luke/pull/255))
- Linear connects through a Luke Linear app instead of an API key
  ([#261](https://github.com/ReviewStage/luke/pull/261))
- Luke hears what you say while the call is still connecting, even on the first
  press after launch ([#220](https://github.com/ReviewStage/luke/pull/220))
- Meeting quiet starts and ends on the meeting's own instants, and holds
  through a calendar misread
  ([#270](https://github.com/ReviewStage/luke/pull/270),
  [#272](https://github.com/ReviewStage/luke/pull/272))
- A bare "new agent" ask opens a new workspace
  ([#230](https://github.com/ReviewStage/luke/pull/230))
- An agent's pull request button uses the PR number
  ([#249](https://github.com/ReviewStage/luke/pull/249))

### Fixes

- Fixed completion notices firing as sessions closed
  ([#246](https://github.com/ReviewStage/luke/pull/246))
- Fixed announcements colliding with a reply Luke was still speaking
  ([#231](https://github.com/ReviewStage/luke/pull/231))
- Fixed back-to-back replies sharing one caption
  ([#237](https://github.com/ReviewStage/luke/pull/237))
- Fixed captions overlapping the volume hint, re-wrapping mid-display, and
  vanishing under a resting pointer
  ([#248](https://github.com/ReviewStage/luke/pull/248),
  [#245](https://github.com/ReviewStage/luke/pull/245),
  [#262](https://github.com/ReviewStage/luke/pull/262))

### Misc

- Added link card previews everywhere
  ([#244](https://github.com/ReviewStage/luke/pull/244),
  [#273](https://github.com/ReviewStage/luke/pull/273))
- Updated the landing page with a direct download button
  ([#221](https://github.com/ReviewStage/luke/pull/221))
- Removed the menu bar item
  ([#242](https://github.com/ReviewStage/luke/pull/242))
- Removed excessive panel animations
  ([#243](https://github.com/ReviewStage/luke/pull/243))

## 0.1.1 — 2026-08-18

### Free daily allowance

Luke's voice runs on an included daily allowance, or you can connect your own
OpenAI key.
([#182](https://github.com/ReviewStage/luke/pull/182),
[#204](https://github.com/ReviewStage/luke/pull/204),
[#216](https://github.com/ReviewStage/luke/pull/216))

!["What Luke runs on" in Settings: the included daily allowance chosen over an OpenAI key, its talking and session-check meters with plenty left.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.1.1/free-daily-allowance.png)

### Google Calendar

Luke reads when your meetings start and end, and holds his updates until the
meeting is over.
([#195](https://github.com/ReviewStage/luke/pull/195))

![The Google Calendar card in Settings: connected, two calendars chosen, and "Quiet during meetings" on.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.1.1/google-calendar.png)

### Improvements

- Luke checks for updates on his own
  ([#186](https://github.com/ReviewStage/luke/pull/186))
- Announcements join a conversation you already have open, with a clickable
  chip that jumps to the session
  ([#180](https://github.com/ReviewStage/luke/pull/180),
  [#184](https://github.com/ReviewStage/luke/pull/184))
- Every Settings page marks changed rows and offers a reset to defaults
  ([#192](https://github.com/ReviewStage/luke/pull/192))
- You can delete your Luke account from Settings
  ([#222](https://github.com/ReviewStage/luke/pull/222))
- Luke can set a Conductor session's model and effort in one move
  ([#228](https://github.com/ReviewStage/luke/pull/228))
- Signing in is smoother, from first launch to the finished account
  ([#190](https://github.com/ReviewStage/luke/pull/190))
- The archive control moves to the workspace tray header, and the microphone
  permission to the Voice page
  ([#219](https://github.com/ReviewStage/luke/pull/219),
  [#200](https://github.com/ReviewStage/luke/pull/200))

### Fixes

- Fixed Luke repeating himself across back-to-back replies
  ([#227](https://github.com/ReviewStage/luke/pull/227))
- Fixed the microphone staying open after an exchange ended
  ([#210](https://github.com/ReviewStage/luke/pull/210))
- Fixed archived Conductor workspaces still appearing in the list
  ([#198](https://github.com/ReviewStage/luke/pull/198))
- Fixed captions scrolling too fast to read
  ([#201](https://github.com/ReviewStage/luke/pull/201))
- Fixed Claude Code sessions showing the wrong time
  ([#208](https://github.com/ReviewStage/luke/pull/208))
- Fixed Luke misunderstanding questions about all your sessions at once
  ([#213](https://github.com/ReviewStage/luke/pull/213))

### Misc

- Added logo and mark variations
  ([#191](https://github.com/ReviewStage/luke/pull/191),
  [#196](https://github.com/ReviewStage/luke/pull/196))
- Updated the landing page download button to always fetch the latest build
  ([#183](https://github.com/ReviewStage/luke/pull/183))

## 0.1.0 — 2026-08-17

Introducing Luke: a voice agent that lives in the MacBook notch and watches
every local and cloud coding agent session.

### One panel for every agent

One panel shows every coding agent working for you: Claude Code, Codex, Cursor,
and OpenCode on your Mac, and Conductor, Cursor, Devin, Google Jules, and
GitHub Copilot in the cloud. Filter, sort, or search the list, and click a
session to open it where it runs.
([#18](https://github.com/ReviewStage/luke/pull/18),
[#27](https://github.com/ReviewStage/luke/pull/27),
[#59](https://github.com/ReviewStage/luke/pull/59),
[#166](https://github.com/ReviewStage/luke/pull/166))

![The panel hanging from the top of the screen, listing acme's agent sessions across Claude Code, Codex, Cursor, and more, two needing you, beside the Ask Luke composer.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.1.0/one-panel-for-every-agent.png)

### Talk to Luke

Hold <kbd>⌥</kbd><kbd>S</kbd> to speak with Luke, or press
<kbd>⌥</kbd><kbd>L</kbd> to type to him from any app. He answers about
sessions, changes his own settings, opens sessions, messages agents, creates
workspaces and spawns agents, and reads and acts on Linear issues.
([#12](https://github.com/ReviewStage/luke/pull/12),
[#78](https://github.com/ReviewStage/luke/pull/78),
[#70](https://github.com/ReviewStage/luke/pull/70),
[#89](https://github.com/ReviewStage/luke/pull/89))

![The capsule beside the notch with Luke's voice meter lit and his words beneath it: Claude Code opened #214 and has one question about how long invite links last.](https://iaomubpshw77mzxr.public.blob.vercel-storage.com/changelog/0.1.0/talk-to-luke.png)

### Announcements

Luke speaks up when a session starts waiting, hits an error, or finishes. He
can show captions on screen, turn down Music and Spotify while he talks, and
display a clickable chip naming the session.
([#97](https://github.com/ReviewStage/luke/pull/97),
[#149](https://github.com/ReviewStage/luke/pull/149),
[#173](https://github.com/ReviewStage/luke/pull/173))

### Misc

- Added hook observation for Claude Code and Codex, so Luke can tell a finished
  turn from one you walked away from
  ([#119](https://github.com/ReviewStage/luke/pull/119),
  [#169](https://github.com/ReviewStage/luke/pull/169))
- Added Luke's face to the menu bar and the notch
  ([#35](https://github.com/ReviewStage/luke/pull/35),
  [#51](https://github.com/ReviewStage/luke/pull/51))
- Added settings for showing Luke in the menu bar and Dock, the display he sits
  on, his voice and pace, and editable shortcuts
- Added a form to send the founders feedback or submit a prompt
  ([#87](https://github.com/ReviewStage/luke/pull/87))
- Added sign-in with Google or GitHub
  ([#161](https://github.com/ReviewStage/luke/pull/161))
