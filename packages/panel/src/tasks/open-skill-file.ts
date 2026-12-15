import { INSTALLED_SKILL_MAIN_FILE } from "@repo/features/installed-skill-wire";
import { createContext, useContext } from "react";
import { TAB_PRESS, type TabPressed } from "./tab-press.js";

export interface SkillFileAsk {
  readonly workspaceId: string;
  readonly skillId: string;
  readonly name: string;
}

export type OpenSkillFile = (skill: SkillFileAsk) => void;

const OpenSkillFileContext = createContext<OpenSkillFile | undefined>(undefined);

export const OpenSkillFileProvider = OpenSkillFileContext.Provider;

export function useOpenSkillFile(): OpenSkillFile | undefined {
  return useContext(OpenSkillFileContext);
}

export function skillFilePressed({ workspaceId, skillId, name }: SkillFileAsk): TabPressed {
  return {
    kind: TAB_PRESS.FILE,
    ref: { path: `${name}/${INSTALLED_SKILL_MAIN_FILE}` },
    reads: { place: { workspaceId, skillId }, repository: null },
  };
}
