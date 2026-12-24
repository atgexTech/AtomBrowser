const { normalize, engines } = require("./core.cjs");
const { originOf } = require("./favicon.cjs");

const tools = {
  open_url: {
    description: "Открыть URL в новой вкладке",
    args: { url: "HTTP(S) URL" },
  },
  search: {
    description: "Открыть результаты поиска",
    args: { query: "Поисковый запрос" },
  },
  list_tabs: {
    description: "Получить список обычных вкладок пространства",
    args: {},
  },
  read_page: {
    description: "Прочитать текст активной страницы в локальный журнал",
    args: {},
  },
  create_note: {
    description: "Добавить текст в заметки пространства",
    args: { text: "Текст заметки" },
  },
  format_json: {
    description: "Проверить и отформатировать JSON",
    args: { text: "JSON" },
  },
};

function validateStep(step) {
  if (!step || !Object.hasOwn(tools, step.tool))
    throw Error("Неизвестный инструмент");
  const tool = step.tool,
    args = {};
  for (const key of Object.keys(tools[tool].args)) {
    if (typeof step.args?.[key] !== "string" || !step.args[key].trim())
      throw Error("Не заполнено поле " + key);
    args[key] = step.args[key].slice(0, key === "text" ? 16000 : 2000);
  }
  if (tool === "open_url") {
    if (!originOf(args.url)) throw Error("Нужен HTTP(S) URL");
    args.url = normalize(args.url);
  }
  if (tool === "format_json") JSON.parse(args.text);
  return { tool, args, status: "pending" };
}

function parsePlan(content) {
  const text = String(content || "").trim();
  const start = text.indexOf("{"),
    end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw Error("Модель не вернула JSON-план");
  const plan = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(plan.steps) || !plan.steps.length || plan.steps.length > 8)
    throw Error("План должен содержать от 1 до 8 шагов");
  return plan.steps.map(validateStep);
}

module.exports = { tools, validateStep, parsePlan };
