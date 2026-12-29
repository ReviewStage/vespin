---
title: How to use Claude Code and Codex together in one app
description: Five apps that run Claude Code, Codex, and Antigravity, a free plugin if you only want reviews, and what each costs.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Do I need a separate subscription for each agent?
    a: You need a separate sign-in for each, and each has its own limits. Claude Code takes a paid Claude plan or an API key, and Codex CLI takes a ChatGPT plan or an API key. Antigravity has a [free plan](https://antigravity.google/pricing) with a weekly limit. The apps on this page don't include model usage in their price.
  - q: Can Codex review code that Claude Code wrote?
    a: Yes. OpenAI's [Codex plugin for Claude Code](https://github.com/openai/codex-plugin-cc) adds a `/codex:review` command that reads your uncommitted changes or your branch. In an app that runs both, start a Codex agent on the same branch and ask it for a review.
  - q: Can Claude Code and Codex share one instructions file?
    a: Yes. Put the shared rules in `AGENTS.md`, which Codex and Antigravity read. Claude Code v2.1.277 and later reads it too when the project has no `CLAUDE.md`. If you have a `CLAUDE.md`, add the line `@AGENTS.md` to it.
  - q: Is Claude inside Antigravity the same as Claude Code?
    a: No. Antigravity's paid plans [include some Claude models](https://antigravity.google/docs/plans), but they run in Google's agent on your Google quota. Claude Code is Anthropic's own agent, with its own settings, skills, and sign-in.
---

Conductor, Orca, Paseo, T3 Code, and Vespin all run Claude Code, Codex, and Antigravity in one app. If you only want Codex to review what Claude Code wrote, OpenAI's free plugin does that and you don't need an app.

We build Vespin. If you work alone on one computer, the plugin or a local app is simpler than ours.

## Two terminals

You can do this with no extra tools. If both agents will edit code, give each its own folder and branch:

```sh
git worktree add ../app-claude -b claude-work
git worktree add ../app-codex -b codex-work
```

Run `claude` in the first folder and `codex` in the second. Antigravity's command is `agy`. An agent that only reviews can share the writer's folder.

## Share one instructions file

[Codex reads `AGENTS.md`](https://learn.chatgpt.com/docs/agent-configuration/agents-md) before it starts work, and [Antigravity reads it](https://antigravity.google/docs/rules) as an always-active rule. [Claude Code reads it too](https://code.claude.com/docs/en/memory#agents-md) from v2.1.277, but by default only when there is no `CLAUDE.md` or `CLAUDE.local.md` in your working directory or above it.

If you want to keep a `CLAUDE.md`, import the shared file at the top:

```markdown
@AGENTS.md

## Claude Code

Use plan mode for changes under `src/billing/`.
```

## Call Codex from Claude Code

OpenAI makes a [Codex plugin for Claude Code](https://github.com/openai/codex-plugin-cc). Run these inside Claude Code:

```text
/plugin marketplace add openai/codex-plugin-cc
/plugin install codex@openai-codex
/reload-plugins
/codex:setup
```

`/codex:review` reviews your uncommitted changes, or your branch with `--base main`, and changes no files. `/codex:rescue` hands Codex a task, such as a bug to investigate. `/codex:transfer` copies your Claude Code session into a Codex thread you can resume.

The plugin uses the Codex CLI and sign-in on your machine, and its work counts toward your Codex limits. There's an optional review gate that stops Claude from finishing until it deals with what Codex found. OpenAI warns that it can loop for a long time and drain your limits. The plugin doesn't cover Antigravity.

## Apps that run all three

[Conductor](https://www.conductor.build) is Mac only. Agents get separate workspaces, or [share one](https://www.conductor.build/docs/concepts/parallel-agents) so that one reviews the diff another is writing. Paid plans add cloud workspaces, where [Antigravity needs a Gemini API key](https://www.conductor.build/docs/reference/harnesses/antigravity) because Google sign-in only works locally. Conductor [isn't shutting down](https://www.conductor.build/changelog/0.94.2-conductor-is-back). It's part of Meta now and still ships updates.

[Orca](https://github.com/stablyai/orca) works with any agent that runs in a terminal, on your computer or over SSH. One agent can start others with its [orchestration commands](https://orca.dev/docs/cli/orchestration), but those are still marked experimental.

[Paseo](https://github.com/getpaseo/paseo) runs a background server on your computer or your own server, and you connect from desktop, phone, web, or the command line. Its `/paseo-handoff` skill passes a task and its context to another agent, so you can plan with Claude Code and build with Codex.

[T3 Code](https://github.com/pingdotgg/t3code) runs the agents on your computer or a server and shows the same threads on desktop, web, and phone. You can change models in the middle of a thread, and Claude can hand a task to Codex.

[Vespin](https://vespin.dev) is a Slack-style workspace with a decision inbox. You ask your Chief of Staff for a change and it hands the work to other agents. Each one runs in its own cloud sandbox, or on a Mac or Linux machine you add. Antigravity is listed as Gemini in the app.

| App | Runs on | Passing work between agents | Price of the app | License |
| --- | --- | --- | --- | --- |
| Conductor | Mac; cloud on paid plans | Agents can share a workspace | Free app; cloud plan prices not published | Not published |
| Orca | Mac, Windows, Linux, SSH, your own cloud VMs | One agent can start others (experimental) | Free | MIT |
| Paseo | Mac, Windows, Linux, your servers | Handoff skill | Not published for the app; optional [Hub](https://paseo.sh/hub) is free or $15/seat/mo | Apache-2.0 |
| T3 Code | Mac, Windows, Linux, your servers | Change models mid-thread, or hand off a task | [Free](https://github.com/pingdotgg/t3code/blob/main/docs/user/faq.md) | MIT |
| Vespin | Cloud, your Mac, or Linux | Agents on one task can start and message each other | Free | Apache-2.0 |

We checked these on December 29, 2026.

Two cloud services run Claude Code and Codex but not Antigravity. [Warp](https://docs.warp.dev/agent-platform/cloud-agents/harnesses) runs both beside its own agent. [GitHub Copilot](https://docs.github.com/en/copilot/concepts/agents/about-third-party-agents) can assign an issue to Claude or Codex while that feature is in public preview.

## What the agents cost

You need a plan or API key for each agent, whichever app you use. These are the cheapest monthly plans that cover each command-line agent:

| Agent | Plan | Price |
| --- | --- | --- |
| Claude Code | [Claude Pro](https://claude.com/pricing) | $20/mo, or $17/mo billed yearly |
| Codex | [ChatGPT Plus](https://learn.chatgpt.com/docs/pricing) | $20/mo |
| Antigravity | [Individual](https://antigravity.google/pricing) | $0, with a quota that refreshes weekly |

Claude Code and Codex together come to $40 a month before tax. If both agents do the same task, you use up both plans' limits.

## How to split the work

The simplest setup is one agent writing and the other reviewing. Only one of them edits, so there are no conflicts.

You can also have one agent write a plan to a file in the repository and the other build it. That works in any of these apps because the plan is a plain file.

For separate tasks, give each agent its own branch and pull request. You can put both on the same task and keep the better diff, but you pay for the work twice.

## Which one to pick

| You want | Use |
| --- | --- |
| Codex reviews inside Claude Code | The Codex plugin |
| A free local app on Windows or Linux | Orca or T3 Code |
| Several agents in one working copy on a Mac | Conductor |
| Agents on your own server, steered from your phone | Paseo or T3 Code |
| A cloud sandbox per agent and work your team can see | Vespin or Conductor's cloud plans |

## Where Vespin falls short

Our cloud agents don't share a folder. A reviewer in another sandbox sees only what the first agent pushed, so use a local app if you want two agents in one working copy.

Agents running Antigravity [don't load the skills](https://vespin.dev/docs/skills) you install in Vespin. Claude Code and Codex agents in the cloud do.

There's no Windows app. On Windows you use the [web app](https://vespin.dev/app).
