import type { ReactNode } from "react";
import { ICON_BUTTON_SIZE, IconButton } from "../button/button.js";

export interface IconPickerColor<Color> {
  readonly value: Color;
  readonly label: string;
}

export function IconPickerColors<Color>({
  colors,
  starts,
  face,
  onColor,
}: {
  colors: readonly IconPickerColor<Color>[];
  starts: Color;
  face: (color: Color) => ReactNode;
  onColor: (color: Color) => void;
}): React.JSX.Element {
  return (
    <>
      {colors.map((color) => (
        <IconButton
          key={color.label}
          size={ICON_BUTTON_SIZE.PICKER}
          icon={face(color.value)}
          label={color.label}
          pressed={color.value === starts}
          roving
          onClick={() => onColor(color.value)}
        />
      ))}
    </>
  );
}
