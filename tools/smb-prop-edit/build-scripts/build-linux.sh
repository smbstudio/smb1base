#!/usr/bin/env bash
# Adapted from neutralino-build-scripts by Harald Schneider. See LICENSE.
set -euo pipefail

config=neutralino.config.json
binary=$(jq -er '.cli.binaryName' "$config")
app_name=$(jq -er '.buildScript.linux.appName' "$config")
architectures=$(jq -er '.buildScript.linux.architecture[]' "$config" | tr -d '\r')

while IFS= read -r arch; do
    destination="release/linux/$arch"
    mkdir -p "$destination"
    cp "dist/$binary/$binary-linux_$arch" "$destination/$app_name"
    cp "dist/$binary/resources.neu" "$destination/"
    chmod 755 "$destination/$app_name"
done <<< "$architectures"
