#!/usr/bin/env bash
# Simulator smoke check (CI): install the simulator build, launch it from an
# empty install, wait until the in-app server answers and the page reports
# "ready", take screenshots, collect the logs.
#
#   ios/scripts/sim-smoke.sh <udid> <path to RisuPost.app> <output dir>
#
# The simulator shares the Mac's network, so the server inside the app is
# reachable from here on 127.0.0.1:<port>.
set -uo pipefail

udid="${1:?simulator udid}"
app="${2:?RisuPost.app}"
out="${3:?output dir}"
bundle="dev.risupost.ios"
mkdir -p "$out"

xcrun simctl bootstatus "$udid" -b || { echo "simulator did not boot" >&2; exit 1; }
xcrun simctl uninstall "$udid" "$bundle" >/dev/null 2>&1 || true
xcrun simctl install "$udid" "$app" || { echo "install failed" >&2; exit 1; }

# stdout/stderr of the app (the server log is teed there) to a file.
# Right after boot SpringBoard may refuse launches for a while ("denied by
# service delegate (SBMainWorkspace)"): retry.
launched=0
for attempt in 1 2 3 4 5 6 7 8; do
  if [ $((attempt % 2)) = 1 ]; then
    xcrun simctl launch --terminate-running-process --stdout="$out/app-stdout.log" --stderr="$out/app-stderr.log" \
      "$udid" "$bundle" -RisuPostUITestReset >"$out/launch.txt" 2>&1 && launched=1
  else
    # Without the console redirection, in case that is what is refused.
    xcrun simctl launch "$udid" "$bundle" -RisuPostUITestReset >"$out/launch.txt" 2>&1 && launched=1
  fi
  [ "$launched" = 1 ] && break
  echo "launch attempt $attempt failed:"
  cat "$out/launch.txt"
  sleep 15
done
cat "$out/launch.txt"
if [ "$launched" != 1 ]; then
  echo "launch failed; SpringBoard and FrontBoard log of the last minutes:" >&2
  xcrun simctl spawn "$udid" log show --last 5m --style compact \
    --predicate 'process == "SpringBoard" AND (eventMessage CONTAINS[c] "risupost" OR eventMessage CONTAINS[c] "denied")' \
    >"$out/springboard.log" 2>&1 || true
  tail -40 "$out/springboard.log" >&2 || true
  exit 1
fi

container="$(xcrun simctl get_app_container "$udid" "$bundle" data 2>/dev/null || true)"
log="$container/Library/Application Support/RisuPost/data/logs/server.log"
echo "app data container: $container"

port=""
ready=0
for i in $(seq 1 120); do
  if [ -z "$port" ] && [ -f "$log" ]; then
    port="$(grep -oE 'listening on 127\.0\.0\.1:[0-9]+' "$log" | tail -1 | grep -oE '[0-9]+$' || true)"
    [ -n "$port" ] && echo "server listening on $port after ${i} s"
  fi
  if [ -f "$log" ] && grep -q '\[Shell\] page ready' "$log"; then
    ready=1
    echo "page ready after ${i} s"
    break
  fi
  if [ "$i" = 15 ]; then xcrun simctl io "$udid" screenshot "$out/smoke-15s.png" >/dev/null 2>&1 || true; fi
  sleep 1
done

status=0
if [ -n "$port" ]; then
  code="$(curl -s --max-time 15 -o "$out/index.html" -w '%{http_code}' "http://127.0.0.1:$port/" || true)"
  echo "GET / -> HTTP $code ($(wc -c <"$out/index.html" 2>/dev/null || echo 0) bytes)"
  [ "$code" = "200" ] || status=1
  # The shell routes exist only with the shell token; without a session they refuse (401/403), never 404.
  code="$(curl -s --max-time 15 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/api/app/info" || true)"
  echo "GET /api/app/info without a session -> HTTP $code"
else
  echo "the server never logged its port" >&2
  status=1
fi
[ "$ready" = 1 ] || { echo "the page did not report ready within 120 s" >&2; status=1; }

sleep 3
xcrun simctl io "$udid" screenshot "$out/smoke-home.png" || true
# Background and back: the shell flushes, the server must still answer.
xcrun simctl launch "$udid" com.apple.Preferences >/dev/null 2>&1 || true
sleep 5
xcrun simctl launch "$udid" "$bundle" >/dev/null 2>&1 || true
sleep 5
xcrun simctl io "$udid" screenshot "$out/smoke-after-background.png" || true
if [ -n "$port" ]; then
  code="$(curl -s --max-time 15 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/" || true)"
  echo "after background: GET / -> HTTP $code"
  [ "$code" = "200" ] || status=1
fi
echo "shell flushes on background logged: $(grep -c 'flush on background' "$log" 2>/dev/null || echo 0)"

[ -f "$log" ] && cp "$log" "$out/server.log"
xcrun simctl terminate "$udid" "$bundle" >/dev/null 2>&1 || true
exit $status
