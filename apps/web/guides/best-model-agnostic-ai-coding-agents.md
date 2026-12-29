---
title: The best model-agnostic AI coding agents
description: Coding agents and workspaces that run models from more than one lab, how each one handles your own plans and keys, and what they cost.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: What does model-agnostic mean for a coding agent?
    a: You can use models from more than one lab. Some tools use one agent that calls any model, like OpenCode. Others run each lab's own agent, like Claude Code and Codex, in one app.
  - q: Can I switch models in the middle of a task?
    a: In most of them. OpenCode, Capy, Amp, Factory, and OpenHands let you switch models inside a running session. Replicas and Vespin can hand a chat off from one vendor's agent to another's with the conversation intact. The first message after a switch costs more because the new model starts with a cold prompt cache.
  - q: Can I use my Claude or ChatGPT plan?
    a: Usually. Conductor, Orca, Paseo, Replicas, and Vespin run Claude Code and Codex on your own sign-ins. Capy and Amp take both plans. OpenCode takes a ChatGPT plan directly and a Claude plan through Claude Code on your machine. Factory's free plan lists ChatGPT and GitHub Copilot.
  - q: Which ones are open source?
    a: OpenCode, OpenHands, and Orca are under the MIT license. Cline, Paseo, and Vespin are under Apache-2.0.
  - q: Which ones can run local models?
    a: OpenCode, Cline, and Factory's Droid all document running models on your own hardware through tools such as Ollama. Conductor can reach local models through OpenCode.
---

There are two kinds of model-agnostic coding agents. OpenCode, Cline, Factory, Capy, and Amp are single agents that call many models. Conductor, Orca, Paseo, Replicas, and Vespin run each lab's own agent (Claude Code, Codex, Antigravity) inside one workspace. OpenHands does both.

We build Vespin, so we're biased. Nothing here is ranked.

## One agent or several

A harness is the program wrapping the model. It controls what the model reads and which tools it can call.

With one harness, your settings and permissions stay put when you swap models, and it's easier to try open-weight or local models.

With several, Claude runs in Claude Code and GPT runs in Codex, so you get each lab's native harness and can use the subscriptions you already pay for. The trade-off is that each harness has its own settings and permission modes, and you're limited to the ones the workspace supports.

## The tools side by side

| Tool | What it runs | Where agents run | Price | License |
| --- | --- | --- | --- | --- |
| OpenCode | Its own agent, 200+ providers | Your machine | Free; optional Go plan from $10/mo | MIT |
| Cline | Its own agent, many providers | Your machine | Free | Apache-2.0 |
| Factory | Its own agent, many models | Your machine, Factory's cloud | Free with your own inference; from $20/mo; Teams $60/mo plus $40 per person | Hosted service |
| Capy | Its own agent, many models | Capy's cloud, your machines | Free on your own computers; from $20/mo per organization | Hosted service |
| Amp | Its own agent, many models | Amp's cloud, your machines | Free tier; from $20/mo | Hosted service |
| OpenHands | Its own agent, Claude Code, Codex, more | Your machines, OpenHands Cloud | Free to self-host; Teams $500/mo for 10 people | MIT |
| Conductor | Claude Code, Codex, OpenCode, Antigravity, more | Your Mac; cloud on Pro and up | Free app; cloud needs Pro or higher | None published |
| Orca | Any terminal agent | Your machines, SSH, your cloud account | Free | MIT |
| Paseo | Claude Code, Codex, OpenCode, Antigravity, more | Your machines | Free; hosted Hub has a free plan, then $15 per seat/mo | Apache-2.0 |
| Replicas | Claude Code, Codex, OpenCode, Antigravity, more | Replicas' cloud | From $50/mo, includes $50 of machine time | Hosted service |
| Vespin | Claude Code, Codex, Antigravity, Grok Build | Vespin's cloud, your machines | Free for now | Apache-2.0 |

Checked on each vendor's own pages on December 29, 2026 (monthly billing). OpenCode Go and the paid Factory, Capy, and Amp plans include some model usage. Everywhere else, you pay for models separately.

## Agents that call many models

