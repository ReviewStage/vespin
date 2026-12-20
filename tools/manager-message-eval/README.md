# Manager message eval

Scores what a Manager says to people, its `chat_send` messages and asks, on 40 synthetic situations. It uses the real Manager prompt (`agentCoderInstructions`) and the tools a Manager loads first (`listedTool`), so a change to their words shows up here. Every person, repository, link and picture in the cases is made up; never add a real member's message, transcript or ask.

| Command | What it does |
| --- | --- |
| `pnpm --filter @repo/manager-message-eval eval list` | List the cases and which 16 are held out for test |
| `pnpm --filter @repo/manager-message-eval eval check` | Offline: every case's good answer passes the code checks; spends nothing |
| `pnpm --filter @repo/manager-message-eval eval run --reps 3` | Print the run's size and estimated cost; spends nothing |
| `pnpm --filter @repo/manager-message-eval eval run --reps 3 --yes` | Run every case on Claude Opus 5.5 and grade it, writing `results.jsonl` and `traces/` under `.claude/hillclimb/manager-messages/baseline` (`--out` to change, `--case <id>` for one) |
| `pnpm --filter @repo/manager-message-eval eval calibrate --yes` | Judge the 20 labeled synthetic messages in `src/calibration.ts` and report how often the judge agrees with the labels (bar: 90%), about $0.20 |

A paid run needs Anthropic credentials (`ant auth login`, or `ANTHROPIC_API_KEY`). One full pass is 120 runs, about $8. CI never runs it. A run writes beside its output folder and replaces that folder only once it finishes, so a failed run leaves the last good results in place and its own partial ones beside them.

## Scoring

Each case scores 0–100 on seven criteria (`src/checks.ts`): right moment 25, answer first 15, decision on an ask 15, ask carries everything 15, what changed not how 10, one point and short 10, plain words 10. Code checks what it can (action, intent, ask type, pictures, recommended option, `replaces`, length, ids and branch names); a Claude Sonnet 5.5 judge (`src/judge.ts`) answers yes or no on the rest. Speaking at the wrong moment scores the case 0. Only the criteria a case calls for count toward it.

The output is the layout `/claude-api hillclimb` reads, so a hillclimb can tune the Manager's writing words against it.

## Climbing

1. Label every message in `src/calibration.ts`, then run `eval calibrate --yes` until the judge agrees on 90%. Freeze `src/judge.ts` from then on.
2. Run the baseline. The first run writes `_state.json` with the fixed train and test split.
3. Run `/claude-api hillclimb` on `.claude/hillclimb/manager-messages`. Each round makes one change to the words below, runs `eval run --yes --out .claude/hillclimb/manager-messages/vN`, and keeps the change only if the test score rises above the noise with no criterion dropping.

What a round may change: the `chat_send` description and ask words (`packages/service/src/agents/coder-host/send-to-user-tool.ts`), the ask wording coding agents' Inbox asks share (`askWords` in `packages/service/src/agents/coder-host/inbox.ts`), and the Manager prompt's lines on writing to people (`packages/service/src/agents/coder-host/instructions.ts`). Never the cases, the checks, the judge, a tool schema, or what working styles allow.

The climb stops after 6 rounds, 3 rounds in a row with no gain, or $80. Before the winner merges, the member reads 10 blind before-and-after pairs and the new words must win most of them.
