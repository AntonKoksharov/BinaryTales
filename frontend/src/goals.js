import { loadGoals, createGoal, depositToGoal } from './api.js';
import { icon } from './icons.js';
import { el } from './dom.js';
import { money } from './format.js';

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
      <h3 class="section-title">Новая цель</h3>
      <div class="goal-form-grid">
        <div class="input-group"><label for="goal-title">Название</label><input id="goal-title" maxlength="100" required></div>
        <div class="input-group"><label for="goal-target">Нужная сумма, ₽</label><input id="goal-target" type="number" min="0.01" step="0.01" required></div>
        <div class="input-group"><label for="goal-current">Уже накоплено, ₽</label><input id="goal-current" type="number" min="0" step="0.01" value="0"></div>
        <div class="input-group"><label for="goal-monthly">Ежемесячный взнос, ₽</label><input id="goal-monthly" type="number" min="0" step="0.01" value="0"></div>
        <div class="input-group"><label for="goal-deadline">Срок</label><input id="goal-deadline" type="date"></div>
      </div>
      <p class="page-status" id="goal-form-status" role="status"></p>
      <div class="editor-actions">
        <button class="btn-gray" id="goal-cancel" type="button">Отмена</button>
        <button class="btn-primary" type="submit">Создать цель</button>
      </div>
    </form>
    <p class="page-status" id="goals-status" role="status"></p>
    <div class="goals-grid" id="goals-grid"></div>
  </div>
`;

const ICON_RULES = [
  [/отпуск|путешеств|поездк|тур/i, 'send'],
  [/ноутбук|компьютер|телефон|техник/i, 'laptop'],
  [/авто|машин|шин/i, 'car'],
  [/ипотек|квартир|дом|жиль/i, 'home'],
  [/инвест|вложен|бизнес/i, 'trending-up'],
  [/подушк|безопас|резерв/i, 'shield']
];
const goalIcon = (title) => (ICON_RULES.find(([pattern]) => pattern.test(title)) || [null, 'target'])[1];

function plural(number, one, few, many) {
  const mod100 = number % 100;
  const mod10 = number % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

function monthsLeft(deadline) {
  const [year, month, day] = deadline.split('-').map(Number);
  const now = new Date();
  let months = (year - now.getFullYear()) * 12 + (month - 1 - now.getMonth());
  if (day < now.getDate()) months -= 1;
  return months;
}

function goalNote(goal, done) {
  if (done) return 'Цель достигнута';
  if (Number(goal.monthly_payment) > 0) return `Ежемесячный взнос: ${money(goal.monthly_payment)}`;
  if (goal.deadline) {
    const left = monthsLeft(goal.deadline);
    if (left < 0) return 'Срок истёк';
    return `Осталось: ${left} ${plural(left, 'месяц', 'месяца', 'месяцев')}`;
  }
  return 'Срок не задан';
}

export function showGoals(container) {
  container.innerHTML = SKELETON;
  const q = (selector) => container.querySelector(selector);
  const grid = q('#goals-grid');
  const status = q('#goals-status');
  const form = q('#goal-form');
  const formStatus = q('#goal-form-status');
  let goals = [];

  const isDone = (goal) => Number(goal.current_amount) >= Number(goal.target_amount);

  function setStatus(element, text, error = false) {
    element.textContent = text;
    element.dataset.error = String(error);
  }

  function card(goal) {
    const done = isDone(goal);
    const percent = done ? 100 : Math.min(99, Math.floor(goal.progress_percent));
    const node = el('article', 'goal-card');
    const head = el('div', 'goal-head');
    const badge = el('span', 'goal-icon');
    badge.append(icon(goalIcon(goal.title), 20));
    head.append(badge, el('h3', 'goal-title', goal.title));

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

    const foot = el('div', 'goal-foot');
    foot.append(el('span', 'goal-note', goalNote(goal, done)));

    node.append(head, amounts, track, foot);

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
        } catch (error) {
          setStatus(message, error.message, true);
          submit.disabled = false;
        }
      });
    }
    return node;
  }

  function render() {
    const filter = q('#goal-filter').value;
    const visible = goals.filter(goal => filter === 'all' || (filter === 'done') === isDone(goal));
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
      const retry = el('button', 'card-retry', 'Повторить');
      retry.type = 'button';
      retry.addEventListener('click', load);
      status.append(' ', retry);
    }
  }

  q('#goal-filter').addEventListener('change', render);
  q('#goal-add').addEventListener('click', () => {
    form.hidden = !form.hidden;
    if (!form.hidden) q('#goal-title').focus();
  });
  q('#goal-cancel').addEventListener('click', () => {
    form.hidden = true;
    form.reset();
    setStatus(formStatus, '');
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const title = q('#goal-title').value.trim();
    const target = Number(q('#goal-target').value);
    if (!title) return setStatus(formStatus, 'Введите название цели.', true);
    if (!(target > 0)) return setStatus(formStatus, 'Сумма цели должна быть больше нуля.', true);

    submit.disabled = true;
    setStatus(formStatus, 'Сохранение…');
    try {
      const created = await createGoal({
        title,
        target_amount: target,
        current_amount: Number(q('#goal-current').value) || 0,
        monthly_payment: Number(q('#goal-monthly').value) || 0,
        deadline: q('#goal-deadline').value || null
      });
      goals.push(created);
      form.reset();
      form.hidden = true;
      setStatus(formStatus, '');
      render();
    } catch (error) {
      setStatus(formStatus, error.message, true);
    } finally {
      submit.disabled = false;
    }
  });

  load();
}
