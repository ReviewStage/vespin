/**
 * kinds.ts -- the act kinds the window's act port answers, by domain, and the handshake that opens the port.
 *
 * Kept free of every import, oRPC and every schema among them, so `acts.ts`
 * can spell these kinds in `ACT_KIND` without resolving the contract behind
 * them, and so the lint rule `vespin/no-follow-outside-host-read` can
 * load this file as it stands to read `PORT_ACT_USE`: that is why each
 * kind's use is declared here rather than on its procedure, and why a
 * declared act (`declared-act.ts`) reads its kind and use from here by its
 * name rather than restating them. A kind here is the key of its procedure
 * in `actContract`, so the panel's act door calls a kind by its own name.
 */

/** The account's asks: a sign-in begun, begun again, or canceled, a sign-out, the account deleted, and its grant of support access. */
export const ACCOUNT_ACT_KIND = {
  ACCOUNT_BEGIN_SIGN_IN: "account.beginSignIn",
  ACCOUNT_SIGN_IN_AGAIN: "account.signInAgain",
  ACCOUNT_CANCEL_SIGN_IN: "account.cancelSignIn",
  ACCOUNT_SIGN_OUT: "account.signOut",
  ACCOUNT_DELETE: "account.delete",
  ACCOUNT_SUPPORT_ACCESS: "account.supportAccess",
  /** Where the iOS app's image loader reads a picture: the service's address and the account's header, answered only to screens in the host's own process. */
  ACCOUNT_PICTURE_SOURCE: "account.pictureSource",
  /** Where the iOS app's image loader reads every picture of the account's: the service's origin and the account's header, answered only to screens in the host's own process. */
  ACCOUNT_PICTURE_HEADER: "account.pictureHeader",
} as const;

/**
 * The account's own asks from Settings and a dictating box: its provider keys
 * and a dictated clip's words.
 */
export const ACCOUNT_ASK_ACT_KIND = {
  /**
   * Settings › API keys: the account's own provider keys held as hints and
   * statuses, one saved, one removed. The save's payload is the one place a
   * key crosses from the renderer, once, on its way to the service; no
   * answer carries one back, and nothing on the way keeps it. The hold's
   * stream carries nothing: what it holds reaches the panel on app state
   * (`LIVE_READ.PROVIDER_KEYS`), and each write's own answer is laid there too.
   */
  PROVIDER_KEYS_FOLLOW: "providerKeys.follow",
  /** The account's held provider keys, which the panel reads on app state, asked again at once, as Try again asks. */
  PROVIDER_KEYS_RETRY: "providerKeys.retry",
  PROVIDER_KEYS_SAVE: "providerKeys.save",
  PROVIDER_KEYS_REMOVE: "providerKeys.remove",
  /** A connected plan's default for the account's coding agents turned on or off, from beside its row in Settings. */
  PROVIDER_KEYS_FOR_AGENTS: "providerKeys.forAgents",
  /** One of a ChatGPT plan's rate-limit reset credits spent from Settings or a limit notice's Use reset, under the press's key. */
  PROVIDER_KEYS_USE_RESET_CREDIT: "providerKeys.useResetCredit",
  /** A plan's usage checked again now, from its ⋯'s Refresh usage in Settings. */
  PROVIDER_KEYS_REFRESH_USAGE: "providerKeys.refreshUsage",
  /** One of the account's subscriptions named, or its name cleared, from its row in Settings. */
  SUBSCRIPTION_RENAME: "providerKeys.rename",
  /** The account's subscriptions of a kind put in a new order, as their list in Settings was dragged. */
  SUBSCRIPTIONS_REORDER: "providerKeys.reorder",
  /**
   * Settings › Agents › Codex › Connect: Codex's device-code login, run by
   * the service, begun, waited on while the host asks after it on its
   * interval, and withdrawn. Nothing crosses from the renderer but the
   * login's id and interval; the answers carry the code
   * the developer enters at the verification page, and once connected the
   * keys as the service then holds them, never a token.
   */
  CHATGPT_DEVICE_START: "chatGpt.device.start",
  CHATGPT_DEVICE_WAIT: "chatGpt.device.wait",
  CHATGPT_DEVICE_CANCEL: "chatGpt.device.cancel",
  /**
   * Settings › Agents › Gemini › Connect: a Google AI plan's login through
   * `agy`'s own login, run by the service in a sandbox of the account's,
   * begun, waited on while the host asks after it on its interval until it
   * moves on, handed the code Google showed, and withdrawn. The answers
   * carry the address to sign in at and, once connected, the keys as the
   * service then holds them, never a token; the code crosses once, to `agy`.
   */
  GEMINI_PLAN_START: "gemini.plan.start",
  GEMINI_PLAN_WAIT: "gemini.plan.wait",
  GEMINI_PLAN_CODE: "gemini.plan.code",
  GEMINI_PLAN_CANCEL: "gemini.plan.cancel",
  /**
   * Settings › Integrations › GitHub: the member's own classic GitHub
   * personal access token held for the window while it holds the stream
   * open, asked again at once, saved, and removed. The hold's stream carries
   * nothing: its login, hint, and status reach the panel on app state
   * (`LIVE_READ.GITHUB_TOKEN`), where a save's and a removal's own answer
   * is laid too. The save's payload carries the token from the renderer
   * once, on its way to the service; no answer carries one back, and
   * nothing on the way keeps it.
   */
  GITHUB_TOKEN_FOLLOW: "githubToken.follow",
  GITHUB_TOKEN_RETRY: "githubToken.retry",
  GITHUB_TOKEN_SAVE: "githubToken.save",
  GITHUB_TOKEN_REMOVE: "githubToken.remove",
  /**
   * Settings › Agents › Always allowed: the shell commands the account
   * always allows its coding agents to run unasked, by their first words,
   * held for the window while it holds the stream open, asked again at
   * once, and one added by hand or removed. The hold's stream carries
   * nothing: the list reaches the panel on app state
   * (`LIVE_READ.ALLOWED_COMMANDS`), where each write's own answer is laid
   * too.
   */
  ALLOWED_COMMANDS_FOLLOW: "allowedCommands.follow",
  ALLOWED_COMMANDS_RETRY: "allowedCommands.retry",
  ALLOWED_COMMANDS_WRITE: "allowedCommands.write",
  /**
   * Settings › Memory: the facts and conventions the coding agents kept in
   * the workspace Settings shows, shared by its members, held for the
   * window while it holds the stream open, and one forgotten for good. The
   * hold's stream carries nothing: what it holds reaches the panel on app
   * state (`LIVE_READ.MEMORIES`), and a forget is drawn there the moment it
   * is asked, answering the memories as the service then keeps them. A
   * save keeps one in the reader's own words, or corrects one in place
   * where it names the memory it replaces, drawn there at once too.
   */
  MEMORIES_FOLLOW: "memories.follow",
  /** A workspace's held memories, which the panel reads on app state, asked again at once, as Try again asks. */
  MEMORIES_RETRY: "memories.retry",
  MEMORIES_FORGET: "memories.forget",
  MEMORIES_SAVE: "memories.save",
  /**
   * Settings › Preferences › Notifications: the sounds the account keeps of
   * its own, one's clip read so the window's player can play it, one added
   * under a name from a file picked there, renamed, or removed, and which
   * of them one of its two sounds plays. An add's payload is the clip as a
   * `data:` URL and the name given, never its file's name; nothing on the
   * way keeps it, and a read's bytes reach the window that asked alone,
   * never app state.
   */
  SOUND_READ: "sound.read",
  SOUND_ADD: "sound.add",
  SOUND_RENAME: "sound.rename",
  SOUND_REMOVE: "sound.remove",
  SOUND_CHOOSE: "sound.choose",
  /**
   * The account's view choices (a sort, a filter, a fold): held for the
   * window while it holds the stream open and a while after, read again at
   * once as Try again asks, and one kept or forgotten, drawn over them the
   * moment it is asked. What it holds reaches the panel on app state
   * (`LIVE_READ.VIEW_CHOICES`).
   */
  VIEW_CHOICES_FOLLOW: "viewChoices.follow",
  VIEW_CHOICES_RETRY: "viewChoices.retry",
  VIEW_CHOICE_WRITE: "viewChoices.write",
  /**
   * A clip dictated into a message box, carried once from the panel that
   * recorded it to the service and answered with its words. Nothing on the
   * way keeps it.
   */
  DICTATION_TRANSCRIBE: "dictation.transcribe",
  /**
   * A voice call into an agent opened from the panel that carries its audio:
   * the panel's SDP offer out, the call's id and GPT-Live's SDP answer back.
   * Nothing on the way keeps either.
   */
  VOICE_OPEN: "voice.open",
  /**
   * The member used this window just now: a key, a press, or a move of the
   * pointer, told at most once every `PRESENCE.BEAT_EVERY_MS`, which the
   * service stamps so their phone holds its pushes (`presence-wire.ts`).
   * Carries nothing.
   */
  ACCOUNT_ACTIVE: "account.active",
  /**
   * The phone the iOS app runs on, as it registers itself for pushes once
   * iOS lets it notify, unregisters before a sign-out, and reads and sets
   * its "Notify me" in Settings: its APNs token and gateway pass through to
   * the service and are kept nowhere on the way.
   */
  PUSH_DEVICE_REGISTER: "pushDevice.register",
  PUSH_DEVICE_UNREGISTER: "pushDevice.unregister",
  PUSH_DEVICE_STATUS: "pushDevice.status",
  PUSH_DEVICE_NOTIFY: "pushDevice.notify",
  /**
   * The tokens of the phone's Live Activity of its member's running agents,
   * as ActivityKit hands them to the app, and the activity's end on the
   * phone: each passes through to the service beside the phone's APNs token
   * and gateway, and is kept nowhere on the way.
   */
  LIVE_ACTIVITY_START_TOKEN: "liveActivity.startToken",
  LIVE_ACTIVITY_TOKEN: "liveActivity.token",
  LIVE_ACTIVITY_ENDED: "liveActivity.ended",
} as const;

/** The Automations pages' asks: the account's automations made, changed, deleted, and run now, and a workspace's automations, its runs, or one's runs held and read again. */
export const AUTOMATION_ACT_KIND = {
  AUTOMATIONS_CREATE: "automations.create",
  AUTOMATIONS_CHANGE: "automations.change",
  AUTOMATIONS_DELETE: "automations.delete",
  AUTOMATIONS_RUN: "automations.run",
  /** A webhook's secret minted again by the host and answered to this window alone, once, to show. */
  AUTOMATIONS_NEW_WEBHOOK_SECRET: "automations.newWebhookSecret",
  /** A workspace's automations, its runs, or one's runs held for the window while it holds the stream open; what they hold reaches it on app state. */
  AUTOMATIONS_FOLLOW: "automations.follow",
  /** A held list or history read again at once, as Try again asks. */
  AUTOMATIONS_RETRY: "automations.retry",
} as const;

/**
 * A task's coding agents, the core of what the Tasks tab asks of them: the
 * models, the default, the lists, an agent started, read, messaged, changed,
 * and shown, an agent's page, and what an agent published: its pull request,
 * its changes, and its Pull request tab's overview.
 */
