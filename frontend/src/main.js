import { loadDashboardStats, loginUser, registerUser, getMe } from './api.js';

// ==========================================
// 1. ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК
// ==========================================
const menuItems = document.querySelectorAll('.menu-item');
const pageContent = document.querySelector('#page-content');
const viewDashboard = document.querySelector('#view-dashboard');

const dashboardHTML = viewDashboard.innerHTML;

menuItems.forEach(item => {
  item.addEventListener('click', async () => {
    menuItems.forEach(btn => btn.classList.remove('active'));
    item.classList.add('active');

    const pageName = item.getAttribute('data-page');
    
    if (pageName === 'dashboard') {
      const greetingEl = document.getElementById('greeting');
if (greetingEl) greetingEl.style.display = 'none';
      
      pageContent.innerHTML = dashboardHTML;
      updateDashboard(); 
      updateUserProfile();
        } else if (pageName === 'settings') {
      // Скрываем приветствие "Привет, Имя"
      const greetingEl = document.getElementById('greeting');
      if (greetingEl) greetingEl.style.display = 'none';

      // 1. Вставляем верстку (пока с пустыми значениями value)
      pageContent.innerHTML = `
        <div class="settings-header">
          <h2>Настройки</h2>
          <p>Персональные настройки. Управляйте своим профилем, безопасностью и уведомлениями</p>
        </div>

        <div class="settings-card">
          <h3>Профиль</h3>
          <div class="profile-grid">
            <div class="avatar-upload">
              <div class="avatar-large"></div>
              <span>Изменить фото</span>
            </div>
            <div class="profile-inputs">
              <div class="input-group">
                <label>Имя пользователя</label>
                <input type="text" id="set-fullname" placeholder="Введите ваше имя">
              </div>
              <div class="input-group">
                <label>Email</label>
                <input type="email" id="set-email" placeholder="example@mail.ru">
              </div>
              <div class="input-group">
                <label>Номер телефона</label>
                <input type="tel" placeholder="+7 (___) ___-__-__">
              </div>
              <div class="input-group">
                <label>Текущий пароль</label>
                <input type="password" placeholder="Введите текущий пароль">
              </div>
            </div>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-card">
            <h3>Предпочтения</h3>
            <div class="input-group">
              <label>Основная валюта</label>
              <select><option>Рубль (₽)</option></select>
            </div>
            <div class="input-group">
              <label>Язык интерфейса</label>
              <select><option>Русский</option></select>
            </div>
            <div class="input-group">
              <label>Тема оформления</label>
              <select><option>Светлая</option><option>Темная</option><option>Системная</option></select>
            </div>
          </div>

          <div class="settings-card">
            <h3>Настройки уведомлений</h3>
            <div class="toggle-row">
              <span>Получать еженедельный отчет</span>
              <label class="toggle-switch"><input type="checkbox" checked><span class="slider"></span></label>
            </div>
            <div class="toggle-row">
              <span>Оповещения о превышении лимитов</span>
              <label class="toggle-switch"><input type="checkbox" checked><span class="slider"></span></label>
            </div>
            <div class="toggle-row">
              <span>Советы от ИИ-ассистента</span>
              <label class="toggle-switch"><input type="checkbox" checked><span class="slider"></span></label>
            </div>
            <div class="toggle-row">
              <span>Push-уведомления на телефон</span>
              <label class="toggle-switch"><input type="checkbox"><span class="slider"></span></label>
            </div>
          </div>
        </div>

        <div class="settings-card">
          <h3>Безопасность и интеграции</h3>
          <div class="security-actions">
            <button class="btn-outline">Изменить пароль</button>
            <button class="btn-outline">Подключенные банковские карты</button>
          </div>
          
          <div class="danger-zone">
            <p>Удаление аккаунта приведет к безвозвратному удалению всех ваших данных.</p>
            <button class="btn-danger" id="delete-account-btn">Удалить аккаунт</button>
          </div>
        </div>

        <div class="settings-footer">
          <button class="btn-outline">Отмена</button>
          <button class="btn-primary" id="save-settings-btn">Сохранить изменения</button>
        </div>
      `;

      // 2. Загружаем реальные данные с бэкенда
      const user = await getMe();
      if (user) {
        document.getElementById('set-fullname').value = user.full_name || '';
        document.getElementById('set-email').value = user.username || '';
      }

      // 3. Обработчик кнопки сохранения (заглушка, т.к. нет эндпоинта PUT)
      document.getElementById('save-settings-btn').addEventListener('click', () => {
        alert('Данные сохранены (визуально). Для реального сохранения нужен метод PUT /auth/me на бэкенде.');
      });

      // 4. Обработчик удаления
      document.getElementById('delete-account-btn').addEventListener('click', () => {
        if (confirm('Вы уверены, что хотите навсегда удалить аккаунт?')) {
          alert('Функция удаления в разработке.');
        }
      });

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
  
  const username = document.getElementById('reg-username').value;
  const password = document.getElementById('reg-password').value;
  const confirmPassword = document.getElementById('reg-password-confirm').value;
  const btn = document.getElementById('register-btn');
  const errorMsg = document.getElementById('register-error');

  if (password !== confirmPassword) {
    errorMsg.textContent = 'Пароли не совпадают!';
    return;
  }

  btn.textContent = 'Регистрация...';
  btn.disabled = true;
  errorMsg.textContent = '';

  try {
    await registerUser(username, password, username);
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
    // 1. Меняем почту в левом меню
    const emailSpan = document.querySelector('.user-profile span');
    if (emailSpan) emailSpan.textContent = user.username;

    // 2. Меняем приветствие
    // Берем имя (если оно есть), иначе — часть почты до @
    const displayName = user.full_name ? user.full_name.split(' ')[0] : user.username.split('@')[0];
    
    const greeting = document.getElementById('greeting');
    if (greeting) {
      // Делаем первую букву заглавной
      const capitalized = displayName.charAt(0).toUpperCase() + displayName.slice(1);
      greeting.textContent = `Привет, ${capitalized}!`;
    }
  }
}

updateUserProfile();