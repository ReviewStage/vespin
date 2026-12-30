import { type RepositoryPictures, RepositoryRowMark, SettingsRowMark } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";

export function UsageRepositoryMark({
  row,
  pictures,
}: {
  row: { readonly repository: string | null; readonly privateWork?: boolean };
  pictures: RepositoryPictures;
}): React.JSX.Element {
  if (row.privateWork === true) {
    return (
      <SettingsRowMark>
        <GLYPH.PRIVATE_CHANNEL />
      </SettingsRowMark>
    );
  }

  return <RepositoryRowMark repository={row.repository} pictures={pictures} />;
}
