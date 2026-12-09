import path from "node:path";

export const PACKAGED_ARCHITECTURE = "arm64";

export const NATIVE_HELPERS = [
  {
    source: "MicrophoneRoute.swift",
    binary: "mac-microphone-route",
    frameworks: ["CoreAudio", "IOKit"],
  },
  {
    source: "OpenLoginItems.swift",
    binary: "open-login-items",
    frameworks: ["ServiceManagement"],
  },
  {
    source: "PermissionGuide.swift",
    binary: "mac-permission-guide",
    frameworks: ["AppKit", "CoreGraphics"],
  },
  {
    source: "ComputerUse.swift",
    binary: "mac-computer-use",
    frameworks: [
      "AppKit",
      "ApplicationServices",
      "AVFoundation",
      "CoreMedia",
      "ImageIO",
      "ScreenCaptureKit",
      "UniformTypeIdentifiers",
    ],
  },
];

export const BUNDLED_HOST = {
  label: "dev.vespin.host",
  launcher: {
    source: "HostLauncher.swift",
    binary: "vespin-host",
    frameworks: ["Foundation"],
  },
  launcherPath: "MacOS/vespin-host",
  nodePath: "Helpers/node",
  libPath: "host/lib",
  smolvm: {
    path: "host/smolvm",
    binary: "smolvm-bin",
    data: [".tar", ".zst"],
  },
  plistPath: "Library/LaunchAgents/dev.vespin.host.plist",
  smolvmService: {
    label: "dev.vespin.host.smolvm",
    launcher: {
      source: "SmolvmLauncher.swift",
      binary: "vespin-host-smolvm",
      frameworks: ["Foundation"],
    },
    launcherPath: "MacOS/vespin-host-smolvm",
    plistPath: "Library/LaunchAgents/dev.vespin.host.smolvm.plist",
  },
};

export const LIQUID_GLASS_ADDON = {
  packageName: "electron-liquid-glass",
  prebuild: path.join("prebuilds", "darwin-arm64", "node.napi.armv8.node"),
  binary: "liquid-glass.node",
};

export const NODE_PTY = {
  packageName: "node-pty",
  folder: "node-pty",
  prebuilds: path.join("prebuilds", `darwin-${PACKAGED_ARCHITECTURE}`),
  binaries: ["pty.node", "spawn-helper"],
};

export function packagedAppPath(repoRoot) {
  return path.join(
    repoRoot,
    "artifacts",
    "release-builder",
    `mac-${PACKAGED_ARCHITECTURE}`,
    "Vespin.app",
  );
}
