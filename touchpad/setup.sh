#!/usr/bin/env bash
# Run as your desktop user. Only the ACL and udev installation need sudo.
set -euo pipefail
uid=$(id -u)
if [[ "$uid" == 0 ]]; then
    echo 'Bitte als normaler Benutzer starten, ohne sudo vor dem Skript.' >&2
    exit 1
fi
rule="/etc/udev/rules.d/99-material-touchpad-$uid.rules"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
file="$tmp/${rule##*/}"
# Restrict the rule to the built-in ELAN pad, never all input devices.
cat > "$file" <<RULE
ACTION=="add|change", SUBSYSTEM=="input", KERNEL=="event[0-9]*", ENV{ID_INPUT_TOUCHPAD}=="1", ENV{ID_INPUT_KEYBOARD}!="1", ENV{ID_INPUT_TOUCHPAD_INTEGRATION}=="internal", ENV{ID_BUS}=="i2c", ATTRS{id/vendor}=="04f3", ATTRS{id/product}=="31b0", RUN+="/usr/bin/setfacl -m u:$uid:r-- /dev/%k"
RULE
udevadm verify "$file"
[[ ${1:-} == --check ]] && exit 0
devices=()
for node in /dev/input/event*; do
    sys="/sys/class/input/${node##*/}/device/id"
    [[ $(cat "$sys/vendor") == 04f3 && $(cat "$sys/product") == 31b0 ]] || continue
    properties=$(udevadm info -q property -n "$node")
    grep -qx 'ID_INPUT_TOUCHPAD=1' <<<"$properties" || continue
    grep -qx 'ID_INPUT_TOUCHPAD_INTEGRATION=internal' <<<"$properties" || continue
    grep -qx 'ID_BUS=i2c' <<<"$properties" || continue
    grep -qx 'ID_INPUT_KEYBOARD=1' <<<"$properties" && continue
    devices+=("$node")
done
case ${1:-} in
    --remove)
        sudo rm -f -- "$rule"
        sudo udevadm control --reload-rules
        for node in "${devices[@]}"; do
            sudo setfacl -x "u:$uid" "$node"
        done
        echo 'Freigabe entfernt. Bitte abmelden, um offene Gerätezugriffe zu beenden.'
        ;;
    '')
        [[ ${#devices[@]} == 1 ]] || { echo 'Kein eindeutiges internes ELAN-Touchpad gefunden.' >&2; exit 1; }
        node=${devices[0]}
        echo "Leserecht für $(id -un) auf $node (ELAN 04f3:31b0)."
        sudo install -m 0644 -o root -g root "$file" "$rule"
        sudo udevadm control --reload-rules
        sudo setfacl -m "u:$uid:r--" "$node"
        [[ -r "$node" ]] || { echo 'Leserecht fehlt weiterhin.' >&2; exit 1; }
        echo 'Touchpad freigegeben. Für Version 19 einmal ab- und wieder anmelden.'
        ;;
    *) echo 'Optionen: --check, --remove' >&2; exit 1 ;;
esac
