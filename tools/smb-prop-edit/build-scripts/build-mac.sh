#!/usr/bin/env bash
# Adapted from neutralino-build-scripts by Harald Schneider. See LICENSE.
set -euo pipefail

config=neutralino.config.json
binary=$(jq -er '.cli.binaryName' "$config")
version=$(jq -er '.version' "$config")
app_name=$(jq -er '.buildScript.mac.appName' "$config")
display_name=$(jq -er '.applicationName' "$config")
bundle_name=$(jq -er '.buildScript.mac.appBundleName' "$config")
identifier=$(jq -er '.buildScript.mac.appIdentifier' "$config")
minimum_os=$(jq -er '.buildScript.mac.minimumOS' "$config")
architectures=$(jq -er '.buildScript.mac.architecture[]' "$config" | tr -d '\r')
scaffold="$(dirname -- "${BASH_SOURCE[0]}")/myapp.app"

while IFS= read -r arch; do
    destination="release/mac/$arch/$app_name.app"
    mkdir -p "$(dirname -- "$destination")"
    cp -R "$scaffold" "$destination"
    resources="$destination/Contents/Resources"
    mkdir -p "$resources"
    cp "dist/$binary/$binary-mac_$arch" "$destination/Contents/MacOS/main"
    cp "dist/$binary/resources.neu" "$resources/"
    chmod 755 "$destination/Contents/MacOS/main"

    plist="$destination/Contents/Info.plist"
    sed -e "s/{APP_NAME}/$display_name/g" \
        -e "s/{APP_BUNDLE}/$bundle_name/g" \
        -e "s/{APP_ID}/$identifier/g" \
        -e "s/{APP_VERSION}/$version/g" \
        -e "s/{APP_MIN_OS}/$minimum_os/g" "$plist" > "$plist.tmp"
    mv "$plist.tmp" "$plist"
done <<< "$architectures"
