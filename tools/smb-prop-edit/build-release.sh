#!/usr/bin/env bash
set -euo pipefail

case "${1:-all}" in
    all) platforms=(win mac linux) ;;
    win|mac|linux) platforms=("$1") ;;
    *) echo "Usage: $0 [all|win|mac|linux]" >&2; exit 2 ;;
esac

editor_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo_dir=$(cd -- "$editor_dir/../.." && pwd)
scripts_dir="$editor_dir/build-scripts"
license_dir="$repo_dir/tools/Windows/smb-prop-edit"
release_dir="$editor_dir/dist/release"

for tool in neu jq; do
    if ! command -v "$tool" >/dev/null; then
        echo "Install $tool before building SMB Prop Edit." >&2
        exit 1
    fi
done

if [[ ! -d "$editor_dir/bin" || ! -f "$editor_dir/resources/js/neutralino.js" ]]; then
    echo "Run neu update in $editor_dir to download the configured framework and client." >&2
    exit 1
fi

# Build in a clean directory so the CLI only packages current resources.
work_dir=$(mktemp -d)
trap 'rm -rf -- "$work_dir"' EXIT
cp -R "$editor_dir/resources" "$editor_dir/neutralino.config.json" "$work_dir/"
cd "$work_dir"

for platform in "${platforms[@]}"; do
    rm -rf ./bin ./dist
    mkdir bin
    cp "$editor_dir/bin"/neutralino-"$platform"_* bin/
    if [[ "$platform" == win ]]; then
        neu build --embed-resources
    else
        neu build
    fi
    bash "$scripts_dir/build-$platform.sh"
done

mkdir -p "$release_dir"
for platform in "${platforms[@]}"; do
    # Replace only the generated output for this platform.
    rm -rf -- "$release_dir/$platform"
    mv "release/$platform" "$release_dir/"
    if [[ "$platform" == win ]]; then
        windows_name=$(jq -er '.buildScript.win.appName' neutralino.config.json)
        cp "$release_dir/win/x64/$windows_name.exe" "$repo_dir/$windows_name.exe"
        echo "Windows executable is at $repo_dir/$windows_name.exe"
    fi
done

cp "$license_dir"/Neutralino*-LICENSE.txt "$release_dir/"
echo "Release apps are in $release_dir"
