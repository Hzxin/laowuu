#!/bin/bash
# Launch Laowuu. Clears environment variables injected by agent runtimes
# (e.g. WorkBuddy) that would otherwise force Electron into Node-only mode.
cd "$(dirname "$0")" || exit 1
unset NODE_OPTIONS
unset ELECTRON_RUN_AS_NODE
exec ./node_modules/.bin/electron . "$@"
