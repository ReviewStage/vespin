import * as ui from "@repo/ui";
import { MARK_PROVIDER, PROVIDER_MARK_SIZE, ProductMark, ProviderMark } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

type GlyphName = Extract<keyof typeof ui, `${string}Icon` | `Heading${string}`>;

function isGlyph(entry: [string, unknown]): entry is [GlyphName, (typeof ui)[GlyphName]] {
  return entry[0].endsWith("Icon") || entry[0].startsWith("Heading");
}

const GLYPHS = Object.entries(ui).filter(isGlyph);

function Artwork(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="artwork-mark" title="Mark">
        <div className="catalog-mark">
          <ProductMark />
        </div>
      </CatalogSection>
      <CatalogSection id="artwork-mark-muted" title="Muted mark, filling its box">
        <div className="catalog-mark">
          <ProductMark muted fill />
        </div>
      </CatalogSection>
      <CatalogSection id="artwork-mark-inherit" title="Mark in its holder's ink, filling its box">
        <div className="catalog-mark">
          <ProductMark fill inherit />
        </div>
      </CatalogSection>
      <CatalogSection id="artwork-mark-small" title="The small cut, for 32 pixels and under">
        <div className="catalog-mark catalog-mark-small">
          <ProductMark fill small />
        </div>
      </CatalogSection>
      <CatalogSection id="artwork-glyphs" title="Glyphs">
        <ul className="catalog-tiles">
          {GLYPHS.map(([name, Glyph]) => (
            <li key={name} className="catalog-tile">
              <span className="catalog-glyph">
                <Glyph />
              </span>
              <span className="catalog-tile-name">{name}</span>
            </li>
          ))}
        </ul>
      </CatalogSection>
      <CatalogSection id="artwork-marks" title="Provider marks">
        <ul className="catalog-tiles">
          {Object.values(MARK_PROVIDER).map((provider) => (
            <li key={provider} className="catalog-tile">
              <ProviderMark provider={provider} size={PROVIDER_MARK_SIZE.ROW} />
              <span className="catalog-tile-name">{provider}</span>
            </li>
          ))}
        </ul>
      </CatalogSection>
    </>
  );
}

export const ARTWORK_EXAMPLE: Example = { id: "artwork", title: "Artwork", Render: Artwork };
