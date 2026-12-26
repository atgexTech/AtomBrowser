import React, { useEffect, useMemo, useState } from "react";
import "./lens.css";

const types = [
  ["text", "Текст"],
  ["number", "Число"],
  ["currency", "Валюта"],
  ["date", "Дата"],
  ["url", "URL"],
  ["boolean", "Логический"],
];

function labelFor(type) {
  return types.find(([value]) => value === type)?.[1] || type;
}

function shownValue(value, column) {
  if (value === undefined || value === null || value === "")
    return "Не указано";
  if (column.type === "currency") {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: column.currencyCode,
        maximumFractionDigits: 2,
      }).format(value);
    } catch {
      return `${value} ${column.currencyCode}`;
    }
  }
  if (column.type === "boolean") return value ? "Да" : "Нет";
  return String(value);
}

function inputType(column) {
  if (column.type === "number" || column.type === "currency") return "number";
  if (column.type === "date") return "date";
  if (column.type === "url") return "url";
  return "text";
}

export function LensPanel({
  workspace,
  act,
  capture,
  onCaptureHandled,
  error,
}) {
  const tables = workspace.lensTables || [];
  const allEvidence = workspace.lensEvidence || [];
  const [tableId, setTableId] = useState("");
  const [rowId, setRowId] = useState("");
  const [columnId, setColumnId] = useState("");
  const [tableName, setTableName] = useState("");
  const [renameTableName, setRenameTableName] = useState("");
  const [rowName, setRowName] = useState("");
  const [columnName, setColumnName] = useState("");
  const [columnType, setColumnType] = useState("text");
  const [currencyCode, setCurrencyCode] = useState("RUB");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState({ key: "label", direction: 1 });
  const [editTarget, setEditTarget] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [editComment, setEditComment] = useState("");
  const [captureValue, setCaptureValue] = useState("");
  const [captureComment, setCaptureComment] = useState("");
  const [editingColumn, setEditingColumn] = useState(null);
  const [editColumnName, setEditColumnName] = useState("");
  const [editColumnType, setEditColumnType] = useState("text");
  const [editCurrencyCode, setEditCurrencyCode] = useState("RUB");
  const [editingRowId, setEditingRowId] = useState("");
  const [editRowName, setEditRowName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");
  const [exportPreview, setExportPreview] = useState(null);

  const table = tables.find((item) => item.id === tableId) || tables[0] || null;
  useEffect(() => {
    if (table && tableId !== table.id) setTableId(table.id);
    if (!tables.length && tableId) setTableId("");
  }, [tables, table, tableId]);
  useEffect(() => {
    if (!table) {
      setRowId("");
      setColumnId("");
      return;
    }
    if (!table.rows.some((item) => item.id === rowId))
      setRowId(table.rows[0]?.id || "");
    if (!table.columns.some((item) => item.id === columnId))
      setColumnId(table.columns[0]?.id || "");
  }, [table, rowId, columnId]);
  useEffect(() => {
    setCaptureValue("");
    setCaptureComment("");
  }, [capture?.id]);
  useEffect(() => {
    setConfirmDelete("");
    setEditTarget(null);
    setRenameTableName("");
  }, [tableId]);

  const rows = useMemo(() => {
    if (!table) return [];
    const query = filter.trim().toLocaleLowerCase();
    const filtered = table.rows.filter((row) => {
      if (!query) return true;
      const values = table.columns.map((column) => {
        const cell = row.cells[column.id];
        return cell ? shownValue(cell.value, column) : "";
      });
      return `${row.label} ${values.join(" ")}`
        .toLocaleLowerCase()
        .includes(query);
    });
    return [...filtered].sort((a, b) => {
      const value = (row) =>
        sort.key === "label" ? row.label : (row.cells[sort.key]?.value ?? "");
      const left = value(a);
      const right = value(b);
      const numeric = typeof left === "number" && typeof right === "number";
      const order = numeric
        ? left - right
        : String(left).localeCompare(String(right), undefined, {
            numeric: true,
            sensitivity: "base",
          });
      return order * sort.direction;
    });
  }, [table, filter, sort]);

  async function createTable(event) {
    event.preventDefault();
    const created = await act("lens", {
      operation: "tableCreate",
      name: tableName,
    });
    if (created?.id) {
      setTableId(created.id);
      setTableName("");
      setColumnId(created.columns[0].id);
    }
  }
  async function createRow(event) {
    event.preventDefault();
    if (!table) return;
    const created = await act("lens", {
      operation: "rowAdd",
      tableId: table.id,
      label: rowName,
    });
    if (created?.id) {
      setRowId(created.id);
      setRowName("");
    }
  }
  async function createCaptureRow() {
    if (!table || !rowName.trim()) return;
    const created = await act("lens", {
      operation: "rowAdd",
      tableId: table.id,
      label: rowName,
    });
    if (created?.id) {
      setRowId(created.id);
      setRowName("");
    }
  }
  async function createColumn(event) {
    event.preventDefault();
    if (!table) return;
    const created = await act("lens", {
      operation: "columnAdd",
      tableId: table.id,
      column: {
        name: columnName,
        type: columnType,
        currencyCode,
      },
    });
    if (created?.id) {
      setColumnId(created.id);
      setColumnName("");
    }
  }
  function startEdit(row, column) {
    const cell = row.cells[column.id];
    setEditTarget({ rowId: row.id, columnId: column.id, type: column.type });
    setEditValue(
      cell?.value === null || cell?.value === undefined
        ? ""
        : String(cell.value),
    );
    setEditComment(cell?.comment || "");
  }
  async function saveManualValue(event) {
    event.preventDefault();
    if (!table || !editTarget) return;
    const result = await act("lens", {
      operation: "cellSet",
      tableId: table.id,
      rowId: editTarget.rowId,
      columnId: editTarget.columnId,
      value: editValue,
      comment: editComment,
    });
    if (result) setEditTarget(null);
  }
  function sortBy(key) {
    setSort((current) => ({
      key,
      direction: current.key === key ? -current.direction : 1,
    }));
  }
  async function saveCapture(event) {
    event.preventDefault();
    if (!capture?.id || !table || !rowId || !columnId) return;
    const result = await act("lensCaptureCommit", {
      id: capture.id,
      tableId: table.id,
      rowId,
      columnId,
      value: captureValue,
      comment: captureComment,
    });
    if (result) {
      setCaptureValue("");
      setCaptureComment("");
      onCaptureHandled(capture.id);
    }
  }

  async function beginExport(format) {
    if (!table) return;
    const preview = await act("lensExportPreview", {
      tableId: table.id,
      format,
    });
    if (preview?.id) setExportPreview(preview);
  }

  async function commitExport(confirmWarnings = false) {
    if (!exportPreview) return;
    const result = await act("lensExportCommit", {
      id: exportPreview.id,
      records: exportPreview.records,
      confirmWarnings,
    });
    if (result?.requiresConfirmation) {
      setExportPreview((current) => ({
        ...current,
        commitWarnings: result.warnings,
      }));
      return;
    }
    if (result?.ok) setExportPreview(null);
  }

  function updateExportRecord(id, patch) {
    setExportPreview((current) => ({
      ...current,
      commitWarnings: null,
      records: current.records.map((record) =>
        record.id === id ? { ...record, ...patch } : record,
      ),
    }));
  }

  const beginColumnEdit = (column) => {
    setEditingColumn(column.id);
    setEditColumnName(column.name);
    setEditColumnType(column.type);
    setEditCurrencyCode(column.currencyCode || "RUB");
  };

  return (
    <div className="lensPanel">
      {error && <div className="lensError">{error}</div>}
      {exportPreview && (
        <section className="lensExportPreview">
          <div className="lensExportHeading">
            <strong>
              Предпросмотр ·{" "}
              {exportPreview.format === "csv" ? "CSV" : "Markdown"}
            </strong>
            <button
              type="button"
              onClick={() => {
                act("lensExportCancel", { id: exportPreview.id });
                setExportPreview(null);
              }}
            >
              Отмена
            </button>
          </div>
          <p>
            Проверьте каждое поле, исправьте или исключите строки. Проверка ищет
            возможные секреты и личные данные, но не гарантирует, что обнаружит
            все случаи.
          </p>
          {exportPreview.warnings.findings.length > 0 && (
            <div className="lensExportWarning">
              Возможные чувствительные данные:{" "}
              {exportPreview.warnings.findings.length} совпадений. Они не скрыты
              автоматически.
            </div>
          )}
          {exportPreview.warnings.excludedSources > 0 && (
            <div className="lensExportWarning">
              Исключено недопустимых адресов:{" "}
              {exportPreview.warnings.excludedSources}.
            </div>
          )}
          {exportPreview.commitWarnings?.length > 0 && (
            <div className="lensExportWarning">
              Возможные совпадения после редактирования:{" "}
              {exportPreview.commitWarnings
                .map((item) => `${item.category} · ${item.count}`)
                .join(", ")}
              . Подтвердите проверку, если просмотрели эти строки.
            </div>
          )}
          <div className="lensExportRecords">
            {exportPreview.records.map((record, index) => (
              <article key={record.id} className="lensExportRecord">
                <label className="lensExportInclude">
                  <input
                    type="checkbox"
                    checked={record.include}
                    onChange={(event) =>
                      updateExportRecord(record.id, {
                        include: event.target.checked,
                      })
                    }
                  />
                  Строка {index + 1}
                </label>
                {[
                  ["object", "Объект"],
                  ["field", "Поле"],
                  ["value", "Значение"],
                  ["unit", "Единица"],
                  ["source", "Источник HTTP(S)"],
                  ["date", "Дата"],
                  ["comment", "Комментарий"],
                  ["quote", "Цитата"],
                ].map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <textarea
                      rows={key === "quote" || key === "comment" ? 3 : 1}
                      maxLength={10000}
                      value={record[key]}
                      onChange={(event) =>
                        updateExportRecord(record.id, {
                          [key]: event.target.value,
                        })
                      }
                    />
                  </label>
                ))}
              </article>
            ))}
            {!exportPreview.records.length && (
              <p>В таблице нет значений для экспорта.</p>
            )}
          </div>
          <button
            type="button"
            disabled={!exportPreview.records.some((record) => record.include)}
            onClick={() => commitExport(!!exportPreview.commitWarnings?.length)}
          >
            {exportPreview.commitWarnings?.length
              ? `Подтвердить и сохранить ${exportPreview.format.toUpperCase()}`
              : `Сохранить ${exportPreview.format === "csv" ? "CSV UTF-8" : "Markdown"}`}
          </button>
        </section>
      )}
      {capture?.error && (
        <div className="lensCaptureCard">
          <strong>Не удалось добавить выделение</strong>
          <p>{capture.error}</p>
          <button onClick={() => onCaptureHandled(null)}>Закрыть</button>
        </div>
      )}
      {!tables.length ? (
        <form className="lensInlineForm" onSubmit={createTable}>
          <p>Создайте таблицу, чтобы собирать проверяемые факты по объектам.</p>
          <input
            required
            maxLength={120}
            placeholder="Название таблицы, например Ноутбуки"
            value={tableName}
            onChange={(event) => setTableName(event.target.value)}
          />
          <button>Создать таблицу</button>
        </form>
      ) : (
        <>
          <div className="lensTablePicker">
            <label>
              Таблица
              <select
                value={table?.id || ""}
                onChange={(event) => setTableId(event.target.value)}
              >
                {tables.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              title="Добавить таблицу"
              onClick={() =>
                document.querySelector(".lensNewTableInput")?.focus()
              }
            >
              + Таблица
            </button>
          </div>
          <div className="lensExportButtons">
            <button type="button" onClick={() => beginExport("csv")}>
              Экспорт CSV UTF-8
            </button>
            <button type="button" onClick={() => beginExport("md")}>
              Экспорт Markdown
            </button>
          </div>
          <form
            className="lensInlineForm lensNewTableForm"
            onSubmit={createTable}
          >
            <input
              className="lensNewTableInput"
              required
              maxLength={120}
              placeholder="Новая таблица"
              value={tableName}
              onChange={(event) => setTableName(event.target.value)}
            />
            <button>Создать</button>
          </form>
          <form
            className="lensRenameTable"
            onSubmit={async (event) => {
              event.preventDefault();
              const updated = await act("lens", {
                operation: "tableRename",
                tableId: table.id,
                name: renameTableName,
              });
              if (updated) setRenameTableName("");
            }}
          >
            {renameTableName ? (
              <>
                <input
                  required
                  maxLength={120}
                  value={renameTableName}
                  onChange={(event) => setRenameTableName(event.target.value)}
                />
                <button>Сохранить</button>
                <button type="button" onClick={() => setRenameTableName("")}>
                  Отмена
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setRenameTableName(table.name)}
              >
                Переименовать таблицу
              </button>
            )}
            <button
              type="button"
              className="lensDanger"
              onClick={async () => {
                if (confirmDelete === "table") {
                  const deleted = await act("lens", {
                    operation: "tableDelete",
                    tableId: table.id,
                  });
                  if (deleted) {
                    setConfirmDelete("");
                    setTableId("");
                  }
                } else setConfirmDelete("table");
              }}
            >
              {confirmDelete === "table"
                ? "Подтвердить удаление таблицы"
                : "Удалить таблицу"}
            </button>
          </form>
          <div className="lensColumns">
            <form className="lensInlineForm" onSubmit={createColumn}>
              <input
                required
                maxLength={120}
                placeholder="Новое поле"
                value={columnName}
                onChange={(event) => setColumnName(event.target.value)}
              />
              <select
                value={columnType}
                onChange={(event) => setColumnType(event.target.value)}
              >
                {types.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
              {columnType === "currency" && (
                <input
                  aria-label="Код валюты"
                  maxLength={3}
                  value={currencyCode}
                  onChange={(event) =>
                    setCurrencyCode(event.target.value.toUpperCase())
                  }
                />
              )}
              <button>Добавить поле</button>
            </form>
            {table.columns.map((column) => (
              <details key={column.id} className="lensColumnDetails">
                <summary>
                  {column.name} · {labelFor(column.type)}
                  {column.currencyCode ? ` (${column.currencyCode})` : ""}
                </summary>
                <form
                  className="lensInlineForm"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const updated = await act("lens", {
                      operation: "columnUpdate",
                      tableId: table.id,
                      columnId: column.id,
                      column: {
                        name: editColumnName,
                        type: editColumnType,
                        currencyCode: editCurrencyCode,
                      },
                    });
                    if (updated) setEditingColumn(null);
                  }}
                >
                  {editingColumn === column.id ? (
                    <>
                      <input
                        required
                        maxLength={120}
                        value={editColumnName}
                        onChange={(event) =>
                          setEditColumnName(event.target.value)
                        }
                      />
                      <select
                        value={editColumnType}
                        onChange={(event) =>
                          setEditColumnType(event.target.value)
                        }
                      >
                        {types.map(([value, name]) => (
                          <option key={value} value={value}>
                            {name}
                          </option>
                        ))}
                      </select>
                      {editColumnType === "currency" && (
                        <input
                          aria-label="Код валюты"
                          maxLength={3}
                          value={editCurrencyCode}
                          onChange={(event) =>
                            setEditCurrencyCode(
                              event.target.value.toUpperCase(),
                            )
                          }
                        />
                      )}
                      <button>Сохранить поле</button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => beginColumnEdit(column)}
                    >
                      Изменить поле
                    </button>
                  )}
                  <button
                    type="button"
                    className="lensDanger"
                    disabled={table.columns.length <= 1}
                    onClick={async () => {
                      const key = `column:${column.id}`;
                      if (confirmDelete === key) {
                        const deleted = await act("lens", {
                          operation: "columnDelete",
                          tableId: table.id,
                          columnId: column.id,
                        });
                        if (deleted) setConfirmDelete("");
                      } else setConfirmDelete(key);
                    }}
                  >
                    {confirmDelete === `column:${column.id}`
                      ? "Подтвердить удаление поля"
                      : "Удалить поле"}
                  </button>
                </form>
              </details>
            ))}
          </div>
          {capture?.id && (
            <form className="lensCaptureCard" onSubmit={saveCapture}>
              <div>
                <strong>Добавить факт</strong>
                <button
                  type="button"
                  onClick={() => onCaptureHandled(capture.id)}
                >
                  Отмена
                </button>
              </div>
              <blockquote>{capture.quote}</blockquote>
              <small>
                {capture.pageTitle}
                <br />
                {capture.url}
              </small>
              <label>
                Объект
                <select
                  value={rowId}
                  onChange={(event) => setRowId(event.target.value)}
                >
                  <option value="">Выберите объект</option>
                  {table.rows.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="lensInlineForm">
                <input
                  required
                  maxLength={500}
                  placeholder="Новый объект"
                  value={rowName}
                  onChange={(event) => setRowName(event.target.value)}
                />
                <button type="button" onClick={createCaptureRow}>
                  Создать объект
                </button>
              </div>
              <label>
                Поле
                <select
                  value={columnId}
                  onChange={(event) => {
                    setColumnId(event.target.value);
                    setCaptureValue("");
                  }}
                >
                  {table.columns.map((column) => (
                    <option key={column.id} value={column.id}>
                      {column.name} · {labelFor(column.type)}
                    </option>
                  ))}
                </select>
              </label>
              {(() => {
                const selectedColumn = table.columns.find(
                  (item) => item.id === columnId,
                );
                if (!selectedColumn) return null;
                return (
                  <label>
                    Типизированное значение · {labelFor(selectedColumn.type)}
                    {selectedColumn.type === "boolean" ? (
                      <select
                        value={captureValue}
                        onChange={(event) =>
                          setCaptureValue(event.target.value)
                        }
                      >
                        <option value="">Не указано</option>
                        <option value="true">Да</option>
                        <option value="false">Нет</option>
                      </select>
                    ) : (
                      <input
                        type={inputType(selectedColumn)}
                        step={
                          selectedColumn.type === "number" ||
                          selectedColumn.type === "currency"
                            ? "any"
                            : undefined
                        }
                        value={captureValue}
                        onChange={(event) =>
                          setCaptureValue(event.target.value)
                        }
                        placeholder="Подтвердите значение отдельно от цитаты"
                      />
                    )}
                  </label>
                );
              })()}
              <label>
                Комментарий
                <textarea
                  maxLength={5000}
                  value={captureComment}
                  onChange={(event) => setCaptureComment(event.target.value)}
                />
              </label>
              <p>
                Цитата сохраняется дословно. Пустое значение останется «Не
                указано».
              </p>
              <button disabled={!rowId || !columnId}>
                Сохранить факт и источник
              </button>
            </form>
          )}
          <div className="lensGridTools">
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Фильтр объектов и значений"
            />
            <form className="lensInlineForm" onSubmit={createRow}>
              <input
                required
                maxLength={500}
                placeholder="Новый объект"
                value={rowName}
                onChange={(event) => setRowName(event.target.value)}
              />
              <button>Добавить объект</button>
            </form>
          </div>
          <div className="lensTableScroll">
            <table className="lensGrid">
              <thead>
                <tr>
                  <th>
                    <button onClick={() => sortBy("label")}>
                      Объект
                      {sort.key === "label"
                        ? sort.direction === 1
                          ? " ↑"
                          : " ↓"
                        : ""}
                    </button>
                  </th>
                  {table.columns.map((column) => (
                    <th key={column.id}>
                      <button onClick={() => sortBy(column.id)}>
                        {column.name}
                        {sort.key === column.id
                          ? sort.direction === 1
                            ? " ↑"
                            : " ↓"
                          : ""}
                      </button>
                    </th>
                  ))}
                  <th>Действия</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {editingRowId === row.id ? (
                        <form
                          className="lensInlineForm"
                          onSubmit={async (event) => {
                            event.preventDefault();
                            const updated = await act("lens", {
                              operation: "rowRename",
                              tableId: table.id,
                              rowId: row.id,
                              label: editRowName,
                            });
                            if (updated) setEditingRowId("");
                          }}
                        >
                          <input
                            required
                            maxLength={500}
                            value={editRowName}
                            onChange={(event) =>
                              setEditRowName(event.target.value)
                            }
                          />
                          <button>Сохранить</button>
                        </form>
                      ) : (
                        <>
                          <strong>{row.label}</strong>
                          <button
                            className="lensTextButton"
                            onClick={() => {
                              setEditingRowId(row.id);
                              setEditRowName(row.label);
                            }}
                          >
                            Переименовать
                          </button>
                        </>
                      )}
                    </td>
                    {table.columns.map((column) => {
                      const cell = row.cells[column.id];
                      const selectedEvidence = allEvidence.find(
                        (item) => item.id === cell?.selectedEvidenceId,
                      );
                      const evidence = (cell?.evidenceIds || [])
                        .map((id) => allEvidence.find((item) => item.id === id))
                        .filter(Boolean);
                      return (
                        <td key={column.id}>
                          <strong>{shownValue(cell?.value, column)}</strong>
                          {cell?.provenance === "manual" && (
                            <small className="lensBadge">
                              Введено пользователем
                              {!evidence.length ? " · Без источника" : ""}
                            </small>
                          )}
                          {cell?.provenance === "captured" && (
                            <small className="lensBadge">Источник</small>
                          )}
                          {selectedEvidence && (
                            <small>{selectedEvidence.pageTitle}</small>
                          )}
                          {cell?.comment && <small>{cell.comment}</small>}
                          <button
                            className="lensTextButton"
                            onClick={() => startEdit(row, column)}
                          >
                            Изменить значение
                          </button>
                          {!!evidence.length && (
                            <details className="lensEvidenceList">
                              <summary>Источники · {evidence.length}</summary>
                              {evidence.map((item) => (
                                <article
                                  key={item.id}
                                  className={
                                    item.id === cell.selectedEvidenceId
                                      ? "selected"
                                      : ""
                                  }
                                >
                                  <p>{item.quote}</p>
                                  <small>
                                    {item.pageTitle}
                                    <br />
                                    {new Date(item.capturedAt).toLocaleString()}
                                  </small>
                                  <button
                                    onClick={() =>
                                      act("new", { url: item.url })
                                    }
                                  >
                                    Открыть источник
                                  </button>
                                  <button
                                    onClick={() =>
                                      act("lens", {
                                        operation: "evidenceSelect",
                                        tableId: table.id,
                                        rowId: row.id,
                                        columnId: column.id,
                                        evidenceId: item.id,
                                      })
                                    }
                                  >
                                    {item.id === cell.selectedEvidenceId
                                      ? "Выбран"
                                      : "Выбрать источник"}
                                  </button>
                                </article>
                              ))}
                            </details>
                          )}
                        </td>
                      );
                    })}
                    <td>
                      <button
                        className="lensDanger"
                        onClick={async () => {
                          const key = `row:${row.id}`;
                          if (confirmDelete === key) {
                            const deleted = await act("lens", {
                              operation: "rowDelete",
                              tableId: table.id,
                              rowId: row.id,
                            });
                            if (deleted) setConfirmDelete("");
                          } else setConfirmDelete(key);
                        }}
                      >
                        {confirmDelete === `row:${row.id}`
                          ? "Подтвердить удаление"
                          : "Удалить объект"}
                      </button>
                    </td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={table.columns.length + 2}>
                      Объектов пока нет
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {editTarget &&
            table.rows.some((row) => row.id === editTarget.rowId) && (
              <form className="lensCaptureCard" onSubmit={saveManualValue}>
                <strong>Редактировать значение · Введено пользователем</strong>
                {editTarget.type === "boolean" ? (
                  <select
                    value={editValue}
                    onChange={(event) => setEditValue(event.target.value)}
                  >
                    <option value="">Не указано</option>
                    <option value="true">Да</option>
                    <option value="false">Нет</option>
                  </select>
                ) : (
                  <input
                    type={inputType(
                      table.columns.find(
                        (item) => item.id === editTarget.columnId,
                      ) || { type: "text" },
                    )}
                    step={
                      editTarget.type === "number" ||
                      editTarget.type === "currency"
                        ? "any"
                        : undefined
                    }
                    value={editValue}
                    onChange={(event) => setEditValue(event.target.value)}
                  />
                )}
                <textarea
                  maxLength={5000}
                  placeholder="Комментарий"
                  value={editComment}
                  onChange={(event) => setEditComment(event.target.value)}
                />
                <div>
                  <button>Сохранить</button>
                  <button type="button" onClick={() => setEditTarget(null)}>
                    Отмена
                  </button>
                </div>
              </form>
            )}
        </>
      )}
      <p className="lensPrivacyNote">
        Lens хранит цитату локально и не отправляет её в AI. Открытие источника
        выполняется только по нажатию.
      </p>
    </div>
  );
}
