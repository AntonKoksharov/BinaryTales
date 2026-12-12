import { icon } from './icons.js';
import { el } from './dom.js';

// Пока уведомлений нет на бэкенде — демонстрационные данные. Когда появится API,
// достаточно передать список в setNotifications().
let notifications = [
  { id: 1, type: 'achievement', title: 'Новое достижение!', text: 'Суперэконом: вы сэкономили более 10 000 ₽ за месяц', time: '2 часа назад', read: false },
  { id: 2, type: 'transaction', title: 'Входящая транзакция', text: 'Зарплата: +65 000 ₽', time: 'Вчера, 10:24', read: false },
  { id: 3, type: 'limit', title: 'Лимит почти исчерпан', text: 'Кафе и рестораны: потрачено 90% месячного лимита', time: '2 дня назад', read: true },
  { id: 4, type: 'report', title: 'Еженедельный отчёт', text: 'Отчёт за прошедшую неделю готов к просмотру', time: '3 дня назад', read: true }
];

const TYPE_ICONS = {
  achievement: 'award',
  transaction: 'arrow-down-left',
  limit: 'alert-triangle',
  report: 'file-text'
};

let filter = 'all';
let button;
let panel;
let dot;
let list;
let tabs;

export function setNotifications(items) {
  notifications = items;
  render();
}

function item(notification) {
  const row = el('li', `notif-item${notification.read ? '' : ' unread'}`);
  const badge = el('span', `notif-icon ${notification.type}`);
  const body = el('span', 'notif-body');
  badge.append(icon(TYPE_ICONS[notification.type] || 'bell', 18));
  body.append(
    el('strong', 'notif-title', notification.title),
    el('span', 'notif-text', notification.text),
    el('small', 'notif-time', notification.time)
  );
  row.append(badge, body);
  if (!notification.read) row.append(el('span', 'notif-unread-dot'));
  row.addEventListener('click', () => {
    notification.read = true;
    render();
  });
  return row;
}

function render() {
  const unread = notifications.filter(n => !n.read);
  dot.hidden = unread.length === 0;
  button.setAttribute('aria-label', unread.length ? `Уведомления: непрочитанных ${unread.length}` : 'Уведомления');

  for (const tab of tabs.querySelectorAll('[data-filter]')) {
    tab.classList.toggle('active', tab.dataset.filter === filter);
  }

  const visible = filter === 'unread' ? unread : notifications;
  list.replaceChildren(...visible.map(item));
  if (visible.length === 0) {
    list.append(el('li', 'notif-empty', filter === 'unread' ? 'Непрочитанных уведомлений нет.' : 'Уведомлений пока нет.'));
  }
}

function setOpen(open) {
  panel.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
}

export function initNotifications() {
  button = document.getElementById('btn-notifications');
  panel = document.getElementById('notifications-panel');
  dot = document.getElementById('notif-dot');
  if (!button || !panel) return;

  const header = el('div', 'notif-header');
  const markAll = el('button', 'notif-link', 'Прочитать все');
  markAll.type = 'button';
  header.append(el('h3', 'notif-heading', 'Уведомления'), markAll);

  tabs = el('div', 'notif-tabs');
  for (const [key, label] of [['all', 'Все'], ['unread', 'Непрочитанные']]) {
    const tab = el('button', 'notif-tab', label);
    tab.type = 'button';
    tab.dataset.filter = key;
    tab.addEventListener('click', () => {
      filter = key;
      render();
    });
    tabs.append(tab);
  }

  list = el('ul', 'notif-list');
  panel.replaceChildren(header, tabs, list);

  markAll.addEventListener('click', () => {
    notifications.forEach(n => { n.read = true; });
    render();
  });
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(panel.hidden);
  });
  document.addEventListener('click', (event) => {
    if (!panel.hidden && !panel.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) {
      setOpen(false);
      button.focus();
    }
  });
  render();
}
