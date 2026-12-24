import { getMe, saveSettings, changePassword, deleteAccount } from './api.js';
import { passwordError } from './validation.js';
import { el } from './dom.js';

const TEMPLATE = `
        <div class="settings-header">
          <p>Персональные настройки. Управляйте своим профилем, безопасностью и уведомлениями</p>
        </div>

        <form id="settings-form" novalidate>
        <fieldset class="settings-fields" disabled>
        <div class="settings-card">
          <h3>Профиль</h3>
          <div class="profile-grid">
            <div class="avatar-upload">
              <div class="avatar-large"></div>
              <span>Изменить фото</span>
            </div>
            <div class="profile-inputs">
              <div class="input-group">
                <label for="set-fullname">Имя пользователя</label>
                <input type="text" id="set-fullname" name="full_name" maxlength="100" placeholder="Введите ваше имя">
              </div>
              <div class="input-group">
                <label for="set-email">Email</label>
                <input type="email" id="set-email" name="username" maxlength="50" placeholder="example@mail.ru">
              </div>
              <div class="input-group">
                <label for="set-phone">Номер телефона</label>
                <input type="tel" id="set-phone" name="phone" maxlength="30" placeholder="+7 (___) ___-__-__">
              </div>
              <div class="input-group">
                <label for="set-password">Текущий пароль</label>
                <input type="password" id="set-password" name="current_password" autocomplete="current-password" placeholder="Нужен при смене email">
              </div>
            </div>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-card">
            <h3>Предпочтения</h3>
            <div class="input-group">
              <label for="set-currency">Основная валюта</label>
              <select id="set-currency" name="currency"><option value="RUB">Рубль (₽)</option></select>
            </div>
            <div class="input-group">
              <label for="set-language">Язык интерфейса</label>
              <select id="set-language" name="language"><option value="ru">Русский</option></select>
            </div>
            <div class="input-group">
              <label for="set-theme">Тема оформления</label>
              <select id="set-theme" name="theme">
                <option value="light">Светлая</option><option value="dark">Темная</option><option value="system">Системная</option>
              </select>
            </div>
          </div>

          <div class="settings-card">
            <h3>Настройки уведомлений</h3>
            <div class="toggle-row">
              <span>Получать еженедельный отчет</span>
              <label class="toggle-switch"><input type="checkbox" name="weekly_report" aria-label="Получать еженедельный отчет"><span class="slider"></span></label>
            </div>
            <div class="toggle-row">
              <span>Оповещения о превышении лимитов</span>
              <label class="toggle-switch"><input type="checkbox" name="limit_alerts" aria-label="Оповещения о превышении лимитов"><span class="slider"></span></label>
            </div>
            <div class="toggle-row">
              <span>Советы от ИИ-ассистента</span>
              <label class="toggle-switch"><input type="checkbox" name="ai_tips" aria-label="Советы от ИИ-ассистента"><span class="slider"></span></label>
            </div>
            <div class="toggle-row">
              <span>Push-уведомления на телефон</span>
              <label class="toggle-switch"><input type="checkbox" name="push_notifications" aria-label="Push-уведомления на телефон"><span class="slider"></span></label>
            </div>
          </div>
        </div>

        <div class="settings-card">
          <h3>Безопасность и интеграции</h3>
          <div class="security-actions">
            <button type="button" class="btn-outline" id="change-password-btn">Изменить пароль</button>
            <button type="button" class="btn-outline" id="upload-statement-btn">Загрузить выписку</button>
          </div>
          <p class="page-hint">Привязка банковских карт пока недоступна: добавляйте операции из банковской выписки.</p>
          
          <div class="danger-zone">
            <p>Удаление аккаунта приведет к безвозвратному удалению всех ваших данных.</p>
            <button type="button" class="btn-danger" id="delete-account-btn">Удалить аккаунт</button>
          </div>
        </div>

        <div class="settings-footer">
          <button type="button" class="btn-outline" id="cancel-settings-btn">Отмена</button>
          <button type="submit" class="btn-primary" id="save-settings-btn">Сохранить изменения</button>
        </div>
        </fieldset>
        <p id="settings-status" class="settings-status" role="status"></p>
        </form>
`;

