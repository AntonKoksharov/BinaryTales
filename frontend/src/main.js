import { loadDashboardStats, loadDashboardAnalytics, loginUser, registerUser, getMe } from './api.js';
import { currentMonth, monthLabel, money } from './format.js';
import { destroyDashboardCharts, renderDashboard, showDashboardError, showDashboardLoading } from './dashboard.js';
import { showOperations } from './operations.js';
import { showCategories } from './categories.js';
import { showGoals } from './goals.js';
import { showAchievements } from './achievements.js';
import { showKnowledge } from './knowledge.js';
import { initNotifications, refreshNotifications } from './notifications.js';
import { showImports } from './imports.js';
import { showSettings } from './settings.js';
import { validateRegistration } from './validation.js';
import { takePending } from './navigation.js';
import { formatDate } from './format.js';

// Заголовок страницы в шапке: на дашборде — приветствие, на остальных — название раздела
const PAGE_TITLES = {
  operations: 'Операции',
  import: 'Импорт выписок и файлов',
  analytics: 'Аналитика',
  ai: 'ИИ-Анализ',
  categories: 'Категории',
  discounts: 'Скидки',
  goals: 'Финансовые цели',
  achievements: 'Достижения и Награды',
  knowledge: 'База знаний',
  settings: 'Настройки'
};
let currentPage = 'dashboard';
let userGreeting = '';

function renderTitle() {
  const title = document.getElementById('greeting');
  if (title) title.textContent = currentPage === 'dashboard' ? userGreeting : (PAGE_TITLES[currentPage] || '');
}

// ==========================================
// 1. ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК
// ==========================================
const menuItems = document.querySelectorAll('.menu-item');
const pageContent = document.querySelector('#page-content');
const viewDashboard = document.querySelector('#view-dashboard');

const dashboardHTML = viewDashboard.innerHTML;
let dashboardRequest = 0;
let selectedMonth = currentMonth();
const periodLabel = document.getElementById('dashboard-period');
const monthInput = document.getElementById('dashboard-month');
periodLabel.textContent = monthLabel(selectedMonth);
monthInput.value = selectedMonth;

// Выбор месяца: кнопка открывает системный календарь, данные дашборда грузятся за выбранный месяц
document.getElementById('btn-date').addEventListener('click', () => {
  try {
    monthInput.showPicker();
  } catch {
    monthInput.focus();
  }
});
monthInput.addEventListener('change', () => {
  if (!monthInput.value) return;
  selectedMonth = monthInput.value;
  periodLabel.textContent = monthLabel(selectedMonth);
  updateDashboard();
});

// Ссылка «Все операции» в карточке дашборда ведёт на вкладку «Операции»
pageContent.addEventListener('click', (event) => {
  if (event.target.closest('#all-operations-link')) {
    document.querySelector('.menu-item[data-page="operations"]')?.click();
  }
});

menuItems.forEach(item => {
  item.addEventListener('click', async () => {
    menuItems.forEach(btn => btn.classList.remove('active'));
    item.classList.add('active');
    destroyDashboardCharts();

    const pageName = item.getAttribute('data-page');
    currentPage = pageName;
    renderTitle();

    if (pageName === 'dashboard') {
      pageContent.innerHTML = dashboardHTML;
      updateDashboard(); 
      updateUserProfile();
    } else if (pageName === 'operations') {
      showOperations(pageContent, updateDashboard);
    } else if (pageName === 'import') {
      showImports(pageContent, updateDashboard);
    } else if (pageName === 'analytics') {
      showAnalyticsStub(pageContent);
    } else if (pageName === 'categories') {
      showCategories(pageContent);
    } else if (pageName === 'goals') {
      showGoals(pageContent);
    } else if (pageName === 'achievements') {
      showAchievements(pageContent);
    } else if (pageName === 'knowledge') {
      showKnowledge(pageContent);
    } else if (pageName === 'settings') {
      showSettings(pageContent, { onProfile: showUserProfile });

    } else {
      // Для всех остальных вкладок — старая заглушка
      pageContent.innerHTML = `
        <div class="card" style="text-align: center; padding: 50px; min-height: 400px;">
          <h2>Страница в разработке</h2>
          <p style="margin-top: 10px; color: #666;">Раздел "${pageName}" скоро появится здесь.</p>
        </div>
      `;
    }

    if (window.innerWidth <= 768) {
      closeMobileMenu();
    }
  });
});

