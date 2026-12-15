#!/bin/bash
# take.sh <Pinky.app> <out>: the same flows on both iPhone sizes Apple asks for.
# Each flow starts from a fresh demo account with first run and the one-time hints already seen.
APP="$1"; OUT="$2"; HERE="$(cd "$(dirname "$0")" && pwd)"; ID=com.robertcarrington.places
mkdir -p "$OUT"
xcrun simctl list runtimes | tee "$OUT/runtimes.txt"

run() { (cd "$3" && maestro --device "$1" test "$2" --debug-output "$4" --flatten-debug-output); } # <device> <flow> <dir> <debug>

shoot() { # <folder> <device type>
  local dir="$OUT/$1" udid db flow name
  mkdir -p "$dir"
  udid=$(xcrun simctl create "shots-$1" "$2") || return 1
  xcrun simctl boot "$udid" && xcrun simctl bootstatus "$udid" -b
  xcrun simctl ui "$udid" appearance light
  xcrun simctl status_bar "$udid" override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4 --operatorName ''
  # iOS's "slide to type" tip otherwise covers the first search.
  xcrun simctl spawn "$udid" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
  for flow in "$HERE"/flows/*.yaml; do
    name=$(basename "$flow" .yaml)
    # With no fix the map stays on the whole city, which is the wide shot; otherwise Williamsburg.
    if [ "$name" = 0-city ]; then xcrun simctl location "$udid" clear; else xcrun simctl location "$udid" set 40.7146,-73.9613; fi
    xcrun simctl uninstall "$udid" "$ID" 2>/dev/null
    xcrun simctl install "$udid" "$APP"
    xcrun simctl privacy "$udid" grant location "$ID"
    xcrun simctl launch "$udid" "$ID"; sleep 12
    xcrun simctl terminate "$udid" "$ID"
    db=$(find "$(xcrun simctl get_app_container "$udid" "$ID" data)" -name 'ExpoSQLiteStorage' | head -1)
    echo "$name: storage at ${db:-nowhere}"
    for key in places.onboarded places.mapGuide places.holdHint; do
      sqlite3 "$db" "insert or replace into storage(key, value) values('$key', '1');"
    done
    run "$udid" "$flow" "$dir" "$dir/debug-$name" && continue
    # No picture at all means Maestro never reached the simulator; that's worth one more try.
    [ -n "$(find "$dir/debug-$name" -path '*takeScreenshot*' -name '*.png')" ] || { sleep 15; run "$udid" "$flow" "$dir" "$dir/debug-$name" && continue; }
    echo "::warning::$1 $name stopped early"
  done
  xcrun simctl shutdown "$udid"
}

shoot large "iPhone 17 Pro Max"
shoot medium "iPhone 17 Pro"
find "$OUT" -name '*.png' | sort
exit 0
