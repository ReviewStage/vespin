import { PRODUCT_NAME } from "@repo/features/product-name";

export function linkRuleWords(home: string): string {
  return (
    `A thing of ${PRODUCT_NAME}'s a tool answered, an agent, a task, an automation, a member, a ` +
    "thread, or a page, by its link built from the id that tool answered, " +
    `under the workspace's address \`${home}\`, its words the name it answered, never the ` +
    `name in quotes or a bare id: an agent \`${home}/agent/<agent-id>\`, a task ` +
    `\`${home}/task/<task-id>\`, an automation \`${home}/automation/<automation-id>\`, a member ` +
    `\`${home}/person/<user-id>\`, a thread \`${home}/inbox/<item-id>\`, and a page under the ` +
    `task it was shown on, \`${home}/task/<task-id>/page/<page-id>\`, or, for one shown on no ` +
    `task, under the agent it stands on, \`${home}/agent/<agent-id>/page/<page-id>\`, and a ` +
    "section of a page as that link plus `#<heading-id>`; such as " +
    `\`[@Nightly triage](${home}/automation/<automation-id>)\`. Write one only once the tool ` +
    "that answers its id has answered, never with a placeholder for the id, so a thing you " +
    "start is linked only in a call after the one that starts it."
  );
}

export function placeholderLinksWords(targets: readonly string[]): string {
  return (
    `these links hold a placeholder where an id goes, so they lead nowhere: ${targets.map((target) => `\`${target}\``).join(", ")}. ` +
    "Write each from the id the tool answered, once it has answered."
  );
}

export function missedLinksWords(missed: readonly (readonly [string, string])[]): string {
  return (
    `these links lead nowhere: ${missed.map(([target, why]) => `\`${target}\` (${why})`).join("; ")}. ` +
    "Write each from the id the tool that found it answered, or leave it out."
  );
}
