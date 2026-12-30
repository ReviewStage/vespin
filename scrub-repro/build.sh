#!/bin/bash
# build.sh <PictureViewerModule.swift> <out.app>
set -e
cd "$(dirname "$0")"; mkdir -p "$2"
S=build-$(basename "$2" .app).swift
python3 - "$1" "$S" <<'P'
import sys,re
s=open(sys.argv[1]).read().replace("import ExpoModulesCore\n","import Foundation\n")
s=re.sub(r"struct ShownPicture: Record \{.*?\n\}\n","",s,flags=re.S)
s,n=re.subn(r"(let restSeconds[^=]*= ).*",r"\g<1>3600",s); assert n==1
s=s[:s.index("public final class PictureViewerModule: Module")]
open(sys.argv[2],"w").write(s+open("harness.swift").read())
P
xcrun -sdk iphonesimulator swiftc -parse-as-library -swift-version 5 -Onone -target arm64-apple-ios26.0-simulator "$S" -o "$2/Scrub"
cp test.mp4 "$2/"
cat > "$2/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>dev.vespin.scrubrepro</string><key>CFBundleExecutable</key><string>Scrub</string><key>CFBundleName</key><string>Scrub</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>1</string><key>CFBundleShortVersionString</key><string>1</string><key>UILaunchScreen</key><dict/><key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/></dict><key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict><key>MinimumOSVersion</key><string>26.0</string></dict></plist>
P
codesign -s - --force "$2"
echo built "$2"
