import Chart from 'chart.js/auto';
import { money, percentText, compactNumber, formatDate, formatLongDay } from './format.js';

const FALLBACK_COLOR = '#94A3B8';
const EXPENSE_COLOR = '#194E9F';
const INCOME_COLOR = '#11C438';

Chart.defaults.font.family = "'Inter', Tahoma, sans-serif";
Chart.defaults.color = '#666666';

let categoriesChart = null;
let dynamicsChart = null;

const safeColor = (color) => (/^#[0-9a-f]{3,8}$/i.test(color || '') ? color : FALLBACK_COLOR);

export function destroyDashboardCharts() {
  categoriesChart?.destroy();
  dynamicsChart?.destroy();
  categoriesChart = null;
  dynamicsChart = null;
}

function setStatus(id, text, { error = false, retry = null } = {}) {
  const element = document.getElementById(id);
  if (!element) return;
  element.replaceChildren();
  element.dataset.error = String(error);
  if (!text) return;

  element.append(text);
  if (retry) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card-retry';
    button.textContent = 'Повторить';
    button.addEventListener('click', retry);
    element.append(' ', button);
  }
}

function clearContent() {
  destroyDashboardCharts();
  document.getElementById('categories-legend')?.replaceChildren();
  document.getElementById('recent-list')?.replaceChildren();
  const total = document.getElementById('categories-total');
  if (total) total.textContent = '';
  document.getElementById('categories-body')?.setAttribute('hidden', '');
  document.getElementById('dynamics-wrap')?.setAttribute('hidden', '');
}

export function showDashboardLoading() {
  for (const id of ['categories-status', 'dynamics-status', 'recent-status']) {
    setStatus(id, 'Загрузка…');
  }
}

export function showDashboardError(message, retry) {
  clearContent();
  for (const id of ['categories-status', 'dynamics-status', 'recent-status']) {
    setStatus(id, message, { error: true, retry });
  }
}

function renderCategories(items) {
  const body = document.getElementById('categories-body');
  const canvas = document.getElementById('categories-chart');
  const legend = document.getElementById('categories-legend');
  const totalLabel = document.getElementById('categories-total');
  legend.replaceChildren();
  categoriesChart?.destroy();
  categoriesChart = null;

  const categories = items.map(item => ({ ...item, amount: Number(item.amount) || 0, color: safeColor(item.color) }));
  const total = categories.reduce((sum, item) => sum + item.amount, 0);
  if (categories.length === 0 || total === 0) {
    body.hidden = true;
    totalLabel.textContent = '';
    setStatus('categories-status', 'Расходов за этот месяц нет.');
    return;
  }

  body.hidden = false;
  setStatus('categories-status', '');
  totalLabel.textContent = money(total);

  categoriesChart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: categories.map(item => item.category),
      datasets: [{
        data: categories.map(item => item.amount),
        backgroundColor: categories.map(item => item.color),
        borderColor: '#FFFFFF',
        borderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '70%',
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (context) => ` ${context.label}: ${money(context.parsed)}` } }
      }
    }
  });

  for (const item of categories) {
    const row = document.createElement('li');
    const dot = document.createElement('span');
    const name = document.createElement('span');
    const share = document.createElement('span');
    dot.className = 'legend-dot';
    dot.style.background = item.color;
    name.className = 'legend-name';
    name.textContent = item.category;
    share.className = 'legend-share';
    share.textContent = percentText(item.percentage);
    row.title = money(item.amount);
    row.append(dot, name, share);
    legend.append(row);
  }
}

function renderDynamics(days) {
  const wrap = document.getElementById('dynamics-wrap');
  const canvas = document.getElementById('dynamics-chart');
  dynamicsChart?.destroy();
  dynamicsChart = null;

  const income = days.map(day => Number(day.income) || 0);
  const expense = days.map(day => Number(day.expense) || 0);
  if (![...income, ...expense].some(value => value > 0)) {
    wrap.hidden = true;
    setStatus('dynamics-status', 'Операций за этот месяц нет.');
    return;
  }

  wrap.hidden = false;
  setStatus('dynamics-status', '');
  dynamicsChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: days.map(day => Number(day.date.slice(8))),
      datasets: [
        {
          label: 'Расходы', data: expense, borderColor: EXPENSE_COLOR, backgroundColor: 'rgba(25, 78, 159, 0.08)',
          fill: true, tension: 0.35, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4
        },
        {
          // Доходы скрыты по умолчанию (карточка про траты), включаются кликом по легенде
          label: 'Доходы', data: income, borderColor: INCOME_COLOR, tension: 0.35, hidden: true,
          borderWidth: 2, pointRadius: 0, pointHoverRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            usePointStyle: true,
            pointStyle: 'circle',
            boxWidth: 8,
            font: { size: 11 },
            generateLabels: (chart) => Chart.defaults.plugins.legend.labels
              .generateLabels(chart)
              .map(label => ({ ...label, fillStyle: label.strokeStyle, lineWidth: 0 }))
          }
        },
        tooltip: {
          callbacks: {
            title: (items) => formatLongDay(days[items[0].dataIndex].date),
            label: (context) => ` ${context.dataset.label}: ${money(context.parsed.y)}`
          }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0, font: { size: 10 } } },
        y: {
          beginAtZero: true,
          border: { display: false },
          grid: { color: '#EEF0F3' },
          ticks: { maxTicksLimit: 4, font: { size: 10 }, callback: (value) => compactNumber(value) }
        }
      }
    }
  });
}

function recentRow(operation) {
  const isIncome = operation.type === 'income';
  const title = operation.description || operation.category?.name || (isIncome ? 'Доход' : 'Расход');
  const row = document.createElement('li');
  const badge = document.createElement('span');
  const text = document.createElement('span');
  const name = document.createElement('strong');
  const date = document.createElement('small');
  const amount = document.createElement('span');

  badge.className = 'recent-badge';
  badge.style.background = safeColor(operation.category?.color);
  badge.textContent = (operation.category?.name || title).charAt(0).toUpperCase();
  badge.setAttribute('aria-hidden', 'true');
  text.className = 'recent-text';
  name.textContent = title;
  date.textContent = formatDate(operation.date);
  text.append(name, date);
  amount.className = `recent-amount ${isIncome ? 'income' : 'expense'}`;
  amount.textContent = `${isIncome ? '+' : '−'}${money(operation.amount)}`;
  row.append(badge, text, amount);
  return row;
}

function renderRecent(operations) {
  const list = document.getElementById('recent-list');
  list.replaceChildren(...operations.map(recentRow));
  setStatus('recent-status', operations.length === 0 ? 'Операций пока нет.' : '');
}

export function renderDashboard(data) {
  renderCategories(data.expenses_by_category);
  renderDynamics(data.daily_totals);
  renderRecent(data.recent_transactions);
}
