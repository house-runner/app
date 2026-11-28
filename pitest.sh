#!/usr/bin/env bash
# HouseRunner – XENEON EDGE "wake on touch" test for Raspberry Pi (Pi 4 / Pi 5, Pi OS Bookworm)
#
# Instructions: https://houserunner.app/pitest
# Run it in a terminal ON THE PI'S DESKTOP, with the Edge connected (HDMI + USB-C touch):
#     curl -sL houserunner.app/pitest.sh | bash
#
# What it does:
#   1. Finds the Edge's HDMI output and its touchscreen.
#   2. Checks touch works with the screen on.
#   3. Turns the HDMI signal off (Edge goes to standby) and waits for you to tap.
#   4. Turns the screen back on and checks touch still works.
#   5. Optionally tests whether the Edge accepts brightness commands (DDC/CI) for "fake sleep".
# Nothing is changed permanently. If anything goes wrong the screen is switched back on.

set -u
GREEN=$'\e[32m'; RED=$'\e[31m'; YEL=$'\e[33m'; BOLD=$'\e[1m'; OFF=$'\e[0m'
say()  { echo "${BOLD}$*${OFF}"; }
ok()   { echo "${GREEN}✔ $*${OFF}"; }
bad()  { echo "${RED}✘ $*${OFF}"; }
note() { echo "${YEL}• $*${OFF}"; }

# ---- desktop session (so wlr-randr can reach the screen, even over SSH) ----
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
if [ -z "${WAYLAND_DISPLAY:-}" ]; then
  for s in "$XDG_RUNTIME_DIR"/wayland-*; do [ -S "$s" ] && export WAYLAND_DISPLAY="$(basename "$s")" && break; done
fi

# ---- tools ----
need=()
command -v wlr-randr >/dev/null || need+=(wlr-randr)
python3 -c 'import evdev' 2>/dev/null || need+=(python3-evdev)
if [ ${#need[@]} -gt 0 ]; then
  say "Installing: ${need[*]}"
  sudo apt-get update -qq && sudo apt-get install -y -qq "${need[@]}" || { bad "Install failed"; exit 1; }
fi
[ -n "${WAYLAND_DISPLAY:-}" ] || { bad "No Wayland desktop found. Run this in a terminal on the Pi's desktop."; exit 1; }

# ---- find HDMI output ----
OUT=$(wlr-randr 2>/dev/null | awk '/^HDMI/{print $1; exit}')
[ -n "$OUT" ] || { bad "No HDMI output found (is the Edge plugged into HDMI?)"; exit 1; }
ok "Screen output: $OUT"
screen_on()  { wlr-randr --output "$OUT" --on  >/dev/null 2>&1; }
screen_off() { wlr-randr --output "$OUT" --off >/dev/null 2>&1; }
trap 'screen_on' EXIT INT TERM

# ---- python helper: find touchscreen / wait for a touch ----
PY=$(cat <<'EOF'
import sys, time, select, evdev
from evdev import ecodes as e
def touchscreens():
    out = []
    for p in evdev.list_devices():
        try:
            d = evdev.InputDevice(p); caps = d.capabilities()
            if e.ABS_MT_POSITION_X in [c[0] if isinstance(c, tuple) else c for c in caps.get(e.EV_ABS, [])] \
               or e.BTN_TOUCH in caps.get(e.EV_KEY, []):
                out.append(d)
        except Exception: pass
    return out
cmd = sys.argv[1]
if cmd == "list":
    for d in touchscreens(): print(f"{d.path}\t{d.name}")
    sys.exit(0)
if cmd == "wait":                       # wait <seconds>: exit 0 on touch, 2 on timeout, 3 if device vanished
    secs = float(sys.argv[2]); end = time.time() + secs
    devs = {d.fd: d for d in touchscreens()}
    if not devs: sys.exit(3)
    while time.time() < end:
        try:
            r, _, _ = select.select(list(devs), [], [], 0.5)
        except Exception:
            sys.exit(3)
        for fd in r:
            try:
                for ev in devs[fd].read():
                    if ev.type == e.EV_KEY and ev.code == e.BTN_TOUCH and ev.value == 1 or \
                       ev.type == e.EV_ABS and ev.code in (e.ABS_MT_POSITION_X, e.ABS_X):
                        print(devs[fd].name); sys.exit(0)
            except OSError:
                sys.exit(3)            # device disappeared (USB dropped)
    sys.exit(2)
EOF
)
run_py() { python3 -c "$PY" "$@" 2>/dev/null || sudo python3 -c "$PY" "$@"; }

say "Looking for the touchscreen…"
TS=$(run_py list)
if [ -z "$TS" ]; then bad "No touchscreen found. Is the Edge's USB-C (touch) connected to the Pi?"; exit 1; fi
echo "$TS" | while IFS=$'\t' read -r p n; do ok "Touch device: $n ($p)"; done

# ---- Test 1: touch with screen on ----
echo; say "TEST 1 – touch with the screen ON"
echo "Tap the Edge within 15 seconds…"
if run_py wait 15 >/dev/null; then ok "Touch works with the screen on"; T1=pass
else bad "No touch seen with the screen ON – fix this first (cable / USB port)"; exit 1; fi

# ---- Test 2: touch in standby ----
echo; say "TEST 2 – touch with the screen in STANDBY"
echo "The screen will now turn off. Wait for it to go dark/standby (about 10 s),"
echo "note what the Edge shows (black? 'No signal' message? power light colour?),"
echo "and if you have the FNB58 in line, note the current now."
read -rp "Press Enter to turn the screen off… " _ </dev/tty
screen_off
for i in 10 9 8 7 6 5 4 3 2 1; do printf "\r  waiting for standby… %2s " "$i"; sleep 1; done; echo
TS2=$(run_py list)
if [ -z "$TS2" ]; then note "The touchscreen DISAPPEARED from the Pi during standby (Edge cut its USB touch)."; fi
echo "${BOLD}Now TAP the Edge (you have 30 seconds)…${OFF}"
run_py wait 30 >/dev/null; R=$?
screen_on
case $R in
  0) ok "TOUCH WORKS IN STANDBY – the Edge can be woken by tapping it. No wake sensor needed."; T2=pass ;;
  2) bad "No touch seen during standby – the Edge switches touch off when it sleeps."; T2=fail ;;
  3) bad "Touchscreen was not available during standby (USB touch dropped)."; T2=fail ;;
