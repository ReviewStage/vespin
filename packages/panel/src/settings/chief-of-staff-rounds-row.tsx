import { ROUNDS_MODE, type RoundsMode } from "@repo/features/chief-of-staff-rounds";
import {
  ROUNDS_MODE_WORD,
  ROUNDS_MODES_SHOWN,
  ROUNDS_WORDS,
  roundsHeadLine,
} from "@repo/features/chief-of-staff-rounds-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { BUTTON_VARIANT, Button, CHOICE_BAR_LOOK, ChoiceBar, Inline, SettingsRow } from "@repo/ui";
import { useChangeRounds, useRounds, useRoundsOn } from "../chief-of-staff-rounds.js";
import { refusedShown } from "../failure-report.js";

export function ChiefOfStaffRoundsRow({
  agentId,
  ownChief,
}: {
  agentId: string;
  ownChief: boolean;
}): React.JSX.Element | null {
  const shown = useRoundsOn() && ownChief;
  const rounds = useRounds(agentId, shown);
  const change = useChangeRounds(agentId);

  if (!shown) return null;
  const mode = rounds?.mode ?? ROUNDS_MODE.DYNAMIC;
  const now = Date.now();
  const paused = (rounds?.pausedUntil ?? 0) > now;
  const line = rounds === undefined ? undefined : roundsHeadLine(rounds, now);

  return (
    <SettingsRow
      label={ROUNDS_WORDS.LABEL}
      description={line === undefined ? ROUNDS_WORDS.LINE : `${ROUNDS_WORDS.LINE} ${line}.`}
      error={refusedShown(
        change.isError ? ROUNDS_WORDS.WRITE_FAILED : undefined,
        FAILURE_SURFACE.SETTING_WRITE,
      )}
    >
      {() => (
        <Inline>
          {mode === ROUNDS_MODE.OFF ? null : (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              busy={change.isPending && change.variables?.paused !== undefined}
              busyLabel={ROUNDS_WORDS.SAVING}
              onClick={() => change.mutate({ paused: !paused })}
            >
              {paused ? ROUNDS_WORDS.RESUME : ROUNDS_WORDS.PAUSE}
            </Button>
          )}
          <ChoiceBar
            label={ROUNDS_WORDS.LABEL}
            items={ROUNDS_MODES_SHOWN.map((value) => ({ value, label: ROUNDS_MODE_WORD[value] }))}
            value={mode}
            look={CHOICE_BAR_LOOK.SEGMENTED}
            onChange={(picked: RoundsMode) => change.mutate({ mode: picked })}
          />
        </Inline>
      )}
    </SettingsRow>
  );
}
