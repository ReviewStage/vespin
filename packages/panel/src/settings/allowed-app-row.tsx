import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { APP_ICON_SIZE, AppIcon, type SettingsRowIndent } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { refusalShown } from "../failure-report.js";
import { macAppIconAddress } from "../tasks/mac-apps.js";
import { MenuRow } from "./menu-row.js";
import type { SettingRefusal } from "./row-write.js";

const REMOVE = "Remove";

export interface AllowedApp {
  readonly bundleId: string;
  readonly name: string;
  readonly iconPng?: string | undefined;
}

function AllowedAppRow({
  app,
  indent,
  onRemove,
}: {
  app: AllowedApp;
  indent: SettingsRowIndent | undefined;
  onRemove: (bundleId: string) => Promise<SettingRefusal | undefined>;
}): React.JSX.Element {
  const remove = useAsyncAction(
    (rejected): SettingRefusal => ({ words: rejectionWords(rejected), cause: rejected }),
  );

  return (
    <MenuRow
      thing={app.name}
      actions={[
        {
          label: REMOVE,
          icon: <GLYPH.DELETE />,
          danger: true,
          disabled: remove.running,
          onSelect: () => void remove.run(() => onRemove(app.bundleId)),
        },
      ]}
      row={{
        leading: <AppIcon src={macAppIconAddress(app.iconPng)} size={APP_ICON_SIZE.LEAD} />,
        label: app.name,
        error: refusalShown(remove.refusal, FAILURE_SURFACE.SETTING_WRITE),
        ...(indent === undefined ? undefined : { indent }),
      }}
    />
  );
}

export function AllowedAppList({
  apps,
  indent,
  onRemove,
}: {
  apps: readonly AllowedApp[];
  indent?: SettingsRowIndent | undefined;
  onRemove: (bundleId: string) => Promise<SettingRefusal | undefined>;
}): React.JSX.Element {
  return (
    <>
      {apps.map((app) => (
        <AllowedAppRow key={app.bundleId} app={app} indent={indent} onRemove={onRemove} />
      ))}
    </>
  );
}
