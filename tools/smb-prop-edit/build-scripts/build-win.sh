#!/usr/bin/env bash
# Adapted from neutralino-build-scripts by Harald Schneider. See LICENSE.
set -euo pipefail

config=neutralino.config.json
binary=$(jq -er '.cli.binaryName' "$config")
app_name=$(jq -er '.buildScript.win.appName' "$config")
architectures=$(jq -er '.buildScript.win.architecture[]' "$config" | tr -d '\r')

while IFS= read -r arch; do
    destination="release/win/$arch"
    mkdir -p "$destination"
    cp "dist/$binary/$binary-win_$arch.exe" "$destination/$app_name.exe"
done <<< "$architectures"
