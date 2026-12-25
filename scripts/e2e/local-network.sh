#!/usr/bin/env bash
set -euo pipefail

for argument in "$@"; do
  case "$argument" in
    --install-browser|--record)
      printf '%s\n' 'Install the browser before this run. Recording is not available in the isolated network.' >&2
      exit 2
      ;;
  esac
done

exec unshare --map-root-user --net sh -eu -c '
  uid=$1 gid=$2
  shift 2
  ip link set lo up
  ip link add e2e0 type dummy
  ip address add 192.0.2.1/32 dev e2e0
  ip link set e2e0 up
  if ip route get 203.0.113.1 >/dev/null 2>&1 || ip -6 route get 2001:db8::1 >/dev/null 2>&1; then
    printf "%s\n" "The isolated journey network has an external route." >&2
    exit 1
  fi
  printf "%s\n" "Journey network: loopback and a host-local WebRTC address; no external routes."
  export OPENBOT_E2E_NETWORK=isolated
  exec unshare --map-user="$uid" --map-group="$gid" "$@"
' sh "$(id -u)" "$(id -g)" "$@"
