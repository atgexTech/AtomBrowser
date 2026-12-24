import React, { useState } from "react";

const labels = {
  open_url: "Открыть URL",
  search: "Открыть поиск",
  list_tabs: "Список вкладок",
  read_page: "Прочитать активную страницу",
  create_note: "Сохранить заметку",
  format_json: "Форматировать JSON",
};

export function AgentWorkspace({ workspace, act, error, privateTab }) {
  const [goal, G] = useState(""),
    [planning, P] = useState(false);
  const agent = workspace.agent;
  const next = agent?.steps.find((step) => step.status === "pending");
  async function plan() {
    if (!goal.trim()) return;
    P(true);
    try {
      await act("agentPlanAI", { goal });
    } finally {
      P(false);
    }
  }
  return (
    <div className="mode agentWorkspace">
      <h3>AI-агент</h3>
      <p>
        Опишите задачу. План будет создан настроенной моделью. Каждый шаг
        выполняется после подтверждения.
      </p>
      <textarea
        value={goal}
        onChange={(e) => G(e.target.value)}
        placeholder="Например, открой документацию и сохрани заметку"
        disabled={privateTab}
      />
      <button disabled={privateTab || planning || !goal.trim()} onClick={plan}>
        Создать план с AI
      </button>
      {planning && (
        <button onClick={() => act("agentStop")}>Отменить запрос</button>
      )}
      {error && <p className="error">{error}</p>}
      {agent && (
        <>
          <h4>План и журнал</h4>
          <small>
            {agent.goal || "Ручной план"} ·{" "}
            {
              {
                ready: "готов",
                running: "выполняется",
                completed: "завершён",
                stopped: "остановлен",
              }[agent.status]
            }
          </small>
          {agent.steps.map((step, i) => (
            <div className="bubble agentStep" key={i}>
              <strong>
                {i + 1}. {labels[step.tool] || "Открыть URL"}
              </strong>
              <small>
                {step.status === "done" || step.status === "opened"
                  ? "Выполнено"
                  : step.status === "failed"
                    ? "Ошибка"
                    : step.status === "running"
                      ? "Выполняется"
                      : "Ожидает"}
              </small>
              {Object.values(step.args || { url: step.url })
                .filter(Boolean)
                .map((value, j) => (
                  <pre key={j}>{value}</pre>
                ))}
              {step.tool === "read_page" && step.status === "pending" && (
                <small>
                  Будет прочитана активная вкладка ·{" "}
                  {workspace.tabs.find((t) => t.id === workspace.active)?.title}
                </small>
              )}
              {step.result && (
                <details>
                  <summary>Результат</summary>
                  <pre>{step.result}</pre>
                </details>
              )}
            </div>
          ))}
          {agent.status === "ready" && next && (
            <button onClick={() => act("agentStep")}>
              Подтвердить следующий шаг
            </button>
          )}
          {["ready", "running"].includes(agent.status) && (
            <button onClick={() => act("agentStop")}>Остановить план</button>
          )}
        </>
      )}
      <details>
        <summary>План переходов вручную</summary>
        <ManualPlan act={act} />
      </details>
    </div>
  );
}

function ManualPlan({ act }) {
  const [urls, U] = useState("");
  return (
    <>
      <textarea
        value={urls}
        onChange={(e) => U(e.target.value)}
        placeholder="По одному HTTP(S) URL на строку"
      />
      <button
        onClick={() =>
          act("agentPlan", {
            urls: urls
              .split("\n")
              .map((x) => x.trim())
              .filter(Boolean),
          })
        }
      >
        Создать план
      </button>
    </>
  );
}
