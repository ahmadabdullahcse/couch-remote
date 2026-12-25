#!/bin/bash
# Linux end-to-end test: real PulseAudio (fake sound card) + a real MPRIS player (mpv).
# Presses every button through the API and checks the result with pactl/playerctl.
#
# Needs: pulseaudio pulseaudio-utils playerctl mpv mpv-mpris dbus jq python3, and a built app.
# Run from the project folder:  dbus-run-session -- bash tests/linux-e2e.sh
set -u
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
# 10 minutes of silence: a real file, so the player can seek both ways.
python3 -c "import wave; w=wave.open('/tmp/couch-silence.wav','wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(bytes(8000*2*600)); w.close()"
mpv --no-video --ao=pulse --really-quiet /tmp/couch-silence.wav &
MPV=$!
for _ in $(seq 1 40); do playerctl status >/dev/null 2>&1 && break; sleep 0.25; done
echo "  player: $(playerctl -l 2>&1), $(playerctl status 2>&1)"

echo "== start server"
PORT=$PORT node server.mjs --no-open >/tmp/couch-server.log 2>&1 &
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

echo "== tracks and no player"
check "next answers" "$(act '{"action":"next"}' | jq -r .platform)" "linux"
check "prev answers" "$(act '{"action":"prev"}' | jq -r .platform)" "linux"
kill $MPV; sleep 0.5
check "play/pause with no player answers" "$(act '{"action":"playpause"}' | jq -r .platform)" "linux"

echo; echo "RESULT: $pass passed, $fail failed"
if [ "$fail" -gt 0 ]; then echo "== server log"; cat /tmp/couch-server.log; exit 1; fi
