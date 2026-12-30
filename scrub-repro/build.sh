#!/bin/bash
# [VARIANT=drop-trailing] build.sh <PictureViewerModule.swift> <out.app>
set -e
cd "$(dirname "$0")"; mkdir -p "$2"
S=build-$(basename "$2" .app).swift
python3 - "$1" "$S" <<'P'
import os,sys,re
s=open(sys.argv[1]).read().replace("import ExpoModulesCore\n","import Foundation\n")
s=re.sub(r"struct ShownPicture: Record \{.*?\n\}\n","",s,flags=re.S)
s,n=re.subn(r"(let restSeconds[^=]*= ).*",r"\g<1>3600",s); assert n==1
s=s[:s.index("public final class PictureViewerModule: Module")]
if os.environ.get("VARIANT")=="drop-trailing":
    old="private func scrubbed() {\n"; assert s.count(old)==1
    s=s.replace(old,old+"    guard scrubbing else { return }\n")
# Every build logs each scrub seek as it starts and as its completion arrives.
a="    let target = timeline.value\n"; assert s.count(a)==1
s=s.replace(a,a+'    let began = CACurrentMediaTime()\n    hlog("SEEK start \\(began) to=\\(target) status=\\(player.timeControlStatus.rawValue)")\n')
a="toleranceAfter: .zero) { [weak self] _ in\n      Task { @MainActor in\n"; assert s.count(a)==1
s=s.replace(a,"toleranceAfter: .zero) { [weak self] finished in\n      Task { @MainActor in\n"+'        hlog("SEEK done \\(began) finished=\\(finished)")\n')
open(sys.argv[2],"w").write(s+open("harness.swift").read())
P
xcrun -sdk iphonesimulator swiftc -parse-as-library -swift-version 5 -Onone -target arm64-apple-ios26.0-simulator "$S" -o "$2/Scrub"
[ -f heavy.mp4 ] || ffmpeg -loglevel error -f lavfi -i testsrc2=s=1920x1080:r=60:d=120 -f lavfi -i sine=440:d=120 -c:v libx264 -preset veryfast -g 600 -pix_fmt yuv420p -c:a aac -movflags +faststart heavy.mp4
cp test.mp4 heavy.mp4 "$2/"
cat > "$2/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>dev.vespin.scrubrepro</string><key>CFBundleExecutable</key><string>Scrub</string><key>CFBundleName</key><string>Scrub</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>1</string><key>CFBundleShortVersionString</key><string>1</string><key>UILaunchScreen</key><dict/><key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/></dict><key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict><key>MinimumOSVersion</key><string>26.0</string></dict></plist>
P
codesign -s - --force "$2"
echo built "$2"
