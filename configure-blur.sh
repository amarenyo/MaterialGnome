#!/usr/bin/env bash
# Optional setup for Blur my Shell 78, installed from extensions.gnome.org.
set -euo pipefail
uuid=blur-my-shell@aunetx
schemas="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$uuid/schemas"
if [[ ! -f "$schemas/gschemas.compiled" ]]; then
    echo 'Bitte zuerst Blur my Shell aus extensions.gnome.org installieren.' >&2
    exit 1
fi
for surface in panel overview dash-to-dock appfolder popup; do
    gsettings --schemadir "$schemas" set "org.gnome.shell.extensions.blur-my-shell.$surface" blur true
done
# Keep the same panel background while entering and leaving the overview.
gsettings --schemadir "$schemas" set org.gnome.shell.extensions.blur-my-shell.panel unblur-in-overview false
for key in blur-menus blur-quick-settings blur-notifications; do
    gsettings --schemadir "$schemas" set org.gnome.shell.extensions.blur-my-shell.popup "$key" true
done
gnome-extensions enable "$uuid"
