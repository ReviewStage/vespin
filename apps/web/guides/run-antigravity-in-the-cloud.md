---
title: How to run Antigravity in the cloud
description: Run Google Antigravity off your laptop with Google's Remote Agents, a server of your own, a CI job, or Vespin.
published: 2026-12-29
updated: 2026-12-29
related: [run-claude-code-in-the-cloud, run-codex-in-the-cloud, where-vespin-agents-run]
faq:
  - q: Can I run it on the free plan?
    a: Yes. Google offers Remote Agents on every personal plan, Free included. Free and Google AI Plus have a weekly limit and include Gemini Helium and Gemini Hydrogen. Paid Google AI Pro and Ultra add more models and refresh every 5 hours, up to a higher weekly limit. Google lists the differences on its [plans page](https://antigravity.google/docs/plans/).
  - q: Can I use a Gemini API key?
    a: In Vespin, in a CI job, and with Antigravity CLI on your own server, yes. Remote Agents need a Google sign-in and don't take a key.
  - q: What's the difference between Remote Agents and Remote Control?
    a: Remote Agents run on Google's machines. Remote Control lets you steer Antigravity from a browser or phone while it runs on a computer of yours, which has to stay on.
  - q: Why does Vespin say Gemini and not Antigravity?
    a: Vespin lists these agents under Gemini, the models they run. The program running them is Antigravity CLI.
---

There are four ways to run Antigravity in the cloud: Google's Remote Agents, a server you run, a CI job, or Vespin, which runs Antigravity CLI on your Google AI plan or Gemini API key in a sandbox per agent.

We build Vespin. If Antigravity is the only agent you use, try Google's first.

## Remote Agents

[Remote Agents](https://antigravity.google/docs/remote-agents/) run in an environment Google manages, and they keep working after you close the browser or put your laptop to sleep. You can start one from the web, the desktop app, the mobile app, or the CLI.

1. Open [antigravity.google.com](https://antigravity.google.com) and sign in with a personal Google Account.
2. Create a project and attach your GitHub repositories. Private repositories in one project must all belong to the same owner.
3. Run `/env-setup` in a chat to have the agent work out your install commands. It saves them to `.agents/environment.json` through a pull request, or to the project's setup script. Each new conversation starts in a fresh environment and runs them.
4. Add keys the agent needs as network secrets where you can. Google adds those to outbound requests, so they're never exposed inside the environment. Environment variables are readable by any code that runs there.
5. Describe the task. When it's done, review the diff, commit, and push from the Review Changes pane. To let the agent open pull requests, add the GitHub plugin.

From a terminal, `agy --remote-agent` starts a remote conversation. It doesn't see your local folder, so attach the repository to the project first.

Remote Agents default to Turbo mode, which runs commands without asking. To approve sensitive operations yourself, switch to Request Review in Settings › Permissions.

Work accounts have narrower support. On Gemini Team and Google Workspace pay-as-you-go, an admin has to turn Remote Agents on in the Gemini Admin Console, and GitHub repositories are personal-only. Gemini Enterprise doesn't support Remote Agents.

## On a server you run

Antigravity CLI runs on any Linux server you can reach over SSH, and [Remote Control](https://antigravity.google/docs/remote-control/) lets you use it from a browser or phone.

1. Install the CLI with `curl -fsSL https://antigravity.google/cli/install.sh | bash`, and clone your repository.
2. Run `agy login --no-browser`. Open the link it prints on another computer, sign in, and paste the code back.
3. Run `agy remote-control start --name "my-server"`. On Linux it runs as a background service that starts at boot and stays up after you log out.
4. Open [antigravity.google.com](https://antigravity.google.com) with the same Google Account and pick the server in the instance switcher.

If you'd rather work in the desktop app, it can also [connect to the server over SSH](https://antigravity.google/docs/ssh/).

Remote Control needs an admin to turn it on for eligible work accounts, and it isn't available on Gemini Enterprise. You patch and secure the server yourself, and two agents working at once need separate checkouts or Git worktrees.

## In a CI job

[Headless mode](https://antigravity.google/docs/cli/headless/) runs one prompt and exits. Use it for jobs that start from a push or a schedule.

1. Install the CLI in the job.
2. Store a Gemini API key as a CI secret and pass it to the job as `GEMINI_API_KEY`.
3. Write `{"modelProvider": "gemini"}` to `~/.gemini/antigravity-cli/settings.json`. [The key does nothing without this setting](https://antigravity.google/docs/install/).
4. In the same file, list what the agent may do under `permissions.allow`, such as `command(regex:npm run (build|lint|test))`.
5. Run `agy -p "<task>"`, then push the branch and open the pull request in a later step.

Nobody is there to approve anything, so a tool call that needs approval is denied, and the run carries on and still exits 0. Check stderr for denied tools before you trust a green job.

## The four side by side

| | Remote Agents | Your own server | CI job | Vespin |
| --- | --- | --- | --- | --- |
| Runs on | Google's cloud | Your machine | Your CI runners | A cloud sandbox per agent, or your own machine |
| Pays with | Your Google plan | Your Google plan or API key | API key | Your Google AI plan or API key |
| Starts from | Browser, desktop app, mobile app, terminal | SSH, or a browser with Remote Control | A push, schedule, or other CI trigger | Mac, web, and iOS apps |
| Pull requests | Yes, with the GitHub plugin | You set it up | You set it up | Yes |
| Several at once | Yes | You set it up | Yes | Yes |

## How we run it in Vespin

[Vespin](https://vespin.dev) is an open-source (Apache-2.0), Slack-style workspace for coding agents. It runs Antigravity, Claude Code, Codex, and Grok Build, and agents from different providers can work on one task. Each cloud agent gets its own sandbox and checkout, works on a branch, and opens a pull request. Questions and reviews go to [your inbox](how-the-vespin-inbox-works.md).

1. Download the Mac app or open [vespin.dev/app](https://vespin.dev/app), sign in, and connect GitHub in Settings › Integrations.
2. In Settings › Agents, find Gemini and connect your Google AI plan: sign in with Google, then paste the code Google shows. Or add a Gemini API key from Google AI Studio. The key's Google Cloud project needs billing set up to run Gemini 4 Neon.
3. Make a task, pick a Gemini model, and describe the work.
4. Answer its questions in your inbox and review its pull request.

Gemini agents have two gaps next to Claude Code and Codex. They don't load [skills you install in Vespin](https://vespin.dev/docs/skills), and you can't [cap how much of a Google AI plan they use](https://vespin.dev/docs/usage#cap-a-plan).

With a personal Google Account and no other agents, Remote Agents take less setup. Use Vespin if you want Claude Code or Codex on the same repositories.
