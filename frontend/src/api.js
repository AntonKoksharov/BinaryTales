// Адрес API: по умолчанию локальный бэкенд. Чтобы ходить на другой сервер, создай файл
// frontend/.env.local со строкой VITE_API_URL=https://binarytales.gsqd.ru/api/v1 и перезапусти npm run dev
const API_URL = import.meta.env?.VITE_API_URL || 'http://127.0.0.1:8000/api/v1';

// fetch с понятным сообщением, если сервер недоступен (вместо «Failed to fetch»)
async function fetchApi(url, options) {
  try {
    return await fetch(url, options);
  } catch {
    throw new Error('Не удалось связаться с сервером. Проверь, что бэкенд запущен и адрес API указан верно.');
  }
}

// Токен недействителен (истёк, сменилась БД и т.п.) — сбрасываем его и просим войти заново
function handleUnauthorized() {
  localStorage.removeItem('access_token');
  window.dispatchEvent(new Event('auth-expired'));
}

// Функция для получения сводки (карточки сверху). month — "ГГГГ-ММ", без него сервер вернёт текущий месяц
export async function loadDashboardStats(month) {
  const token = localStorage.getItem('access_token');
  if (!token) return null;

  try {
    const query = month ? `?month=${encodeURIComponent(month)}` : '';
    const response = await fetch(`${API_URL}/transactions/summary${query}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (response.status === 401) { handleUnauthorized(); return null; }
    if (!response.ok) throw new Error('Ошибка загрузки');
    return await response.json();
  } catch (error) {
    console.error('Не удалось загрузить сводку:', error);
    return null;
  }
}

// Текст ошибки из ответа сервера: detail бывает строкой или списком ошибок валидации (422)
function errorText(data, fallback) {
  const detail = data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const text = detail
      .map(item => String(item.msg || '').replace(/^Value error,\s*/i, ''))
      .filter(Boolean)
      .join(' ');
    if (text) return text;
  }
  return fallback;
}

// Функция для входа
export async function loginUser(username, password) {
  const response = await fetchApi(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(errorText(data, 'Неверный email или пароль.'));
  }

  // Сохраняем токен
  localStorage.setItem('access_token', data.access_token);
  return data.user;
}

// Функция для регистрации
export async function registerUser(username, password, full_name) {
  const response = await fetchApi(`${API_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, full_name })
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(errorText(data, 'Не удалось зарегистрироваться. Попробуйте ещё раз.'));
  }

  return data; 
}

// Получение данных текущего пользователя
export async function getMe() {
  const token = localStorage.getItem('access_token');
  if (!token) return null;

  try {
    const response = await fetch(`${API_URL}/auth/me`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (response.status === 401) { handleUnauthorized(); return null; }
    if (!response.ok) throw new Error('Ошибка загрузки профиля');
    return await response.json();
  } catch (error) {
    console.error('Не удалось загрузить профиль:', error);
    return null;
  }
}

// Сохранение профиля и настроек. Ответ — обновлённый профиль
export function saveSettings(settings) {
  return operationsRequest('/auth/me', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings)
  });
}

// Ошибка запроса с HTTP-статусом (например, 409 — слово уже занято)
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function operationsRequest(path, options = {}) {
  const token = localStorage.getItem('access_token');
  if (!token) throw new ApiError('Войди в аккаунт, чтобы продолжить.', 401);

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...options.headers }
    });
  } catch {
    throw new ApiError('Не удалось связаться с сервером. Попробуй ещё раз.', 0);
  }

  if (response.status === 401) {
    handleUnauthorized();
    throw new ApiError('Сессия закончилась. Войди в аккаунт снова.', 401);
  }
  // 204 No Content (удаление категории, «Прочитать все») — тела нет
  if (response.status === 204) return null;

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // Старая версия бэкенда на неизвестный метод отвечает «Not Found» / «Method Not Allowed»
    const unsupported = response.status === 405 || (response.status === 404 && data?.detail === 'Not Found');
    throw new ApiError(
      unsupported
        ? 'Сервер не поддерживает это действие: нужна обновлённая версия бэкенда.'
        : errorText(data, 'Не удалось выполнить запрос. Попробуйте ещё раз.'),
      response.status
    );
  }
  return data;
}

export function loadOperations(limit, offset) {
  return operationsRequest(`/transactions?limit=${limit}&offset=${offset}`);
}

export function loadCategories() {
  return operationsRequest('/categories');
}

export function createOperation(operation) {
  return operationsRequest('/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(operation)
  });
}

export function updateOperationCategory(operationId, categoryId) {
  return operationsRequest(`/transactions/${operationId}/category`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category_id: categoryId })
  });
}

