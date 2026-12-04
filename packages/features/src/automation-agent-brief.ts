import { LINK_ORIGIN } from "./link-home.js";
import { fencedBlock } from "./markdown-fence.js";
import { suggestedWords } from "./suggestion-model.js";

const BRIEF = `# Create an automation

A member asked on the Automations page for an automation that does what their request below says. Make it for them:

1. Work out its trigger, as \`create_automation\` describes the triggers it takes (a webhook is made only on the Automations page), the repositories its runs work in, its prompt, its model and effort, the machine its runs start on (\`list_machines\` lists them), and the connections its runs need.
2. Decide what you can yourself. Ask the member in their inbox only for what you cannot, such as a choice their words leave open.
3. Read the workspace's automations with \`list_automations\`, so you make none that one already does, and check the automations tools can do what is needed. Where they cannot, say so rather than make something else.
4. Create it with \`create_automation\`.
5. Reply with what you made: its name as a link to it, \`[<name>](${LINK_ORIGIN}/<workspace>/automation/<id>)\`, by the id \`create_automation\` answered and the workspace in your task's own link, its trigger, and what each run does.`;

const REQUEST_LEAD = "Their request, in their own words:";

const ASK_CHIEF_FOR_AUTOMATION = "Make me an automation that ";

export const CREATE_WITH_AGENT_WORDS = {
  TITLE: "Create with an agent",
  PLACEHOLDER: "Describe what to automate",
  LABEL: "What to automate",
  TOO_LONG: "That request is too long.",
} as const;

export function automationAgentBrief(request: string): string {
  return `${BRIEF}\n\n${REQUEST_LEAD}\n\n${fencedBlock(request.trim(), "text")}`;
}

export function chiefAskedForAutomation(written: string): string {
  return written.trimEnd().endsWith(ASK_CHIEF_FOR_AUTOMATION.trimEnd())
    ? written
    : suggestedWords(written, ASK_CHIEF_FOR_AUTOMATION);
}