esac

# ---- Test 3: touch after waking ----
echo; say "TEST 3 – touch after the screen comes back"
sleep 3
echo "Tap the Edge within 15 seconds…"
if run_py wait 15 >/dev/null; then ok "Touch still works after waking"; T3=pass
else bad "Touch did NOT come back after waking – unplugging/replugging may be needed"; T3=fail; fi

# ---- Test 4 (optional): DDC/CI brightness for 'fake sleep' ----
echo; read -rp "Run the optional brightness (DDC/CI) test? [y/N] " a </dev/tty
T4=skipped
if [[ "$a" =~ ^[Yy] ]]; then
  command -v ddcutil >/dev/null || sudo apt-get install -y -qq ddcutil
  sudo modprobe i2c-dev 2>/dev/null
  if sudo ddcutil detect 2>/dev/null | grep -q "Display 1"; then
    CUR=$(sudo ddcutil getvcp 10 --brief 2>/dev/null | awk '{print $4}')
    note "Current brightness: ${CUR:-unknown}. Setting 0 for 5 seconds…"
    if sudo ddcutil setvcp 10 0 2>/dev/null; then
      sleep 5; sudo ddcutil setvcp 10 "${CUR:-80}" >/dev/null 2>&1
      read -rp "Did the screen go dim/dark? [y/N] " d </dev/tty
      [[ "$d" =~ ^[Yy] ]] && { ok "Brightness control works (fake sleep can dim the backlight)"; T4=pass; } || { bad "Command accepted but no visible change"; T4=fail; }
    else bad "Edge refused the brightness command"; T4=fail; fi
  else bad "Edge does not answer DDC/CI over HDMI"; T4=fail; fi
fi

# ---- Summary ----
echo; say "RESULTS"
echo "  Touch with screen on ........ ${T1}"
echo "  Touch in standby (wake) ..... ${T2}"
echo "  Touch after waking .......... ${T3}"
echo "  Brightness via DDC/CI ....... ${T4}"
echo
if [ "$T2" = pass ] && [ "$T3" = pass ]; then
  ok "Use real standby: HouseRunner turns HDMI off and wakes on the first tap."
elif [ "$T4" = pass ]; then
  note "Use fake sleep: black screen + backlight to 0 via DDC/CI; any tap wakes it."
else
  note "Use fake sleep (black screen, touch stays live) or add a wake sensor in the case (TTP223 pad)."
fi
echo "Please send these results (and any FNB58 readings) back to Claude."
