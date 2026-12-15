#!/usr/bin/env bash
set -euo pipefail

usage() {
    echo "usage: $0 [--skip-share | --with-share] <base .app> <output .app>" >&2
    exit 64
}

share_mode=auto
positionals=()

while [[ $# -gt 0 ]]; do
    case "$1" in
    --skip-share)
        [[ "$share_mode" == "with" ]] && usage
        share_mode=skip
        shift
        ;;
    --with-share)
        [[ "$share_mode" == "skip" ]] && usage
        share_mode=with
        shift
        ;;
    --)
        shift
        positionals+=("$@")
        break
        ;;
    -*)
        usage
        ;;
    *)
        positionals+=("$1")
        shift
        ;;
    esac
done

if [[ ${#positionals[@]} -ne 2 ]]; then
    usage
fi

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
base=$(realpath -- "${positionals[0]}")
output=${positionals[1]}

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
share_fingerprint_file="$share_extension/share.fingerprint"
if [[ -f "$share_extension/share.jsbundle" ]]; then
    rebundle_share=1
    if [[ "$share_mode" == "skip" ]]; then
        rebundle_share=0
        echo "share-bundle: skip (--skip-share)" >&2
    elif [[ "$share_mode" == "with" ]]; then
        rebundle_share=1
        echo "share-bundle: needed (--with-share)" >&2
    else
        decision=$(node --no-warnings "$APP_DIRECTORY/scripts/share-bundle-needed.ts" \
            --fingerprint-file "$share_fingerprint_file" || true)
        if [[ "$decision" == "skip" ]]; then
            rebundle_share=0
        fi
    fi

    if [[ "$rebundle_share" -eq 1 ]]; then
        rm -rf "$share_extension/assets"
        rm -f "$share_fingerprint_file"
        VESPIN_BUNDLE=share pnpm exec expo export:embed --entry-file share.ts --platform ios --dev false --bytecode \
            --bundle-output "$share_extension/share.jsbundle" --assets-dest "$share_extension" >&2
        fingerprint=$(node --no-warnings "$APP_DIRECTORY/scripts/share-bundle-needed.ts" \
            --print-fingerprint || true)
        if [[ -n "$fingerprint" ]]; then
            printf '%s\n' "$fingerprint" >"$share_fingerprint_file"
        fi
        codesign --force --sign - --preserve-metadata=entitlements,identifier,flags "$share_extension" >&2
    fi
fi

codesign --force --sign - --preserve-metadata=entitlements,identifier,flags "$output" >&2

echo "$output"
