import { loadGoals, createGoal, updateGoal, deleteGoal, depositToGoal } from './api.js';
import { icon, hasIcon } from './icons.js';
import { el } from './dom.js';
import { money, formatDate } from './format.js';
import { refreshNotifications } from './notifications.js';

// Иконки, которые принимает бэкенд (добавь сюда новые, когда бэкендер расширит список)
const GOAL_ICONS = ['target', 'car', 'laptop', 'home'];

const SKELETON = `
  <div class="goals-page">
    <div class="page-toolbar">
      <button class="btn-primary" id="goal-add" type="button">+ Добавить цель</button>
      <label class="select-field">
        <span class="visually-hidden">Фильтр целей</span>
        <select id="goal-filter">
          <option value="all">Все цели</option>
          <option value="active">Активные</option>
          <option value="done">Достигнутые</option>
        </select>
      </label>
    </div>
    <form class="card goal-form" id="goal-form" hidden novalidate>
      <h3 class="section-title" id="goal-form-title">Новая цель</h3>
      <div class="goal-form-grid">
        <div class="input-group"><label for="goal-title">Название</label><input id="goal-title" maxlength="100" required></div>
        <div class="input-group"><label for="goal-target">Нужная сумма, ₽</label><input id="goal-target" type="number" min="0.01" step="0.01" required></div>
        <div class="input-group" id="goal-current-group"><label for="goal-current">Уже накоплено, ₽</label><input id="goal-current" type="number" min="0" step="0.01" value="0"></div>
        <div class="input-group"><label for="goal-monthly">Ежемесячный взнос, ₽</label><input id="goal-monthly" type="number" min="0" step="0.01" value="0"></div>
        <div class="input-group"><label for="goal-deadline">Срок</label><input id="goal-deadline" type="date"></div>
      </div>
      <fieldset class="icon-picker">
        <legend>Иконка</legend>
        <div class="icon-grid" id="goal-icons"></div>
      </fieldset>
      <p class="page-status" id="goal-form-status" role="status"></p>
      <div class="editor-actions">
        <button class="btn-gray" id="goal-cancel" type="button">Отмена</button>
        <button class="btn-primary" id="goal-submit" type="submit">Создать цель</button>
      </div>
    </form>
    <p class="page-status" id="goals-status" role="status"></p>
    <div class="goals-grid" id="goals-grid"></div>
  </div>
`;

