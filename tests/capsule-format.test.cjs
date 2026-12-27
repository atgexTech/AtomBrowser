const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { randomUUID } = require("node:crypto");
const {
  CAPSULE_FORMAT,
  CAPSULE_VERSION,
  MAX_FILE_BYTES,
  CapsuleFormatError,
  CapsuleStore,
  adaptWorkspaceV1,
  parseAtomBytes,
  readAtomFile,
  safeTransferUrl,
  validateCapsule,
} = require("../src/capsule-format.cjs");
const {
  copyRuntimePackage,
  portableRuntimeDependencies,
  releaseRoot,
} = require("../scripts/package-windows.cjs");

const at = "2026-12-25T10:00:00.000Z";
function emptyCapsule() {
  return {
    format: CAPSULE_FORMAT,
    schemaVersion: CAPSULE_VERSION,
    id: randomUUID(),
    title: "Исследование",
    description: "",
    createdAt: at,
    nextStep: "",
    workspace: {
      id: randomUUID(),
      name: "Исследование",
      color: "#27c9e8",
      tabs: [],
      groups: [],
      bookmarks: [],
      shortcuts: [],
      notes: [],
      tasks: [],
      knowledge: [],
    },
    lens: { tables: [], evidence: [] },
  };
}

test("Capsule v2 validates allowlisted data and rejects unknown fields", () => {
  const capsule = emptyCapsule();
  assert.equal(validateCapsule(capsule), capsule);
  assert.deepEqual(parseAtomBytes(JSON.stringify(capsule)), {
    kind: "capsule-v2",
    capsule,
  });
  assert.throws(
    () => validateCapsule({ ...capsule, rawRendererState: { secret: "x" } }),
    (error) =>
      error instanceof CapsuleFormatError && error.code === "INVALID_INPUT",
  );
  assert.throws(
    () => parseAtomBytes(JSON.stringify({ ...capsule, schemaVersion: 3 })),
    (error) =>
      error instanceof CapsuleFormatError &&
      error.code === "UNSUPPORTED_VERSION",
  );
  assert.throws(
    () => parseAtomBytes(Buffer.alloc(MAX_FILE_BYTES + 1)),
    (error) =>
      error instanceof CapsuleFormatError && error.code === "LIMIT_EXCEEDED",
  );
  assert.throws(
    () =>
      parseAtomBytes(
        Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]),
      ),
    (error) => error.code === "INVALID_INPUT",
  );
});

test("Capsule relationships and typed Lens values are checked", () => {
  const capsule = emptyCapsule();
  const tableId = randomUUID();
  const rowId = randomUUID();
  const columnId = randomUUID();
  const evidenceId = randomUUID();
  capsule.lens.tables.push({
    id: tableId,
    workspaceId: capsule.workspace.id,
    name: "Цены",
    columns: [
      {
        id: columnId,
        name: "Цена",
        type: "currency",
        currencyCode: "RUB",
        order: 0,
      },
    ],
    rows: [
      {
        id: rowId,
        label: "Товар A",
        order: 0,
        cells: {
          [columnId]: {
            value: 59900,
            provenance: "captured",
            evidenceIds: [evidenceId],
            selectedEvidenceId: evidenceId,
            comment: "",
          },
        },
      },
    ],
  });
  capsule.lens.evidence.push({
    id: evidenceId,
    tableId,
    rowId,
    columnId,
    url: "https://shop.example.com/item?campaign=summer",
    pageTitle: "Товар A",
    quote: "59 900 ₽",
    capturedAt: at,
    previousEvidenceId: null,
  });
  assert.equal(validateCapsule(capsule), capsule);

  const invalid = structuredClone(capsule);
  invalid.lens.evidence[0].rowId = randomUUID();
  assert.throws(
    () => validateCapsule(invalid),
    /отсутствующую ячейку|не найден|другой ячейке/,
  );
  const wrongType = structuredClone(capsule);
  wrongType.lens.tables[0].rows[0].cells[columnId].value = "59900";
  assert.throws(() => validateCapsule(wrongType), /типу колонки/);

  const duplicateOrder = emptyCapsule();
  duplicateOrder.workspace.tabs = [
    {
      id: randomUUID(),
      url: "https://example.com/one",
      title: "Первая",
      order: 0,
      pinned: false,
    },
    {
      id: randomUUID(),
      url: "https://example.com/two",
      title: "Вторая",
      order: 0,
      pinned: false,
    },
  ];
  assert.throws(
    () => validateCapsule(duplicateOrder),
    (error) =>
      error.code === "INVALID_INPUT" && /порядок вкладок/.test(error.message),
  );

  const cyclicEvidence = structuredClone(capsule);
  cyclicEvidence.lens.evidence[0].previousEvidenceId = evidenceId;
  assert.throws(() => validateCapsule(cyclicEvidence), /зациклена/);
});

