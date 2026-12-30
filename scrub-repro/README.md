Scratch repro for the video scrubber freeze. Never merged.

    ./build.sh ../apps/mobile/modules/picture-viewer/ios/PictureViewerModule.swift out/before.app
    python3 serve.py &          # only for drag-remote.yaml
    xcrun simctl install <udid> out/before.app
    maestro --device <udid> test drag.yaml
    cat "$(xcrun simctl get_app_container <udid> dev.vespin.scrubrepro data)/Documents/scrub.log"
