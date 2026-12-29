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

Run each task in its own cloud sandbox, pay with the Claude and ChatGPT plans you already have, and let one agent hand out the work so you only answer questions and review pull requests. If you use only Claude Code or only Codex, you can do most of this without buying another tool.

We build Vespin, so we have a stake in this. The facts about the other tools come from their own sites, which we read on December 29, 2026.

## The hard part is keeping up

Starting five agents takes a few minutes. When we ran more than three at a time, we got burnt out reading transcripts to work out which one was stuck, which one was done, and which one needed an answer.

A team splits that work between people. On your own, you're also the one doing sales and support, so an agent can sit on a yes or no question all afternoon. More agents won't fix that. You need fewer places to look.

## Give agents work that doesn't overlap

Two agents changing the same files will cost you the time they saved. Split work by area, such as billing in one task and onboarding in another, and ask for one small pull request per task. Small ones are quicker to review, and you're the only reviewer.

Write down how you want things done once, in `CLAUDE.md` or `AGENTS.md`, along with the commands that run your tests. An agent that can't run the tests hands that job back to you.

Keep merging, database migrations, and anything that touches payments for yourself. Protect your default branch on GitHub too, since an instruction not to push to it is only an instruction.

## Let one agent hand out the work

Past three or so agents, talk to one that starts and follows the others.

In Vespin that's your Chief of Staff. You message it, and it creates the tasks and starts agents on them, or passes the work to [managers](/docs/managers). Those are long-lived agents that each own an area, such as the backend or releases, and remember what you've told them about it. A solo founder doesn't need many. Start with the Chief of Staff and add a manager when you notice you're explaining the same area twice.

Other tools have their own version. [Claude Code Projects](https://code.claude.com/docs/en/claude-projects), in public beta, is one conversation that starts parallel Claude sessions. Conductor has [Conductors](https://www.conductor.build/changelog), and Capy has [Captains](https://docs.capy.ai/captains).

A coordinating agent uses your plan as well. For one small fix, start one agent and skip the coordinator.

## Check one list

You want a list of what's waiting on you, with everything else out of the way. Claude Code Projects lists those threads under "Waiting on you". On your own machine, [`claude agents`](https://code.claude.com/docs/en/agent-view) shows which Claude Code sessions need input.

Vespin has an [inbox](/docs/inbox). An agent posts a decision with options, a to-do, or a question, and it carries on once you answer. Managers ask in their own chat, and the same question shows up in your inbox. Your Chief of Staff also checks on its work at 9:00 every weekday and messages you only if something changed or needs your call.

You still have to read the pull requests. We'd rather have three merged by the end of the day than ten open.

## Keep the bill predictable

You pay for the model and sometimes for the machine it runs on. A flat plan caps the first one. [Claude Pro](https://claude.com/pricing) is $20 a month, Max is $100, and Ultra is $200. [ChatGPT Plus](https://learn.chatgpt.com/docs/pricing) is $20, and Pro starts at $100.

Parallel agents share that plan. Anthropic says [ten background sessions use your quota about ten times as fast as one](https://code.claude.com/docs/en/agent-view#limitations). Paying for both Claude and ChatGPT gives you a second set of limits when the first runs out.

The surprise bills come from what happens after the limit. API keys and extra usage credits both keep charging, so leave them off if you want a fixed cost. In Vespin, agents use your plans and keys in the order you list them, and you can [cap a Claude or Codex plan](/docs/usage#cap-a-plan) to save part of it for yourself. When nothing in your list has room left, the turn waits for a reset.

## Cloud first, your Mac when you need it

Use cloud sandboxes by default. Each agent gets its own checkout, and it keeps going when you close your laptop. Your phone is then enough to answer a question.

Some work needs your own machine, such as Xcode, a simulator, or a local database. Claude Code has [Remote Control](https://code.claude.com/docs/en/remote-control) for steering a local session from your phone. In Vespin you can [add your Mac or a Linux server](/docs/machines) and pick it when you start an agent, or let a cloud agent run a command on your Mac, which asks you first by default. A Mac has to stay awake and logged in for any of this to work.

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

If you only use Claude Code, use Claude Code on the web and try Projects. If you only use Codex, use Codex cloud. You already pay for them, and there's no second account to set up.

If you want several agents at your desk for free, use Conductor on a Mac or Orca on anything. Orca also makes sense if you have a server you want agents to run on.

Capy fits if you expect to hire soon, because its plans cover the whole organization with no charge per seat. It's also one bill for machines and some model usage. Devin fits if you want one vendor to supply the agent and the cloud, and you don't need Claude Code or Codex themselves.

Vespin is a Slack-style workspace and decision inbox with a Chief of Staff that delegates to Claude Code, Codex, and Antigravity. It fits if you want those agents in one place, on your own plans. It only works with GitHub repositories, the iPhone app is still [a TestFlight beta](https://testflight.apple.com/join/GFCeHZ9K), and it's more than you need for one agent at a time.

Our guides to [Claude Code](run-claude-code-in-the-cloud.md) and [Codex](run-codex-in-the-cloud.md) in the cloud have the setup steps, and [the parallel agents guide](run-coding-agents-in-parallel.md) covers more local apps.
