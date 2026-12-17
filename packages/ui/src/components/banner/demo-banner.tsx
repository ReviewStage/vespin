import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { DownloadIcon, RetryIcon } from "../../icons/lucide-glyphs.js";
import { ProductMark } from "../../marks/product-mark.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button, ButtonLink } from "../button/button.js";
import { BANNER_GLYPH, BANNER_LOOK, Banner } from "./banner.js";

const DEMO_WORDS =
  "This is a demo workspace. Nothing here is real, and what you type stays in this tab.";

export function DemoBanner({
  signInHref,
  onReset,
}: {
  signInHref: string;
  onReset: () => void;
}): React.JSX.Element {
  return (
    <Banner
      look={BANNER_LOOK.STRIP}
      glyph={<ProductMark inherit />}
      glyphLook={BANNER_GLYPH.MARK}
      actions={
        <>
          <Button
            variant={BUTTON_VARIANT.QUIET}
            size={BUTTON_SIZE.COMPACT}
            icon={<RetryIcon />}
            onClick={onReset}
          >
            Reset demo
          </Button>
          <ButtonLink variant={BUTTON_VARIANT.OUTLINE} size={BUTTON_SIZE.COMPACT} href={signInHref}>
            Sign in
          </ButtonLink>
          <ButtonLink
            variant={BUTTON_VARIANT.PRIMARY}
            size={BUTTON_SIZE.COMPACT}
            icon={<DownloadIcon />}
            href={DESKTOP_DOWNLOAD_URL}
          >
            Download for Mac
          </ButtonLink>
        </>
      }
    >
      {DEMO_WORDS}
    </Banner>
  );
}
