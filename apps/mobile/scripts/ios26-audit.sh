#!/usr/bin/env bash
# ios26-audit.sh -- fail where a binary of a built app strongly imports a SwiftUI, SwiftUICore or UIKit symbol iOS 26.5 does not export.
#
# Usage: scripts/ios26-audit.sh <path to Vespin.app>
#
# The app is built against the newest SDK but deploys to iOS 26, and a
# symbol it imports strongly that iOS 26 lacks stops it at launch there,
# before any of its code runs. No iOS 26 simulator runs on GitHub's Xcode 27
# image, so each Mach-O in the app has its imports read with `dyld_info` and
# held against what iOS 26.5's SwiftUI, SwiftUICore and UIKit export, kept
# under ios26-exports/ as sorted lists of mangled symbols, one a line, taken
# from the iOS 26.5 simulator runtime's frameworks on Nov 12, 2026. They
# cannot be taken again from Xcode 27's SDK, so they are kept here. A weak
# import is counted but never fails, since an availability check guards it.
#
# Prints one line a binary, with its first few missing strong symbols, and
# exits 1 where any binary imports one strongly.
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

# Prints, sorted, the symbols the `dyld_info -imports` lines on standard
# input take from a framework whose name matches the regular expression `$1`.
symbols_from() {
    awk -v pattern="^($1)\\\\)$" '{
        for (i = 2; i < NF; i++) if ($i == "(from" && $(i + 1) ~ pattern) { print $(i - 1); break }
    }' | sort -u
}

# Prints how many lines standard input holds.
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
    weak=$({ grep weak-import "$work/imports.txt" || true; } | symbols_from 'SwiftUI|SwiftUICore|UIKit' | comm -23 - "$work/all.txt" | count)
    echo "${file#"$app"/}: weak missing $weak; strong SwiftUI missing $(printf '%s' "$swiftui" | count), UIKit missing $(printf '%s' "$uikit" | count)"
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
