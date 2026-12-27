export const seasons = {
  spring: { name: "春日樱花", months: "3–5 月" },
  summer: { name: "夏日海湾", months: "6–8 月" },
  autumn: { name: "秋日山林", months: "9–11 月" },
  winter: { name: "冬日初雪", months: "12–2 月" },
};
export const themeKey = "tasks.season.v1";

// The calendar day is already in local time. Avoid parsing ISO dates as UTC.
export function seasonFor(day) {
  const month = Number(day.slice(5, 7));
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  if (month >= 9 && month <= 11) return "autumn";
  return "winter";
}
export function preference() {
  try {
    const saved = localStorage.getItem(themeKey);
    if (Object.hasOwn(seasons, saved)) return saved;
  } catch {}
  return "auto";
}
