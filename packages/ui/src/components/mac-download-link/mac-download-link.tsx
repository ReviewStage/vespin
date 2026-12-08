import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { DownloadIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_VARIANT, ButtonLink, type ButtonSize } from "../button/button.js";

const MAC_DOWNLOAD_WORDS = "Download for Mac";

export function MacDownloadLink({ size }: { size?: ButtonSize | undefined }): React.JSX.Element {
  return (
    <ButtonLink
      variant={BUTTON_VARIANT.OUTLINE}
      size={size}
      icon={<DownloadIcon />}
      href={DESKTOP_DOWNLOAD_URL}
    >
      {MAC_DOWNLOAD_WORDS}
    </ButtonLink>
  );
}
