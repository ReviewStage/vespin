import { CHIP_LOOK, Chip, ChipName } from "@repo/ui";
import { DEMO_STARTERS, selectDemoRun } from "./demo-run.js";
import { useAppStateSlice } from "./use-app-state.js";

export function DemoStarters({
  shown,
  onStart,
}: {
  shown: boolean;
  onStart: (prompt: string) => void;
}): React.JSX.Element | null {
  if (useAppStateSlice(selectDemoRun) !== true || !shown) return null;

  return (
    <div className="flex flex-wrap gap-item-gap">
      {DEMO_STARTERS.map((prompt) => (
        <Chip key={prompt} look={CHIP_LOOK.OUTLINE} onClick={() => onStart(prompt)}>
          <ChipName>{prompt}</ChipName>
        </Chip>
      ))}
    </div>
  );
}
