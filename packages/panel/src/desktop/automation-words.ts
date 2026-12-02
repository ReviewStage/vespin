import { AUTOMATION_DELETE_WORDS, automationDeleteTitle } from "@repo/features/automation-words";
import { CONFIRM_LOSS, type DialogQuestion } from "@repo/ui";

export function automationDeleteQuestion(name: string | undefined): DialogQuestion {
  return {
    title: automationDeleteTitle(name),
    body: AUTOMATION_DELETE_WORDS.BODY,
    verb: AUTOMATION_DELETE_WORDS.VERB,
    running: AUTOMATION_DELETE_WORDS.RUNNING,
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
    titleReplayMasked: name !== undefined,
  };
}
