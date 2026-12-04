#!/usr/bin/env bash
# simulator-bundle.sh -- put this checkout's JavaScript into a copy of a simulator app built before, its share extension's too, naming the copy on its last line.
#
# Usage: scripts/simulator-bundle.sh <base .app> <output .app>
#
# A JavaScript change needs no native build: Metro bundles the app's
# JavaScript as Hermes bytecode and writes it, with the images it requires,
# into the copy of a Release simulator app that `simulator-build.sh` built,
# as `main.jsbundle` and `assets/`, as Xcode's own bundle phase does
# (`expo export:embed`). The base must have been built from the same native
# sources, which `fingerprint.config.js` hashes, or the bundle names a native
# module the app lacks and the app dies at launch or draws blanks. The share
# extension's own entry (`share.ts`) is bundled the same way into the
# extension inside the copy, as its `share.jsbundle`, where the base has an
# extension drawn with React Native. The extension and then the copy are
# signed ad hoc again, each keeping the base's entitlements, since the App
# Group and the Keychain groups are read from them.
set -euo pipefail

if [[ $# -ne 2 ]]; then
    echo "usage: $0 <base .app> <output .app>" >&2
    exit 64
fi

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
# Note that a base named through a symlink is resolved, so the copy never writes into the base itself.
base=$(realpath -- "$1")
output=$2

# Metro reads the locale as CocoaPods does: a UTF-8 LANG, and no LC_ALL over it.
unset LC_ALL
export LANG=en_US.UTF-8
export EXPO_NO_TELEMETRY=1

rm -rf "$output"
cp -R "$base" "$output"
chmod -R u+w "$output"
output=$(realpath -- "$output")
# Note that the base's images are deleted before the export writes the new bundle's, because one the new bundle no longer requires would stay otherwise.
rm -rf "$output/assets"

cd "$APP_DIRECTORY"
pnpm exec expo export:embed --platform ios --dev false --bytecode \
    --bundle-output "$output/main.jsbundle" --assets-dest "$output" >&2

# Note that a base built before the extension drew with React Native has no bundle of its own to replace, and keeps its extension as it is.
share_extension="$output/PlugIns/ShareExtension.appex"
if [[ -f "$share_extension/share.jsbundle" ]]; then
    rm -rf "$share_extension/assets"
    VESPIN_BUNDLE=share pnpm exec expo export:embed --entry-file share.ts --platform ios --dev false --bytecode \
        --bundle-output "$share_extension/share.jsbundle" --assets-dest "$share_extension" >&2
    codesign --force --sign - --preserve-metadata=entitlements,identifier,flags "$share_extension" >&2
fi

codesign --force --sign - --preserve-metadata=entitlements,identifier,flags "$output" >&2

echo "$output"
