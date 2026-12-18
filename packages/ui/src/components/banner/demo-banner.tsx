import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { DownloadIcon, RetryIcon } from "../../icons/lucide-glyphs.js";
import { ProductMark } from "../../marks/product-mark.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button, ButtonLink } from "../button/button.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { TEXT_LINK_HEIGHT, TextLink } from "../text-link/text-link.js";
import { BANNER_GLYPH, BANNER_LOOK, Banner } from "./banner.js";

const DEMO_WORDS = "Demo workspace";

export function DemoBanner({
  signInHref,
  webHref,
  onReset,
}: {
  signInHref: string;
  webHref: string;
  onReset: () => void;
}): React.JSX.Element {
  return (
    <Banner
      look={BANNER_LOOK.STRIP}
      glyph={<ProductMark inherit />}
      glyphLook={BANNER_GLYPH.MARK}
      actions={
        <>
          <TextLink
            href={signInHref}
            variant={TEXT_VARIANT.LABEL}
            height={TEXT_LINK_HEIGHT.CONTROL}
          >
            Sign in
          </TextLink>
          <ButtonLink variant={BUTTON_VARIANT.OUTLINE} size={BUTTON_SIZE.COMPACT} href={webHref}>
            Continue in web
          </ButtonLink>
          <ButtonLink
            variant={BUTTON_VARIANT.INK}
            size={BUTTON_SIZE.COMPACT}
            icon={<DownloadIcon />}
            href={DESKTOP_DOWNLOAD_URL}
          >
            Download for Mac
          </ButtonLink>
        </>
      }
    >
      <span className="inline-flex items-center gap-control-gap">
        {DEMO_WORDS}
        <Button
          variant={BUTTON_VARIANT.QUIET}
          size={BUTTON_SIZE.COMPACT}
          icon={<RetryIcon />}
          onClick={onReset}
        >
          Reset
        </Button>
      </span>
    </Banner>
  );
}