test("workspace v1 conversion preserves order and defaults to scrubbed, selected-safe content", () => {
  const converted = adaptWorkspaceV1(
    {
      format: "atom-workspace-1",
      name: "Поставщики",
      color: "#123456",
      tabs: [
        {
          url: "https://one.example.com/a?token=private#section",
          title: "Первый",
          group: "Кандидаты",
          pinned: true,
        },
        { url: "javascript:alert(1)", title: "Bad" },
        { url: "http://127.0.0.1:3000/dev", title: "Локальная разработка" },
        {
          url: "https://two.example.com/",
          title: "Второй",
          group: "Кандидаты",
        },
        {
          url: "https://private.example.com/",
          title: "Приватная вкладка",
          private: true,
        },
      ],
      bookmarks: [
        { url: "https://docs.example.com/?auth=secret", title: "Docs" },
      ],
      shortcuts: [{ url: "https://tool.example.com/#private", title: "Tool" }],
      notes: "Нужно проверить сроки",
      tasks: [{ text: "Запросить предложение", done: false }],
      knowledge: [
        {
          name: "Технические требования",
          source: "https://vendor.example.com/spec?key=hidden",
          text: "Полный текст",
        },
      ],
    },
    { now: new Date(at) },
  );

  assert.equal(converted.kind, "workspace-v1");
  assert.equal(converted.capsule.workspace.tabs.length, 2);
  assert.equal(
    converted.capsule.workspace.tabs[0].url,
    "https://one.example.com/a",
  );
  assert.equal(converted.capsule.workspace.tabs[0].pinned, true);
  assert.equal(converted.capsule.workspace.tabs[1].order, 1);
  assert.ok(
    converted.exclusions.some(
      (item) =>
        item.kind === "tab" && item.reason === "Приватная вкладка исключена",
    ),
  );
  assert.equal(
    converted.capsule.workspace.tabs[0].groupId,
    converted.capsule.workspace.tabs[1].groupId,
  );
  assert.equal(
    converted.capsule.workspace.bookmarks[0].url,
    "https://docs.example.com/",
  );
  assert.equal(
    converted.capsule.workspace.shortcuts[0].url,
    "https://tool.example.com/",
  );
  assert.deepEqual(converted.capsule.workspace.notes, []);
  assert.deepEqual(converted.capsule.workspace.tasks, []);
  assert.deepEqual(converted.capsule.workspace.knowledge, []);
  assert.equal(converted.candidates.notes[0].text, "Нужно проверить сроки");
  assert.equal(converted.candidates.tasks[0].text, "Запросить предложение");
  assert.equal(
    converted.candidates.knowledge[0].source,
    "https://vendor.example.com/spec",
  );
  assert.match(converted.candidates.tabs[0].originalUrl, /token=private/);
  assert.equal(converted.candidates.tabs[0].queryRemoved, true);
  assert.equal(converted.candidates.tabs[0].fragmentRemoved, true);
  assert.equal(converted.exclusions.length, 3);
  assert.equal(JSON.stringify(converted.capsule).includes("private"), false);
  assert.equal(validateCapsule(converted.capsule), converted.capsule);
});

test("large legacy text stays available in preview with an explicit limit result", () => {
  const note = "x".repeat(200001);
  const converted = adaptWorkspaceV1({
    format: "atom-workspace-1",
    tabs: [],
    notes: note,
  });
  assert.equal(converted.candidates.notes[0].text, note);
  assert.deepEqual(converted.limitsExceeded[0], {
    kind: "noteCharacters",
    count: note.length,
    limit: 200000,
  });
  assert.deepEqual(converted.capsule.workspace.notes, []);
});

