#!/bin/bash
# Linux end-to-end test: real PulseAudio (fake sound card) + a real MPRIS player (mpv).
# Presses every button through the API and checks the result with pactl/playerctl.
#
# Needs: pulseaudio pulseaudio-utils playerctl mpv mpv-mpris dbus jq python3, and a built app.
# Run from the project folder:  dbus-run-session -- bash tests/linux-e2e.sh
# With WITHOUT_PLAYERCTL=1 the server can't see playerctl (like a fresh Ubuntu install), so it
# must fall back to gdbus. The test itself still uses playerctl to check the results.
set -u
SERVER_PATH=$PATH
if [ "${WITHOUT_PLAYERCTL:-}" = 1 ]; then
  mkdir -p /tmp/no-playerctl
  for f in /usr/bin/* /bin/*; do [ "$(basename "$f")" = playerctl ] || ln -sf "$f" /tmp/no-playerctl/ 2>/dev/null; done
  SERVER_PATH=$(echo "$PATH" | tr ':' '\n' | grep -vx -e /usr/bin -e /bin | paste -sd: -):/tmp/no-playerctl
  echo "== server runs WITHOUT playerctl (gdbus fallback)"
  PATH=$SERVER_PATH command -v playerctl >/dev/null && { echo "  could not hide playerctl"; exit 1; }
fi
PORT=${PORT:-3098}
API="http://127.0.0.1:$PORT"
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "  PASS  $1 ($2)"; pass=$((pass+1)); else echo "  FAIL  $1: expected '$3', got '$2'"; fail=$((fail+1)); fi; }
act() { curl -s -X POST -H 'content-type: application/json' -d "$1" "$API/api/action"; }
api_vol() { jq -r .volume; }
real_vol() { pactl get-sink-volume @DEFAULT_SINK@ | grep -o '[0-9]*%' | head -1 | tr -d %; }
real_mute() { pactl get-sink-mute @DEFAULT_SINK@ | awk '{print $2}'; }
pos() { playerctl position | cut -d. -f1; }

echo "== audio + media player"
pulseaudio -D --exit-idle-time=-1 2>/dev/null; sleep 1
pactl load-module module-null-sink sink_name=couch_test >/dev/null && pactl set-default-sink couch_test
# A 3-track playlist of 10 minutes of silence each: real files, so the player can seek both
# ways and skip between tracks.
python3 -c "import wave; w=wave.open('/tmp/couch-silence.wav','wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(bytes(8000*2*600)); w.close()"
for n in 1 2 3; do cp /tmp/couch-silence.wav /tmp/couch-track$n.wav; done
mpv --no-video --ao=pulse --really-quiet /tmp/couch-track1.wav /tmp/couch-track2.wav /tmp/couch-track3.wav &
MPV=$!
for _ in $(seq 1 40); do playerctl status >/dev/null 2>&1 && break; sleep 0.25; done
echo "  player: $(playerctl -l 2>&1), $(playerctl status 2>&1)"

echo "== start server"
PATH=$SERVER_PATH PORT=$PORT node server.mjs --no-open >/tmp/couch-server.log 2>&1 &
SERVER=$!
trap 'kill $SERVER $MPV 2>/dev/null' EXIT
for _ in $(seq 1 120); do curl -sf "$API/api/status" >/dev/null && break; sleep 0.5; done

echo "== status"
S=$(curl -s "$API/api/status"); echo "  $S"
check "platform" "$(echo "$S" | jq -r .platform)" "linux"
check "volume matches pactl" "$(echo "$S" | jq -r .volume)" "$(real_vol)"

echo "== volume"
check "set 50 (api)" "$(act '{"action":"volume","value":50}' | api_vol)" "50"
check "set 50 (pactl)" "$(real_vol)" "50"
check "up → 56" "$(act '{"action":"volup"}' | api_vol)" "56"
check "down → 50" "$(act '{"action":"voldown"}' | api_vol)" "50"
act '{"action":"volume","value":100}' >/dev/null; act '{"action":"volup"}' >/dev/null
check "up at 100 stays 100 (pactl)" "$(real_vol)" "100"
act '{"action":"volume","value":3}' >/dev/null
check "down at 3 → 0" "$(act '{"action":"voldown"}' | api_vol)" "0"
act '{"action":"volume","value":40}' >/dev/null; pactl set-sink-mute @DEFAULT_SINK@ 1
check "up unmutes" "$(act '{"action":"volup"}' | jq -r .muted)" "false"

echo "== mute"
check "mute on (api)" "$(act '{"action":"mute"}' | jq -r .muted)" "true"
check "mute on (pactl)" "$(real_mute)" "yes"
check "mute off (api)" "$(act '{"action":"mute"}' | jq -r .muted)" "false"

echo "== play/pause"
check "playing at start" "$(playerctl status)" "Playing"
act '{"action":"playpause"}' >/dev/null; sleep 0.5
check "→ paused" "$(playerctl status)" "Paused"
act '{"action":"playpause"}' >/dev/null; sleep 0.5
check "→ playing" "$(playerctl status)" "Playing"

echo "== seek"
act '{"action":"playpause"}' >/dev/null; sleep 0.3
playerctl position 30; sleep 0.3
p0=$(pos); act '{"action":"forward"}' >/dev/null; sleep 0.5
p1=$(pos); act '{"action":"back"}' >/dev/null; sleep 0.5
p2=$(pos)
check "forward +10s" "$((p1 - p0))" "10"
check "back -10s" "$((p1 - p2))" "10"

echo "== tracks"
track() { playerctl metadata xesam:url 2>/dev/null | grep -o 'track[0-9]'; }
check "on track 1" "$(track)" "track1"
R=$(act '{"action":"next"}'); sleep 0.5
check "next → track 2" "$(track)" "track2"; [ "$(track)" = track2 ] || echo "        reply: $R"
R=$(act '{"action":"prev"}'); sleep 0.5
check "previous → track 1" "$(track)" "track1"; [ "$(track)" = track1 ] || echo "        reply: $R"

echo "== several players: commands go to the one that's playing"
kill $MPV; sleep 0.5
# A paused player that playerctl lists first, then the one actually playing.
mpv --no-video --ao=null --really-quiet --pause /tmp/couch-silence.wav & IDLE=$!
for _ in $(seq 1 40); do [ "$(playerctl -l 2>/dev/null | wc -l)" -ge 1 ] && break; sleep 0.25; done
mpv --no-video --ao=null --really-quiet /tmp/couch-silence.wav & MPV=$!
for _ in $(seq 1 40); do [ "$(playerctl -l 2>/dev/null | wc -l)" -ge 2 ] && break; sleep 0.25; done
FIRST=$(playerctl -l | head -1); SECOND=$(playerctl -l | sed -n 2p)
echo "  $FIRST: $(playerctl -p "$FIRST" status), $SECOND: $(playerctl -p "$SECOND" status)"
act '{"action":"playpause"}' >/dev/null; sleep 0.5
check "playing player paused" "$(playerctl -p "$SECOND" status)" "Paused"
check "idle player left alone" "$(playerctl -p "$FIRST" status)" "Paused"
kill $IDLE $MPV; sleep 0.5

echo "== problems are reported to the phone"
R=$(act '{"action":"playpause"}')
check "no player → clear message" "$(echo "$R" | jq -r '.error | test("No media player")')" "true"
echo "$R" | jq -e '.error | test("No media player")' >/dev/null || echo "        reply: $R"
check "volume still works with no player" "$(act '{"action":"volume","value":30}' | api_vol)" "30"

# Started outside the desktop session (e.g. over SSH without a login session): no D-Bus at all,
# so players can't be reached. Hide every way to find a bus, including $XDG_RUNTIME_DIR/bus.
mkdir -p /tmp/couch-empty-runtime && chmod 700 /tmp/couch-empty-runtime
PATH=$SERVER_PATH PORT=$((PORT + 1)) XDG_RUNTIME_DIR=/tmp/couch-empty-runtime env -u DBUS_SESSION_BUS_ADDRESS -u DISPLAY node server.mjs --no-open >/tmp/couch-server2.log 2>&1 &
SERVER2=$!
for _ in $(seq 1 120); do curl -sf "http://127.0.0.1:$((PORT + 1))/api/status" >/dev/null && break; sleep 0.5; done
R=$(curl -s -X POST -H 'content-type: application/json' -d '{"action":"playpause"}' "http://127.0.0.1:$((PORT + 1))/api/action")
check "no desktop session → clear message" "$(echo "$R" | jq -r '.error | test("desktop session")')" "true" || true
echo "$R" | jq -e '.error | test("desktop session")' >/dev/null || echo "        reply: $R"
kill $SERVER2

echo; echo "RESULT: $pass passed, $fail failed"
if [ "$fail" -gt 0 ]; then echo "== server log"; cat /tmp/couch-server.log; exit 1; fi
