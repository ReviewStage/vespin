import { ROUNDS_MODE, type RoundsMode } from "@repo/features/chief-of-staff-rounds";
import {
  ROUNDS_MODE_WORD,
  ROUNDS_MODES_SHOWN,
  ROUNDS_WORDS,
  roundsHeadLine,
} from "@repo/features/chief-of-staff-rounds-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  ErrorState,
  Inline,
  SettingsRow,
  Spinner,
} from "@repo/ui";
import { useChangeRounds, useRounds, useRoundsOn } from "../chief-of-staff-rounds.js";
import { readFailedShown, refusedShown } from "../failure-report.js";

export function ChiefOfStaffRoundsRow({
  agentId,
  ownChief,
}: {
  agentId: string;
  ownChief: boolean;
}): React.JSX.Element | null {
  const shown = useRoundsOn() && ownChief;
  const read = useRounds(agentId, shown);
  const change = useChangeRounds(agentId);

  if (!shown) return null;
  const rounds = read.standing;

  if (rounds === undefined) {
    return (
      <SettingsRow label={ROUNDS_WORDS.LABEL} description={ROUNDS_WORDS.LINE}>
        {() =>
          read.failed ? (
            <ErrorState
              failure={readFailedShown(FAILURE_SURFACE.AGENTS_READ, undefined)}
              onRetry={read.retry}
            >
              {ROUNDS_WORDS.READ_FAILED}
            </ErrorState>
          ) : (
            <Spinner label={ROUNDS_WORDS.READING} />
          )
        }
      </SettingsRow>
    );
  }

  const mode = rounds.mode;
  const now = Date.now();
  const paused = (rounds.pausedUntil ?? 0) > now;
  const line = roundsHeadLine(rounds, now);
  const busy = change.isPending;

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
              busy={busy && change.variables?.paused !== undefined}
              busyLabel={ROUNDS_WORDS.SAVING}
              disabled={busy}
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
            disabled={busy}
            onChange={(picked: RoundsMode) => change.mutate({ mode: picked })}
          />
        </Inline>
      )}
    </SettingsRow>
  );
}
