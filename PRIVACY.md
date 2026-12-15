# Privacy

Effective date: December 11, 2026

## 1\. Introduction

Stage Inc., a Delaware corporation ("we," "us," or "our"), operates the
vespin.dev website, the Vespin Mac, web, and iOS apps, and the hosted service
behind them (collectively, the "Service"). Vespin is an inbox for all your
coding agents. This Privacy Policy explains how we collect, use, disclose, and
safeguard your information when you use the Service.

By using the Service, you agree to the collection and use of information in
accordance with this policy.

## 2\. Information we collect

### Account information

When you sign in with Google or GitHub, we collect your name, email address,
profile picture, and the IP address and device of each session. Signing in with
GitHub authorizes the Vespin GitHub App, whose tokens we store encrypted.

### Workspace content

We store the content you and your agents create in a workspace: tasks,
descriptions and their history, comments, messages, inbox items, pages,
attachments, and saved memories. Members of a workspace can see its content,
except tasks on repositories their GitHub access doesn't reach and other
members' private agents. Your unsent replies to agents and inbox items, with
the pictures and files attached to them, are stored so they follow you to your
other devices; only you can see them, and they are deleted once sent, cleared,
or discarded. Video and audio attached to a draft stay on the device that
added them. Content is not end-to-end encrypted, and our operators can read
it.

### Agent conversations

For each agent, we store its transcript: your messages and attachments, the
agent's replies, its tool calls and their results, and the agent's own
session record so it can resume. Tool results can include repository files,
command output, web pages, screenshots, and answers from your integrations.

### Voice calls

When you talk to an agent by voice, your audio goes to OpenAI on your own API
key and is never stored. We keep a text transcript of the call in the agent's
conversation and the call's length.

When you send a message that links to another Vespin chat or thread message,
we copy that message's author, time, words, and the name of its chat or thread
when it is sent, and anyone who can read your message sees that copy, unless
you chose Only show link.

### Repository and GitHub data

Through your workspace's GitHub App installation, agents read and write the
repositories it grants, working on checkouts in cloud sandboxes or on your own
machines. If an agent adds screenshots to a pull request, they become
repository content on GitHub, visible to anyone who can read the repository,
and stay in its history after they are deleted in Vespin.

### Credentials and environment variables

API keys, tokens, plan sign-ins, and workspace environment variables you save
are encrypted with AES-256-GCM and never included in logs, analytics, error
reports, or recordings. We send a key to its provider to check it, and to the
sandbox or machine that runs your agent, where the agent and its commands can
read it.

### Integrations

If you connect an integration (such as Linear, Slack, Gmail, or your own MCP
server), we store its token encrypted, and your agents can read and act on
whatever that grant allows without asking you first. What the integration
returns goes to the agent's model and transcript. When you hover a link to
something an integration you connected can read, such as a Linear issue or a
Notion page, we read a short preview with your own connection and show it
only to you, without storing it; hovering an X post or a YouTube video asks
that site's public embed service about the link. If your workspace adds
Vespin's Slack bot, agents can read and post in the channels it is in,
private ones included, and what they read lands in transcripts that every
member who can open the task can read. Your replies and attachments in a
thread mirrored to Slack are posted there for that channel's readers, and a
Page of the workspace that a Manager's mirrored reply links is attached
there as an `.html` file and linked so that anyone holding the link can open
it without signing in, until the Page is deleted. An agent can also post a picture or
recording that an agent of the workspace showed, burned with its steps, to a
Slack channel the bot is in, for that channel's readers. If your workspace
installs Vespin's Linear app, we use its grant once to read the Linear
workspace's name and keep no token; the issues and comments its automations
trigger on, with the name of whoever caused them, reach the agents those
automations start.

### Your Mac and your own machines

If you allow it, agents can run commands and use apps on your Mac. **Command
output and screenshots of an allowed app's window are sent to the agent's
model and stored in its transcript, unredacted**; recordings of an app are
stored in the transcript only. Agents running on your own
machines use that machine's existing logins, including its GitHub sign-in, and
act with everything that sign-in can reach. A machine that runs agents in VMs
tells Vespin the names of its VMs and whether each is running, and Vespin
answers which of them to remove.

### Usage data and session replays

The apps send counts of the features you use, under your account, never
including what you type, titles, file paths, or prompts. Session replays
record app UI and navigation to help us diagnose bugs. Text you type, secrets,
and your workspace content (tasks, messages, transcripts, code, terminal
output, and connected tool data) are masked before a recording leaves your
device. Mac and web replays go to PostHog under your account's id, name, and
email; iOS replays go to Sentry under your account's id. Turning off Settings ›
Account › "Share usage data" stops both on that device.

### Error and performance data

The apps and the Service send error reports, crash reports, and performance
traces to Sentry. These may include error messages, stack traces, device
details, and your IP address, and name your account by its id only.

### Feedback and setup answers

If you send feedback or answer the optional setup questions, we keep what you
write. Setup answers are shared with our team without your name or email.

### Notifications

If you turn on notifications, your system or phone shows the agent's or task's
name and the question asked, and keeps them under its own settings. Push
notifications to the iOS app go through Apple, which receives your device's
push token and each notification's text, which can include Inbox messages,
and, if you allow Live Activities, your running agents' titles.

### Information stored on your devices

To open quickly and work offline, the apps keep a local copy of your recent
workspace data on your device, deleted when you sign out. On iPhone it is
protected by Data Protection; on a Mac, by your account's file permissions
and, where you turn it on, FileVault. The iOS app adds tasks and threads to
your device's Spotlight index, which stays on the device, and offers the item
you're viewing to your other Apple devices through Handoff. TestFlight builds
of the iOS app ask vespin.dev for newer app code when they open, sending the
build's version, its update channel, the update it runs, and a random install
identifier the service does not keep, but no account identifier.

