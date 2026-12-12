import { icon } from './icons.js';
import { el } from './dom.js';

// Контент-заглушка из макета. Иллюстрации положи в public/img/knowledge/ и укажи путь в cover.
const TOPICS = [
  ['all', 'Все'],
  ['budget', 'Бюджет'],
  ['invest', 'Инвестиции'],
  ['debts', 'Долги'],
  ['passive', 'Пассивный доход']
];

const ARTICLES = [
  { title: 'Как начать инвестировать с нуля', tag: 'Бюджетирование', topic: 'invest', meta: '7 мин · Статья', cover: null, glyph: 'trending-up', tint: '#FDE7EC' },
  { title: 'Правило 50/30/20: планируем бюджет', tag: 'Инвестиции', topic: 'budget', meta: '7 мин · Статья', cover: null, glyph: 'pie-chart', tint: '#E3F3FA' },
  { title: 'Как избавиться от долгов и кредитов', tag: 'Инвестиции', topic: 'debts', meta: '20 мин · Курс', cover: null, glyph: 'sliders', tint: '#E8EAF8' },
  { title: 'Секреты пассивного дохода', tag: 'Экономия', topic: 'passive', meta: '20 мин · Курс', cover: null, glyph: 'dollar-sign', tint: '#E9F5E8' },
  { title: 'Подушка безопасности: сколько нужно', tag: 'Инвестиции', topic: 'budget', meta: '7 мин · Статья', cover: null, glyph: 'umbrella', tint: '#E3F3FA' },
  { title: 'Ошибки начинающего инвестора', tag: 'Инвестиции', topic: 'invest', meta: '20 мин · Курс', cover: null, glyph: 'alert-triangle', tint: '#FFF1DA' }
];

function cover(article) {
  const box = el('div', 'kb-cover');
  box.style.background = article.tint;
  if (article.cover) {
    const image = document.createElement('img');
    image.src = article.cover;
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', () => {
      image.remove();
      box.append(icon(article.glyph, 56));
    });
    box.append(image);
  } else {
    box.append(icon(article.glyph, 56));
  }
  return box;
}

export function showKnowledge(container) {
  const page = el('div', 'knowledge-page');
  const saved = new Set();
  let topic = 'all';

  const bar = el('div', 'kb-bar');
  const crumbs = el('p', 'kb-crumbs');
  crumbs.append('База знаний / ', el('strong', '', 'Статьи и курсы'));
  const chips = el('div', 'kb-filters');
  const grid = el('div', 'kb-grid');

  function card(article) {
    const node = el('article', 'kb-card');
    const head = el('div', 'kb-head');
    const bookmark = el('button', `kb-bookmark${saved.has(article.title) ? ' saved' : ''}`);
    bookmark.type = 'button';
    bookmark.setAttribute('aria-label', saved.has(article.title) ? 'Убрать из сохранённого' : 'Сохранить');
    bookmark.setAttribute('aria-pressed', String(saved.has(article.title)));
    bookmark.append(icon('bookmark', 16));
    bookmark.addEventListener('click', () => {
      if (!saved.delete(article.title)) saved.add(article.title);
      render();
    });
    head.append(el('span', 'kb-tag', article.tag), bookmark);
    node.append(cover(article), head, el('h3', 'kb-title', article.title), el('small', 'kb-meta', article.meta));
    return node;
  }

  function render() {
    for (const chip of chips.children) {
      const selected = chip.dataset.topic === topic;
      chip.classList.toggle('active', selected);
      chip.setAttribute('aria-pressed', String(selected));
    }
    grid.replaceChildren(...ARTICLES.filter(a => topic === 'all' || a.topic === topic).map(card));
  }

  for (const [key, label] of TOPICS) {
    const chip = el('button', 'kb-chip', label);
    chip.type = 'button';
    chip.dataset.topic = key;
    chip.addEventListener('click', () => {
      topic = key;
      render();
    });
    chips.append(chip);
  }

  bar.append(crumbs, chips);
  page.append(bar, grid);
  container.replaceChildren(page);
  render();
}
