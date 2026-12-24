import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { cn } from "../cn.js";
import { CheckMark } from "../components/choice-list/check-mark.js";
import { CHOICE_BOX } from "../components/choice-list/choice-box.js";
import { ignoredByReplay } from "../session-replay-marks.js";

function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        CHOICE_BOX,
        "peer relative [--ui-focus-ring-offset:var(--ui-space-2)] hover:not-data-checked:not-data-indeterminate:not-data-disabled:not-data-readonly:border-check-edge-hover active:not-data-disabled:not-data-readonly:scale-90 cursor-press data-disabled:cursor-default data-readonly:cursor-default",
        className,
      )}
      {...props}
      inputRef={ignoredByReplay}
    >
      <CheckboxPrimitive.Indicator keepMounted render={<CheckMark />} />
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
