import React, { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Download,
  Globe,
  Layers3,
  PanelsTopLeft,
  Puzzle,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";

const GUIDE_STEPS = [
  {
    eyebrow: "ШАГ 1 · ПОИСК",
    title: "Начинайте с новой вкладки",
    body: "Откройте новую вкладку, чтобы искать в интернете или сразу перейти на сайт. Поисковую систему можно выбрать в настройках браузера.",
    Icon: Search,
    previewLabel: "Поиск в интернете",
    preview: "Введите запрос или адрес сайта…",
    details: [
      "Ctrl + L переводит курсор в адресную строку.",
      "Ctrl + T открывает новую вкладку.",
    ],
  },
  {
    eyebrow: "ШАГ 2 · НАВИГАЦИЯ",
    title: "Вкладки и адресная строка",
    body: "Открывайте несколько страниц одновременно, перетаскивайте вкладки и возвращайтесь назад или вперёд. Значок замка показывает сведения о соединении.",
    Icon: Globe,
    previewLabel: "Адрес сайта",
    preview: "https://example.com",
    details: [
      "Закрепите важную вкладку через контекстное меню.",
      "Колёсико мыши по вкладке закрывает её.",
    ],
  },
  {
    eyebrow: "ШАГ 3 · ПРОЕКТЫ",
    title: "Разложите работу по пространствам",
    body: "Создайте отдельное пространство для проекта. У каждого будут свои вкладки, заметки, закладки и ярлыки на часто используемые сайты.",
    Icon: PanelsTopLeft,
    previewLabel: "Проекты",
    preview: "Работа   Учёба   Личное",
    details: [
      "Левая панель сворачивается или становится компактной.",
      "Ярлыки на сервисы настраиваются отдельно для пространства.",
    ],
  },
  {
    eyebrow: "ШАГ 4 · CAPSULE",
    title: "Сохраните состояние проекта",
    body: "Capsule сохраняет выбранные вкладки, заметки, задачи и материалы Lens в локальный снимок. Позже вы сможете открыть его в отдельной копии пространства или экспортировать.",
    Icon: Layers3,
    previewLabel: "Capsule · исследование",
    preview: "8 вкладок · 3 заметки · 2 задачи",
    details: [
      "Перед сохранением вы увидите состав снимка и исключённые данные.",
      "Cookies, пароли и приватные вкладки в Capsule не входят.",
    ],
  },
  {
    eyebrow: "ШАГ 5 · AI WORKSPACE",
    title: "Работайте с AI в одном месте",
    body: "AI Workspace помогает суммировать страницы, объяснять код и разбирать ошибки. Для текущей страницы контекст передаётся только при включённом разрешении в настройках приватности.",
    Icon: Sparkles,
    previewLabel: "AI Workspace",
    preview: "Суммировать страницу · Объяснить код",
    details: [
      "В AI можно выбрать режим ответа и подключить свои материалы.",
      "В приватных вкладках AI недоступен.",
    ],
  },
  {
    eyebrow: "ШАГ 6 · ИССЛЕДОВАНИЯ",
    title: "Соберите исследование по теме",
    body: "Откройте «Исследования» слева. Поиск по интернету и источникам проекта находится вместе, а заметки и данные — в отдельных разделах.",
    Icon: Search,
    previewLabel: "Исследования",
    preview: "Поиск · AI · Данные · Заметки",
    details: [
      "Импортируйте документы или сохраните открытую страницу как источник.",
      "В «Данные» переключайтесь между таблицами Lens и графиками.",
      "AI отвечает по источникам, заметкам и таблицам; страницу учитывает при включённом контексте.",
    ],
  },
  {
    eyebrow: "ШАГ 7 · ИНСТРУМЕНТЫ",
    title: "Настройте браузер под себя",
    body: "История, загрузки, закладки, расширения и параметры внешнего вида доступны с левой панели и в настройках. Разрешения сайтов можно менять отдельно для каждого домена.",
    Icon: Puzzle,
    previewLabel: "Инструменты браузера",
    preview: "Загрузки   Расширения   Настройки",
    details: [
      "Расширения устанавливаются из Chrome Web Store или из файла.",
      "Полосы прокрутки подстраиваются под тему браузера.",
      "Готово: выберите, с чего начать — с чистого пространства, демо или импорта.",
    ],
  },
];

export function Onboarding({ metricsEnabled, onComplete, onDemo, onImport }) {
  const [metrics, setMetrics] = useState(metricsEnabled === true);
  const [step, setStep] = useState(0);
  const current = GUIDE_STEPS[step];
  const Icon = current.Icon;
  const last = step === GUIDE_STEPS.length - 1;

  return (
    <div className="onboardingBackdrop">
      <section
        className="onboardingCard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
      >
        <button
          className="onboardingDismiss"
          onClick={() => onComplete(metrics)}
          title="Пропустить гид"
          aria-label="Пропустить гид"
        >
          <X size={19} />
        </button>
        <div className="onboardingBrand">
          <img src="atom-logo.png" alt="" />
          <span>Atgex · Atom Browser</span>
          <span className="onboardingGuideLabel">ГИД ПО БРАУЗЕРУ</span>
        </div>

        <div className="onboardingStepHeader">
          <span className="onboardingStepIcon">
            <Icon size={25} />
          </span>
          <div>
            <small>{current.eyebrow}</small>
            <h1 id="onboarding-title">{current.title}</h1>
          </div>
        </div>
        <p className="onboardingDescription">{current.body}</p>

        <div className="onboardingPopup" aria-label="Пример элемента браузера">
          <div className="onboardingPopupTop">
            <span />
            <span />
            <span />
            <small>ПОДСКАЗКА</small>
          </div>
          <div className="onboardingPopupBody">
            <span className="onboardingPopupGlyph">
              <Icon size={18} />
            </span>
            <div>
              <b>{current.previewLabel}</b>
              <span>{current.preview}</span>
            </div>
          </div>
        </div>

        <ul className="onboardingDetails">
          {current.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>

        <div
          className="onboardingProgress"
          aria-label={`Шаг ${step + 1} из ${GUIDE_STEPS.length}`}
        >
          <div className="onboardingDots">
            {GUIDE_STEPS.map((item, index) => (
              <button
                key={item.eyebrow}
                className={
                  index === step ? "current" : index < step ? "done" : ""
                }
                onClick={() => setStep(index)}
                aria-label={`Перейти к шагу ${index + 1}: ${item.title}`}
              />
            ))}
          </div>
          <span>
            {step + 1} / {GUIDE_STEPS.length}
          </span>
        </div>

        {last && (
          <>
            <label className="onboardingMetrics">
              <input
                type="checkbox"
                checked={metrics}
                onChange={(event) => setMetrics(event.target.checked)}
              />
              <span>
                <b>Разрешить локальные метрики</b>
                <small>
                  Счётчики действий и длительности остаются на устройстве.
                  Сайты, названия и содержимое не записываются; данные не
                  отправляются Atgex. Настройку можно изменить или очистить
                  позже.
                </small>
              </span>
            </label>
            <small className="onboardingPrivacy">
              <ShieldCheck size={15} /> Импортированные сайты не откроются, пока
              вы сами не выберете вкладку.
            </small>
          </>
        )}

        <div className="onboardingActions">
          <button
            className="onboardingBack"
            disabled={step === 0}
            onClick={() => setStep((value) => Math.max(0, value - 1))}
          >
            <ArrowLeft size={16} /> Назад
          </button>
          {!last ? (
            <button
              className="onboardingPrimary onboardingNext"
              onClick={() =>
                setStep((value) => Math.min(GUIDE_STEPS.length - 1, value + 1))
              }
            >
              Далее <ArrowRight size={17} />
            </button>
          ) : (
            <>
              <button
                className="onboardingPrimary"
                onClick={() => onComplete(metrics)}
              >
                Начать работу <ArrowRight size={17} />
              </button>
              <button onClick={() => onDemo(metrics)}>
                <BookOpen size={17} /> Открыть демо Capsule
              </button>
              <button onClick={() => onImport(metrics)}>
                <Download size={17} /> Импортировать проект
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