## 3\. Legal basis for processing

We process your personal information on the following legal bases, as
applicable under the EU General Data Protection Regulation (GDPR) and similar
laws:

- **Contractual necessity:** to provide the Service and run your agents.
- **Legitimate interest:** for security, error monitoring, abuse prevention,
  and improving the Service, where not overridden by your rights.
- **Consent:** such as connecting an integration, letting agents use your Mac,
  or sharing usage data. You may withdraw consent at any time.
- **Legal obligation:** to comply with applicable laws.

## 4\. How we use your information

- Provide, operate, and maintain the Service, and run your agents
- Authenticate you and manage your account and workspaces
- Send invitations, onboarding emails, and product updates, which you can
  unsubscribe from at any time
- Analyze usage to improve the Service
- Detect and address technical issues and security threats
- Comply with legal obligations

A maintainer may sign in as your account only while you have granted support
access in Settings, which lasts seven days and which you can revoke at any time.

We do not use your code or conversations to train AI models.

## 5\. Data sharing and disclosure

We do not sell your personal information or use it for advertising. We share
data with:

- **AI providers:** Anthropic, OpenAI, Google, and Cursor run your agents on
  the keys or plans you saved. We use our own Anthropic key to generate titles.
- **GitHub:** to check out repositories, push branches, and open pull requests.
- **Apple:** to deliver push notifications to the iOS app.
- **Infrastructure providers:** Vercel (hosting, sandboxes, storage), Sail
  and Instabox (sandboxes, for a workspace that runs its cloud agents on
  them), Neon (database), PostHog (usage data and Mac and web session replays), Sentry
  (error monitoring and iOS session replays), Resend (email), Metronome and
  Stripe (billing), and Slack.
- **Integrations you connect:** they receive what your agents send them.
- **Workspace members:** content in a workspace is visible to its members.
- **Legal requirements:** where required by law, regulation, or legal process.

## 6\. Data storage and security

Your data is stored with the infrastructure providers listed above. We
use TLS in transit and encrypt saved credentials at rest. No method of storage
or transmission is completely secure; we will notify affected users and
authorities of a breach as required by law.

## 7\. Data retention

We retain your data while your account is active. Deleting a task, agent, or
conversation deletes its content at once, and its attachments are purged from
storage shortly after. Sandboxes and drives are deleted shortly after an agent
is archived, or after 7 days of inactivity; if a cleanup fails, a copy may
remain. Where a sandbox provider keeps snapshots, an agent's sandbox put away
after a turn is kept as a snapshot of its disk until it expires, the agent's
next put-away replaces it, or the agent's sandbox is deleted. A drive still
holding an agent's checkout is kept until that checkout is moved onto its
sandbox's disk and snapshotted, or the agent or its workspace is deleted.

When you delete your account, we delete your account data and your personal
workspaces and their content, and ask GitHub, Google, and your integrations to
revoke our access; if a provider can't be reached, you can revoke it there.
Content you added to shared workspaces stays with the workspace without your
name. We ask PostHog and Resend to erase your data; Sentry reports expire
under Sentry's retention.

## 8\. Your rights and choices

Depending on your jurisdiction, you may have the right to access, correct,
delete, or export your data, to object to or restrict its processing, and to
withdraw consent. Contact founders@vespin.dev, or act directly in the app:
turn off "Share usage data", disconnect integrations, revoke Mac access in
Settings › This Mac, or delete your account in Settings › Account.

## 9\. Cookies and tracking

The web app uses a session cookie to keep you signed in. vespin.dev uses
PostHog, through our own domain, to count page views and clicks and to record
sessions with typed input masked, and links them to your account once you sign
in. Our PostHog project discards IP addresses.

## 10\. Third-party services

The Service connects to third-party services you choose, including GitHub,
your model providers, and your integrations. Their privacy practices are
governed by their own policies.

## 11\. Children's privacy

The Service is not intended for individuals under 18. If we learn we have
collected data from a child under 18, we will delete it promptly.

## 12\. California privacy rights (CCPA/CPRA)

California residents have the right to know, delete, and correct their
personal information, and to non-discrimination for exercising these rights.
We do not sell or share personal information as defined under the CCPA/CPRA.
To exercise these rights, contact founders@vespin.dev; we will verify your
identity first.

## 13\. International data transfers

Your information may be processed in the United States and other countries.
We rely on Standard Contractual Clauses and other lawful transfer mechanisms.

## 14\. Google user data

Vespin's use of information received from Google APIs adheres to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements. We use your Google sign-in only to
identify your account. Data from Gmail, Google Calendar, and Google Drive is
used only for the work you or your automations ask an agent to do. Agents can
read and label mail and write drafts, but never send mail, and can read,
create, change, and delete Calendar events and answer invitations.

We don't transfer Google data except to provide the features you use, to
comply with the law, or in a merger or acquisition with notice to you. We
don't sell it, use it for advertising, or use it to train any AI model, and no
person at Vespin reads it unless you ask, for security, or where the law
requires. Disconnecting a Google account deletes its data from your agents'
transcripts; you can also remove Vespin at
https://myaccount.google.com/permissions.

## 15\. Changes to this policy

We may update this policy from time to time. We will post material changes
here and update the effective date.

## 16\. Governing law

This policy is governed by the laws of the State of Delaware, United States.

## 17\. Contact us

Questions about this policy: founders@vespin.dev.
