---
title: Vespin vs Claude Code
description: Claude Code is Anthropic's coding agent, in your terminal, IDE, desktop app, and Anthropic's cloud. Vespin runs Claude Code, and Codex beside it, for a team, in the cloud or on your machines. Here's how they differ and when you need both.
published: 2026-11-30
updated: 2026-11-30
related: [run-claude-code-in-the-cloud, run-coding-agents-in-parallel, where-vespin-agents-run]
faq:
  - q: Does Vespin replace Claude Code?
    a: No. Vespin runs the Claude Code CLI itself, signed in with your Claude plan or an Anthropic API key, so your `CLAUDE.md`, skills, and settings in the repository work the same. Vespin adds the workspace around it.
  - q: Can Claude Code run several agents at once on its own?
    a: "Yes. The CLI's [agent view](https://code.claude.com/docs/en/agent-view) dispatches and tracks background sessions on your machine, the [desktop app](https://code.claude.com/docs/en/desktop) runs sessions side by side with Git isolation, and [cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web) run in parallel in Anthropic's VMs. Sessions on a Claude plan count toward its usage limits, and sessions on an API key are billed as API usage."
  - q: Can I use an API key?
    a: "Yes, in both. Claude Code's terminal and IDE surfaces take an Anthropic API key. Its cloud sessions need a claude.ai sign-in ([troubleshooting](https://code.claude.com/docs/en/claude-code-on-the-web#unable-to-get-organization-uuid)). In Vespin, a cloud agent can run on a Claude plan or an API key."
  - q: Which one is cheaper?
    a: "For Claude Code alone, Anthropic's own surfaces: they come with Claude's paid plans, from [$20 a month](https://claude.com/pricing), with [no separate charge for the cloud VM](https://code.claude.com/docs/en/claude-code-on-the-web). Vespin's app is free and agents on your own machines cost nothing extra, but each workspace gets $10 of cloud usage a month, and usage past that needs billing set up."
---

Claude Code is Anthropic's coding agent. It runs in your terminal, in VS Code and JetBrains, in the Claude desktop app, and in Anthropic's cloud. Its terminal and IDE sessions run on a Claude plan or an Anthropic API key, and its cloud sessions need a claude.ai sign-in. Vespin doesn't replace it: Vespin runs Claude Code, and OpenAI's Codex beside it, in a cloud sandbox for each agent or on your own machines, and gives a team one workspace and inbox around them. If you work alone with Claude Code only, Anthropic's own apps already cover parallel sessions and cloud runs. Vespin is for when you want Codex beside it, agents a whole team can see and pick up, or triggers from Slack and your tools.

We build Vespin, so we have a stake in this. We checked every Anthropic fact below on its own pages on November 30, 2026, and we link each one.

## At a glance

