import { DESKTOP_DOWNLOAD_URL, REPOSITORY_URL } from "@repo/features/desktop-download";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { EntityGlyph } from "@repo/panel/entities/entity-glyph";
import {
  BUTTON_VARIANT,
  ButtonLink,
  GLYPH_INK,
  GlyphSlot,
  MARK_PROVIDER,
  ProviderMark,
  STEP_STATE,
  Step,
  Steps,
  TEXT_FONT,
  TEXT_LINK_HEIGHT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextLink,
} from "@repo/ui";
import { ICON_SIZE } from "@repo/ui/icons";
import { ThanksPage } from "./landing/thanks-page";
import {
  DISCORD_URL,
  DOCS_URL,
  MAC_REQUIREMENT,
  SiteBarDownload,
  SiteFooterLinks,
  SiteNavigation,
} from "./SiteChrome";

const INSTALL_STEPS = [
  `Open ${PRODUCT_NAME}.dmg in Downloads.`,
  `Drag ${PRODUCT_NAME} to Applications.`,
  `Open ${PRODUCT_NAME} and sign in.`,
] as const;

const NEXT_PLACES = [
  {
    name: "Docs",
    href: `${DOCS_URL}/install`,
    icon: <EntityGlyph kind={ENTITY_KIND.FILE} />,
  },
  {
    name: "Discord",
    href: DISCORD_URL,
    icon: <ProviderMark provider={MARK_PROVIDER.DISCORD} />,
  },
  {
    name: "GitHub",
    href: REPOSITORY_URL,
    icon: <ProviderMark provider={MARK_PROVIDER.GITHUB} />,
  },
] as const;

export function DownloadThanksPage(): React.JSX.Element {
  return (
    <ThanksPage
      bar={<SiteNavigation />}
      barCall={<SiteBarDownload />}
      footer={<SiteFooterLinks />}
      title={`Thanks for downloading ${PRODUCT_NAME}.`}
      actions={
        <>
          <ButtonLink
            variant={BUTTON_VARIANT.OUTLINE}
            href={DESKTOP_DOWNLOAD_URL}
            icon={<ProviderMark provider={MARK_PROVIDER.APPLE} />}
          >
            Download again
          </ButtonLink>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} font={TEXT_FONT.MONO}>
            {MAC_REQUIREMENT}
          </Text>
        </>
      }
      steps={
        <Steps>
          {INSTALL_STEPS.map((words, index) => (
            <Step key={words} number={index + 1} title={words} state={STEP_STATE.TO_DO} />
          ))}
        </Steps>
      }
      links={NEXT_PLACES.map((place) => (
        <TextLink
          key={place.name}
          href={place.href}
          variant={TEXT_VARIANT.LABEL}
          height={TEXT_LINK_HEIGHT.CONTROL}
          lead={
            <GlyphSlot size={ICON_SIZE.MEDIUM} ink={GLYPH_INK.INHERIT}>
              {place.icon}
            </GlyphSlot>
          }
        >
          {place.name}
        </TextLink>
      ))}
    />
  );
}
