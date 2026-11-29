import {
  TASK_SECTION_ICON_COLOR,
  type TaskSectionIconColor,
} from "@repo/features/task-section-wire";
import {
  GAP,
  IconPicker,
  type IconPickerColor,
  IconPickerColors,
  type IconPickerGlyphColors,
  IconPickerGlyphs,
  type IconPickerOpenedGlyph,
  Inline,
  NamedGlyph,
} from "@repo/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

/**
 * icon-picker-glyphs.tsx -- the icon picker's Lucide glyphs, a section's
 * icon and a Manager's face alike: a glyph drawn by its name in each ink,
 * a suggested one at once and any other once Lucide has loaded; and the
 * grid of them with nothing searched, Suggested then every other by name,
 * a glyph's press floating its colors and a color pressed choosing it.
 * Lucide loads on a Query client of the example's own, as a window's root
 * provides one.
 */

/** A suggested glyph, drawn at once, and one Lucide draws once it has loaded. */
const NAMED = ["rocket", "book-open"] as const;

/** The inks a glyph is drawn in: the text's own, then the palette's. */
const INKS: readonly (TaskSectionIconColor | undefined)[] = [
  undefined,
  ...Object.values(TASK_SECTION_ICON_COLOR),
];

/** The inks as a glyph's colors are asked, each by its name. */
const ASKED: readonly IconPickerColor<TaskSectionIconColor | undefined>[] = INKS.map((value) => ({
  value,
  label: value ?? "Text",
}));

const QUERIES = new QueryClient();

/** A glyph in a color, as the example keeps the one chosen. */
interface Chosen {
  readonly glyph: string;
  readonly color: TaskSectionIconColor | undefined;
}

function GlyphGrid(): React.JSX.Element {
  const [chosen, setChosen] = useState<Chosen>({
    glyph: "star",
    color: TASK_SECTION_ICON_COLOR.BLUE,
  });

  const [opened, setOpened] = useState<IconPickerOpenedGlyph | undefined>(undefined);

  const colors = useMemo<IconPickerGlyphColors>(
    () => ({
      chosen: (glyph) => <NamedGlyph glyph={glyph} color={chosen.color} />,
      colors: (glyph) => (
        <IconPickerColors
          colors={ASKED}
          starts={glyph === chosen.glyph ? chosen.color : undefined}
          face={(color) => <NamedGlyph glyph={glyph} color={color} />}
          onColor={(color) => {
            setOpened(undefined);
            setChosen({ glyph, color });
          }}
        />
      ),
      onOpen: (group, glyph) =>
        setOpened((was) =>
          was?.group === group && was.glyph === glyph ? undefined : { group, glyph },
        ),
      onClose: () => setOpened(undefined),
    }),
    [chosen],
  );

  return (
    <IconPicker searchLabel="Search icons" query="" onQuery={() => {}} legend="Icons">
      <IconPickerGlyphs chosen={chosen.glyph} opened={opened} colors={colors} />
    </IconPicker>
  );
}

function IconPickerGlyphExamples(): React.JSX.Element {
  return (
    <QueryClientProvider client={QUERIES}>
      <CatalogSection id="icon-picker-glyphs-named" title="A glyph by its name, in each ink">
        {NAMED.map((glyph) => (
          <Inline key={glyph} gap={GAP.CONTROL}>
            {INKS.map((color) => (
              <NamedGlyph key={color ?? "text"} glyph={glyph} color={color} />
            ))}
          </Inline>
        ))}
      </CatalogSection>
      <CatalogSection id="icon-picker-glyphs-grid" title="Every glyph, with nothing searched">
        <GlyphGrid />
      </CatalogSection>
    </QueryClientProvider>
  );
}

export const ICON_PICKER_GLYPHS_EXAMPLE: Example = {
  id: "icon-picker-glyphs",
  title: "Icon picker glyphs",
  Render: IconPickerGlyphExamples,
};
