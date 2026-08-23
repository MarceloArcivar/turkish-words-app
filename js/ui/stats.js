import { listCards, listWords, getMeta } from '../db.js';
import { dueCounts, levelDistribution, dueForecast, masteredThisMonth, todayString } from '../scheduler.js';
import { escapeHtml } from './format.js';

const FORECAST_DAYS = 14;

function monthName(today) {
  return new Date(`${today}T00:00:00`).toLocaleDateString('en', { month: 'long' });
}

export async function renderStats(root, { onLevelClick } = {}) {
  const today = todayString();
  const [cards, words, meta] = await Promise.all([listCards(), listWords(), getMeta()]);

  const counts = dueCounts(cards, today, meta);
  const dist = levelDistribution(cards);
  const forecast = dueForecast(cards, today, FORECAST_DAYS);
  const masteredMonth = masteredThisMonth(cards, today);

  const levels = [1, 2, 3, 4, 5];
  const maxLevel = Math.max(1, ...levels.map(l => dist[l]));
  const maxForecast = Math.max(1, ...forecast);

  root.innerHTML = `
    <div class="screen">
      <h2 class="screen-title-sm">Stats</h2>

      <div class="stats-grid">
        <div class="stat-tile stat-tile-highlight">
          <div class="stat-n">${masteredMonth}</div>
          <div class="stat-l">mastered in ${escapeHtml(monthName(today))}</div>
        </div>
        <div class="stat-tile">
          <div class="stat-n">${counts.mastered + counts.retired}</div>
          <div class="stat-l">mastered total</div>
        </div>
        <div class="stat-tile">
          <div class="stat-n">${words.length}</div>
          <div class="stat-l">words</div>
        </div>
        <div class="stat-tile">
          <div class="stat-n">${counts.due}</div>
          <div class="stat-l">due today</div>
        </div>
      </div>

      <h2 class="screen-title-sm">Cards at each level</h2>
      <div class="level-bars">
        ${levels.map(l => `<button type="button" class="level-bar" data-level="${l}" style="height:${Math.round((dist[l] / maxLevel) * 100)}%"></button>`).join('')}
      </div>
      <div class="level-bar-labels">
        ${levels.map(l => `<span>${dist[l]}</span>`).join('')}
      </div>

      <h2 class="screen-title-sm">Due over the next ${FORECAST_DAYS} days</h2>
      <div class="forecast-bars">
        ${forecast.map(n => `<div class="forecast-bar" style="height:${Math.max(4, Math.round((n / maxForecast) * 100))}%"></div>`).join('')}
      </div>
    </div>
  `;

  if (onLevelClick) {
    root.querySelectorAll('.level-bar[data-level]').forEach(btn => {
      btn.addEventListener('click', () => onLevelClick(Number(btn.dataset.level)));
    });
  }
}
