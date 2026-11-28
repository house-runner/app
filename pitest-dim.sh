#!/usr/bin/env bash
# HouseRunner – XENEON EDGE "dim sleep" test for Raspberry Pi (Pi 4 / Pi 5, Pi OS Bookworm)
#
# Instructions: https://houserunner.app/pitest
# Run it in a terminal ON THE PI'S DESKTOP, with the Edge connected (HDMI + USB-C touch):
#     curl -sL houserunner.app/pitest-dim.sh | bash
#
# What it does:
#   1. Takes a still picture of the dashboard (you switch to it for a moment).
#   2. Shows that picture full screen and turns the Edge's backlight right down – first
#      brightness 0, then brightness 0 + contrast 0 (the darkest the Edge will go).
#   3. You touch the screen to wake it; it puts the brightness back and times the wake-up.
# Your normal brightness and contrast are always put back, even if something goes wrong.

set -u
GREEN=$'\e[32m'; RED=$'\e[31m'; YEL=$'\e[33m'; BOLD=$'\e[1m'; OFF=$'\e[0m'
say()  { echo "${BOLD}$*${OFF}"; }
ok()   { echo "${GREEN}✔ $*${OFF}"; }
bad()  { echo "${RED}✘ $*${OFF}"; }
note() { echo "${YEL}• $*${OFF}"; }
ask()  { read -rp "$1" REPLY </dev/tty; }

export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
if [ -z "${WAYLAND_DISPLAY:-}" ]; then
  for s in "$XDG_RUNTIME_DIR"/wayland-*; do [ -S "$s" ] && export WAYLAND_DISPLAY="$(basename "$s")" && break; done
fi
export DISPLAY="${DISPLAY:-:0}"
[ -n "${WAYLAND_DISPLAY:-}" ] || { bad "No desktop found. Run this in a terminal on the Pi's desktop."; exit 1; }

# ---- tools ----
need=()
command -v ddcutil >/dev/null || need+=(ddcutil)
command -v grim    >/dev/null || need+=(grim)
python3 -c 'import tkinter' 2>/dev/null || need+=(python3-tk)
if [ ${#need[@]} -gt 0 ]; then
  say "Installing: ${need[*]}"
  sudo apt-get update -qq && sudo apt-get install -y -qq "${need[@]}" || { bad "Install failed"; exit 1; }
fi
sudo modprobe i2c-dev 2>/dev/null

# ---- current brightness / contrast (restored at the end, whatever happens) ----
getv() { sudo ddcutil getvcp "$1" --brief 2>/dev/null | awk '{print $4}'; }
setv() { sudo ddcutil setvcp "$1" "$2" >/dev/null 2>&1; }
say "Reading the Edge's current settings…"
B0=$(getv 10); C0=$(getv 12)
[ -n "$B0" ] || { bad "The Edge didn't answer brightness (DDC/CI) – run houserunner.app/pitest.sh first."; exit 1; }
ok "Brightness now: $B0   Contrast now: ${C0:-not supported}"
restore() { setv 10 "$B0"; [ -n "$C0" ] && setv 12 "$C0"; }
trap 'restore' EXIT INT TERM

# ---- still picture of the dashboard ----
SHOT=/tmp/hr-dim-shot.png
echo
say "STEP 1 – picture of the dashboard"
echo "After you press Enter you have 8 seconds to bring the DASHBOARD to the front"
echo "(press Alt+Tab, or tap the dashboard). A picture is taken, then the test continues."
ask "Press Enter when ready… "
for i in 8 7 6 5 4 3 2 1; do printf "\r  picture in %s… " "$i"; sleep 1; done; echo
if grim "$SHOT" 2>/dev/null; then ok "Picture taken"; else note "Couldn't take a picture – a plain test screen will be used instead"; SHOT=""; fi

# ---- full-screen picture that waits for a touch ----
PY=$(cat <<'EOF'
import sys, time, tkinter as tk
shot, label = sys.argv[1], sys.argv[2]
r = tk.Tk(); r.configure(bg="black", cursor="none")
r.attributes("-fullscreen", True); r.attributes("-topmost", True)
if shot:
    try:
        img = tk.PhotoImage(file=shot); tk.Label(r, image=img, bd=0, bg="black").place(x=0, y=0)
    except Exception:
        shot = ""
if not shot:
    tk.Label(r, text="HouseRunner – dim sleep test\n" + label + "\n\nTouch anywhere to wake",
             fg="#eef1f6", bg="#0c0e12", font=("sans", 28, "bold")).place(relx=.5, rely=.5, anchor="center")
t0 = time.time()
def woke(_=None):
    print(f"{time.time()-t0:.1f}"); r.destroy()
r.bind("<Button-1>", woke); r.bind("<Key>", woke)
r.after(1500, lambda: (open("/tmp/hr-dim-ready", "w").close()))
r.after(120000, lambda: (print("timeout"), r.destroy()))   # gives up after 2 minutes
r.mainloop()
EOF
)

run_level() {   # $1 = name, $2 = contrast to use ("" = leave)
  local name="$1" con="$2" res wake t pid
  echo; say "$name"
  echo "The dashboard picture will fill the screen and then go as dark as this level allows."
  echo "Look at it for a few seconds (note the meter reading if you have one), then TOUCH THE SCREEN."
  ask "Press Enter to start… "
  rm -f /tmp/hr-dim-ready
  python3 -c "$PY" "$SHOT" "$name" > /tmp/hr-dim-res 2>/dev/null &
  pid=$!
  for _ in $(seq 1 30); do [ -f /tmp/hr-dim-ready ] && break; sleep 0.2; done
  setv 10 0; [ -n "$con" ] && [ -n "$C0" ] && setv 12 "$con"
  wait "$pid"
  t=$(date +%s%3N); restore; wake=$(( $(date +%s%3N) - t )); wake="$((wake/1000)).$(printf %03d $((wake%1000)) | cut -c1)"
  res=$(cat /tmp/hr-dim-res 2>/dev/null)
  if [ "$res" = "timeout" ] || [ -z "$res" ]; then bad "No touch within 2 minutes"; LAST_LOOK="no touch seen"; return; fi
  ok "Touch seen after ${res}s – brightness put back in ${wake:-?}s"
  ask "How dark did it look?  1 = still easy to read  2 = faint  3 = almost black : "
  LAST_LOOK="$REPLY"
}

LAST_LOOK=""
run_level "LEVEL 1 – brightness 0" ""
L1="$LAST_LOOK"
if [ -n "$C0" ]; then
  run_level "LEVEL 2 – brightness 0 + contrast 0 (darkest)" 0
  L2="$LAST_LOOK"
else
  L2="contrast not supported"
fi

# ---- summary ----
look() { case "$1" in 1) echo "still easy to read";; 2) echo "faint";; 3) echo "almost black";; *) echo "${1:-no answer}";; esac; }
echo; say "RESULTS"
echo "  Normal brightness / contrast ....... ${B0} / ${C0:-n/a}"
echo "  Level 1 (brightness 0) ............. $(look "$L1")"
echo "  Level 2 (brightness 0 + contrast 0)  $(look "$L2")"
echo "  Touch to wake ...................... works if a time was shown above"
echo
echo "Please send these results (and any meter readings at normal, level 1 and level 2) back to Claude."
