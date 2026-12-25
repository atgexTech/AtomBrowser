function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return Math.round(bytes) + " Б";
  const units = ["КБ", "МБ", "ГБ", "ТБ"];
  let value = bytes / 1024,
    i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return (
    value.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " " + units[i]
  );
}
function progressPercent(received, total) {
  return Number.isFinite(received) && Number.isFinite(total) && total > 0
    ? Math.max(0, Math.min(100, Math.floor((received * 100) / total)))
    : null;
}
function downloadStatus(status) {
  return (
    {
      progress: "Загружается",
      paused: "Приостановлено",
      completed: "Завершено",
      cancelled: "Отменено",
      interrupted: "Прервано",
    }[status] || "Неизвестно"
  );
}
module.exports = { formatBytes, progressPercent, downloadStatus };
