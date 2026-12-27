#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../assets"
icons="$(mktemp -d)"
trap 'rm -rf "$icons"' EXIT
node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
import { MARK } from "../scripts/keel-mark.mjs";
writeFileSync(process.argv[1], readFileSync("icon/icon-dark.svg", "utf8").replaceAll(MARK.PATH, MARK.SMALL_PATH));
' "$icons/small.svg"
for s in 16 32; do
  rsvg-convert -w $s -h $s "$icons/small.svg" -o icon/icon-dark-$s.png
done
for s in 64 128 256 512 1024; do
  rsvg-convert -w $s -h $s icon/icon-dark.svg -o icon/icon-dark-$s.png
done
rsvg-convert -w 512 -h 512 icon/icon-light.svg -o icon/icon-light-512.png
rsvg-convert -w 1024 -h 1024 icon/icon-ios.svg |
  magick - -alpha remove -alpha off -strip PNG24:icon/icon-ios-1024.png
for m in light dark white monochrome color-light color-dark; do
  for s in 256 1024; do
    rsvg-convert -w $s -h $s mark/mark-$m.svg -o mark/mark-$m-$s.png
  done
done
for m in light dark black; do
  for s in 400 1024; do
    rsvg-convert -w $s -h $s avatar/avatar-$m.svg -o avatar/avatar-$m-$s.png
  done
done
for m in light dark black white; do
  for w in 512 4096; do
    rsvg-convert -w $w wordmark/wordmark-$m.svg -o wordmark/wordmark-$m-$w.png
  done
done
for m in light dark black white color-light color-dark; do
  for w in 512 4096; do
    rsvg-convert -w $w logo/logo-$m.svg -o logo/logo-$m-$w.png
  done
  for w in 512 2048; do
    rsvg-convert -w $w logo/logo-stacked-$m.svg -o logo/logo-stacked-$m-$w.png
  done
done
for g in dark light copper; do
  rsvg-convert -w 3168 -h 792 banner/banner-$g-4x1.svg -o banner/banner-$g-4x1.png
  rsvg-convert -w 3000 -h 1000 banner/banner-$g-3x1.svg -o banner/banner-$g-3x1.png
  rsvg-convert -w 4200 -h 700 banner/banner-$g-6x1.svg -o banner/banner-$g-6x1.png
  rsvg-convert -w 1800 -h 400 banner/banner-$g-9x2.svg -o banner/banner-$g-9x2.png
  rsvg-convert -w 3840 -h 2160 banner/banner-$g-16x9.svg -o banner/banner-$g-16x9.png
done
for d in hero keel terrain bloom; do
  for c in night ember chrome graphite rust paper ink sand copper kiln mono; do
    b=banner/dots/banner-dots-$d-$c
    rsvg-convert -w 3168 -h 792 $b-4x1.svg -o $b-4x1.png
    rsvg-convert -w 3000 -h 1000 $b-3x1.svg -o $b-3x1.png
    rsvg-convert -w 4200 -h 700 $b-6x1.svg -o $b-6x1.png
    rsvg-convert -w 3840 -h 2160 $b-16x9.svg -o $b-16x9.png
  done
done
rsvg-convert -w 660 -h 400 dmg/dmg-background.svg -o dmg/dmg-background.png
rsvg-convert -w 1320 -h 800 dmg/dmg-background.svg -o dmg/dmg-background@2x.png
rsvg-convert -w 1200 -h 630 social/og-card.svg -o ../../../apps/web/public/og-card.png
cp icon/favicon.svg ../../../apps/web/public/favicon.svg
cp icon/favicon.svg ../../../apps/docs/favicon.svg
cp logo/logo-dark.svg ../../../apps/docs/logo/dark.svg
rsvg-convert -w 180 -h 180 icon/web-icon.svg -o ../../../apps/web/public/apple-touch-icon.png
for s in 192 512; do
  rsvg-convert -w $s -h $s icon/web-icon.svg -o ../../../apps/web/public/app-icon-$s.png
done
for s in 16 32 48; do rsvg-convert -w $s -h $s icon/favicon.svg -o "$icons/favicon-$s.png"; done
magick "$icons"/favicon-{16,32,48}.png ../../../apps/web/public/favicon.ico
