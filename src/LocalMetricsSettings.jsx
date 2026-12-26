import React from "react";
import { BarChart3, Download, Trash2 } from "lucide-react";

const labels = {
  first_project: "Первый проект",
  first_fact: "Первый факт Lens",
  saved_capsule: "Сохранение Capsule",
  resumed_capsule: "Открытие Capsule",
  exported_capsule: "Экспорт Capsule",
  imported_capsule: "Импорт Capsule",
};

export function LocalMetricsSettings({ metrics, act }) {
  const counts = metrics?.events || {};
  return (
    <section className="localMetricsSettings">
      <p>
        Метрики выключены по умолчанию. При включении приложение хранит только
        счётчики действий и время до них в отдельном локальном файле. Содержимое
        проектов и адреса сайтов не записываются, отчёт никуда не отправляется.
      </p>
      <label className="settingToggle">
        <span>
          <b>Собирать локальные метрики</b>
          <small>Данные доступны только в этом профиле Atom.</small>
        </span>
        <input
          type="checkbox"
          checked={metrics?.enabled === true}
          onChange={(event) =>
            act("metricsToggle", { enabled: event.target.checked })
          }
        />
      </label>
      <div className="localMetricsSummary">
        <div>
          <BarChart3 size={18} />
          <b>{metrics?.totalEvents || 0}</b>
          <span>событий</span>
        </div>
        <ul>
          {Object.entries(labels).map(([name, label]) => (
            <li key={name}>
              <span>{label}</span>
              <b>{counts[name]?.count || 0}</b>
              <small>
                {counts[name]?.count
                  ? `Среднее время с включения: ${Math.round(counts[name].totalDurationMs / counts[name].count / 1000)} с`
                  : "Нет событий"}
              </small>
            </li>
          ))}
        </ul>
      </div>
      <div className="settingActions">
        <button
          disabled={!metrics?.totalEvents}
          onClick={() => act("metricsExport")}
        >
          <Download size={16} /> Экспортировать отчёт вручную
        </button>
        <button
          disabled={!metrics?.totalEvents}
          onClick={() => act("metricsClear")}
        >
          <Trash2 size={16} /> Очистить локальные метрики
        </button>
      </div>
    </section>
  );
}
