# SMB Prop Edit

Use SMB Prop Edit to customize the SMB1 ROM without editing the source code.

The editor reads `project_settings.json` and applies `user_settings.json` when present. Saving writes
only the differences to `user_settings.json` and runs `js65 build` from the project root. The editor
uses js65 from its `PATH` or a standalone `js65` (`js65.exe` on Windows) in the project root. If the
build fails, the settings stay saved and a dismissible toast shows up to four lines of the error.
Use **Copy error** to copy the full message.

On startup and when you click Reload, the editor checks for js65 and runs `js65 build extract_chr`
if any preview graphics are missing. Extraction requires the original Super Mario Bros. (World)
ROM in the project root. If js65 is missing, the error message links to the download page.

To restore the project defaults, close the editor and remove `user_settings.json`, or set its contents
to `[]` and reload.

The override file contains JSON Patch `add`, `replace`, and `remove` operations. The example below
sets the starting lives to five.

```json
[
  { "op": "replace", "path": "/game/starting_lives", "value": 5 }
]
```

Array paths use numeric positions. Review any overrides for an array when an update reorders its
default entries.

## Building release apps

Use Bash on macOS, Linux, or WSL with Node.js, npm, and `jq` installed. Run these commands from the
repository root to download the configured Neutralino binaries and client and build the release apps.

```sh
npm install -g @neutralinojs/neu@11.8.0
cd tools/smb-prop-edit
neu update
./build-release.sh
```

The Windows executable embeds the editor UI, and the macOS and Linux releases bundle it in
`resources.neu`. Keep the Linux binary next to its `resources.neu`. The editor reads and writes the
project files in your checkout, so keep the app inside the repository.

| Platform | Output under `tools/smb-prop-edit/dist/release/` |
| --- | --- |
| Windows x64 | `win/x64/smb-prop-edit.exe` |
| macOS 14+ (Intel and Apple silicon) | `mac/universal/smb-prop-edit.app` |
| Linux x64, arm64, or armhf | `linux/<arch>/smb-prop-edit` |

Use `./build-release.sh win`, `./build-release.sh mac`, or `./build-release.sh linux` to build one
platform. The Windows build also updates `smb-prop-edit.exe` at the repository root for inclusion in
Git. The Windows app requires the Microsoft Edge WebView2 Runtime.

The packaging scripts and macOS scaffold are adapted from [neutralino-build-scripts](https://github.com/hschneider/neutralino-build-scripts/tree/ececd00d5fcbc78b83947db8fbab4a4b628ffd13)
under the [MIT license](build-scripts/LICENSE). The Neutralino runtime and client license notices
are included in [the Windows license directory](../Windows/smb-prop-edit/) and copied to the release directory.