export const AGENT_ACT_KIND = {
  /**
   * A task's coding agents, asked of the service: the models one may run
   * on, the account's default among them written, the task's
   * agents with their status, one started under the press's own key, one's
   * transcript past a cursor (held open by the service while the agent
   * runs), one sent a message naming how it reaches a turn under way, one
   * given another model and effort for its next step, one renamed, one stopped, one
   * archived (a turn it still runs stopped first) or brought back, one deleted
   * for good (stopped first the same way). The
   * window holds what it draws; nothing here does.
   */
  /**
   * The models a coding agent may run on as the account is offered them,
   * and its devices, held for the window while it holds the stream open and
   * a while after among those let go lately, asked again as a window comes
   * forward and as the provider keys move: what
   * it holds reaches the panel on app state (`LIVE_READ.MODELS`), so the
   * stream carries nothing.
   */
  AGENTS_MODELS_FOLLOW: "agents.modelsFollow",
  /** The held models asked again at once, as Try again asks. */
  AGENTS_MODELS_RETRY: "agents.modelsRetry",
  /** The default drawn over the account's preferences at once and written; the panel draws it from app state (`LIVE_READ.ACCOUNT_PREFERENCES`). */
  AGENTS_DEFAULT_WRITE: "agents.defaultWrite",
  /** One agent's default machine set on the service, where its terminal commands and computer use go when a call names none; answers its tools as they then stand, which the host lays on their slice (`LIVE_READ.WORKSPACE_TOOLS`), or why it is unchanged. */
  AGENTS_SET_DEFAULT_MACHINE: "agents.setDefaultMachine",
  /** Whose API key chapters run on, drawn over the account's preferences at once and written; the panel draws it from app state (`LIVE_READ.ACCOUNT_PREFERENCES`). */
  AGENTS_CHAPTERS_PROVIDER_WRITE: "agents.chaptersProviderWrite",
  /** The account's preferences row, which the host holds for the session and the panel reads on app state, read again at once, as Try again asks. */
  AGENTS_PREFERENCES_RETRY: "agents.preferencesRetry",
  /**
   * The account's hosts as Settings › Hosts reads and changes them: held
   * for the window while it holds the stream open and a while after, read
   * again at once as Try again asks, the beats of the account's devices
   * held, and one removed; and a box's pairing, by the code its link named,
   * read, approved, or denied. The hold's stream carries nothing: what it
   * holds reaches the panel on app state (`LIVE_READ.HOSTS`), where a
   * removal is drawn gone the moment it is asked.
   */
  HOSTS_FOLLOW: "hosts.follow",
  HOSTS_RETRY: "hosts.retry",
  /**
   * When the account's own devices last beat, held for the window while it
   * holds the stream open and a while after among those let go lately, asked
   * again every `MAC_PRESENCE.POLL_MS` while held: what it holds reaches the
   * panel on app state (`LIVE_READ.DEVICE_PRESENCE`), so the stream carries
   * nothing.
   */
  HOSTS_PRESENCE_FOLLOW: "hosts.presenceFollow",
  /** The beats a window holds asked again now, as the window comes back online. */
  HOSTS_PRESENCE_REFRESH: "hosts.presenceRefresh",
  HOSTS_REMOVE: "hosts.remove",
  /**
   * The account's machines as Settings › Machines reads and changes them,
   * each with its own settings for agents' commands and apps: held for the
   * window while it holds the stream open and a while after, read again at
   * once as Try again asks, one changed, and one removed. The hold's stream
   * carries nothing: what it holds reaches the panel on app state
   * (`LIVE_READ.MACHINES`), where a change is drawn over its machine, and a
   * removal drawn gone, the moment it is asked.
   */
  MACHINES_FOLLOW: "machines.follow",
  MACHINES_RETRY: "machines.retry",
  MACHINES_CHANGE: "machines.change",
  MACHINES_REMOVE: "machines.remove",
  /**
   * The asks the account's machines hold for its answer: held for the
   * window while it holds the stream open and a while after, read again at
   * once as Try again asks, and one answered from this device. What it
   * holds reaches the panel on app state (`LIVE_READ.MACHINE_ASKS`).
   */
  MACHINE_ASKS_FOLLOW: "machineAsks.follow",
  MACHINE_ASKS_RETRY: "machineAsks.retry",
  MACHINE_ASK_ANSWER: "machineAsks.answer",
  /** Run agents on this Mac turned on or off, from This Mac's row in Settings › Hosts; only the desktop answers it. */
  HOSTS_THIS_MAC_SET: "hosts.thisMacSet",
  HOSTS_PAIRING_READ: "hosts.pairingRead",
  /** The apps the account's own machines always allow agents to use, each machine's by its name, which an agent's `@` offers where it is typed off the agent's Mac; asked of the service on every host. */
  HOSTS_ALLOWED_APPS: "hosts.allowedApps",
  /** One app's icon as one of the account's own Macs drew it, by its bundle id, which a chip naming the app draws where it is drawn off that Mac; asked of the service on every host. */
  HOSTS_APP_ICON: "hosts.appIcon",
  HOSTS_PAIRING_APPROVE: "hosts.pairingApprove",
  HOSTS_PAIRING_DENY: "hosts.pairingDeny",
  AGENTS_LIST: "agents.list",
  /** One workspace's agents, newest started first: what an automation's Same agent is chosen from, and what an `@` list finds for its words, archived ones among them. */
  AGENTS_WORKSPACE_LIST: "agents.workspaceList",
  AGENTS_START: "agents.start",
  /** A Manager made in a workspace: an agent of kind `manager` on no task, which the New Manager dialog makes. */
  AGENTS_CREATE_MANAGER: "agents.createManager",
  AGENTS_MESSAGES: "agents.messages",
  /**
   * One agent's transcript, or one of its workers', held followed while the
   * window holds the stream open, and kept a while after among those let go
   * lately, following no longer: what it holds reaches the panel on app
   * state (`LIVE_READ.TRANSCRIPT`), so the stream carries nothing.
   */
  AGENTS_TRANSCRIPT: "agents.transcript",
  /** A held transcript, which the panel reads on app state, read again at once, as Try again asks. */
  AGENTS_TRANSCRIPT_RETRY: "agents.transcriptRetry",
  /** One part of a message of a transcript, whole: what its followed page carried cut, fetched as the window opens it. */
  AGENTS_PART: "agents.part",
  /** The page of a held transcript below the oldest message it holds, as its newest or last older page named it, laid before them on app state: whether it landed, or why it was not read. */
  AGENTS_TRANSCRIPT_OLDER: "agents.transcriptOlder",
  /**
   * One Manager's chat, its newest page held followed while the window holds
   * the stream open, and paused a while after among those let go lately:
   * what it holds reaches the panel on app state (`LIVE_READ.MANAGER_CHAT`),
   * so the stream carries nothing.
   */
  AGENTS_MANAGER_CHAT_FOLLOW: "agents.managerChatFollow",
  /** A held Manager's chat, which the panel reads on app state, read again at once, as Try again asks. */
  AGENTS_MANAGER_CHAT_RETRY: "agents.managerChatRetry",
  /**
   * The Manager chat threads the account is in, across every Manager it
   * reaches, their newest page held followed while a window holds the stream
   * open, under the account signed in: what it holds reaches the panel on
   * app state (`LIVE_READ.MANAGER_THREADS`), so the stream carries nothing.
   */
  AGENTS_MANAGER_THREADS_FOLLOW: "agents.managerThreadsFollow",
  /** The held Manager chat threads, which the panel reads on app state, read again at once, as Try again asks. */
  AGENTS_MANAGER_THREADS_RETRY: "agents.managerThreadsRetry",
  /** The page of a held Manager's chat older than the oldest message it holds, as the held chat names it, laid past them on app state: whether it landed, or why it was not read. */
  AGENTS_MANAGER_CHAT_OLDER: "agents.managerChatOlder",
  AGENTS_MESSAGE: "agents.message",
  /** A person's message to a Manager's chat, written to the chat beside the line the Manager reads it as: the agent and the message's id, or why it was not sent. */
  AGENTS_CHAT_SEND: "agents.chat.send",
  /** A member's 👍 or 👎 given a message of a Manager's chat, or taken off it, which the panel draws at once and the chat's next read carries: whether it changed what stood, or why it was not taken. */
  AGENTS_CHAT_REACT: "agents.chatReact",
  /** A member's edit of their own message of a Manager's chat, its words changed in place and the Manager told, which the panel draws at once and the chat's next read carries: whether the words changed, or why it was not taken. */
  AGENTS_CHAT_EDIT: "agents.chatEdit",
  AGENTS_CHOOSE: "agents.choose",
  AGENTS_RENAME: "agents.rename",
  AGENTS_SERVERS: "agents.servers",
  /** One agent's permission mode changed, which reaches it from its next turn (`agent-approval-wire.ts`). */
  AGENTS_PERMISSION_MODE: "agents.permissionMode",
  /** A Manager's face changed, which every place it is drawn then draws (`manager-face.ts`). */
  AGENTS_FACE: "agents.face",
  /** A Manager's followers read of the service as its Settings › People shows them, held nowhere here; answers them, its owner first, or why there is no answer. */
  AGENTS_FOLLOWERS: "agents.followers",
  /** The account follows a Manager on the service, its machines off, or stops, which its owner may not; answers its followers as they then stand, or why they are unchanged. */
  AGENTS_FOLLOW: "agents.follow",
  AGENTS_UNFOLLOW: "agents.unfollow",
  /** The account's own switch on a Manager it follows, whether it may use the account's machines, set on the service; answers as a follow does. */
  AGENTS_SET_FOLLOWER_MACHINES: "agents.setFollowerMachines",
  /** Another member of the Manager's workspace added as a follower on the service, their machines off, or taken away, which its owner may not be; answers as a follow does. */
  AGENTS_ADD_FOLLOWER: "agents.addFollower",
  AGENTS_REMOVE_FOLLOWER: "agents.removeFollower",
  /** One tool call an agent holds answered: allowed, allowed for the agent, or denied with words (`agent-approval-wire.ts`). */
  AGENTS_ANSWER_APPROVAL: "agents.answerApproval",
  AGENTS_QUEUE: "agents.queue",
  AGENTS_STOP: "agents.stop",
  AGENTS_REWIND: "agents.rewind",
  /** One agent's harness started on a fresh session in the same agent, its transcript kept (`/clear`, `coder-host/clear.ts`). */
  AGENTS_CLEAR: "agents.clear",
  /** An agent's failed first launch booted again, from its Retry (`coder-host/boot.ts`). */
  AGENTS_BOOT: "agents.boot",
  /** An agent's chat said shown, at once and then every minute while it stays shown, which holds its sandbox and keeps it warm for the next message, or said hidden as it stops being, which lets go (`use-warm-agent.ts`). */
  AGENTS_WARM: "agents.warm",
  /** A message of the member's the service refused let go, from its Delete or its Edit, which took its words back into the box (`agent-queue-writes.ts`). */
  AGENTS_UNSEND: "agents.unsend",
  /** A person's message to a Manager's chat the service refused let go, from its Delete or its Edit, by the key it went under (`manager-chat-follow.ts`). */
  AGENTS_CHAT_UNSEND: "agents.chatUnsend",
  /** A button in an agent's reply as the transcript draws it, asked of the service as it is drawn (`reply-button-wire.ts`). */
  AGENTS_REPLY_BUTTON: "agents.replyButton",
  /** A suggestion in an agent's reply sent by the member from its draft, which the service runs once. */
  AGENTS_REPLY_BUTTON_PRESS: "agents.replyButtonPress",
  /** The ports listened on in an agent's cloud sandbox, asked of the service as the plug's menu stands open, on a host that forwards none. */
  AGENTS_PORTS: "agents.ports",
  /** The agent's port shared by public link now, asked of the service beside its ports. */
  AGENTS_PORT_SHARED: "agents.portShared",
  AGENTS_PORT_SHARE: "agents.portShare",
  AGENTS_PORT_UNSHARE: "agents.portUnshare",
  AGENTS_RUN_ACTION: "agents.runAction",
  AGENTS_RUN_ACTION_STOP: "agents.runActionStop",
  AGENTS_ARCHIVE: "agents.archive",
  AGENTS_PIN: "agents.pin",
  /** A look at a Manager's chat, which moves the reader's own read mark of it. */
  AGENTS_MARK_READ: "agents.markRead",
  /** The reader's own reminder on one thread of a Manager's chat set for an instant, or cleared. */
  AGENTS_REMIND_THREAD: "agents.remindThread",
  AGENTS_DELETE: "agents.delete",
  /**
   * Which agent's tab the panel shows, or none: what an agent's end leaves no
   * unseen dot for while the window is focused, and what clears that dot.
   */
  AGENTS_SHOWN: "agents.shown",
  /** An agent's unseen dot cleared by hand, without its page being shown: its row's Mark as read. */
  AGENTS_SEEN: "agents.seen",
  /** One agent as its own page reads it, by its id, read once where a press must know where the agent stands now, as the archive confirm asks whether a teammate's agent still works before it archives it; answered to the press, never on the document. */
  AGENTS_PAGE: "agents.page",
  /**
   * The run of an automation that started one agent, held followed while the
   * window holds the stream open, and a while after among those let go
   * lately: what it holds reaches the panel on app state
   * (`LIVE_READ.AGENT_ORIGINS`), so the stream carries nothing.
   */
  AGENTS_ORIGIN_FOLLOW: "agents.originFollow",
  /** A held agent's origin, which the panel reads on app state, read again at once, as Try again asks. */
  AGENTS_ORIGIN_RETRY: "agents.originRetry",
  /**
   * What one agent published, its branch and the pull request from it, held
   * for the window while it holds the stream open and a while after among
   * those let go lately, and asked again as a window comes forward, as the
   * agent ends, and as its listed pull request moves: what the agent's pull
   * request card draws. What it holds reaches the panel on app state
   * (`LIVE_READ.PULL_REQUEST_PUBLISHED`), so the stream carries nothing.
   */
  AGENTS_PULL_REQUEST_FOLLOW: "agents.pullRequestFollow",
  /** What one agent published, which the panel reads on app state, asked again at once, as Try again and a write's read-back ask. */
  AGENTS_PULL_REQUEST_RETRY: "agents.pullRequestRetry",
  /** The files one of an agent's turns changed, read on its machine between the checkouts its runner recorded, which the turn's Changes tab draws. */
  AGENTS_TURN_CHANGES: "agents.turnChanges",
  /**
   * Our own tools one agent is offered, held for the window while it holds
   * the stream open and a while after among those let go lately, asked again
   * as a window comes forward: what it holds reaches the panel on app state
   * (`LIVE_READ.WORKSPACE_TOOLS`), so the stream carries nothing.
   */
  AGENTS_WORKSPACE_TOOLS_FOLLOW: "agents.workspaceToolsFollow",
  /** One agent's held tools, which the panel reads on app state, asked again at once, as Try again asks. */
  AGENTS_WORKSPACE_TOOLS_RETRY: "agents.workspaceToolsRetry",
  /**
   * One agent as its own read answers it, held for the window while it
   * holds the stream open and a while after among those let go lately,
   * asked again as a window comes forward: what it holds reaches the window
   * on app state (`LIVE_READ.SHOWN_AGENTS`), so the stream carries nothing.
   */
  AGENTS_SHOWN_FOLLOW: "agents.shownFollow",
  /** One agent's own held read, asked again at once, as Try again asks. */
  AGENTS_SHOWN_RETRY: "agents.shownRetry",
  /** One image a picture in an agent's transcript names on GitHub, its bytes read by the service on the App's token. */
  AGENTS_GITHUB_IMAGE: "agents.githubImage",
} as const;

