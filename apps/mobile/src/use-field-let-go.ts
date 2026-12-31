import type { PillFieldHandle } from "@repo/ui-native";
import { type RefObject, useEffect } from "react";

export function useFieldLetGo(
  field: RefObject<Pick<PillFieldHandle, "lendFocus"> | null>,
  covered: boolean,
): void {
  useEffect(() => (covered ? field.current?.lendFocus() : undefined), [field, covered]);
}
