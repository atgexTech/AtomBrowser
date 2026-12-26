# AB-04 · Capsule local snapshots

## Implemented

- The workspace menu opens the local Capsule list and starts a save preview.
- The save preview lets the user include or omit individual tabs, bookmarks, shortcuts, notes, tasks, and knowledge documents. It accepts a title, description, and next step.
- Private tabs and Atom internal pages are excluded. Export-safe URLs have query strings and fragments removed by the shared Capsule adapter. Items over the Capsule size/count limits are unchecked and disabled.
- A save writes a new UUID-named `.atom` file with an atomic replace. Earlier snapshots are kept. Workspace state keeps the IDs of snapshots it owns so the list can report a damaged file without reading its contents.
- Restore creates a fresh workspace, preserves tab order, groups, pins, bookmarks and local content, and marks web tabs deferred. It does not navigate to a restored site automatically.
- Rename updates Capsule metadata only. Deleting a snapshot removes its file and reference; it does not delete the source workspace.
- Corrupt files are labelled as damaged. They can be removed from the current workspace list without parsing or opening them.

## Boundaries

The current product checkout does not yet have the AB-05 Lens table model or UI. Restore remaps stored Lens table workspace IDs and keeps the evidence chain, while snapshots created from live workspaces do not yet capture Lens arrays. AB-05 will wire that model into the same preview/save/restore flow. Capsule files are local JSON and are not encrypted; no encryption claim is made.

## Verification

`tests/capsule-workflows.test.cjs` covers private/internal exclusion, URL cleanup, explicit item selection, grouped and pinned deferred tabs, local content round-trip, and limit enforcement. The main test suite and Electron smoke are run after the UI integration.
