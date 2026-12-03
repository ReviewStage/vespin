#!/usr/bin/env bash
set -euo pipefail

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
derived_data=${1:-$APP_DIRECTORY/ios/build}

if [[ "${LANG:-}" != *UTF-8* ]]; then
    export LANG=en_US.UTF-8
fi
export EXPO_NO_TELEMETRY=1

cd "$APP_DIRECTORY"
pnpm exec expo prebuild --platform ios

beautify=(cat)
if command -v xcbeautify >/dev/null 2>&1; then
    beautify=(xcbeautify --quiet)
fi
xcodebuild \
    -workspace ios/Vespin.xcworkspace \
    -scheme Vespin \
    -configuration Release \
    -sdk iphonesimulator \
    -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$derived_data" \
    CODE_SIGNING_ALLOWED=YES \
    CODE_SIGN_IDENTITY=- \
    build | "${beautify[@]}"

app="$derived_data/Build/Products/Release-iphonesimulator/Vespin.app"

echo "$app"
