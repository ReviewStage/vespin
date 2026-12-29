---
title: AI coding agents for engineering teams
description: Who can see, steer, and pay for a coding agent in ten tools a team can share, and what to check before you pick one.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Can two people steer the same coding agent?
    a: Yes, in Claude Tag, Grok Build, Devin, Amp, Capy, Superconductor, Warp, and Vespin. In GitHub Copilot's Slack app, anyone in the conversation can add input, but steering takes write access to every repository in the session. A shared Claude Code cloud session is a link for reading.
  - q: Whose plan pays when a teammate messages my agent?
    a: It depends on the tool. Amp bills the thread's owner, and Vespin uses the plan of whoever started the agent. Grok Build bills the person who sent the message when the agent was started from a shared place like Slack. Claude Tag bills the organization for work in a channel.
  - q: Which tools let a team run Claude Code and Codex together?
    a: Superconductor, Warp, and Vespin run both. GitHub Copilot can also hand work to Anthropic's and OpenAI's agents. In Warp Factories, running Claude Code and Codex takes the Scale or Enterprise plan.
  - q: Do we still need pull request review?
    a: Yes. Seeing a teammate's agent work doesn't replace reading its diff. Protect your default branch on GitHub so an agent can't push to it, whichever tool you use.
---

A coding agent works for a team when a teammate can open it, see what it did, and tell it what to do next. The ten tools below differ most on who can steer an agent and who pays when they do.

We build Vespin, one of the ten. We checked every tool against its own docs and pricing page on December 29, 2026, but we haven't run all of them side by side.

## The tools side by side

