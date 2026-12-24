import { previewImport, confirmImport, loadImports, cancelImport, loadCategories } from './api.js';
import { refreshNotifications } from './notifications.js';
import { icon } from './icons.js';
import { el } from './dom.js';
import { money, formatDate } from './format.js';

const MAX_SIZE = 5 * 1024 * 1024;
const ALLOWED = ['csv', 'xlsx', 'pdf'];

const SKIP_REASONS = {
  duplicate: 'Пропущена: дубликат',
  transfer: 'Пропущена: перевод между своими счетами'
};
const STATUS_LABELS = { confirmed: 'Загружено', cancelled: 'Отменено', preview: 'Черновик' };

const dateTime = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
});

const SKELETON = `
  <div class="import-page">
    <section class="card import-card">
      <div class="import-drop" id="import-drop">
        <span class="import-drop-icon" data-icon="file-text"></span>
        <h3>Перетащите файл сюда или выберите на компьютере</h3>
        <p>Форматы CSV, XLSX и PDF с текстом (без пароля) до 5 МБ, не более 1000 операций в рублях. Сканы не поддерживаются.</p>
        <button class="btn-primary" id="import-browse" type="button">Обзор файлов</button>
        <input type="file" id="import-file" accept=".csv,.xlsx,.pdf" hidden>
      </div>
      <label class="import-toggle">
        <input type="checkbox" id="import-unsigned">
        <span>Суммы без знака считать расходами</span>
      </label>
      <p class="page-hint">Включите, если в выписке только расходы и суммы указаны без минуса.</p>
      <p class="page-status" id="import-status" role="status"></p>
    </section>

    <section class="card import-preview" id="import-preview" hidden>
      <div class="import-preview-head">
        <h3 class="section-title" id="import-preview-title">Предпросмотр</h3>
        <p class="page-hint">Баланс изменится только после подтверждения. Предпросмотр действует один час.</p>
      </div>
      <div class="import-summary" id="import-summary"></div>
      <div class="table-scroll">
        <table class="import-table">
          <thead>
            <tr><th scope="col"><span class="visually-hidden">Выбрать</span></th><th scope="col">Дата</th><th scope="col">Описание</th><th scope="col">Категория</th><th scope="col">Тип</th><th scope="col" class="num">Сумма</th></tr>
          </thead>
          <tbody id="import-rows"></tbody>
        </table>
      </div>
      <p class="page-status" id="import-preview-status" role="status"></p>
      <div class="editor-actions">
        <button class="btn-gray" id="import-discard" type="button">Отменить</button>
        <button class="btn-primary" id="import-confirm" type="button">Подтвердить импорт</button>
      </div>
    </section>

    <section class="card import-result" id="import-result" hidden></section>

    <section>
      <h3 class="section-title">История импорта</h3>
      <div class="card table-card">
        <div class="table-scroll">
          <table class="import-table">
            <thead>
              <tr><th scope="col">Дата загрузки</th><th scope="col">Формат</th><th scope="col" class="num">Операций</th><th scope="col" class="num">Доходы</th><th scope="col" class="num">Расходы</th><th scope="col">Статус</th><th scope="col">Действие</th></tr>
            </thead>
            <tbody id="import-history"></tbody>
          </table>
        </div>
        <p class="page-status" id="import-history-status" role="status"></p>
      </div>
    </section>
  </div>
`;

// Деньги считаем в копейках, чтобы не копить ошибки округления
const cents = (value) => Math.round(Number(value) * 100);

