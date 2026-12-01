---
title: Vespin vs Devin
description: Devin is Cognition's own agent, sold with its own usage plans, in the cloud, a desktop app, and a CLI. Vespin runs Claude Code and Codex on your own Claude or ChatGPT plan, in the cloud or on your machines. Here's how they differ.
published: 2026-11-30
updated: 2026-11-30
related: [run-coding-agents-in-parallel, where-vespin-agents-run, how-vespin-isolates-coding-agents]
faq:
  - q: Can Devin run Claude Code or Codex?
    a: "Devin Desktop, which used to be Windsurf, can run Claude Code, Codex CLI, and other agents on your machine through the [Agent Client Protocol](https://docs.devin.ai/desktop/acp), billed by their own providers. Devin's cloud sessions run Cognition's own agent."
  - q: How much does Devin cost?
    a: "Devin's [pricing page](https://devin.ai/pricing) lists Free, Pro at $20 a month, Max at $200 a month, Teams at $80 a month in prepaid credits, and Enterprise. Usage past a plan's quota is billed at API pricing."
  - q: Does Vespin bill me for the model?
    a: No. Vespin's agents run on your own Claude or ChatGPT plan or API key. Vespin's app is free, and each workspace gets $10 of cloud usage a month, and usage past that needs billing set up.
  - q: My code is on GitLab, Bitbucket, or Azure DevOps. Which one works?
    a: "Devin connects to [GitHub](https://docs.devin.ai/integrations/gh), [GitLab](https://docs.devin.ai/integrations/gitlab), [Bitbucket](https://docs.devin.ai/integrations/bitbucket), and on Enterprise, [Azure DevOps](https://docs.devin.ai/enterprise/integrations/azure-devops). Vespin works only with GitHub."
---

Devin is Cognition's autonomous coding agent, sold on Cognition's own usage plans, and it runs in Cognition's cloud, in the Devin Desktop app, and in the Devin CLI. Vespin doesn't make a coding agent of its own: its agents, Managers included, run Anthropic's Claude Code or OpenAI's Codex on your own Claude or ChatGPT plan or API key, in a cloud sandbox for each agent or on your own machines. The main question is whose agent you want, and which bill it runs on.

We build Vespin, so read this with that in mind. We checked every Devin fact below on Cognition's own pages on November 30, 2026, and we link each one.

## At a glance

| | Devin | Vespin |
| --- | --- | --- |
| Where agents run | [A VM per session](https://devin.ai) in Cognition's cloud, or on your machine with Devin Desktop or the CLI | A [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) per agent, your Mac, or a Linux machine you add |
| Agents | Devin. Devin Desktop also runs [Claude Code, Codex, and other ACP agents](https://docs.devin.ai/desktop/acp) locally | Claude Code, Codex |
| Model billing | [Devin's plan quota, then API pricing](https://devin.ai/pricing). GPT usage can go on a [personal ChatGPT plan](https://docs.devin.ai/admin/billing/chatgpt) | Your own Claude or ChatGPT plan, or an API key |
| Price | [Free, Pro $20, Max $200, Teams $80 a month, Enterprise](https://devin.ai/pricing) | Free app. $10 of cloud usage a month included per workspace; usage past that needs billing set up |
| Start a task from | [Web app, Slack, Linear, API, CLI, Desktop](https://docs.devin.ai); Jira and Microsoft Teams on [Enterprise](https://docs.devin.ai/admin/billing/self-serve) | Mac app, web app, Slack, automations |
| Git hosts | [GitHub, GitLab, Bitbucket](https://docs.devin.ai/integrations/overview); Azure DevOps on Enterprise | GitHub |
| Desktop platforms | [Mac, Windows, Linux](https://docs.devin.ai/desktop/install) | Mac app (Apple silicon), and a web app for any browser |
| Source | Proprietary | Open source, Apache-2.0 |

## Whose agent, whose bill

Devin is a product with its own models and router. Its paid plans include a daily and weekly [usage quota](https://docs.devin.ai/admin/billing/self-serve) shared across Devin's cloud, desktop, and CLI, with extra usage billed at API pricing. Teams pay a flat $80 a month in prepaid credits shared by the team, and each Teams member can run up to 2 cloud sessions at a time in a [free mode](https://docs.devin.ai/admin/billing/self-serve) on Cognition's SWE-2 model. On Pro, Max, and Teams you can [link a personal ChatGPT Go, Plus, or Pro plan](https://docs.devin.ai/admin/billing/chatgpt) so GPT model usage is billed to it, while other models and the cloud machine time still use Devin's quota.

Vespin bills no model usage. Claude Code and Codex run on the plan or key you already have, and their usage counts toward that plan as it would on your laptop. You can add several plans and keys, and a turn starts on the first with room. The app is free, and so are agents on your own machines. Each workspace gets $10 of cloud usage a month, and usage past that needs billing set up.

## Where the work runs

Devin's cloud [runs every session in its own VM](https://devin.ai) and keeps working with your laptop closed. Devin Desktop, the IDE that was [Windsurf until June 2, 2026](https://docs.devin.ai/desktop/devin-desktop-faq), runs local agents, and its Agent Command Center manages local and cloud agents together. The CLI can [hand a task off](https://docs.devin.ai/cli/handoff) to a cloud session.

Vespin's cloud agents each get a Linux sandbox with a checkout of your repository. See [How Vespin isolates coding agents](how-vespin-isolates-coding-agents.md). An agent can also run on your Mac or a Linux server you add, and you can move one from the cloud to your Mac mid-task. See [Where Vespin agents run](where-vespin-agents-run.md).

## Working as a team

Devin's Teams plan adds shared sessions, SSO, and per-member usage tiers, and Enterprise adds VPC deployment and more admin controls ([pricing](https://devin.ai/pricing)). Devin also offers a code review product, [Devin Review](https://docs.devin.ai/work-with-devin/devin-review).

In Vespin, the workspace is shared: teammates see each other's tasks and agents, can message an agent, and can fork one to carry on with their own plan. When an agent needs a decision, an answer, a to-do done by hand, or a review, it posts a thread to your inbox. A Manager, a long-lived agent you hand work to, starts and follows agents for you, and Memory keeps the team's settled facts for every later agent. A Slack bot starts agents from a mention, and automations start them on a schedule or a GitHub or Sentry event.

## When Devin is the better choice

- You want one vendor for the agent, the models, and the bill.
- Your code is on GitLab, Bitbucket, or Azure DevOps.
- You want Jira or Microsoft Teams integrations, or VPC deployment, on an enterprise contract.
- You want an IDE with local and cloud agents in one window, on Windows or Linux as well as Mac.

## When Vespin is the better choice

- You want Claude Code and Codex, and you already pay for a Claude or ChatGPT plan.
- You want every model's usage, Claude's included, to go on the plan or key you already pay for.
- Some agents need your own Mac or a Linux server.
- You want the code to be open source.