| | Claude Code | Vespin |
| --- | --- | --- |
| What it is | [A coding agent](https://code.claude.com/docs/en/overview) | A workspace that runs coding agents |
| Where it runs | [Terminal, VS Code, JetBrains, desktop app, and the web](https://code.claude.com/docs/en/overview); cloud sessions in an [Anthropic-managed VM](https://code.claude.com/docs/en/claude-code-on-the-web#security-and-isolation) | A [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) per agent, your Mac, or a Linux machine you add; opened from a Mac app or a web app |
| Agents | Claude Code | Claude Code, Codex |
| Model billing | [A Claude plan, or an Anthropic API key](https://code.claude.com/docs/en/overview) outside the cloud | Your Claude or ChatGPT plan, or an Anthropic or OpenAI API key |
| Price | Included in Claude plans from [$20 a month](https://claude.com/pricing) | Free app. $10 of cloud usage a month included per workspace; usage past that needs billing set up |
| Parallel agents | [Agent view](https://code.claude.com/docs/en/agent-view) in the CLI, desktop sessions, cloud sessions, and [Projects](https://code.claude.com/docs/en/claude-projects) in beta | Tasks with many agents and sub-tasks, and Managers that start and follow agents |
| Start work from | Any of its surfaces, the Claude app on your phone, [scheduled tasks](https://code.claude.com/docs/en/routines), [GitHub Actions or GitLab CI](https://code.claude.com/docs/en/github-actions), and Slack on [Team and Enterprise](https://claude.com/docs/claude-tag/overview) | Mac app, web app, Slack, and automations on a schedule or a GitHub or Sentry event |
| Team | Organization settings on Team and Enterprise plans; [shared sessions](https://code.claude.com/docs/en/share-sessions) by link | A shared workspace: every member's tasks, agents, and inbox threads |
| Source | Proprietary | Open source, Apache-2.0 |

## The agent and the workspace

Claude Code is the agent: it reads your repository, edits files, runs commands, and opens pull requests. Each of its surfaces connects to [the same engine](https://code.claude.com/docs/en/overview), so a repository's `CLAUDE.md`, settings, and MCP servers carry across. Vespin runs that same CLI, so none of it changes when an agent runs in Vespin.

What Vespin adds sits around the agent. A task holds its agents, sub-tasks, and pull requests. When an agent needs a decision, an answer, a to-do done by hand, or a review, it posts a thread to your inbox, so you answer the ones waiting on you rather than checking each session. A Manager, a long-lived agent you hand work to, starts and follows agents for you, and Memory keeps a workspace's settled facts for every later agent.

## One agent or two

Claude Code runs Claude models. Vespin runs Claude Code and Codex, each on its own vendor's plan or key, so a Codex agent and a Claude Code agent can work on the same task, or one can review the other's pull request. If you never use Codex, this difference doesn't matter to you.

## Where the work runs

On your machine, Claude Code runs with what your machine has. The CLI's [agent view](https://code.claude.com/docs/en/agent-view) keeps several background sessions going from one screen, and the [desktop app](https://code.claude.com/docs/en/desktop) runs sessions side by side with Git isolation on macOS, Windows, and Linux (beta). In the cloud, each session gets its own VM, with your GitHub credentials kept out of it behind a [proxy](https://code.claude.com/docs/en/claude-code-on-the-web#github-authentication-options). An idle cloud session [loses its VM](https://code.claude.com/docs/en/claude-code-on-the-web#environment-expired) and comes back on a fresh one, and `claude --teleport` pulls it into your terminal.

Vespin runs each cloud agent in its own sandbox with its own checkout. A sandbox stops after 5 idle minutes, but its checkout lives on a drive that outlasts the stop, so the agent picks up where it left off. We delete it after 7 days unused. See [How Vespin isolates coding agents](how-vespin-isolates-coding-agents.md). An agent can also run on your Mac or on a Linux server you add, and you can move one from the cloud to your Mac mid-task. See [Where Vespin agents run](where-vespin-agents-run.md).

## Teams

Claude Code's sessions belong to the account that started them. Team and Enterprise plans add organization settings, Slack routing through Claude Tag, and links that [share a session](https://code.claude.com/docs/en/share-sessions) with teammates.

In Vespin, the workspace is shared by default. Teammates see each other's tasks and agents, can message an agent, and can fork one to carry on with their own plan. Once an admin connects it, Vespin's Slack bot starts agents from a mention, and automations start them on a schedule or a GitHub or Sentry event.

## When Claude Code alone is the better choice

- You use only Claude Code and already pay for a Claude plan.
- You want it inside VS Code or JetBrains, or from the Claude app on your phone.
- You work alone, and agent view or the desktop app is enough to keep track of your sessions.
- You want no extra account, token, or bill.

## When Vespin is the better choice

- You want Claude Code and Codex on the same work.
- Your team wants one inbox and shared agents anyone can pick up.
- Some agents need a Linux server of your own, or you want to pay with several plans and keys in turn.
- You want agents started from Slack or a GitHub or Sentry event whatever Claude plan you're on, and the code to be open source.
