#!/bin/sh
set -eu

root="$(dirname "$(dirname "$(readlink -f "$0")")")"
ACCOUNT_RELEASES=".local/share/vespin-host"
ACCOUNT_STATE=".local/state/vespin-host"
ACCOUNT_LINK=".local/bin/vespin-host"
ACCOUNT_UNIT_FOLDER=".config/systemd/user"
ACCOUNT_UNIT="vespin-host.service"
ACCOUNT_SMOLVM_UNIT="vespin-host-smolvm.service"
MAC_LABEL="dev.vespin.host.standalone"
MAC_SMOLVM_LABEL="dev.vespin.host.standalone.smolvm"
MAC_LOG_FOLDER="Library/Logs/Vespin Host"
OWNED_AGENTS="owned-agents"
DEVICE_RECORD="device.json"
AGENTS_FOLDER=".vespin/agents"

account_home() {
  case "$root" in
    */"$ACCOUNT_RELEASES"/versions/*) printf '%s\n' "${root%/"$ACCOUNT_RELEASES"/versions/*}" ;;
    *) return 1 ;;
  esac
}

remove_user_unit() {
  unit="$1"
  unit_file="$HOME/$ACCOUNT_UNIT_FOLDER/$unit"
  systemctl --user disable --now "$unit" >/dev/null 2>&1 || true
  standing="$(systemctl --user is-active "$unit" 2>/dev/null)" || true
  case "$standing" in
    inactive | failed | unknown) ;;
    "")
      if [ -e "$unit_file" ]; then
        printf 'Could not reach the systemd of %s to stop %s, so nothing was removed. Run this again from a login of that account, over SSH or at its console, rather than through su or sudo.\n' "$(id -un)" "$unit" >&2
        exit 1
      fi
      ;;
    *)
      printf 'Could not stop %s, so nothing was removed. Stop it with systemctl --user stop %s, then run this again.\n' "$unit" "$unit" >&2
      exit 1
      ;;
  esac
  [ -e "$unit_file" ] || return 0
  rm -f "$unit_file"
  systemctl --user daemon-reload >/dev/null 2>&1 || true
  printf 'Stopped and removed %s.\n' "$unit_file"
}

remove_launch_agent() {
  label="$1"
  keep_log="$2"
  plist="$HOME/Library/LaunchAgents/$label.plist"
  agent="gui/$(id -u)/$label"
  launchctl bootout "$agent" >/dev/null 2>&1 || true
  if launchctl print "$agent" >/dev/null 2>&1; then
    printf 'Could not stop Vespin host, so nothing was removed. Stop it with launchctl bootout %s, then run this again.\n' "$agent" >&2
    exit 1
  fi
  if [ -e "$plist" ]; then
    rm -f "$plist"
    printf 'Stopped and removed %s.\n' "$plist"
  fi
  if [ "$keep_log" = no ] && [ -e "$HOME/$MAC_LOG_FOLDER" ]; then
    rm -rf "${HOME:?}/$MAC_LOG_FOLDER"
    printf 'Removed %s.\n' "$HOME/$MAC_LOG_FOLDER"
  fi
}

host_command() {
  APP_HOST_STATE_ROOT="$HOME/$ACCOUNT_STATE" "$root/node/bin/node" "$root/lib/vespin-host.mjs" "$@"
}

vms_listed() {
  host_command count-vms 2>/dev/null || printf 'unknown\n'
}

uninstall_account() {
  home="$1"
  keep_agents="$2"
  remove="$3"
  if [ "$(readlink -f "${HOME:-/}")" != "$home" ]; then
    printf 'This Vespin host is installed in the account whose home is %s. Run ~/%s uninstall as that account, without sudo.\n' "$home" "$ACCOUNT_LINK" >&2
    exit 1
  fi
  agents=0
  for owned in "$HOME/$ACCOUNT_STATE/$OWNED_AGENTS"/*; do
    [ -e "$owned" ] && [ -e "$HOME/$AGENTS_FOLDER/${owned##*/}" ] || continue
    agents=$((agents + 1))
  done
  vm_agents="$(vms_listed)"
  if [ "$keep_agents" = no ] && { [ "$agents" -gt 0 ] || [ "$vm_agents" != 0 ]; }; then
    printf 'This removes the folders under %s of the agents Vespin host ran here (%s), and deletes the VMs it ran agents in (%s). Work in them that was not pushed goes with them.\n' "$HOME/$AGENTS_FOLDER" "$agents" "$vm_agents" >&2
    if [ -t 0 ]; then
      printf 'Remove Vespin host, those folders and those VMs? [y/N] ' >&2
      read -r go_on || go_on=""
      case "$go_on" in
        y | Y | yes | Yes | YES) ;;
        *)
          printf 'Nothing was removed.\n' >&2
          exit 1
          ;;
      esac
    fi
  fi
  kernel="$(uname -s)"
  case "$kernel" in
    Darwin) remove_launch_agent "$MAC_LABEL" yes ;;
    *) remove_user_unit "$ACCOUNT_UNIT" ;;
  esac
  stopped=yes
  if [ "$keep_agents" = yes ]; then
    if ! host_command stop-vms; then
      stopped=no
      printf 'Could not stop every VM Vespin host ran agents in.\n' >&2
    fi
  else
    host_command delete-vms || printf 'Could not delete every VM Vespin host ran agents in.\n' >&2
  fi
  vms_left="$(vms_listed)"
  case "$kernel" in
    Darwin) remove_launch_agent "$MAC_SMOLVM_LABEL" "$keep_agents" ;;
    *) remove_user_unit "$ACCOUNT_SMOLVM_UNIT" ;;
  esac
  left=no
  if [ "$remove" = yes ] && host_command leave; then
    left=yes
  fi
  for owned in "$HOME/$ACCOUNT_STATE/$OWNED_AGENTS"/*; do
    [ "$keep_agents" = no ] && [ -e "$owned" ] || continue
    folder="${HOME:?}/$AGENTS_FOLDER/${owned##*/}"
    [ -e "$folder" ] || continue
    rm -rf "$folder"
    printf 'Removed %s.\n' "$folder"
  done
  rmdir "${HOME:?}/$AGENTS_FOLDER" "${HOME:?}/.vespin" 2>/dev/null || true
  if [ "$keep_agents" = yes ] && [ -e "$HOME/$AGENTS_FOLDER" ]; then
    printf 'Kept the agents'"'"' folders in %s, with any work in them that was not pushed.\n' "$HOME/$AGENTS_FOLDER"
  fi
  state="${HOME:?}/$ACCOUNT_STATE"
  kept_markers="$DEVICE_RECORD"
  [ "$keep_agents" = no ] || kept_markers="$OWNED_AGENTS"
  case "$vms_left" in
    0)
      if [ "$remove" = yes ] && [ -e "$state" ]; then
        rm -rf "$state"
        printf 'Removed %s.\n' "$state"
      elif [ -e "$state" ]; then
        find "$state" -mindepth 1 -maxdepth 1 ! -name "$DEVICE_RECORD" ! -name "$kept_markers" -exec rm -rf {} +
        printf 'Removed %s, all but its record %s.\n' "$state" "$DEVICE_RECORD"
      fi
      ;;
    unknown)
      [ "$remove" = no ] || rm -f "$state/$DEVICE_RECORD"
      printf 'smolVM did not answer, so %s stays with any VM Vespin host ran agents in. Install Vespin host again and run vespin-host uninstall to delete them.\n' "$state"
      ;;
    *)
      [ "$remove" = no ] || rm -f "$state/$DEVICE_RECORD"
      if [ "$keep_agents" = yes ] && [ "$stopped" = no ]; then
        printf 'Kept the VMs Vespin host ran agents in (%s) in %s, but not every one stopped, and one still running keeps running.\n' "$vms_left" "$state"
      elif [ "$keep_agents" = yes ]; then
        printf 'Kept the VMs Vespin host ran agents in (%s), stopped, in %s. A paused one stays paused, keeping its memory on disk.\n' "$vms_left" "$state"
      else
        printf 'smolVM still lists VMs Vespin host ran agents in (%s), so %s stays with them, and one still running keeps running. Install Vespin host again and run vespin-host uninstall to delete them.\n' "$vms_left" "$state"
      fi
      ;;
  esac
  if [ -e "$HOME/$ACCOUNT_RELEASES" ]; then
    rm -rf "${HOME:?}/$ACCOUNT_RELEASES"
    printf 'Removed %s.\n' "$HOME/$ACCOUNT_RELEASES"
  fi
  link="$HOME/$ACCOUNT_LINK"
  case "$(readlink "$link" 2>/dev/null)" in
    "$HOME/$ACCOUNT_RELEASES"/* | "$home/$ACCOUNT_RELEASES"/*)
      rm -f "$link"
      printf 'Removed %s.\n' "$link"
      ;;
  esac
  if [ -e "$HOME/.vespin/clones" ]; then
    printf 'Kept the clones in %s, which every Vespin install for this account shares.\n' "$HOME/.vespin/clones"
  fi
  if [ "$kernel" != Darwin ] && [ "$(loginctl show-user "$(id -un)" --property=Linger --value 2>/dev/null)" = yes ]; then
    printf 'Left lingering on for %s, since other services of this account may need it. Turn it off with: loginctl disable-linger\n' "$(id -un)"
  fi
  if [ "$remove" = no ]; then
    printf 'Vespin host is removed from this account. This machine stays in Vespin as away, with its agents, and reconnects as the same machine when you install Vespin host here again.\n'
    printf 'To remove it from Vespin, or to connect this machine to another account or service, install Vespin host again and run: vespin-host uninstall --remove\n'
  elif [ "$left" = yes ]; then
    printf 'Vespin host is removed from this account and from Vespin.\n'
  else
    printf 'Vespin host is removed from this account. Remove it in Settings › Your machines too, if it is still listed.\n'
  fi
}

uninstall() {
  keep_agents=no
  remove=no
  for flag in "$@"; do
    case "$flag" in
      --keep-agents) keep_agents=yes ;;
      --remove) remove=yes ;;
      *)
        printf 'usage: vespin-host uninstall [--keep-agents] [--remove]\n' >&2
        exit 64
        ;;
    esac
  done
  if ! home="$(account_home)"; then
    printf 'vespin-host uninstall removes an install the install script made, under ~/%s.\n' "$ACCOUNT_RELEASES" >&2
    exit 1
  fi
  uninstall_account "$home" "$keep_agents" "$remove"
}

if [ "${1:-}" = "uninstall" ]; then
  shift
  uninstall "$@"
  exit 0
fi
if home="$(account_home)"; then
  APP_HOST_STATE_ROOT="${APP_HOST_STATE_ROOT:-$home/$ACCOUNT_STATE}"
  export APP_HOST_STATE_ROOT
fi
exec "$root/node/bin/node" "$root/lib/vespin-host.mjs" "$@"
