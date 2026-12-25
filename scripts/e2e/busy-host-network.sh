#!/usr/bin/env bash
set -euo pipefail

exec unshare --map-root-user --net sh -eu -c '
  uid=$1 gid=$2
  shift 2
  ip link set lo up
  ip link add host0 type dummy
  ip address add 198.51.100.1/32 dev host0
  ip link set host0 up
  (
    while :; do
      ip link add churn0 type dummy
      ip link set churn0 up
      sleep 1
      ip link del churn0
      sleep 1
    done
  ) &
  churn=$!
  trap "kill $churn" EXIT
  trap "exit 143" INT TERM
  printf "%s\n" "Busy host network: one interface is added and removed every second."
  unshare --map-user="$uid" --map-group="$gid" "$@"
' sh "$(id -u)" "$(id -g)" "$@"
