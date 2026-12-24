import { loadArticles, loadArticle, markArticleRead, setArticleBookmark } from './api.js';
import { refreshNotifications } from './notifications.js';
import { icon, hasIcon } from './icons.js';
import { el } from './dom.js';

const TOPICS = [
  ['all', 'Все'],
  ['budget', 'Бюджет'],
  ['invest', 'Инвестиции'],
  ['debts', 'Долги'],
  ['passive', 'Пассивный доход']
];

const safeTint = (tint) => (/^#[0-9a-f]{3,8}$/i.test(tint || '') ? tint : '#F3F4F6');
// Ссылку на источник открываем только если это обычный http(s)
const safeUrl = (url) => (/^https?:\/\//i.test(url || '') ? url : null);

function cover(article) {
  const box = el('div', 'kb-cover');
  box.style.background = safeTint(article.tint);
  const glyph = hasIcon(article.glyph) ? article.glyph : 'book-open';
  if (article.cover) {
    const image = document.createElement('img');
    image.src = article.cover;
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', () => {
      image.remove();
      box.append(icon(glyph, 56));
    });
    box.append(image);
  } else {
    box.append(icon(glyph, 56));
  }
  return box;
}

export function showKnowledge(container) {
  const page = el('div', 'knowledge-page');
  const listView = el('div', 'kb-list-view');
  const articleView = el('div', 'kb-article-view');
  articleView.hidden = true;
  page.append(listView, articleView);

  let topic = 'all';
  let query = '';
  let savedOnly = false;
  let articles = [];
  let listRequest = 0;
  let searchTimer = null;

  // --- Список ---
  const bar = el('div', 'kb-bar');
  const crumbs = el('p', 'kb-crumbs');
  crumbs.append('База знаний / ', el('strong', '', 'Статьи и курсы'));
  const chips = el('div', 'kb-filters');
  bar.append(crumbs, chips);

  const tools = el('div', 'kb-tools');
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'kb-search';
  search.placeholder = 'Поиск по статьям';
  search.setAttribute('aria-label', 'Поиск по статьям');
  const savedToggle = el('button', 'kb-chip kb-saved', 'Сохранённые');
  savedToggle.type = 'button';
  savedToggle.setAttribute('aria-pressed', 'false');
  tools.append(search, savedToggle);

  const status = el('p', 'page-status');
  status.setAttribute('role', 'status');
  const grid = el('div', 'kb-grid');
  listView.append(bar, tools, status, grid);

  function setStatus(text, error = false, retry = null) {
    status.textContent = text;
    status.dataset.error = String(error);
    if (retry) {
      const button = el('button', 'card-retry', 'Повторить');
      button.type = 'button';
      button.addEventListener('click', retry);
      status.append(' ', button);
    }
  }

  function replaceArticle(updated) {
    articles = articles.map(item => (item.id === updated.id ? updated : item));
  }

  function card(article) {
    const node = el('article', 'kb-card');
    const head = el('div', 'kb-head');
    const bookmark = el('button', `kb-bookmark${article.is_saved ? ' saved' : ''}`);
    bookmark.type = 'button';
    bookmark.setAttribute('aria-label', article.is_saved ? 'Убрать из сохранённого' : 'Сохранить');
    bookmark.setAttribute('aria-pressed', String(article.is_saved));
    bookmark.append(icon('bookmark', 16));
    bookmark.addEventListener('click', async () => {
      bookmark.disabled = true;
      try {
        replaceArticle(await setArticleBookmark(article.id, !article.is_saved));
        renderList();
      } catch (error) {
        setStatus(error.message, true);
        bookmark.disabled = false;
      }
    });

    const tags = el('span', 'kb-tags');
    tags.append(el('span', 'kb-tag', article.tag));
    if (article.is_read) tags.append(el('span', 'kb-tag kb-read', 'Прочитано'));
    head.append(tags, bookmark);

    const open = el('button', 'kb-open');
    open.type = 'button';
    open.setAttribute('aria-label', `Читать: ${article.title}`);
    open.append(cover(article), el('h3', 'kb-title', article.title));
    open.addEventListener('click', () => openArticle(article.id));

    node.append(head, open, el('small', 'kb-meta', article.meta));
    return node;
  }

  function renderList() {
    for (const chip of chips.children) {
      const selected = chip.dataset.topic === topic;
      chip.classList.toggle('active', selected);
      chip.setAttribute('aria-pressed', String(selected));
    }
    savedToggle.classList.toggle('active', savedOnly);
    savedToggle.setAttribute('aria-pressed', String(savedOnly));
    grid.replaceChildren(...articles.map(card));
  }

  async function loadList() {
    const request = ++listRequest;
    setStatus('Загрузка статей…');
    try {
      const result = await loadArticles({ category: topic, q: query, saved: savedOnly });
      if (request !== listRequest) return;
      articles = result;
      setStatus(articles.length ? '' : 'Ничего не найдено.');
      renderList();
    } catch (error) {
      if (request !== listRequest) return;
      articles = [];
      renderList();
      setStatus(error.message, true, loadList);
    }
  }

  for (const [key, label] of TOPICS) {
    const chip = el('button', 'kb-chip', label);
    chip.type = 'button';
    chip.dataset.topic = key;
    chip.addEventListener('click', () => {
      topic = key;
      loadList();
    });
    chips.append(chip);
  }
  savedToggle.addEventListener('click', () => {
    savedOnly = !savedOnly;
    loadList();
  });
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      query = search.value.trim();
      loadList();
    }, 300);
  });

  // --- Статья ---
  async function openArticle(id) {
    listView.hidden = true;
    articleView.hidden = false;
    articleView.replaceChildren(el('p', 'page-status', 'Загрузка статьи…'));
    window.scrollTo({ top: 0 });
    try {
      renderArticle(await loadArticle(id));
    } catch (error) {
      const back = el('button', 'link-btn', '← К статьям');
      back.type = 'button';
      back.addEventListener('click', closeArticle);
      const message = el('p', 'page-status', error.message);
      message.dataset.error = 'true';
      articleView.replaceChildren(back, message);
    }
  }

  function closeArticle() {
    articleView.hidden = true;
    listView.hidden = false;
    loadList(); // подтягиваем актуальные отметки «прочитано» и закладки
  }

  function renderArticle(article) {
    const back = el('button', 'link-btn', '← К статьям');
    back.type = 'button';
    back.addEventListener('click', closeArticle);

    const body = el('article', 'card kb-article');
    const tags = el('div', 'kb-tags');
    tags.append(el('span', 'kb-tag', article.tag), el('small', 'kb-meta', article.meta));
    body.append(tags, el('h2', 'kb-article-title', article.title));
    if (article.summary) body.append(el('p', 'kb-summary', article.summary));
    for (const section of article.sections || []) {
      body.append(el('h3', 'kb-heading', section.heading), el('p', 'kb-text', section.text));
    }

    const url = safeUrl(article.source_url);
    if (article.source_title) {
      const source = el('p', 'kb-source');
      source.append('Источник: ');
      if (url) {
        const link = el('a', '', article.source_title);
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        source.append(link);
      } else {
        source.append(article.source_title);
      }
      body.append(source);
    }

    // Прочтение засчитывается только по кнопке: открытие статьи и закладка его не учитывают
    const footer = el('div', 'kb-article-footer');
    const readButton = el('button', 'btn-primary', article.is_read ? 'Прочитано' : 'Отметить прочитанной');
    readButton.type = 'button';
    readButton.disabled = article.is_read;
    const message = el('p', 'page-status');
    message.setAttribute('role', 'status');
    readButton.addEventListener('click', async () => {
      readButton.disabled = true;
      message.dataset.error = 'false';
      message.textContent = 'Сохранение…';
      try {
        const updated = await markArticleRead(article.id);
        readButton.textContent = 'Прочитано';
        readButton.disabled = Boolean(updated.is_read);
        message.textContent = 'Статья отмечена прочитанной.';
        refreshNotifications(); // за прогресс могла прийти награда
      } catch (error) {
        message.dataset.error = 'true';
        message.textContent = error.message;
        readButton.disabled = false;
      }
    });
    footer.append(readButton, message);
    body.append(footer);
    articleView.replaceChildren(back, body);
  }

  container.replaceChildren(page);
  loadList();
}
