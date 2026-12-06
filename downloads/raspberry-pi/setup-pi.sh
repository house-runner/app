#!/bin/bash
# HouseRunner – turn a fresh Raspberry Pi into a dashboard screen (instructions: https://houserunner.app/pi).
#
# Needs: Raspberry Pi 4 or 5, Raspberry Pi OS (64-bit, "with desktop", Bookworm or later), a screen, the internet.
# Run once, in a terminal on the Pi:
#     curl -sL houserunner.app/pi.sh | bash
# Safe to run again on a Pi that's already set up – it brings it up to date (e.g. adds the emoji font) and restarts it.
# Add  --no-restart  to skip the restart at the end.
# On a Raspberry Pi 5 it also lets the USB ports give their full 1.6A (e.g. to power a screen). Add  --no-usb-max  to leave that off.
# Add  --wifi-setup  (curl -sL houserunner.app/pi.sh | bash -s -- --wifi-setup) to also install a "join my Wi-Fi from your phone" hotspot for the
# first start – for cards prepared for someone else's home.
#
# What it does: switches off screen blanking, logs in to the desktop by itself, starts the dashboard full-screen at
# every start-up (after waiting for the internet), installs security updates by itself and restarts at 4 am each night.
# Nothing of the dashboard itself is stored on the card – it loads the latest version from the internet each time,
# so a card made today still works, and is up to date, a year from now.
set -e
URL="https://houserunner.app/dashboard/"
WIFI_SETUP=0; RESTART=1; USBMAX=1
for a in "$@"; do [ "$a" = "--wifi-setup" ] && WIFI_SETUP=1; [ "$a" = "--no-restart" ] && RESTART=0; [ "$a" = "--no-usb-max" ] && USBMAX=0; done

echo "== HouseRunner: setting up this Pi as a dashboard screen (this takes a few minutes)"
sudo apt-get update
sudo apt-get install -y chromium-browser 2>/dev/null || sudo apt-get install -y chromium
sudo apt-get install -y unattended-upgrades curl
sudo apt-get install -y fonts-noto-color-emoji || true   # emoji (weather, holidays…) – without it they show as empty boxes
sudo dpkg-reconfigure -f noninteractive unattended-upgrades || true

echo "== Screen stays on (the dashboard has its own sleep screen) and the Pi logs in by itself"
sudo raspi-config nonint do_blanking 1 || true
sudo raspi-config nonint do_boot_behaviour B4 || true

echo "== The dashboard starts full-screen at every start-up"
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/houserunner"
# A tiny start page opens the dashboard as its own window, so the dashboard's ⏻ Exit button is allowed to close it
# (back to the Pi's desktop) – screens with no keyboard or mouse need that.
cat > "$HOME/.local/share/houserunner/start.html" <<HTML
<!doctype html><meta charset="utf-8"><title>HouseRunner</title><body style="background:#0f141b">
<script>var w = window.open('$URL', 'hrkiosk'); if (w) window.close(); else location.replace('$URL');</script>
HTML
cat > "$HOME/.local/bin/family-dashboard" <<SH
#!/bin/bash
# Wait up to two minutes for the internet, so the dashboard doesn't open on an error page.
for i in \$(seq 60); do curl -fsI --max-time 3 https://houserunner.app >/dev/null 2>&1 && break; sleep 2; done
B=\$(command -v chromium-browser || command -v chromium)
exec "\$B" --kiosk --noerrdialogs --disable-infobars --no-first-run --disable-session-crashed-bubble \\
  --autoplay-policy=no-user-gesture-required --use-fake-ui-for-media-stream --disable-pinch \\
  --overscroll-history-navigation=0 --password-store=basic --check-for-update-interval=31536000 --disable-popup-blocking --touch-events=enabled \\
  --disable-features=LocalNetworkAccessChecks \\
  --allow-file-access-from-files "file://$HOME/.local/share/houserunner/start.html"
SH
chmod +x "$HOME/.local/bin/family-dashboard"
# Raspberry Pi OS desktop (labwc, since late 2024)
mkdir -p "$HOME/.config/labwc"
grep -q family-dashboard "$HOME/.config/labwc/autostart" 2>/dev/null || echo "$HOME/.local/bin/family-dashboard &" >> "$HOME/.config/labwc/autostart"
# Older desktops (wayfire / X11)
mkdir -p "$HOME/.config/autostart"
cat > "$HOME/.config/autostart/family-dashboard.desktop" <<DT
[Desktop Entry]
Type=Application
Name=Family Dashboard
Exec=$HOME/.local/bin/family-dashboard
X-GNOME-Autostart-enabled=true
DT

