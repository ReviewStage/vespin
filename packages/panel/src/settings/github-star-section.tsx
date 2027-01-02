import { REPOSITORY_PAGE } from "@repo/features/link-home";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  BUTTON_VARIANT,
  ButtonLink,
  SettingsActionRow,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  usePhoneSettingsRows,
} from "@repo/ui";
import { GLYPH, StarIcon } from "@repo/ui/icons";
import { appPlatform } from "../app-platform.js";
import { linkPressOf } from "../tasks/use-open-link.js";

export const GITHUB_STAR_LABEL = "Star on GitHub";

const openRepository = () => appPlatform().openGitHub(REPOSITORY_PAGE);

export function GitHubStarSection(): React.JSX.Element {
  const phone = usePhoneSettingsRows();

  const mark = (
    <SettingsRowMark>
      <GLYPH.OPEN_ON_GITHUB />
    </SettingsRowMark>
  );

  return (
    <SettingsSection>
      <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.GITHUB_STAR)}>
        {phone ? (
          <SettingsActionRow
            leading={mark}
            label={GITHUB_STAR_LABEL}
            external
            onPress={openRepository}
          />
        ) : (
          <SettingsRow leading={mark} label={GITHUB_STAR_LABEL}>
            {() => (
              <ButtonLink
                variant={BUTTON_VARIANT.OUTLINE}
                icon={<StarIcon />}
                href={REPOSITORY_PAGE}
                onClick={linkPressOf(openRepository, REPOSITORY_PAGE)}
              >
                Open GitHub
              </ButtonLink>
            )}
          </SettingsRow>
        )}
      </div>
    </SettingsSection>
  );
}