/**
 * A task's coding agents, what they need of the developer and what they
 * say in the workspace: the Inbox read past a cursor (held open by the
 * service while nothing changed), a task's or one agent's; one item
 * answered, closed, messaged on its thread, or marked read or unread, and
 * every item marked read; and an item's image and an agent's picture read
 * by the host under the account. The window holds what it draws; nothing
 * here does.
 */
export const AGENT_INBOX_ACT_KIND = {
  /**
   * A task's inbox, held followed while the window holds
   * the stream open, and a while after among those let go lately: what it
   * holds reaches the panel on app state (`LIVE_READ.HOLDER_INBOX`), so the
   * stream carries nothing.
   */
  AGENTS_INBOX_FOLLOW: "agents.inboxFollow",
  /** A held task's inbox, which the panel reads on app state, read again at once, as Try again asks. */
  AGENTS_INBOX_RETRY: "agents.inboxRetry",
  /** Every inbox item the account reaches, which the panel reads on app state, read again at once, as Try again asks. */
  AGENTS_INBOX_ITEMS_RETRY: "agents.inboxItemsRetry",
  AGENTS_INBOX_ANSWER: "agents.inboxAnswer",
  /** One open item closed without an answer against the revision the panel drew, under the panel's own key. */
  AGENTS_INBOX_CLOSE: "agents.inboxClose",
  /** The reader's own nod or close taken back by the key it went under, as its Undo asks. */
  AGENTS_INBOX_TAKE_BACK: "agents.inboxTakeBack",
  /** A message on one item's thread, open or settled, under the panel's own key; it never answers the item. */
  AGENTS_INBOX_MESSAGE: "agents.inboxMessage",
  /** A new thread with one agent, its subject and first message, under the panel's own key. */
  AGENTS_INBOX_START: "agents.inboxStart",
  /** One item marked read or unread for the account; it changes neither what the item asks nor whether it waits. */
  AGENTS_INBOX_READ_STATE: "agents.inboxReadState",
  /** One item's reminder set for the account for an instant, or canceled; it changes neither whether the item is read, what it asks, nor whether it waits. */
  AGENTS_INBOX_REMIND: "agents.inboxRemind",
  /** Where one item stands, its agent, task, and workspace, as a link by its id alone is opened; it reads, and changes nothing. */
  AGENTS_INBOX_ITEM_HOME: "agents.inboxItemHome",
  /** A page of the account's settled items older than its feed holds read into the host, past the cursor named, as All asks at its end; the items reach the panel on app state (`LIVE_READ.INBOX_OLDER`), the answer only the cursor after them. */
  AGENTS_INBOX_OLDER_PAGE: "agents.inboxOlderPage",
  /** The items the service's search finds by a place's words read into the host for that place, interrupting the place's search still out, or, with no words, the place's search let go; the items reach the panel on app state (`LIVE_READ.INBOX_FOUND`), the answer only once they are drawn. */
  AGENTS_INBOX_SEARCH: "agents.inboxSearch",
  /** Every item of the account's Inbox marked read, in one workspace or in all; the dots alone. */
  AGENTS_INBOX_READ_ALL: "agents.inboxReadAll",
  /** One image of an inbox item, fetched by the host under the account, so the window holds no bearer and no address. */
  AGENTS_INBOX_ATTACHMENT: "agents.inboxAttachment",
  AGENTS_PICTURE: "agents.picture",
  /** One picture a tool answered an agent, fetched by the host under the account straight into a file of the device, where the platform downloads to a file, so its bytes never reach the window's JavaScript. */
} as const;

/**
 * A Pull request tab's Chapters: a pull request's chapters, by its
 * repository and number, held followed as its workspace keeps them while
 * the tab holds them, which reach the panel on app state
 * (`LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS`), and read again as Try
 * again asks; and generated for its head on our own model key when the
 * developer presses Generate, the generation answered once it lands, which
 * may take minutes.
 */
export const CHAPTERS_ACT_KIND = {
  /** A pull request's chapters named by its repository and number rather than an agent, held followed as the agent's are (`LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS`), read again, and generated. */
  CHAPTERS_REPOSITORY_FOLLOW: "chapters.repositoryFollow",
  CHAPTERS_REPOSITORY_RETRY: "chapters.repositoryRetry",
  CHAPTERS_REPOSITORY_GENERATE: "chapters.repositoryGenerate",
} as const;

/**
 * The `vespin` command installed into this Mac's account, as Settings' MCP
 * page's Install command-line tool asks: the install script the
 * service serves, run in its `cli` mode. Main answers it itself
 * (`cli.ts`).
 */
export const CLI_ACT_KIND = {
  CLI_INSTALL: "cli.install",
} as const;

/**
 * Settings' Skills: the skills the account sees in a workspace held for the
 * window while it holds the stream open, a paste drafted into Create
 * skill's form, a skill created from it for the account or its workspace
 * or written over, a pasted GitHub source or skill text previewed and
 * installed as a released panel asks, and one removed. The hold's stream carries nothing:
 * what it holds reaches the panel on app state (`LIVE_READ.INSTALLED_SKILLS`),
 * and each write is drawn there as it is asked or answered.
 */
export const INSTALLED_SKILL_ACT_KIND = {
  INSTALLED_SKILLS_FOLLOW: "installedSkills.follow",
  /** A workspace's held skills, which the panel reads on app state, asked again at once, as Try again asks. */
  INSTALLED_SKILLS_RETRY: "installedSkills.retry",
  INSTALLED_SKILLS_READ: "installedSkills.read",
  INSTALLED_SKILLS_PREVIEW: "installedSkills.preview",
  INSTALLED_SKILLS_DRAFT: "installedSkills.draft",
  INSTALLED_SKILLS_CREATE: "installedSkills.create",
  INSTALLED_SKILLS_UPDATE: "installedSkills.update",
  INSTALLED_SKILLS_INSTALL: "installedSkills.install",
  INSTALLED_SKILLS_IMPORT: "installedSkills.import",
  INSTALLED_SKILLS_REMOVE: "installedSkills.remove",
} as const;

/**
 * Settings' integration rows: where every one of the account's integrations
 * stands, held, a browser sign-in to one begun and opened by the host, and
 * one connection ended. The window hears whether the browser was sent, never
 * the address it was sent to.
 */
export const INTEGRATION_ACT_KIND = {
  /**
   * Where every one of the account's integrations stands, held for the
   * window while it holds the stream open and a while after among those let
   * go lately, a sign-in pending settled by the host as it waits: what it
   * holds reaches the panel on app state (`LIVE_READ.INTEGRATIONS`), so the
   * stream carries nothing.
   */
  INTEGRATIONS_FOLLOW: "integrations.follow",
  /** The account's held integrations, which the panel reads on app state, read again at once, as Try again asks. */
  INTEGRATIONS_RETRY: "integrations.retry",
  INTEGRATIONS_CONNECT: "integrations.connect",
  INTEGRATIONS_CANCEL: "integrations.cancel",
  INTEGRATIONS_DISCONNECT: "integrations.disconnect",
  /**
   * The tools one account's server offers the account's agents, held for the
   * window while it holds the stream open and a while after among those let
   * go lately, asked again as a window comes forward: what it holds reaches
   * the panel on app state (`LIVE_READ.INTEGRATION_TOOLS`), so the stream
   * carries nothing.
   */
  INTEGRATIONS_TOOLS_FOLLOW: "integrations.toolsFollow",
  /** One server's held tools, which the panel reads on app state, asked again at once, as Try again asks. */
  INTEGRATIONS_TOOLS_RETRY: "integrations.toolsRetry",
  /** One account at a provider named as the developer calls it. */
  INTEGRATIONS_RENAME: "integrations.rename",
  /**
   * The outside MCP clients the account allowed, with the server's address,
   * held for the window while it holds the stream open: what they hold
   * reaches the panel on app state (`LIVE_READ.MCP_CLIENTS`), so the stream
   * carries nothing.
   */
  MCP_CLIENTS_FOLLOW: "mcpClients.follow",
  /** The held outside MCP clients read again at once, as Try again asks. */
  MCP_CLIENTS_RETRY: "mcpClients.retry",
  /** One outside MCP client revoked, answering the clients as they then stand, or that the revoke did not finish. */
  MCP_CLIENTS_REVOKE: "mcpClients.revoke",
} as const;

/** The settings writes: one setting, a page's settings reset, and one experiment turned on or off, each answering the settings as they then stand. */
export const SETTINGS_ACT_KIND = {
  SETTING_UPDATE: "setting.update",
  SETTINGS_RESET: "settings.reset",
  EXPERIMENT_SET: "experiment.set",
} as const;

/**
 * The panel's Tasks tab asking the host: the task list and the active
 * document read as the tab shows, one task made the active one, the open
 * task left, a task started on a repository, and a task renamed, given its
 * repository, pinned or unpinned, or deleted. The view arrives on the document rather than as
 * an answer. The one write of a task's document from here is the
 * developer's edit of a field, `TASKS_EDIT`, which answers whether it
 * saved, conflicted with what was written meanwhile, or failed. Beside them,
 * a page of GitHub's or the web's opened in the browser, the account's own
 * GitHub connected or disconnected. And
 * what one task holds, read as its tabs draw it: its
 * earlier work and conversation, its repository's files,
 * folders, skills, pull requests, and issues, a fenced block colored, its
 * pages, its description's history, pictures, and comments, and a task given its
 * status and priority.
 */
