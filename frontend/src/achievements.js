import { loadAchievements } from './api.js';
import { refreshNotifications } from './notifications.js';
import { icon, iconMarkup, hasIcon } from './icons.js';
import { el } from './dom.js';
import { takePending } from './navigation.js';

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

const number = (value) => Number(value).toLocaleString('ru-RU');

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
      <svg x="20" y="15" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconMarkup(hasIcon(iconName) ? iconName : 'award')}</svg>
    </svg>`;
  return wrapper;
}

function gauge(level, score, max) {
  const radius = 45;
  const circumference = 2 * Math.PI * radius;
  const span = 240; // дуга в градусах
  const startAngle = 150;
  const progress = max > 0 ? Math.min(1, Math.max(0, score / max)) : 0;
  const arc = (span / 360) * circumference;
  const endAngle = ((startAngle + span * progress) * Math.PI) / 180;
  const dotX = 55 + radius * Math.cos(endAngle);
  const dotY = 55 + radius * Math.sin(endAngle);

  const wrapper = el('div', 'gauge');
  wrapper.innerHTML = `
    <svg viewBox="0 0 110 110" width="130" height="130" role="img" aria-label="Уровень ${level}: ${score} из ${max}">
      <circle cx="55" cy="55" r="${radius}" fill="none" stroke="#E5E7EB" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${arc} ${circumference}" transform="rotate(${startAngle} 55 55)"/>
      <circle cx="55" cy="55" r="${radius}" fill="none" stroke="#005BFF" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${arc * progress} ${circumference}" transform="rotate(${startAngle} 55 55)"/>
      <circle cx="${dotX}" cy="${dotY}" r="5.5" fill="#005BFF" stroke="#FFFFFF" stroke-width="2"/>
    </svg>
    <div class="gauge-text"><strong>Уровень ${level}</strong><span>${score}/${max}</span></div>`;
  return wrapper;
}

function card(item) {
  const node = el('article', `ach-card ${item.state}`);
  node.dataset.id = item.id;
  const body = el('div', 'ach-body');
  body.append(el('strong', 'ach-title', item.title), el('p', 'ach-text', item.description));

  const total = Number(item.total) || 0;
  const done = Number(item.done) || 0;
  if (item.state === 'received') {
    body.append(el('small', 'ach-status', 'Получено · 100%'), progressBar(100));
  } else if (item.state === 'active') {
    body.append(
      el('small', 'ach-status', `В процессе · ${number(done)} / ${number(total)}`),
      progressBar(total > 0 ? (done / total) * 100 : 0)
    );
  } else {
    body.append(el('small', 'ach-status', 'Заблокировано'));
  }
  if (item.xp) body.append(el('small', 'ach-xp', `+${number(item.xp)} XP`));

  node.append(medal(item.medal, item.icon), body);
  if (item.state === 'locked') {
    const lock = el('span', 'ach-lock');
    lock.append(icon('lock', 14));
    node.append(lock);
  }
  return node;
}

function progressBar(percent) {
  const track = el('div', 'ach-track');
  const bar = el('div', 'ach-bar');
  bar.style.width = `${Math.min(100, Math.max(0, percent))}%`;
  track.append(bar);
  return track;
}

function healthCard(data) {
  const { level, score, max, xp_to_next_level: xpLeft } = data;
  const health = el('section', 'card health-card');
  const left = el('div', 'health-left');
  left.append(el('h3', 'section-title', 'Финансовое здоровье'), gauge(level, score, max));

  const next = el('div', 'health-next');
  const track = el('div', 'health-track');
  const bar = el('div', 'health-bar');
  bar.style.width = `${max > 0 ? Math.min(100, (score / max) * 100) : 0}%`;
  track.append(bar);
  next.append(
    el('h4', '', 'До следующего уровня'),
    el('p', 'health-xp', `${number(xpLeft)} опыта до Уровня ${level + 1}`),
    track,
    el('small', '', 'Вы зарабатываете очки (XP), откладывая деньги и соблюдая бюджет')
  );
  health.append(left, next);
  return health;
}

export function showAchievements(container) {
  const page = el('div', 'achievements-page');
  const tabs = el('div', 'tabs');
  tabs.setAttribute('role', 'tablist');
  const status = el('p', 'page-status');
  status.setAttribute('role', 'status');
  const healthSlot = el('div', 'health-slot');
  const grid = el('div', 'ach-grid');
  let active = 'all';
  let items = [];
  const focus = takePending('achievements'); // id награды из уведомления

  function setStatus(text, error = false) {
    status.textContent = text;
    status.dataset.error = String(error);
  }

  function renderGrid() {
    for (const tab of tabs.children) {
      const selected = tab.dataset.tab === active;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
    }
    const visible = items.filter(item => active === 'all' || item.state === active);
    grid.replaceChildren(...visible.map(card));
    if (items.length && visible.length === 0) setStatus('В этом разделе пока ничего нет.');
    else if (items.length) setStatus('');
  }

  for (const [key, label] of TABS) {
    const tab = el('button', 'tab', label);
    tab.type = 'button';
    tab.dataset.tab = key;
    tab.setAttribute('role', 'tab');
    tab.addEventListener('click', () => {
      active = key;
      renderGrid();
    });
    tabs.append(tab);
  }

  async function load() {
    setStatus('Загрузка достижений…');
    try {
      const data = await loadAchievements();
      items = data.achievements || [];
      healthSlot.replaceChildren(healthCard(data));
      renderGrid();
      if (!items.length) setStatus('Достижений пока нет.');
      if (focus?.id != null) {
        const card = grid.querySelector(`[data-id="${focus.id}"]`);
        if (card) {
          card.classList.add('is-highlighted');
          card.scrollIntoView({ block: 'center', behavior: 'smooth' });
          setTimeout(() => card.classList.remove('is-highlighted'), 5000);
        }
      }
      refreshNotifications(); // за новое достижение приходит уведомление
    } catch (error) {
      setStatus(error.message, true);
      const retry = el('button', 'card-retry', 'Повторить');
      retry.type = 'button';
      retry.addEventListener('click', load);
      status.append(' ', retry);
    }
  }

  page.append(tabs, healthSlot, status, grid);
  container.replaceChildren(page);
  load();
}
