import { TEXT_ELEMENT, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";

export interface PickBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const LABEL_ROOM = 20;

export function PickOutline({ box, label }: { box: PickBox; label: string }): React.JSX.Element {
  const inside = box.y < LABEL_ROOM;

  return (
    <div
      className="ui-pick-outline pointer-events-none absolute rounded-ui-6 outline-2 outline-offset-2 outline-accent-fill outline-solid"
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
    >
      {label === "" ? null : (
        <span
          className="ui-pick-outline-label absolute left-0 max-w-popover-narrow flex rounded-ui-6 bg-accent-fill px-ui-4 font-mono text-caption text-on-accent data-[inside=false]:bottom-full data-[inside=false]:mb-ui-4 data-[inside=true]:top-ui-2"
          data-inside={inside}
        >
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} truncate>
            {label}
          </Text>
        </span>
      )}
    </div>
  );
}