// «Аналитика» пока без страницы. Если пришли из уведомления (например, недельный отчёт),
// показываем его текст и период включительно
function showAnalyticsStub(container) {
  const focus = takePending('analytics');
  const card = document.createElement('div');
  card.className = 'card stub-card';

  if (focus?.notification) {
    const title = document.createElement('h3');
    title.textContent = focus.notification.title;
    const text = document.createElement('p');
    text.textContent = focus.notification.text;
    card.append(title, text);
    if (focus.dateFrom && focus.dateTo) {
      const period = document.createElement('p');
      period.className = 'stub-period';
      period.textContent = `Период: ${formatDate(focus.dateFrom)} — ${formatDate(focus.dateTo)} (включительно)`;
      card.append(period);
    }
  }

  const note = document.createElement('p');
  note.className = 'stub-note';
  note.textContent = 'Подробная аналитика скоро появится в этом разделе.';
  card.append(note);
  container.replaceChildren(card);
}


// ==========================================
// 2. МОБИЛЬНОЕ МЕНЮ (БУРГЕР)
// ==========================================
const burgerBtn = document.getElementById('burger-btn');
const sidebar = document.getElementById('sidebar');
const overlay = document.getElementById('sidebar-overlay');

function openMobileMenu() {
  if (sidebar) sidebar.classList.add('active');
  if (overlay) overlay.classList.add('active');
}

function closeMobileMenu() {
  if (sidebar) sidebar.classList.remove('active');
  if (overlay) overlay.classList.remove('active');
}

// Вешаем клики (с проверкой, чтобы не было ошибки, если кнопки нет)
if (burgerBtn) {
  burgerBtn.addEventListener('click', openMobileMenu);
} else {
  console.warn('Кнопка burger-btn не найдена в HTML!');
}

if (overlay) {
  overlay.addEventListener('click', closeMobileMenu);
}

// ==========================================
// 3. ЗАГРУЗКА ДАННЫХ С БЭКЕНДА
// ==========================================
async function updateDashboard() {
  const balance = document.getElementById('stat-balance');
  if (!balance) return;

  const request = ++dashboardRequest;
  showDashboardLoading();

  const [stats, analytics] = await Promise.all([
    loadDashboardStats(selectedMonth),
    loadDashboardAnalytics(selectedMonth).catch(error => error)
  ]);
  if (!balance.isConnected || request !== dashboardRequest) return;

  if (analytics instanceof Error) {
    showDashboardError(analytics.message, updateDashboard);
  } else {
    renderDashboard(analytics);
  }

  if (stats) {
    // Подставляем реальные данные с бэкенда в карточки
    // (Названия полей в JSON могут немного отличаться, посмотри их в Swagger)
    balance.textContent = money(stats.total_balance);
    document.getElementById('stat-income').textContent = `+${money(stats.total_income)}`;
    document.getElementById('stat-expense').textContent = money(stats.total_expense);
    document.getElementById('stat-saved').textContent = money(stats.saved_amount);
  }
}

// Запускаем загрузку
updateDashboard();

// ==========================================
// 4. ЛОГИКА ВХОДА И РЕГИСТРАЦИИ
// ==========================================
const authModal = document.getElementById('auth-modal');
const loginView = document.getElementById('login-view');
const registerView = document.getElementById('register-view');

// Проверяем, есть ли токен. Если нет — показываем окно входа
if (!localStorage.getItem('access_token')) {
  authModal.style.display = 'flex';
} else {
  authModal.style.display = 'none';
}

