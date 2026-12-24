import { loadCategories, createCategory, updateCategory, deleteCategory, addCategoryKeyword, deleteCategoryKeyword } from './api.js';
import { icon, CATEGORY_ICONS } from './icons.js';
import { el } from './dom.js';
import { takePending } from './navigation.js';

const DEFAULT_COLOR = '#194E9F';
const safeColor = (color) => (/^#[0-9a-f]{6}$/i.test(color || '') ? color : DEFAULT_COLOR);

const KEYWORD_TAKEN = 'Это слово уже занято: оно используется в одной из ваших категорий.';

function keywordsCount(number) {
  const mod100 = number % 100;
  const mod10 = number % 10;
  let form = 'ключевых слов';
  if (mod100 < 11 || mod100 > 14) {
    if (mod10 === 1) form = 'ключевое слово';
    else if (mod10 >= 2 && mod10 <= 4) form = 'ключевых слова';
  }
  return `${number} ${form}`;
}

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
        <p class="page-hint" id="cat-editor-empty" hidden>Выберите категорию слева или добавьте новую.</p>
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
          <p class="page-hint">Слова добавляются и удаляются сразу, без кнопки «Сохранить»; «Отмена» их не откатывает.</p>
          <div class="keyword-add">
            <input type="text" id="cat-keyword" placeholder="Добавить ключевое слово…" maxlength="80" autocomplete="off">
            <button class="btn-gray" id="cat-keyword-add" type="button">Добавить</button>
          </div>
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
  const emptyHint = q('#cat-editor-empty');
  const nameInput = q('#cat-name');
  const colorInput = q('#cat-color');
  const limitInput = q('#cat-limit');
  const iconGrid = q('#cat-icons');
  const chips = q('#cat-chips');
  const keywordInput = q('#cat-keyword');
  const keywordButton = q('#cat-keyword-add');
  const editorStatus = q('#cat-editor-status');
  const saveButton = q('#cat-save');

  let categories = [];
  let selectedId = null;   // null вместе с editorOpen — режим создания новой категории
  let editorOpen = true;
  let draftKeywords = [];  // слова новой категории, пока она не создана на сервере
  let busy = false;        // идёт запрос на изменение категории или слова
  const focus = takePending('categories'); // переход из уведомления о лимите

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
  const wordsOf = (category) => category?.keywords || [];

  function setStatus(element, text, error = false) {
    element.textContent = text;
    element.dataset.error = String(error);
  }

  function setBusy(value) {
    busy = value;
    saveButton.disabled = value;
    keywordButton.disabled = value;
  }

  function replaceCategory(updated) {
    categories = categories.map(item => (item.id === updated.id ? updated : item));
  }

  function renderChips() {
    const category = selectedCategory();
    const words = category ? wordsOf(category) : draftKeywords;
    chips.replaceChildren(...words.map((word) => {
      const chip = el('span', 'chip', word);
      const remove = el('button', 'chip-remove', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Удалить слово ${word}`);
      remove.addEventListener('click', () => removeKeyword(word));
      chip.append(remove);
      return chip;
    }));
  }

  function renderList() {
    const query = q('#cat-search').value.trim().toLowerCase();
    const visible = categories.filter(item => item.name.toLowerCase().includes(query));
    list.replaceChildren(...visible.map(item => {
      const row = el('li', `cat-row${item.id === selectedId && editorOpen ? ' active' : ''}`);
      const main = el('button', 'cat-row-main');
      const badge = el('span', 'cat-icon');
      const color = safeColor(item.color);
      badge.style.color = color;
      badge.style.background = `${color}1F`;
      badge.append(icon(item.icon, 18));
      main.type = 'button';
      main.append(badge, el('span', 'cat-name', item.name), el('span', 'cat-count', keywordsCount(wordsOf(item).length)));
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
      remove.addEventListener('click', () => removeCategory(item));
      row.append(main, edit, remove);
      return row;
    }));
    if (visible.length === 0 && categories.length > 0) {
      list.append(el('li', 'cat-empty', 'Ничего не найдено.'));
    }
  }

  function fillEditor() {
    form.hidden = !editorOpen;
    emptyHint.hidden = editorOpen;
    if (!editorOpen) {
      q('#cat-edit-title').textContent = '';
      return;
    }
    const category = selectedCategory();
    q('#cat-edit-title').textContent = category ? `Редактирование: ${category.name}` : 'Новая категория';
    q('#cat-keywords-hint').textContent = `Транзакции с этими словами будут автоматически попадать в «${category ? category.name : 'новую категорию'}»`;
    saveButton.textContent = category ? 'Сохранить изменения' : 'Добавить категорию';
    nameInput.value = category ? category.name : '';
    colorInput.value = safeColor(category?.color);
    limitInput.value = category ? Number(category.monthly_limit) || 0 : 0;
    const iconName = category ? category.icon : 'tag';
    for (const radio of iconGrid.querySelectorAll('input')) radio.checked = radio.value === iconName;
    keywordInput.value = '';
    setStatus(editorStatus, '');
    renderChips();
  }

  function selectCategory(id) {
    selectedId = id;
    editorOpen = true;
    setStatus(listStatus, '');
    renderList();
    fillEditor();
  }

  // --- Ключевые слова ---
  async function addKeyword() {
    const word = keywordInput.value.trim();
    if (!word || busy) return;
    const category = selectedCategory();

    if (!category) {
      const lower = word.toLowerCase();
      if (!draftKeywords.includes(lower)) draftKeywords.push(lower);
      keywordInput.value = '';
      renderChips();
      keywordInput.focus();
      return;
    }

    setBusy(true);
    try {
      const updated = await addCategoryKeyword(category.id, word);
      replaceCategory(updated);
      keywordInput.value = '';
      setStatus(editorStatus, '');
      renderList();
      if (selectedId === updated.id) renderChips();
    } catch (error) {
      setStatus(editorStatus, error.status === 409 ? KEYWORD_TAKEN : error.message, true);
    } finally {
      setBusy(false);
      keywordInput.focus();
    }
  }

  async function removeKeyword(word) {
    const category = selectedCategory();
    if (!category) {
      draftKeywords = draftKeywords.filter(item => item !== word);
      renderChips();
      return;
    }
    if (busy) return;

    setBusy(true);
    try {
      const updated = await deleteCategoryKeyword(category.id, word);
      replaceCategory(updated);
      setStatus(editorStatus, '');
      renderList();
      if (selectedId === updated.id) renderChips();
    } catch (error) {
      setStatus(editorStatus, error.message, true);
    } finally {
      setBusy(false);
    }
  }

  // --- Удаление категории ---
  async function removeCategory(category) {
    if (busy) return;
    const confirmed = window.confirm(
      `Удалить категорию «${category.name}»?\n\nОперации этой категории сохранятся с пометкой «Без категории».`
    );
    if (!confirmed) return;

    setBusy(true);
    setStatus(listStatus, 'Удаление…');
    try {
      await deleteCategory(category.id);
      categories = categories.filter(item => item.id !== category.id);
      if (selectedId === category.id) {
        selectedId = null;
        editorOpen = false;
      }
      renderList();
      fillEditor();
      setStatus(listStatus, 'Категория удалена. Её операции сохранены с пометкой «Без категории».');
    } catch (error) {
      setStatus(listStatus, error.message, true);
    } finally {
      setBusy(false);
    }
  }

  q('#cat-search').addEventListener('input', renderList);
  q('#cat-add').addEventListener('click', () => {
    selectedId = null;
    editorOpen = true;
    draftKeywords = [];
    setStatus(listStatus, '');
    renderList();
    fillEditor();
    nameInput.focus();
  });
  keywordButton.addEventListener('click', addKeyword);
  keywordInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addKeyword();
    }
  });
  q('#cat-cancel').addEventListener('click', () => {
    if (selectedId === null && categories.length) selectedId = categories[0].id;
    editorOpen = true;
    renderList();
    fillEditor();
  });

  // --- Сохранение ---
  async function saveExisting(category) {
    const name = nameInput.value.trim();
    const limit = Number(limitInput.value);
    if (!name) return setStatus(editorStatus, 'Введите название категории.', true);
    if (!(limit >= 0) || Math.round(limit * 100) / 100 !== limit) {
      return setStatus(editorStatus, 'Лимит — неотрицательное число, не больше двух знаков после запятой.', true);
    }

    const changes = {};
    const chosen = iconGrid.querySelector('input:checked');
    if (name !== category.name) changes.name = name;
    if (chosen && chosen.value !== category.icon) changes.icon = chosen.value;
    if (colorInput.value.toLowerCase() !== String(category.color).toLowerCase()) changes.color = colorInput.value;
    if (limit !== Number(category.monthly_limit)) changes.monthly_limit = limit;
    if (Object.keys(changes).length === 0) return setStatus(editorStatus, 'Изменений нет.');

    setBusy(true);
    setStatus(editorStatus, 'Сохранение…');
    try {
      const updated = await updateCategory(category.id, changes);
      replaceCategory(updated);
      renderList();
      fillEditor();
      setStatus(editorStatus, 'Изменения сохранены.');
    } catch (error) {
      setStatus(editorStatus, error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function saveNew() {
    const name = nameInput.value.trim();
    const limit = Number(limitInput.value);
    if (!name) return setStatus(editorStatus, 'Введите название категории.', true);
    if (!(limit >= 0) || Math.round(limit * 100) / 100 !== limit) {
      return setStatus(editorStatus, 'Лимит — неотрицательное число, не больше двух знаков после запятой.', true);
    }

    const chosen = iconGrid.querySelector('input:checked');
    setBusy(true);
    setStatus(editorStatus, 'Сохранение…');
    try {
      let created = await createCategory({
        name,
        type: 'expense',
        icon: chosen ? chosen.value : 'tag',
        color: colorInput.value,
        monthly_limit: limit
      });
      const rejected = [];
      for (const word of draftKeywords) {
        try {
          created = await addCategoryKeyword(created.id, word);
        } catch {
          rejected.push(word);
        }
      }
      draftKeywords = [];
      categories.push(created);
      selectCategory(created.id);
      setStatus(
        editorStatus,
        rejected.length
          ? `Категория добавлена, но эти слова не добавлены (уже заняты): ${rejected.join(', ')}.`
          : 'Категория добавлена.',
        rejected.length > 0
      );
    } catch (error) {
      setStatus(editorStatus, error.message, true);
    } finally {
      setBusy(false);
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    const category = selectedCategory();
    return category ? saveExisting(category) : saveNew();
  });

  async function load() {
    setStatus(listStatus, 'Загрузка категорий…');
    try {
      categories = (await loadCategories()).filter(item => item.type === 'expense');
      setStatus(listStatus, categories.length ? '' : 'Категорий пока нет — добавьте первую.');
      selectedId = categories.length ? categories[0].id : null;
      if (focus?.id != null && categories.some(item => item.id === focus.id)) selectedId = focus.id;
      renderList();
      fillEditor();
      if (focus) {
        const row = focus.id != null && selectedId === focus.id ? list.querySelector('.cat-row.active') : null;
        if (row) {
          row.classList.add('is-highlighted');
          row.scrollIntoView({ block: 'center', behavior: 'smooth' });
          setTimeout(() => row.classList.remove('is-highlighted'), 5000);
        }
        if (focus.notification) setStatus(listStatus, `${focus.notification.title}: ${focus.notification.text}`);
      }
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
