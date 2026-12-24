import { createOperation, loadCategories, loadOperations, updateOperationCategory } from './api.js';
import { money } from './format.js';
import { takePending } from './navigation.js';

const pageSize = 25;
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });

function today() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function fillCategoryOptions(select, categories, type, allowAuto = false) {
  select.replaceChildren();
  if (allowAuto) select.add(new Option('Автоматически', 'auto'));
  select.add(new Option('Без категории', ''));
  for (const item of categories) {
    if (item.type === type) select.add(new Option(item.name, item.id));
  }
}

function categoryEditor(operation, categories, showCategory) {
  const template = document.getElementById('operation-category-editor');
  const editor = template.content.firstElementChild.cloneNode(true);
  const form = editor.querySelector('form');
  const select = form.elements.namedItem('category_id');
  const button = form.querySelector('button');
  const message = form.querySelector('[role="status"]');
  const summary = editor.querySelector('summary');
  summary.setAttribute('aria-label', `Изменить категорию: ${operation.description || dateFormat.format(new Date(operation.date))}`);

  fillCategoryOptions(select, categories, operation.type);
  const currentCategory = String(operation.category_id ?? '');
  if ([...select.options].some(option => option.value === currentCategory)) select.value = currentCategory;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;

    const categoryId = select.value ? Number(select.value) : null;
    button.disabled = select.disabled = true;
    message.dataset.error = 'false';
    message.textContent = 'Сохранение…';
    try {
      const updated = await updateOperationCategory(operation.id, categoryId);
      showCategory(updated.category);
      message.textContent = 'Категория сохранена.';
    } catch (error) {
      message.dataset.error = 'true';
      message.textContent = error.message;
    } finally {
      button.disabled = select.disabled = false;
    }
  });
  return editor;
}

function operationRow(operation, categories) {
  const row = document.createElement('li');
  const name = document.createElement('strong');
  const details = document.createElement('span');
  const amount = document.createElement('strong');
  const isIncome = operation.type === 'income';
  const type = isIncome ? 'Доход' : 'Расход';
  const date = dateFormat.format(new Date(operation.date));

  function showCategory(category) {
    details.textContent = `${date} · ${category?.name || 'Без категории'}`;
  }

  name.textContent = operation.description || type;
  details.className = 'operation-details';
  showCategory(operation.category);
  amount.className = `operation-amount ${operation.type}`;
  amount.textContent = `${isIncome ? '+' : '−'}${money(operation.amount)}`;
  row.dataset.id = operation.id;
  row.append(name, amount, details);
  if (categories) row.append(categoryEditor(operation, categories, showCategory));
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
  let categories = null;
  let nextOffset = 0;
  let historyRequest = 0;
  // Переход из уведомления: id операции, которую нужно найти и подсветить
  const focus = takePending('operations');
  let focusId = focus?.id ?? null;
  const size = focusId === null ? pageSize : 100;

  // Операции приходят постранично — если записи нет на загруженной странице, берём следующую
  function highlightOperation() {
    if (focusId === null) return false;
    const row = list.querySelector(`[data-id="${focusId}"]`);
    if (!row) return false;
    focusId = null;
    row.classList.add('is-highlighted');
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => row.classList.remove('is-highlighted'), 5000);
    return true;
  }

  function fillCategories() {
    fillCategoryOptions(category, categories, type.value, type.value === 'expense');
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
      const operations = await loadOperations(size + 1, nextOffset);
      if (request !== historyRequest) return;

      const page = operations.slice(0, size);
      list.append(...page.map(operation => operationRow(operation, categories)));
      nextOffset += page.length;
      historyStatus.textContent = nextOffset === 0 ? 'Операций пока нет.' : '';
      more.textContent = 'Показать ещё';
      more.hidden = operations.length <= size;
      if (focusId !== null && !highlightOperation()) {
        if (!more.hidden) return loadHistory();
        historyStatus.textContent = 'Операция из уведомления не найдена: возможно, она уже удалена.';
        focusId = null;
      }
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
  historyStatus.textContent = 'Загрузка операций…';
  loadCategories().then((items) => {
    categories = items;
    fillCategories();
    fields.disabled = false;
  }).catch((error) => {
    formStatus.dataset.error = 'true';
    formStatus.textContent = `Не удалось загрузить категории. ${error.message}`;
  }).finally(() => {
    if (form.isConnected) loadHistory();
  });

  type.addEventListener('change', fillCategories);
  more.addEventListener('click', () => loadHistory());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (fields.disabled) return;

    const values = Object.fromEntries(new FormData(form));
    if (values.category_id === 'auto') {
      delete values.category_id;
    } else {
      values.category_id = values.category_id ? Number(values.category_id) : null;
    }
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
}
