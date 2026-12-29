---
title: Agent orchestration for coding teams
description: How to route work to several coding agents, keep them out of each other's files, answer their questions, and get their pull requests merged. Includes a comparison of eight tools.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, how-vespin-isolates-coding-agents, how-the-vespin-inbox-works]
faq:
  - q: What is agent orchestration for coding?
    a: Splitting engineering work into tasks, giving each one to a coding agent, and tracking it until its pull request is merged or closed. A person, a script, or another agent can do the coordinating.
  - q: How many coding agents should a team run at once?
    a: As many as you can review. Anthropic suggests [starting with 3 to 5 teammates](https://code.claude.com/docs/en/agent-teams#choose-an-appropriate-team-size) for a Claude Code agent team. Add more when finished pull requests aren't sitting in a queue.
  - q: Do I need a sandbox per agent, or is a git worktree enough?
    a: A worktree is enough when the agents only edit files and run tests that don't share state. Use a sandbox or VM per agent when they start servers, change a database, or need to keep running with your laptop closed.
  - q: Can one manager run both Claude Code and Codex?
    a: Yes, in Replicas, Vespin, and Warp. Warp needs its Scale plan or higher for Claude Code and Codex in a factory. The other five in our comparison start only their own agent.
  - q: Should agents merge their own pull requests?
    a: Start with no. Require an approving review and passing checks on your default branch, so GitHub blocks the merge whatever the agent was told. Loosen it for one kind of change at a time.
---

Agent orchestration is deciding which coding agent does what, where it runs, when it has to ask a person, and who merges the result. With two agents you can do that yourself. When we ran more than three at a time, we got burnt out just keeping up.

We build Vespin, one of the eight tools compared below. If you only want to run a few agents side by side, read [the parallel agents guide](run-coding-agents-in-parallel.md) instead.

## Pick who coordinates

There are four common setups. They differ in who decides what runs next.

| Coordinator | Good for | Trade-off |
| --- | --- | --- |
| You | A few unrelated tasks | You are the queue, and you check every chat |
| A lead agent in one session | One job with parts that can run in parallel | The plan lives in that session |
| A script | The same step across many files or repositories | Poor fit when the plan changes halfway |
| A long-lived manager | An area with new work every week | It costs tokens to coordinate, and its memory can go stale |

[Claude Code](https://code.claude.com/docs/en/sub-agents) and [Codex](https://learn.chatgpt.com/docs/agent-configuration/subagents) both have subagents, which do part of a job and report back to the session that started them. Try these first. They need no new tool.

Claude Code also has [agent teams](https://code.claude.com/docs/en/agent-teams), where a lead assigns work and the teammates message each other. They're experimental, off by default, and don't put teammates in separate worktrees. For the script version, Claude Code and [Devin](https://docs.devin.ai/work-with-devin/dynamic-workflows) both have dynamic workflows. [Claude Code's](https://code.claude.com/docs/en/workflows) are JavaScript and Devin's are Python. The agent writes the script in both.

All of these use more tokens than one agent doing the same work.

## Route tasks that end in one pull request

A good task fits in one pull request and says how to check it. "Improve billing" does neither. "Reject expired coupons at checkout, with a test" does both. Give it to one agent, and keep that agent on it until it merges.

Two agents should not edit the same files at the same time. If task B needs task A's schema change, run A first. Splitting them across two agents only moves the wait into a merge conflict.

Put the context in the task. A new agent hasn't read the Slack thread where you ruled out the obvious fix.

## Give an area to a long-lived manager

A manager is an agent that keeps its job after the task ends. It owns an area such as billing, iOS, or CI, starts a coding agent for each piece of work, and remembers what your team decided. You explain the release process once.

Keep the manager out of the code. If it spends an hour debugging, nobody is answering the other agents. [Grok Build](https://docs.grok.com/build/agents-window/agent/projects) and [Replicas](https://docs.replicas.dev/features/workspaces/managers) both build theirs this way: the coordinator delegates and doesn't write code.

Give each manager an area with a clear edge. Two managers that both own "the backend" will start the same fix twice. Read what a manager has saved now and then too, because it will keep following a decision you've since reversed.

## Isolate every agent that writes code

| Isolation | Separate | Still shared |
| --- | --- | --- |
| Git worktree | Files and branch | Ports, databases, credentials, CPU, and the repository's `.git` directory |
| Sandbox or VM | Files, branch, ports, local databases, and CPU | Any outside service its credentials reach |

[Worktrees](https://git-scm.com/docs/git-worktree) are free and take one command. They stop agents from overwriting each other's files. They don't stop two agents from starting a server on port 3000 or migrating the same local database.

A sandbox per agent fixes that and keeps running when your laptop sleeps. You pay for it in setup, since each machine needs your dependencies, environment variables, and test services. A sandbox holding a production key can still change production, so give agents test credentials.

## Put approvals in one place

An agent waiting on a yes or no is easy to miss among 20 chats. Send every question to one list, whatever tool you use. The agent should say what it needs decided, give the options, and name the one it would pick.

Decide in advance what needs a person. We'd start with schema migrations, new dependencies, anything touching auth or billing, visible UI changes, and releases. Let agents settle the rest and write down what they chose.

Telling an agent to wait for approval is an instruction, and agents can miss instructions. Where a mistake is expensive, enforce the rule in GitHub or in the credentials you hand out.

## Hand off through pull requests and CI

The agent that opened a pull request has the context to fix a failing check or answer a review comment.

1. The agent pushes a branch and opens a pull request that says what changed and how it was tested.
2. CI runs. A failure goes back to that agent.
3. Someone other than the author reviews it. A second agent can go first, but its review doesn't replace a person's on risky changes.
4. A person merges, or GitHub does once the required reviews and checks pass.

Set up [branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) before you add agents. If several pull requests land each hour, add a [merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue), which tests each one against the latest branch and the pull requests ahead of it.

Check how your tool handles merge conflicts. [Claude Code's auto-fix](https://code.claude.com/docs/en/claude-code-on-the-web#auto-fix-pull-requests) responds to CI failures and review comments, but can't react to a conflict on its own. [Factory's](https://docs.factory.com/workstreams/pull-requests) sends conflicts to the agent as well.

## Tools with a long-lived coordinator

All eight let you give ongoing work to one coordinator, which starts other agents to do it. They're in alphabetical order.

| Tool | Agents it starts | Where they run | Shared with teammates | Where it asks you |
| --- | --- | --- | --- | --- |
| [Claude Code Projects](https://code.claude.com/docs/en/claude-projects) | Claude Code | Anthropic's cloud, or your computer | No, one user per project | **Waiting on you** in the project's Overview |
| [Devin Bots](https://docs.devin.ai/work-with-devin/bots) | Devin | A VM per session | Yes | **Needs you** in the Bot's chat |
| [Factory Workstreams](https://docs.factory.com/workstreams/overview) | Droid | Cloud computers, or your own | Yes, on Teams and Enterprise | **Waiting on you** in the Tasks tab |
| [Grok Build Projects](https://docs.grok.com/build/agents-window/agent/projects) | Grok Build | Cloud, with local agents when needed | Yes, with a team account | The coordinator's chat |
| [OpenHands Projects](https://docs.openhands.dev/openhands/usage/agent-canvas/projects) | OpenHands | Your machine, Docker, a VM, or its cloud | Not covered on its Projects page | **Needs you** on the project's board |
| [Replicas managers](https://docs.replicas.dev/features/workspaces/managers) | Claude Code, Codex, Antigravity, Grok Build, more | A sandbox per agent | Yes | The agent's task, or the manager's chat |
| [Vespin managers](/docs/managers) | Claude Code, Codex, Antigravity, Grok Build | A sandbox per agent, or your own machine | Yes | The manager's chat and your Inbox |
| [Warp Factories](https://docs.warp.dev/factories/) | Warp Agent; Claude Code, Codex, and Pi [on Scale and up](https://www.warp.dev/pricing) | Warp's cloud, or your own on Enterprise | Yes | **Waiting on you** on the Home page |

We checked each tool's own docs on December 29, 2026. Claude Code Projects is in public beta, and OpenHands Projects is experimental and off by default.

If your team uses one vendor's agent, start with that vendor's coordinator. Claude Code Projects comes with a paid Claude plan, but a teammate can't open your project. Pick Devin, Factory, or Grok Build if you already use their agent and want to share the coordinator.

Warp fits teams that want the process written down. A factory's stages and approval points live in definition files, and on Scale and Enterprise you can keep those in your own repository and review them like code. That's more to set up than a chat. OpenHands is open source and runs on your own hardware, if you can live with an experimental feature.

Replicas and Vespin are the closest to each other: named managers that can start agents from several vendors. Replicas reports each pull request to the manager as ready or needing attention, and can merge it when you ask. Vespin is open source and can run agents on your own Mac or Linux machine.

## How it works in Vespin

[Vespin](https://vespin.dev) is a Slack-style workspace and decision inbox for coding agents. Everyone gets a Chief of Staff, a private manager that turns requests into tasks and hands them out. You can add shared managers for areas like infra or docs. Agents run on your own plans or API keys. It's Apache-2.0.

A manager's agents report to it, and it asks you when it needs a decision. The question shows up in its chat and in [your Inbox](how-the-vespin-inbox-works.md), and you can answer in either. With our GitHub App installed, failed checks and review comments go back to the agent that opened the pull request.

There are limits. We tell agents to use a branch and not to merge unless you ask, but [we don't enforce it](how-vespin-isolates-coding-agents.md#branches-and-pull-requests), so you need branch protection. Cloud sandboxes have no network firewall. A manager also spends tokens on your plan every time it wakes up. For one task at a time, skip the manager and run Claude Code or Codex directly.

## Start with one area

Pick an area with good tests and a steady backlog. Protect the default branch, write down what needs a person, and run two agents for a week. Count how many pull requests merged without a rewrite and how long they waited for review.

If they're waiting on you, a third agent will make it worse. Fix review first.
