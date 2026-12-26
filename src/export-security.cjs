const { CapsuleFormatError, safeTransferUrl } = require("./capsule-format.cjs");

const SECRET_PATTERNS = [
  {
    category: "credential",
    pattern:
      /(?:authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret)\s*[:=]\s*["']?[^\s"'&,;]{4,}/gi,
  },
  {
    category: "bearer-token",
    pattern: /\bbearer\s+[a-z\d._~+/-]{12,}={0,2}/gi,
  },
  {
    category: "token",
    pattern: /\beyj[a-z\d_-]{8,}\.[a-z\d_-]{8,}\.[a-z\d_-]{8,}\b/gi,
  },
  {
    category: "api-key",
    pattern:
      /\b(?:sk-(?:proj-)?[a-z\d_-]{16,}|gh[pousr]_[a-z\d]{20,}|akia[0-9a-z]{16})\b/gi,
  },
  {
    category: "personal-data",
    pattern: /\b[a-z\d._%+-]+@[a-z\d.-]+\.[a-z]{2,}\b/gi,
  },
  {
    category: "personal-data",
    pattern: /(?:\+\d{1,3}[\s().-]*)?(?:\d[\s().-]*){10,14}\d/g,
  },
];

function inspectSensitiveText(value) {
  if (typeof value !== "string")
    throw new CapsuleFormatError(
      "INVALID_INPUT",
      "Ожидается текст для проверки",
    );
  const findings = new Map();
  for (const { category, pattern } of SECRET_PATTERNS) {
    const matcher = new RegExp(pattern.source, pattern.flags);
    const count = [...value.matchAll(matcher)].length;
    if (count) findings.set(category, (findings.get(category) || 0) + count);
  }
  return {
    hasPotentialSecrets: findings.size > 0,
    findings: [...findings].map(([category, count]) => ({ category, count })),
  };
}

function inspectExportFields(fields) {
  if (!Array.isArray(fields) || fields.length > 10000)
    throw new CapsuleFormatError(
      "INVALID_INPUT",
      "Некорректный список полей экспорта",
    );
  const findings = [];
  fields.forEach((value, index) => {
    const inspection = inspectSensitiveText(value);
    for (const finding of inspection.findings)
      findings.push({ index, ...finding });
  });
  return { hasPotentialSecrets: findings.length > 0, findings };
}

function sanitizeExportUrl(value, options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options))
    throw new CapsuleFormatError("INVALID_INPUT", "Некорректные параметры URL");
  const sanitized = safeTransferUrl(value, options);
  const inspection = inspectSensitiveText(sanitized.url);
  if (
    inspection.findings.some(({ category }) =>
      ["credential", "bearer-token", "token", "api-key"].includes(category),
    )
  )
    throw new CapsuleFormatError(
      "POLICY_BLOCKED",
      "URL содержит известный секрет и не может попасть в экспорт",
    );
  return {
    ...sanitized,
    warnings: inspection.findings,
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function markdownCell(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/([`*_{}\[\]()!])/g, "\\$1")
    .replace(/\r\n|\r|\n/g, "<br>");
}

function csvCell(value) {
  if (
    value !== null &&
    value !== undefined &&
    !["string", "boolean", "number"].includes(typeof value)
  )
    throw new CapsuleFormatError(
      "INVALID_INPUT",
      "CSV поддерживает только простые значения",
    );
  if (typeof value === "number" && !Number.isFinite(value))
    throw new CapsuleFormatError(
      "INVALID_INPUT",
      "CSV содержит некорректное число",
    );
  let text = String(value ?? "");
  const formulaPrefix = /^[\u0000-\u0020\u00a0\uFEFF]*[=+@-]/u.test(text);
  const plainNegativeNumber =
    /^[\u0000-\u0020\u00a0\uFEFF]*-\d+(?:[.,]\d+)?$/u.test(text);
  if (formulaPrefix && !plainNegativeNumber) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}

function toCsv(rows) {
  if (!Array.isArray(rows) || rows.some((row) => !Array.isArray(row)))
    throw new CapsuleFormatError("INVALID_INPUT", "Некорректные строки CSV");
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function renderStaticHtml({
  title,
  description = "",
  sections = [],
  sources = [],
}) {
  if (
    typeof title !== "string" ||
    typeof description !== "string" ||
    !Array.isArray(sections) ||
    !Array.isArray(sources)
  )
    throw new CapsuleFormatError(
      "INVALID_INPUT",
      "Некорректные данные HTML-отчёта",
    );
  if (sections.length > 10000 || sources.length > 10000)
    throw new CapsuleFormatError(
      "LIMIT_EXCEEDED",
      "Слишком много данных для HTML-отчёта",
    );

  const sectionHtml = sections
    .map((section) => {
      if (
        !section ||
        typeof section.heading !== "string" ||
        (section.text !== undefined && typeof section.text !== "string") ||
        (section.table !== undefined &&
          (!section.table ||
            !Array.isArray(section.table.columns) ||
            !Array.isArray(section.table.rows) ||
            section.table.columns.length > 100 ||
            section.table.rows.length > 1000 ||
            section.table.columns.some(
              (column) => typeof column !== "string",
            ) ||
            section.table.rows.some(
              (row) =>
                !Array.isArray(row) ||
                row.length !== section.table.columns.length ||
                row.some((value) => typeof value !== "string"),
            )))
      )
        throw new CapsuleFormatError(
          "INVALID_INPUT",
          "Некорректный раздел отчёта",
        );
      const text = section.text
        ? `<p>${escapeHtml(section.text).replace(/\r\n|\r|\n/g, "<br>")}</p>`
        : "";
      const table = section.table
        ? `<div class="table-scroll"><table><thead><tr>${section.table.columns.map((column) => `<th>${escapeHtml(column)}</th>`).join("")}</tr></thead><tbody>${section.table.rows.map((row) => `<tr>${row.map((value) => `<td>${escapeHtml(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
        : "";
      return `<section><h2>${escapeHtml(section.heading)}</h2>${text}${table}</section>`;
    })
    .join("\n");

  const sourceHtml = sources
    .map((source) => {
      if (!source || typeof source.label !== "string")
        throw new CapsuleFormatError(
          "INVALID_INPUT",
          "Некорректный источник отчёта",
        );
      const { url } = sanitizeExportUrl(source.url);
      return `<li><a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(source.label)}</a></li>`;
    })
    .join("\n");

  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(title)}</title>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1.25rem;color:#1c2330}h1,h2{line-height:1.2}section{margin:1.5rem 0}.table-scroll{overflow:auto}table{width:100%;border-collapse:collapse;font-size:.9rem}th,td{border:1px solid #cbd2dc;padding:.45rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#edf1f6}a{color:#1769aa;overflow-wrap:anywhere}footer{margin-top:3rem;color:#687386;font-size:.85rem}</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
${description ? `<p>${escapeHtml(description).replace(/\r\n|\r|\n/g, "<br>")}</p>` : ""}
${sectionHtml}
${sourceHtml ? `<section><h2>Источники</h2><ul>${sourceHtml}</ul></section>` : ""}
</main>
<footer>Создано в Atom Browser</footer>
</body>
</html>
`;
  if (Buffer.byteLength(html, "utf8") > 10 * 1024 * 1024)
    throw new CapsuleFormatError("LIMIT_EXCEEDED", "HTML-отчёт больше 10 MiB");
  return html;
}

module.exports = {
  csvCell,
  escapeHtml,
  inspectExportFields,
  inspectSensitiveText,
  markdownCell,
  renderStaticHtml,
  sanitizeExportUrl,
  toCsv,
};