[OpenCode](https://opencode.ai) is an open-source agent for terminal, desktop, and mobile. It connects to 200+ providers, including local models, and [`/models`](https://opencode.ai/docs/models) switches models mid-session. Bring your own keys, or pay $10/mo for [OpenCode Go](https://opencode.ai/console/go) (mostly open-weight models). Everything runs on your machine.

[Cline](https://github.com/cline/cline) is an open-source agent for VS Code, JetBrains, terminal, and desktop. It takes keys from [30+ providers](https://docs.cline.bot/provider-config/other-30-plus-providers) and runs [local models](https://docs.cline.bot/running-models-locally/overview). Cline is [joining Replit](https://docs.cline.bot/joining-replit): Cline accounts and credits shut down on January 15, 2027, though the apps keep working with your own provider.

[Factory](https://factory.com/pricing) builds an agent called Droid. It runs locally or on [Factory's hosted cloud computers](https://docs.factory.com/droid-computers/overview) with [Claude, GPT, Gemini, and open-weight models](https://docs.factory.com/models). Catch: models added with your own API key work in the CLI and desktop app, [not in the web or mobile apps](https://docs.factory.com/model-independence/byok).

[Capy](https://capy.ai) runs agents in its cloud or on your computers. It has models from Anthropic, OpenAI, Google, and xAI, and [takes Claude, Codex, GitHub Copilot, and SuperGrok plans](https://docs.capy.ai/models-and-pricing) or API keys with no markup. You pay per organization, not per seat. It [only works with GitHub.com](https://docs.capy.ai/integrations/github).

[Amp](https://ampcode.com/docs) runs agents in its cloud or on your machine. You can [switch a thread's model mid-run](https://ampcode.com/docs/model-selector) and [plug in your own plans, keys, or gateway](https://ampcode.com/docs/customize/model-routing). No markup on tokens from your plans, though Enterprise pricing can add a fee on API key tokens.

[OpenHands](https://github.com/OpenHands/OpenHands) is an open-source agent and workspace app. Its own agent works with any model and can [switch models mid-conversation](https://docs.openhands.dev/openhands/usage/settings/llm-settings), and the same app [runs Claude Code, Codex, Pi, and OpenCode](https://docs.openhands.dev/openhands/usage/agent-canvas/acp-agents). Self-host it or use OpenHands Cloud. Its $500/mo Teams plan is self-hosted too.

## Workspaces that run several agents

[Conductor](https://www.conductor.build) is a Mac app that runs [Claude Code, Codex, Grok Build (listed there as Cursor), OpenCode, Muse Code, and Antigravity](https://www.conductor.build/docs/reference/harnesses). The app is free. [Cloud workspaces](https://www.conductor.build/docs/cloud/faq) need a Pro, Team, or Enterprise plan, and only work with GitHub. Conductor is [part of Meta](https://www.conductor.build/announcement) now and says it's still developing the app.

[Orca](https://orca.dev) is an open-source desktop app for macOS, Windows, and Linux. It runs any terminal agent, with [dozens preconfigured](https://orca.dev/docs/agents/supported). Agents [run](https://orca.dev/docs/ways-to-run) locally, over SSH, or on cloud VMs in your own cloud account.

[Paseo](https://paseo.sh) is open source. You run its server on the machines doing the work, then connect from desktop, phone, web, or CLI. It [supports 11 agents natively](https://paseo.sh/docs/providers) (Claude Code, Codex, Copilot, OpenCode, Antigravity, and more) and lists 37 others. [Paseo Hub](https://paseo.sh/hub) kicks off agents from GitHub, Slack, or a schedule; self-host it or pay for hosted.

[Replicas](https://replicas.dev) runs Claude Code, Codex, Grok Build, Antigravity, Muse Code, OpenCode, and Pi in cloud VMs. It works with GitHub and GitLab, and you can [move a chat from one agent to another](https://docs.replicas.dev/features/workspaces/chat-forking). Its [plans](https://replicas.dev/pricing) pay for the machines. You bring the model account.

[Vespin](https://vespin.dev) is a Slack-style workspace and decision inbox (macOS, web, iOS) with a Chief of Staff bot that delegates your work to Claude Code, Codex, Antigravity, and Grok Build agents, in cloud sandboxes or on your own machines. You can switch an agent to another vendor's model between turns. It's open source (Apache-2.0), and agents run on [your own plans or API keys](https://vespin.dev/docs/install) (Grok Build is API key only). We don't run OpenCode, Pi, or Cline. If you need those, pick another tool on this page.

## Switching models costs tokens

A prompt cache belongs to one model. When you switch, [the new model re-reads the whole thread uncached](https://ampcode.com/docs/model-selector), so that next turn costs more than usual. On a long task, it's usually cheaper to wait until a chunk of work is done, or spin up a second agent on the other model to review the first one's PR.

## Which one to pick

For one open-source agent with the most models, start with OpenCode. If you live in VS Code or JetBrains, use Cline.

For Claude Code and Codex on your own machine, try Conductor on a Mac, or Orca or Paseo on macOS, Windows, or Linux. Agents on a laptop stop when it sleeps.

For cloud agents, compare Capy, Amp, Factory, Replicas, Conductor, OpenHands, and Vespin on three things: whether your plan works there, whether your git host is supported, and what you pay for machines. [Running coding agents in parallel](run-coding-agents-in-parallel.md) covers more options.

If you only use one lab's models, just use that lab's own agent.
