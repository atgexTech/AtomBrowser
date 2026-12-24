import React from "react";

const presets = [
  ["Atom", "#2acbea", "#19222e", "aurora"],
  ["Океан", "#45a9ff", "#15283a", "glow"],
  ["Сирень", "#b59aff", "#29223b", "aurora"],
  ["Янтарь", "#ffb65c", "#30251e", "glow"],
  ["Графит", "#b4c1ce", "#22262c", "solid"],
];
export function AppearanceDesigner({ settings: s, act }) {
  const set = (key, value) => act("settings", { [key]: value });
  return (
    <section className="appearanceDesigner">
      <h4>Цветовые профили</h4>
      <div className="themePresets">
        {presets.map(([name, accentColor, surfaceColor, wallpaper]) => (
          <button
            key={name}
            className={
              s.accentColor === accentColor && s.surfaceColor === surfaceColor
                ? "selected"
                : ""
            }
            onClick={() =>
              act("settings", { accentColor, surfaceColor, wallpaper })
            }
          >
            <i
              style={{
                background: `linear-gradient(135deg, ${surfaceColor} 50%, ${accentColor} 50%)`,
              }}
            />
            {name}
          </button>
        ))}
      </div>
      <div
        className="themePreview"
        style={{
          "--preview-accent": s.accentColor,
          "--preview-surface": s.surfaceColor,
        }}
      >
        <div>
          <i />
          <i />
          <i />
        </div>
        <section>
          <b>
            <img className="previewLogo" src="atom-logo.png" alt="" /> Atom
            Browser
          </b>
          <span>Предпросмотр оформления</span>
        </section>
      </div>
      <label className="settingField">
        Акцентный цвет
        <input
          type="color"
          value={s.accentColor}
          onChange={(e) => set("accentColor", e.target.value)}
        />
      </label>
      <label className="settingField">
        Цвет панелей
        <input
          type="color"
          value={s.surfaceColor}
          onChange={(e) => set("surfaceColor", e.target.value)}
        />
      </label>
      <label className="settingField">
        Фон новой вкладки
        <select
          value={s.wallpaper}
          onChange={(e) => set("wallpaper", e.target.value)}
        >
          <option value="aurora">Плавный градиент</option>
          <option value="solid">Однотонный</option>
          <option value="grid">Сетка</option>
          <option value="glow">Свечение</option>
        </select>
      </label>
      <label className="settingField">
        Плотность интерфейса
        <select
          value={s.density}
          onChange={(e) => set("density", e.target.value)}
        >
          <option value="compact">Компактная</option>
          <option value="comfortable">Обычная</option>
          <option value="spacious">Свободная</option>
        </select>
      </label>
      <label className="settingField">
        Скругление · {s.cornerRadius} px
        <input
          type="range"
          min="0"
          max="20"
          value={s.cornerRadius}
          onChange={(e) => set("cornerRadius", Number(e.target.value))}
        />
      </label>
      <label className="settingField">
        Размер текста · {Math.round(s.fontScale * 100)}%
        <input
          type="range"
          min="0.9"
          max="1.3"
          step="0.1"
          value={s.fontScale}
          onChange={(e) => set("fontScale", Number(e.target.value))}
        />
      </label>
      <div className="settingActions">
        <button onClick={() => act("themeExport")}>Экспорт темы</button>
        <button onClick={() => act("themeImport")}>Импорт темы</button>
        <button
          onClick={() =>
            act("settings", {
              accentColor: "#2acbea",
              surfaceColor: "#19222e",
              wallpaper: "aurora",
              density: "comfortable",
              cornerRadius: 10,
              fontScale: 1,
            })
          }
        >
          Сбросить
        </button>
      </div>
    </section>
  );
}
