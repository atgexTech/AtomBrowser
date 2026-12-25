import React, { useState } from "react";
import { Plus, Pencil, Trash2, Paperclip, X, BookOpen } from "lucide-react";

export const modeLabels = {
  quick: "Кратко",
  research: "Исследование",
  code: "Разработка",
};
const templates = [
  ["Резюме", "Сделай краткое резюме и выдели ключевые выводы."],
  [
    "Сравнение",
    "Сравни варианты, перечисли преимущества, риски и критерии выбора.",
  ],
  ["Проверка кода", "Проверь код, найди ошибки и предложи исправления."],
  [
    "Тесты",
    "Составь полезные unit и edge-case тесты для приложенного кода. Укажи ожидаемые результаты и не меняй API без пояснения.",
  ],
  [
    "Безопасность",
    "Проведи обзор безопасности кода: границы доверия, обработка входных данных, хранение секретов и сетевые ошибки. Дай исправления по приоритету.",
  ],
  [
    "Производительность",
    "Найди вероятные узкие места в коде и предложи измеримые улучшения. Не предлагай оптимизацию без объяснения её влияния.",
  ],
  ["План", "Составь пошаговый план с критериями готовности."],
];
export function ChatControls({
  state: s,
  workspace,
  act,
  busy,
  privateTab,
  onTemplate,
}) {
  const [renaming, R] = useState(false),
    [title, T] = useState("");
  const current = s.chatThreads.find((x) => x.id === workspace.activeThread);
  return (
    <div className="chatControls">
      <div className="threadControls">
        <select
          aria-label="Диалог"
          value={workspace.activeThread}
          disabled={busy || privateTab}
          onChange={(e) => {
            R(false);
            act("chatSelect", { id: e.target.value });
          }}
        >
          {s.chatThreads.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
        <button
          title="Новый диалог"
          disabled={busy || privateTab}
          onClick={() => {
            R(false);
            act("chatNew");
          }}
        >
          <Plus size={16} />
        </button>
        <button
          title="Переименовать диалог"
          disabled={!current || privateTab}
          onClick={() => {
            T(current.title);
            R(!renaming);
          }}
        >
          <Pencil size={15} />
        </button>
        <button
          title="Удалить диалог"
          disabled={!current || busy || privateTab}
          onClick={() => act("chatDelete", { id: current.id })}
        >
          <Trash2 size={15} />
        </button>
      </div>
      {renaming && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (title.trim()) {
              await act("chatRename", { id: current.id, title });
              R(false);
            }
          }}
        >
          <input
            value={title}
            onChange={(e) => T(e.target.value)}
            maxLength={80}
          />
          <button>Сохранить</button>
        </form>
      )}
      <label className="aiModeLabel">
        Режим
        <select
          value={s.settings.aiMode}
          disabled={busy || privateTab}
          onChange={(e) => act("settings", { aiMode: e.target.value })}
        >
          {Object.entries(modeLabels).map(([id, name]) => (
            <option value={id} key={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <details className="promptTemplates">
        <summary>
          <BookOpen size={15} /> Шаблоны запросов
        </summary>
        <div>
          {templates.map(([name, text]) => (
            <button key={name} onClick={() => onTemplate(text)}>
              {name}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}
export function AttachmentPreview({ files, remove }) {
  return (
    files.length > 0 && (
      <div className="attachmentPreview">
        {files.map((file, i) => (
          <div key={i}>
            <details>
              <summary>
                <Paperclip size={14} /> {file.name} · {file.text.length} симв.
              </summary>
              <pre>{file.text}</pre>
            </details>
            <button
              type="button"
              title="Удалить вложение"
              onClick={() => remove(i)}
            >
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    )
  );
}
