import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  APP_SETTING_SCHEMA,
  type AppSettingField,
  isNewAgentServersOffJson,
  newAgentServersOffFrom,
  newAgentServersOffJsonOf,
  type SettingsRowsInput,
} from "@repo/settings";
import type { UnparsedWireValue } from "@repo/wire";
import { OwnServersRow } from "../tasks/servers-row.js";
import { useSettingRowWrite, useSettledWrite } from "./row-write.js";

function storedList(value: UnparsedWireValue): string | undefined {
  return isNewAgentServersOffJson(value) ? value : undefined;
}

export function NewAgentServersRow({ view }: { view: SettingsRowsInput }): React.JSX.Element {
  const stored = storedList(view.settings.newAgentServersOff);

  const write = useSettingRowWrite<AppSettingField, string>(
    APP_SETTING_SCHEMA.newAgentServersOff.field,
    (list) => list,
    (value) => storedList(value) ?? "",
    true,
  );

  const latest = write.ahead?.value ?? stored;
  useSettledWrite(write, stored);

  return (
    <OwnServersRow
      workspaceId={undefined}
      disabled={newAgentServersOffFrom(latest)}
      onSwitch={(off) => {
        const list = newAgentServersOffJsonOf(off);

        if (list !== undefined) write.run(list);
      }}
      readFailure={FAILURE_SURFACE.INTEGRATIONS_READ}
    />
  );
}
