import { HOST_INSTALL_PATH } from "@repo/features/host-release";
import { PRODUCT_NAME } from "@repo/features/product-name";

export const APP_FLAVOR = {
  RELEASE: "release",
  PREVIEW: "preview",
} as const;

type AppFlavorName = (typeof APP_FLAVOR)[keyof typeof APP_FLAVOR];

export interface AppFlavorHost {
  readonly label: string;
  readonly smolvmLabel: string;
  readonly standaloneLabel: string;
  readonly stateFolder: string;
  readonly environment: Readonly<Record<string, string>>;
}

export interface AppFlavor {
  readonly flavor: AppFlavorName;
  readonly appName: string;
  readonly accountOrigin?: string;
  readonly updates: boolean;
  readonly claimsLinks: boolean;
  readonly host: AppFlavorHost;
}

const RELEASE_APP_FLAVOR: AppFlavor = {
  flavor: APP_FLAVOR.RELEASE,
  appName: PRODUCT_NAME,
  updates: true,
  claimsLinks: true,
  host: {
    label: "dev.vespin.host",
    smolvmLabel: "dev.vespin.host.smolvm",
    standaloneLabel: "dev.vespin.host.standalone",
    stateFolder: HOST_INSTALL_PATH.STATE.join("/"),
    environment: {},
  },
};

declare const PACKAGED_APP_FLAVOR: AppFlavor | undefined;

function bakedFlavor(): AppFlavor | undefined {
  try {
    return PACKAGED_APP_FLAVOR;
  } catch {
    return undefined;
  }
}

export function appFlavorOf(packaged: boolean): AppFlavor {
  return packaged ? (bakedFlavor() ?? RELEASE_APP_FLAVOR) : RELEASE_APP_FLAVOR;
}
