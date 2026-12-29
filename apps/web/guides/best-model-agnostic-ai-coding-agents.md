---
title: The best model-agnostic AI coding agents
description: Coding agents and workspaces that run models from more than one lab, how each one handles your own plans and keys, and what they cost.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: What does model-agnostic mean for a coding agent?
    a: You can choose models from more than one lab. Some tools do it with one agent that calls many models, such as OpenCode. Others run each lab's own agent, such as Claude Code and Codex, in one app.
  - q: Can I switch models in the middle of a task?
    a: In many of them. OpenCode, Capy, Amp, Factory, and OpenHands let you change the model in a running session. Replicas and Vespin can move a chat from one vendor's agent to another's and pass the conversation along. The first message after a switch usually costs more, because the new model has no prompt cache to read from.
  - q: Can I use my Claude or ChatGPT plan?
    a: Usually. Conductor, Orca, Paseo, Replicas, and Vespin run Claude Code and Codex on your own sign-ins. Capy and Amp take both plans. OpenCode takes a ChatGPT plan directly and a Claude plan through Claude Code on your machine. Factory's free plan lists ChatGPT and GitHub Copilot.
  - q: Which ones are open source?
    a: OpenCode, OpenHands, and Orca are under the MIT license. Cline, Paseo, and Vespin are under Apache-2.0.
  - q: Which ones can run local models?
    a: OpenCode, Cline, and Factory's Droid all document running models on your own hardware through tools such as Ollama. Conductor can reach local models through OpenCode.
---

There are two kinds of model-agnostic coding agent. OpenCode, Cline, Factory, Capy, and Amp have one agent that calls many models. Conductor, Orca, Paseo, Replicas, and Vespin run several agents, such as Claude Code, Codex, and Antigravity, in one workspace. OpenHands does both.

We build Vespin, so we have a stake in this. The list isn't ranked.

## One agent or several

A harness is the program around the model. It decides what the model reads and which tools it can call.

With one harness, your settings and permissions stay the same when you change models. It's the easier way to try open-weight models too.

With several, Claude runs in Claude Code and GPT runs in Codex, and you can use the plans you already pay for. The downside is that each one has its own settings and permission modes, and you only get the harnesses the workspace supports.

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

We checked these on each vendor's own pages on December 29, 2026. Prices are for monthly billing. OpenCode Go and the paid Factory, Capy, and Amp plans include some model usage. With the rest, you pay for models separately.

## Agents that call many models

