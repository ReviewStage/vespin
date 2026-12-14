import { CHIEF_STARTERS, CHIEF_WELCOME, starterDraft } from "@repo/features/chief-welcome";
import { CHIP_LOOK, Chip, TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useDraftWriter } from "../composer-drafts.js";
import { askChiefComposer } from "./chief-composer.js";
import { agentDraftPlace } from "./use-agent-composer.js";

export function ChiefWelcome({
  agentId,
  taskId,
}: {
  agentId: string;
  taskId: string | null;
}): React.JSX.Element {
  const drafts = useDraftWriter();

  return (
    <section
      className="chief-welcome flex min-w-0 flex-col gap-control-gap pb-page-section-gap"
      aria-label={CHIEF_WELCOME.TITLE}
    >
      <Text as={TEXT_ELEMENT.H3} variant={TEXT_VARIANT.LABEL}>
        <ReplayUnmask>{CHIEF_WELCOME.TITLE}</ReplayUnmask>
      </Text>
      <Text tone={TEXT_TONE.MUTED}>
        <ReplayUnmask>{CHIEF_WELCOME.BODY}</ReplayUnmask>
      </Text>
      <ul
        className="chief-starters m-0 flex list-none flex-wrap gap-control-gap p-0"
        aria-label={CHIEF_WELCOME.STARTERS}
      >
        {CHIEF_STARTERS.map((starter) => (
          <li key={starter.label} className="flex min-w-0">
            <Chip
              look={CHIP_LOOK.PILL}
              onClick={() => {
                drafts.update(agentDraftPlace(taskId, agentId, undefined), (was) => ({
                  ...was,
                  text: starterDraft(was.text, starter),
                }));
                askChiefComposer();
              }}
            >
              <ReplayUnmask>{starter.label}</ReplayUnmask>
            </Chip>
          </li>
        ))}
      </ul>
    </section>
  );
}