export function showImports(container, refreshDashboard = () => {}) {
  container.innerHTML = SKELETON;
  const q = (selector) => container.querySelector(selector);
  q('[data-icon="file-text"]').append(icon('file-text', 40));

  const drop = q('#import-drop');
  const fileInput = q('#import-file');
  const browse = q('#import-browse');
  const unsigned = q('#import-unsigned');
  const status = q('#import-status');
  const previewCard = q('#import-preview');
  const previewStatus = q('#import-preview-status');
  const rowsBody = q('#import-rows');
  const summary = q('#import-summary');
  const confirmButton = q('#import-confirm');
  const discardButton = q('#import-discard');
  const result = q('#import-result');
  const historyBody = q('#import-history');
  const historyStatus = q('#import-history-status');

  let file = null;
  let preview = null;          // ответ POST /imports/preview
  let selected = new Set();    // line строк, которые останутся при подтверждении
  let categoryNames = null;    // id → название
  let busy = false;

  function setStatus(element, text, error = false) {
    element.textContent = text;
    element.dataset.error = String(error);
  }

  function setBusy(value) {
    busy = value;
    browse.disabled = value;
    unsigned.disabled = value;
    confirmButton.disabled = value || selected.size === 0;
    discardButton.disabled = value;
  }

  async function ensureCategories() {
    if (categoryNames) return;
    try {
      const items = await loadCategories();
      categoryNames = new Map(items.map(item => [item.id, item.name]));
    } catch {
      categoryNames = new Map(); // без названий покажем «Без категории»
    }
  }

  // --- Итоги предпросмотра ---
  function renderSummary() {
    let income = 0;
    let expense = 0;
    for (const row of preview.rows) {
      if (!selected.has(row.line)) continue;
      if (row.type === 'income') income += cents(row.amount);
      else expense += cents(row.amount);
    }
    const change = income - expense;
    const sign = change > 0 ? '+' : change < 0 ? '−' : '';
    const tiles = [
      ['Операций', String(selected.size)],
      ['Доходы', money(income / 100)],
      ['Расходы', money(expense / 100)],
      ['Изменение баланса', `${sign}${money(Math.abs(change) / 100)}`]
    ];
    summary.replaceChildren(...tiles.map(([label, value]) => {
      const tile = el('div', 'import-tile');
      tile.append(el('span', '', label), el('strong', '', value));
      return tile;
    }));
    confirmButton.disabled = busy || selected.size === 0;
  }

  function renderRows() {
    rowsBody.replaceChildren(...preview.rows.map((row) => {
      const tr = el('tr', row.skip_reason ? 'skipped' : '');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = selected.has(row.line);
      check.disabled = Boolean(row.skip_reason);
      check.setAttribute('aria-label', `Строка ${row.line}: ${row.description}`);
      check.addEventListener('change', () => {
        if (check.checked) selected.add(row.line);
        else selected.delete(row.line);
        renderSummary();
      });
      const first = el('td');
      first.append(check);

      const isIncome = row.type === 'income';
      const description = el('td', 'import-desc');
      description.append(el('span', '', row.description));
      if (row.skip_reason) description.append(el('small', 'import-skip', SKIP_REASONS[row.skip_reason] || 'Пропущена'));

      const category = row.category_id === null || row.category_id === undefined
        ? 'Без категории'
        : (categoryNames.get(row.category_id) || 'Без категории');
      const amount = el('td', `num operation-amount ${row.type}`, `${isIncome ? '+' : '−'}${money(row.amount)}`);
      tr.append(first, el('td', '', formatDate(row.date)), description, el('td', '', category), el('td', '', isIncome ? 'Доход' : 'Расход'), amount);
      return tr;
    }));
  }

  function showPreview(data) {
    preview = data;
    selected = new Set(data.rows.filter(row => !row.skip_reason).map(row => row.line));
    result.hidden = true;
    previewCard.hidden = false;
    q('#import-preview-title').textContent = file ? `Предпросмотр: ${file.name}` : 'Предпросмотр';
    setStatus(previewStatus, data.rows.length ? '' : 'В файле не найдено операций.');
    renderRows();
    renderSummary();
    previewCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function resetPreview() {
    preview = null;
    selected = new Set();
    previewCard.hidden = true;
    rowsBody.replaceChildren();
    setStatus(previewStatus, '');
  }

  // Ошибки по статусам из инструкции
  function describeError(error) {
    if (error.status === 401) return 'Сессия закончилась. Войдите в аккаунт заново.';
    if (error.status === 404 || error.status === 410) return 'Предпросмотр устарел или не найден. Загрузите файл повторно.';
    return error.message;
  }

  // --- Загрузка файла ---
  function validate(candidate) {
    const extension = candidate.name.split('.').pop().toLowerCase();
    if (!ALLOWED.includes(extension)) return 'Поддерживаются только файлы CSV, XLSX и PDF.';
    if (candidate.size > MAX_SIZE) return 'Файл больше 5 МБ.';
    if (candidate.size === 0) return 'Файл пустой.';
    return '';
  }

  async function discardDraft(id) {
    try {
      await cancelImport(id);
    } catch {
      // черновик и так истечёт через час
    }
  }

  async function startPreview(candidate) {
    if (busy) return;
    const problem = validate(candidate);
    if (problem) return setStatus(status, problem, true);

    file = candidate;
    const previous = preview;
    setBusy(true);
    setStatus(status, 'Анализируем файл…');
    try {
      await ensureCategories();
      const data = await previewImport(file, unsigned.checked);
      if (previous) discardDraft(previous.id);
      setStatus(status, '');
      showPreview(data);
    } catch (error) {
      setStatus(status, describeError(error), true);
    } finally {
      setBusy(false);
      fileInput.value = '';
    }
  }

  browse.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    if (fileInput.files[0]) startPreview(fileInput.files[0]);
  });
  unsigned.addEventListener('change', () => {
    // при смене переключателя повторяем загрузку того же файла с новым параметром
    if (file && preview) startPreview(file);
  });
  for (const type of ['dragenter', 'dragover']) {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.add('drop-active');
    });
  }
  for (const type of ['dragleave', 'drop']) {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.remove('drop-active');
    });
  }
  drop.addEventListener('drop', (event) => {
    const dropped = event.dataTransfer?.files?.[0];
    if (dropped) startPreview(dropped);
  });

  // --- Подтверждение и сброс ---
  confirmButton.addEventListener('click', async () => {
    if (busy || !preview || selected.size === 0) return;
    // отправляем line снятых пользователем строк (не индексы массива); пропущенные сервер отсеивает сам
    const excluded = preview.rows
      .filter(row => !row.skip_reason && !selected.has(row.line))
      .map(row => row.line);

    setBusy(true);
    setStatus(previewStatus, 'Добавляем операции…');
    try {
      const done = await confirmImport(preview.id, excluded);
      resetPreview();
      file = null;
      showResult(done);
      afterChange();
    } catch (error) {
      if (error.status === 404 || error.status === 410) {
        // предпросмотр устарел: скрываем его и просим загрузить файл заново
        resetPreview();
        file = null;
        setStatus(status, describeError(error), true);
        status.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        setStatus(previewStatus, describeError(error), true);
      }
      // при 409 (например, не хватает средств) данные могли измениться — обновим историю и баланс
      if (error.status === 409) afterChange();
    } finally {
      setBusy(false);
    }
  });

  discardButton.addEventListener('click', async () => {
    if (busy || !preview) return;
    setBusy(true);
    try {
      await cancelImport(preview.id);
      resetPreview();
      file = null;
      setStatus(status, 'Предпросмотр сброшен.');
    } catch (error) {
      if (error.status === 404 || error.status === 410) {
        resetPreview();
        file = null;
      } else {
        setStatus(previewStatus, describeError(error), true);
      }
    } finally {
      setBusy(false);
    }
  });

  function showResult(done) {
    result.hidden = false;
    result.replaceChildren(
      el('h3', 'section-title', 'Импорт выполнен'),
      el('p', '', `Добавлено операций: ${done.count}. Доходы: ${money(done.income)}, расходы: ${money(done.expense)}.`)
    );
  }

  // После подтверждения и отмены: история, баланс/дашборд и уведомления. Операции и достижения
  // загружаются заново при открытии своих вкладок.
  function afterChange() {
    loadHistory();
    refreshDashboard();
    refreshNotifications();
  }

  // --- История ---
  function historyRow(item) {
    const tr = el('tr');
    const actionCell = el('td');
    if (item.status !== 'cancelled') {
      const cancel = el('button', 'link-btn', item.status === 'confirmed' ? 'Отменить импорт' : 'Сбросить');
      cancel.type = 'button';
      cancel.addEventListener('click', () => cancelHistoryItem(item, cancel));
      actionCell.append(cancel);
    }
    const state = el('span', `pill pill-${item.status}`, STATUS_LABELS[item.status] || item.status);
    const statusCell = el('td');
    statusCell.append(state);
    tr.append(
      el('td', '', dateTime.format(new Date(item.created_at))),
      el('td', '', String(item.format).toUpperCase()),
      el('td', 'num', String(item.count)),
      el('td', 'num', money(item.income)),
      el('td', 'num', money(item.expense)),
      statusCell,
      actionCell
    );
    return tr;
  }

  async function cancelHistoryItem(item, button) {
    if (busy) return;
    const confirmed = item.status !== 'confirmed' || window.confirm(
      'Отменить этот импорт?\n\nОперации, добавленные из выписки, будут удалены, а баланс пересчитан.'
    );
    if (!confirmed) return;

    button.disabled = true;
    setStatus(historyStatus, 'Отмена импорта…');
    try {
      await cancelImport(item.id);
      setStatus(historyStatus, 'Импорт отменён.');
      afterChange();
    } catch (error) {
      button.disabled = false;
      setStatus(historyStatus, describeError(error), true);
      // 409 (например, после отмены баланс ушёл бы в минус) или 404 — список мог устареть
      if (error.status === 409 || error.status === 404) loadHistory(false);
    }
  }

  async function loadHistory(clearStatus = true) {
    if (clearStatus) setStatus(historyStatus, 'Загрузка истории…');
    try {
      const items = await loadImports();
      historyBody.replaceChildren(...items.map(historyRow));
      if (clearStatus) setStatus(historyStatus, items.length ? '' : 'Импортов пока не было.');
    } catch (error) {
      setStatus(historyStatus, error.message, true);
      const retry = el('button', 'card-retry', 'Повторить');
      retry.type = 'button';
      retry.addEventListener('click', () => loadHistory());
      historyStatus.append(' ', retry);
    }
  }

  setBusy(false);
  loadHistory();
}
