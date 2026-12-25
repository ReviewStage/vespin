import { readFileSync } from "node:fs";
import path from "node:path";
import type { PageData, Point } from "./series.js";
import { CHARS_PER_TOKEN, TOKEN_KEY_VARIABLE, TOKEN_METHOD, TOKEN_MODEL } from "./tokens.js";

const TEMPLATE = path.join(import.meta.dirname, "page.html");

const TIME_ZONE = "America/New_York";

function escaped(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: TIME_ZONE,
  });
}

function count(value: number): string {
  return value.toLocaleString("en-US");
}

function change(before: number, after: number): string {
  if (before === 0) return "new";
  const percent = Math.round(((after - before) / before) * 100);

  return `${percent >= 0 ? "+" : "−"}${Math.abs(percent)}%`;
}

function prLink(point: Pick<Point, "pr" | "sha">): string {
  return point.pr === null ? `<code>${point.sha}</code>` : `#${point.pr}`;
}

function verdict(data: PageData): string {
  const now = data.points.at(-1);

  if (now === undefined) return "";
  const unit = data.tokens === TOKEN_METHOD.COUNTED ? "tokens" : "estimated tokens";
  const prompt = now.p.coder[0];
  const tools = now.t.coder[0];
  const ratio = Math.round(tools / Math.max(1, prompt));
  const { ago } = data;

  const steepest = data.points
    .slice(1)
    .map((point, index) => {
      const before = data.points[index];

      return { point, delta: before === undefined ? 0 : point.p.coder[0] - before.p.coder[0] };
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];

  const swing =
    steepest === undefined
      ? ""
      : ` The coding agent prompt's largest single change since ${day(data.range.since)} was ${prLink(steepest.point)}, ${escaped(steepest.point.title)} (${steepest.delta >= 0 ? "+" : "−"}${count(Math.abs(steepest.delta))}).`;

  return `<p class="lede"><b>Tools outweigh the prompt about ${ratio} to 1.</b> Today a coding agent gets <b>${count(prompt)} ${unit}</b> of Vespin prompt and <b>${count(tools)} ${unit}</b> of Vespin tool definitions, ${count(now.tl.coder[0])} of them loaded up front. ${data.agoFull ? "In the last 30 days" : `Since ${day(data.ago.date)}`} the coding agent prompt went from ${count(ago.p.coder[0])} to ${count(prompt)} (${change(ago.p.coder[0], prompt)}), the Manager prompt from ${count(ago.p.manager[0])} to ${count(now.p.manager[0])} (${change(ago.p.manager[0], now.p.manager[0])}), and the coding agent's tools from ${count(ago.t.coder[0])} to ${count(tools)} (${change(ago.t.coder[0], tools)}).${swing}</p>
<p class="muted">Every point is a commit on <code>main</code> that changed what agents receive. Hover for the commit, its PR, and the change from the previous point. Click a point to open its PR. Tiles and this summary count ${unit}. The toggle switches the charts to characters. Made ${day(data.generatedAt)}.</p>`;
}

function method(data: PageData): string {
  const { range } = data;

  const skipped =
    range.skipped === 0
      ? "no commit failed to render"
      : `${count(range.skipped)} commit${range.skipped === 1 ? "" : "s"} in ${range.skippedRuns} run${range.skippedRuns === 1 ? "" : "s"} failed to render and ${range.skipped === 1 ? "was" : "were"} skipped`;

  const withTask =
    range.withTask === 0
      ? ""
      : ` At ${range.withTask} point${range.withTask === 1 ? "" : "s"}, the Manager prompt threw for an agent with no task, so the Manager was rendered with the fixture's task instead.`;

  const tokens =
    data.tokens === TOKEN_METHOD.COUNTED
      ? `Real counts from Anthropic's <code>count_tokens</code> endpoint for <code>${TOKEN_MODEL}</code>. Each text is sent as one user message, and the empty message's overhead is subtracted.`
      : `<b>Estimated</b>, since <code>${TOKEN_KEY_VARIABLE}</code> was not set: ${CHARS_PER_TOKEN.prose} characters per token for prompts and ${CHARS_PER_TOKEN.json} for tool JSON, the ratios measured on this history with <code>count_tokens</code> for <code>${TOKEN_MODEL}</code>.`;

  return `<ul>
<li><b>What's rendered.</b> For each commit, <code>tools/prompt-size</code> imports that commit's own <code>agentCoderInstructions</code> (<code>packages/service/src/agents/coder-host/instructions.ts</code>, which also calls <code>managerInstructions</code> and <code>chiefOfStaffLines</code> for a Manager) and its tool catalog (<code>offeredTools</code>, <code>listedTool</code>, <code>loadsFirst</code> in <code>tool-catalog/catalog.ts</code>, the same calls <code>tools/list</code> makes), in a git worktree. These are the real strings each agent got, not source file sizes.</li>
<li><b>Fixture inputs, the same at every commit.</b> A cloud-sandbox agent on a task in <code>acme/app</code>, started on <code>main</code> from a task description. The developer is "Ada Example", the workspace is <code>acme</code>, and the developer is a workspace admin. Commits carry one co-author trailer, the working style is the default, and there are no workspace rules, unconnected integrations, or custom Manager instructions. Slack is not installed, and <b>every experiment and capability gate is open</b>, including gates that were later removed. Two gates stay closed: the Codex-only <code>wakeup</code> gate, because these agents run on Claude Code, and <code>private-manager</code>, because the fixtures work for a shared Manager.${withTask}
  <ul>
  <li><i>Coding agent</i>: started by a member. <i>Coding agent, Manager-started</i>: the same agent, started by a Manager.</li>
  <li><i>Manager</i>: a Manager named "Design" with <code>acme/app</code> and no task. <i>Chief of Staff</i>: the same Manager with the <code>chief_of_staff</code> role and its starter instructions. Before the Chief of Staff gate existed, the two lines overlap.</li>
  <li>The coding-agent tool set uses the member-started coding agent's standing, and the Manager tool set uses the Manager's.</li>
  </ul></li>
<li><b>Tokens.</b> ${tokens} A tool set's total is the sum of its tools, each serialized as <code>{"name","description","input_schema"}</code>. Characters are JavaScript string lengths.</li>
<li><b>Not counted.</b> Claude Code's own <code>claude_code</code> preset prompt and built-in tools (<code>systemPrompt.append</code> in <code>packages/agent-runner/src/harness/claude-code-adapter.ts</code> adds ours after it). Also out: the brief or task description in the first message, the per-turn context from <code>turn-context.ts</code> (task standing, time, memories, spoken-turn notes), the ToolSearch listing of deferred tool names, MCP name prefixes, and integration MCP servers.</li>
<li><b>Which commits.</b> From ${day(range.since)} to <code>main</code> on ${day(data.generatedAt)}. Of the ${count(range.commits)} first-parent commits on <code>main</code> that touched non-test package source, every ${range.stride}th was rendered, then each interval whose output changed was bisected down to the commit that changed it. So each of the ${data.points.length} points is a commit that changed what agents receive. A change undone within the same ${range.stride}-commit window doesn't show.</li>
<li><b>What was skipped.</b> Commits render on today's dependencies, so the range starts where they still load. In range, ${skipped}.</li>
<li><b>Clicking a point</b> tries to open its PR, and also pins the PR link below the chart, since this page may not be allowed to open windows.</li>
</ul>`;
}

export function pageHtml(data: PageData): string {
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");

  return readFileSync(TEMPLATE, "utf8")
    .replace("{{VERDICT}}", () => verdict(data))
    .replace("{{METHOD}}", () => method(data))
    .replace('id="page-data">null<', () => `id="page-data">${json}<`);
}
