#!/usr/bin/env bash
# PatentGraph: start or resume a Claude Code session, with the dev server running in the background
# so it never locks the terminal.
#   ./pg.sh          resume the last session here (or start a new one if there isn't one)
#   ./pg.sh new      force a fresh session
#   ./pg.sh pick     choose from past sessions
#   ./pg.sh stop     stop the background dev server
#   ./pg.sh status   is the dev server up? where are the logs?
set -u
cd "$(dirname "$0")"
PORT="${PORT:-8080}"
URL="http://localhost:$PORT/?corpus=1"
PIDFILE="out/dev.pid"; LOG="out/dev.log"
mkdir -p out test/real

up()   { curl -s -o /dev/null "http://localhost:$PORT/" 2>/dev/null; }
stop() { [ -f "$PIDFILE" ] && kill "$(cat "$PIDFILE")" 2>/dev/null; rm -f "$PIDFILE"; }

case "${1:-}" in
  stop)   stop; echo "dev server stopped"; exit 0 ;;
  status) if up; then echo "dev server up: $URL  (log: $LOG)"; else echo "dev server not running"; fi; exit 0 ;;
esac

command -v claude >/dev/null || { echo "claude not found: install Claude Code first"; exit 1; }
[ -d node_modules ] || { echo "First run: npm install"; npm install || exit 1; }

STARTED=0
if up; then
  echo "dev server already running on :$PORT"
else
  nohup node tools/dev.mjs >"$LOG" 2>&1 &   # detached: output goes to the log, not your terminal
  echo $! >"$PIDFILE"; STARTED=1
  for _ in $(seq 1 30); do up && break; sleep 0.2; done
  echo "dev server: $URL  (log: $LOG)"
  command -v open >/dev/null && open "$URL"   # macOS: open the review page once
fi
# only stop the server on exit if this script started it
trap '[ "$STARTED" = 1 ] && stop' EXIT

# has Claude Code a session for this folder already?
ENC="$(pwd -P | sed 's/[^A-Za-z0-9]/-/g')"
HAS_SESSION=0; ls "$HOME/.claude/projects/$ENC"/*.jsonl >/dev/null 2>&1 && HAS_SESSION=1

case "${1:-}" in
  new)  claude ;;
  pick) claude --resume ;;
  *)    if [ "$HAS_SESSION" = 1 ]; then claude --continue; else claude; fi ;;
esac