export const TASKS_ACT_KIND = {
  TASKS_REFRESH: "tasks.refresh",
  TASKS_SELECT: "tasks.select",
  TASKS_CLOSE: "tasks.close",
  TASKS_OFFLINE_REFUSED_CLEAR: "tasks.offlineRefusedClear",
  TASKS_START: "tasks.start",
  TASKS_DELETE: "tasks.delete",
  TASKS_RENAME: "tasks.rename",
  TASKS_PIN: "tasks.pin",
  /** The reader's own read mark of a task moved, kept on the account (`read-mark.ts`); answers whether the service took it. */
  TASKS_MARK_READ: "tasks.markRead",
  /** A repository pinned in the sidebar or unpinned, kept on the account; answers whether the service changed the pins. */
  TASKS_PIN_REPOSITORY: "tasks.pinRepository",
  /** One change to the sidebar's sections, kept on the account; answers whether the service took it. */
  TASKS_WRITE_SECTION: "tasks.writeSection",
  /**
   * The repositories the account reaches in one workspace, or in every one,
   * held for the window while it holds the stream open and a while after
   * among those let go lately: what it holds reaches the panel on app state
   * (`LIVE_READ.REPOSITORY_LISTS`), so the stream carries nothing.
   */
  TASKS_REPOSITORIES_FOLLOW: "tasks.repositoriesFollow",
  /** One workspace's held repositories, which the panel reads on app state, asked again at once, as Try again asks. */
  TASKS_REPOSITORIES_RETRY: "tasks.repositoriesRetry",
  /** A task given its repository on the service, or none; answers the repository as kept, or why it is unchanged. */
  TASKS_SET_REPOSITORY: "tasks.setRepository",
  /** A task moved on the service to another of the account's workspaces, its owner's alone; answers the workspace it now belongs to, or why it stands where it was. */
  TASKS_MOVE: "tasks.move",
  /** One block of a task added or taken away on the service; answers the task's blocks as they then stand, or why they are unchanged. */
  TASKS_BLOCK: "tasks.block",
  /** One task's parent set on the service, or cleared with null; answers the parent as it then stands, or why it is unchanged. */
  TASKS_SET_PARENT: "tasks.setParent",
  /** One relation of a task moved to another kind on the service, in one call; answers the task's relations as they then stand, or why they are unchanged. */
  TASKS_CHANGE_RELATION: "tasks.changeRelation",
  /** The account follows a task on the service, its machines off; answers the task's followers as they then stand, or why they are unchanged. */
  TASKS_FOLLOW: "tasks.follow",
  /** The account stops following a task on the service, which its assignee may not; answers as a follow does. */
  TASKS_UNFOLLOW: "tasks.unfollow",
  /** The account's own switch on a task it follows, whether the task's agents may use its machines, set on the service; answers as a follow does. */
  TASKS_SET_FOLLOWER_MACHINES: "tasks.setFollowerMachines",
  /** Another member of the task's workspace added as a follower on the service, their machines off; answers as a follow does. */
  TASKS_ADD_FOLLOWER: "tasks.addFollower",
  /** A follower of the task taken away on the service, which the assignee may not be; answers as a follow does. */
  TASKS_REMOVE_FOLLOWER: "tasks.removeFollower",
  /** The machines of a task's followers read of the service, as a follower's card lists them, held nowhere here; answers them, or why there is no answer. */
  TASKS_FOLLOWER_MACHINES: "tasks.followerMachines",
  /** The developer's edit of the open task's document, saved on the service; answers saved, a conflict with the text as it stands now, or why nothing was saved. */
  TASKS_EDIT: "tasks.edit",
  /** A page of GitHub's opened in the browser: a repository, or where our GitHub App is installed. No other address opens through it. */
  GITHUB_OPEN: "github.open",
  /** A web page opened in the default browser: a link a transcript's or an Inbox item's words hold, off GitHub. No address but an http or https one opens through it. */
  WEB_OPEN: "web.open",
  /** The page that connects the account's GitHub, asked of the service and opened in the browser; the connection arrives on the document once the panel comes forward again. */
  GITHUB_CONNECT: "github.connect",
  /** The admin dashboard, opened in the default browser on the service's own origin, an address the host names and never one a window hands in. The service's gate decides who reads it. */
  ADMIN_OPEN: "admin.open",
  /** One admin dashboard read, asked of the service under the account's session and answered to the window that asked as it came, or why there is none; never held in app state. The service's gate decides it. */
  ADMIN_READ: "admin.read",
  /** The admin dashboard's star set or taken back on one account, for the viewing admin alone; whether it landed. */
  ADMIN_FAVORITE: "admin.favorite",
  /** The account's GitHub disconnected on the service under the Mac's session; the connection arrives on the document at once. */
  GITHUB_DISCONNECT: "github.disconnect",
  /** A task given its status and priority on the service; answers whether it saved. */
  TASKS_SET_STANDING: "tasks.setStanding",
  /** A File tab's window of a file of the open task's repository, read from GitHub through the service and colored by main; answered to the tab, never on the document. */
  TASKS_FILE: "tasks.file",
  /** A File tab's tree listing one folder of the open task's repository, read from GitHub through the service; answered to the tree, never on the document. */
  TASKS_TREE: "tasks.tree",
  /** What a web page a plain link names says of itself, for the card the link hangs: fetched as the card shows, and kept by the window alone. */
  TASKS_LINK_PREVIEW: "tasks.linkPreview",
  /** The skills a developer may choose of a task's repository, read from GitHub through the service; answered to the asker, never on the document. */
  TASKS_SKILLS: "tasks.skills",
  /**
   * What GitHub holds of the pull request or issue a link names, held for
   * the window while it holds the stream open and a while after among those
   * let go lately: what it holds reaches the panel on app state
   * (`LIVE_READ.LINK_STANDINGS`), so the stream carries nothing.
   */
  TASKS_LINK_STANDING_FOLLOW: "tasks.linkStandingFollow",
  /** A Browser tab opened at an address in a task's coding agent's cloud browser through the service, taken over by the member at once, as the side panel's "+" opens one; answered to the panel, never on the document. */
  TASKS_BROWSER_TAB_OPEN: "tasks.browserTabOpen",
  /**
   * A task's agents' Browser tabs, or one agent's, held followed while the
   * window holds the stream open for the side panel's cloud Browser tabs,
   * and a while after among those let go lately: what they hold, each time
   * one moves, the agent's pointer among it, or a takeover lapses, reaches
   * the panel on app state (`LIVE_READ.BROWSER_TABS`), so the stream
   * carries nothing.
   */
  TASKS_BROWSER_TABS_FOLLOW: "tasks.browserTabsFollow",
  /** A fenced block of a transcript's markdown, colored by main as the File tab's lines are: the code and its fence's language go, the lines come back; answered to the block, never on the document. */
  TASKS_COLOR_CODE: "tasks.colourCode",
  /** The id of the task a link names by its workspace and its number, found on the service before the link opens; answered to the window, never on the document. */
  TASKS_FIND: "tasks.find",
  /** The tasks a search's words find on the service, read into the task list as cold tasks where it holds them not, so the window's own search finds them; answered once asked, never on the document. */
  TASKS_SEARCH: "tasks.search",
  /** The tasks related to a task, its sub-tasks, its parent, and its blocks, read from the service into the task list as cold tasks where it holds them not, as its card hangs; answered once asked, never on the document. */
  TASKS_RELATIONS_READ: "tasks.relationsRead",
  /** The task a tab pinned in a window stands on, read into the task list as a cold task where it holds it not, so the pin draws its task; answered once asked, never on the document. */
  TASKS_LOAD: "tasks.load",
  /** A page of a workspace's settled tasks, the newest finished first, read from the service into the task list as cold tasks (`task-list-collections.ts`); the cursor the next page reads past is answered to the list that asked, never on the document. */
  TASKS_SETTLED_PAGE: "tasks.settledPage",
  /** A person's tasks and agents in a workspace, their newest read from the service into the task list as cold tasks (`task-list-collections.ts`) and how many of each the service counts answered to their page, never on the document. */
  TASKS_PERSON_PAGE: "tasks.personPage",
  /** A page of a description's history, read from the service and answered to the view; an older page is laid on the task's held history too (`LIVE_READ.HISTORY`) where it is held. */
  TASKS_REVISIONS: "tasks.revisions",
  /** A revision of the open description beside the one before it for its version history, read from the service; answered to the view, never on the document. */
  TASKS_REVISION: "tasks.revision",
  /** A revision of a description restored as its content on the service; answers whether it was, and the document arrives as the service answered it. */
  TASKS_RESTORE: "tasks.restore",
  /** A page tab's source of one version of one of the plan's pages, read from the service as its frame's is and colored by main as HTML; answered to the tab, never on the document. */
  TASKS_PAGE_SOURCE: "tasks.pageSource",
  /** One version of one of the plan's pages, or an agent's on no task, or its newest where none is named, its HTML whole, read from the service as its frame's is, for a client that draws the page itself, the iPhone's sealed page; answered to the client, never on the document. */
  TASKS_PAGE_HTML: "tasks.pageHtml",
  /**
   * One plan's pages, or one agent's on no task, held followed while the
   * window holds the stream open for a surface that draws them, the open
   * task's page, the panel beside an Inbox item, an agent's page, or a
   * page's card or frame, and a while after among those let go lately: what
   * they hold reaches the panel on app state (`LIVE_READ.PAGES`), so the
   * stream carries nothing.
   */
  TASKS_PAGES_FOLLOW: "tasks.pagesFollow",
  /**
   * One task's description held followed while the window holds the stream open
   * for the task it has open, and a while after among those let go lately:
   * what it holds reaches the panel on app state
   * (`LIVE_READ.HELD_TASK`), so the stream carries nothing.
   */
  TASKS_HELD_FOLLOW: "tasks.heldFollow",
  /** A held task's description, which the panel reads on app state, read again at once, as Try again asks. */
  TASKS_HELD_RETRY: "tasks.heldRetry",
  /**
   * One task's description history held followed while the window holds the stream
   * open for its version history, and a while after among those let go
   * lately: its newest page as each save lands, and the older pages read
   * past it, reach the panel on app state (`LIVE_READ.HISTORY`), so the
   * stream carries nothing.
   */
  TASKS_HISTORY_FOLLOW: "tasks.historyFollow",
  /** A held task's history, which the panel reads on app state, read again at once, as Try again asks. */
  TASKS_HISTORY_RETRY: "tasks.historyRetry",
  /** One picture of the open description as its bytes in base64, read from the service for the document drawing it; answered to the view, never on the document. */
  TASKS_PICTURE_READ: "tasks.pictureRead",
  /** A picture pasted, dropped, or chosen into the open description's editor, kept on the service; answered with the id the text then names it by. */
  TASKS_PICTURE_KEEP: "tasks.pictureKeep",
  /**
   * A task's comment threads, its description's own or one page's: held followed
   * while a window shows them, what they hold reaching the panel on app
   * state (`LIVE_READ.DESCRIPTION_COMMENTS`), and read again at once on Try again;
   * one started on words of the description or on a page, and one thing done to
   * one thread, each answered with the thread as it stands.
   */
  TASKS_COMMENTS_FOLLOW: "tasks.commentsFollow",
  TASKS_COMMENTS_RETRY: "tasks.commentsRetry",
  TASKS_COMMENT_START: "tasks.commentStart",
  TASKS_COMMENT_ACT: "tasks.commentAct",
} as const;

/**
 * A cloud Browser tab's live view (`@repo/features/browser-live-acts`): one
 * view attached for the asking panel, its socket opened by the host under
 * the account's bearer, and detached. What the page shows travels on the
 * port an attach posts to that panel, never on an act.
 */
export const BROWSER_LIVE_ACT_KIND = {
  BROWSER_LIVE_ATTACH: "browserLive.attach",
  BROWSER_LIVE_DETACH: "browserLive.detach",
} as const;

/**
 * An app on this Mac brought to the front, answered by the platform shell
 * (`mac-apps.ts`).
 */
export const MAC_APP_ACT_KIND = {
  /** An app an agent is using on this Mac, by its bundle id, brought forward so the developer can take over. */
  MAC_APP_SHOW: "macApp.show",
} as const;

/**
 * The Mac's own Terminal opened for a local agent, answered by the platform
 * shell (`mac-terminals.ts`).
 */
export const MAC_TERMINAL_ACT_KIND = {
  /** A local agent's own worktree, which the Mac's host made under `~/.vespin/agents`, opened in the Mac's Terminal. */
  MAC_TERMINAL_LOCAL_AGENT: "macTerminal.localAgent",
} as const;

