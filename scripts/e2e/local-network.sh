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

scratch=$(realpath "${TMPDIR:-/tmp}")
results="$(dirname "$(realpath "$0")")/.e2e/results"
mkdir -p "$results"
case "$(pwd -P)/" in
  "$scratch"/*)
    printf '%s\n' "Move the repository out of $scratch: the journeys replace that folder with an empty in-memory one." >&2
    exit 2
    ;;
esac

unshare --map-root-user --net --mount --pid --fork --kill-child --mount-proc sh -eu -c '
  uid=$1 gid=$2 scratch=$3 results=$4
  shift 4
  mount -t tmpfs -o mode=0700,size=2g openbot-e2e "$scratch"
  mount -t tmpfs -o mode=0700,size=1g openbot-e2e-results "$results"
  ip link set lo up
  ip link add e2e0 type dummy
  ip address add 192.0.2.1/32 dev e2e0
  ip link set e2e0 up
  if ip route get 203.0.113.1 >/dev/null 2>&1 || ip -6 route get 2001:db8::1 >/dev/null 2>&1; then
    printf "%s\n" "The isolated journey network has an external route." >&2
    exit 1
  fi
  printf "%s\n" "Journey network: loopback and a host-local WebRTC address; no external routes."
  printf "%s\n" "Journey scratch: $scratch and $results are private in-memory folders, gone when the journeys end."
  export OPENBOT_E2E_NETWORK=isolated TMPDIR="$scratch"
  unshare --map-user="$uid" --map-group="$gid" "$@" &
  journey=$!
  trap "kill -TERM $journey 2>/dev/null || true" INT TERM
  while kill -0 "$journey" 2>/dev/null; do
    status=0
    wait "$journey" || status=$?
  done
  exit "$status"
' sh "$(id -u)" "$(id -g)" "$scratch" "$results" "$@" &
namespace=$!
trap 'kill -TERM $(pgrep -P "$namespace") 2>/dev/null || true' INT TERM
while kill -0 "$namespace" 2>/dev/null; do
  status=0
  wait "$namespace" || status=$?
done
exit "$status"
