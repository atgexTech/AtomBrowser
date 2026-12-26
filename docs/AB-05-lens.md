# AB-05 · Atom Lens

## Included

- Atom Lens opens in the browser's right side panel from the toolbar or the panel tabs.
- A web page text selection can be sent to Lens from the context menu. Lens shows the exact selected text, source URL, page title, and capture time before the user enters a typed value and saves it.
- Tables, rows, and columns support create, rename, and delete operations. Columns support text, number, currency, date, URL, and boolean values. Empty values remain empty instead of becoming zero.
- Each cell can have a comment and multiple source captures. The active source can be changed. A manual edit changes the value provenance while keeping the source quotes and history available.
- Lens supports local text filtering and sorting. Opening a source requires a click.
- Capsule preview lists each Lens table as an individual item. Selected tables and their evidence are included on save and restored with references mapped to the new workspace.

## Capture and storage limits

- Capture is available for selected text in a non-private HTTP(S) page's main document. Before saving, the browser checks that the active workspace, tab, URL, page title, and exact selection still match the capture token.
- Editable fields, private pages, browser internal pages, and text captured from child frames are excluded. PDF, canvas, and closed-shadow content are outside this first implementation.
- A quote is stored exactly as selected, including whitespace. The value is entered separately and is not inferred by AI.
- Lens data is stored in the workspace's local state. Capsule files are local JSON and are not encrypted.
- Current limits: 100 tables per workspace, 50 columns per table, 1,000 rows per table, 10,000 source records per workspace, and 100 sources per cell. Text values are limited to 10,000 characters; comments to 5,000.
- CSV and Markdown exports are implemented in AB-06. They open an editable field-by-field preview before saving.

## Verification

`tests/lens.test.cjs` covers typed values, manual edits, quote preservation, source selection, and dependent-record cleanup. `tests/capsule-workflows.test.cjs` checks Lens selection and evidence references. Electron smoke checks that the UI opens and that a Lens table/value survives Capsule save and restore.