/**
 * What this Mac spends on the app (`mac-resources.ts`): each of its
 * processes' CPU and memory now, read from the process table by the
 * desktop's main, which a panel asks every few seconds while it shows them.
 */
export const MAC_RESOURCES_ACT_KIND = {
  MAC_RESOURCES_READ: "macResources.read",
} as const;

/**
 * A photo Chromium cannot decode, HEIC off an iPhone, written again as a
 * JPEG by the desktop's main with macOS's own `sips` (`mac-photos.ts`),
 * which a panel asks before it decodes a picked or pasted HEIC.
 */
export const MAC_PHOTO_ACT_KIND = {
  MAC_PHOTO_TO_JPEG: "macPhoto.toJpeg",
} as const;

/**
 * A shell on this Mac (`mac-shells.ts`): the developer's login shell opened
 * in a folder for the asking panel, attached, and closed, answered by the
 * desktop's main, which holds it; and a local agent's run action run in its
 * worktree on this Mac as a process of its own, stopped, and listed. What
 * either prints travels on the port an attach posts to that panel, as a
 * cloud shell's does, never on an act.
 */
export const MAC_SHELL_ACT_KIND = {
  /** The folder a cloud agent's Local shells open in: its mirror on this Mac, made where none stands. */
  MAC_SHELL_MIRROR: "macShell.mirror",
  MAC_SHELL_OPEN: "macShell.open",
  MAC_SHELL_ATTACH: "macShell.attach",
  MAC_SHELL_CLOSE: "macShell.close",
  /** A local agent's run action run in its worktree on this Mac, or the run of it that already goes. */
  MAC_SHELL_RUN_ACTION: "macShell.runAction",
  /** A local agent's run action stopped: TERM, then KILL where it outlives the grace. */
  MAC_SHELL_STOP_ACTION: "macShell.stopAction",
  /** A local agent's run actions on this Mac, and whether each runs. */
  MAC_SHELL_ACTIONS: "macShell.actions",
} as const;

export type MacShellActKind = (typeof MAC_SHELL_ACT_KIND)[keyof typeof MAC_SHELL_ACT_KIND];

/**
 * A command an agent asked to run on this Mac (`../machine-command-ask.ts`),
 * answered by the developer from the prompt the panel draws over the window:
 * allowed once, allowed always, which also writes Settings › This Mac to
 * Always allow, or denied. Answered by the host, which holds the ask.
 */
const MACHINE_COMMAND_ACT_KIND = {
  MACHINE_COMMAND_ANSWER: "macCommands.answer",
  COMPUTER_USE_STATUS: "macCommands.computerUseStatus",
  COMPUTER_USE_APPS: "macCommands.computerUseApps",
  COMPUTER_USE_APP_ICON: "macCommands.computerUseAppIcon",
  COMPUTER_USE_ASK_PERMISSIONS: "macCommands.computerUseAskPermissions",
} as const;

/**
 * A coding agent's cloud ports forwarded to this Mac's localhost
 * (`@repo/features/port-forward-acts`), for one agent at a time: its
 * forwarding turned on or off, one of its ports shared by public link, how it stands kept in app state
 * (`portForwarding`), answered by the host, which listens on the Mac's loopback. What a forwarded
 * connection carries never travels on an act.
 */
const PORT_FORWARD_ACT_KIND = {
  PORT_FORWARD_SET: "portForward.set",
  PORT_SHARE_SET: "portForward.share",
} as const;

/**
 * A Pull request tab's pull request named by its repository and number
 * rather than an agent: its parts held while the tab shows them, which
 * reach the panel on app state (`LIVE_READ.REPOSITORY_PULL_REQUEST` and its
 * siblings), and read again as Try again asks; its changed files and an
 * image its overview names, fetched by the host under the account, so the
 * window holds no bearer and no address; and one change made on GitHub as
 * the member.
 */
export const PULL_REQUEST_ACT_KIND = {
  PULL_REQUESTS_PART_FOLLOW: "pullRequests.partFollow",
  PULL_REQUESTS_PART_RETRY: "pullRequests.partRetry",
  PULL_REQUESTS_CHANGES: "pullRequests.changes",
  PULL_REQUESTS_GITHUB_IMAGE: "pullRequests.githubImage",
  PULL_REQUESTS_ACTION: "pullRequests.action",
} as const;

/**
 * A coding agent's Terminal tab (`terminals.ts`): its shells listed,
 * started, named, and ended, its sandbox resumed on the developer's click,
 * and a shell attached, detached as the panel closes the port. What a shell
 * prints travels on the port an attach posts to the asking panel, never on
 * an act.
 */
export const TERMINAL_ACT_KIND = {
  TERMINAL_LIST: "terminal.list",
  TERMINAL_CREATE: "terminal.create",
  TERMINAL_RENAME: "terminal.rename",
  TERMINAL_KILL: "terminal.kill",
  TERMINAL_RESUME: "terminal.resume",
  TERMINAL_ATTACH: "terminal.attach",
} as const;

export type TerminalActKind = (typeof TERMINAL_ACT_KIND)[keyof typeof TERMINAL_ACT_KIND];

/**
 * The updater as Settings' row and the sidebar's foot reach it: a check
 * asked for, answered with where the updater then stands; the ready build
 * installed; the app moved to Applications, where an install needs it; and
 * the releases page and the changelog opened.
 */
export const UPDATE_ACT_KIND = {
  UPDATE_CHECK: "update.check",
  UPDATE_INSTALL: "update.install",
  UPDATE_MOVE_TO_APPLICATIONS: "update.moveToApplications",
  UPDATE_OPEN_RELEASE: "update.openRelease",
  UPDATE_OPEN_CHANGELOG: "update.openChangelog",
} as const;

/**
 * The account's workspaces: one made under a name, answered as made, which
 * the account owns; one renamed by its owners and admins, answered under
 * its new name; one experiment turned on or off for everyone in one by its
 * owners and admins, drawn at once and answered with the workspace; one's photo set as a `data:` URL or removed with null by
 * its owners and admins, answered with the photo's new version or none;
 * one's pending invitations held, one made, answered
 * with its accept link, and one canceled, for its owners and admins; a GitHub
 * organization connected to one, our GitHub App's install address the
 * service answers opened in the browser, or disconnected from it; one
 * workspace's members read; one member removed, answered with the members
 * who remain; another member given a role, or the workspace handed to one
 * of its admins, by its owner, each answered with the members as they then
 * stand; and one workspace left. Every write reads the workspaces
 * again, so they arrive on the document; a write the account's role does
 * not allow is refused in words that say so. A workspace's photo is read
 * apart, answered with its bytes in base64 under its media type or why
 * there are none, since the document never carries them.
 */
export const WORKSPACE_ACT_KIND = {
  WORKSPACE_CREATE: "workspace.create",
  WORKSPACE_RENAME: "workspace.rename",
  WORKSPACE_EXPERIMENT_SET: "workspace.experimentSet",
  WORKSPACE_INVITE: "workspace.invite",
  WORKSPACE_INVITATION_CANCEL: "workspace.invitationCancel",
  WORKSPACE_GITHUB_CONNECT: "workspace.githubConnect",
  WORKSPACE_GITHUB_DISCONNECT: "workspace.githubDisconnect",
  WORKSPACE_SENTRY_INSTALL: "workspace.sentryInstall",
  WORKSPACE_SENTRY_DISCONNECT: "workspace.sentryDisconnect",
  WORKSPACE_SLACK_BOT_CONNECT: "workspace.slackBotConnect",
  WORKSPACE_SLACK_BOT_INSTALL: "workspace.slackBotInstall",
  WORKSPACE_SLACK_BOT_DISCONNECT: "workspace.slackBotDisconnect",
  WORKSPACE_SLACK_BOT_NOTIFICATIONS: "workspace.slackBotNotifications",
  WORKSPACE_SLACK_BOT_REPOSITORY: "workspace.slackBotRepository",
  WORKSPACE_SLACK_BOT_CHANNEL: "workspace.slackBotChannel",
  /**
   * A workspace's people, its members and who its work names but left, held
   * while the window holds the stream open; the stream carries nothing, and
   * what they hold reaches the panel on app state
   * (`LIVE_READ.WORKSPACE_MEMBERS`).
   */
  WORKSPACE_MEMBERS_FOLLOW: "workspace.membersFollow",
  /** A held workspace's people read again at once, as Try again asks. */
  WORKSPACE_MEMBERS_RETRY: "workspace.membersRetry",
  /**
   * A workspace's own integrations, its Sentry installations and its Slack
   * bot, held while the window holds the stream open; the stream carries
   * nothing, and what they hold reaches the panel on app state
   * (`LIVE_READ.WORKSPACE_INTEGRATIONS`), each write drawn there the moment
   * it is asked.
   */
  WORKSPACE_INTEGRATIONS_FOLLOW: "workspace.integrationsFollow",
  /** A held workspace's integrations read again at once, as Try again asks. */
  WORKSPACE_INTEGRATIONS_RETRY: "workspace.integrationsRetry",
  /**
   * The channels of a workspace's Slack team, held for an owner's or an
   * admin's window while it holds the stream open; the stream carries
   * nothing, and what Slack lists reaches the panel on app state
   * (`LIVE_READ.SLACK_CHANNELS`).
   */
  WORKSPACE_SLACK_CHANNELS_FOLLOW: "workspace.slackChannelsFollow",
  /** A held workspace's Slack channels asked again at once, as Try again asks. */
  WORKSPACE_SLACK_CHANNELS_RETRY: "workspace.slackChannelsRetry",
  /**
   * A workspace's pending invitations, held for an owner or an admin while
   * the window holds the stream open; the stream carries nothing, and what
   * they hold reaches the panel on app state
   * (`LIVE_READ.WORKSPACE_INVITATIONS`).
   */
  WORKSPACE_INVITATIONS_FOLLOW: "workspace.invitationsFollow",
  /** A held workspace's invitations read again at once, as Try again asks. */
  WORKSPACE_INVITATIONS_RETRY: "workspace.invitationsRetry",
  WORKSPACE_MEMBER_REMOVE: "workspace.memberRemove",
  WORKSPACE_MEMBER_ROLE: "workspace.memberRole",
  WORKSPACE_TRANSFER: "workspace.transfer",
  WORKSPACE_LEAVE: "workspace.leave",
  WORKSPACE_DELETE: "workspace.delete",
  WORKSPACE_PHOTO_SET: "workspace.photoSet",
  WORKSPACE_SLUG_SET: "workspace.slugSet",
  /**
   * A workspace's token repositories held for the window while it holds the
   * stream open, and asked again at once, as Try again asks. The hold's
   * stream carries nothing: they reach the panel on app state
   * (`LIVE_READ.TOKEN_REPOSITORIES`), where an addition's or a removal's
   * own answer is laid too.
   */
  WORKSPACE_TOKEN_REPOSITORIES_FOLLOW: "workspace.tokenRepositoriesFollow",
  WORKSPACE_TOKEN_REPOSITORIES_RETRY: "workspace.tokenRepositoriesRetry",
  WORKSPACE_TOKEN_REPOSITORY_SET: "workspace.tokenRepositorySet",
  /** A workspace's environment variables by name, read once as Settings › Cloud environment opens and again after each write; no answer carries a value. */
  WORKSPACE_ENVIRONMENT_LIST: "workspace.environmentList",
  WORKSPACE_ENVIRONMENT_PUT: "workspace.environmentPut",
  WORKSPACE_ENVIRONMENT_DELETE: "workspace.environmentDelete",
  WORKSPACE_ENVIRONMENT_SAVE: "workspace.environmentSave",
  /** A workspace's cloud sandbox setup, its install script and each repository's setup script, read once as Settings › Cloud environment opens; a save answers the setup as it then stands. */
  WORKSPACE_SANDBOX_SETUP_READ: "workspace.sandboxSetupRead",
  WORKSPACE_INSTALL_SCRIPT_PUT: "workspace.installScriptPut",
  WORKSPACE_REPOSITORY_SETUP_PUT: "workspace.repositorySetupPut",
  WORKSPACE_RUN_ACTIONS_PUT: "workspace.runActionsPut",
  /** A workspace's cloud sandbox size, read once as Settings › Cloud environment opens; a choice by an owner or admin answers the size as it then stands. */
  WORKSPACE_SANDBOX_SIZE_READ: "workspace.sandboxSizeRead",
  WORKSPACE_SANDBOX_SIZE_PUT: "workspace.sandboxSizePut",
  /** A workspace's billing as its owners and admins read it, read as Settings › Billing opens: whether billing is on, set up, or blocked, and this month's usage. */
  WORKSPACE_BILLING_STATUS: "workspace.billingStatus",
  /** Stripe's Checkout page where a workspace's billing is set up, opened in the browser. */
  WORKSPACE_BILLING_SETUP: "workspace.billingSetup",
  /** Stripe's Customer Portal page where a workspace's card is changed and its invoices read, opened in the browser. */
  WORKSPACE_BILLING_PORTAL: "workspace.billingPortal",
  /** The machines of a workspace's members, as the @ list offers them and a machine's chip names its owner, read as a place drawing them opens. */
  WORKSPACE_MACHINES_READ: "workspace.machinesRead",
} as const;

