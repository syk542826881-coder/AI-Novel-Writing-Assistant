#!/usr/bin/env bash
# Run a command with pipefail-safe logging.
# Usage: scripts/run-with-timeout-log.sh <timeout-sec> <log-path> -- <command...>
# - Preserves original exit code of the command (not the tee).
# - Uses bash pipefail so pipeline failures are not masked.
# - timeout is optional if the command already self-times out; still bounds wall clock.

set -euo pipefail

if [[ $# -lt 4 ]]; then
  echo "usage: $0 <timeout-sec> <log-path> -- <command...>" >&2
  exit 2
fi

timeout_sec="$1"
log_path="$2"
shift 2
if [[ "${1:-}" != "--" ]]; then
  echo "usage: $0 <timeout-sec> <log-path> -- <command...>" >&2
  exit 2
fi
shift

mkdir -p "$(dirname "$log_path")"

# Prefer gtimeout (coreutils) then timeout; fall back to bare command if neither exists.
run_cmd() {
  if command -v gtimeout >/dev/null 2>&1; then
    gtimeout --signal=TERM --kill-after=30s "${timeout_sec}s" "$@"
  elif command -v timeout >/dev/null 2>&1; then
    timeout --signal=TERM --kill-after=30s "${timeout_sec}s" "$@"
  else
    "$@"
  fi
}

set +e
set -o pipefail
run_cmd "$@" 2>&1 | tee "$log_path"
status=${PIPESTATUS[0]}
set -e

if [[ "$status" -eq 124 ]]; then
  echo "[run-with-timeout-log] TIMEOUT after ${timeout_sec}s; log=$log_path" >&2
fi

exit "$status"
