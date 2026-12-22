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

// Функция для входа
export async function loginUser(username, password) {
  const response = await fetchApi(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.detail || 'Ошибка входа');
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

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.detail || 'Ошибка регистрации');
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

export async function saveSettings(settings) {
  const token = localStorage.getItem('access_token');
  const response = await fetchApi(`${API_URL}/auth/me`, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(settings)
  });

  if (response.status === 401) {
    handleUnauthorized();
    throw new Error('Войди в аккаунт снова, чтобы сохранить настройки.');
  }

  const data = await response.json();
  if (!response.ok) {
    throw new Error(typeof data.detail === 'string' ? data.detail : 'Проверь данные и попробуй ещё раз.');
  }
  return data;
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
    throw new ApiError(
      typeof data?.detail === 'string' ? data.detail : 'Проверь данные и попробуй ещё раз.',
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