/**
 * What a window asks of the system it is drawn on: the microphone asked for
 * and its route read afresh, the microphone's, the notifications', Screen
 * Recording's, Accessibility's, and the login items' settings opened, a new mail to the people who make the app, the panel focused, words
 * copied, a file saved, a build's label shown or hidden, and feedback sent.
 */
export const WINDOW_SURFACE_ACT_KIND = {
  MICROPHONE_REQUEST: "microphone.request",
  /**
   * Where the developer's voice would be captured from, read afresh: the act
   * probes the native watcher rather than answering the document, because the
   * route decides which device a press opens and macOS moves it between
   * presses.
   */
  MICROPHONE_ROUTE: "microphone.route",
  MICROPHONE_OPEN_SETTINGS: "microphone.openSettings",
  NOTIFICATIONS_OPEN_SETTINGS: "notifications.openSettings",
  /** Privacy & Security's Screen Recording pane, where the grant that lets agents see an app's window is changed. */
  SCREEN_RECORDING_OPEN_SETTINGS: "screenRecording.openSettings",
  /** Privacy & Security's Accessibility pane, where the grant that lets agents click and type in an app is changed. */
  ACCESSIBILITY_OPEN_SETTINGS: "accessibility.openSettings",
  /** System Settings opened at Login Items, where the member allows the host's agent macOS holds for them. */
  LOGIN_ITEMS_OPEN_SETTINGS: "loginItems.openSettings",
  /** A new message to the people who make the app, in the system's mail app, to the address main holds. */
  CONTACT_EMAIL: "contact.email",
  WINDOW_FOCUS_PANEL: "window.focusPanel",
  WINDOW_COPY_TEXT: "window.copyText",
  /** A picture put on the clipboard as a PNG, as a copy from Preview puts one. */
  WINDOW_COPY_IMAGE: "window.copyImage",
  /** Words put on the clipboard as rich text, their HTML and their plain text together, as a copy from Mail puts them. */
  WINDOW_COPY_RICH: "window.copyRich",
  WINDOW_SAVE_FILE: "window.saveFile",
  /**
   * Whether the asking panel holds work it has not saved, told each time
   * that changes, so a quit, a restart to update, and a sign-out ask first
   * while it does.
   */
  WINDOW_UNSAVED_WORK: "window.unsavedWork",
  /**
   * The commands the asking panel offers now, as its controls offer them,
   * told whenever they change, so the menu bar dims an item whose command
   * nothing in the focused panel would run.
   */
  WINDOW_MENU_OFFERS: "window.menuOffers",
  /**
   * The thread, task, agent, or pull request the asking panel shows now,
   * told whenever it changes, or none, so the Mac hands it off to the
   * member's iPhone as the phone's own screen for it would.
   */
  WINDOW_HANDOFF: "window.handoff",
  /**
   * The voice call the asking panel holds, told whenever its card would
   * change, or none once it ends, so the floating call window draws it while
   * no window of the app is in front.
   */
  WINDOW_VOICE_CALL: "window.voiceCall",
  /** A press on the floating call window's card, which the Mac hands to the panel holding the call, or answers itself for the way back to the call's agent. */
  VOICE_CALL_PRESS: "window.voiceCallPress",
  FEEDBACK_SEND: "feedback.send",
} as const;

/** Every kind the act port answers, one spread per domain, in alphabetical order. */
export const PORT_ACT_KIND = {
  ...ACCOUNT_ACT_KIND,
  ...ACCOUNT_ASK_ACT_KIND,
  ...AGENT_ACT_KIND,
  ...AGENT_INBOX_ACT_KIND,
  ...AUTOMATION_ACT_KIND,
  ...BROWSER_LIVE_ACT_KIND,
  ...CHAPTERS_ACT_KIND,
  ...CLI_ACT_KIND,
  ...INSTALLED_SKILL_ACT_KIND,
  ...INTEGRATION_ACT_KIND,
  ...MAC_APP_ACT_KIND,
  ...MACHINE_COMMAND_ACT_KIND,
  ...MAC_PHOTO_ACT_KIND,
  ...MAC_RESOURCES_ACT_KIND,
  ...MAC_SHELL_ACT_KIND,
  ...MAC_TERMINAL_ACT_KIND,
  ...PORT_FORWARD_ACT_KIND,
  ...PULL_REQUEST_ACT_KIND,
  ...SETTINGS_ACT_KIND,
  ...TASKS_ACT_KIND,
  ...TERMINAL_ACT_KIND,
  ...UPDATE_ACT_KIND,
  ...WINDOW_SURFACE_ACT_KIND,
  ...WORKSPACE_ACT_KIND,
} as const;

export type PortActKind = (typeof PORT_ACT_KIND)[keyof typeof PORT_ACT_KIND];

/**
 * What an act kind does with what it answers, which the panel's lint rule
 * `vespin/no-follow-outside-host-read` reads: a READ answers data that
 * can change while a surface shows it, so a surface reads it only through
 * a live read's query, over what the host holds; a FETCH answers what cannot
 * change for what was asked, such as content read once, a lookup as a link
 * opens, or a report for the query asked; and a WRITE is everything else: a
 * change, a command, or a stream a port carries rather than app state.
 */
export const ACT_USE = {
  READ: "read",
  WRITE: "write",
  FETCH: "fetch",
} as const;

export type ActUse = (typeof ACT_USE)[keyof typeof ACT_USE];

/**
 * Each port kind's use, by the name a call site spells it by, in the order
 * of `PORT_ACT_KIND`'s spreads. A kind added without its use, or a use left
 * behind its kind, fails the typecheck. Note that some names mislead: a
 * kind that marks something read or shown is a WRITE, as is one that opens
 * a Terminal tab's or a live view's stream, whose bytes never reach app
 * state; `TASKS_REFRESH` is a WRITE, the task list's Try again, because the
 * host follows the list from the account gate opening and only a press asks
 * it again; `PULL_REQUESTS_CHANGES`, `TASKS_TREE`,
 * `TERMINAL_LIST`, and `MAC_SHELL_ACTIONS` are FETCHes, though each answers
 * what stands now, because each is asked again
 * whenever it is shown and nothing keeps it, as is `AGENTS_MESSAGES`, Copy
 * transcript's read on its press; `AGENTS_TRANSCRIPT_OLDER` and
 * `AGENTS_MANAGER_CHAT_OLDER` are WRITEs, because each lays an older page on
 * its held read and answers only whether it landed, or why it was not read; and `HOSTS_PAIRING_READ` is a FETCH, read once as a
 * pairing's link opens, and again on its Retry.
 */
