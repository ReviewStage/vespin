import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cn } from "../cn.js";
import { ignoredByReplay } from "../session-replay-marks.js";

export const SWITCH_TRACK =
  "peer group/switch relative inline-flex h-5 w-8 shrink-0 items-center rounded-full border-0 bg-switch-off p-0.5 [--switch-travel:12px] pointer-coarse:-my-0.5 pointer-coarse:h-6 pointer-coarse:w-10 pointer-coarse:[--switch-travel:16px] transition-colors duration-(--ui-duration-pane) ease-motion-exit data-checked:bg-switch-filled not-data-disabled:not-data-readonly:hover:bg-switch-off-hover not-data-disabled:not-data-readonly:hover:data-checked:bg-switch-filled-hover data-disabled:opacity-disabled data-readonly:opacity-disabled cursor-press data-disabled:cursor-default data-readonly:cursor-default pointer-coarse:before:absolute pointer-coarse:before:top-1/2 pointer-coarse:before:left-1/2 pointer-coarse:before:size-[max(100%,var(--ui-touch-target))] pointer-coarse:before:[transform:translate(-50%,-50%)] pointer-coarse:before:content-['']";

export const SWITCH_THUMB =
  "pointer-events-none block size-full drop-shadow-[0_1px_1px_var(--ui-color-switch-off-shadow)] group-data-checked/switch:drop-shadow-[0_1px_1px_var(--ui-color-switch-filled-shadow)] before:block before:size-full before:bg-switch-off-thumb before:[clip-path:inset(0_var(--switch-travel)_0_0_round_var(--ui-radius-full))] before:transition-[clip-path] before:duration-(--ui-duration-fast) before:ease-settle group-data-checked/switch:before:bg-switch-filled-thumb group-data-checked/switch:before:[clip-path:inset(0_0_0_var(--switch-travel)_round_var(--ui-radius-full))] group-[:active:not([data-disabled]):not([data-readonly])]/switch:before:duration-(--ui-duration-quick) group-[:active:not([data-disabled]):not([data-readonly])]/switch:before:[clip-path:inset(0_calc(var(--switch-travel)-5px)_0_0_round_var(--ui-radius-full))] group-[[data-checked]:active:not([data-disabled]):not([data-readonly])]/switch:before:[clip-path:inset(0_0_0_calc(var(--switch-travel)-5px)_round_var(--ui-radius-full))]";

export function ShadcnSwitch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(SWITCH_TRACK, className)}
      {...props}
      inputRef={ignoredByReplay}
    >
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className={SWITCH_THUMB} />
    </SwitchPrimitive.Root>
  );
}