export function showSettings(container, { onProfile }) {
  container.innerHTML = TEMPLATE;
  const form = container.querySelector('#settings-form');
  const fields = form.querySelector('fieldset');
  const message = form.querySelector('#settings-status');
  let saved = null;
  let saving = false;

  function setMessage(text, error = false) {
    message.textContent = text;
    message.dataset.error = String(error);
  }

  function fill(settings) {
    for (const field of form.querySelectorAll('[name]')) {
      if (field.type === 'checkbox') field.checked = Boolean(settings[field.name]);
      else field.value = settings[field.name] ?? '';
    }
  }

  async function load() {
    fields.disabled = true;
    setMessage('Загрузка настроек…');
    const settings = await getMe();
    if (!container.contains(form)) return;
    if (!settings) {
      setMessage('Не удалось загрузить настройки. Проверьте соединение с сервером. ', true);
      const retry = el('button', 'card-retry', 'Повторить');
      retry.type = 'button';
      retry.addEventListener('click', load);
      message.append(retry);
      return;
    }
    saved = settings;
    fill(saved);
    fields.disabled = false;
    setMessage('');
  }

  form.querySelector('#cancel-settings-btn').addEventListener('click', () => {
    if (!saved) return;
    fill(saved); // возвращаем последние сохранённые значения
    setMessage('');
  });

  // Телефон: убираем «_» от маски, пустая строка очищает номер
  const cleanPhone = (value) => value.replace(/_/g, '').replace(/[\s\-()]+$/, '').trim();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving || fields.disabled || !saved) return;

    const username = form.elements.username.value.trim();
    const fullName = form.elements.full_name.value.trim();
    const phone = cleanPhone(form.elements.phone.value);
    const currentPassword = form.elements.current_password.value;

    if (username.length < 3 || username.length > 50 || !form.elements.username.checkValidity()) {
      return setMessage('Введите корректный email (от 3 до 50 символов).', true);
    }
    if (fullName.length > 100) return setMessage('Имя не должно быть длиннее 100 символов.', true);
    if (phone.length > 30) return setMessage('Номер телефона не должен быть длиннее 30 символов.', true);
    const emailChanged = username !== saved.username;
    if (emailChanged && !currentPassword) return setMessage('Для смены email введите текущий пароль.', true);

    const values = {
      username,
      full_name: fullName,
      phone,
      currency: form.elements.currency.value,
      language: form.elements.language.value,
      theme: form.elements.theme.value
    };
    for (const checkbox of form.querySelectorAll('input[type="checkbox"]')) {
      values[checkbox.name] = checkbox.checked; // false отправляем явно
    }
    if (emailChanged) values.current_password = currentPassword;

    saving = true;
    fields.disabled = true;
    setMessage('Сохранение…');
    try {
      saved = await saveSettings(values);
      fill(saved); // заодно очищает поле пароля
      onProfile(saved);
      setMessage('Настройки сохранены.');
    } catch (error) {
      setMessage(error.message, true); // введённые данные остаются в форме
    } finally {
      saving = false;
      fields.disabled = false;
    }
  });

  // --- Диалоги ---
  function openDialog(build) {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal-dialog';
    dialog.addEventListener('close', () => dialog.remove());
    container.append(dialog);
    build(dialog);
    dialog.showModal();
  }

  function passwordField(id, label, autocomplete) {
    const group = el('div', 'input-group');
    const labelEl = el('label', '', label);
    labelEl.htmlFor = id;
    const input = document.createElement('input');
    input.type = 'password';
    input.id = id;
    input.autocomplete = autocomplete;
    group.append(labelEl, input);
    return { group, input };
  }

  function dialogActions(cancelLabel, submitLabel, submitClass) {
    const actions = el('div', 'editor-actions');
    const cancel = el('button', 'btn-gray', cancelLabel);
    cancel.type = 'button';
    const submit = el('button', submitClass, submitLabel);
    submit.type = 'submit';
    actions.append(cancel, submit);
    return { actions, cancel, submit };
  }

  container.querySelector('#change-password-btn').addEventListener('click', () => {
    openDialog((dialog) => {
      const dialogForm = el('form', 'dialog-form');
      dialogForm.noValidate = true;
      const current = passwordField('pw-current', 'Текущий пароль', 'current-password');
      const next = passwordField('pw-new', 'Новый пароль', 'new-password');
      const repeat = passwordField('pw-repeat', 'Повторите новый пароль', 'new-password');
      const status = el('p', 'page-status');
      status.setAttribute('role', 'status');
      const { actions, cancel, submit } = dialogActions('Отмена', 'Изменить пароль', 'btn-primary');
      dialogForm.append(el('h3', 'section-title', 'Изменение пароля'), current.group, next.group, repeat.group, status, actions);
      dialog.append(dialogForm);
      cancel.addEventListener('click', () => dialog.close());

      dialogForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submit.disabled) return;
        const fail = (text) => {
          status.textContent = text;
          status.dataset.error = 'true';
        };
        if (!current.input.value) return fail('Введите текущий пароль.');
        const problem = passwordError(next.input.value);
        if (problem) return fail(problem);
        if (next.input.value !== repeat.input.value) return fail('Новый пароль и повтор не совпадают.');
        if (next.input.value === current.input.value) return fail('Новый пароль должен отличаться от текущего.');

        submit.disabled = true;
        status.dataset.error = 'false';
        status.textContent = 'Сохранение…';
        try {
          await changePassword(current.input.value, next.input.value); // новый токен сохраняется внутри
          dialog.close();
          setMessage('Пароль изменён.');
        } catch (error) {
          fail(error.message); // при 403 форма остаётся открытой, сессия не сбрасывается
        } finally {
          submit.disabled = false;
        }
      });
    });
  });

  container.querySelector('#upload-statement-btn').addEventListener('click', () => {
    document.querySelector('.menu-item[data-page="import"]')?.click();
  });

  container.querySelector('#delete-account-btn').addEventListener('click', () => {
    openDialog((dialog) => {
      const dialogForm = el('form', 'dialog-form');
      dialogForm.noValidate = true;
      const password = passwordField('del-password', 'Текущий пароль', 'current-password');
      const confirmLabel = el('label', 'dialog-check');
      const confirmBox = document.createElement('input');
      confirmBox.type = 'checkbox';
      confirmLabel.append(confirmBox, ' Я понимаю, что аккаунт и все данные будут удалены навсегда');
      const status = el('p', 'page-status');
      status.setAttribute('role', 'status');
      const { actions, cancel, submit } = dialogActions('Отмена', 'Удалить навсегда', 'btn-danger');
      submit.disabled = true;
      dialogForm.append(
        el('h3', 'section-title', 'Удалить аккаунт?'),
        el('p', 'dialog-warning', 'Будут безвозвратно удалены ваши операции, категории, цели, достижения и уведомления. Отменить это действие нельзя.'),
        password.group, confirmLabel, status, actions
      );
      dialog.append(dialogForm);
      cancel.addEventListener('click', () => dialog.close()); // запрос при отмене не отправляется

      const refresh = () => { submit.disabled = !(password.input.value && confirmBox.checked); };
      password.input.addEventListener('input', refresh);
      confirmBox.addEventListener('change', refresh);

      dialogForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        cancel.disabled = true;
        status.dataset.error = 'false';
        status.textContent = 'Удаление…';
        try {
          await deleteAccount(password.input.value);
          // чистим сеанс только после ответа 204
          localStorage.removeItem('access_token');
          dialog.close();
          window.dispatchEvent(new CustomEvent('auth-expired', { detail: { message: 'Аккаунт удалён.' } }));
          document.querySelector('.menu-item[data-page="dashboard"]')?.click();
        } catch (error) {
          status.dataset.error = 'true';
          status.textContent = error.message; // неверный пароль: данные остаются на месте
          cancel.disabled = false;
          refresh();
        }
      });
    });
  });

  load();
}
