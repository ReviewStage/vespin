#!/bin/bash
# poller.sh <udid> <dir> -- timestamped screenshots until <dir>/stop exists; names <start_ms>-<end_ms>.png
U=$1; P=$2/poller; mkdir -p $P
ms(){ perl -MTime::HiRes=time -e 'printf "%d", time*1000'; }
while [ ! -f $2/poller.stop ]; do a=$(ms); xcrun simctl io $U screenshot --type=png $P/tmp.png >/dev/null 2>&1; b=$(ms); [ -f $P/tmp.png ] && mv $P/tmp.png $P/$a-$b.png; done
