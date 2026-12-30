---
title: How to use Claude Code and Codex together in one app
description: Five apps that run Claude Code, Codex, and Antigravity together, a free plugin if you only want reviews, and what each costs.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Do I need a separate subscription for each agent?
    a: Yes. Each agent uses its own sign-in and has its own usage limits. Claude Code needs a paid Claude plan or an API key, Codex CLI needs a ChatGPT plan or an API key, and Antigravity has a [free plan](https://antigravity.google/pricing) with a weekly limit. None of the apps on this page include model usage.
  - q: Can Codex review code that Claude Code wrote?
    a: Yes. OpenAI's [Codex plugin for Claude Code](https://github.com/openai/codex-plugin-cc) adds a `/codex:review` command that reads your uncommitted changes or your branch. In an app that runs both, start a Codex agent on the same branch and ask it for a review.
  - q: Can Claude Code and Codex share one instructions file?
    a: Yes. Put the shared rules in `AGENTS.md`, which Codex and Antigravity read. Claude Code v2.1.277 and later reads it too when the project has no `CLAUDE.md`. If you have a `CLAUDE.md`, add `@AGENTS.md` at the top.
  - q: Is Claude inside Antigravity the same as Claude Code?
    a: No. Antigravity's paid plans [include some Claude models](https://antigravity.google/docs/plans), but they run in Google's agent on your Google quota. Claude Code is Anthropic's own agent, with its own settings, skills, and sign-in.
---

Conductor, Orca, Paseo, T3 Code, and Vespin all run Claude Code, Codex, and Antigravity in one app. If you just want Codex to review what Claude Code wrote, use OpenAI's free plugin and skip the extra app.

We build Vespin. If you work solo on one machine, the plugin or a local app is simpler.

## Two terminals

You don't need an app to start. If both agents are editing code, give each its own worktree and branch so they don't overwrite each other:

```sh
git worktree add ../app-claude -b claude-work
git worktree add ../app-codex -b codex-work
```

Run `claude` in the first folder and `codex` in the second (`agy` for Antigravity). If the second agent is only reviewing, it can run in the same folder.

## Share one instructions file

[Codex](https://learn.chatgpt.com/docs/agent-configuration/agents-md) and [Antigravity](https://antigravity.google/docs/rules) both read `AGENTS.md` automatically. [Claude Code reads it too](https://code.claude.com/docs/en/memory#agents-md) starting in v2.1.277, as long as there's no `CLAUDE.md` or `CLAUDE.local.md` in the working directory or above it.

If you still want a `CLAUDE.md`, import `AGENTS.md` at the top:

```markdown
@AGENTS.md

## Claude Code

Use plan mode for changes under `src/billing/`.
```

## Call Codex from Claude Code

OpenAI ships a [Codex plugin for Claude Code](https://github.com/openai/codex-plugin-cc). Install it inside Claude Code:

```text
/plugin marketplace add openai/codex-plugin-cc
/plugin install codex@openai-codex
/reload-plugins
/codex:setup
```

`/codex:review` reviews your uncommitted changes (or your branch with `--base main`) without editing files. `/codex:rescue` hands Codex a task like investigating a bug. `/codex:transfer` moves your Claude Code session into a Codex thread you can resume.

It uses your local Codex CLI login and counts toward your Codex limits. There's an optional review gate that blocks Claude from stopping until it fixes what Codex flagged, though OpenAI warns it can loop and burn through your quota. It doesn't support Antigravity.

## Apps that run all three

[Conductor](https://www.conductor.build) is macOS only. Agents get separate workspaces, or [share one](https://www.conductor.build/docs/concepts/parallel-agents) so one can review the diff another is writing. Paid plans add cloud workspaces, where [Antigravity needs a Gemini API key](https://www.conductor.build/docs/reference/harnesses/antigravity) since Google sign-in only works locally. Conductor [isn't shutting down](https://www.conductor.build/changelog/0.94.2-conductor-is-back); it's part of Meta now and still ships updates.

[Orca](https://github.com/stablyai/orca) wraps any CLI agent on your machine, over SSH, or on your own cloud VMs. One agent can kick off others with its [orchestration commands](https://orca.dev/docs/cli/orchestration), though those are still marked experimental.

[Paseo](https://github.com/getpaseo/paseo) runs a background daemon on your computer or server that you connect to from desktop, phone, web, or CLI. Its `/paseo-handoff` skill passes a task and its context between agents, so you can plan in Claude Code and build in Codex.

[T3 Code](https://github.com/pingdotgg/t3code) runs agents on your machine or a server and syncs the threads across desktop, web, and phone. You can switch models mid-thread or hand a task from Claude to Codex.

[Vespin](https://vespin.dev) is a Slack-style workspace and decision inbox (macOS, web, iOS) with a Chief of Staff agent that delegates your work to a team of agents. Each agent runs in its own cloud sandbox, or on a Mac or Linux machine you connect. Antigravity shows up as Gemini in the app.

| App | Runs on | Passing work between agents | Price of the app | License |
| --- | --- | --- | --- | --- |
| Conductor | Mac; cloud on paid plans | Agents can share a workspace | Free app; cloud plan prices not published | Not published |
| Orca | Mac, Windows, Linux, SSH, your own cloud VMs | One agent can start others (experimental) | Free | MIT |
| Paseo | Mac, Windows, Linux, your servers | Handoff skill | Not published for the app; optional [Hub](https://paseo.sh/hub) is free or $15/seat/mo | Apache-2.0 |
| T3 Code | Mac, Windows, Linux, your servers | Change models mid-thread, or hand off a task | [Free](https://github.com/pingdotgg/t3code/blob/main/docs/user/faq.md) | MIT |
| Vespin | Cloud, your Mac, or Linux | Agents on one task can start and message each other | Free | Apache-2.0 |

We checked these on December 29, 2026.

Two cloud services run Claude Code and Codex, but not Antigravity: [Warp](https://docs.warp.dev/agent-platform/cloud-agents/harnesses) runs both alongside its own agent, and [GitHub Copilot](https://docs.github.com/en/copilot/concepts/agents/about-third-party-agents) can assign issues to Claude or Codex in public preview.

## What the agents cost

Whichever app you pick, you bring your own subscriptions or API keys. Cheapest monthly plans for each CLI agent:

| Agent | Plan | Price |
| --- | --- | --- |
| Claude Code | [Claude Pro](https://claude.com/pricing) | $20/mo, or $17/mo billed yearly |
| Codex | [ChatGPT Plus](https://learn.chatgpt.com/docs/pricing) | $20/mo |
| Antigravity | [Individual](https://antigravity.google/pricing) | $0, with a quota that refreshes weekly |

Running Claude Code and Codex together starts at $40/mo before tax. Put both on the same task and you burn both quotas.

## How to split the work

The easiest split is one agent writing and the other reviewing. Only one touches files, so you never hit merge conflicts.

Another common pattern is having one agent write a plan to a file in the repo and the other implement it. Because it's just a file, this works in any of these apps.

For separate tasks, put each agent on its own branch and PR. You can also race both on the same task and keep the better diff, though you pay for the tokens twice.

## Which one to pick

| You want | Use |
| --- | --- |
| Codex reviews inside Claude Code | The Codex plugin |
| A free local app on Windows or Linux | Orca or T3 Code |
| Multiple agents in one working copy on a Mac | Conductor |
| Agents on your own server, steered from your phone | Paseo or T3 Code |
| A cloud sandbox per agent and a shared team workspace | Vespin or Conductor's cloud plans |

## Where Vespin falls short

Our cloud agents don't share a folder. A reviewer in another sandbox sees only what the first agent pushed, so use a local app if you want two agents in one working copy.

Agents running Antigravity [don't load the skills](https://vespin.dev/docs/skills) you install in Vespin. Claude Code and Codex agents in the cloud do.

There's no Windows app. On Windows you use the [web app](https://vespin.dev/app).