echo "== Screen helper: backlight dimming, screen off at night, push button / motion sensor to wake it"
# The dashboard asks it (over http://127.0.0.1:8737, only this Pi can reach it) to dim the backlight (DDC/CI) and to switch
# HDMI off at night. Wake source: EITHER a push button OR a motion sensor (PIR), on GPIO12/GPIO13 – the Grove socket of a
# ReSpeaker 2-Mics pHAT, or header pins 31-34 (one 2x2 connector): 31 PIR + (GPIO6 as 3.3 V), 32 signal (button or PIR
# output), 33 button light + via 100 ohms (lit while the screen is asleep), 34 GND.
# Also a push button on GPIO17 (pin 11, GND pin 9) – the ReSpeaker's own button – always wakes the screen.
# Both are switched on in the screen's Status (tap the version number at the bottom of the side bar).
sudo apt-get install -y ddcutil wlr-randr python3-gpiozero || true
echo i2c-dev | sudo tee /etc/modules-load.d/houserunner-i2c.conf >/dev/null; sudo modprobe i2c-dev 2>/dev/null || true
sudo usermod -aG i2c,gpio "$USER" 2>/dev/null || true
curl -fsSL https://houserunner.app/pi/houserunner-screen.py -o "$HOME/.local/bin/houserunner-screen" && chmod +x "$HOME/.local/bin/houserunner-screen" || echo "(couldn't download the screen helper – run this line again later)"
grep -q houserunner-screen "$HOME/.config/labwc/autostart" 2>/dev/null || echo "$HOME/.local/bin/houserunner-screen &" >> "$HOME/.config/labwc/autostart"
cat > "$HOME/.config/autostart/houserunner-screen.desktop" <<DT
[Desktop Entry]
Type=Application
Name=HouseRunner screen helper
Exec=$HOME/.local/bin/houserunner-screen
X-GNOME-Autostart-enabled=true
DT
# Let the dashboard (houserunner.app) talk to the helper on this Pi without Chromium asking each time.
for d in /etc/chromium/policies/managed /etc/chromium-browser/policies/managed; do
  sudo mkdir -p "$d" && echo '{"LocalNetworkAccessAllowedForUrls": ["https://houserunner.app"]}' | sudo tee "$d/houserunner.json" >/dev/null
done

echo "== A HouseRunner icon on the desktop and in the menu, to start it again after Exit"
mkdir -p "$HOME/.local/share/applications" "$HOME/Desktop"
cat > "$HOME/.local/share/applications/houserunner.desktop" <<DT
[Desktop Entry]
Type=Application
Name=HouseRunner
Comment=Start the HouseRunner dashboard full screen
Exec=$HOME/.local/bin/family-dashboard
Icon=chromium
Categories=Utility;
DT
cp "$HOME/.local/share/applications/houserunner.desktop" "$HOME/Desktop/houserunner.desktop"; chmod +x "$HOME/Desktop/houserunner.desktop"

if [ "$USBMAX" = "1" ] && tr -d '\0' < /proc/device-tree/model 2>/dev/null | grep -q "Raspberry Pi 5"; then
  echo "== Raspberry Pi 5: full USB power (1.6A across the USB ports – enough to power a screen like the Xeneon Edge)"
  CFG=/boot/firmware/config.txt; [ -f "$CFG" ] || CFG=/boot/config.txt
  if grep -q '^usb_max_current_enable=1' "$CFG"; then echo "   (already on)"
  else
    sudo sed -i '/^usb_max_current_enable=/d' "$CFG"
    printf '\n[all]\n# HouseRunner: let the USB ports give their full 1.6A (needs a 5V 5A supply, e.g. the official 27W one)\nusb_max_current_enable=1\n' | sudo tee -a "$CFG" >/dev/null
    echo "   Turned on. Use the official Raspberry Pi 27W (5V 5A) power supply – a weaker one can't deliver this."
  fi
fi

echo "== Fresh start every night at 4 am"
( sudo crontab -l 2>/dev/null | grep -v family-dashboard-reboot; echo "0 4 * * * /sbin/shutdown -r now # family-dashboard-reboot" ) | sudo crontab -

if [ "$WIFI_SETUP" = "1" ]; then
  echo "== Wi-Fi from a phone: with no known Wi-Fi, the Pi makes a hotspot called 'Pi-HouseRunner' to choose one"
  sudo apt-get install -y comitup || echo "(comitup couldn't be installed – connect Wi-Fi from the desktop instead)"
  [ -f /etc/comitup.conf ] && sudo sed -i 's/^#\?ap_name:.*/ap_name: Pi-HouseRunner/' /etc/comitup.conf || true
fi

echo
echo "Done. The dashboard opens full screen after the restart and shows a code – connect it at houserunner.app (Home → Type a display’s code)."
if [ "$RESTART" = "1" ]; then
  echo "Restarting in 10 seconds… (press Ctrl+C to stop the restart)"
  sleep 10
  sudo reboot
else
  echo "Restart the Pi when you're ready (type: sudo reboot)."
fi
