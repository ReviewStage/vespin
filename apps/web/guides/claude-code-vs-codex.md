---
title: Claude Code vs. Codex
description: Claude Code and Codex compared on price, models, permissions, and cloud sessions, plus how to run both on one codebase with Antigravity.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Can I use Claude Code and Codex on the same repo?
    a: Yes. Give each one its own branch and folder so they don't edit the same files. Both read `AGENTS.md`, but Claude Code skips it by default if the project has a `CLAUDE.md`.
  - q: Which one is cheaper?
    a: They start at the same price. Claude Pro and ChatGPT Plus are both $20 a month, and Claude Pro drops to $17 if you pay for a year. How far each goes depends on the model and the task.
  - q: Can I use either one for free?
    a: Not in the terminal. Claude's Free plan doesn't include Claude Code. ChatGPT's Free and Go plans list Codex in the desktop app only, with one model, GPT-6 Luna, and it's still rolling out.
  - q: Do I need both?
    a: No. Add the second one if you keep hitting your plan's limits, or if you want a different model to review the first one's code.
---

Use the one you already pay for. Claude Code runs Claude models on a Claude plan, and Codex runs GPT models on a ChatGPT plan. Both read your repo, edit files, run commands, and open pull requests.

If you pay for neither, the biggest differences are the sandbox, GitLab support, and the license. Codex sandboxes local commands by default, its cloud works with GitLab, and its CLI is open source. Claude Code can move a session between your terminal and the cloud with one command.

We build Vespin, which runs both. We haven't benchmarked them, so we won't tell you which one writes better code. We checked everything here against Anthropic's, OpenAI's, and Google's docs on December 29, 2026.

## Side by side

| | Claude Code | Codex |
| --- | --- | --- |
| Models | Claude: Opus, Sonnet, Haiku, Fable | GPT: Astra, Sol, Terra, Luna |
| Runs in | Terminal, VS Code, JetBrains, desktop, web, phone | Terminal, editor extension, desktop, web, phone |
| Cheapest plan with the CLI | Claude Pro, $20/mo | ChatGPT Plus, $20/mo |
| Without a plan | API key, Amazon Bedrock, Google Cloud, Microsoft Foundry | API key, Amazon Bedrock, Google Cloud (private preview) |
| Local sandbox | Off by default | On by default, no network |
| Project instructions | `CLAUDE.md`, or `AGENTS.md` if there isn't one | `AGENTS.md` |
| Scripts and CI | `claude -p` | `codex exec` |
| Cloud repos | GitHub | GitHub, GitLab |
| CLI license | Proprietary | Apache-2.0 |

## Price

| | Claude | ChatGPT |
| --- | --- | --- |
| Entry | Pro, $20/mo ($17 billed yearly) | Plus, $20/mo |
| Heavy use | Max, $100/mo; Ultra, $200/mo | Pro, $100, $200, or $500/mo |
| Team, per seat | $25/mo standard, $125/mo premium | Business, $25/mo |
| Team, billed yearly | $20/mo standard, $100/mo premium | Business, $20/mo |

The same price doesn't buy the same amount of work. [Anthropic](https://claude.com/pricing) and [OpenAI](https://learn.chatgpt.com/docs/pricing) both say usage depends on the model and the size of the task. Cloud sessions count toward the same limits as local ones on both. An API key has no plan limits, but you pay by the token.

## Permissions

Codex [runs commands in a sandbox](https://learn.chatgpt.com/docs/agent-approvals-security). By default they can only write inside your project and can't reach the network. It asks before going past either limit, so expect a prompt when it installs a package. On Linux, [install `bubblewrap` first](https://learn.chatgpt.com/docs/sandboxing).

Claude Code starts new terminal sessions in [auto mode](https://code.claude.com/docs/en/permission-modes). A classifier checks its actions in the background, and you see few prompts. To approve edits and commands yourself, run `claude --permission-mode default`. It has [a sandbox](https://code.claude.com/docs/en/sandboxing) too, which you turn on with `/sandbox`, but Anthropic says it isn't a security boundary.

If you don't trust the code, run either one in a container or a VM.

## Cloud

[Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) and [Codex cloud](https://learn.chatgpt.com/docs/cloud) both keep working after you close your laptop. Both need a paid plan. An API key alone won't work.

Claude Code is better at moving work around: `claude --cloud "<task>"` starts a cloud session from your terminal, and `claude --teleport` pulls one back. It only opens pull requests on GitHub, though. If your code is on GitLab, use Codex.

Codex also [reviews GitHub pull requests automatically](https://learn.chatgpt.com/docs/third-party/github) on Plus and up. [Claude's version](https://code.claude.com/docs/en/code-review) needs a Team or Enterprise plan. On Pro or Max, you run `/code-review` yourself.

Setup steps are in our guides to [Claude Code in the cloud](run-claude-code-in-the-cloud.md) and [Codex in the cloud](run-codex-in-the-cloud.md).

## Running both on one repo

Give them separate tasks, or have one review the other. The reviewer is a different model and hasn't seen the first agent's reasoning, only its diff.

You only need the two CLIs:

1. Put your instructions in `AGENTS.md`. If you have a `CLAUDE.md`, add the line `@AGENTS.md` to it so [Claude Code reads both](https://code.claude.com/docs/en/memory#agents-md).
2. Make a worktree for each agent:

   ```sh
   git worktree add ../app-claude -b fix-login
   git worktree add ../app-codex -b add-search
   ```

3. Run `claude` in the first folder and `codex` in the second.
4. Once Claude Code commits, open `codex` in its folder, run `/review`, and compare against your main branch. For Codex's work, run `/code-review` from `claude`.
5. Read the findings before you hand them back. Reviewers get things wrong too.

[Antigravity](https://antigravity.google/docs/overview/), Google's coding agent, works the same way. Its CLI is `agy`, it [reads `AGENTS.md`](https://antigravity.google/docs/rules/), and you sign in with a Google account. [The Free plan](https://antigravity.google/docs/plans/) includes it with a weekly limit, so a third agent costs nothing to try.

This works for two or three agents. After that, you spend your time checking which terminal is waiting on you.

## Running all three in Vespin

[Vespin](https://vespin.dev) runs the native Claude Code, Codex, and Antigravity harnesses on your own plans or API keys. You pick a model for each agent, and the model decides the harness. Antigravity's models are listed under Gemini.

Each cloud agent gets its own sandbox and checkout, so there are no worktrees to manage. To get a second opinion, start another agent on the same task with a different model and ask it to review the pull request. Vespin doesn't do that by default. When an agent needs a decision, it posts to your [Inbox](how-the-vespin-inbox-works.md).

New agents start on **Full access**, so they don't ask before running commands. You can change that in **Settings › Agents**.

If you only run one agent at a time, skip Vespin and use its own CLI or cloud. If you want everything on your own machine, see [the local apps we compared](run-coding-agents-in-parallel.md).
