---
title: Vespin vs Cursor cloud agents (now Grok Build)
description: Cursor's cloud agents, once called background agents and now part of Grok Build, run Cursor's own agent on models billed through your plan. Vespin runs Claude Code and Codex on your own Claude or ChatGPT plan. Here's how they differ.
published: 2026-11-30
updated: 2026-11-30
related: [run-coding-agents-in-parallel, where-vespin-agents-run, how-vespin-isolates-coding-agents]
faq:
  - q: What happened to Cursor's background agents?
    a: "They're now called cloud agents. SpaceX [completed its acquisition of Cursor](https://cursor.com/blog/joining-spacex) on August 14, 2026, cursor.com now says \"Cursor is now Grok Build\", and the cloud agent docs moved to [docs.grok.com](https://docs.grok.com/build/agents-window/cloud-agent). Slack, Linear, GitHub, and the web app at cursor.com/agents still use the Cursor name."
  - q: Can Cursor's cloud agents use my Claude plan?
    a: "No. Claude and Gemini models aren't part of a plan's included usage. On Premium and above they're [billed at the model's API list price](https://docs.grok.com/build/agents-window/models-and-pricing) from your prepaid credit. Vespin runs Claude Code on your Claude plan or an Anthropic API key."
  - q: Which plans include cloud agents?
    a: "Grok Build's docs say [Premium and higher, Teams, Enterprise, or a legacy paid plan](https://docs.grok.com/build/agents-window/cloud-agent). Free and Plus don't. Premium is [$30 a month](https://grok.com/pricing)."
  - q: Does Vespin run Cursor's agent?
    a: No. Vespin runs Claude Code and Codex.
---

Cursor's cloud agents, which Cursor first called background agents, run Cursor's own agent in cloud VMs, on models whose usage counts against your Cursor plan. Cursor now belongs to SpaceX and its site calls it Grok Build. Vespin runs Anthropic's Claude Code and OpenAI's Codex on your own Claude or ChatGPT plan or API key, in a cloud sandbox for each agent or on your own machines. The question is whether you want Cursor's agent and model menu on one bill, or the vendors' own agents on the plans you already pay for.

We build Vespin, so read this with that in mind. We checked every Cursor fact below on its own pages on November 30, 2026, and we link each one. Those pages now live on docs.grok.com and grok.com.

## At a glance

| | Cursor cloud agents | Vespin |
| --- | --- | --- |
| Where agents run | [Isolated VMs in the cloud](https://docs.grok.com/build/agents-window/cloud-agent), or self-hosted machines | A [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) per agent, your Mac, or a Linux machine you add |
| Agent | Cursor's agent | Claude Code, Codex |
| Models | Grok models, Cursor's Composer, and [third-party models such as Claude and Gemini](https://docs.grok.com/build/agents-window/models-and-pricing) | Claude models through Claude Code, OpenAI models through Codex |
| Model billing | [Your plan's usage pool](https://docs.grok.com/build/agents-window/models-and-pricing); third-party models at API list price | Your own Claude or ChatGPT plan, or an API key |
| Plans | [Premium ($30), Super ($100), Ultra ($200) a month](https://grok.com/pricing), Teams, Enterprise | Free app. Cloud sandbox time past $10 a month per workspace is billed |
| Start a task from | [Desktop app, cursor.com/agents, iOS app, Slack, Linear, GitHub, Bitbucket, API](https://docs.grok.com/build/agents-window/cloud-agent) | Mac app, web app, Slack, automations |
| Git hosts | [GitHub, GitLab, Bitbucket Cloud, Azure DevOps](https://docs.grok.com/build/agents-window/cloud-agent) | GitHub |
| Source | Proprietary | Open source, Apache-2.0 |

## Whose agent, and which bill

Cursor's cloud agents run Cursor's own agent harness. You choose a model from its list, and usage counts against your plan at that model's rate. Paid plans include a weekly pool for Grok Build's included models. Claude and Gemini aren't in that pool, and on Premium and above they cost the [model's API list price](https://docs.grok.com/build/agents-window/models-and-pricing) from your first request, paid from prepaid credit. You set a spend limit the first time you use cloud agents.

Vespin runs Claude Code and Codex themselves, the agents Anthropic and OpenAI ship, with their own tools and behavior. They run on the Claude or ChatGPT plan or API key you connect, and their usage counts toward that plan as it would on your laptop. You can add several plans and keys, and a turn starts on the first with room. The app is free, and so are agents on your own machines. Each workspace gets $10 of cloud sandbox time a month before it's billed.

## Where the work runs

Each Cursor cloud agent runs in an [isolated VM](https://docs.grok.com/build/agents-window/cloud-agent) with a full development environment, set up by the agent itself, from a saved snapshot, or from a Dockerfile in `.cursor/environment.json`. It can reach private networks through Tailscale, and tool execution can run on your own hardware as self-hosted machines. The docs say you can run as many agents in parallel as you want.

Each Vespin cloud agent gets its own Linux sandbox with a checkout of your repository, set up by your workspace's install and setup scripts. See [How Vespin isolates coding agents](how-vespin-isolates-coding-agents.md). An agent can also run on your Mac or a Linux server you add, and you can move one from the cloud to your Mac mid-task. See [Where Vespin agents run](where-vespin-agents-run.md).

## Working as a team

Cursor's cloud agents start from where a team already talks: `@Cursor` in Slack or Linear, or a comment on a GitHub pull request or issue. Its agents work in the editor too, so the same tool covers local and cloud work.

Vespin's workspace is shared: teammates see each other's tasks and agents, can message an agent, and can fork one to carry on with their own plan. When an agent needs a decision or a review, it posts a thread to your inbox. A Manager, a long-lived agent you hand work to, starts and follows agents for you, and Memory keeps the team's settled facts for every later agent. A Slack bot starts agents from a mention, and automations start them on a schedule or a GitHub or Sentry event.

## When Cursor's cloud agents are the better choice

- You already write code in Cursor and want cloud agents from the same editor and account.
- You want to choose from many models, Grok and Cursor's Composer among them, on one bill.
- Your code is on GitLab, Bitbucket, or Azure DevOps.
- You want agents started from a GitHub comment or Linear.

## When Vespin is the better choice

- You want Claude Code and Codex as their vendors ship them, not a third-party agent running their models.
- You want Claude usage to go on your Claude plan rather than at API list price.
- Some agents need your own Mac or a Linux server.
- You want one inbox for a team's agents, and the code to be open source.
