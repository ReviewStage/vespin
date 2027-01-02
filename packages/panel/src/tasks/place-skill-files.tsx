import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import type { ReactNode } from "react";
import { appPlatform } from "../app-platform.js";
import { SkillFiles } from "./skill-chip.js";
import type { SkillSource } from "./skill-picker.js";
import type { SkillWithFile } from "./skill-ref.js";
import { useTaskMentions } from "./task-mentions-context.js";

export function PlaceSkillFiles({
  source,
  children,
}: {
  source: SkillSource | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const mentions = useTaskMentions();

  const openSkill = (skill: SkillWithFile) => {
    if (mentions === undefined || mentions.repository === null) return;
    const { onOpenFile } = mentions.doors;

    if (onOpenFile !== undefined) return onOpenFile(skill.path, undefined);
    appPlatform().openGitHub(
      encodeMention({ kind: MENTION_KIND.FILE, path: skill.path }, mentions.doors.place),
    );
  };

  return (
    <SkillFiles source={source} onOpen={openSkill}>
      {children}
    </SkillFiles>
  );
}
