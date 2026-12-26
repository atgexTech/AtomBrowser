import React, { useState } from "react";
import { ArrowRight, BookOpen, Download, ShieldCheck } from "lucide-react";

export function Onboarding({ metricsEnabled, onComplete, onDemo, onImport }) {
  const [metrics, setMetrics] = useState(metricsEnabled === true);
  return (
    <div className="onboardingBackdrop">
      <section
        className="onboardingCard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
      >
        <div className="onboardingBrand">
          <img src="atom-logo.png" alt="" />
          <span>Atgex · Atom Browser</span>
        </div>
        <h1 id="onboarding-title">Работайте над проектами без входа</h1>
        <p>
          Данные проекта остаются на устройстве. Откройте сайты сами, сохраните
          выбранные факты в Lens и соберите их в Capsule.
        </p>
        <ol className="onboardingSteps">
          <li>
            <span>1</span> Создайте проект и добавьте нужные сайты
          </li>
          <li>
            <span>2</span> Сохраните факты, заметки и следующие задачи
          </li>
          <li>
            <span>3</span> Вернитесь к проекту или экспортируйте его
          </li>
        </ol>
        <label className="onboardingMetrics">
          <input
            type="checkbox"
            checked={metrics}
            onChange={(event) => setMetrics(event.target.checked)}
          />
          <span>
            <b>Разрешить локальные метрики</b>
            <small>
              Счётчики действий и длительности останутся на этом устройстве.
              Сайты, названия и содержимое не записываются; ничего не
              отправляется Atgex. Вы сможете отключить или очистить метрики в
              настройках.
            </small>
          </span>
        </label>
        <div className="onboardingActions">
          <button
            className="onboardingPrimary"
            onClick={() => onComplete(metrics)}
          >
            Начать без входа <ArrowRight size={17} />
          </button>
          <button onClick={() => onDemo(metrics)}>
            <BookOpen size={17} /> Открыть локальную демо-капсулу
          </button>
          <button onClick={() => onImport(metrics)}>
            <Download size={17} /> Импортировать проект
          </button>
        </div>
        <small className="onboardingPrivacy">
          <ShieldCheck size={15} /> Импортированные сайты не откроются, пока вы
          сами не выберете вкладку.
        </small>
      </section>
    </div>
  );
}
