Scratch repro for the video scrubber freeze. Never merged.

    ./build.sh ../apps/mobile/modules/picture-viewer/ios/PictureViewerModule.swift out/before.app
    python3 serve.py &          # only for drag-remote.yaml
    xcrun simctl install <udid> out/before.app
    maestro --device <udid> test drag.yaml
    cat "$(xcrun simctl get_app_container <udid> dev.vespin.scrubrepro data)/Documents/scrub.log"

Soak, no Maestro: replays the logged event order and checks that both the clock
and the picture on screen move after each lift.

    ./build.sh <PictureViewerModule.swift> out/soak-main.app
    VARIANT=drop-trailing ./build.sh <PictureViewerModule.swift> out/soak-drop.app
    xcrun simctl launch <udid> dev.vespin.scrubrepro -soak 150 -file test    # then -file heavy
    # done when scrub.log has a line with "SOAK DONE"
