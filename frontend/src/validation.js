// Правила пароля: от 8 символов и не более 72 байт в UTF-8 (пароль не обрезаем через trim)
export function passwordError(password) {
  if (password.length < 8) return 'Пароль должен содержать не менее 8 символов.';
  if (new TextEncoder().encode(password).length > 72) {
    return 'Пароль слишком длинный: не более 72 байт (латиницей это 72 символа, кириллицей — около 36).';
  }
  return '';
}

export function validateRegistration({ fullName, username, password, confirm }) {
  if (!fullName) return 'Введите имя.';
  if (fullName.length > 100) return 'Имя не должно быть длиннее 100 символов.';
  if (username.length < 3 || username.length > 50) return 'Email должен быть от 3 до 50 символов.';
  const problem = passwordError(password);
  if (problem) return problem;
  if (password !== confirm) return 'Пароли не совпадают.';
  return '';
}
