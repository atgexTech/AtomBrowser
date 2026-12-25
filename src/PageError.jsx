import React from "react";
import { AlertTriangle, ArrowLeft, RefreshCw, ShieldAlert } from "lucide-react";

export function PageError({ tab, settings, act, navigate }) {
  const cert = tab.certificate;
  let url;
  try {
    url = new URL(tab.url);
  } catch {}
  const http =
    url?.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !settings.httpsOnly &&
    (cert || /ERR_(SSL|CONNECTION_REFUSED|CERT)/.test(tab.error))
      ? new URL(url.href)
      : null;
  if (http) http.protocol = "http:";
  return (
    <section className="pageError">
      <div className="pageErrorIcon">
        {cert ? <ShieldAlert size={30} /> : <AlertTriangle size={30} />}
      </div>
      <h1>
        {cert
          ? "Не удалось проверить сертификат"
          : "Не удалось открыть страницу"}
      </h1>
      <p>
        {cert
          ? "Соединение с " +
            (url?.hostname || "сайтом") +
            " не подтверждено доверенным центром сертификации. Данные могут быть перехвачены."
          : "Проверьте адрес и соединение. Сервер мог быть недоступен."}
      </p>
      <code>{tab.error}</code>
      {http && (
        <p>
          Если сервер работает только по HTTP, можно открыть его без шифрования.
          Передавать пароли и другие секреты небезопасно.
        </p>
      )}
      <div className="pageErrorActions">
        <button onClick={() => act("back")}>
          <ArrowLeft size={16} /> Назад
        </button>
        <button onClick={() => act("reload")}>
          <RefreshCw size={16} /> Повторить
        </button>
        {cert?.canContinue && (
          <button onClick={() => act("certificateContinue", { id: tab.id })}>
            Временно продолжить на этот сайт
          </button>
        )}
        {http && (
          <button onClick={() => navigate(http.href)}>Открыть по HTTP</button>
        )}
      </div>
    </section>
  );
}
