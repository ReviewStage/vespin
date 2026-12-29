import type { InstalledSkillScope } from "@repo/features/installed-skill-wire";
import type { SkillForm } from "@repo/features/skill-form";
import { heldValue } from "@repo/ui-native";

export interface SkillLeft {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly scope: InstalledSkillScope;
  readonly form: SkillForm;
}

const left = heldValue<readonly SkillLeft[]>([]);

function sameDoor(one: Pick<SkillLeft, "accountId" | "workspaceId">, other: SkillLeft): boolean {
  return one.accountId === other.accountId && one.workspaceId === other.workspaceId;
}

export function skillLeftBehind(refused: SkillLeft): void {
  left.set([...left.read().filter((each) => !sameDoor(refused, each)), refused]);
}

export function skillLeftIn(accountId: string, workspaceId: string): SkillLeft | undefined {
  return left.read().find((each) => sameDoor({ accountId, workspaceId }, each));
}

export function skillLeftTaken(taken: SkillLeft): void {
  left.set(left.read().filter((each) => each !== taken));
}
