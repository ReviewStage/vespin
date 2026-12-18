# Manager message eval

Scores what a Manager says to people, its `chat_send` messages and asks, on 40 synthetic situations. It uses the real Manager prompt (`agentCoderInstructions`) and the tools a Manager loads first (`listedTool`), so a change to their words shows up here. Every person, repository, link and picture in the cases is made up; never add a real member's message, transcript or ask.

| Command | What it does |
| --- | --- |
| `pnpm --filter @repo/manager-message-eval eval list` | List the cases and which 16 are held out for test |
| `pnpm --filter @repo/manager-message-eval eval check` | Offline: every case's good answer passes the code checks; spends nothing |
| `pnpm --filter @repo/manager-message-eval eval run --reps 3` | Print the run's size and estimated cost; spends nothing |
| `pnpm --filter @repo/manager-message-eval eval run --reps 3 --yes` | Run every case on Claude Opus 5.5 and grade it, writing `results.jsonl` and `traces/` under `.claude/hillclimb/manager-messages/baseline` (`--out` to change, `--case <id>` for one) |

A paid run needs Anthropic credentials (`ant auth login`, or `ANTHROPIC_API_KEY`). One full pass is 120 runs, about $8. CI never runs it. A run writes beside its output folder and replaces that folder only once it finishes, so a failed run leaves the last good results in place and its own partial ones beside them.

## Scoring

Each case scores 0–100 on seven criteria (`src/checks.ts`): right moment 25, answer first 15, decision on an ask 15, ask carries everything 15, what changed not how 10, one point and short 10, plain words 10. Code checks what it can (action, intent, ask type, pictures, recommended option, `replaces`, length, ids and branch names); a Claude Sonnet 5.5 judge (`src/judge.ts`) answers yes or no on the rest. Speaking at the wrong moment scores the case 0. Only the criteria a case calls for count toward it.

The output is the layout `/claude-api hillclimb` reads, so a hillclimb can tune the Manager's writing words against it.