export function showGoals(container) {
  container.innerHTML = SKELETON;
  const q = (selector) => container.querySelector(selector);
  const grid = q('#goals-grid');
  const status = q('#goals-status');
  const form = q('#goal-form');
  const formStatus = q('#goal-form-status');
  const submitButton = q('#goal-submit');
  const iconGrid = q('#goal-icons');
  let goals = [];
  let editingId = null; // null — форма создаёт новую цель

  for (const name of GOAL_ICONS) {
    const option = el('label', 'icon-option');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'goal-icon';
    radio.value = name;
    radio.setAttribute('aria-label', name);
    const face = el('span', 'icon-option-face');
    face.append(icon(name, 20));
    option.append(radio, face);
    iconGrid.append(option);
  }

  function setStatus(element, text, error = false) {
    element.textContent = text;
    element.dataset.error = String(error);
  }

  function setRetry(element, action) {
    const retry = el('button', 'card-retry', 'Повторить');
    retry.type = 'button';
    retry.addEventListener('click', action);
    element.append(' ', retry);
  }

  function chooseIcon(name) {
    for (const radio of iconGrid.querySelectorAll('input')) radio.checked = radio.value === name;
  }

  // --- Форма: создание и изменение ---
  function openForm(goal = null) {
    editingId = goal ? goal.id : null;
    q('#goal-form-title').textContent = goal ? 'Изменение цели' : 'Новая цель';
    submitButton.textContent = goal ? 'Сохранить' : 'Создать цель';
    // накопленную сумму задаём только при создании — в PUT её передавать нельзя
    q('#goal-current-group').hidden = Boolean(goal);
    q('#goal-title').value = goal ? goal.title : '';
    q('#goal-target').value = goal ? Number(goal.target_amount) : '';
    q('#goal-current').value = 0;
    q('#goal-monthly').value = goal ? Number(goal.monthly_payment) || 0 : 0;
    q('#goal-deadline').value = goal?.deadline || '';
    chooseIcon(goal && GOAL_ICONS.includes(goal.icon) ? goal.icon : 'target');
    setStatus(formStatus, '');
    form.hidden = false;
    q('#goal-title').focus();
  }

  function closeForm() {
    form.hidden = true;
    editingId = null;
    setStatus(formStatus, '');
  }

  // --- Карточка цели ---
  function card(goal) {
    const done = goal.is_achieved;
    const percent = done ? 100 : Math.min(99, Math.floor(goal.progress_percent));
    const node = el('article', 'goal-card');

    const head = el('div', 'goal-head');
    const badge = el('span', 'goal-icon');
    badge.append(icon(hasIcon(goal.icon) ? goal.icon : 'target', 20));
    const actions = el('div', 'goal-actions');
    const edit = el('button', 'icon-btn');
    edit.type = 'button';
    edit.setAttribute('aria-label', `Изменить цель ${goal.title}`);
    edit.append(icon('edit', 16));
    edit.addEventListener('click', () => openForm(goal));
    const remove = el('button', 'icon-btn');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Удалить цель ${goal.title}`);
    remove.append(icon('trash', 16));
    remove.addEventListener('click', () => removeGoal(goal));
    actions.append(edit, remove);
    head.append(badge, el('h3', 'goal-title', goal.title), actions);

    const amounts = el('div', 'goal-amounts');
    amounts.append(
      el('span', '', `${money(goal.current_amount)} из ${money(goal.target_amount)}`),
      el('strong', '', `${percent}%`)
    );

    const track = el('div', 'progress');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-valuenow', String(percent));
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    const bar = el('div', `progress-bar${done ? ' done' : ''}`);
    bar.style.width = `${percent}%`;
    track.append(bar);

    const meta = el('ul', 'goal-meta');
    const deadlineText = goal.deadline ? `Срок до ${formatDate(goal.deadline)}` : 'Без срока';
    if (done) {
      meta.append(el('li', 'reached', 'Цель достигнута'));
      meta.append(el('li', '', deadlineText));
    } else {
      meta.append(el('li', '', `Осталось накопить ${money(goal.remaining_amount)}`));
      meta.append(el('li', '', deadlineText));
      if (goal.is_overdue) meta.append(el('li', 'overdue', 'Срок истёк'));
      if (Number(goal.monthly_payment) > 0) meta.append(el('li', '', `План пользователя ${money(goal.monthly_payment)}/мес.`));
      if (goal.recommended_monthly_payment !== null && goal.recommended_monthly_payment !== undefined) {
        meta.append(el('li', '', `Рекомендуемый темп ${money(goal.recommended_monthly_payment)}/мес.`));
      }
    }

    const foot = el('div', 'goal-foot');
    node.append(head, amounts, track, meta, foot);

    if (!done) {
      const deposit = el('button', 'link-btn', 'Пополнить');
      deposit.type = 'button';
      const depositForm = el('form', 'deposit-form');
      depositForm.hidden = true;
      const amount = document.createElement('input');
      amount.type = 'number';
      amount.min = '0.01';
      amount.step = '0.01';
      amount.required = true;
      amount.placeholder = 'Сумма, ₽';
      amount.setAttribute('aria-label', `Сумма пополнения: ${goal.title}`);
      const submit = el('button', 'btn-primary', 'Пополнить');
      submit.type = 'submit';
      const message = el('p', 'page-status');
      message.setAttribute('role', 'status');
      depositForm.append(amount, submit, message);

      foot.append(deposit);
      node.append(depositForm);
      deposit.addEventListener('click', () => {
        depositForm.hidden = !depositForm.hidden;
        if (!depositForm.hidden) amount.focus();
      });
      depositForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const value = Number(amount.value);
        if (!(value > 0)) return setStatus(message, 'Введите сумму больше нуля.', true);
        submit.disabled = true;
        setStatus(message, 'Сохранение…');
        try {
          const updated = await depositToGoal(goal.id, value);
          goals = goals.map(item => (item.id === updated.id ? updated : item));
          render();
          refreshNotifications(); // цель могла быть выполнена
        } catch (error) {
          // при 409 бэкенд пишет причину в detail (например, не хватает денег на балансе)
          setStatus(message, error.message, true);
          submit.disabled = false;
        }
      });
    }
    return node;
  }

  async function removeGoal(goal) {
    const confirmed = window.confirm(
      `Удалить цель «${goal.title}»?\n\nНа баланс вернутся только внесённые взносы, с записью о списании. Начальная сумма, заданная при создании цели, не вернётся.`
    );
    if (!confirmed) return;
    setStatus(status, 'Удаление…');
    try {
      await deleteGoal(goal.id);
      await load();
      refreshNotifications();
    } catch (error) {
      setStatus(status, error.message, true);
    }
  }

  function render() {
    const filter = q('#goal-filter').value;
    const visible = goals.filter(goal => filter === 'all' || (filter === 'done') === goal.is_achieved);
    grid.replaceChildren(...visible.map(card));
    if (goals.length && visible.length === 0) setStatus(status, 'В этом разделе целей нет.');
    else if (goals.length) setStatus(status, '');
  }

  async function load() {
    setStatus(status, 'Загрузка целей…');
    try {
      goals = await loadGoals();
      setStatus(status, goals.length ? '' : 'Целей пока нет — добавьте первую.');
      render();
    } catch (error) {
      setStatus(status, error.message, true);
      setRetry(status, load);
    }
  }

  q('#goal-filter').addEventListener('change', render);
  q('#goal-add').addEventListener('click', () => {
    if (form.hidden || editingId !== null) openForm();
    else closeForm();
  });
  q('#goal-cancel').addEventListener('click', closeForm);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitButton.disabled) return;
    const title = q('#goal-title').value.trim();
    const target = Number(q('#goal-target').value);
    const monthly = Number(q('#goal-monthly').value) || 0;
    const chosen = iconGrid.querySelector('input:checked');
    if (!title) return setStatus(formStatus, 'Введите название цели.', true);
    if (!(target > 0)) return setStatus(formStatus, 'Сумма цели должна быть больше нуля.', true);
    if (monthly < 0) return setStatus(formStatus, 'Взнос не может быть отрицательным.', true);

    const goal = {
      title,
      icon: chosen ? chosen.value : 'target',
      target_amount: target,
      monthly_payment: monthly,
      deadline: q('#goal-deadline').value || null
    };

    submitButton.disabled = true;
    setStatus(formStatus, 'Сохранение…');
    try {
      if (editingId === null) {
        const created = await createGoal({ ...goal, current_amount: Number(q('#goal-current').value) || 0 });
        goals.push(created);
      } else {
        const updated = await updateGoal(editingId, goal); // в PUT всегда ровно пять полей
        goals = goals.map(item => (item.id === updated.id ? updated : item));
      }
      closeForm();
      render();
      refreshNotifications();
    } catch (error) {
      setStatus(formStatus, error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  load();
}
