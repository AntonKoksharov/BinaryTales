import { loadDashboardStats, loginUser } from './api.js';

// ==========================================
// 1. ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК
// ==========================================
const menuItems = document.querySelectorAll('.menu-item');
const pageContent = document.querySelector('#page-content');
const viewDashboard = document.querySelector('#view-dashboard');

const dashboardHTML = viewDashboard.innerHTML;

menuItems.forEach(item => {
  item.addEventListener('click', () => {
    menuItems.forEach(btn => btn.classList.remove('active'));
    item.classList.add('active');

    const pageName = item.getAttribute('data-page');
    
    if (pageName === 'dashboard') {
      pageContent.innerHTML = dashboardHTML;
    } else {
      pageContent.innerHTML = `
        <div class="card" style="text-align: center; padding: 50px; min-height: 400px;">
          <h2>Страница в разработке</h2>
          <p style="margin-top: 10px; color: #666;">Раздел "${pageName}" скоро появится здесь.</p>
        </div>
      `;
    }

    // На мобилках при клике на меню — сразу его закрываем
    if (window.innerWidth <= 768) {
      closeMobileMenu();
    }
  });
});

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
  const stats = await loadDashboardStats();
  
  if (stats) {
    // Подставляем реальные данные с бэкенда в карточки
    // (Названия полей в JSON могут немного отличаться, посмотри их в Swagger)
    document.getElementById('stat-balance').textContent = `${stats.total_balance} ₽`;
    document.getElementById('stat-income').textContent = `+${stats.total_income} ₽`;
    document.getElementById('stat-expense').textContent = `${stats.total_expense} ₽`;
    document.getElementById('stat-saved').textContent = `${stats.saved_amount} ₽`;
  }
}

// Запускаем загрузку
updateDashboard();

// ==========================================
// 4. ЛОГИКА ВХОДА
// ==========================================
const authModal = document.getElementById('auth-modal');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');

// Проверяем, есть ли токен. Если нет — показываем окно входа
const token = localStorage.getItem('access_token');
if (!token) {
  authModal.style.display = 'flex';
} else {
  authModal.style.display = 'none';
}

// Обработка отправки формы
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault(); // Чтобы страница не перезагружалась

  const username = document.getElementById('username').value;
  const password = document.getElementById('password').value;
  const btn = document.getElementById('login-btn');

  btn.textContent = 'Вход...';
  btn.disabled = true;
  loginError.textContent = '';

  try {
    await loginUser(username, password);
    // Если успех — скрываем окно и обновляем данные
    authModal.style.display = 'none';
    updateDashboard(); 
  } catch (error) {
    loginError.textContent = error.message;
  } finally {
    btn.textContent = 'Войти';
    btn.disabled = false;
  }
});