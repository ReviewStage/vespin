import { pinnedInstallScript, quoted } from "./pinned-install.js";
import { AGY_PIN, type PinnedBuild } from "./pins.js";

export interface AgyInstall {
  readonly VERSION: string;
  readonly BUILD: string;
  readonly DIRECTORY: string;
  readonly BINARY: string;
  readonly MEMBER: string;
  readonly LINK: string;
  readonly BUILDS: { readonly x64: PinnedBuild; readonly arm64: PinnedBuild };
}

function keptFolder(pin: AgyInstall): string {
  return `${pin.DIRECTORY}/${pin.VERSION}-${pin.BUILD}`;
}

export function agyPath(pin: AgyInstall = AGY_PIN): string {
  return `${keptFolder(pin)}/${pin.BINARY}`;
}

export function agyInstallScript(pin: AgyInstall = AGY_PIN): string {
  return pinnedInstallScript({
    name: "agy",
    folder: keptFolder(pin),
    binary: agyPath(pin),
    link: pin.LINK,
    builds: pin.BUILDS,
    unpack: [`tar -xzf "$work/cli.tar.gz" -C "$work" ${quoted(pin.MEMBER)}`],
    unpacked: pin.MEMBER,
  });
}
