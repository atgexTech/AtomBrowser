const test = require("node:test");
const assert = require("node:assert/strict");
const {
  csvCell,
  escapeHtml,
  inspectExportFields,
  inspectSensitiveText,
  markdownCell,
  renderStaticHtml,
  sanitizeExportUrl,
  toCsv,
} = require("../src/export-security.cjs");

test("URL export strips query and fragment, rejects internal hosts and known secret values", () => {
  const result = sanitizeExportUrl(
    "https://example.com/item?campaign=spring#details",
  );
  assert.deepEqual(result, {
    url: "https://example.com/item",
    queryRemoved: true,
    fragmentRemoved: true,
    warnings: [],
  });
  assert.equal(
    sanitizeExportUrl("https://example.com/item?lang=ru&token=private", {
      includeQueryKeys: ["lang"],
    }).url,
    "https://example.com/item?lang=ru",
  );
  assert.throws(
    () =>
      sanitizeExportUrl(
        "https://example.com/?campaign=sk-proj-0123456789abcdef01234567",
        {
          includeQueryKeys: ["campaign"],
        },
      ),
    (error) => error.code === "POLICY_BLOCKED",
  );
  assert.throws(
    () => sanitizeExportUrl("http://192.168.1.20/private"),
    (error) => error.code === "POLICY_BLOCKED",
  );
});

test("text inspection returns warning categories without returning matched secrets", () => {
  const secret =
    "apiKey=sk-proj-0123456789abcdef01234567 and person@example.com";
  const result = inspectSensitiveText(secret);
  assert.equal(result.hasPotentialSecrets, true);
  assert.deepEqual(result.findings, [
    { category: "credential", count: 1 },
    { category: "api-key", count: 1 },
    { category: "personal-data", count: 1 },
  ]);
  assert.equal(JSON.stringify(result).includes("0123456789"), false);
  assert.deepEqual(inspectSensitiveText("Обычная заметка"), {
    hasPotentialSecrets: false,
    findings: [],
  });
  assert.deepEqual(
    inspectExportFields([
      "Обычный текст",
      "Authorization: Bearer abcdefghijklmnop",
    ]),
    {
      hasPotentialSecrets: true,
      findings: [
        { index: 1, category: "credential", count: 1 },
        { index: 1, category: "bearer-token", count: 1 },
      ],
    },
  );
});

test("CSV neutralizes spreadsheet formulas and escapes fields", () => {
  assert.equal(csvCell("=1+1"), '"\'=1+1"');
  assert.equal(csvCell("  @SUM(A1:A2)"), '"\'  @SUM(A1:A2)"');
  assert.equal(csvCell("-12"), '"-12"');
  assert.equal(csvCell("-1+2"), '"\'-1+2"');
  assert.equal(csvCell("\t=1+1"), '"\'\t=1+1"');
  assert.equal(csvCell('текст, "цитата"'), '"текст, ""цитата"""');
  assert.equal(
    toCsv([
      ["Поле", "Значение"],
      ["Цена", -12],
      ["Формула", "=2+2"],
    ]),
    '"Поле","Значение"\r\n"Цена","-12"\r\n"Формула","\'=2+2"\r\n',
  );
  assert.throws(() => csvCell({ value: "x" }), /простые значения/);
  assert.throws(() => csvCell(Infinity), /некорректное число/);
  assert.throws(
    () => sanitizeExportUrl("https://example.com", null),
    /параметры URL/,
  );
});

test("HTML and Markdown escaping keep imported text inert", () => {
  assert.equal(
    escapeHtml('<img src=x onerror="alert(1)">'),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;",
  );
  assert.equal(markdownCell("a|b\nc\\d"), "a\\|b<br>c\\\\d");
  assert.equal(
    markdownCell("<script>alert(1)</script>"),
    "&lt;script&gt;alert\\(1\\)&lt;/script&gt;",
  );
});

test("static HTML report has a restrictive CSP and contains no active external content", () => {
  const html = renderStaticHtml({
    title: "Проверка <script>alert(1)</script>",
    description: "Локальный отчёт",
    sections: [{ heading: "Факт", text: "<img src=x onerror=alert(1)>" }],
    sources: [
      { label: "Источник", url: "https://example.com/?token=hidden#part" },
    ],
  });
  assert.match(html, /default-src 'none'/);
  assert.match(html, /style-src 'unsafe-inline'/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /href="https:\/\/example\.com\/"/);
  assert.doesNotMatch(
    html,
    /token=hidden|<script|<iframe|<img\b|\bfetch\s*\(/i,
  );
});

test("static HTML renders escaped data tables", () => {
  const html = renderStaticHtml({
    title: "Исследование",
    sections: [
      {
        heading: "Сравнение",
        text: "",
        table: {
          columns: ["Модель", "Цена"],
          rows: [["<script>alert(1)</script>", "59 900 ₽"]],
        },
      },
    ],
  });
  assert.match(html, /<table>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script\b/i);
});
