import { DESKTOP_DOWNLOAD_URL, REPOSITORY_URL } from "@repo/features/desktop-download";
import { PANEL_PATH } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { code, type FaqEntry, link, list, paragraph } from "./faq";

const P = PRODUCT_NAME;

const DOCS = {
  HOME: "/docs",
  INSTALL: "/docs/install",
  QUICKSTART: "/docs/quickstart",
  MANAGERS: "/docs/managers",
  TASKS: "/docs/tasks",
  INBOX: "/docs/inbox",
  MEMORY: "/docs/memory",
  PULL_REQUESTS: "/docs/pull-requests",
  PERMISSIONS: "/docs/permissions",
  MOVE: "/docs/move-to-vespin",
  CLOUD_ENVIRONMENT: "/docs/cloud-environment",
  MACHINES: "/docs/machines",
  HANDOFF: "/docs/handoff",
  PORTS: "/docs/ports-and-terminal",
  INTEGRATIONS: "/docs/integrations",
  MCP: "/docs/vespin-mcp",
  MCP_TOOLS: "/docs/mcp-tools",
  CLI: "/docs/cli",
  AUTOMATIONS: "/docs/automations",
  SLACK: "/docs/slack",
  SENTRY: "/docs/sentry",
  VOICE: "/docs/voice-calls",
  SHORTCUTS: "/docs/shortcuts",
} as const;

const SITE = {
  COMPUTER_USE: "/changelog/0.52.0",
  GOALS: "/changelog/0.47.0",
  CHANGELOG: "/changelog",
  PRIVACY: "/privacy",
  ISOLATION: "/guides/how-vespin-isolates-coding-agents",
  WHERE_AGENTS_RUN: "/guides/where-vespin-agents-run",
} as const;

const LICENSE_URL = `${REPOSITORY_URL}/blob/main/LICENSE`;

