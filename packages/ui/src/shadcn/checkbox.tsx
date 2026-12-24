import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { cn } from "../cn.js";
import { CheckMark } from "../components/choice-list/check-mark.js";
import { ignoredByReplay } from "../session-replay-marks.js";

function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer relative flex size-[14px] shrink-0 items-center justify-center rounded-[4px] border border-control-edge bg-field text-on-accent [transition:scale_var(--ui-duration-quick)_var(--ui-motion-pane),background-color_var(--ui-duration-quick)_var(--ui-motion-exit),border-color_var(--ui-duration-quick)_var(--ui-motion-exit)] hover:not-data-checked:not-data-indeterminate:not-data-disabled:not-data-readonly:border-muted-foreground data-checked:border-accent-fill data-checked:bg-accent-fill data-indeterminate:border-accent-fill data-indeterminate:bg-accent-fill data-disabled:opacity-disabled active:not-data-disabled:not-data-readonly:scale-90 cursor-press data-disabled:cursor-default data-readonly:cursor-default",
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
