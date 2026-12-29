---
title: How to run parallel coding agents as a solo founder
description: How one person can run several Claude Code, Codex, and Antigravity agents without reading every chat, and what the tools for it cost.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: How many coding agents can one person run at once?
    a: Start with two or three. When we ran more than three in separate chats, we got burnt out just trying to keep up. You can run more once something else tracks them for you, but you still have to review what they ship.
  - q: What does it cost per month?
    a: "Claude Pro and ChatGPT Plus are $20 a month each, so $40 before tax gets you both agents and both vendors' clouds. Heavier plans start at $100 each. The tools below that publish a price start between $0 and $20 a month."
  - q: Do I need to keep my laptop open?
    a: Not if the agents run in the cloud. Agents running on your computer pause when it sleeps and stop when it shuts down.
  - q: Can I run agents from my phone?
    a: Yes. The Claude and ChatGPT apps both start cloud tasks. Conductor, Orca, and Devin have phone apps, and Capy works in a phone's browser. Vespin works in a phone's browser too, and its iPhone app is a TestFlight beta.
---

If you're running coding agents on your own, put each task in its own cloud sandbox, use the Claude and ChatGPT subscriptions you already pay for, and put one agent in charge of coordinating the rest so you only answer questions and review PRs. If you only use Claude Code or only Codex, you can do most of this without adding another tool.

We build Vespin, so we're biased. The facts on the other tools come from their own sites as of December 29, 2026.

## The hard part is keeping up

Spinning up five agents takes a minute. The bottleneck is your attention. Once we tried running more than three chats at once, we spent half our time reading walls of text just to figure out which agent was stuck and which one was waiting on us.

On a team, you split that up. Solo, you're also doing sales and support, so an agent can sit blocked on a yes-or-no question all afternoon. Adding more agents doesn't help when you can't keep track of the ones you have.

## Give agents work that doesn't overlap

Two agents editing the same files will eat up whatever time they saved. Split tasks by area (billing in one, onboarding in another) and ask for one small PR per task. You're the only reviewer, so small diffs matter.

Put your conventions and test commands in `CLAUDE.md` or `AGENTS.md` once. If an agent can't run your tests, you end up doing it yourself.

Keep merges, database migrations, and payment code for yourself. Turn on branch protection on GitHub too, because telling an agent not to push to `main` is just a prompt.

## Let one agent hand out the work

Past three or so agents, stop managing each chat yourself. Talk to one agent that delegates and tracks the rest.

In Vespin, that's your Chief of Staff. You message it, and it creates tasks, spins up agents, or hands work off to [managers](/docs/managers), which are long-lived agents that own an area like backend or releases and remember your context there. Solo, you don't need many: start with the Chief of Staff and add a manager once you're repeating yourself on the same part of the codebase.

