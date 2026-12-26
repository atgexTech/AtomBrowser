# AB-06 · Portable exports

## Included

- Capsule preview offers a local snapshot, portable `.atom` JSON, and a static HTML report. Before transfer export, an editable Capsule v2 JSON draft shows every field; users can change values or remove selected items. Main validates the strict schema and relationships, blocks new IDs, and rechecks every URL. The `.atom` file can be imported through Switch. Export and import use local files and do not load sites or contact AI.
- The HTML report contains the selected title, description, next step, notes, tasks, knowledge text, Lens tables, tab list, and evidence links. It has a restrictive CSP, no scripts or remote assets, escaped text, and links only to sanitized HTTP(S) addresses.
- Lens supports CSV UTF-8 and Markdown export. A row is produced for every evidence record; facts without a source still produce one row. The preview lets the user edit every exported field or omit each row.
- CSV uses RFC-style quoting, a UTF-8 BOM, and neutralizes spreadsheet formulas. Markdown escapes table and inline syntax that could reinterpret user content.
- URLs lose query strings and fragments by default. Local/internal and malformed URLs are omitted or rejected. The security scanner reports categories and counts, never the matched secret text. If a potential match remains, the UI asks for explicit confirmation before writing the file.
- Export files are written through a temporary file and atomic rename. Cancellation does not mutate the workspace.

## Boundaries

Secret detection is heuristic and cannot guarantee that all credentials or personal data are found. Capsule and HTML preview lets the user select and edit fields in Capsule v2 JSON; Lens CSV/Markdown preview exposes editable fields. Capsule JSON remains local and is not encrypted.

## Verification

`tests/lens-export.test.cjs` covers multi-source rows, editable/excluded records, URL policy, formula neutralization, and malicious renderer payloads. `tests/capsule-export.test.cjs` checks static HTML structure, escaping, and URL cleanup. Electron smoke exercises `.atom`, HTML, CSV, and Markdown writes in the isolated smoke profile.
