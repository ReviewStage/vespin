import { DESKTOP_DOWNLOAD_URL, REPOSITORY_URL } from "@repo/features/desktop-download";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { EntityGlyph } from "@repo/panel/entities/entity-glyph";
import {
  CARD_ELEMENT,
  CARD_HOVER,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
  GLYPH_INK,
  GlyphSlot,
  MARK_PROVIDER,
  ProviderMark,
  TEXT_ELEMENT,
  TEXT_LINK_LOOK,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextLink,
} from "@repo/ui";
import { ICON_SIZE } from "@repo/ui/icons";
import { PUBLIC_PAGE_WIDTH, PublicPage, PublicSection } from "./landing/public-page";
import {
  DISCORD_URL,
  DOCS_URL,
  SiteBarDownload,
  SiteFooterLinks,
  SiteNavigation,
} from "./SiteChrome";

interface NextPlace {
  readonly name: string;
  readonly words: string;
  readonly href: string;
  readonly icon: React.JSX.Element;
}

const NEXT_PLACES: readonly NextPlace[] = [
  {
    name: "Docs",
    words: "Connect models and GitHub.",
    href: `${DOCS_URL}/install`,
    icon: <EntityGlyph kind={ENTITY_KIND.FILE} />,
  },
  {
    name: "Discord",
    words: "Get help and share feedback.",
    href: DISCORD_URL,
    icon: <ProviderMark provider={MARK_PROVIDER.DISCORD} />,
  },
  {
    name: "GitHub",
    words: "Read code and file issues.",
    href: REPOSITORY_URL,
    icon: <ProviderMark provider={MARK_PROVIDER.GITHUB} />,
  },
];

export function DownloadThanksPage(): React.JSX.Element {
  return (
    <PublicPage
      banner={<SiteNavigation />}
      bannerCall={<SiteBarDownload />}
      footer={<SiteFooterLinks />}
      width={PUBLIC_PAGE_WIDTH.WIDE}
      title={`Thanks for downloading ${PRODUCT_NAME}`}
      lead={`Open the DMG and drag ${PRODUCT_NAME} to your Applications folder.`}
    >
      <PublicSection>
        <Text as={TEXT_ELEMENT.P} tone={TEXT_TONE.MUTED}>
          Download didn't start?{" "}
          <TextLink href={DESKTOP_DOWNLOAD_URL} look={TEXT_LINK_LOOK.UNDERLINED}>
            Try again
          </TextLink>
        </Text>
      </PublicSection>
      <PublicSection>
        <ul className="m-0 grid list-none gap-4 p-0 min-[760px]:grid-cols-3">
          {NEXT_PLACES.map((place) => (
            <NextPlaceCard place={place} key={place.name} />
          ))}
        </ul>
      </PublicSection>
    </PublicPage>
  );
}

function NextPlaceCard({ place }: { readonly place: NextPlace }): React.JSX.Element {
  return (
    <Card
      as={CARD_ELEMENT.LI}
      padding={CARD_PADDING.FLUSH}
      shadow={CARD_SHADOW.NONE}
      hover={CARD_HOVER.WASH}
    >
      <a
        href={place.href}
        className="flex h-full items-start gap-3 rounded-card p-card text-inherit no-underline"
      >
        <GlyphSlot size={ICON_SIZE.LARGE} ink={GLYPH_INK.INHERIT}>
          {place.icon}
        </GlyphSlot>
        <span className="flex min-w-0 flex-col gap-1">
          <Text variant={TEXT_VARIANT.LABEL}>{place.name}</Text>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {place.words}
          </Text>
        </span>
      </a>
    </Card>
  );
}
