import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { BUTTON_VARIANT, ButtonLink, type ButtonSize, DownloadIcon } from "@repo/ui";

const MAC_DOWNLOAD_WORDS = "Download";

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
