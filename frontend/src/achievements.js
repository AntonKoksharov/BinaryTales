import { icon, iconMarkup } from './icons.js';
import { el } from './dom.js';

// Пока на бэкенде нет достижений — демонстрационные данные из макета.
const LEVEL = { number: 4, score: 85, max: 100, xpLeft: 1250 };

const ACHIEVEMENTS = [
  { title: 'Первая копилка', text: 'Создана первая финансовая цель', state: 'received', medal: 'bronze', icon: 'target' },
  { title: 'Дисциплина', text: 'Соблюдали бюджет 30 дней подряд', state: 'received', medal: 'blue', icon: 'calendar' },
  { title: 'Мудрый инвестор', text: 'Прочитано 5 статей в базе знаний', state: 'active', medal: 'silver', icon: 'book-open', done: 3, total: 5 },
  { title: 'Импортёр', text: 'Импортирована первая банковская выписка', state: 'received', medal: 'silver', icon: 'check' },
  { title: 'Суперэконом', text: 'Сэкономлено более 10 000 ₽ за месяц', state: 'received', medal: 'gold', icon: 'dollar-sign' },
  { title: 'Миллионер', text: 'Накопите первые 1 000 000 ₽', state: 'locked', medal: 'silver', icon: 'dollar-sign' },
  { title: 'Отказ от лишнего', text: 'Неделя без трат в категории «Кафе»', state: 'locked', medal: 'silver', icon: 'ban', done: 3, total: 5 },
  { title: 'Планировщик', text: 'Установите лимиты на все категории', state: 'locked', medal: 'silver', icon: 'sliders' },
  { title: 'Безупречный месяц', text: 'Ни одного превышения бюджета', state: 'locked', medal: 'silver', icon: 'shield' }
];

const TABS = [
  ['all', 'Все'],
  ['active', 'Активные'],
  ['received', 'Полученные'],
  ['locked', 'Заблокированные']
];

const MEDAL_COLORS = {
  bronze: ['#F6C9A0', '#C9803F'],
  blue: ['#8DB5FF', '#2F63D6'],
  silver: ['#EEF0F3', '#9AA3AF'],
  gold: ['#FFE48A', '#E3A600']
};

let medalCounter = 0;

// Медаль рисуем в SVG: кружок с градиентом, ленточки и иконка внутри
function medal(kind, iconName) {
  const [light, dark] = MEDAL_COLORS[kind] || MEDAL_COLORS.silver;
  const id = `medal-${medalCounter++}`;
  const wrapper = el('span', 'medal');
  wrapper.innerHTML = `
    <svg viewBox="0 0 64 72" width="56" height="63" aria-hidden="true">
      <defs>
        <linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/>
        </linearGradient>
      </defs>
      <path d="M19 40 L11 68 L23 62 L29 70 L36 44Z" fill="#6B8FDB"/>
      <path d="M45 40 L53 68 L41 62 L35 70 L28 44Z" fill="#4C74CC"/>
      <circle cx="32" cy="27" r="23" fill="url(#${id})"/>
      <circle cx="32" cy="27" r="17" fill="none" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="2"/>
      <svg x="20" y="15" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconMarkup(iconName)}</svg>
    </svg>`;
  return wrapper;
}

function gauge() {
  const radius = 45;
  const circumference = 2 * Math.PI * radius;
  const span = 240; // дуга в градусах
  const startAngle = 150;
  const progress = LEVEL.score / LEVEL.max;
  const arc = (span / 360) * circumference;
  const endAngle = ((startAngle + span * progress) * Math.PI) / 180;
  const dotX = 55 + radius * Math.cos(endAngle);
  const dotY = 55 + radius * Math.sin(endAngle);

  const wrapper = el('div', 'gauge');
  wrapper.innerHTML = `
    <svg viewBox="0 0 110 110" width="130" height="130" role="img" aria-label="Уровень ${LEVEL.number}: ${LEVEL.score} из ${LEVEL.max}">
      <circle cx="55" cy="55" r="${radius}" fill="none" stroke="#E5E7EB" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${arc} ${circumference}" transform="rotate(${startAngle} 55 55)"/>
      <circle cx="55" cy="55" r="${radius}" fill="none" stroke="#005BFF" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${arc * progress} ${circumference}" transform="rotate(${startAngle} 55 55)"/>
      <circle cx="${dotX}" cy="${dotY}" r="5.5" fill="#005BFF" stroke="#FFFFFF" stroke-width="2"/>
    </svg>
    <div class="gauge-text"><strong>Уровень ${LEVEL.number}</strong><span>${LEVEL.score}/${LEVEL.max}</span></div>`;
  return wrapper;
}

function card(item) {
  const node = el('article', `ach-card ${item.state}`);
  const body = el('div', 'ach-body');
  const hasProgress = item.total !== undefined;

  let footText = '';
  let percent = 0;
  if (item.state === 'received') {
    footText = '100% Получено';
    percent = 100;
  } else if (hasProgress) {
    footText = `${item.done}/${item.total} выполненных задач`;
    percent = (item.done / item.total) * 100;
  }

  body.append(el('strong', 'ach-title', item.title), el('p', 'ach-text', item.text));
  if (footText) {
    const track = el('div', 'ach-track');
    const bar = el('div', 'ach-bar');
    bar.style.width = `${percent}%`;
    track.append(bar);
    body.append(el('small', 'ach-foot', footText), track);
  }

  node.append(medal(item.medal, item.icon), body);
  if (item.state === 'locked') {
    const lock = el('span', 'ach-lock');
    lock.append(icon('lock', 14));
    node.append(lock);
  }
  return node;
}

export function showAchievements(container) {
  const page = el('div', 'achievements-page');

  const tabs = el('div', 'tabs');
  tabs.setAttribute('role', 'tablist');
  const grid = el('div', 'ach-grid');
  let active = 'all';

  function render() {
    for (const tab of tabs.children) {
      const selected = tab.dataset.tab === active;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
    }
    const visible = ACHIEVEMENTS.filter(item => active === 'all' || item.state === active);
    grid.replaceChildren(...visible.map(card));
  }

  for (const [key, label] of TABS) {
    const tab = el('button', 'tab', label);
    tab.type = 'button';
    tab.dataset.tab = key;
    tab.setAttribute('role', 'tab');
    tab.addEventListener('click', () => {
      active = key;
      render();
    });
    tabs.append(tab);
  }

  const health = el('section', 'card health-card');
  const next = el('div', 'health-next');
  const track = el('div', 'health-track');
  const levelBar = el('div', 'health-bar');
  levelBar.style.width = `${(LEVEL.score / LEVEL.max) * 100}%`;
  track.append(levelBar);
  next.append(
    el('h4', '', 'До следующего уровня'),
    el('p', 'health-xp', `${LEVEL.xpLeft.toLocaleString('ru-RU')} опыта до Уровня ${LEVEL.number + 1}`),
    track,
    el('small', '', 'Вы зарабатываете очки (XP), откладывая деньги и соблюдая бюджет')
  );
  const left = el('div', 'health-left');
  left.append(el('h3', 'section-title', 'Финансовое здоровье'), gauge());
  health.append(left, next);

  page.append(tabs, health, grid);
  container.replaceChildren(page);
  render();
}