[OpenCode](https://opencode.ai) is an open-source agent for the terminal, desktop, and phone. It connects to more than 200 providers, including local models, and [`/models`](https://opencode.ai/docs/models) switches the model in a session. Bring your own keys, or pay $10 a month for [OpenCode Go](https://opencode.ai/console/go), which is mostly open-weight models. Agents run on your own machine.

[Cline](https://github.com/cline/cline) is an open-source agent for VS Code, JetBrains, the terminal, and the desktop. It takes keys from [30+ providers](https://docs.cline.bot/provider-config/other-30-plus-providers) and runs [local models](https://docs.cline.bot/running-models-locally/overview). Cline is [joining Replit](https://docs.cline.bot/joining-replit). Cline accounts and credits stop working on January 15, 2027, but the apps keep working with your own provider.

[Factory](https://factory.com/pricing) makes an agent called Droid. It runs on your computer or on [cloud computers Factory hosts](https://docs.factory.com/droid-computers/overview), with [Claude, GPT, Gemini, and open-weight models](https://docs.factory.com/models). Models you add with your own key work in the CLI and desktop app, but [not in the hosted web or mobile apps](https://docs.factory.com/model-independence/byok).

[Capy](https://capy.ai) runs agents in its cloud or on your computers. It has models from Anthropic, OpenAI, Google, and xAI, and [takes Claude, Codex, GitHub Copilot, and SuperGrok plans](https://docs.capy.ai/models-and-pricing) or API keys with no markup. You pay per organization, not per seat. It [only works with GitHub.com](https://docs.capy.ai/integrations/github).

[Amp](https://ampcode.com/docs) runs agents in its cloud or on your computer. You can [change a thread's model at any time](https://ampcode.com/docs/model-selector) and [connect your own plans, keys, or gateway](https://ampcode.com/docs/customize/model-routing). It adds no fee to tokens from your plans, but Enterprise pricing can add one to tokens from your API keys.

[OpenHands](https://github.com/OpenHands/OpenHands) is an open-source agent and an app for running it. It works with any model and can [switch models mid-conversation](https://docs.openhands.dev/openhands/usage/settings/llm-settings). The same app [runs Claude Code, Codex, Pi, and OpenCode](https://docs.openhands.dev/openhands/usage/agent-canvas/acp-agents). Host it yourself or connect it to OpenHands Cloud. Its $500 Teams plan is self-hosted too.

## Workspaces that run several agents

[Conductor](https://www.conductor.build) is a Mac app that runs [Claude Code, Codex, Grok Build (listed there as Cursor), OpenCode, Muse Code, and Antigravity](https://www.conductor.build/docs/reference/harnesses). The app is free. [Cloud workspaces](https://www.conductor.build/docs/cloud/faq) need a Pro, Team, or Enterprise plan, and only work with GitHub. Conductor is [part of Meta](https://www.conductor.build/announcement) now and says it's still developing the app.

[Orca](https://orca.dev) is an open-source desktop app for macOS, Windows, and Linux. It runs any agent that works in a terminal, and [dozens are already set up](https://orca.dev/docs/agents/supported). Agents [run](https://orca.dev/docs/ways-to-run) on your computer, over SSH, or in cloud VMs. You bring the cloud account and pay that provider.

[Paseo](https://paseo.sh) is open source. You run its server on the machines where agents work, then connect from desktop, phone, web, or the CLI. It [supports 11 agents natively](https://paseo.sh/docs/providers), including Claude Code, Codex, Copilot, OpenCode, and Antigravity, and lists 37 more. [Paseo Hub](https://paseo.sh/hub) starts agents from GitHub, Slack, or a schedule. You can self-host it or pay for the hosted one.

[Replicas](https://replicas.dev) runs Claude Code, Codex, Grok Build, Antigravity, Muse Code, OpenCode, and Pi in cloud VMs. It works with GitHub and GitLab, and you can [move a chat from one agent to another](https://docs.replicas.dev/features/workspaces/chat-forking). Its [plans](https://replicas.dev/pricing) pay for the machines. You bring the model account.

[Vespin](https://vespin.dev) is a Slack-style workspace and decision inbox. A Chief of Staff bot delegates your work to Claude Code, Codex, Antigravity, and Grok Build agents, in cloud sandboxes or on your own machines. You can switch an agent to another vendor's model between turns. It's open source, and agents run on [your own plans or API keys](https://vespin.dev/docs/install). Grok Build only takes an API key. We don't run OpenCode, Pi, or Cline. If you need one of those, use another tool on this page.

## Switching models costs tokens

A prompt cache belongs to one model. When you switch, [the new model reads the whole thread without a cache](https://ampcode.com/docs/model-selector), so the next message costs more than usual. On a long task, we'd wait until a piece of work is done, or start a second agent on the other model and have it review the first one's work.

## Which one to pick

For one open-source agent with the most models, start with OpenCode. For the same thing inside VS Code or JetBrains, use Cline.

For Claude Code and Codex on your own computer, try Conductor on a Mac, or Orca or Paseo on macOS, Windows, or Linux. Agents on a laptop stop when it sleeps.

For agents in the cloud, compare Capy, Amp, Factory, Replicas, Conductor, OpenHands, and Vespin. Check that your plan works there, that your git host does, and what you pay for machines. [Running coding agents in parallel](run-coding-agents-in-parallel.md) covers more of them.

If you only use one lab's models, use that lab's own agent.
