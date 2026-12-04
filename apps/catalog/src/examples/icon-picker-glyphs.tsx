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

const NAMED = ["rocket", "book-open"] as const;

const INKS: readonly (TaskSectionIconColor | undefined)[] = [
  undefined,
  ...Object.values(TASK_SECTION_ICON_COLOR),
];

const ASKED: readonly IconPickerColor<TaskSectionIconColor | undefined>[] = INKS.map((value) => ({
  value,
  label: value ?? "Text",
}));

const QUERIES = new QueryClient();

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
