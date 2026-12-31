import { REPOSITORY_URL } from "@repo/features/desktop-download";
import { PANEL_PATH } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  BUTTON_CORNERS,
  BUTTON_VARIANT,
  ButtonLink,
  type ButtonVariant,
  IconButtonLink,
  MARK_PROVIDER,
  ProductMark,
  ProviderMark,
  TEXT_LINK_CURRENT,
  TEXT_LINK_HEIGHT,
  TEXT_VARIANT,
  TextLink,
  type TextLinkCurrent,
} from "@repo/ui";
import { captureSiteEvent, SITE_EVENT } from "./analytics";
import { GUIDES_PATH } from "./guides";
import { SiteBarPages } from "./landing/landing-page";
import { SiteFootLinks } from "./landing/site-foot";

export const DOCS_URL = "/docs";

const DEMO_URL = "/demo";

export const DISCORD_URL = "/discord";

export const MAC_REQUIREMENT = "macOS 14+";

export const DOWNLOAD_THANKS_PATH = "/download/thanks";

export const WEB_APP_URL = PANEL_PATH;

export const WORDMARK =
  "font-brand text-(length:--ui-display-wordmark-size) font-(--ui-display-wordmark-weight) tracking-(--ui-display-wordmark-tracking)";

export const SITE_PAGE = {
  HOME: "/",
  ABOUT: "/about",
  CHANGELOG: "/changelog",
  LLM_INFO: "/llm-info",
  PRIVACY: "/privacy",
} as const;

export type SitePage = (typeof SITE_PAGE)[keyof typeof SITE_PAGE];

export type SitePlace = { readonly page: SitePage; readonly beneath?: boolean };

type ChromeProps = { readonly current?: SitePlace };

function currentOf(page: SitePage, place: SitePlace | undefined): TextLinkCurrent | undefined {
  if (place?.page !== page) return undefined;

  return place.beneath === true ? TEXT_LINK_CURRENT.SECTION : TEXT_LINK_CURRENT.PAGE;
}

export function SiteNavigation({ current }: ChromeProps): React.JSX.Element {
  return (
    <nav aria-label="Site" className="flex items-center justify-between">
      <TextLink
        href={SITE_PAGE.HOME}
        height={TEXT_LINK_HEIGHT.CONTROL}
        current={currentOf(SITE_PAGE.HOME, current)}
      >
        <span className={`inline-flex items-center gap-2 text-(--ui-color-text) ${WORDMARK}`}>
          <span className="inline-flex h-4.5 w-5 shrink-0">
            <ProductMark fill inherit />
          </span>
          {PRODUCT_NAME}
        </span>
      </TextLink>
      <div className="flex items-center gap-5">
        <SiteBarPages>
          <TextLink
            href={SITE_PAGE.ABOUT}
            variant={TEXT_VARIANT.LABEL}
            height={TEXT_LINK_HEIGHT.CONTROL}
            current={currentOf(SITE_PAGE.ABOUT, current)}
          >
            About
          </TextLink>
          <TextLink href={DEMO_URL} variant={TEXT_VARIANT.LABEL} height={TEXT_LINK_HEIGHT.CONTROL}>
            Demo
          </TextLink>
          <TextLink href={DOCS_URL} variant={TEXT_VARIANT.LABEL} height={TEXT_LINK_HEIGHT.CONTROL}>
            Docs
          </TextLink>
          <TextLink
            href={SITE_PAGE.CHANGELOG}
            variant={TEXT_VARIANT.LABEL}
            height={TEXT_LINK_HEIGHT.CONTROL}
            current={currentOf(SITE_PAGE.CHANGELOG, current)}
          >
            Changelog
          </TextLink>
        </SiteBarPages>
        <span className="-mx-3 flex">
          <IconButtonLink
            href={REPOSITORY_URL}
            icon={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
            label={`${PRODUCT_NAME} on GitHub`}
          />
          <IconButtonLink
            href={DISCORD_URL}
            icon={<ProviderMark provider={MARK_PROVIDER.DISCORD} />}
            label={`${PRODUCT_NAME} on Discord`}
          />
        </span>
        <TextLink href={WEB_APP_URL} variant={TEXT_VARIANT.LABEL} height={TEXT_LINK_HEIGHT.CONTROL}>
          Sign in
        </TextLink>
      </div>
    </nav>
  );
}

export function SiteDownload({
  variant = BUTTON_VARIANT.PRIMARY,
  href = DOWNLOAD_THANKS_PATH,
}: {
  readonly variant?: ButtonVariant;
  readonly href?: string;
}): React.JSX.Element {
  return (
    <ButtonLink
      variant={variant}
      href={href}
      icon={<ProviderMark provider={MARK_PROVIDER.APPLE} />}
      onClick={() => captureSiteEvent(SITE_EVENT.DOWNLOAD_PRESS)}
    >
      Download for Mac
    </ButtonLink>
  );
}

export function SiteBarDownload(): React.JSX.Element {
  return (
    <ButtonLink
      variant={BUTTON_VARIANT.PRIMARY}
      corners={BUTTON_CORNERS.ROUND}
      href={DOWNLOAD_THANKS_PATH}
      label="Download for Mac"
      onClick={() => captureSiteEvent(SITE_EVENT.DOWNLOAD_PRESS)}
    >
      Download
    </ButtonLink>
  );
}

export function SiteFooterLinks({ current }: ChromeProps): React.JSX.Element {
  return (
    <SiteFootLinks
      facts={["Apache-2.0", MAC_REQUIREMENT]}
      links={[
        { label: "About", href: SITE_PAGE.ABOUT, current: currentOf(SITE_PAGE.ABOUT, current) },
        { label: "Docs", href: DOCS_URL },
        { label: "Guides", href: GUIDES_PATH },
        {
          label: "Changelog",
          href: SITE_PAGE.CHANGELOG,
          current: currentOf(SITE_PAGE.CHANGELOG, current),
        },
        { label: "RSS", href: "/changelog/rss.xml" },
        {
          label: "Privacy",
          href: SITE_PAGE.PRIVACY,
          current: currentOf(SITE_PAGE.PRIVACY, current),
        },
        { label: "Contact", href: "mailto:founders@vespin.dev" },
      ]}
      notice="© 2026 Stage Inc."
    />
  );
}
