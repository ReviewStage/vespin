import { IconButtonLink, Tooltip } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { appPlatform } from "../app-platform.js";
import { linkPressOf } from "./use-open-link.js";

const OPEN_ON_GITHUB_LABEL = "Open on GitHub";

export function OpenOnGitHubButton({ url }: { url: string }): React.JSX.Element {
  return (
    <Tooltip label={OPEN_ON_GITHUB_LABEL} fixedCopy>
      <IconButtonLink
        icon={<GLYPH.OPEN_ON_GITHUB />}
        label={OPEN_ON_GITHUB_LABEL}
        href={url}
        newTab
        onClick={linkPressOf((href) => appPlatform().openGitHub(href), url)}
      />
    </Tooltip>
  );
}
