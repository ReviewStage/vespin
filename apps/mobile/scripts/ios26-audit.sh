#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

EXPORTS=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/ios26-exports" && pwd)

(($# == 1)) && [[ -d "$1" ]] || {
    echo "usage: $0 <path to Vespin.app>" >&2
    exit 2
}
app=${1%/}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
gunzip -c "$EXPORTS/swiftui.txt.gz" | sort -u >"$work/swiftui.txt"
gunzip -c "$EXPORTS/uikit.txt.gz" | sort -u >"$work/uikit.txt"
sort -u "$work/swiftui.txt" "$work/uikit.txt" >"$work/all.txt"

symbols_from() {
    awk -v pattern="^($1)\\\\)$" '{
        for (i = 2; i < NF; i++) if ($i == "(from" && $(i + 1) ~ pattern) { print $(i - 1); break }
    }' | sort -u
}

count() {
    grep -c . || true
}

failed=0
while IFS= read -r -d '' file; do
    [[ $(file -b "$file") == *Mach-O* ]] || continue
    xcrun dyld_info -imports "$file" >"$work/imports.txt" 2>/dev/null || true
    grep -v weak-import "$work/imports.txt" >"$work/strong.txt" || true
    swiftui=$(symbols_from 'SwiftUI|SwiftUICore' <"$work/strong.txt" | comm -23 - "$work/swiftui.txt")
    uikit=$(symbols_from UIKit <"$work/strong.txt" | comm -23 - "$work/uikit.txt")
    weak=$({ grep weak-import "$work/imports.txt" || true; } | sed 's/ *\[weak-import\]//' | symbols_from 'SwiftUI|SwiftUICore|UIKit' | comm -23 - "$work/all.txt")
    echo "${file#"$app"/}: weak missing $(printf '%s' "$weak" | count); strong SwiftUI missing $(printf '%s' "$swiftui" | count), UIKit missing $(printf '%s' "$uikit" | count)"
    if [[ -n "$weak" ]]; then
        printf '%s\n' "$weak" | sed 's/^/    weak /'
    fi
    if [[ -n "$swiftui$uikit" ]]; then
        printf '%s\n%s\n' "$swiftui" "$uikit" | grep . | head -6 | sed 's/^/    /' || true
        failed=1
    fi
done < <(find "$app" -type f \( -perm -u+x -o -path '*/Frameworks/*.framework/*' \) \
    ! -name '*.plist' ! -name '*.car' ! -name '*.nib' -print0)

if ((failed)); then
    echo "error: a binary imports strongly a symbol iOS 26.5 does not export, so the app stops at launch on iOS 26" >&2
fi
exit "$failed"
