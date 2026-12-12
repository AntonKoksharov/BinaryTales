import { loadCategories, createCategory } from './api.js';
import { icon, CATEGORY_ICONS } from './icons.js';
import { el } from './dom.js';

const DEFAULT_COLOR = '#194E9F';
const safeColor = (color) => (/^#[0-9a-f]{6}$/i.test(color || '') ? color : DEFAULT_COLOR);

const SKELETON = `
  <div class="categories-page">
    <p class="page-subtitle">Настройка классификации: управляйте категориями и ключевыми словами для авто-распределения</p>
    <div class="page-toolbar">
      <label class="search-field">
        <span class="search-field-icon" data-icon="search"></span>
        <input type="search" id="cat-search" placeholder="Поиск по категориям" autocomplete="off">
      </label>
      <button class="btn-primary" id="cat-add" type="button">+ Добавить категорию</button>
    </div>
    <div class="cat-layout">
      <section>
        <h3 class="section-title">Список категорий расходов</h3>
        <ul class="cat-list" id="cat-list"></ul>
        <p class="page-status" id="cat-status" role="status"></p>
      </section>
      <section>
        <h3 class="section-title" id="cat-edit-title"></h3>
        <form class="card cat-editor" id="cat-editor" novalidate>
          <h4 class="editor-title">Настройки категории</h4>
          <div class="input-group">
            <label for="cat-name">Название категории</label>
            <input type="text" id="cat-name" maxlength="50" required>
          </div>
          <fieldset class="icon-picker">
            <legend>Категория иконок</legend>
            <div class="icon-grid" id="cat-icons"></div>
          </fieldset>
          <div class="editor-row">
            <div class="input-group">
              <label for="cat-color">Цвет</label>
              <input type="color" id="cat-color" value="#194E9F">
            </div>
            <div class="input-group">
              <label for="cat-limit">Месячный лимит, ₽</label>
              <input type="number" id="cat-limit" min="0" step="0.01" value="0">
            </div>
          </div>
          <h4 class="editor-title">Ключевые слова для автоматического распознавания</h4>
          <p class="page-hint" id="cat-keywords-hint"></p>
          <div class="chips" id="cat-chips"></div>
          <div class="keyword-add">
            <input type="text" id="cat-keyword" placeholder="Добавить ключевое слово…" maxlength="40" autocomplete="off">
            <button class="btn-gray" id="cat-keyword-add" type="button">Добавить</button>
          </div>
          <p class="page-hint">Ключевые слова пока задаются на сервере в коде и не сохраняются через API — здесь только макет.</p>
          <p class="page-status" id="cat-editor-status" role="status"></p>
          <div class="editor-actions">
            <button class="btn-gray" id="cat-cancel" type="button">Отмена</button>
            <button class="btn-primary" id="cat-save" type="submit">Сохранить изменения</button>
          </div>
        </form>
      </section>
    </div>
  </div>
`;

export function showCategories(container) {
  container.innerHTML = SKELETON;
  const q = (selector) => container.querySelector(selector);
  container.querySelector('[data-icon="search"]').append(icon('search', 16));

  const list = q('#cat-list');
  const listStatus = q('#cat-status');
  const form = q('#cat-editor');
  const nameInput = q('#cat-name');
  const colorInput = q('#cat-color');
  const limitInput = q('#cat-limit');
  const iconGrid = q('#cat-icons');
  const chips = q('#cat-chips');
  const keywordInput = q('#cat-keyword');
  const editorStatus = q('#cat-editor-status');
  const saveButton = q('#cat-save');
  const keywordsByCategory = new Map();

  let categories = [];
  let selectedId = null; // null — режим создания новой категории
  let keywords = [];

  for (const name of CATEGORY_ICONS) {
    const option = el('label', 'icon-option');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'icon';
    radio.value = name;
    radio.setAttribute('aria-label', name);
    const face = el('span', 'icon-option-face');
    face.append(icon(name, 20));
    option.append(radio, face);
    iconGrid.append(option);
  }

  const selectedCategory = () => categories.find(item => item.id === selectedId) || null;

  function setStatus(element, text, error = false) {
    element.textContent = text;
    element.dataset.error = String(error);
  }

  function renderChips() {
    chips.replaceChildren(...keywords.map((word, index) => {
      const chip = el('span', 'chip', word);
      const remove = el('button', 'chip-remove', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Удалить слово ${word}`);
      remove.addEventListener('click', () => {
        keywords.splice(index, 1);
        renderChips();
      });
      chip.append(remove);
      return chip;
    }));
  }

  function renderList() {
    const query = q('#cat-search').value.trim().toLowerCase();
    const visible = categories.filter(item => item.name.toLowerCase().includes(query));
    list.replaceChildren(...visible.map(item => {
      const row = el('li', `cat-row${item.id === selectedId ? ' active' : ''}`);
      const main = el('button', 'cat-row-main');
      const badge = el('span', 'cat-icon');
      const color = safeColor(item.color);
      badge.style.color = color;
      badge.style.background = `${color}1F`;
      badge.append(icon(item.icon, 18));
      main.type = 'button';
      main.append(badge, el('span', 'cat-name', item.name));
      main.addEventListener('click', () => selectCategory(item.id));

      const edit = el('button', 'icon-btn');
      edit.type = 'button';
      edit.setAttribute('aria-label', `Изменить категорию ${item.name}`);
      edit.append(icon('edit', 16));
      edit.addEventListener('click', () => selectCategory(item.id));

      const remove = el('button', 'icon-btn');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Удалить категорию ${item.name}`);
      remove.append(icon('trash', 16));
      remove.addEventListener('click', () => {
        setStatus(listStatus, 'Удаление категорий пока недоступно: на бэкенде нет DELETE /categories/{id}.', true);
      });
      row.append(main, edit, remove);
      return row;
    }));
    if (visible.length === 0 && categories.length > 0) {
      list.append(el('li', 'cat-empty', 'Ничего не найдено.'));
    }
  }

  function fillEditor() {
    const category = selectedCategory();
    q('#cat-edit-title').textContent = category ? `Редактирование: ${category.name}` : 'Новая категория';
    q('#cat-keywords-hint').textContent = `Транзакции с этими словами будут автоматически попадать в «${category ? category.name : 'новую категорию'}»`;
    saveButton.textContent = category ? 'Сохранить изменения' : 'Добавить категорию';
    nameInput.value = category ? category.name : '';
    colorInput.value = safeColor(category?.color);
    limitInput.value = category ? Number(category.monthly_limit) || 0 : 0;
    const iconName = category ? category.icon : 'tag';
    for (const radio of iconGrid.querySelectorAll('input')) radio.checked = radio.value === iconName;
    keywords = category ? (keywordsByCategory.get(category.id) || []) : [];
    keywordInput.value = '';
    setStatus(editorStatus, '');
    renderChips();
  }

  function selectCategory(id) {
    selectedId = id;
    setStatus(listStatus, '');
    renderList();
    fillEditor();
  }

  function addKeyword() {
    const word = keywordInput.value.trim().toLowerCase();
    if (word && !keywords.includes(word)) keywords.push(word);
    keywordInput.value = '';
    renderChips();
    keywordInput.focus();
  }

  q('#cat-search').addEventListener('input', renderList);
  q('#cat-add').addEventListener('click', () => {
    selectedId = null;
    renderList();
    fillEditor();
    nameInput.focus();
  });
  q('#cat-keyword-add').addEventListener('click', addKeyword);
  keywordInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addKeyword();
    }
  });
  q('#cat-cancel').addEventListener('click', () => {
    if (selectedId === null && categories.length) selectedId = categories[0].id;
    renderList();
    fillEditor();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saveButton.disabled) return;

    if (selectedId !== null) {
      keywordsByCategory.set(selectedId, [...keywords]);
      setStatus(editorStatus, 'Изменение существующих категорий пока недоступно: на бэкенде нет PUT /categories/{id}.', true);
      return;
    }

    const name = nameInput.value.trim();
    const limit = Number(limitInput.value);
    if (!name) return setStatus(editorStatus, 'Введите название категории.', true);
    if (!(limit >= 0)) return setStatus(editorStatus, 'Лимит не может быть отрицательным.', true);

    const chosen = iconGrid.querySelector('input:checked');
    saveButton.disabled = true;
    setStatus(editorStatus, 'Сохранение…');
    try {
      const created = await createCategory({
        name,
        type: 'expense',
        icon: chosen ? chosen.value : 'tag',
        color: colorInput.value,
        monthly_limit: limit
      });
      keywordsByCategory.set(created.id, [...keywords]);
      categories.push(created);
      selectCategory(created.id);
      setStatus(editorStatus, 'Категория добавлена.');
    } catch (error) {
      setStatus(editorStatus, error.message, true);
    } finally {
      saveButton.disabled = false;
    }
  });

  async function load() {
    setStatus(listStatus, 'Загрузка категорий…');
    try {
      categories = (await loadCategories()).filter(item => item.type === 'expense');
      setStatus(listStatus, categories.length ? '' : 'Категорий пока нет — добавьте первую.');
      selectedId = categories.length ? categories[0].id : null;
      renderList();
      fillEditor();
    } catch (error) {
      setStatus(listStatus, error.message, true);
      const retry = el('button', 'card-retry', 'Повторить');
      retry.type = 'button';
      retry.addEventListener('click', load);
      listStatus.append(' ', retry);
      fillEditor();
    }
  }

  fillEditor();
  load();
}