export const HOME_FAQ: readonly FaqEntry[] = [
  {
    id: "what-is-vespin",
    question: `What is ${P}?`,
    answer: [
      paragraph(
        `${P} is a workspace where a team and its coding agents work through tasks together. It runs as a Mac app and a web app, with a CLI and an MCP server for other tools.`,
      ),
      paragraph(
        "Each member has a private Chief of Staff to message, and ",
        link("Managers", DOCS.MANAGERS),
        " own areas of work such as releases or the backend. Either one starts coding agents (Claude Code, Codex, Cursor, or Gemini) on a ",
        link("task", DOCS.TASKS),
        ". Each agent works in its own cloud sandbox or on ",
        link("one of your machines", DOCS.MACHINES),
        ", opens a pull request on GitHub, and posts to your ",
        link("Inbox", DOCS.INBOX),
        " when it needs a decision, a to-do, a form, or an answer from you, or has a notice for you.",
      ),
    ],
  },
  {
    id: "features",
    question: `What features does ${P} include?`,
    answer: [
      list(
        [
          link("Chief of Staff and Managers", DOCS.MANAGERS),
          " — long-lived agents that own an area, remember it, and start and follow coding agents for you.",
        ],
        [
          link("Tasks", DOCS.TASKS),
          " — one piece of work with its description, sub-tasks, agents, pull requests, pages, and Inbox threads.",
        ],
        [
          link("Inbox", DOCS.INBOX),
          " — the threads agents post when they need a decision, a to-do, a form, or an answer from you, or have a notice for you.",
        ],
        [
          link("Memory", DOCS.MEMORY),
          " — the workspace's shared list of settled facts that every agent recalls in later tasks.",
        ],
        [
          link("Pull requests", DOCS.PULL_REQUESTS),
          " — review comments, checks, and a diff split into chapters, then merge, inside the app.",
        ],
        [
          link("Permissions", DOCS.PERMISSIONS),
          " — three modes (Ask for approval, Approve for me, Full access) that set what an agent asks before doing.",
        ],
        [
          link("Cloud environment", DOCS.CLOUD_ENVIRONMENT),
          " — the sandbox size, variables, and setup scripts every cloud agent in the workspace starts with.",
        ],
        [
          link("Your own machines", DOCS.MACHINES),
          " — run agents on your Macs and Linux servers through vespin-host instead of the cloud.",
        ],
        [
          link("Handoff", DOCS.HANDOFF),
          " — message a teammate's agent, or fork or continue it as your own agent on your plan.",
        ],
        [
          link("Ports and terminal", DOCS.PORTS),
          " — forward a cloud agent's dev server to your Mac, share it as a team link, or open a terminal on its files.",
        ],
        [
          link("Integrations", DOCS.INTEGRATIONS),
          " — give agents the tools of your accounts at services such as Linear, Notion, Sentry, or Stripe, and your own MCP servers.",
        ],
        [
          link(`${P} MCP`, DOCS.MCP),
          ` — a remote MCP server that lets Claude Code, Codex, Cursor, VS Code, Claude, or ChatGPT work with ${P}.`,
        ],
        [
          link("CLI", DOCS.CLI),
          " — the vespin command for tasks, agents, Managers, pull requests, the Inbox, and memory from a terminal.",
        ],
        [
          link("Automations", DOCS.AUTOMATIONS),
          " — start an agent on a schedule, on a GitHub, Sentry, or Slack event, or from a webhook.",
        ],
        [
          link("Slack", DOCS.SLACK),
          ` — mention @${P} or DM the bot to start an agent, which answers in Slack.`,
        ],
        [
          link("Sentry", DOCS.SENTRY),
          " — send a Sentry organization's alerts and new issues to automations that start agents on fixes.",
        ],
        [
          link("Voice calls", DOCS.VOICE),
          " — talk to an agent instead of typing, on your own OpenAI API key.",
        ],
        [
          link("Computer use", SITE.COMPUTER_USE),
          " — an agent sees, clicks, and types in the Mac apps you allow.",
        ],
        [
          link("Goals", SITE.GOALS),
          " — type /goal on Claude Code or Codex to give an agent a goal to work toward.",
        ],
        [
          link(`Move to ${P}`, DOCS.MOVE),
          " — a prompt that moves your repository's agent rules and skills to where agents here read them.",
        ],
        [
          link("Keyboard shortcuts", DOCS.SHORTCUTS),
          " — every shortcut in the Mac app and on the web.",
        ],
      ),
    ],
  },
  {
    id: "get-started",
    question: `What is the fastest way to get started with ${P}?`,
    answer: [
      paragraph(
        link("Download the Mac app", DESKTOP_DOWNLOAD_URL),
        " (Apple silicon, macOS 14 or newer) or open the ",
        link("web app", PANEL_PATH),
        ", and sign in with Google or GitHub. Then connect a model provider and GitHub, as ",
        link("Install", DOCS.INSTALL),
        " describes, and send your first task to your Chief of Staff, as ",
        link("Quickstart", DOCS.QUICKSTART),
        " walks through.",
      ),
      list(
        [
          "CLI: ",
          code("npm i -g vespin"),
          " (Node 20 or later), or ",
          code("npx vespin"),
          ". See ",
          link("CLI", DOCS.CLI),
          ".",
        ],
        [
          "Your own machine: ",
          code("curl -fsSL https://vespin.dev/install.sh | sh"),
          " installs vespin-host on a Mac or Linux server. See ",
          link("Machines", DOCS.MACHINES),
          ".",
        ],
        ["Source: ", link("ReviewStage/vespin on GitHub", REPOSITORY_URL), "."],
      ),
    ],
  },
  {
    id: "coding-agents",
    question: `Which coding agents does ${P} support?`,
    answer: [
      paragraph(
        "Claude Code, Codex, Cursor, and Gemini. You pick the coding agent and its model for each agent you start.",
      ),
      list(
        ["Claude Code runs on a Claude plan or an Anthropic API key."],
        ["Codex runs on a ChatGPT plan or an OpenAI API key."],
        ["Gemini runs on a Google AI plan or a Gemini API key."],
        ["Cursor runs on a Cursor API key."],
      ),
      paragraph("See ", link("Connect a provider", `${DOCS.INSTALL}#connect-a-provider`), "."),
    ],
  },
  {
    id: "platforms",
    question: `Which platforms does ${P} run on?`,
    answer: [
      list(
        [link("Mac app", DESKTOP_DOWNLOAD_URL), ": Apple silicon on macOS 14 or newer."],
        [
          link("Web app", PANEL_PATH),
          " in a browser, which also works on a phone. It opens the same workspace as the Mac app.",
        ],
        [
          link("CLI", DOCS.CLI),
          ": any system with Node 20 or later, or a bundled build for macOS on Apple silicon and Linux on x64 or arm64.",
        ],
        [
          link("vespin-host", DOCS.MACHINES),
          " to run agents on your own machine: Linux on x64 or arm64 with systemd, WSL2 on Windows, or an Apple silicon Mac on macOS 13.5 or later.",
        ],
        [
          "Cloud agents run in Ubuntu sandboxes we host. See ",
          link("Cloud environment", DOCS.CLOUD_ENVIRONMENT),
          ".",
        ],
      ),
    ],
  },
  {
    id: "integrations",
    question: `Which integrations does ${P} support?`,
    answer: [
      paragraph(
        "Each member connects their own accounts in Settings › Connected accounts, and agents use those tools as that member: Executor, GitHub, Gmail, Google Calendar, Google Drive, Granola, Linear, Mercury, Neon, Notion, PostHog, Resend, Sentry, Slack, Stripe, Supabase, Vercel, and Y Combinator. Which services you see can depend on your account. You can also add any remote MCP server by its URL. See ",
        link("Integrations", DOCS.INTEGRATIONS),
        ".",
      ),
      paragraph(
        "A workspace connects GitHub for repositories, the ",
        link("Slack", DOCS.SLACK),
        " bot, and ",
        link("Sentry", DOCS.SENTRY),
        " for alerts in Settings › Workspace.",
      ),
    ],
  },
  {
    id: "pricing",
    question: `How much does ${P} cost?`,
    answer: [
      paragraph(
        `The Mac app, web app, CLI, and vespin-host are free, and the code is open source under the `,
        link("Apache License 2.0", LICENSE_URL),
        ".",
      ),
      list(
        [
          `Model usage: agents run on your own Claude, ChatGPT, or Google AI plan, or your own Anthropic, OpenAI, Cursor, or Gemini API key, and ${P} doesn't bill for model usage. Your provider bills your plan or key.`,
        ],
        [
          "Cloud sandboxes: each workspace includes $10 of sandbox usage a month. Usage past that is billed at the end of the month to the card set up in Settings › Billing, priced by vCPU-hour, memory GB-hour, and GB transferred, by region, from $0.128 per vCPU-hour, $0.0212 per GB-hour, and $0.15 per GB.",
        ],
        [
          "Your own machines: agents on a Mac or server running vespin-host don't use cloud sandboxes. See ",
          link("Machines", DOCS.MACHINES),
          ".",
        ],
        ["Voice calls run on your own OpenAI API key. See ", link("Voice calls", DOCS.VOICE), "."],
      ),
    ],
  },
  {
    id: "limits",
    question: `What usage limits does ${P} have?`,
    answer: [
      list(
        [
          "A cloud sandbox has 2 vCPUs and 4 GB of memory by default, and owners and admins can raise it to 4 vCPUs and 8 GB or 8 vCPUs and 16 GB. It stops after 5 minutes idle or 24 hours after it starts, and is deleted after 7 days unused. See ",
          link("Cloud environment", DOCS.CLOUD_ENVIRONMENT),
          ".",
        ],
        [
          "Once a workspace uses its included $10 of sandbox usage in a month, new cloud agents need a card in Settings › Billing.",
        ],
        [
          "A scheduled automation runs at most every 15 minutes, and a webhook body can be up to 64 KB. See ",
          link("Automations", DOCS.AUTOMATIONS),
          ".",
        ],
        [
          "A memory is up to 400 characters, and a workspace keeps up to 1,000. See ",
          link("Memory", DOCS.MEMORY),
          ".",
        ],
        [
          "Your model provider's own plan limits and rate limits apply to the agents that run on it.",
        ],
      ),
    ],
  },
  {
    id: "own-subscription",
    question: "Can I use my Claude, ChatGPT, or Google AI subscription?",
    answer: [
      paragraph(
        "Yes. In Settings › Agents, connect a plan: Claude Code signs in with a token from ",
        code("claude setup-token"),
        ", Codex with your ChatGPT account, and Gemini with your Google account. You can paste an Anthropic, OpenAI, Cursor, or Gemini API key instead. A message to a teammate's agent runs on that teammate's plan. See ",
        link("Connect a provider", `${DOCS.INSTALL}#connect-a-provider`),
        " and ",
        link("Handoff", DOCS.HANDOFF),
        ".",
      ),
    ],
  },
  {
    id: "own-machines",
    question: "Can I run agents on my own Mac or Linux server?",
    answer: [
      paragraph(
        "Yes. Run ",
        code("curl -fsSL https://vespin.dev/install.sh | sh"),
        " on the machine to install vespin-host, which needs no Mac app, updates itself, and appears in your workspace. An Apple silicon Mac or a Linux server with KVM runs each agent in a VM of its own; other machines run each agent in its own folder. Pick it with the Machine chip when you start an agent. See ",
        link("Machines", DOCS.MACHINES),
        " and ",
        link("Where agents run", SITE.WHERE_AGENTS_RUN),
        ".",
      ),
    ],
  },
  {
    id: "slack",
    question: "Can I start coding agents from Slack?",
    answer: [
      paragraph(
        `Yes. An owner or admin connects the Slack bot in Settings › Workspace. Then mention @${P} in a thread or DM the bot, and it starts an agent on a new task in the repository the message, channel, or workspace names. The agent answers in Slack. See `,
        link("Slack", DOCS.SLACK),
        ".",
      ),
    ],
  },
  {
    id: "mcp",
    question: `Can I use ${P} from Claude Code, Codex, or Cursor?`,
    answer: [
      paragraph(
        "Yes. Add the MCP server ",
        code("https://vespin.dev/api/mcp"),
        ", which signs in with OAuth, to Claude Code, Codex, Cursor, VS Code, Claude, or ChatGPT. Or run ",
        code("npx vespin mcp install claude-code"),
        " (or codex, or copilot) to install a plugin with the server and a skill. Its tools cover workspaces, tasks, agents, the Inbox, pull requests, comments, repositories, the cloud environment, skills, automations, memory, and integrations. See ",
        link(`${P} MCP`, DOCS.MCP),
        " and ",
        link("MCP tools", DOCS.MCP_TOOLS),
        ".",
      ),
    ],
  },
  {
    id: "cli",
    question: `Does ${P} have a command-line interface?`,
    answer: [
      paragraph(
        "Yes. Install it with ",
        code("npm i -g vespin"),
        ", then run ",
        code("vespin"),
        " to create and list tasks, start and message agents, manage Managers, read pull requests, answer the Inbox, keep memories, and set up automations. See ",
        link("CLI", DOCS.CLI),
        ".",
      ),
    ],
  },
  {
    id: "automations",
    question: "Does it support scheduled and event-triggered agents?",
    answer: [
      paragraph(
        "Yes. An automation starts an agent with your prompt when its trigger fires: a schedule (hourly to weekly, a date, or cron), a GitHub event such as a pull request opened or checks failed, a Sentry alert or new issue, a Slack message, or a webhook. Each run gets its own task. Open Automations (⇧⌘U) and click New automation, or ask an agent to set one up. See ",
        link("Automations", DOCS.AUTOMATIONS),
        ".",
      ),
    ],
  },
  {
    id: "pull-requests",
    question: `Can I review and merge pull requests in ${P}?`,
    answer: [
      paragraph(
        "Yes. An agent opens its pull request on GitHub as you, and the Pull request tab beside it shows the conversation, the checks, and the diff split into chapters with a risk and a summary each. Review and merge there, or turn on auto-merge. GitHub reviews, comments, and checks wake the agent. See ",
        link("Pull requests", DOCS.PULL_REQUESTS),
        ".",
      ),
    ],
  },
  {
    id: "approvals",
    question: "Can I approve what an agent does before it does it?",
    answer: [
      paragraph(
        "Yes. In Ask for approval, the agent stops and waits in its transcript for you: a Claude Code agent before every file edit and shell command outside the commands you always allow, and a Codex agent before writing outside its checkout or using the network. In Approve for me, Claude Code asks only before actions it flags as unsafe, and Codex's own review answers for you. Full access asks before nothing. A Cursor agent runs on Approve for me or Full access. See ",
        link("Permissions", DOCS.PERMISSIONS),
        ".",
      ),
    ],
  },
  {
    id: "teammates",
    question: "Can my teammates see and pick up my agents?",
    answer: [
      paragraph(
        "Yes. Anyone in the workspace can open a teammate's agent and message it, which runs on its starter's plan. Fork to new agent or Continue in new agent moves the work onto your own plan. See ",
        link("Handoff", DOCS.HANDOFF),
        ".",
      ),
    ],
  },
  {
    id: "preview",
    question: "Can I preview what a cloud agent is building?",
    answer: [
      paragraph(
        "Yes. In the Mac app, open a port the agent's sandbox listens on to forward it to localhost, or share it as a team link that signed-in members can open. You can also open a terminal on its files. See ",
        link("Ports and terminal", DOCS.PORTS),
        ".",
      ),
    ],
  },
  {
    id: "voice",
    question: "Can I talk to an agent by voice?",
    answer: [
      paragraph(
        "Yes. When an agent's message box is empty, press Talk to call it, in the Mac app or on the web. Calls run on your own OpenAI API key, added in Settings › Agents. See ",
        link("Voice calls", DOCS.VOICE),
        ".",
      ),
    ],
  },
  {
    id: "move",
    question: "Can I bring my existing AGENTS.md and skills?",
    answer: [
      paragraph(
        "Yes. Send the Move prompt to an agent on your repository: it adds your project rules to AGENTS.md, saves each reusable workflow as a skill in .agents/skills/, and opens a pull request. Agents here read skills from .agents/skills/ and .claude/skills/. See ",
        link(`Move to ${P}`, DOCS.MOVE),
        ".",
      ),
    ],
  },
  {
    id: "open-source",
    question: `Is ${P} open source?`,
    answer: [
      paragraph(
        "Yes. The Mac app, web app, CLI, vespin-host, and the service behind them are in one repository, ",
        link("ReviewStage/vespin", REPOSITORY_URL),
        ", under the ",
        link("Apache License 2.0", LICENSE_URL),
        ". Releases are listed in the ",
        link("Changelog", SITE.CHANGELOG),
        ".",
      ),
    ],
  },
  {
    id: "training",
    question: `Does ${P} train AI models on my code?`,
    answer: [
      paragraph(
        "No. We don't use your code or conversations to train AI models. Each cloud agent runs in its own sandbox, and your agents' model calls go to the providers on your own plans and keys. See the ",
        link("Privacy Policy", SITE.PRIVACY),
        " and ",
        link("How agents are isolated", SITE.ISOLATION),
        ".",
      ),
    ],
  },
];
