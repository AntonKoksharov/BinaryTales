import { loadNotifications, markNotificationRead, markAllNotificationsRead } from './api.js';
import { icon } from './icons.js';
import { el } from './dom.js';
import { setPending, clearPending } from './navigation.js';

const TYPE_ICONS = {
  achievement: 'award',
  transaction: 'arrow-down-left',
  limit: 'alert-triangle',
  report: 'file-text'
};

const timeFormat = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });

let notifications = [];
let filter = 'all';
let statusText = '';
let statusError = false;
let loadId = 0;
let markingAll = false;
const marking = new Set();

let button;
let panel;
let dot;
let list;
let tabs;
let status;
let markAllButton;

// created_at приходит в UTC — показываем в местном времени
function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = timeFormat.format(date);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return `Сегодня, ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `Вчера, ${time}`;
  return `${dateFormat.format(date)}, ${time}`;
}

function setStatus(text, error = false) {
  statusText = text;
  statusError = error;
}

export function setNotifications(items) {
  notifications = items;
  render();
}

// При выходе из аккаунта или просроченной сессии список очищаем
export function clearNotifications() {
  loadId += 1;
  setStatus('');
  setNotifications([]);
}

export async function refreshNotifications() {
  if (!localStorage.getItem('access_token')) return;
  const id = ++loadId;
  try {
    const items = await loadNotifications();
    if (id !== loadId) return;
    setStatus('');
    setNotifications(items);
  } catch (error) {
    if (id !== loadId) return;
    setStatus(error.message, true);
    render();
  }
}

async function markRead(notification) {
  if (notification.is_read || marking.has(notification.id)) return;
  marking.add(notification.id);
  try {
    const updated = await markNotificationRead(notification.id);
    notifications = notifications.map(item => (item.id === updated.id ? updated : item));
    setStatus('');
  } catch (error) {
    // статус не меняем, пока сервер не подтвердил
    setStatus(error.message, true);
  } finally {
    marking.delete(notification.id);
    render();
  }
}

async function markAllRead() {
  if (markingAll) return;
  markingAll = true;
  render();
  try {
    await markAllNotificationsRead();
    notifications = notifications.map(item => ({ ...item, is_read: true }));
    setStatus('');
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    markingAll = false;
    render();
  }
}

// Раздел по target.page; если target нет — по типу уведомления
const TYPE_PAGES = { transaction: 'operations', limit: 'categories', achievement: 'achievements', report: 'analytics' };
const KNOWN_PAGES = new Set(['operations', 'categories', 'achievements', 'analytics']);

function openNotification(notification) {
  const target = notification.target || {};
  const page = KNOWN_PAGES.has(target.page) ? target.page : TYPE_PAGES[notification.type];
  if (page) {
    // id из target — это id операции, категории или награды, а не самого уведомления
    setPending(page, {
      id: target.id ?? null,
      dateFrom: target.date_from ?? null,
      dateTo: target.date_to ?? null,
      notification
    });
    setOpen(false);
    const menuItem = document.querySelector(`.menu-item[data-page="${page}"]`);
    if (menuItem) menuItem.click();
    else clearPending();
  }
  markRead(notification); // прочитанное тоже открывается, просто статус не меняется
}

function item(notification) {
  const row = el('li', `notif-item${notification.is_read ? '' : ' unread'}`);
  const badge = el('span', `notif-icon ${notification.type}`);
  const body = el('span', 'notif-body');
  badge.append(icon(TYPE_ICONS[notification.type] || 'bell', 18));
  body.append(
    el('strong', 'notif-title', notification.title),
    el('span', 'notif-text', notification.text),
    el('small', 'notif-time', formatTime(notification.created_at))
  );
  row.append(badge, body);
  if (!notification.is_read) row.append(el('span', 'notif-unread-dot'));
  row.addEventListener('click', () => openNotification(notification));
  return row;
}

function render() {
  if (!list) return;
  const unread = notifications.filter(n => !n.is_read);
  dot.hidden = unread.length === 0;
  button.setAttribute('aria-label', unread.length ? `Уведомления: непрочитанных ${unread.length}` : 'Уведомления');
  markAllButton.disabled = markingAll || unread.length === 0;

  for (const tab of tabs.querySelectorAll('[data-filter]')) {
    tab.classList.toggle('active', tab.dataset.filter === filter);
  }

  status.textContent = statusText;
  status.dataset.error = String(statusError);
  status.hidden = !statusText;

  const visible = filter === 'unread' ? unread : notifications;
  list.replaceChildren(...visible.map(item));
  if (visible.length === 0) {
    list.append(el('li', 'notif-empty', filter === 'unread' ? 'Непрочитанных уведомлений нет.' : 'Уведомлений нет.'));
  }
}

function setOpen(open) {
  panel.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  if (open) refreshNotifications();
}

export function initNotifications() {
  button = document.getElementById('btn-notifications');
  panel = document.getElementById('notifications-panel');
  dot = document.getElementById('notif-dot');
  if (!button || !panel) return;

  const header = el('div', 'notif-header');
  markAllButton = el('button', 'notif-link', 'Прочитать все');
  markAllButton.type = 'button';
  header.append(el('h3', 'notif-heading', 'Уведомления'), markAllButton);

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

  status = el('p', 'notif-status');
  status.setAttribute('role', 'status');
  status.hidden = true;
  list = el('ul', 'notif-list');
  panel.replaceChildren(header, tabs, status, list);

  markAllButton.addEventListener('click', markAllRead);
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
  window.addEventListener('auth-expired', clearNotifications);
  render();
}