Other tools have similar features. [Claude Code Projects](https://code.claude.com/docs/en/claude-projects) (public beta) runs parallel Claude sessions from one thread. Conductor has [Conductors](https://www.conductor.build/changelog), and Capy has [Captains](https://docs.capy.ai/captains).

Coordinators burn quota too. For a quick one-off fix, just start a single agent directly.

## Check one list

You want one place showing what's actually waiting on you, without the noise of agents still working. Claude Code Projects groups those threads under "Waiting on you". Locally, [`claude agents`](https://code.claude.com/docs/en/agent-view) shows which Claude Code sessions need input.

Vespin uses a decision [inbox](/docs/inbox). Agents post a question, to-do, or decision with options and keep going once you reply. When managers ask something in their own chat, it lands in the same inbox. Your Chief of Staff also checks on open work at 9:00 every weekday and only pings you if something changed or needs a call.

You still have to review the PRs. Three merged PRs at the end of the day beats ten sitting open.

## Keep the bill predictable

You pay for models and sometimes for compute. Flat subscriptions cap the model bill: [Claude Pro](https://claude.com/pricing) is $20/mo, Max is $100/mo, and Ultra is $200/mo. [ChatGPT Plus](https://learn.chatgpt.com/docs/pricing) is $20/mo, and Pro starts at $100/mo.

Parallel agents share the same quota. Anthropic notes that [ten background sessions use your quota about ten times as fast as one](https://code.claude.com/docs/en/agent-view#limitations). Having both Claude and ChatGPT subscriptions gives you a second pool of usage when the first hits its limit.

Surprise bills happen after you hit the cap. API keys and extra usage credits keep billing, so leave them off if you want a hard ceiling. In Vespin, agents fall through your plans and keys in the order you set, and you can [cap a Claude or Codex plan](/docs/usage#cap-a-plan) to keep headroom for yourself. When everything in your list is maxed out, the turn waits for a reset.

## Cloud first, your Mac when you need it

Run agents in cloud sandboxes by default. Each one gets its own checkout and keeps running after you close your laptop, so you can answer questions from your phone.

Some tasks still need local hardware: Xcode, an iOS simulator, or a local database. Claude Code has [Remote Control](https://code.claude.com/docs/en/remote-control) to steer a local session from your phone. In Vespin, you can [connect your Mac or a Linux box](/docs/machines) and target it when starting an agent, or let a cloud agent run a command on your Mac (it asks before running by default). Either way, your Mac has to stay awake and logged in.

## What the options cost

| Tool | Agents | Runs on | On your phone | Price of the tool |
| --- | --- | --- | --- | --- |
| [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) | Claude Code | Anthropic's cloud | Claude app | Included from Claude Pro, $20/mo |
| [Codex cloud](https://learn.chatgpt.com/docs/cloud) | Codex | OpenAI's cloud | ChatGPT app | Included from ChatGPT Plus, $20/mo |
| [Conductor](https://www.conductor.build/docs/reference/harnesses) | Claude Code, Codex, Antigravity, and others | Your Mac, or its cloud on Pro | iPhone app | Free on your Mac. We couldn't find a public price for Pro |
| [Orca](https://orca.dev) | Claude Code, Codex, and other CLI agents | Your computer, an SSH host, or a cloud VM | iOS and Android apps | Free, MIT |
| [Capy](https://capy.ai/pricing) | Its own, on the model you pick | Its cloud, or your computer | Phone browser | Free on your computer. Cloud from $20/mo |
| [Devin](https://devin.ai/pricing) | Devin | Its cloud, or your computer | Phone app | Cloud from $20/mo |
| [Vespin](https://github.com/ReviewStage/vespin) | Claude Code, Codex, Antigravity, Grok Build | Cloud, your Mac, or Linux | Phone browser, iPhone beta | Free for now, Apache-2.0 |

Prices are for monthly billing before tax. Conductor, Orca, and Vespin don't sell model usage, so you bring a plan or API key. Capy's $20 plan includes $20 of model usage, and Capy also takes Claude and ChatGPT plans. Devin's Pro plan includes a usage allowance and can [use your ChatGPT plan](https://docs.devin.ai/admin/billing/chatgpt) for GPT models.

## Which one we'd pick

If you only use Claude Code, use Claude Code on the web and try Projects. If you only use Codex, use Codex cloud. You already pay for them, and there's nothing else to set up.

If you want parallel agents locally for free, use Conductor on Mac or Orca on macOS, Windows, or Linux. Orca is also a good fit if you already have your own server.

Capy makes sense if you plan to hire soon, since its plans cover the whole organization with no per-seat fee and put machines and some model usage on one bill. Devin makes sense if you want one vendor for both the agent and the cloud and don't care about running Claude Code or Codex directly.

Vespin is a Slack-style workspace and decision inbox (macOS, web, iOS) with a Chief of Staff that delegates to Claude Code, Codex, and Antigravity on your own subscriptions. It's Apache-2.0 and free to use hosted for now. The trade-offs: it only supports GitHub repos, the iOS app is still [on TestFlight](https://testflight.apple.com/join/GFCeHZ9K), and it's overkill if you're only running one agent at a time.

For setup steps, see our guides to [Claude Code](run-claude-code-in-the-cloud.md) and [Codex](run-codex-in-the-cloud.md) in the cloud, or [the parallel agents guide](run-coding-agents-in-parallel.md) for more local tools.