export const PORT_ACT_USE = {
  ACCOUNT_BEGIN_SIGN_IN: ACT_USE.WRITE,
  ACCOUNT_SIGN_IN_AGAIN: ACT_USE.WRITE,
  ACCOUNT_CANCEL_SIGN_IN: ACT_USE.WRITE,
  ACCOUNT_SIGN_OUT: ACT_USE.WRITE,
  ACCOUNT_DELETE: ACT_USE.WRITE,
  ACCOUNT_SUPPORT_ACCESS: ACT_USE.WRITE,
  ACCOUNT_PICTURE_SOURCE: ACT_USE.FETCH,
  ACCOUNT_PICTURE_HEADER: ACT_USE.FETCH,

  PROVIDER_KEYS_FOLLOW: ACT_USE.READ,
  PROVIDER_KEYS_RETRY: ACT_USE.READ,
  PROVIDER_KEYS_SAVE: ACT_USE.WRITE,
  PROVIDER_KEYS_REMOVE: ACT_USE.WRITE,
  PROVIDER_KEYS_FOR_AGENTS: ACT_USE.WRITE,
  PROVIDER_KEYS_USE_RESET_CREDIT: ACT_USE.WRITE,
  PROVIDER_KEYS_REFRESH_USAGE: ACT_USE.WRITE,
  SUBSCRIPTION_RENAME: ACT_USE.WRITE,
  SUBSCRIPTIONS_REORDER: ACT_USE.WRITE,
  CHATGPT_DEVICE_START: ACT_USE.WRITE,
  CHATGPT_DEVICE_WAIT: ACT_USE.WRITE,
  CHATGPT_DEVICE_CANCEL: ACT_USE.WRITE,
  GEMINI_PLAN_START: ACT_USE.WRITE,
  GEMINI_PLAN_WAIT: ACT_USE.WRITE,
  GEMINI_PLAN_CODE: ACT_USE.WRITE,
  GEMINI_PLAN_CANCEL: ACT_USE.WRITE,
  GITHUB_TOKEN_FOLLOW: ACT_USE.READ,
  GITHUB_TOKEN_RETRY: ACT_USE.READ,
  GITHUB_TOKEN_SAVE: ACT_USE.WRITE,
  GITHUB_TOKEN_REMOVE: ACT_USE.WRITE,
  ALLOWED_COMMANDS_FOLLOW: ACT_USE.READ,
  ALLOWED_COMMANDS_RETRY: ACT_USE.READ,
  ALLOWED_COMMANDS_WRITE: ACT_USE.WRITE,
  MEMORIES_FOLLOW: ACT_USE.READ,
  MEMORIES_RETRY: ACT_USE.READ,
  MEMORIES_FORGET: ACT_USE.WRITE,
  MEMORIES_SAVE: ACT_USE.WRITE,
  SOUND_READ: ACT_USE.FETCH,
  SOUND_ADD: ACT_USE.WRITE,
  SOUND_RENAME: ACT_USE.WRITE,
  SOUND_REMOVE: ACT_USE.WRITE,
  SOUND_CHOOSE: ACT_USE.WRITE,
  DICTATION_TRANSCRIBE: ACT_USE.FETCH,
  VOICE_OPEN: ACT_USE.WRITE,
  ACCOUNT_ACTIVE: ACT_USE.WRITE,
  PUSH_DEVICE_REGISTER: ACT_USE.WRITE,
  PUSH_DEVICE_UNREGISTER: ACT_USE.WRITE,
  PUSH_DEVICE_STATUS: ACT_USE.FETCH,
  PUSH_DEVICE_NOTIFY: ACT_USE.WRITE,
  LIVE_ACTIVITY_START_TOKEN: ACT_USE.WRITE,
  LIVE_ACTIVITY_TOKEN: ACT_USE.WRITE,
  LIVE_ACTIVITY_ENDED: ACT_USE.WRITE,

  AGENTS_MODELS_FOLLOW: ACT_USE.READ,
  AGENTS_MODELS_RETRY: ACT_USE.READ,
  AGENTS_DEFAULT_WRITE: ACT_USE.WRITE,
  AGENTS_SET_DEFAULT_MACHINE: ACT_USE.WRITE,
  AGENTS_CHAPTERS_PROVIDER_WRITE: ACT_USE.WRITE,
  AGENTS_PREFERENCES_RETRY: ACT_USE.READ,
  HOSTS_FOLLOW: ACT_USE.READ,
  HOSTS_RETRY: ACT_USE.READ,
  HOSTS_PRESENCE_FOLLOW: ACT_USE.READ,
  HOSTS_PRESENCE_REFRESH: ACT_USE.READ,
  HOSTS_REMOVE: ACT_USE.WRITE,
  MACHINES_FOLLOW: ACT_USE.READ,
  MACHINES_RETRY: ACT_USE.READ,
  MACHINES_CHANGE: ACT_USE.WRITE,
  MACHINES_REMOVE: ACT_USE.WRITE,
  MACHINE_ASKS_FOLLOW: ACT_USE.READ,
  MACHINE_ASKS_RETRY: ACT_USE.READ,
  VIEW_CHOICES_FOLLOW: ACT_USE.READ,
  VIEW_CHOICES_RETRY: ACT_USE.READ,
  VIEW_CHOICE_WRITE: ACT_USE.WRITE,
  MACHINE_ASK_ANSWER: ACT_USE.WRITE,
  HOSTS_THIS_MAC_SET: ACT_USE.WRITE,
  HOSTS_PAIRING_READ: ACT_USE.FETCH,
  HOSTS_ALLOWED_APPS: ACT_USE.FETCH,
  HOSTS_APP_ICON: ACT_USE.FETCH,
  HOSTS_PAIRING_APPROVE: ACT_USE.WRITE,
  HOSTS_PAIRING_DENY: ACT_USE.WRITE,
  AGENTS_LIST: ACT_USE.READ,
  AGENTS_WORKSPACE_LIST: ACT_USE.FETCH,
  AGENTS_START: ACT_USE.WRITE,
  AGENTS_CREATE_MANAGER: ACT_USE.WRITE,
  AGENTS_MESSAGES: ACT_USE.FETCH,
  AGENTS_TRANSCRIPT: ACT_USE.READ,
  AGENTS_TRANSCRIPT_RETRY: ACT_USE.READ,
  AGENTS_PART: ACT_USE.FETCH,
  AGENTS_TRANSCRIPT_OLDER: ACT_USE.WRITE,
  AGENTS_MANAGER_CHAT_FOLLOW: ACT_USE.READ,
  AGENTS_MANAGER_CHAT_RETRY: ACT_USE.READ,
  AGENTS_MANAGER_CHAT_OLDER: ACT_USE.WRITE,
  AGENTS_MANAGER_THREADS_FOLLOW: ACT_USE.READ,
  AGENTS_MANAGER_THREADS_RETRY: ACT_USE.READ,
  AGENTS_MESSAGE: ACT_USE.WRITE,
  AGENTS_CHAT_SEND: ACT_USE.WRITE,
  AGENTS_CHAT_REACT: ACT_USE.WRITE,
  AGENTS_CHAT_EDIT: ACT_USE.WRITE,
  AGENTS_CHOOSE: ACT_USE.WRITE,
  AGENTS_RENAME: ACT_USE.WRITE,
  AGENTS_SERVERS: ACT_USE.WRITE,
  AGENTS_PERMISSION_MODE: ACT_USE.WRITE,
  AGENTS_FACE: ACT_USE.WRITE,
  AGENTS_FOLLOWERS: ACT_USE.FETCH,
  AGENTS_FOLLOW: ACT_USE.WRITE,
  AGENTS_UNFOLLOW: ACT_USE.WRITE,
  AGENTS_SET_FOLLOWER_MACHINES: ACT_USE.WRITE,
  AGENTS_ADD_FOLLOWER: ACT_USE.WRITE,
  AGENTS_REMOVE_FOLLOWER: ACT_USE.WRITE,
  AGENTS_ANSWER_APPROVAL: ACT_USE.WRITE,
  AGENTS_QUEUE: ACT_USE.WRITE,
  AGENTS_STOP: ACT_USE.WRITE,
  AGENTS_REWIND: ACT_USE.WRITE,
  AGENTS_CLEAR: ACT_USE.WRITE,
  AGENTS_BOOT: ACT_USE.WRITE,
  AGENTS_WARM: ACT_USE.WRITE,
  AGENTS_UNSEND: ACT_USE.WRITE,
  AGENTS_CHAT_UNSEND: ACT_USE.WRITE,
  AGENTS_REPLY_BUTTON: ACT_USE.FETCH,
  AGENTS_REPLY_BUTTON_PRESS: ACT_USE.WRITE,
  AGENTS_PORTS: ACT_USE.FETCH,
  AGENTS_PORT_SHARED: ACT_USE.FETCH,
  AGENTS_PORT_SHARE: ACT_USE.WRITE,
  AGENTS_PORT_UNSHARE: ACT_USE.WRITE,
  AGENTS_RUN_ACTION: ACT_USE.WRITE,
  AGENTS_RUN_ACTION_STOP: ACT_USE.WRITE,
  AGENTS_ARCHIVE: ACT_USE.WRITE,
  AGENTS_PIN: ACT_USE.WRITE,
  AGENTS_MARK_READ: ACT_USE.WRITE,
  AGENTS_REMIND_THREAD: ACT_USE.WRITE,
  AGENTS_DELETE: ACT_USE.WRITE,
  AGENTS_SHOWN: ACT_USE.WRITE,
  AGENTS_SEEN: ACT_USE.WRITE,
  AGENTS_PAGE: ACT_USE.FETCH,
  AGENTS_ORIGIN_FOLLOW: ACT_USE.READ,
  AGENTS_ORIGIN_RETRY: ACT_USE.READ,
  AGENTS_PULL_REQUEST_FOLLOW: ACT_USE.READ,
  AGENTS_PULL_REQUEST_RETRY: ACT_USE.READ,
  AGENTS_TURN_CHANGES: ACT_USE.FETCH,
  AGENTS_WORKSPACE_TOOLS_FOLLOW: ACT_USE.READ,
  AGENTS_WORKSPACE_TOOLS_RETRY: ACT_USE.READ,
  AGENTS_SHOWN_FOLLOW: ACT_USE.READ,
  AGENTS_SHOWN_RETRY: ACT_USE.READ,
  AGENTS_GITHUB_IMAGE: ACT_USE.FETCH,

  AGENTS_INBOX_FOLLOW: ACT_USE.READ,
  AGENTS_INBOX_RETRY: ACT_USE.READ,
  AGENTS_INBOX_ITEMS_RETRY: ACT_USE.READ,
  AGENTS_INBOX_ANSWER: ACT_USE.WRITE,
  AGENTS_INBOX_CLOSE: ACT_USE.WRITE,
  AGENTS_INBOX_TAKE_BACK: ACT_USE.WRITE,
  AGENTS_INBOX_MESSAGE: ACT_USE.WRITE,
  AGENTS_INBOX_START: ACT_USE.WRITE,
  AGENTS_INBOX_READ_STATE: ACT_USE.WRITE,
  AGENTS_INBOX_REMIND: ACT_USE.WRITE,
  AGENTS_INBOX_ITEM_HOME: ACT_USE.FETCH,
  AGENTS_INBOX_OLDER_PAGE: ACT_USE.FETCH,
  AGENTS_INBOX_SEARCH: ACT_USE.FETCH,
  AGENTS_INBOX_READ_ALL: ACT_USE.WRITE,
  AGENTS_INBOX_ATTACHMENT: ACT_USE.FETCH,
  AGENTS_PICTURE: ACT_USE.FETCH,

  AUTOMATIONS_CREATE: ACT_USE.WRITE,
  AUTOMATIONS_CHANGE: ACT_USE.WRITE,
  AUTOMATIONS_DELETE: ACT_USE.WRITE,
  AUTOMATIONS_RUN: ACT_USE.WRITE,
  AUTOMATIONS_NEW_WEBHOOK_SECRET: ACT_USE.WRITE,
  AUTOMATIONS_FOLLOW: ACT_USE.READ,
  AUTOMATIONS_RETRY: ACT_USE.READ,

  BROWSER_LIVE_ATTACH: ACT_USE.WRITE,
  BROWSER_LIVE_DETACH: ACT_USE.WRITE,

  CHAPTERS_REPOSITORY_FOLLOW: ACT_USE.READ,
  CHAPTERS_REPOSITORY_RETRY: ACT_USE.READ,
  CHAPTERS_REPOSITORY_GENERATE: ACT_USE.WRITE,

  CLI_INSTALL: ACT_USE.WRITE,

  INSTALLED_SKILLS_FOLLOW: ACT_USE.READ,
  INSTALLED_SKILLS_RETRY: ACT_USE.READ,
  INSTALLED_SKILLS_READ: ACT_USE.FETCH,
  INSTALLED_SKILLS_PREVIEW: ACT_USE.FETCH,
  INSTALLED_SKILLS_DRAFT: ACT_USE.FETCH,
  INSTALLED_SKILLS_CREATE: ACT_USE.WRITE,
  INSTALLED_SKILLS_UPDATE: ACT_USE.WRITE,
  INSTALLED_SKILLS_INSTALL: ACT_USE.WRITE,
  INSTALLED_SKILLS_IMPORT: ACT_USE.WRITE,
  INSTALLED_SKILLS_REMOVE: ACT_USE.WRITE,

  INTEGRATIONS_FOLLOW: ACT_USE.READ,
  INTEGRATIONS_RETRY: ACT_USE.READ,
  INTEGRATIONS_CONNECT: ACT_USE.WRITE,
  INTEGRATIONS_CANCEL: ACT_USE.WRITE,
  INTEGRATIONS_DISCONNECT: ACT_USE.WRITE,
  INTEGRATIONS_TOOLS_FOLLOW: ACT_USE.READ,
  INTEGRATIONS_TOOLS_RETRY: ACT_USE.READ,
  INTEGRATIONS_RENAME: ACT_USE.WRITE,
  MCP_CLIENTS_FOLLOW: ACT_USE.READ,
  MCP_CLIENTS_RETRY: ACT_USE.READ,
  MCP_CLIENTS_REVOKE: ACT_USE.WRITE,

  MACHINE_COMMAND_ANSWER: ACT_USE.WRITE,
  COMPUTER_USE_STATUS: ACT_USE.FETCH,
  COMPUTER_USE_APPS: ACT_USE.FETCH,
  COMPUTER_USE_APP_ICON: ACT_USE.FETCH,
  COMPUTER_USE_ASK_PERMISSIONS: ACT_USE.WRITE,

  MAC_PHOTO_TO_JPEG: ACT_USE.FETCH,

  MAC_RESOURCES_READ: ACT_USE.FETCH,

  MAC_SHELL_MIRROR: ACT_USE.WRITE,
  MAC_SHELL_OPEN: ACT_USE.WRITE,
  MAC_SHELL_ATTACH: ACT_USE.WRITE,
  MAC_SHELL_CLOSE: ACT_USE.WRITE,
  MAC_SHELL_RUN_ACTION: ACT_USE.WRITE,
  MAC_SHELL_STOP_ACTION: ACT_USE.WRITE,
  MAC_SHELL_ACTIONS: ACT_USE.FETCH,

  MAC_TERMINAL_LOCAL_AGENT: ACT_USE.WRITE,

  MAC_APP_SHOW: ACT_USE.WRITE,

  PORT_FORWARD_SET: ACT_USE.WRITE,
  PORT_SHARE_SET: ACT_USE.WRITE,

  PULL_REQUESTS_PART_FOLLOW: ACT_USE.READ,
  PULL_REQUESTS_PART_RETRY: ACT_USE.READ,
  PULL_REQUESTS_CHANGES: ACT_USE.FETCH,
  PULL_REQUESTS_GITHUB_IMAGE: ACT_USE.FETCH,
  PULL_REQUESTS_ACTION: ACT_USE.WRITE,

  SETTING_UPDATE: ACT_USE.WRITE,
  SETTINGS_RESET: ACT_USE.WRITE,
  EXPERIMENT_SET: ACT_USE.WRITE,

  TASKS_REFRESH: ACT_USE.WRITE,
  TASKS_SELECT: ACT_USE.WRITE,
  TASKS_CLOSE: ACT_USE.WRITE,
  TASKS_OFFLINE_REFUSED_CLEAR: ACT_USE.WRITE,
  TASKS_START: ACT_USE.WRITE,
  TASKS_DELETE: ACT_USE.WRITE,
  TASKS_RENAME: ACT_USE.WRITE,
  TASKS_PIN: ACT_USE.WRITE,
  TASKS_MARK_READ: ACT_USE.WRITE,
  TASKS_PIN_REPOSITORY: ACT_USE.WRITE,
  TASKS_WRITE_SECTION: ACT_USE.WRITE,
  TASKS_REPOSITORIES_FOLLOW: ACT_USE.READ,
  TASKS_REPOSITORIES_RETRY: ACT_USE.READ,
  TASKS_SET_REPOSITORY: ACT_USE.WRITE,
  TASKS_MOVE: ACT_USE.WRITE,
  TASKS_BLOCK: ACT_USE.WRITE,
  TASKS_SET_PARENT: ACT_USE.WRITE,
  TASKS_CHANGE_RELATION: ACT_USE.WRITE,
  TASKS_FOLLOW: ACT_USE.WRITE,
  TASKS_UNFOLLOW: ACT_USE.WRITE,
  TASKS_SET_FOLLOWER_MACHINES: ACT_USE.WRITE,
  TASKS_ADD_FOLLOWER: ACT_USE.WRITE,
  TASKS_REMOVE_FOLLOWER: ACT_USE.WRITE,
  TASKS_FOLLOWER_MACHINES: ACT_USE.FETCH,
  TASKS_EDIT: ACT_USE.WRITE,
  GITHUB_OPEN: ACT_USE.WRITE,
  WEB_OPEN: ACT_USE.WRITE,
  GITHUB_CONNECT: ACT_USE.WRITE,
  ADMIN_OPEN: ACT_USE.WRITE,
  ADMIN_READ: ACT_USE.FETCH,
  ADMIN_FAVORITE: ACT_USE.WRITE,
  GITHUB_DISCONNECT: ACT_USE.WRITE,
  TASKS_SET_STANDING: ACT_USE.WRITE,
  TASKS_FILE: ACT_USE.FETCH,
  TASKS_TREE: ACT_USE.FETCH,
  TASKS_LINK_PREVIEW: ACT_USE.FETCH,
  TASKS_SKILLS: ACT_USE.FETCH,
  TASKS_LINK_STANDING_FOLLOW: ACT_USE.READ,
  TASKS_BROWSER_TAB_OPEN: ACT_USE.WRITE,
  TASKS_BROWSER_TABS_FOLLOW: ACT_USE.READ,
  TASKS_COLOR_CODE: ACT_USE.FETCH,
  TASKS_FIND: ACT_USE.FETCH,
  TASKS_SEARCH: ACT_USE.FETCH,
  TASKS_RELATIONS_READ: ACT_USE.FETCH,
  TASKS_LOAD: ACT_USE.FETCH,
  TASKS_SETTLED_PAGE: ACT_USE.FETCH,
  TASKS_PERSON_PAGE: ACT_USE.FETCH,
  TASKS_REVISIONS: ACT_USE.FETCH,
  TASKS_REVISION: ACT_USE.FETCH,
  TASKS_RESTORE: ACT_USE.WRITE,
  TASKS_PAGE_SOURCE: ACT_USE.FETCH,
  TASKS_PAGE_HTML: ACT_USE.FETCH,
  TASKS_PAGES_FOLLOW: ACT_USE.READ,
  TASKS_HELD_FOLLOW: ACT_USE.READ,
  TASKS_HELD_RETRY: ACT_USE.READ,
  TASKS_HISTORY_FOLLOW: ACT_USE.READ,
  TASKS_HISTORY_RETRY: ACT_USE.READ,
  TASKS_PICTURE_READ: ACT_USE.FETCH,
  TASKS_PICTURE_KEEP: ACT_USE.WRITE,
  TASKS_COMMENTS_FOLLOW: ACT_USE.READ,
  TASKS_COMMENTS_RETRY: ACT_USE.READ,
  TASKS_COMMENT_START: ACT_USE.WRITE,
  TASKS_COMMENT_ACT: ACT_USE.WRITE,

  TERMINAL_LIST: ACT_USE.FETCH,
  TERMINAL_CREATE: ACT_USE.WRITE,
  TERMINAL_RENAME: ACT_USE.WRITE,
  TERMINAL_KILL: ACT_USE.WRITE,
  TERMINAL_RESUME: ACT_USE.WRITE,
  TERMINAL_ATTACH: ACT_USE.WRITE,

  UPDATE_CHECK: ACT_USE.WRITE,
  UPDATE_INSTALL: ACT_USE.WRITE,
  UPDATE_MOVE_TO_APPLICATIONS: ACT_USE.WRITE,
  UPDATE_OPEN_RELEASE: ACT_USE.WRITE,
  UPDATE_OPEN_CHANGELOG: ACT_USE.WRITE,

  MICROPHONE_REQUEST: ACT_USE.WRITE,
  MICROPHONE_ROUTE: ACT_USE.FETCH,
  MICROPHONE_OPEN_SETTINGS: ACT_USE.WRITE,
  NOTIFICATIONS_OPEN_SETTINGS: ACT_USE.WRITE,
  SCREEN_RECORDING_OPEN_SETTINGS: ACT_USE.WRITE,
  ACCESSIBILITY_OPEN_SETTINGS: ACT_USE.WRITE,
  LOGIN_ITEMS_OPEN_SETTINGS: ACT_USE.WRITE,
  CONTACT_EMAIL: ACT_USE.WRITE,
  WINDOW_FOCUS_PANEL: ACT_USE.WRITE,
  WINDOW_COPY_TEXT: ACT_USE.WRITE,
  WINDOW_COPY_IMAGE: ACT_USE.WRITE,
  WINDOW_COPY_RICH: ACT_USE.WRITE,
  WINDOW_SAVE_FILE: ACT_USE.WRITE,
  WINDOW_UNSAVED_WORK: ACT_USE.WRITE,
  WINDOW_MENU_OFFERS: ACT_USE.WRITE,
  WINDOW_HANDOFF: ACT_USE.WRITE,
  WINDOW_VOICE_CALL: ACT_USE.WRITE,
  VOICE_CALL_PRESS: ACT_USE.WRITE,
  FEEDBACK_SEND: ACT_USE.WRITE,

  WORKSPACE_CREATE: ACT_USE.WRITE,
  WORKSPACE_RENAME: ACT_USE.WRITE,
  WORKSPACE_EXPERIMENT_SET: ACT_USE.WRITE,
  WORKSPACE_INVITE: ACT_USE.WRITE,
  WORKSPACE_INVITATION_CANCEL: ACT_USE.WRITE,
  WORKSPACE_GITHUB_CONNECT: ACT_USE.WRITE,
  WORKSPACE_GITHUB_DISCONNECT: ACT_USE.WRITE,
  WORKSPACE_SENTRY_INSTALL: ACT_USE.WRITE,
  WORKSPACE_SENTRY_DISCONNECT: ACT_USE.WRITE,
  WORKSPACE_SLACK_BOT_CONNECT: ACT_USE.WRITE,
  WORKSPACE_SLACK_BOT_INSTALL: ACT_USE.WRITE,
  WORKSPACE_SLACK_BOT_DISCONNECT: ACT_USE.WRITE,
  WORKSPACE_SLACK_BOT_NOTIFICATIONS: ACT_USE.WRITE,
  WORKSPACE_SLACK_BOT_REPOSITORY: ACT_USE.WRITE,
  WORKSPACE_SLACK_BOT_CHANNEL: ACT_USE.WRITE,
  WORKSPACE_MEMBERS_FOLLOW: ACT_USE.READ,
  WORKSPACE_MEMBERS_RETRY: ACT_USE.READ,
  WORKSPACE_INTEGRATIONS_FOLLOW: ACT_USE.READ,
  WORKSPACE_INTEGRATIONS_RETRY: ACT_USE.READ,
  WORKSPACE_SLACK_CHANNELS_FOLLOW: ACT_USE.READ,
  WORKSPACE_SLACK_CHANNELS_RETRY: ACT_USE.READ,
  WORKSPACE_INVITATIONS_FOLLOW: ACT_USE.READ,
  WORKSPACE_INVITATIONS_RETRY: ACT_USE.READ,
  WORKSPACE_MEMBER_REMOVE: ACT_USE.WRITE,
  WORKSPACE_MEMBER_ROLE: ACT_USE.WRITE,
  WORKSPACE_TRANSFER: ACT_USE.WRITE,
  WORKSPACE_LEAVE: ACT_USE.WRITE,
  WORKSPACE_DELETE: ACT_USE.WRITE,
  WORKSPACE_PHOTO_SET: ACT_USE.WRITE,
  WORKSPACE_SLUG_SET: ACT_USE.WRITE,
  WORKSPACE_TOKEN_REPOSITORIES_FOLLOW: ACT_USE.READ,
  WORKSPACE_TOKEN_REPOSITORIES_RETRY: ACT_USE.READ,
  WORKSPACE_TOKEN_REPOSITORY_SET: ACT_USE.WRITE,
  WORKSPACE_ENVIRONMENT_LIST: ACT_USE.FETCH,
  WORKSPACE_ENVIRONMENT_PUT: ACT_USE.WRITE,
  WORKSPACE_ENVIRONMENT_DELETE: ACT_USE.WRITE,
  WORKSPACE_ENVIRONMENT_SAVE: ACT_USE.WRITE,
  WORKSPACE_SANDBOX_SETUP_READ: ACT_USE.FETCH,
  WORKSPACE_INSTALL_SCRIPT_PUT: ACT_USE.WRITE,
  WORKSPACE_REPOSITORY_SETUP_PUT: ACT_USE.WRITE,
  WORKSPACE_RUN_ACTIONS_PUT: ACT_USE.WRITE,
  WORKSPACE_SANDBOX_SIZE_READ: ACT_USE.FETCH,
  WORKSPACE_SANDBOX_SIZE_PUT: ACT_USE.WRITE,
  WORKSPACE_BILLING_STATUS: ACT_USE.FETCH,
  WORKSPACE_BILLING_SETUP: ACT_USE.WRITE,
  WORKSPACE_BILLING_PORTAL: ACT_USE.WRITE,
  WORKSPACE_MACHINES_READ: ACT_USE.FETCH,
} as const satisfies Record<keyof typeof PORT_ACT_KIND, ActUse>;

