---
title: Vespin vs Cursor (now Grok Build)
description: "Cursor, which its site now calls Grok Build, is an editor, an Agents Window, a terminal app, and cloud agents, all running its own agent: its own models from your plan's usage pool, and Claude or Gemini at API list price. Vespin runs Claude Code and Codex on your own Claude or ChatGPT plan. Here's how they differ."
published: 2026-11-30
updated: 2026-11-30
related: [run-coding-agents-in-parallel, where-vespin-agents-run, how-vespin-isolates-coding-agents]
faq:
  - q: Is Cursor now Grok Build?
    a: "Its site says so. SpaceX [completed its acquisition of Cursor](https://cursor.com/blog/joining-spacex) on August 14, 2026, [cursor.com](https://cursor.com) now opens with \"Cursor is now Grok Build\", and its docs and pricing moved to [docs.grok.com](https://docs.grok.com/build/agents-window/get-started/quickstart) and [grok.com](https://grok.com/pricing). The downloads, `@Cursor` in Slack and Linear, and cursor.com/agents still use the Cursor name."
  - q: Can Cursor use my Claude plan?
    a: "No. Claude and Gemini models aren't part of a plan's included usage. On Premium and above they're [billed at the model's API list price](https://docs.grok.com/build/agents-window/models-and-pricing) from your prepaid credit, and Free and Plus don't include them. Vespin runs Claude Code on your Claude plan or an Anthropic API key."
  - q: Which plans include cloud agents?
    a: "Grok Build's docs say [Premium and higher, Teams, Enterprise, or a legacy paid plan](https://docs.grok.com/build/agents-window/cloud-agent). Free and Plus don't. Premium is [$30 a month](https://grok.com/pricing)."
  - q: Does Vespin run Cursor's agent?
    a: No. Vespin runs Claude Code and Codex.
---

Cursor is a coding agent product, and since SpaceX acquired it, its site calls it Grok Build. It's an editor with an Agents Window, a terminal app, and cloud agents, all running Cursor's own agent on a menu of models: Grok Build's own from your plan's usage pool, and third-party ones like Claude at API list price. Vespin runs Anthropic's Claude Code and OpenAI's Codex on your own Claude or ChatGPT plan or API key, in a cloud sandbox for each agent or on your own machines, with one workspace and inbox for a team. The question is whether you want Cursor's agent and model menu on one bill, or the vendors' own agents on the plans you already pay for.

We build Vespin, so read this with that in mind. We checked every Cursor fact below on its own pages on November 30, 2026, and we link each one. Those pages now live on docs.grok.com and grok.com.

## At a glance

| | Cursor (Grok Build) | Vespin |
| --- | --- | --- |
| What it is | A coding agent with its own editor | A workspace that runs coding agents |
| Where it runs | A [desktop app for macOS, Windows, and Linux](https://docs.grok.com/build/agents-window/get-started/quickstart), a [terminal app](https://docs.grok.com/build/modes-and-commands), SSH hosts, and [cloud VMs](https://docs.grok.com/build/agents-window/cloud-agent) | A [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) per agent, your Mac, or a Linux machine you add; opened from a Mac app or a web app |
| Agent | Cursor's agent | Claude Code, Codex |
| Models | Grok models, Cursor's Composer, and [third-party models such as Claude and Gemini](https://docs.grok.com/build/agents-window/models-and-pricing) | Claude models through Claude Code, OpenAI models through Codex |
| Model billing | [Your plan's usage pool](https://docs.grok.com/build/agents-window/models-and-pricing); third-party models at API list price | Your own Claude or ChatGPT plan, or an API key |
| Price | [Free, Plus $8, Premium $30, Super $100, Ultra $200 a month](https://grok.com/pricing); cloud agents from Premium | Free app. $10 of cloud usage a month included per workspace; usage past that needs billing set up |
| Parallel agents | The [Agents Window](https://docs.grok.com/build/agents-window/agent/agents-window), the terminal app's [agent dashboard](https://docs.grok.com/build/features/dashboard), and cloud agents | Tasks with many agents and sub-tasks, and Managers that start and follow agents |
| Start work from | The app, the terminal, cursor.com/agents, an iOS app, Slack, Linear, GitHub, Bitbucket, and an API ([docs](https://docs.grok.com/build/agents-window/cloud-agent)) | Mac app, web app, Slack, and automations on a schedule or a GitHub or Sentry event |
| Git hosts for cloud work | [GitHub, GitLab, Bitbucket Cloud, Azure DevOps](https://docs.grok.com/build/agents-window/cloud-agent) | GitHub |
| Source | Proprietary | Open source, Apache-2.0 |

## Whose agent, and which bill

Cursor runs its own agent harness everywhere: in the editor, the Agents Window, the terminal, and the cloud. You choose a model from its list, and usage counts against your plan at that model's rate. Paid plans include a weekly pool for Grok Build's included models. Claude and Gemini aren't in that pool, and on Premium and above they cost the [model's API list price](https://docs.grok.com/build/agents-window/models-and-pricing) from your first request, paid from prepaid credit.

Vespin runs Claude Code and Codex themselves, the agents Anthropic and OpenAI ship, with their own tools and behavior. In the cloud they run on the Claude or ChatGPT plan or API key you connect, and on your own machine on the login already there. Either way, their usage counts toward that plan as it would on your laptop. You can add several plans and keys, and a turn starts on the first with room. The app is free, and so are agents on your own machines. Each workspace gets $10 of cloud usage a month, and usage past that needs billing set up.

## Where the work runs

Cursor's [Agents Window](https://docs.grok.com/build/agents-window/agent/agents-window) runs agents in parallel on your machine, on remote SSH hosts, and in the cloud, and you can switch back to the editor at any time. The terminal app's [agent dashboard](https://docs.grok.com/build/features/dashboard) groups sessions by whether they need input, are working, or are done. Each [cloud agent](https://docs.grok.com/build/agents-window/cloud-agent) runs in an isolated VM, set up by the agent itself, from a snapshot, or from a Dockerfile, and can reach private networks through Tailscale.

Each Vespin cloud agent gets its own Linux sandbox with a checkout of your repository, set up by your workspace's install and setup scripts. See [How Vespin isolates coding agents](how-vespin-isolates-coding-agents.md). An agent can also run on your Mac or a Linux server you add, and you can move one from the cloud to your Mac mid-task. See [Where Vespin agents run](where-vespin-agents-run.md).

## Working as a team

Cursor's cloud agents start from where a team already talks: `@Cursor` in Slack or Linear, or a comment on a GitHub pull request or issue.

Vespin's workspace is shared: teammates see each other's tasks and agents, can message an agent, and can fork one to carry on with their own plan. When an agent needs a decision, an answer, a to-do done by hand, or a review, it posts a thread to your inbox. A Manager, a long-lived agent you hand work to, starts and follows agents for you, and Memory keeps the team's settled facts for every later agent. A Slack bot starts agents from a mention, and automations start them on a schedule or a GitHub or Sentry event.

## When Cursor is the better choice

- You want an editor with agents built in, local and cloud in one app.
- You want to choose from many models, Grok and Cursor's Composer among them, on one bill.
- Your code is on GitLab, Bitbucket, or Azure DevOps.
- You want agents started from a GitHub comment or Linear.

## When Vespin is the better choice

- You want Claude Code and Codex as their vendors ship them, not a third-party agent running their models.
- You want Claude usage to go on your Claude plan rather than at API list price.
- You want one inbox for a team's agents, and agents on a Linux server of your own.
- You want the code to be open source.
