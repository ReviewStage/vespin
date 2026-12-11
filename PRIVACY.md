# Privacy

Effective date: November 5, 2026

## 1\. Introduction

Stage Inc., a Delaware corporation ("we," "us," or "our"), operates the
vespin.dev website, the Vespin Mac app, the Vespin web app, and the hosted
service behind them (collectively, the "Service"). Vespin is an inbox for all
your coding agents. This Privacy Policy explains how we collect, use,
disclose, and safeguard your information when you use the Service.

By using the Service, you agree to the collection and use of information in
accordance with this policy.

## 2\. Information we collect

### Account information

When you sign in with Google or GitHub, we collect your name, email address,
profile picture address, and which provider you used. We also store the
records that keep you signed in, each with the IP address and browser or app
it came from, and a daily count of your dictation use. Signing in with GitHub,
or linking GitHub later, authorizes the Vespin GitHub App; we store its
OAuth tokens encrypted on the Service and never send them to your Mac or
browser.

### Voice calls

When you talk to an agent by voice, your audio goes from the app to OpenAI, on
your own OpenAI API key, and nowhere else; the key never leaves the Service,
and we never store the audio. What you and the voice say is kept as text in
the agent's conversation, one message for each thing either of you said, so
the agent's transcript shows both sides of the call. What you say reaches the
agent as its messages, as a typed line does. What the voice says stays in the
transcript and is never handed to the agent's model. While a call is under way,
the Service keeps one record of who is calling which agent and the state of the
call's session, and deletes it when the call ends. Past its end we keep nothing
else of a call but its length, which counts toward your day and in our usage
counts.

### Workspaces, tasks, and descriptions

