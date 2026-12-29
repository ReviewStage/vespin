import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import type {
  InstalledSkillFailedView,
  InstalledSkillInstallView,
} from "@repo/features/installed-skill-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SKILLS_LINE } from "@repo/features/skills-settings-words";
import {
  ANNOUNCE,
  CHOICE_LOOK,
  CHOICE_SELECT,
  Checkbox,
  ChoiceList,
  GAP,
  SETTINGS_ROW_STATE,
  SettingsRowStateLine,
  STATUS_TONE,
  Stack,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { actFailureWords } from "../act.js";
import { useToast } from "../toast.js";
import { useAnnounceShown } from "../use-announce-shown.js";

export const NONE_TICKED: readonly string[] = [];

interface PickedSkill {
  readonly name: string;
  readonly description?: string | undefined;
  readonly added?: boolean | undefined;
}

export function FormLine({
  text,
  attention,
}: {
  text: string;
  attention: boolean;
}): React.JSX.Element {
  useAnnounceShown(attention ? ANNOUNCE.ALERT : ANNOUNCE.POLITE, text);

  return (
    <SettingsRowStateLine
      block
      state={attention ? SETTINGS_ROW_STATE.ATTENTION : SETTINGS_ROW_STATE.PLAIN}
    >
      <ReplayPrivate>{text}</ReplayPrivate>
    </SettingsRowStateLine>
  );
}

export function SkillPicks({
  legend,
  skills,
  ticked,
  disabled,
  onTick,
}: {
  legend: string;
  skills: readonly PickedSkill[];
  ticked: readonly string[];
  disabled: boolean;
  onTick: (ticked: readonly string[]) => void;
}): React.JSX.Element {
  const every = skills.filter((skill) => skill.added !== true).map((skill) => skill.name);
  const all = ticked.length === every.length;

  return (
    <Stack gap={GAP.CONTROL}>
      {every.length > 1 ? (
        <Checkbox
          checked={all}
          mixed={!all && ticked.length > 0}
          disabled={disabled}
          onChange={(on) => onTick(on ? every : NONE_TICKED)}
        >
          {SKILLS_LINE.SELECT_ALL}
        </Checkbox>
      ) : null}
      <ChoiceList
        legend={legend}
        select={CHOICE_SELECT.MANY}
        look={CHOICE_LOOK.MARKED}
        disabled={disabled}
        options={skills.map((skill) => ({
          value: skill.name,
          label: skill.name,
          detail: skill.description,
          ...(skill.added === true
            ? { badge: SKILLS_LINE.ALREADY_ADDED, disabled: true }
            : undefined),
          replayMasked: true,
        }))}
        value={ticked}
        onChange={onTick}
      />
    </Stack>
  );
}

export function useAddSkillsAtOnce({
  onWritten,
  onClose,
}: {
  onWritten: (skill: InstalledSkillSummary) => void;
  onClose: () => void;
}): (
  sent: Promise<InstalledSkillInstallView>,
  lineOf: (failed: InstalledSkillFailedView) => string,
) => void {
  const toast = useToast();

  return (sent, lineOf) => {
    onClose();

    const refusedWith = (words: string, cause: unknown) =>
      toast({
        words,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.SKILL_ADD, cause },
      });

    void sent.then(
      (answer) => {
        if ("failure" in answer) {
          refusedWith(lineOf(answer), { failure: answer.failure });

          return;
        }

        for (const made of answer.skills) onWritten(made);
      },
      (cause: unknown) => refusedWith(actFailureWords(cause), cause),
    );
  };
}