test("URL transfer helper blocks internal hosts and removes query and fragment by default", () => {
  assert.deepEqual(safeTransferUrl("https://example.com/a?token=x#part"), {
    url: "https://example.com/a",
    queryRemoved: true,
    fragmentRemoved: true,
  });
  assert.equal(
    safeTransferUrl("https://example.com/a?lang=ru&token=x", {
      includeQueryKeys: ["lang"],
    }).url,
    "https://example.com/a?lang=ru",
  );
  assert.throws(
    () =>
      safeTransferUrl("https://example.com/?token=x", {
        includeQueryKeys: ["token"],
      }),
    (error) => error.code === "POLICY_BLOCKED",
  );
  for (const key of ["auth_token", "apiKey", "client_secret", "x-api-key"])
    assert.throws(
      () =>
        safeTransferUrl("https://example.com/?value=x", {
          includeQueryKeys: [key],
        }),
      (error) => error.code === "POLICY_BLOCKED",
    );
  for (const url of [
    "http://localhost:3000/",
    "http://10.2.3.4/",
    "http://[fd00::1]/",
    "https://user:pass@example.com/",
    "file:///etc/passwd",
  ])
    assert.throws(() => safeTransferUrl(url), CapsuleFormatError);
});

test("Capsule store commits atomically, rejects invalid writes, and lists corruption", () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "atom-capsule-store-"),
  );
  try {
    const store = new CapsuleStore(directory);
    const capsule = emptyCapsule();
    store.write(capsule);
    assert.deepEqual(store.get(capsule.id), capsule);
    assert.equal(store.list().length, 1);

    const updated = { ...capsule, title: "Поставщики" };
    store.write(updated);
    assert.deepEqual(store.get(capsule.id), updated);
    store.updateMetadata(capsule.id, {
      title: "Поставщики · обзор",
      description: "Выбранные данные",
      nextStep: "Проверить условия",
    });
    const renamed = store.get(capsule.id);
    assert.equal(renamed.title, "Поставщики · обзор");
    assert.equal(renamed.description, "Выбранные данные");
    assert.equal(renamed.workspace.id, capsule.workspace.id);

    assert.throws(
      () => store.write({ ...capsule, unknown: true }),
      CapsuleFormatError,
    );
    assert.deepEqual(store.get(capsule.id), renamed);

    const corruptId = randomUUID();
    fs.writeFileSync(store.fileFor(corruptId), "{bad json");
    const corrupt = store.list().find((entry) => entry.id === corruptId);
    assert.equal(corrupt.error, "INVALID_INPUT");
    assert.equal(corrupt.capsule, null);
    assert.equal(store.remove(capsule.id), true);
    assert.equal(store.get(capsule.id), null);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("file reader checks size before parsing and returns sanitized I/O errors", () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "atom-capsule-read-"),
  );
  try {
    const tooLarge = path.join(directory, "too-large.atom");
    fs.writeFileSync(tooLarge, Buffer.alloc(MAX_FILE_BYTES + 1));
    assert.throws(
      () => readAtomFile(tooLarge),
      (error) => error.code === "LIMIT_EXCEEDED",
    );
    assert.throws(
      () => readAtomFile(path.join(directory, "missing.atom")),
      (error) =>
        error.code === "IO_ERROR" && !error.message.includes(directory),
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("portable packager includes Ajv and its complete runtime dependency tree", () => {
  const projectRoot = path.resolve(__dirname, "..");
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "atom-runtime-deps-"));
  const app = path.join(temp, "app");
  fs.mkdirSync(app, { recursive: true });
  try {
    const copied = new Set();
    for (const name of portableRuntimeDependencies)
      copyRuntimePackage(projectRoot, app, name, copied);
    const appRequire = createRequire(path.join(app, "package.json"));
    const Ajv2020 = appRequire("ajv/dist/2020").default;
    const addFormats = appRequire("ajv-formats");
    const schema = JSON.parse(
      fs.readFileSync(
        path.join(projectRoot, "src", "atom-capsule-v2.schema.json"),
        "utf8",
      ),
    );
    const ajv = new Ajv2020({ strict: true });
    addFormats(ajv, { mode: "full" });
    assert.equal(typeof ajv.compile(schema), "function");
    assert.equal(fs.existsSync(path.join(app, "node_modules", "react")), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("release output can be isolated without replacing an existing package", () => {
  const projectRoot = path.resolve(__dirname, "..");
  assert.equal(
    releaseRoot(projectRoot, ""),
    path.join(projectRoot, "release"),
  );
  assert.equal(
    releaseRoot(projectRoot, "release/AB-09"),
    path.join(projectRoot, "release", "AB-09"),
  );
});
