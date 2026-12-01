# Project settings editor

This is the source code for the project settings editor that you can use to customize the smb1 rom
without editing the source code.

The editor reads `project_settings.json` and applies `user_settings.json` when present. Saving writes
only the differences to `user_settings.json`. To restore the project defaults, close the editor and
remove that file, or set its contents to `[]` and reload.

The override file contains JSON Patch `add`, `replace`, and `remove` operations. The example below
sets the starting lives to five.

```json
[
  { "op": "replace", "path": "/game/starting_lives", "value": 5 }
]
```

Array paths use numeric positions. Review any overrides for an array when an update reorders its
default entries.
