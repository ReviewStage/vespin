import { SITE_DOWNLOAD_PATH } from "@repo/features/desktop-download";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { DownloadIcon } from "../../icons/lucide-glyphs.js";
import { ProductMark } from "../../marks/product-mark.js";
import { STATUS_TONE } from "../../status-tone.js";
import { BackLink } from "../back-button/back-button.js";
import { BUTTON_SIZE, BUTTON_VARIANT, ButtonLink } from "../button/button.js";

const DEMO_WORDS = "Demo workspace";

const BACK_WORD = "Back";

const SITE_HOME_PATH = "/";

export function DemoBanner({ webHref }: { webHref: string }): React.JSX.Element {
  return (
    <nav
      aria-label={`${PRODUCT_NAME} demo`}
      data-tone={STATUS_TONE.NEUTRAL}
      className="box-border flex flex-wrap items-center justify-between gap-control-gap border-b border-banner-strip-edge bg-banner-strip p-demo-bar-inset"
    >
      <ButtonLink
        variant={BUTTON_VARIANT.QUIET}
        size={BUTTON_SIZE.PROMINENT}
        icon={<ProductMark inherit />}
        href={SITE_HOME_PATH}
      >
        {DEMO_WORDS}
      </ButtonLink>
      <span className="ml-auto inline-flex min-w-0 flex-wrap items-center justify-end gap-control-gap">
        <BackLink label={BACK_WORD} href={SITE_HOME_PATH} size={BUTTON_SIZE.PROMINENT} />
        <ButtonLink variant={BUTTON_VARIANT.OUTLINE} size={BUTTON_SIZE.PROMINENT} href={webHref}>
          Continue in web
        </ButtonLink>
        <ButtonLink
          variant={BUTTON_VARIANT.INK}
          size={BUTTON_SIZE.PROMINENT}
          icon={<DownloadIcon />}
          href={SITE_DOWNLOAD_PATH}
        >
          Download for Mac
        </ButtonLink>
      </span>
    </nav>
  );
}
