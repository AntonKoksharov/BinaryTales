const API_URL = 'http://127.0.0.1:8000/api/v1';

// Функция для получения сводки (карточки сверху)
export async function loadDashboardStats() {
  const token = localStorage.getItem('access_token');
  if (!token) return null;

  try {
    const response = await fetch(`${API_URL}/transactions/summary`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!response.ok) throw new Error('Ошибка загрузки');
    return await response.json();
  } catch (error) {
    console.error('Не удалось загрузить сводку:', error);
    return null;
  }
}

// Функция для входа
export async function loginUser(username, password) {
  const response = await fetch(`${API_URL}/auth/login`, {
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
  const response = await fetch(`${API_URL}/auth/register`, {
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
    if (!response.ok) throw new Error('Ошибка загрузки профиля');
    return await response.json();
  } catch (error) {
    console.error('Не удалось загрузить профиль:', error);
    return null;
  }
}

export async function saveSettings(settings) {
  const token = localStorage.getItem('access_token');
  const response = await fetch(`${API_URL}/auth/me`, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(settings)
  });

  if (response.status === 401) {
    throw new Error('Войди в аккаунт снова, чтобы сохранить настройки.');
  }

  const data = await response.json();
  if (!response.ok) {
    throw new Error(typeof data.detail === 'string' ? data.detail : 'Проверь данные и попробуй ещё раз.');
  }
  return data;
}

async function operationsRequest(path, options = {}) {
  const token = localStorage.getItem('access_token');
  if (!token) throw new Error('Войди в аккаунт, чтобы просматривать операции.');

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...options.headers }
    });
  } catch {
    throw new Error('Не удалось связаться с сервером. Попробуй ещё раз.');
  }

  if (response.status === 401) throw new Error('Сессия закончилась. Войди в аккаунт снова.');
  const data = await response.json();
  if (!response.ok) {
    throw new Error(typeof data.detail === 'string' ? data.detail : 'Проверь данные и попробуй ещё раз.');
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
