# iOS scroll hitch benchmark

From the repository root on a Mac with Xcode, CocoaPods, the workspace
dependencies, and an iPhone simulator:

```sh
apps/mobile/scripts/scroll-hitch-benchmark.sh --runs 3 <simulator-udid> <new-output-directory>
```

Omit the UDID to use the only booted simulator. Use a dedicated simulator: the
script installs and launches Vespin there. It builds a Release simulator app
from the checkout by default. To reuse a Release build, supply both
`--app <Vespin.app>` and `--commit <revision-it-was-built-from>` before the
positional arguments. Use the same simulator model, iOS runtime, and Xcode when
comparing runs. Close activity that could contend with the simulator.

The standalone XCTest runner launches `dev.vespin.ios -fixture inbox`, opens
Tasks, and scrolls down and back up with a fixed gesture sequence. It measures
UIKit's scroll and deceleration signpost after an XCTest warm-up, not the wall
time of the test. No server, Metro process, or changes to generated `ios/`
sources are needed.

Each run keeps its `.xcresult`, test log, and exported metrics. On success,
`summary.json` records the arithmetic mean of the run-level XCTest hitch
time ratios in milliseconds of hitch per second of scrolling (ms/s), the
individual samples, UTC start time, app commit, simulator, and command.

Some simulator runtimes export a positive scroll duration but omit the hitch
time ratio. The script fails rather than treating that as zero; inspect the
individual exports in the output directory. An unavailable metric is not a
baseline.
