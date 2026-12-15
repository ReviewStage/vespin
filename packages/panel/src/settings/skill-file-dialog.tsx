import type {
  InstalledSkillContent,
  InstalledSkillSummary,
} from "@repo/features/installed-skill-route-wire";
import type { InstalledSkillContentView } from "@repo/features/installed-skill-view";
import { formatBytes } from "@repo/features/number-format";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { failureLine, fencedSkillFile, SKILLS_LINE } from "@repo/features/skills-settings-words";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import {
  DIALOG_SIZE,
  Dialog,
  DialogActions,
  ErrorState,
  Fact,
  Facts,
  GAP,
  SpinnerRegion,
  Stack,
  TEXT_ELEMENT,
  TEXT_FONT,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { unreadShown } from "../failure-report.js";
import {
  installedSkillContentQuery,
  installedSkillContentRetryMutation,
  useHeld,
} from "../live-reads.js";
import { MarkdownMessage } from "../markdown-message.js";

export const SKILL_CONTENT_READ = {
  READING: "reading",
  FAILED: "failed",
  READ: "read",
} as const;

const READING = { kind: SKILL_CONTENT_READ.READING } as const;

export type ContentRead =
  | { readonly kind: typeof SKILL_CONTENT_READ.READING }
  | { readonly kind: typeof SKILL_CONTENT_READ.FAILED; readonly line: string }
  | { readonly kind: typeof SKILL_CONTENT_READ.READ; readonly content: InstalledSkillContent };

function heldContentRead(held: HeldRead<InstalledSkillContentView>): ContentRead {
  const view = heldValue(held);

  if (view === undefined) {
    return held.standing === HELD_STANDING.NEVER_FAILED
      ? { kind: SKILL_CONTENT_READ.FAILED, line: SKILLS_LINE.VIEW_FAILED }
      : READING;
  }

  if ("failure" in view) return { kind: SKILL_CONTENT_READ.FAILED, line: failureLine(view) };

  return { kind: SKILL_CONTENT_READ.READ, content: view };
}

interface SkillContent {
  readonly read: ContentRead;
  readonly retry: () => void;
}

export function useSkillContent(workspaceId: string, skillId: string): SkillContent {
  const held = useHeld(installedSkillContentQuery(workspaceId, skillId));
  const { mutate: readAgain } = useMutation(installedSkillContentRetryMutation());

  return { read: heldContentRead(held), retry: () => readAgain({ workspaceId, skillId }) };
}

export function SkillFileDialog({
  open,
  workspaceId,
  skill,
  onClose,
  onExited,
}: {
  open: boolean;
  workspaceId: string;
  skill: InstalledSkillSummary;
  onClose: () => void;
  onExited: () => void;
}): React.JSX.Element {
  const { read, retry } = useSkillContent(workspaceId, skill.id);

  return (
    <Dialog
      open={open}
      title={skill.name}
      size={DIALOG_SIZE.WIDE}
      replayUnmasked
      titleReplayMasked
      onDismiss={onClose}
      onExited={onExited}
      actions={<DialogActions onDone={onClose} />}
    >
      {read.kind === SKILL_CONTENT_READ.READING ? (
        <ReplayMask>
          <SpinnerRegion label={`Loading ${skill.name}`} delay />
        </ReplayMask>
      ) : read.kind === SKILL_CONTENT_READ.FAILED ? (
        <ErrorState failure={unreadShown(FAILURE_SURFACE.SKILL_READ)} onRetry={retry}>
          <ReplayMask>{read.line}</ReplayMask>
        </ErrorState>
      ) : (
        <Stack gap={GAP.FIELD}>
          <ReplayMask>
            <MarkdownMessage words={fencedSkillFile(read.content.skillFile)} link={null} />
          </ReplayMask>
          <Stack gap={GAP.ITEM}>
            <Text variant={TEXT_VARIANT.SECTION} as={TEXT_ELEMENT.H3}>
              {SKILLS_LINE.FILES}
            </Text>
            <Facts>
              {read.content.files.map((file) => (
                <Fact
                  key={file.path}
                  label={
                    <Text
                      as={TEXT_ELEMENT.SPAN}
                      variant={TEXT_VARIANT.INHERIT}
                      font={TEXT_FONT.MONO}
                    >
                      <ReplayMask>{file.path}</ReplayMask>
                    </Text>
                  }
                >
                  {formatBytes(file.bytes)}
                </Fact>
              ))}
            </Facts>
          </Stack>
        </Stack>
      )}
    </Dialog>
  );
}