// Данные для графиков и последних операций. month — строка вида "2026-11"
export async function loadDashboardAnalytics(month) {
  const token = localStorage.getItem('access_token');
  if (!token) throw new Error('Войди в аккаунт, чтобы увидеть данные.');

  let response;
  try {
    const query = month ? `?month=${encodeURIComponent(month)}` : '';
    response = await fetch(`${API_URL}/analytics/dashboard${query}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
  } catch {
    throw new Error('Не удалось связаться с сервером.');
  }

  if (response.status === 401) {
    handleUnauthorized();
    throw new Error('Сессия закончилась. Войди в аккаунт снова.');
  }
  if (!response.ok) throw new Error('Не удалось загрузить данные за этот месяц.');
  return response.json();
}

export function createCategory(category) {
  return operationsRequest('/categories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(category)
  });
}

export function loadGoals() {
  return operationsRequest('/goals');
}

export function createGoal(goal) {
  return operationsRequest('/goals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(goal)
  });
}

export function depositToGoal(goalId, amount) {
  return operationsRequest(`/goals/${goalId}/deposit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount })
  });
}

// Категории: изменить поля (отправляем только изменённые) и удалить
export function updateCategory(categoryId, changes) {
  return operationsRequest(`/categories/${categoryId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes)
  });
}

export function deleteCategory(categoryId) {
  return operationsRequest(`/categories/${categoryId}`, { method: 'DELETE' });
}

// Ключевые слова: сервер возвращает категорию целиком, актуальный список лежит в поле keywords
export function addCategoryKeyword(categoryId, word) {
  return operationsRequest(`/categories/${categoryId}/keywords`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ word })
  });
}

export function deleteCategoryKeyword(categoryId, word) {
  const query = new URLSearchParams({ word });
  return operationsRequest(`/categories/${categoryId}/keywords?${query}`, { method: 'DELETE' });
}

// Уведомления
export function loadNotifications() {
  return operationsRequest('/notifications');
}

export function markNotificationRead(notificationId) {
  return operationsRequest(`/notifications/${notificationId}/read`, { method: 'POST' });
}

export function markAllNotificationsRead() {
  return operationsRequest('/notifications/read-all', { method: 'POST' });
}

// Достижения и уровень пользователя
export function loadAchievements() {
  return operationsRequest('/achievements');
}

// Цели: изменить (PUT, все пять полей) и удалить
export function updateGoal(goalId, goal) {
  return operationsRequest(`/goals/${goalId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(goal)
  });
}

export function deleteGoal(goalId) {
  return operationsRequest(`/goals/${goalId}`, { method: 'DELETE' });
}

// Смена пароля: сервер выдаёт новый токен, старый перестаёт работать — сохраняем новый сразу
export async function changePassword(currentPassword, newPassword) {
  const data = await operationsRequest('/auth/password', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
  });
  if (data?.access_token) localStorage.setItem('access_token', data.access_token);
  return data;
}

// Удаление аккаунта: пароль передаётся в теле DELETE
export function deleteAccount(currentPassword) {
  return operationsRequest('/auth/me', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ current_password: currentPassword })
  });
}

// Импорт выписок. Файл отправляем через FormData, Content-Type браузер выставит сам
export function previewImport(file, unsignedAsExpense = false) {
  const body = new FormData();
  body.append('file', file);
  const query = unsignedAsExpense ? '?unsigned_as_expense=true' : '';
  return operationsRequest(`/imports/preview${query}`, { method: 'POST', body });
}

export function confirmImport(importId, excludeLines = []) {
  return operationsRequest(`/imports/${importId}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(excludeLines.length ? { exclude_lines: excludeLines } : {})
  });
}

export function loadImports() {
  return operationsRequest('/imports');
}

export function cancelImport(importId) {
  return operationsRequest(`/imports/${importId}`, { method: 'DELETE' });
}

// База знаний
export function loadArticles({ category = 'all', q = '', saved = false } = {}) {
  const query = new URLSearchParams({ category });
  if (q) query.set('q', q);
  if (saved) query.set('saved', 'true');
  return operationsRequest(`/articles?${query}`);
}

export function loadArticle(articleId) {
  return operationsRequest(`/articles/${articleId}`);
}

export function markArticleRead(articleId) {
  return operationsRequest(`/articles/${articleId}/read`, { method: 'POST' });
}

export function setArticleBookmark(articleId, saved) {
  return operationsRequest(`/articles/${articleId}/bookmark`, { method: saved ? 'PUT' : 'DELETE' });
}
