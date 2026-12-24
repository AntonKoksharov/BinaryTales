const rubWhole = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 0
});
const rubCents = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', minimumFractionDigits: 2, maximumFractionDigits: 2
});
const percent = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });
const numericDate = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const longDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const monthName = new Intl.DateTimeFormat('ru-RU', { month: 'long' });

// Суммы с бэкенда приходят строками ("1250.50")
// Копейки показываем, когда они есть: 5 000 ₽ и 1 320,50 ₽
export const money = (value) => {
  const amount = Number(value) || 0;
  return Math.round(amount * 100) % 100 === 0 ? rubWhole.format(amount) : rubCents.format(amount);
};
export const percentText = (value) => `${percent.format(Number(value) || 0)}%`;
export const compactNumber = (value) => compact.format(Number(value) || 0);

// "2026-11-05" -> локальная дата без сдвига часовых поясов
function parseIsoDate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export const formatDate = (iso) => numericDate.format(parseIsoDate(iso));
export const formatLongDay = (iso) => longDay.format(parseIsoDate(iso));

export function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// "2026-11" -> "Ноябрь 2026"
export function monthLabel(month) {
  const [year, number] = month.split('-').map(Number);
  const name = monthName.format(new Date(year, number - 1, 1));
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
}
