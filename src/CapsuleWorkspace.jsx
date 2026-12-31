import React, { useMemo, useState } from "react";
import {
  Archive,
  ArrowDownToLine,
  ArrowUpRight,
  CalendarDays,
  FileWarning,
  Layers3,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

const EMPTY_COUNTS = {
  tabs: 0,
  bookmarks: 0,
  notes: 0,
  tasks: 0,
  knowledge: 0,
};

function formattedDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Дата неизвестна"
    : new Intl.DateTimeFormat("ru-RU", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

export function CapsuleWorkspace({
  capsules,
  workspaceName,
  onClose,
  onSave,
  onDemo,
  onRestore,
  onRename,
  onExport,
  onDelete,
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("ru-RU");
    if (!needle) return capsules;
    return capsules.filter((capsule) =>
      `${capsule.title || ""} ${capsule.description || ""} ${capsule.nextStep || ""}`
        .toLocaleLowerCase("ru-RU")
        .includes(needle),
    );
  }, [capsules, query]);

  const healthyCount = capsules.filter((capsule) => !capsule.error).length;

  return (
    <section className="capsuleWorkspace" aria-label="Управление Capsule">
      <header className="capsuleWorkspaceHeader">
        <div className="capsuleWorkspaceBrand">
          <span className="capsuleWorkspaceMark">
            <Layers3 size={22} />
          </span>
          <div>
            <small>ATGEX · ПРОЕКТЫ</small>
            <h1>Capsule</h1>
          </div>
        </div>
        <button
          className="capsuleWorkspaceClose"
          onClick={onClose}
          title="Вернуться в браузер"
          aria-label="Вернуться в браузер"
        >
          <X size={20} />
        </button>
      </header>

      <div className="capsuleWorkspaceContent">
        <div className="capsuleWorkspaceIntro">
          <div>
            <div className="capsuleEyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</div>
            <h2>{workspaceName}</h2>
            <p>
              Сохраняйте состояние проекта и возвращайтесь к нему позже. В
              Capsule входят только выбранные вами данные: вкладки, заметки,
              задачи и материалы Lens.
            </p>
          </div>
          <div className="capsuleWorkspaceActions">
            <button className="capsuleSecondaryAction" onClick={onDemo}>
              <Sparkles size={17} /> Открыть демо
            </button>
            <button className="capsulePrimaryAction" onClick={onSave}>
              <Plus size={18} /> Сохранить Capsule
            </button>
          </div>
        </div>

        <div className="capsuleWorkspaceStats" aria-label="Сводка Capsule">
          <div>
            <span className="capsuleStatIcon">
              <Archive size={17} />
            </span>
            <strong>{healthyCount}</strong>
            <small>сохранено</small>
          </div>
          <div>
            <span className="capsuleStatIcon">
              <ShieldCheck size={17} />
            </span>
            <strong>На устройстве</strong>
            <small>локальное хранилище</small>
          </div>
          <div className="capsuleWorkspaceSearch">
            <Search size={17} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Найти Capsule"
              aria-label="Найти Capsule"
            />
          </div>
        </div>

        <div className="capsuleWorkspaceSectionHeading">
          <div>
            <h3>Ваши Capsule</h3>
            <span>{filtered.length} элементов</span>
          </div>
        </div>

        {filtered.length ? (
          <div className="capsuleWorkspaceGrid">
            {filtered.map((capsule) => {
              const counts = { ...EMPTY_COUNTS, ...capsule.counts };
              if (capsule.error) {
                return (
                  <article
                    className="capsuleWorkspaceCard capsuleWorkspaceCardBroken"
                    key={capsule.id}
                  >
                    <div className="capsuleCardTopline">
                      <span className="capsuleCardGlyph capsuleBrokenGlyph">
                        <FileWarning size={20} />
                      </span>
                      <span className="capsuleBrokenStatus">
                        Проверка не пройдена
                      </span>
                    </div>
                    <h4>Повреждённая Capsule</h4>
                    <p>
                      Файл не прошёл проверку целостности и не будет
                      восстановлен.
                    </p>
                    <div className="capsuleCardFooter">
                      <span>{capsule.error}</span>
                      <button
                        className="capsuleDangerAction"
                        onClick={() => onDelete(capsule)}
                      >
                        <Trash2 size={16} /> Удалить файл
                      </button>
                    </div>
                  </article>
                );
              }
              return (
                <article className="capsuleWorkspaceCard" key={capsule.id}>
                  <div className="capsuleCardTopline">
                    <span className="capsuleCardGlyph">
                      <Archive size={20} />
                    </span>
                    <button
                      className="capsuleCardMenu"
                      title="Удалить Capsule"
                      onClick={() => onDelete(capsule)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <h4>{capsule.title || "Без названия"}</h4>
                  <div className="capsuleCardDate">
                    <CalendarDays size={14} />{" "}
                    {formattedDate(capsule.createdAt)}
                  </div>
                  <p className="capsuleCardDescription">
                    {capsule.description ||
                      "Сохранённое состояние рабочего пространства Atom."}
                  </p>
                  {capsule.nextStep && (
                    <div className="capsuleNextStep">
                      <b>Следующий шаг</b>
                      <span>{capsule.nextStep}</span>
                    </div>
                  )}
                  <div className="capsuleCardCounts">
                    <span>{counts.tabs} вкладок</span>
                    <span>{counts.bookmarks} закладок</span>
                    <span>{counts.notes} заметок</span>
                    <span>{counts.tasks} задач</span>
                    {!!counts.knowledge && (
                      <span>{counts.knowledge} документов</span>
                    )}
                  </div>
                  <div className="capsuleCardActions">
                    <button
                      className="capsulePrimaryAction"
                      onClick={() => onRestore(capsule)}
                    >
                      <ArrowDownToLine size={16} /> Открыть копию
                    </button>
                    <button onClick={() => onRename(capsule)}>Изменить</button>
                    <button onClick={() => onExport(capsule)}>
                      <ArrowUpRight size={16} /> Экспорт
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="capsuleWorkspaceEmpty">
            <span>{query ? <Search size={26} /> : <Layers3 size={27} />}</span>
            <h3>{query ? "Ничего не найдено" : "Здесь пока пусто"}</h3>
            <p>
              {query
                ? "Попробуйте изменить запрос."
                : "Создайте первую Capsule, чтобы сохранить текущее состояние проекта и вернуться к нему в любой момент."}
            </p>
            {!query && (
              <button className="capsulePrimaryAction" onClick={onSave}>
                <Plus size={17} /> Сохранить первую Capsule
              </button>
            )}
          </div>
        )}

        <p className="capsuleWorkspacePrivacy">
          <ShieldCheck size={15} /> Capsule хранится локально. При сохранении
          можно просмотреть и выбрать данные перед созданием снимка.
        </p>
      </div>
    </section>
  );
}
