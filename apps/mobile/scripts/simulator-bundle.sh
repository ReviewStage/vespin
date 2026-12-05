#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 ]]; then
    echo "usage: $0 <base .app> <output .app>" >&2
    exit 64
fi

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
base=$(realpath -- "$1")
output=$2

unset LC_ALL
export LANG=en_US.UTF-8
export EXPO_NO_TELEMETRY=1

rm -rf "$output"
cp -R "$base" "$output"
chmod -R u+w "$output"
output=$(realpath -- "$output")
rm -rf "$output/assets"

cd "$APP_DIRECTORY"
pnpm exec expo export:embed --platform ios --dev false --bytecode \
    --bundle-output "$output/main.jsbundle" --assets-dest "$output" >&2

share_extension="$output/PlugIns/ShareExtension.appex"
if [[ -f "$share_extension/share.jsbundle" ]]; then
    rm -rf "$share_extension/assets"
    VESPIN_BUNDLE=share pnpm exec expo export:embed --entry-file share.ts --platform ios --dev false --bytecode \
        --bundle-output "$share_extension/share.jsbundle" --assets-dest "$share_extension" >&2
    codesign --force --sign - --preserve-metadata=entitlements,identifier,flags "$share_extension" >&2
fi

codesign --force --sign - --preserve-metadata=entitlements,identifier,flags "$output" >&2

echo "$output"
