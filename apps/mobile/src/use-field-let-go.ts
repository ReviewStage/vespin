import type { PillFieldHandle } from "@repo/ui-native";
import { type RefObject, useEffect } from "react";

type FocusDoors = Pick<PillFieldHandle, "focused" | "focus" | "blur">;

export function useFieldLetGo(field: RefObject<FocusDoors | null>, covered: boolean): void {
  useEffect(() => {
    const held = field.current;

    if (!covered || held === null || !held.focused()) return;
    held.blur();

    return () => held.focus();
  }, [field, covered]);
}
