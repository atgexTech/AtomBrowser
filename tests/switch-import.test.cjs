const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  buildSelectedCapsule,
  parseBookmarkHtml,
  parseUrlList,
  readImportFile,
} = require("../src/switch-import.cjs");

test("bookmark HTML is parsed as inert data, preserves folders and strips sensitive URL parts", () => {
  const preview = parseBookmarkHtml(`<!doctype html>
    <script>const fake = '<a href="https://evil.example/auto">bad</a>';</script>
    <DL><p>
      <DT><A HREF="https://example.com/a?token=secret#part">Alpha &amp; Beta</A>
      <DT><H3>Research &amp; Notes</H3>
      <DL><p>
        <DT><A HREF="https://example.com/a">Duplicate</A>
        <DT><A HREF="javascript:alert(1)">Unsafe</A>
      </DL><p>
    </DL><p>`);

  assert.equal(preview.format, "bookmark-html");
  assert.equal(preview.items.length, 2);
  assert.equal(preview.items[0].title, "Alpha & Beta");
  assert.deepEqual(preview.items[1].folderPath, ["Research & Notes"]);
  assert.equal(preview.items[0].url, "https://example.com/a");
  assert.equal(preview.items[0].queryRemoved, true);
  assert.equal(preview.items[1].duplicateOf, preview.items[0].id);
  assert.equal(preview.items[1].defaultSelected, false);
  assert.equal(preview.summary.duplicates, 1);
  assert.equal(preview.summary.excluded, 1);
  assert.equal(JSON.stringify(preview).includes("token=secret"), false);
  assert.equal(JSON.stringify(preview).includes("evil.example"), false);
});

test("URL-list preview reports line-specific exclusions and duplicates", () => {
  const preview = parseUrlList(
    [
      "https://one.example.com/path?auth_token=secret",
      "https://one.example.com/path",
      "javascript:alert(1)",
      "http://127.0.0.1:3000/dev",
      "https://user:pass@example.org/",
      "",
    ].join("\n"),
  );
  assert.equal(preview.items.length, 2);
  assert.equal(preview.items[0].defaultSelected, true);
  assert.equal(preview.items[0].queryRemoved, true);
  assert.equal(preview.items[1].defaultSelected, false);
  assert.equal(preview.summary.duplicates, 1);
  assert.equal(preview.exclusions.length, 3);
  assert.deepEqual(
    preview.exclusions.map((item) => item.line),
    [3, 4, 5],
  );
});

test("workspace v1 file preview keeps supported content as explicit selectable items", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "atom-switch-v1-"));
  try {
    const file = path.join(directory, "Research.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        format: "atom-workspace-1",
        name: "Research",
        tabs: [
          {
            url: "https://example.com/?token=x",
            title: "Example",
            group: "Sources",
          },
        ],
        bookmarks: [{ url: "https://example.org/", title: "Org" }],
        notes: "Decision note",
        tasks: [{ text: "Follow up", done: false }],
        knowledge: [{ name: "Brief", text: "Local notes" }],
      }),
    );
    const preview = readImportFile(file);
    assert.equal(preview.format, "workspace-v1");
    assert.equal(preview.defaultName, "Research");
    assert.deepEqual(
      preview.items.map((item) => item.type),
      ["tab", "bookmark", "note", "task", "knowledge"],
    );
    assert.equal(preview.items[0].group, "Sources");
    assert.equal(preview.items[0].url, "https://example.com/");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("Capsule v2 import sanitizes source URLs and rebuilds only selected content", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "atom-switch-v2-"));
  try {
    const workspaceId = "00000000-0000-4000-8000-000000000001";
    const tabId = "00000000-0000-4000-8000-000000000002";
    const tableId = "00000000-0000-4000-8000-000000000003";
    const columnId = "00000000-0000-4000-8000-000000000004";
    const rowId = "00000000-0000-4000-8000-000000000005";
    const evidenceId = "00000000-0000-4000-8000-000000000006";
    const laterEvidenceId = "00000000-0000-4000-8000-000000000008";
    const file = path.join(directory, "Compare.atom");
    fs.writeFileSync(
      file,
      JSON.stringify({
        format: "atom-capsule",
        schemaVersion: 2,
        id: "00000000-0000-4000-8000-000000000007",
        title: "Compare",
        createdAt: "2026-12-25T10:00:00.000Z",
        workspace: {
          id: workspaceId,
          name: "Compare",
          tabs: [
            {
              id: tabId,
              url: "https://example.com/product?token=hidden#spec",
              title: "Product",
              order: 0,
              pinned: false,
            },
          ],
          groups: [],
          bookmarks: [],
          shortcuts: [],
          notes: [{ id: rowId, text: "Private decision" }],
          tasks: [],
          knowledge: [],
        },
        lens: {
          tables: [
            {
              id: tableId,
              workspaceId,
              name: "Prices",
              columns: [
                { id: columnId, name: "Price", type: "number", order: 0 },
              ],
              rows: [
                {
                  id: rowId,
                  label: "Product",
                  order: 0,
                  cells: {
                    [columnId]: {
                      value: 42,
                      provenance: "captured",
                      evidenceIds: [evidenceId, laterEvidenceId],
                      selectedEvidenceId: laterEvidenceId,
                      comment: "",
                    },
                  },
                },
              ],
            },
          ],
          evidence: [
            {
              id: evidenceId,
              tableId,
              rowId,
              columnId,
              url: "http://127.0.0.1:8080/private",
              pageTitle: "Price",
              quote: "Old value",
              capturedAt: "2026-12-25T10:00:00.000Z",
              previousEvidenceId: null,
            },
            {
              id: laterEvidenceId,
              tableId,
              rowId,
              columnId,
              url: "https://example.com/price?session=hidden#quote",
              pageTitle: "Price",
              quote: "$42",
              capturedAt: "2026-12-25T10:00:00.000Z",
              previousEvidenceId: evidenceId,
            },
          ],
        },
      }),
    );
    const preview = readImportFile(file);
    assert.equal(preview.format, "capsule-v2");
    assert.equal(preview.summary.lensTables, 1);
    assert.equal(JSON.stringify(preview).includes("token=hidden"), false);
    assert.equal(JSON.stringify(preview).includes("session=hidden"), false);
    assert.equal(preview.summary.evidence, 1);
    const selected = preview.items
      .filter((item) => ["tab", "lensTable"].includes(item.type))
      .map((item) => item.id);
    const capsule = buildSelectedCapsule(preview, selected, "Selected Import");
    assert.equal(capsule.title, "Selected Import");
    assert.equal(capsule.workspace.notes.length, 0);
    assert.equal(capsule.workspace.tabs[0].url, "https://example.com/product");
    assert.equal(capsule.lens.tables[0].workspaceId, capsule.workspace.id);
    assert.equal(capsule.lens.evidence[0].url, "https://example.com/price");
    assert.equal(capsule.lens.evidence[0].previousEvidenceId, null);
    assert.equal(capsule.lens.evidence[0].quote, "$42");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("invalid UTF-8 and oversized import files are rejected before parsing", () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "atom-switch-bounds-"),
  );
  try {
    const malformed = path.join(directory, "bad.txt");
    fs.writeFileSync(malformed, Buffer.from([0xff, 0xfe, 0xfd]));
    assert.throws(
      () => readImportFile(malformed),
      (error) => error.code === "INVALID_INPUT",
    );
    const large = path.join(directory, "large.txt");
    fs.writeFileSync(large, Buffer.alloc(10 * 1024 * 1024 + 1));
    assert.throws(
      () => readImportFile(large),
      (error) => error.code === "LIMIT_EXCEEDED",
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
