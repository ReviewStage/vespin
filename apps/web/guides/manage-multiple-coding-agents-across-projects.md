---
title: How to manage multiple coding agents across projects
description: Six ways to keep track of coding agents working in several repositories, what each one is good at, and where it falls short.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, how-the-vespin-inbox-works, where-vespin-agents-run]
faq:
  - q: Can one agent change several repositories?
    a: Yes, in some tools. Grok Build's cloud agents and Vespin's agents can open a pull request in each repository they change. Copilot can work across repositories in one organization when it runs in a cloud sandbox, but it opens one pull request per task. On your own machine, `claude --add-dir ../other-repo` lets Claude Code edit a second folder.
  - q: How do I see every Claude Code session in one place?
    a: Run `claude agents`. It lists the background sessions on your machine from all your projects. A session open in another terminal shows up once you run `/background` in it. Cloud sessions are listed at [claude.ai/code](https://claude.ai/code).
  - q: What is a manager agent?
    a: An agent that starts other agents, follows their work, and reports back to you. Claude Projects calls it the Project coordinator, Devin calls it the coordinator session, and Vespin calls it a manager.
  - q: Do I need a manager agent?
    a: Not for two or three unrelated tasks. Start those yourself and skip the extra tokens. A manager helps when one area keeps producing work, or when one change has to be split across repositories.
---

When you run coding agents across a few repositories, the hard part stops being the code and becomes tracking what's running and what's waiting on you. For a couple of agents on your own machine, `claude agents` or a local app is enough. Once a team is involved or you're running agents from different vendors across several repositories, you need a tracker, a coordinating agent, or a shared workspace.

We build Vespin (covered at the end), but if you're running three agents at your desk, you don't need it.

## Claude Code's agent view

Run `claude agents` for [one list of your background sessions](https://code.claude.com/docs/en/agent-view) across every project on your machine. Sessions that need input or review sit above the ones still working. Press `Space` to read a session's question and answer it there, or `Ctrl+S` to group by directory.

It only works with Claude Code, it's still in research preview, and sessions stop if your machine shuts down.

If you also run Codex or another agent, use a local app that lists them together. We compare those in [the parallel agents guide](run-coding-agents-in-parallel.md#apps-that-run-agents-on-your-machine). One of them, [Conductor](https://www.conductor.build/docs/guides/repositories/linking-multiple-directories), can link workspaces from different repositories so one agent can work in both.

## Linear or GitHub

If your team already lives in Linear, [assign issues to agents there](https://linear.app/docs/agents-in-linear). Agents show up in the same views as everyone else, and you can filter by delegate to see only their work. Linear also has [its own cloud coding agent](https://linear.app/docs/linear-cloud-coding-agent), with one primary repository per environment.

GitHub's [agents panel](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/manage-agents) lists Copilot sessions across your repositories. A Copilot session on GitHub Actions [can only change one repository](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent). One in a cloud sandbox can work across repositories in the same organization.

Trackers work well when you can spec out the whole task up front. They're slow when you need to go back and forth with the agent.

## Slack threads

One thread per task keeps things separated, and the rest of your team can follow along without opening another app.

Tag [Devin](https://docs.devin.ai/integrations/slack) in Slack and it answers in the thread. You can also sync a session with a thread so messages go both ways. [Claude Tag](https://claude.com/docs/claude-tag/overview) works from Slack threads too, but only on Claude's Team and Enterprise plans.

This breaks down once you have a lot of active threads. In a regular channel, a blocking question looks the same as a status update, so you end up clicking through threads to see what's stuck. Devin partially solves this with code channels, giving a session its own channel with a working, blocked, or done status if your workspace enables them.

## An agent that runs other agents

You send work to one agent, and it starts the others and reports back.

[Claude Projects](https://code.claude.com/docs/en/claude-projects) does this in one long conversation. Claude starts a thread for each task, usually as a cloud session, and an Overview pane groups the threads by state, including "Ready for review" and "Waiting on you". A project can cover several repositories and has its own instructions and memory. It's in public beta, your code has to be on github.com, and you can't share a project with another user.

Devin can start [managed Devins](https://docs.devin.ai/work-with-devin/advanced-capabilities), each in its own VM. The session that started them wakes up when one finishes or needs input.

The coordinator burns tokens too, and its summaries aren't always right. Still read the pull requests.

## One agent, several repositories

If you're changing an API and the client that calls it, one agent that can see both is easier than two agents passing notes. [Grok Build's cloud agents](https://docs.grok.com/build/agents-window/cloud-agent) can open pull requests in each repository they change. [Warp](https://docs.warp.dev/platform/environments) can clone several repositories into a cloud agent's workspace, and [Codex cloud](https://learn.chatgpt.com/docs/cloud) lets you pick several for an environment.

If you're making the same change in 12 services, do the opposite. Start one agent per repository, so one failure doesn't block the other 11.

## Side by side

| Approach | Good for | Where questions show up | Catch |
| --- | --- | --- | --- |
| Agent view | One person, one machine | "Needs input" in your terminal | Claude Code only |
| Linear | Teams already in Linear | The issue | Its own agent has one primary repository per environment |
| GitHub Copilot | Teams already in GitHub issues | The session or pull request | One pull request per task |
| Devin or Claude Tag | Teams already in Slack | The Slack thread | Questions mix with updates |
| Claude Projects | One person, one long project | "Waiting on you" in Overview | Claude only, can't be shared |
| Vespin | Teams running several vendors' agents | A shared inbox | One more app, GitHub only |

We checked all of this on December 29, 2026.

## How Vespin does it

[Vespin](https://vespin.dev) is a Slack-style workspace and decision inbox with a Chief of Staff that delegates your work to a team of agents. It runs Claude Code, Codex, Antigravity, and Grok Build in cloud sandboxes or on your own machines.

You talk to your Chief of Staff, an agent only you can open. It hands work to coding agents, or to [managers](https://vespin.dev/docs/managers), which are long-lived agents that each own an area like releases or the backend. A manager remembers what it learns about its area and starts coding agents of its own. You can reply in a thread on any message in its chat so five topics don't turn into one long scroll.

[Tasks aren't tied to a repository](https://vespin.dev/docs/tasks). A cloud agent gets a checkout of every repository your workspace connects and opens one pull request in each one it changes.

When an agent needs you, it posts a decision, a to-do, a form, or a question to [the inbox](https://vespin.dev/docs/inbox). A coding agent started by a manager asks the manager first. Anyone in your workspace can answer an ask, so a teammate can unblock your agent while you're out.

What it doesn't do: it only connects to GitHub (no GitLab or Bitbucket), you can't filter the task list by repository (you group by manager instead), and marking a task as blocked won't stop an agent from starting on it.

Vespin is Apache-2.0, and the hosted version is free for now. You bring your own subscriptions or API keys, and managers count toward your usage too.

## What we'd pick

Start with agent view if you only use Claude Code on one machine. If your team already works in Linear, GitHub, or Slack, run agents from there before adding another app. For one long project on your own with Claude only, use Claude Projects.

Vespin makes sense when you run agents from more than one vendor across several repositories, and more than one person has to answer them.