| Tool | Agents | Who can steer | Team price |
| --- | --- | --- | --- |
| [Claude Tag](https://claude.com/docs/claude-tag/overview) | Claude | Anyone in the Slack channel, unless an Owner restricts it | [Usage, on a Team or Enterprise plan](https://claude.com/docs/claude-tag/overview) |
| [Codex cloud](https://learn.chatgpt.com/docs/third-party/slack) | Codex | The account that runs the task | [Business: $20/user/mo, billed yearly](https://learn.chatgpt.com/docs/pricing) |
| [GitHub Copilot](https://docs.github.com/en/copilot/how-tos/copilot-integrations/integrate-cloud-agent-with-slack) | Copilot, [Claude, Codex](https://docs.github.com/en/copilot/concepts/agents/about-third-party-agents) | People with write access to the repository | [Business: $19/user/mo](https://docs.github.com/en/copilot/get-started/plans) |
| [Grok Build](https://docs.grok.com/build/agents-window/cloud-agent) | Grok Build | Teammates with repository access; an admin can limit it | [From $30/user/mo](https://docs.grok.com/build/agents-window/account/teams/pricing) |
| [Devin](https://docs.devin.ai/release-notes/2026) | Devin | People the session is shared with | [$80/mo for up to 100 members](https://devin.ai/pricing) |
| [Amp](https://ampcode.com/docs/collaborate/multiplayer) | Amp | Workspace members, while multiplayer is on | [No team fee; each member picks a tier](https://ampcode.com/pricing) |
| [Capy](https://docs.capy.ai/admin/security) | Capy | Anyone who can see the thread | [From $20/mo, unlimited members](https://capy.ai/pricing) |
| [Superconductor](https://superconductor.com/docs/implementations/chat) | Claude Code, Codex, Amp, Antigravity, more | Everyone in the workspace except Viewers | [Free for 4 members; Pro from $50/mo for up to 40](https://superconductor.com/docs/pricing) |
| [Warp](https://docs.warp.dev/platform/integrations/slack/) | Warp's agent, [Claude Code, Codex, Pi](https://docs.warp.dev/agent-platform/cloud-agents/harnesses) | People you share the session with | [Free for 10 seats; Business from $45/user/mo](https://www.warp.dev/pricing) |
| [Vespin](https://vespin.dev/docs/handoff) | Claude Code, Codex, Antigravity, Grok Build | Anyone who can open the agent, with a few exceptions | Free; bring your own plan or API key |

These prices cover different things. Some include model usage, some include cloud machines, and some include neither, so compare what a month of your own work would cost.

## Shared workspaces

In a shared workspace, your teammate's agent is something you can open without asking for a link. Capy, Superconductor, and Vespin work this way, and Amp [shares threads in workspace projects by default](https://ampcode.com/docs/enterprise/workspace-thread-visibility-controls). Copilot's cloud sessions are [visible to anyone with access to the repository](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents/manage-and-track-agents).

Claude Code's cloud sessions start private. You can [share one with your organization](https://code.claude.com/docs/en/share-sessions), and teammates who can access its repositories can read it, including messages added later. That's enough for showing someone what happened. For steering an agent together, Anthropic's docs [point you to Claude Tag](https://code.claude.com/docs/en/claude-projects).

## Slack and Slack-style threads

If your team already lives in Slack, start there. With Claude Tag, a session [belongs to everyone in its thread](https://claude.com/docs/claude-tag/concepts/how-it-works), so a colleague can redirect it by replying. It replaced the older Claude Code app for Slack, and it isn't on Pro or Max.

Read the permissions before you add a bot to a busy channel. Copilot takes the whole thread as context, including messages from people who can't start a session themselves. ChatGPT can send a Slack request to Codex cloud, but its reply in the channel [doesn't give everyone there access to the task](https://learn.chatgpt.com/docs/third-party/slack).

Slack threads get hard to follow once you have several agents running. You see replies, but not which task each one belongs to or which pull request came out of it. Capy and Vespin have threads of their own and connect to Slack too.

## Long-lived managers

A normal agent does one task and stops. A manager stays around, owns an area like billing or iOS, starts other agents, and remembers what you told it last week. If three people all ask for changes to billing, they can ask the same manager.

Vendors use different names for this:

| Tool | Name | Who it's for |
| --- | --- | --- |
| Capy | [Captain](https://docs.capy.ai/captains) | Everyone who can see its project, or people you add |
| Devin | [Bot](https://docs.devin.ai/work-with-devin/bots) | Private to its creator until shared |
| Superconductor | [Team assistant](https://superconductor.com/docs/workspaces/team-assistants) | Everyone in the workspace |
| Amp | [Space](https://ampcode.com/docs/spaces) | Whoever you share it with |
| Vespin | [manager](https://vespin.dev/docs/managers) | Everyone in the workspace, only you, or people you add |

A shared manager also shares what it knows and what it can reach. Devin's docs say anyone you add to a Bot [can read what it remembers and use every account it holds](https://docs.devin.ai/work-with-devin/bots/access-and-security). In Vespin, anyone with access to a manager can have it use the connections its owner left on. Give it only the accounts the whole group should have.

## Decision inboxes

With ten agents running, someone has to notice when one is stuck. A decision inbox lists the questions that need a person, so nobody opens ten transcripts to find them.

In Vespin, an agent posts a decision, a to-do, a form, or a question to the [Inbox](https://vespin.dev/docs/inbox). It's addressed to one person, but for most agents anyone in the workspace can answer, so work doesn't stop when that person is out. Agents under a manager ask the manager first. Capy marks a thread [Needs you](https://docs.capy.ai/threads#needs-you) and puts the request in the chat. Claude Code's Projects, in public beta, list threads under [Waiting on you](https://code.claude.com/docs/en/claude-projects).

The catch is that agents ask too much or too little until you tell them what to decide alone. Write that down in their instructions.

## Permissions and visibility

Ask four questions about any tool on this page.

1. Who can open an agent by default? New work in Capy is visible to the whole organization unless you choose private. Grok Build lets admins [pick the default](https://docs.grok.com/build/agents-window/cloud-agent/settings#chat-visibility) and lock it. In Vespin, anyone in the workspace can open an agent unless it's under a manager with limited access.
2. Does the tool check repository access? Grok Build and Copilot do. A teammate who can't read the repository can't open the agent.
3. Whose credentials does it use? Claude Tag uses service accounts an admin set up. In Vespin, an agent uses the integrations of the person who started it, no matter who messages it.
4. Can everyone reach the machine? While multiplayer is on in Amp, everyone who can contribute [can reach the thread's secrets and files](https://ampcode.com/docs/collaborate/multiplayer), though only the owner can open its terminal.

Approvals are a separate setting. Vespin agents start on [Full access](https://vespin.dev/docs/permissions), which asks for nothing. You can switch Claude Code and Codex agents to ask first.

## Which one to pick

Pick Claude Tag if your team is on a Claude Team or Enterprise plan and wants to work from Slack. Pick Copilot if GitHub permissions should decide who can do what. Codex cloud is enough if each person runs their own tasks and the team meets at the pull request.

If you want one flat bill, look at Devin, Capy, and Superconductor. If your team uses both Claude Code and Codex, look at Superconductor, Warp, and Vespin. For everyone working at their own desk, [a local app](run-coding-agents-in-parallel.md#apps-that-run-agents-on-your-machine) costs less and has less to set up.

Before you pay, try it with two people on a test repository. Have one start an agent and the other redirect it. Then check whose plan was charged, whose name is on the pull request, and what the second person could see.

## What Vespin does, and what it doesn't

Vespin is a Slack-style workspace and decision inbox for coding agents. Each person gets a private Chief of Staff that delegates work to agents, and the team shares managers, tasks, and [memory](https://vespin.dev/docs/memory). It runs on macOS and the web, and it's open source under Apache-2.0.

You bring your own Claude, ChatGPT, or Google AI plan, or an API key. When you message a teammate's agent, their plan pays, so fork it if you want to use yours. Vespin doesn't check a teammate's GitHub access before they open an agent. If part of your team can't see some repositories, a tool that checks is a better fit.
