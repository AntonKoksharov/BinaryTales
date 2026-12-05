import { createOperation, loadCategories, loadOperations } from './api.js';

const pageSize = 25;
const currency = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' });
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });

function today() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function operationRow(operation) {
  const row = document.createElement('li');
  const name = document.createElement('strong');
  const details = document.createElement('span');
  const amount = document.createElement('strong');
  const isIncome = operation.type === 'income';
  const type = isIncome ? 'Доход' : 'Расход';

  name.textContent = operation.description || type;
  details.className = 'operation-details';
  details.textContent = `${dateFormat.format(new Date(operation.date))} · ${operation.category?.name || 'Без категории'}`;
  amount.className = `operation-amount ${operation.type}`;
  amount.textContent = `${isIncome ? '+' : '−'}${currency.format(operation.amount)}`;
  row.append(name, amount, details);
  return row;
}

export function showOperations(container, refreshDashboard) {
  const template = document.getElementById('operations-template');
  container.replaceChildren(template.content.cloneNode(true));

  const form = container.querySelector('#operation-form');
  const fields = form.querySelector('fieldset');
  const type = form.elements.namedItem('type');
  const category = form.elements.namedItem('category_id');
  const formStatus = container.querySelector('#operation-status');
  const list = container.querySelector('#operation-list');
  const historyStatus = container.querySelector('#operation-history-status');
  const more = container.querySelector('#operation-more');
  let categories = [];
  let nextOffset = 0;
  let historyRequest = 0;

  function fillCategories() {
    category.replaceChildren(new Option('Без категории', ''));
    for (const item of categories) {
      if (item.type === type.value) category.add(new Option(item.name, item.id));
    }
  }

  async function loadHistory(reset = false) {
    if (reset) {
      nextOffset = 0;
      list.replaceChildren();
    }
    const request = ++historyRequest;
    historyStatus.dataset.error = 'false';
    historyStatus.textContent = 'Загрузка операций…';
    more.disabled = true;

    try {
      const operations = await loadOperations(pageSize + 1, nextOffset);
      if (request !== historyRequest) return;

      const page = operations.slice(0, pageSize);
      list.append(...page.map(operationRow));
      nextOffset += page.length;
      historyStatus.textContent = nextOffset === 0 ? 'Операций пока нет.' : '';
      more.textContent = 'Показать ещё';
      more.hidden = operations.length <= pageSize;
    } catch (error) {
      if (request !== historyRequest) return;
      historyStatus.dataset.error = 'true';
      historyStatus.textContent = error.message;
      more.hidden = false;
      more.textContent = 'Повторить';
    } finally {
      if (request === historyRequest) more.disabled = false;
    }
  }

  form.elements.namedItem('date').value = today();
  loadCategories().then((items) => {
    categories = items;
    fillCategories();
    fields.disabled = false;
  }).catch((error) => {
    formStatus.dataset.error = 'true';
    formStatus.textContent = `Не удалось загрузить категории. ${error.message}`;
  });

  type.addEventListener('change', fillCategories);
  more.addEventListener('click', () => loadHistory());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (fields.disabled) return;

    const values = Object.fromEntries(new FormData(form));
    values.category_id = values.category_id ? Number(values.category_id) : null;
    values.description = values.description.trim();
    fields.disabled = true;
    formStatus.dataset.error = 'false';
    formStatus.textContent = 'Сохранение…';

    try {
      await createOperation(values);
      form.elements.namedItem('amount').value = '';
      form.elements.namedItem('description').value = '';
      formStatus.textContent = 'Операция добавлена.';
      if (form.isConnected) loadHistory(true);
      refreshDashboard();
    } catch (error) {
      formStatus.dataset.error = 'true';
      formStatus.textContent = error.message;
    } finally {
      fields.disabled = false;
    }
  });

  loadHistory();
}
