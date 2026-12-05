# Representing the orchestrator

The answer to [LUKE-377](https://linear.app/stage-review/issue/LUKE-377/figure-out-how-to-represent-orchestrator-agent)
is a **Manager**: a persistent agent in the workspace that people talk to
about outcomes, and that organizes work through tasks and coding agents.
Planning and execution belong to the same conversation. A person can ask
for a plan, refine it, and ask the Manager to carry it through without
repeating the context to each worker.

The issue predates Vespin's current Manager implementation. This document
records how that implementation answers the question and where its limits
remain; it does not propose another agent kind or change runtime behavior.

## The representation

| Thing | Responsibility | Where a person finds it |
| --- | --- | --- |
| Manager | Understand the outcome, plan, delegate, relay decisions, and report useful results across tasks. | Its named workspace sidebar entry, chat, and Overview. |
| Task | Keep the agreed scope, description, assignee, status, and dependencies. | The task list, its parent and subtasks, and its Overview. |
| Coding agent | Work on a concrete brief, publish changes, and report back. | Its task's agent tab, transcript, and pull request. |
| Coding agent coordinating a task | Split and coordinate one task's rollout using the same agent tools. | An ordinary agent tab on that task. |

The Manager has its own identity, name, face, model, and conversation. It
belongs to a workspace and has no task of its own. Its creator sets it up;
members of that workspace can work with it. Its tools still act under its
creator's account, so the conversational role does not grant new access or
change who pays for an agent.

This is already represented by `AGENT_KIND.MANAGER` and a taskless agent
row. Coding agents remain `AGENT_KIND.CODER` even when they delegate. A
worker's `startedByAgentId` records which agent started it; task parentage
and `blockedBy` describe how the work fits together. These are different
relationships: starting an agent does not make its task a subtask, and
messaging an existing agent does not make the sender its starter.

## What the person sees

The Manager's sidebar entry opens its own page. Its chat is the place to
give direction and receive answers. The working transcript remains
available through **Show work**, so a person can inspect calls and reasoning
without reading every tool result to understand the outcome.

Its Overview makes the delegation visible: **Waiting on you**, **Agents**,
**Pull requests**, **Open tasks**, and **Done this week**. These are views of
the existing work, not a second task board maintained in chat. A person can
open a worker or its pull request to inspect the details and return to the
Manager to change the direction.

Coding agents keep their own transcripts and composers. Their starter is
named with a link back to the starting agent. Direct interaction with a
worker stays possible; the Manager's instructions tell it to relay changes
people give it to the agents affected. This is agent behavior, not an
automatic broadcast of every message to every participant.

The Manager sends messages when it has a plan to discuss, a useful result,
a question, or a material change. Routine agent and CI milestones belong
in the work's existing surfaces. Where Inbox asks are enabled, a decision
is an explicit ask with enough context to answer; the reply is relayed to
the relevant workers. The Manager does not decide a question that a worker
has identified as requiring a person.

## From a request to a result

For example, a person asks a Manager to add teammate invitations:

1. The Manager establishes the goal and resolves missing product decisions
   in the same chat. If the request is only to plan, the deliverable is the
   plan; execution follows the person's direction.
2. It creates a parent task for the outcome and subtasks for independent
   changes, such as the invitation API and invitation UI. Descriptions
   carry what is decided, what is open, and what counts as done. A
   dependency belongs on the task that is blocked.
3. It starts a coding agent on each ready subtask, choosing the model and
   effort for the job. The brief names the Manager, the person who asked,
   the context, the scope, and what to report back. A stacked change names
   the branch it builds on.
4. Workers publish their changes and message the Manager with results or
   blockers. The Manager reads their progress and changes when needed,
   relays decisions, and adjusts the remaining work. Independent work can
   proceed while another worker waits on a decision.
5. The Manager reports what the person can use and what remains unresolved.
   A worker finishing a turn is evidence of that turn ending, not proof
   that its task is done or its pull request merged. Completion follows
   the agreed acceptance criteria and the repository's merge policy.

The existing orchestration skill describes a more specific rollout policy:
one PR per subtask, workers reporting to their starter, dependency-aware
branching, and cleanup after merge. That workflow can be carried out by a
coding agent on a task. A workspace Manager provides the persistent place
above those individual rollouts; it is not necessary to create a Manager
for each PR or task.

## Lifecycle and limits

The Manager's identity persists between turns. Creating it starts no model
session until it receives its first message. Persistence does not mean a
model is continuously running or that a taskless agent has a permanently
live process.

Coordination uses `start_agent`, `message_agent`, `read_agent`, and
`read_agent_changes`. Normal progress reports are messages the worker must
send. The service also attempts to notify the starter when a worker's turn
fails; it does not automatically forward every completed or stopped turn.
Failure delivery is keyed by the turn, but a delivery error is not retried
by that listener. Reading a worker is therefore still necessary when the
expected report has not arrived.

Stopping or archiving a Manager is not a group operation on all the agents
it started. Similarly, the recorded starter relationship is provenance,
not a transferable ownership assignment. A replacement coordinator must
be given the relevant tasks, agents, branches, and reporting instructions.
The current data model does not by itself guarantee recovery of a rollout.

Follow-up work should address a demonstrated gap rather than introduce a
second orchestrator representation. In particular, guaranteed report
delivery, an explicit stop-all interaction, and coordinator handoff would
each need their own behavior and acceptance criteria. This issue's
representation question can be answered by the existing Manager without
claiming those guarantees.

## Implementation references

- [Agent kinds and summaries](../packages/features/src/agent-wire.ts),
  [stored starter relationship](../packages/database/src/schemas/agent.ts),
  and [Manager creation](../packages/service/src/agents/coder-host/manager-start.ts).
- [Manager instructions](../packages/service/src/agents/coder-host/instructions.ts)
  (`managerInstructions`) and the
  [task rollout workflow](../.agents/skills/orchestrate/SKILL.md).
- [Sidebar](../packages/panel/src/desktop/sidebar-managers.tsx),
  [chat](../packages/panel/src/tasks/manager-chat-tab.tsx),
  [Overview](../packages/panel/src/desktop/manager-overview.tsx), and
  [starter navigation](../packages/panel/src/tasks/starting-agent.ts).
- [Agent tools](../packages/service/src/agents/agent-tools.ts),
  [agent messages](../packages/service/src/agents/coder-host/agent-message.ts),
  and [failure reports](../packages/service/src/agents/coder-host/starter-report.ts).