// Токен перестал приниматься сервером — возвращаем пользователя на страницу входа
window.addEventListener('auth-expired', (event) => {
  registerView.style.display = 'none';
  loginView.style.display = 'block';
  document.getElementById('login-error').textContent = event.detail?.message || 'Сессия истекла. Войдите снова.';
  authModal.style.display = 'flex';
  // не оставляем на экране данные прежнего пользователя
  userGreeting = '';
  renderTitle();
  const emailSpan = document.querySelector('.user-profile span');
  if (emailSpan) emailSpan.textContent = '';
});

// Переключение между окнами (Вход <-> Регистрация)
document.getElementById('go-to-register').addEventListener('click', (e) => {
  e.preventDefault();
  loginView.style.display = 'none';
  registerView.style.display = 'block';
});

document.getElementById('go-to-login').addEventListener('click', (e) => {
  e.preventDefault();
  registerView.style.display = 'none';
  loginView.style.display = 'block';
});

// --- Обработка ВХОДА ---
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  
  // Используем правильные ID (login-username и login-password)
  const username = document.getElementById('login-username').value;
  const password = document.getElementById('login-password').value;
  const btn = document.getElementById('login-btn');
  const errorMsg = document.getElementById('login-error');

  btn.textContent = 'Вход...';
  btn.disabled = true;
  errorMsg.textContent = '';

  try {
    await loginUser(username, password);
    authModal.style.display = 'none';
    updateDashboard(); 
    updateUserProfile(); // <-- ДОБАВИТЬ СЮДА
  } catch (error) {
    errorMsg.textContent = error.message;
  } finally {
    btn.textContent = 'Войти';
    btn.disabled = false;
  }
});

// --- Обработка РЕГИСТРАЦИИ ---
document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();

  const fullName = document.getElementById('reg-name').value.trim();
  const username = document.getElementById('reg-username').value.trim();
  const password = document.getElementById('reg-password').value; // пароль не обрезаем
  const confirmPassword = document.getElementById('reg-password-confirm').value;
  const btn = document.getElementById('register-btn');
  const errorMsg = document.getElementById('register-error');

  const problem = validateRegistration({ fullName, username, password, confirm: confirmPassword });
  if (problem) {
    errorMsg.textContent = problem;
    return;
  }

  btn.textContent = 'Регистрация...';
  btn.disabled = true;
  errorMsg.textContent = '';

  try {
    await registerUser(username, password, fullName);
    await loginUser(username, password);
    authModal.style.display = 'none';
    updateDashboard();
    updateUserProfile();
  } catch (error) {
    errorMsg.textContent = error.message;
  } finally {
    btn.textContent = 'Зарегистрироваться';
    btn.disabled = false;
  }
});

// --- Переключатель темы (заглушка) ---
const themeBtn = document.getElementById('theme-toggle-btn');
if (themeBtn) {
  themeBtn.addEventListener('click', () => {
    document.body.classList.toggle('dark-theme');
    // Здесь потом можно менять иконку на луну
  });
}

// ==========================================
// 2.5. ЗАГРУЗКА ПРОФИЛЯ ПОЛЬЗОВАТЕЛЯ
// ==========================================
async function updateUserProfile() {
  const user = await getMe();
  if (user) {
    showUserProfile(user);
    refreshNotifications();
  }
}

// Имя для приветствия: первое слово full_name. Если имени нет или в старом профиле там email — просто «Привет!»
function greetingName(user) {
  const name = (user.full_name || '').trim();
  if (!name || name.toLowerCase() === (user.username || '').toLowerCase()) return '';
  return name.split(/\s+/)[0];
}

function applyTheme(theme) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.body.classList.toggle('dark-theme', Boolean(dark));
}

function showUserProfile(user) {
  const emailSpan = document.querySelector('.user-profile span');
  if (emailSpan) emailSpan.textContent = user.username;

  const name = greetingName(user);
  userGreeting = name ? `Привет, ${name}!` : 'Привет!';
  renderTitle();
  if (user.theme) applyTheme(user.theme);
}

initNotifications();

updateUserProfile();
