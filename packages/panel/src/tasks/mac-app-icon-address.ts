import { PICTURE_STATE } from "@repo/ui/picture-read";
import { useKeptPicture } from "./agent-pictures.js";
import { useAllowedAppIcon, useAskedAppIcon, useMacAppIcon } from "./mac-apps.js";

export function useMacAppIconAddress(app: string, kept: string | undefined): string | undefined {
  const onMac = useMacAppIcon(app);
  const posted = useAllowedAppIcon(app);
  const own = onMac ?? posted;
  const keptState = useKeptPicture(own === undefined ? kept : undefined);
  const keptUrl = keptState.kind === PICTURE_STATE.READY ? keptState.url : undefined;
  const asked = useAskedAppIcon(app, own === undefined && kept === undefined);

  return own ?? keptUrl ?? asked;
}