Every account gets a first workspace, and you can create or join others.
Members of a workspace see each other's names, email addresses, and roles.
Owners and admins can invite people by email, upload a workspace photo, and
connect a GitHub App installation. Within a workspace we store each task's
name, its description (a Markdown document written by members and agents) with its
full revision history, comments on the description, inbox items and their answers,
pages that agents make, pictures and short videos added to any of these, and
short facts agents save about how your team works. Every member of the workspace can see all of this. We also store the messages of threads and Manager chats, with the earlier words of each one that was edited, shown only to whoever can read the message and deleted with it. Agents record their
browser's videos as WebM, which iPhones cannot play, so for each video an agent records
in a cloud sandbox, we also keep an MP4 copy, made in that agent's sandbox.
The copy is shown to the same people as its video, is deleted with it, and is
the version the iPhone app plays. A video of an app on your Mac (see "Apps on
your Mac") is an MP4 already, which every app plays, so it has no copy.

### Agent conversations

For each turn an agent runs, we store your message, any files you attach, the
agent's reply and reasoning summaries, each tool call with its input and
output, and the model, token counts, and timing. Tool output can include files
from your repository, command output, web pages, screenshots of the agent's
browser, windows of apps on your Mac you let agents use, and answers from your
integrations. We also keep the pictures an agent's own tools read or make,
such as images and PDF pages it reads, beside its transcript, and delete them
with it. We also store the agent harness's
own record of its session, Claude Code's transcript or Codex's thread, its
thinking text included, so the agent can resume it and an agent continued or
forked from it goes on from it. Transcripts and descriptions are stored
as written, not end-to-end encrypted, and our operators can read them.

### Link previews

When you rest the pointer on a plain web link in a conversation, a thread, or
a description, Vespin shows a card of the page it opens: its title,
description, site name, icon, and picture. To draw it, the Service fetches
that page, and the icon and picture it names, from our servers over HTTPS
only, so the site
sees a request from Vespin and never from your Mac or browser, with no cookie
or credential of yours. The Service refuses addresses inside a network and
keeps what a page answered for a few minutes, keyed by the address alone and
under no one's name; it does not record which links you hovered.

### Repository and GitHub data

Through your workspace's GitHub App installation, we access repository
contents, pull requests, code diffs, review comments, checks, and issues for
repositories where the App is installed. A cloud agent works on a checkout of
the repository in its own cloud sandbox, at the sandbox provider its workspace
runs its cloud agents on: Vercel, Sail, or Instabox. In a Vercel Sandbox it
works on a drive of its own where it was forked from its workspace's drive or
from the drive of the agent it was continued from, and in the sandbox
otherwise; in a Sail or Instabox sandbox it works in the sandbox, and that
provider's snapshots of the sandbox hold it between turns. An agent on your
own machine keeps its work there. A workspace repository's default branch may also remain
on a drive of its own made before workspace drives, which nothing reads or
writes any more. Each workspace keeps one drive holding the default branch
of every repository it connects, which each new cloud agent forks, so an
agent's sandbox holds those repositories beside its own checkout: those its
installation grants and those a member added on their own token alike, the
latter cloned with that member's token.
Sections 6 and 7 say how long those checkouts, drives, and snapshots are kept.
Apart from them, we generally do not keep copies of repository content beyond
what lands in an agent's transcript, except a pull request's number, title,
state, and checks, and any chapters you generate for it.

When an agent writes how it checked its pull request, the pictures and
recordings it showed in its own transcript may be committed to the
repository's `pr-assets` branch, where one already exists, and drawn in the
pull request's description. They are then repository content on GitHub:
anyone who can read the repository can see them, everyone on a public one,
and they stay in the repository's history after the conversation is deleted
in Vespin. Agents are told to post only pictures of the change itself on
test data, never a conversation, a message, customer or production data, a
credential, or a window of your Mac.

### Credentials you save

If you save an Anthropic, OpenAI, or Cursor API key, a GitHub personal access
token, or your Claude plan's setup token, or sign in with your ChatGPT plan, we
store it encrypted with AES-256-GCM under a per-credential key that is itself
encrypted with a server-only secret held outside the database. We keep a short hint
(such as `sk-ant-…abcd`), the email of the ChatGPT account a plan signed in
as, the name you give a plan, and whether the provider accepts it. We never
log a saved credential or include it in analytics, error reports, or screen
recordings. We never send one to your devices, except to run an agent on your
own machine (see Agents on your own machines below).

When a saved API key or plan token pays for one of your agents in Vespin's
cloud, we hand it to that agent's sandbox as an environment variable for as
long as its runner runs. When the agent works in a GitHub repository, we write
a GitHub token into its sandbox as it starts and with each message: a token
of Vespin's GitHub App that expires within an hour, or your saved GitHub
personal access token where the agent uses it. The agent's commands can read
all of these, so what they print may reach the agent's model and its
transcript, and a member of your workspace who can open that agent's Terminal
can read them too.

If you connect your Google AI plan for Gemini agents, we keep the sign-in
Google's Antigravity CLI wrote as you signed in, sealed the same way, until
you disconnect the plan or delete your account. When your plan pays for one
of your agent's turns, we write it into that agent's own sandbox, readable
only by the sandbox's agent user, for the Antigravity CLI to use and renew
there. We never use it ourselves. That copy is kept outside the agent's
checkout and drive, so it goes when the sandbox stops (Section 7 says when).
The agent's commands run as that user, so they can read it, and what they
print reaches the agent's model and its transcript. A member of your
workspace who can open that agent's Terminal can read it there too.

A workspace's owners and admins can save environment variables for the
workspace, which we store sealed the same way. Each of the workspace's cloud
agents is handed them as environment variables in its sandbox as it starts a
turn, so the agent can read them, and a value it reads or prints may reach its
model and its transcript. Agents in a VM on your Mac are handed them the same way, inside the VM; other agents on your Mac are never handed them. A variable
is a secret unless the one who saves it marks it otherwise: a secret's value is
never shown to anyone once saved, while one saved as a config, such as
`NODE_ENV`, is shown to every member of the workspace in Settings. We keep who
added each variable and who last changed it, and show both to the workspace's
members.

### Integrations and connected apps

If you connect an integration (such as Linear, Notion, Sentry, Slack, Gmail,
Google Calendar, Google Drive, Granola, Mercury, Neon, PostHog, Resend, Stripe,
Supabase, Vercel, Y Combinator, or Executor), Vercel Connect stores its token
for your account, encrypted, and we keep the connection's state and a display
name. While connected, your agents can read and change whatever your grant at
that service allows, without asking you first, and everything the service
answers, which can include other people's messages or credentials it hands
out, goes to the agent's model and into its transcript. When you disconnect a
Gmail, Google Calendar, or Google Drive account, or its access ends at Google,
we delete that account's data from your agents' transcripts and saved sessions.
You can also connect
your own MCP server. We store its address, keep its credentials encrypted, and
handle its data like any other integration's. Where you connect more
than one account at a service, a call your agent makes keeps the display name
of the account it ran on (which can be an email address), and anyone who can
open the task sees it beside the call. If your workspace
adds Vespin's Slack bot to its Slack, we store the bot token Slack grants that
install, encrypted the same way as the credentials you save (see Credentials
you save above), with the Slack team's id and name, the bot's own Slack ids,
and the scopes it was granted; we delete them when the workspace disconnects
the bot, when the app is uninstalled from that Slack or its token revoked
there, and with the workspace. The bot also keeps your Slack user id, and
messages you send the bot, and your replies in a Slack thread an agent was
started from or posts to, with the earlier messages of that Slack thread, are
handed to an agent. Your workspace's agents can also read, post, and react as the bot in
any Slack channel it has been added to, private channels included, and DM you
there, sharing the pictures, recordings, and sound clips they made, unless you
turned Slack notifications off; your reply to such a message reaches the agent
that sent it. A Manager's message there shows the Manager's name and a picture
of its face, which we serve to anyone with its address so Slack can show it:
the address names only the face (its character, color, and emoji or icon),
never the Manager, you, or your workspace, and an emoji face is drawn from
Twemoji's art, which we fetch from jsDelivr by that emoji alone. So messages in those channels may reach the agent that reads them, its
transcript, and its traces. A private channel's messages an agent reads land
in its transcript, which anyone who can open the task can read, whether or
not they are in that channel. An automation your workspace sets to fire on a
new Slack message is handed each new message in a channel the bot is in that
it watches, with its writer's name and its link: its run's agent reads it, it
lands in that agent's transcript and traces, and it is kept as the run's
summary in the automation's history. If a Vespin Manager has its own Slack app, full
members of that Slack workspace who have no Vespin account can message it. Their
messages, Slack name, Slack user id and profile picture address are kept in the
Manager's conversation, run as the Manager's owner, and are shown to the members
who can open that Manager. Your app loads their profile picture directly from
Slack. When a Slack message that reaches an agent tags someone with no Vespin
account, their Slack name, Slack user id and profile picture address are written
into that message, and your app loads the picture directly from Slack. If you
allow an app such as Claude Code or Cursor to connect to our MCP server, we
store a record of the app, your consent, and hashed tokens.

### Commands on your Mac

If you allow it in Settings › This Mac, agents can run shell commands on your
Mac as your macOS user, with access to everything you can reach. The command,
its exit code, and up to 20,000 characters each of its output and errors are
returned to the agent, stored in its transcript, and sent to the agent's model
provider. **This output is not redacted**: if a command prints a password,
token, key, or file contents, that goes too.

### Apps on your Mac

Unless you turn computer use off in Settings › This Mac, agents can see and use apps on your Mac: Vespin asks you the first time an
agent wants each app, and you can answer Allow once, Always allow, or Deny.
For an app you allow, the agent reads its window's controls and their text and
a screenshot of the window, and clicks and types in it. The screenshot is sent
to the agent's model provider, and a full-size copy and the app's icon are
stored with the agent's transcript and deleted with it. After each click,
keystroke, scroll, or drag, Vespin on your Mac also takes one picture of the
window once it settles, so the members watching see it catch up with the
agent; it is stored with the transcript the same way and is never sent to the
agent's model provider. Vespin never offers
agents terminals, password managers, System Settings, or Vespin itself, but
**anything an allowed app's window shows goes too**, a message or a password
on screen included. You can take an app off the always-allowed list, or turn
computer use off, in Settings › This Mac.

An agent may also record an app you allowed as a video, up to two minutes, to
show you a flow it drove there. Vespin on your Mac records that app's window,
with the agent's pointer drawn over it, and keeps the video on your Mac's disk
until the agent's next recording replaces it. When the agent stops recording,
the video is uploaded and stored with the agent's transcript, where members
who can open the task can play it, and is deleted with it; a copy is also saved
on the machine the agent runs on, its cloud sandbox or your Mac, so it can post
the video to an inbox thread or add it to the task's description, where it is
kept and deleted as any other video there is. The video is never sent to the
agent's model provider, and session recordings never include it. Like a
screenshot, **anything the app's window shows while it records goes too**.

When you type `@` in a message to an agent, Vespin lists the apps running and
installed on that Mac so you can point the agent at one. The list is read on
your Mac and never leaves it; only an app you pick is sent, by its name and
bundle id, as part of your message, which the agent and anyone who can open
the task can read.

When one of your Macs asks you whether to run an agent's command or let it
use an app, we also keep the ask on our servers so you can answer it from the
web app, the iOS app, or another of your machines: the command's text, or the
app's name, bundle id, and icon, with which agent asked, and your answer. Only
you can see or answer it, never a teammate, though a note you give with a Deny
is handed to the agent and stays in its transcript as its other results do. We
delete the ask once that Mac takes your answer, or about an hour after it was
asked.

The apps you always allow on a Mac are kept with that Mac's settings on our
servers, by bundle id, with each app's name and icon as the Mac shows them,
so that `@` in the web app, or on another of your machines, can list them.
Only you see them.

When the web app, the iOS app, or another of your machines draws a mention of
an app on a Mac, and none of your Macs always allows that app, it may ask one
of your own Macs for that one app's icon. The Mac answers with the app's icon,
or that it has no such app; it never sends the list of apps it holds. We keep
that answer on our servers for your account alone, by the app's bundle id: the
icon, or that the Mac had no such app, so asking about an app tells us whether
one of your Macs has it. Only you see it. We ask again after a week for an icon, a day for an app your Mac didn't
have, and an hour where no Mac answered, and every answer is deleted with your
account.

### Agents on your own machines

Agents can run on This Mac, once you turn on its toggle in Machines, or on
another machine you add. On an Apple silicon Mac, or a Linux machine with KVM,
each agent runs in a VM of its own on that machine, which we hand what we hand
a cloud agent's sandbox: your model credentials or their stand-in, your
workspace's environment variables, and its GitHub access. That VM can reach the
internet and any model gateway you set, but not the machine's files, its local
network, or a service it serves only on a private or loopback address; a
service the machine serves on a public address is as reachable from the VM as
from the internet. We delete the VM when the agent is archived or the machine
is removed; if the machine is offline or can't delete it then, it stays on the
machine's disk.

A machine that can't run VMs runs its agents directly, with full access to
everything that machine's account can reach. Their work stays on that
machine, though their transcripts are stored like any other, and, on a
machine running host 0.11.0 or later, so is
their harness's own session, its thinking text included, as a cloud agent's
is. A teammate who can see such an agent may continue or fork it, unless it
works on your own GitHub token: the new agent is handed that session where we
keep it, or a replay of its transcript where we don't, and the branch the
agent pushed. Nothing is read from your machine, and a continue only stops the
agent there. To tell your machines apart, each sends us a keyed hash of its
hardware or machine id, never the id itself, and a Mac sends its model name.
We keep **where you last chose to run an agent**, the cloud or which of your
machines, with your account, so New task starts there in each of your
signed-in apps; only apps signed in to your account read it, and it is
deleted with your account.

A machine running Vespin's host may also send us, as it checks in, how much of
its CPU and memory is in use, as two whole percentages of the whole machine,
never which processes use them, their names, or any path. We keep only the
latest reading, replaced at its next check-in (and cleared by one that carries
none), and it is deleted with your account. The Machines page shows each
machine of a workspace's members to that workspace's members, yours to your
teammates and theirs to you: its name, its kind, whether it is online, its
latest reading while it is, and the agents at work on it in that workspace
that the reader can already see. It never shows an agent of another workspace
or of your personal account.

When an agent that runs directly on a machine starts, it runs on the Claude
Code or Codex login already set up on that machine, never on a credential you
saved in Vespin: we send that machine none of your Anthropic or OpenAI
credentials, and its work counts against that login's plan or key. If the
machine has no such login, the agent's turn fails and says to sign in on that
machine. The agent and every command it runs have full access to that
machine's account, that login included.

Such an agent also uses the GitHub sign-in already set up on that
machine for its account: your `gh` login, your Git credential helper and
settings, and your SSH keys and SSH agent. We never send that machine a GitHub
token. **Such an agent acts as whoever is signed in on that machine, with every
repository and permission that sign-in has, not just the task's repository.**
Before it starts, it checks that the sign-in reaches the repository. If it
doesn't, the agent doesn't start, and its transcript says to sign in with
`gh auth login` or set up SSH.

### Usage data and screen recordings

The Mac app and the web app send counts of which features you use, from a
fixed list of event names and values, under your account's name and email.
They never include anything you type or say, titles, branches, file paths,
prompts, or error text. The Service counts work done through it (such as
tasks created and agents started) the same way. Counts are grouped by
workspace, with each workspace's name and creation date.

The Vespin iOS app sends the same kind of counts while you are signed in and
share usage data:
when it opens, each day you use it, sign-ins and sign-outs, and the kind of
screen you open (the Inbox, a thread, a task, an agent, a page, a pull
request, or Settings) and whether the window showed one column or two, never
which thread, task, or agent it was, and, once each time it opens, how long
it took to show your Inbox, rounded down to a step (under a second, then 1,
2, 3, 5, 8, 13, or 20 seconds or more), never how many threads it held,
with how long the app took to start before it, on the same steps, whether
the lists it keeps on the phone were there to draw from, dropped by an
update, or missing, whether the Inbox first showed those kept threads or
the Service's answer, and the app's build number, and,
each time you send a reply in a thread, how long it took to show in the
thread, rounded down to a step (under 0.1 seconds, then 0.1, 0.2, 0.3, 0.5,
0.8, 1.3, 2, 3, or 5 seconds or more), and whether it carried pictures, never
what it said, its pictures, or which thread, and, each time a thread, a task,
or an agent opens as a page of its own, how long it took to start sliding in
and to stand, each rounded down to a step (under 0.1 seconds, then every 0.1
seconds to 1, every 0.25 seconds to 3, then 4, or 5 seconds or more), which of
the three it was, whether it was the
first of its kind since the app started, how long the app was busy before it
started sliding in, on the same steps, whether what it showed was already on
the phone, and the app's build number, never which thread, task, or agent it
was, and, each time a page an agent showed
opens, how long it took to read and to show, on those same steps, whether
it opened at a version its opener named or at the newest, whether it was the
first page since the app started, and the app's build number, never which
page it was or what it held, and, each time a picture an agent showed
reaches the screen, how long it took from being asked for to being in hand,
on those same steps, whether it came from the copy the app kept on the phone
or was read from the Service, and how, whose picture it was (an agent's, a thread's,
a description's, or a comment's), its size rounded to a step (under 100 KB,
500 KB, 1 MB, 3 MB, or larger), and the app's build number, never which
picture it was or what it showed, and, each time you tap, how long the app
took to hear the tap after your finger lifted, each time you stop typing in
a message box, how many keys you typed and how long the app took to hear
them (nearly the slowest, and the slowest), and each time a row's menu
opens, how long it took from your finger landing, each rounded down to a
step (under 4 thousandths of a second, then steps from 4 thousandths up to
10 seconds or more), and the app's build number, never what you tapped,
what you typed, or which row it was, and, once when the app starts in the
background (for a notification) and opens the lists it keeps on the phone,
the protection the phone reports for that file, whether the phone was
unlocked enough to read protected files, and whether the file opened, never
where the file is, its name, or your account, and, once each time it opens
the lists it keeps on the phone, how much room they take, rounded down to a
step (under 1 MB, then 1, 10, 25, 50, 100, 200, 400, or 800 MB or more), and
how many kinds of list it cleared to stay within its limit, on steps (none,
1, 2, 5, 10, or 25 or more), never what they held. They go through the Service,
as the Mac app's do, and the app holds no PostHog key of its own.

The Mac app and the web app also count each file Vespin refuses to attach
because it is too large: what kind of file it was (an image, a PDF, a text
file, a video, a sound clip, or another kind) and its size rounded to a step
(under 3 MB, 7 MB, 25 MB, 100 MB, or 250 MB, or larger), never its name, its
type, or where you added it.

While you are signed in, the Mac app and the web app record how you use
Vespin's window, such as the screens you visit and where you click, never your
screen or other apps. Session replays record app UI and navigation to help us
diagnose bugs. Text you type, secrets, and your workspace content (tasks,
messages, transcripts, code, terminal output, and connected tool data) are
masked before a recording leaves your device. Recordings are filed under your
account's id, name, and email, so we can find them when you ask for help and
erase them with your account. While a maintainer is signed in as your account
with your support access (section 4), their use of the web app is counted and
recorded the same way, under your account.

The Vespin iOS app records your sessions too, to help us find and fix bugs.
Text, images, and what you type are masked on your iPhone or iPad before a
recording leaves it; recordings are sent to Sentry, filed under your account's
id, and stop when "Share usage data" is off.

Turning off Settings › Account › "Share usage data" stops the counts, the
recordings, and the Sentry reports described below from that Mac or browser,
at once and without restarting the app; turning it back on resumes them.

### Error and performance data

The Mac app, the web app, and the Service send Sentry error reports, crash
reports, reports of the errors Vespin shows you, and performance traces for a
sample of launches and page loads. They use Sentry's default data collection,
so reports may include error messages, stack traces, request addresses and
headers, device details, and your IP address. Sentry replaces values whose
names look like credentials, and Vespin removes query parameter values and
token-shaped parts of addresses. Reports name your account by its id only. The
Service does not send Sentry what was sent to or returned by a model, though an
error's own words can quote what an agent was working on. The Mac app also sends
Sentry diagnostic data about its resource use, such as processor usage, and
how long its main process stopped answering whenever it did, with the stack of
its own functions it stood still in, never the values they held. Where it stood
still outside its own scripts for half a second, at most once every ten
minutes, macOS's `sample` tool reads that process for a second and the app
sends the names and addresses of the functions its main thread ran, and of the
system libraries they came from, never their values or your files' paths. The
Service sends processor profiles of the traces Sentry keeps, and about one in
ten of the Mac app's windows of the time they are in use, from a click,
keystroke, or scroll until ten seconds without one: which of their own
functions ran and for how long, never the values they handled. The Mac app's windows also say, of a slow click, keystroke, or
screen they timed, which of their own functions held the window and for how
long. The Mac app and the web app send none of this while "Share
usage data" is off. A report made as the app starts, before it has read that
setting, waits on your device until it has, and is then sent or deleted.

An agent running in Vespin's cloud also sends Sentry, from its sandbox, the
timings of its own start: performance traces of its startup steps, in the same
trace as the Service's, and the time from its taking your message to the first
word of the model's answer. These carry only ids, the kind of agent, how
it was started, and durations, never your messages, the agent's work, or its
environment; it sends no error reports. An agent running on your own machine
sends Sentry nothing.

A machine you run Vespin's host on, This Mac or one you installed it on,
sends Sentry the host's own lines about its setup and running: that it
connected, fetched the tools its agents run on, became ready, or could not,
in Vespin's own words, with the host's version and operating system. A line
saying something failed is sent as an error report, except a step that is
tried again on its own, which is sent as a warning until it has failed five
times in a row and as an error report then. These never carry your
agents' messages, their work, what a tool or a terminal printed, or a
credential. The Mac app sends the same of setting up This Mac's host. The
host on This Mac also keeps these lines in `~/Library/Logs/Vespin Host/` on
your Mac.

The Vespin iOS app sends Sentry error reports, crash reports (a crash is sent
the next time you open the app, a crash as the app starts, before its first
screen, among them), reports of a screen that could not be drawn, and a report
of each sign-in that ended without signing you in, naming the provider (Google
or GitHub) and how it ended, with the app's own lines about its sign-in before
it. It uses Sentry's default data collection, so reports may include error
messages, stack traces, the addresses of the app's own requests, device and
iOS details, the app's version and build, and your IP address. A report
naming a sign-in token in an address is dropped, and reports name your
account by its id only, or not at all for a crash before you are signed in
again at launch. Each time you open the app, it sends Sentry a performance
trace of its start: how long each of its startup steps took, from iOS
starting it to your Inbox's first rows, and a processor profile of which of
the app's own functions ran and for how long, never the values they handled.
After that, it sends a performance trace of each screen you open, naming the
screen by its kind (such as an agent's page) and saying how long it took to
show, and of each tap, naming the screen it landed on and how long the app
took to draw its next frame. Reports may also list your last taps and screens
before an error, by the screen and the app's own component names. None of
this names a task, an agent, or anything else by its id, or carries the words
on your screen, and the app's requests are not traced. It sends Sentry
nothing while Settings › Account › "Share usage data" is off on that iPhone or
iPad, a crash as the app starts included, and starts again when you turn it
back on. Once, on the first launch after the update
that brought this, it may start Sentry for a moment before it has read the
switch, so a crash or error in that moment can still be reported.

### Feedback

If you send feedback, we receive your words, any screenshots you attach, and,
unless you untick it, your name and email.

### Notifications

If you turn on Show a notification in Settings › Preferences › Notifications, the Mac
app, or the web app where your browser allows it, asks your system to show a
notification while Vespin is in the background when an agent you started
finishes, or when an Inbox item asks you something, including one on a task
assigned to you whose agent someone else started. **The notification shows the
agent's or the task's name, and the title of the question asked**, and your
system (macOS's Notification Center, or your browser and the system it runs
on) shows it and may keep it in its notification history under its own
settings, outside Vespin. Showing one sends nothing to us or anyone else. It is off until you
turn it on. The notification that a command waits on your Mac, which the Mac
app shows whatever this setting, names no command.

How you choose to have diffs and files drawn in Settings › Appearance (line
numbers, word wrap, the layout, how changes are marked, backgrounds, the
light and dark syntax themes, the font and its ligatures, and whether inline
comments stand minimized) is kept with your account, so each of your
signed-in apps draws them the same way; the font size and line height stay on
each device. Only apps signed in to your account read these choices, and they
are deleted with your account.

If you add your own sounds in Settings › Preferences › Notifications, to play when an
agent finishes or something needs you, we keep **each sound's audio and the
name you give it** with your account: its bytes, its audio type, a
fingerprint of them (SHA-256) that tells your other signed-in apps when it
changed, so they fetch it again, and which sound each of yours plays. We
never keep the file's own name, which the app only offers as the name to
start from, and a sound is sent only to apps signed in to your account.
You can rename or remove each one in the same place, and all of them are
deleted with your account.

How you choose to read your own lists, such as how a workspace's Managers
are sorted, is kept with your account, so each of your signed-in apps shows
them the same way: **which choice you made, and for which workspace**. A
choice is read only by apps signed in to your account, never by a teammate,
and it is deleted with the workspace it was made for or with your account.

If you sign in to the Vespin iOS app and allow notifications, the app
registers your iPhone's Apple push token with the Service, with which of
Apple's gateways the token belongs to and the app it was issued to, and we
keep them with your account. When the Service pushes a notification to your
phone, it sends Apple that token and the notification itself: **its title and
body, which may carry the words of an Inbox thread, and the agent's or the
task's name**, with the ids the app opens on a tap. A post's notification also
carries the post's words as written, as many of them as fit Apple's 4 KB
limit on a notification, which the app shows formatted when you press and
hold it. Apple delivers it under
its own policies, and your phone keeps it in its notification history under
its own settings, outside Vespin. We keep the token while the phone stays
registered: the app unregisters it when you sign out, we delete it when
Apple tells us the phone will no longer take pushes on it, and it is deleted
with your account. Beside the token we keep each phone's "Notify me" choice,
when a push to it last reached Apple, and, while its pushes fail, since when
and Apple's reason, which the phone's Settings shows.

If your iPhone allows the app's Live Activities, the app also registers the
two tokens Apple hands it for the one Live Activity that shows your running
agents: one that lets the Service start the activity, and one for the
activity while it stands on the phone. We keep them with your phone's row,
beside when the Service last pushed the activity and what that push showed,
and the Service sends Apple a token with each push to the activity: **your
running agents' titles** and when each began, how many of them run, and how
many threads wait on you. We forget the activity's token once it ends, or Apple
says it is gone, and both tokens leave with the phone's row or your account.

If you add the app's Inbox widget to your Home Screen or Lock Screen, the
app keeps a small file for it on your iPhone, in storage it shares only with
its own widget and notification extensions: the name of the workspace you
chose, how many threads wait on you there, and **the titles of up to three
of them and their tasks' names**, with the ids a tap opens. It holds no
message's words, no sign-in token, and nothing the widget sends anywhere:
the widget has no network of its own. The app rewrites the file as your
Inbox changes, the notification extension updates it as a notification
arrives, and the app deletes it when you sign out. The widget marks the
titles as private, so iOS hides them on a locked iPhone if your settings
say to.

While you are signed in to the Vespin iOS app, it keeps a small file on your
phone, in a folder only the app and its own extensions can read, for
Vespin's share sheet: **your account's id, the id of your Chief of Staff in
the workspace you're working in, and that workspace's name**, with the
Service's address and the app's version. The app also keeps **your account's current sign-in
token** (the short-lived access token, never the refresh token that renews
it) in one Keychain item that only the app and its share sheet can read. That
item stays on this iPhone, never syncs to iCloud or moves to another device,
holds the time the token stops being sent, a little under an hour after it
was issued, is rewritten each time the token is renewed, and is deleted when
you sign out. When you share text, a link or up to four pictures to Vespin from another
app and press Send, the share sheet sends **the words you shared and
edited, and the pictures you kept**, made smaller as the app makes a photo it
attaches, to the Service under that token as a message to your Chief of
Staff, exactly as the app's chat with it does. Where the message
doesn't go, because the token has expired, the Service refuses it, or the
Service doesn't answer, the share sheet keeps those words and pictures as a
draft in the same folder instead, which the app types into your Chief of
Staff's chat the next time you open the app, sending nothing until you do,
then deletes, the pictures once the chat has read them. Signing out deletes the files and the
Keychain item. Deleting the app deletes the files at once, but iOS keeps an
app's Keychain items after the app is deleted, so the item stays on the
iPhone until the app is installed and opened again, which deletes it; by
then the token in it has expired, within an hour of being issued, and the
share sheet never sends a token past its expiry.

So your phone stays quiet while you're at your desk, the Service notes when
a desktop or web client of yours was last active: while you use one, it
tells the Service so at most every 30 seconds, with nothing of what you typed
or clicked, and we keep only the latest time with your account. While that
time is within the last two minutes, a notification due to a phone set to
"Away" is held, and we keep which thread or agent it was about until it is
sent once you step away, or dropped because it no longer waits on you. The
time and the holds are deleted with your account.

### Setup questions

If you answer the optional questions in setup (how you heard about Vespin,
your role, and what you hope it helps with), we keep your answers, and
anything you write beside "Other", with your account. We also post them to our
team's Slack, by way of PostHog, whether or not you share usage data. That copy
is filed under a random identifier, with no name, email, or account id and no
person profile, so PostHog cannot tie it to you.

### Information stored on your Mac, iPhone, and browser

The Mac app keeps its window layout and the drafts of messages you have not
sent. While you are signed in, it also keeps a copy of your workspaces' lists,
changes you made offline, the words of messages to agents that were not
delivered, with the names of their files, and **your Inbox's open threads and
those settled in the last 30 days**: each thread's title, who it waits on, and
its messages' words and the names of their files (never a file itself), as the
Inbox last showed them, so it can draw your Inbox at once when it opens.
It also keeps the older threads your Inbox's All showed past those, as far as
about 192 KB allows in all, and the Done and Canceled tasks Tasks showed past what its list holds, as
far as about 192 KB allows for each of up to 8 workspaces, with the tasks and
agents they stand on, so they draw at once too; it lets go of one Vespin no
longer answers when it reads them again. It
also keeps the newest messages of the Manager chats and agent transcripts you
opened most recently, up to 40 of each, as they last showed them, the commands
and tools an agent ran and what they answered among them, and the Inbox threads
a Manager asked on those messages, with their messages' words and the names of
their files; also each of those transcripts' older messages you scrolled back to, as far as
about 256 KB allows, the agent's status, queue, usage, and cost as it last
showed them, and the transcripts of the workers you opened most recently, up
to 20, the same way; up to 40 agents you
opened that are not in your task list, such as a teammate's or an archived one,
with each agent's name, task, status, model, and repositories, never the
automation run that started it; for the tasks you opened most recently, each one's description, up to 40, its description's
comment threads, up to 40, its pages' titles, up to 40, who saved the newest 50
versions of its description and when, up to 20, and the comment threads of the pages
you opened most recently, up to 20; and the newest page of the
Manager chat threads you are in, each thread's Manager, its first message and
latest replies, and your read marks and reminders on it; all as they last showed
them, so one opens at once while the app asks for what changed, and the view choices
you last made on any device (how Tasks are grouped and filtered, and how
Managers and DMs are sorted), so those lists stand as you left them from the
first moment. It also
keeps your account's settings as last read (your default model, where your
agents run, your chapters model, your Slack notifications switch, and your
sounds' names), so New task and New Manager start on your own default at once.
It keeps, the same way, the runs of the automations and workspaces whose runs
you opened most recently, up to 20 of each: what fired each run, with the title,
branch and link of the GitHub event, the first line and link of the Slack
message, or the title and link of the Sentry issue that fired it, when it fired
and settled, how it stands, and its agent's title, whether or not it started an
agent.
It keeps, the same way, what Settings last showed of your workspaces' memories
and skills, your machines, and the apps you let in over MCP, so those pages open
at once too. It also
keeps the GitHub repositories and App installations each workspace reaches, as
last read, up to 20 workspaces, so New task and New Manager offer them at once. It also
keeps the suggestions in agents' replies you saw most recently, up to 200, each
its label and what it would start or send, so a reply draws them at once. All
of it is in a local database kept for each account you sign in with,
`local.sqlite`, which only your user account on the Mac can read. It is not
encrypted under a key of Vespin's own: like the rest of your files, it is
protected by your Mac's disk encryption (FileVault) where you turn it on. The
app deletes it when you sign out. The Vespin iOS app keeps the same database
on your iPhone, in its own storage, protected by the iPhone's Data
Protection, and deletes it when you sign out. In it the app also keeps, on the
Mac as on the iPhone, of the pull requests you opened most recently, up to 20, each one's title,
description, state, checks, chapters, and conversation (its newest comments,
reviews, and review threads, with who wrote them) as GitHub last answered
them, and its changed files
and their diffs, unless together they come to more than about 256 KB, so one
opens at once; it lets go of a pull request's copy as soon as
GitHub or Vespin says you may no longer read it. On the Mac your sign-in tokens
are kept encrypted under a key in the macOS Keychain. That key stays in the
Keychain, and a build of Vespin signed by another Apple developer team than
the one that made it can read it only when you allow it, which macOS asks
once; if you refuse, the app signs you out, and you sign in again. On the
iPhone they are kept in the iPhone's Keychain itself, readable after the
phone's first unlock since it started, never synced to iCloud or moved to
another device, and deleted when you sign out. Earlier versions of the app
kept them encrypted in its own files under a key in the Keychain; once the
tokens moved into the Keychain itself, the app deletes that key.

While you are signed in, the Vespin web app (vespin.dev/app) keeps a copy of
your workspaces' lists and **your Inbox's open threads and those settled in
the last 30 days**: each thread's title, who it waits on, and its messages'
words and the names of their files (never a file itself), as the Inbox last
showed them, so a page load can draw them at once and ask us only for what
changed. It keeps there too what the Mac app keeps of the pages you opened
most recently (the Manager chats and agent transcripts, tasks' descriptions
and comments, automation runs, your settings, what Settings last showed, and
the older Inbox threads and settled tasks you scrolled to, up to the same
counts), and draws them when a page loads. It is in your browser's
storage for vespin.dev (IndexedDB), for the account signed in. Your browser keeps it as it keeps any site's data, and it
is not encrypted under a key of Vespin's own. Vespin deletes it when you sign
out, and when another account signs in to the web app in that browser.
The changes you make offline and your messages to agents that were not delivered
are kept there too, by the one tab of the account that writes that copy, so
they outlast a reload of that tab: a change is sent once we answer, and a
message shows as not sent again. Each is deleted once it is sent or you let
it go. Otherwise, and in every other tab, they are held only in the open
tab, and are lost when it closes.

Pictures you open are held in memory only.

### Spotlight and Handoff on your iPhone

While you are signed in to the Vespin iOS app, it adds the tasks and Inbox
threads of the workspace you work in to your iPhone's or iPad's Spotlight
index, so a search on your device finds them: each task's name, status, and
workspace, each thread's title and its latest words as the Inbox shows them,
and each one's vespin.dev link. The index stays on your device, where it is
readable only while the device is unlocked, and the app sends none of it to
us. It changes as your lists do, the app takes a workspace's items out when
you choose another, and it empties the index when you sign out.

While you look at a thread, task, agent, or pull request, the app tells iOS
its title and its vespin.dev link, so Handoff can offer it on your other
devices signed in to the same Apple Account. iOS hands them to those devices
directly, and the app does not offer them to Siri suggestions or to search.

So its Search tab can list what you opened last before you type, the app
keeps on your iPhone or iPad which tasks, threads, and agents you last
opened, up to 30 of them: for each only what it is, its id, and its
workspace's id, never its name or words, which the app draws from the lists
it already holds. It stays in the app's own settings on that device, the
app sends none of it to us, Search's Clear forgets it, and the app forgets
it when you sign out.

### Members' and workspaces' pictures on your iPhone

So a menu can lead each member of a workspace with their face, such as a
task's Assignee menu, and each of your workspaces with its photo, such as the
workspace switcher, the Vespin iOS app keeps a small copy of each member's
sign-in picture, your own included, and of each of your workspaces' photos as
a file in its caches on your iPhone or iPad. It downloads a sign-in picture
from the Google or GitHub address the app already draws it from, and writes a
workspace's photo from the copy the app already holds, sends neither
anywhere else, and keeps them only in the caches iOS may clear when the
device needs room; deleting the app deletes them.

## 3\. Legal basis for processing

We process your personal information on the following legal bases, as
applicable under the EU General Data Protection Regulation (GDPR) and similar
laws:

- **Contractual necessity:** processing required to provide the Service,
  manage your account, and run your agents.
- **Legitimate interest:** processing for security, error monitoring, abuse
  prevention, and improving the Service, where these interests are not
  overridden by your rights.
- **Consent:** processing based on your consent, such as connecting an
  integration, letting agents run commands on your Mac, or sharing usage data.
  You may withdraw consent at any time.
- **Legal obligation:** processing necessary to comply with applicable laws
  and regulations.

## 4\. How we use your information

- Provide, operate, and maintain the Service
- Run your agents and the models they use, on your own keys
- Authenticate your identity and manage your account and workspaces
- Send workspace invitations and the Slack messages your workspace asked for
- Send you onboarding emails and product updates, which you can unsubscribe
  from at any time
- Monitor and analyze usage to improve the Service
- Detect, prevent, and address technical issues and security threats
- Comply with legal obligations

Our operators can read what the Service stores. Vespin's maintainers also have
an admin page showing each account's name, email, activity counts, workspaces
and members, agents' status and models, and which providers and integrations
are connected. A maintainer may sign in to the web app as your account only
while you have granted support access from Settings. A grant lasts seven days
and you can revoke it at any time, which also ends any such sign-in under way;
each sign-in lasts up to an hour. While signed in as you, a maintainer sees and
can do what you can in the web app.

We do not use your code or conversations to train AI models.

## 5\. Data sharing and disclosure

We do not sell your personal information or use it for advertising. We share
data with:

- **AI providers:** your agents, web search, dictation, voice calls, and pull request
  chapters run on Anthropic or OpenAI, always on the API key or subscription
  you saved, never ours. Titles, of your agents, tasks, and the threads you
  start, are generated on Anthropic under Vespin's own API key, from excerpts
  of an agent's opening message, your latest message, and its latest answer,
  or of a thread's first message. An agent you run on Cursor runs on Cursor,
  on the Cursor API key you saved, and Cursor's SDK, which runs it in the
  agent's sandbox, also sends Cursor its own usage analytics of each run.
  Each call carries what the model needs, such as the description, the conversation,
  attached files, and what the agent read. These providers process it under
  their own policies.
- **GitHub:** to check out repositories, push branches, and open pull requests
  through the Vespin GitHub App. Your devices also contact GitHub directly to
  check for updates and load avatars.
- **Apple:** notifications to the Vespin iOS app go through Apple's Push
  Notification service, which receives your phone's push token and each
  notification's title, body and, for a post, its words as written, as the
  Notifications section says.
- **Infrastructure providers:** Vercel (hosting, agent sandboxes, Vercel
  Connect, which holds integration tokens, and Vercel Blob, which keeps
  attachment bytes), Sail and Instabox (agent sandboxes, for a workspace
  that runs its cloud agents on them: each such agent's checkout, the
  workspace's repositories, the agent's session files, and the credentials,
  environment variables, and tokens handed to its sandbox, as this section and
  Section 6 say for a Vercel Sandbox), Neon (database), PostHog (usage
  data, screen recordings, feedback, and setup answers), Sentry (error and
  performance monitoring), Resend (email: for onboarding emails and product updates,
  Resend is told your email address, your first name, when you signed up, whether
  you accepted a workspace invitation, and on which days you started a task),
  Metronome (billing: each workspace's id and what each of its agents' cloud
  sandbox sessions cost, which Metronome totals into the workspace's monthly
  usage), Stripe (billing: the card and billing details a workspace's owner or
  admin gives it to pay the workspace's invoices, which Metronome hands it
  with each workspace's monthly usage total), and Slack (feedback, setup
  answers, and Vespin's Slack bot).
- **Integrations and connected apps:** the services and MCP clients you connect
  receive what your agents send them, or what our tools answer, and keep it
  under their own policies.
- **Workspace members:** data within a workspace is visible to its other
  members.
- **Legal requirements:** we may disclose information if required by law,
  regulation, or legal process.

## 6\. Data storage and security

Your data is stored on servers provided by our infrastructure partners: our
database is hosted by Neon, the bytes of attachments (pictures, recordings,
sound clips, and files kept with transcripts, descriptions, and Inbox threads)
are kept in a private Vercel Blob store, from which the Mac and iOS apps may
load a picture, recording, or sound clip you may see directly, at an address
the service makes for that one file and for five minutes, and agents' checkouts and session files live in
Vercel Sandboxes and on Vercel Drives: each agent's
checkout on a drive of its own, and one drive per workspace holding the default
branch of every repository it connects, member-token ones included, which each
new cloud agent forks. A copy of a workspace repository's default branch, with
its dependencies installed, may also remain on a drive of its own made before
workspace drives, which nothing reads or writes any more. A sandbox's own
disk is discarded when it stops, so only its drive outlives it; a sandbox made
before that changed keeps a snapshot of its disk instead. Where a workspace
runs its cloud agents on Sail or Instabox, those checkouts, repositories, and
session files live in that provider's sandboxes and snapshots instead.
We use encryption in transit (TLS) and encrypt saved credentials as described
above. Transcripts, descriptions, and other content are not
end-to-end encrypted.

While we strive to protect your information, no method of electronic storage
or transmission is 100% secure, and we cannot guarantee absolute security. In
the event of a data breach affecting your personal information, we will notify
affected users and relevant authorities as required by applicable law.

## 7\. Data retention

We retain your data for as long as your account is active and as needed to
provide the Service. Deleting a task deletes it at once with its history,
pages, and inbox items, and its agents' transcripts. The pictures, videos,
sound clips, and files kept with any of these, or with anything else deleted
below, become unreachable at once and are purged from storage within about a
minute. Deleting an agent deletes its transcript at once. Deleting an agent asks Vercel to delete
its sandbox and the drive holding its checkout; where that fails or does not
finish in time, the delete goes ahead anyway, and the sandbox and drive may
remain. Sandboxes and drives are deleted shortly after an agent is archived, or
after 7 days of inactivity, but for a drive still holding an agent's checkout:
an agent's checkout still on a drive of its own is moved onto its sandbox's
disk the next time the agent opens it or its turn ends, and that drive is
deleted once the snapshot taken after the move is saved, or with the agent or
its workspace; until then it is kept, even once its sandbox is deleted, and
where the move fails, the drive is kept and the move tried again. Where an agent's
sandbox provider keeps snapshots, a sandbox put away at the end of a turn is
kept as a snapshot of its disk to open again from: on Vercel each such
snapshot expires thirty days after it was last used, on Sail thirty days after
it was taken, and the provider removes it then; on Instabox a snapshot never expires on Instabox's side, so it stays
until we delete it: we ask Instabox to delete it once the agent's next
put-away replaces it and nothing opens from it any more, or with the agent's
sandbox, and where that delete fails, it may remain. The snapshots of a
sandbox made before sandboxes stopped keeping them otherwise expire and are
removed thirty days after they were last used. The workspace's drive of every
repository it connects is kept for the workspace's agents until the workspace
is deleted. A repository's default-branch drive made before workspace drives
is no longer read; deleting its workspace asks Vercel to delete it where one of
the workspace's agents still names its repository or the workspace's drive
holds it, and where neither does, or the delete fails or does not finish in
time, it may remain. A repository snapshot
made before default-branch drives expires thirty days after its last use. When you delete your account:

- **Account data** (profile, sessions, OAuth tokens, saved credentials,
  preferences, your sounds, your view choices, integration records, your phones' push
  tokens, the app icons your Macs answered for, when you were last active at a
  client, and the notifications held for you) is deleted at once.
- **Your tasks, descriptions, transcripts, and inbox items** are deleted at once,
  but for the tasks in workspaces with other members (below), and we ask
  Vercel to delete your agents' sandboxes and the drives holding their
  checkouts; where that fails or does not finish in time, your account is
  deleted anyway and a drive may remain. The snapshots of a sandbox made
  before sandboxes stopped keeping them otherwise expire and are removed thirty
  days after they were last used.
- **Workspaces you own and are the only member of** are deleted at once with
  their tasks, transcripts, and automations, as a deleted task is, and we ask
  Vercel to delete every one of their agents' sandboxes and the drives holding
  their checkouts, the workspace's drive of every repository it connects, and
  the default-branch drive made before it of each repository one of their
  agents still names or their workspace's drive holds, and to stop their scheduled automations;
  where that fails or does not finish in time, the workspace is deleted anyway
  and a drive may remain. Their GitHub, Slack, and Sentry
  connections are removed on our side; our apps stay installed at those
  services until you uninstall them there.
- **Workspaces with other members**, and the tasks, memories, comments, and
  description text you left in them, stay with the workspace without your name.
- **Usage data and screen recordings:** we ask PostHog to erase them; if it
  cannot be reached, your account is deleted anyway and PostHog keeps them.
- **Onboarding emails:** we ask Resend to delete the contact it keeps under
  your email address, which stops them; if it cannot be reached, your account
  is deleted anyway and Resend keeps it.
- **Error reports** already sent to Sentry are kept until Sentry's retention
  ends, since Sentry offers no way to erase one account's reports.
- **Integrations:** we ask Vercel Connect to revoke your grants; anything your
  agents already did at those services stays there.
- **Google and GitHub sign-in:** we ask GitHub to revoke your authorization
  of our GitHub App, which ends every token it gave us for you: the access
  token, good for about eight hours, and the refresh token that renews it,
  good for about six months. We ask Google to revoke the token your Google
  sign-in left, an access token good for about an hour; we never ask Google
  for one that renews itself. If either cannot be reached in a few seconds,
  your account is deleted anyway, we keep no copy of its tokens, and they
  stay valid at the provider until they expire.

## 8\. Your rights and choices

Depending on your jurisdiction, you may have the right to:

- Access the personal data we hold about you
- Request correction of inaccurate data
- Request deletion of your data
- Object to or restrict processing of your data
- Request a copy of your data in a portable format
- Withdraw consent at any time

To exercise any of these rights, contact us at founders@vespin.dev. You
can also act directly in the app:

- **Usage data:** turn off Settings › Account › "Share usage data". It stops
  the Mac app's or the web app's feature counts, screen recordings, and
  Sentry error, crash, and performance reports, at once, and the iOS app's
  feature counts and Sentry reports. It is set per Mac, per browser, and per
  iPhone or iPad, is on by default in the Vespin you download, and does not
  stop the counts the Service makes of work done through it, or the Sentry
  reports the Service and a host machine send of their own work.
- **Commands on your Mac:** set Settings › This Mac › "Let agents run commands
  on this Mac" to Never.
- **Integrations:** switch one off for a single agent in its message box's MCP
  menu, or disconnect it in Settings › Connected accounts. Revoke connected apps in
  Settings › MCP › Agents with access.
- **GitHub:** revoke the Vespin GitHub App in GitHub's settings under
  Applications.
- **Delete your account** in Settings › Account.

## 9\. Cookies and tracking

The web app uses a session cookie to keep you signed in. vespin.dev uses
PostHog to count page views, clicks (by what was clicked and where, never the
words on it), sign-in steps, and which way into Vespin you choose after
joining a workspace, and to record its pages, except the sign-in and
invitation pages; recordings mask what you type into fields. On those pages
it keeps only the page's address without its query, so never which
invitation, workspace, or email address it was. Before anything leaves your
browser, the site removes sign-in codes, tokens, and similar values from every
address. It collects nothing else, regardless of our PostHog project's
settings: no errors, console output, network requests, timings, heatmaps,
surveys, chat widgets, or feature flags. When you finish signing in, the site
links your visits to your account's id, name, and email.

Your browser sends this data to a path on vespin.dev, which passes it on to
PostHog without the site's cookies. PostHog receives your IP address and user
agent; our project is set to discard IP addresses. Vespin in a browser
(vespin.dev/app) records and reports as the Mac app does, and sends Sentry
reports directly from your browser.

## 10\. Third-party services

The Service connects to third-party services you choose, including GitHub,
your model providers, and any integrations you connect. We are not responsible
for the privacy practices of these third parties, and we encourage you to
review their privacy policies.

## 11\. Children's privacy

The Service is not intended for individuals under the age of 18. We do not
knowingly collect personal information from children. If we learn we have
collected data from a child under 18, we will delete it promptly.

## 12\. California privacy rights (CCPA/CPRA)

If you are a California resident, you have additional rights under the
California Consumer Privacy Act (CCPA) and the California Privacy Rights Act
(CPRA):

- **Right to know:** you may request details about the categories and specific
  pieces of personal information we have collected about you.
- **Right to delete:** you may request deletion of your personal information,
  subject to certain exceptions.
- **Right to correct:** you may request correction of inaccurate personal
  information.
- **Right to opt out of sale or sharing:** we do not sell or share your
  personal information as defined under the CCPA/CPRA.
- **Right to non-discrimination:** we will not discriminate against you for
  exercising any of these rights.

To exercise these rights, contact us at founders@vespin.dev. We will
verify your identity before processing your request.

## 13\. International data transfers

Your information may be transferred to and processed in countries other than
your own, including the United States. We rely on Standard Contractual Clauses
(SCCs) and other legally recognized transfer mechanisms to ensure your data is
protected when transferred internationally. Our service providers are
contractually obligated to protect your information in accordance with this
policy.

## 14\. Google user data

Vespin's use of information received from Google APIs adheres to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements. We use what Google returns when you
sign in with it, your name, email address, and profile picture, only to
identify your account. What Gmail, Google Calendar, and Google Drive answer an
agent, where you connect them, is used only for the work you or your
automations ask that agent to do: it goes to the model that agent runs on and
into the agent's transcript, which is kept as every transcript is. Agents can
read and label mail and write drafts but never send mail. In Google Calendar
they can list your calendars, read events and availability, and create,
update, or delete events and answer invitations, only when you or your
automations ask them to.

We don't transfer this data to anyone except as needed to provide the
features you use (the AI provider that runs your agent, and the
infrastructure providers listed in this policy), to comply with the law, or
as part of a merger, acquisition, or sale of assets with notice to you. We
don't sell it, use it for advertising, or use it to train or improve any AI or
machine-learning model, ours or anyone's, and no person at Vespin reads it
unless you ask us to, for security, or where the law requires it.

You can stop our access at any time: disconnect the integration in Settings ›
Integrations, which deletes the access Vespin holds, or remove Vespin at
https://myaccount.google.com/permissions. Deleting a task deletes its
transcripts with what Google answered in them, and deleting your account
deletes all of it.

## 15\. Changes to this policy

We may update this Privacy Policy from time to time. We will notify you of
material changes by posting the new policy on this page and updating the
effective date. Your continued use of the Service after changes constitutes
acceptance of the updated policy.

## 16\. Governing law

This Privacy Policy is governed by and construed in accordance with the laws
of the State of Delaware, United States, without regard to its conflict of law
provisions.

## 17\. Contact us

If you have questions about this Privacy Policy, please contact us at
founders@vespin.dev.
