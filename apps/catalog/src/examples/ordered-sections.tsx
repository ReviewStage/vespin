import { OrderedSections, Text } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const SECTIONS = ["Claude", "Codex", "Gemini"].map((title) => ({
  key: title,
  mark: <GLYPH.AGENT />,
  title,
  body: <Text>5-hour limit, 38% used</Text>,
}));

function OrderedSectionsExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="ordered-sections" title="Several sections, each dragged by its heading">
        <OrderedSections label="Usage" sections={SECTIONS} onPointerDown={() => undefined} />
      </CatalogSection>
      <CatalogSection id="ordered-sections-one" title="One section, with nowhere to go">
        <OrderedSections
          label="Usage"
          sections={SECTIONS.slice(0, 1)}
          onPointerDown={() => undefined}
        />
      </CatalogSection>
    </>
  );
}

export const ORDERED_SECTIONS_EXAMPLE: Example = {
  id: "ordered-sections",
  title: "Ordered sections",
  Render: OrderedSectionsExample,
};