/**
 * The port kinds the platform shell answers itself, because they reach its
 * windows, ports, and system, one spread per domain, in alphabetical order;
 * the host's procedures answer every other.
 */
export const PLATFORM_PORT_ACT_KIND = {
  ...BROWSER_LIVE_ACT_KIND,
  ...CLI_ACT_KIND,
  ...MAC_APP_ACT_KIND,
  ...MAC_PHOTO_ACT_KIND,
  ...MAC_RESOURCES_ACT_KIND,
  ...MAC_SHELL_ACT_KIND,
  ...MAC_TERMINAL_ACT_KIND,
  ...TERMINAL_ACT_KIND,
  ...UPDATE_ACT_KIND,
  ...WINDOW_SURFACE_ACT_KIND,
} as const;

export type PlatformPortActKind =
  (typeof PLATFORM_PORT_ACT_KIND)[keyof typeof PLATFORM_PORT_ACT_KIND];

/**
 * The handshake that hands a window's act port to main, as oRPC's Electron
 * adapter has it: the page posts one end of a channel to its own window with
 * `REQUEST`, and the preload forwards it to main on `CHANNEL`.
 */
export const ACT_PORT = {
  REQUEST: "app:act-port",
  CHANNEL: "app:act-port",
} as const;

/** A window message as the preload hears it: what was posted, by whom, and the ports it carried. */
export interface ActPortMessage<Port, Source> {
  readonly data: unknown;
  readonly source: Source | null;
  readonly ports: readonly Port[];
}

/**
 * The preload's listener for the page's act port: the first port the page
 * posts to itself with the handshake is forwarded to main, and every later
 * one is ignored, so one page holds one port for its life. A reload runs the
 * preload again, and the new page forwards its own.
 */
export function actPortForwarder<Port, Source>(
  self: Source,
  forward: (port: Port) => void,
): (message: ActPortMessage<Port, Source>) => void {
  let forwarded = false;

  return (message) => {
    if (forwarded || message.source !== self || message.data !== ACT_PORT.REQUEST) return;
    const [port] = message.ports;

    if (port === undefined) return;
    forwarded = true;
    forward(port);
  };
}
