#!/bin/bash
# take.sh <Pinky.app> <out>: the same flows on both iPhone sizes Apple asks for.
# Each flow starts from a fresh demo account with first run and the one-time hints already seen.
APP="$1"; OUT="$2"; HERE="$(cd "$(dirname "$0")" && pwd)"; ID=com.robertcarrington.places
mkdir -p "$OUT"
xcrun simctl list runtimes | tee "$OUT/runtimes.txt"

shoot() { # <folder> <device type>
  local dir="$OUT/$1" udid db flow name
  mkdir -p "$dir"
  udid=$(xcrun simctl create "shots-$1" "$2") || return 1
  xcrun simctl boot "$udid" && xcrun simctl bootstatus "$udid" -b
  xcrun simctl ui "$udid" appearance light
  xcrun simctl status_bar "$udid" override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4 --operatorName ''
  xcrun simctl location "$udid" set 40.7146,-73.9613
  for flow in "$HERE"/flows/*.yaml; do
    name=$(basename "$flow" .yaml)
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
    (cd "$dir" && maestro --device "$udid" test "$flow" --debug-output "$dir/debug-$name" --flatten-debug-output) || echo "::warning::$1 $name stopped early"
  done
  xcrun simctl shutdown "$udid"
}

shoot large "iPhone 17 Pro Max"
shoot medium "iPhone 17 Pro"
find "$OUT" -name '*.png' | sort
exit 0
