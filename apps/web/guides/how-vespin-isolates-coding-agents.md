---
title: How Vespin isolates coding agents
description: What a cloud agent's sandbox holds, what it can reach, and how long it lasts.
published: 2026-11-13
updated: 2026-12-09
related: [where-vespin-agents-run, how-the-vespin-inbox-works]
faq:
  - q: Can a cloud agent push straight to my default branch?
    a: "It can if GitHub lets it. Its token can write to the repository, so only a branch protection rule on GitHub stops a direct push. See [Branches and pull requests](#branches-and-pull-requests)."
  - q: Does archiving an agent delete its sandbox?
    a: Not at once. The sandbox and its drive go once the agent has stayed archived, and unused, for an hour. An agent an automation archives as its run finishes loses them within a few minutes. Otherwise they go after 7 days unused, or when you delete the agent or its task.
---

Each cloud agent runs in its own [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox), with its own checkout of the repository. Agents on your own machines aren't isolated this way. See [Where Vespin agents run](where-vespin-agents-run.md) for those.

## The sandbox

Each agent gets its own sandbox, and any workers it starts share it. The checkout sits on the sandbox's own drive, next to the default branch of every repository your workspace connects.

The agent has `sudo` inside the sandbox. If you want to approve each tool call, set **Default permissions** in **Settings › Agents** to **Ask for approval**. This works for Claude Code agents only.

## Branches and pull requests

We tell agents to push to an `agent/…` branch, open a pull request, and not merge unless you ask. We don't enforce any of that, though, and an agent's GitHub access can write to the repository. If you want every change to go through a pull request, protect your default branch on GitHub.

## Credentials

| Credential | In the sandbox |
| --- | --- |
| GitHub App token | No. The sandbox's firewall adds it to requests to GitHub. It's scoped to the agent's repositories, with write access to contents and pull requests and read access to checks, and it expires within an hour. |
| GitHub personal access token | No. The firewall adds it to requests to GitHub, with whatever access the token has. |
| Your Vespin sign-in | No |
| Claude plan token, Anthropic or OpenAI API key | No. The sandbox holds a placeholder, and the firewall swaps in the real value. |
| ChatGPT plan token | Yes |
| Workspace environment variables | Yes |
| Integrations | No. The agent reaches them through Vespin, with whatever access you granted. |

The agent can read anything in the sandbox, so anything there can end up in what it sends the model and in its transcript.

## Network

The sandbox can reach the internet. Its firewall adds credentials to requests, but it doesn't block any hosts.

An agent can also run a command on the Mac of its task's assignee with `run_on_mac`. Whether it can depends on that Mac's **Let agents run commands on this Mac** setting, which defaults to **Ask every time**.

Anyone in the workspace who can see an agent can message it, open a terminal in its sandbox, and open ports it shares. The exception is an agent that uses your own GitHub token, which only you can reach.

## Lifetime

A sandbox stops after 5 idle minutes. The checkout lives on the sandbox's drive, which outlives the stop, so the agent picks up where it left off. We delete the sandbox and its drive after 7 days unused, an hour after you archive its agent, or when you delete its agent or task. Unarchive the agent within that hour and its sandbox goes back to the 7-day rule.
