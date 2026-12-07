(() => {
  'use strict';

  const integer = new Intl.NumberFormat('en');
  const hasCalories = value => Number.isSafeInteger(value) && value >= 0;

  function summarize(dates, records, preferences) {
    const totals = {logged: 0, burned: 0, pairedDays: 0, excluded: 0};
    for (const date of dates) {
      const preference = preferences[date];
      if (preference?.excluded) {
        totals.excluded++;
        continue;
      }
      const day = records.get(date);
      if (hasCalories(day?.caloriesLogged) && hasCalories(day?.caloriesBurned)) {
        totals.logged += day.caloriesLogged;
        totals.burned += day.caloriesBurned;
        totals.pairedDays++;
      }
    }
    return totals;
  }

  function mount(slot, {today, weekStart, addDays, pretty, esc, getPreferences, saveDay}) {
    const dates = [];
    for (let date = weekStart; date <= today; date = addDays(date, 1)) dates.push(date);
    slot.innerHTML = `<div class="health-nutrition-header">
      <div><h2 id="health-weekly-title">This week’s calories</h2><p id="health-week-range" class="muted">${esc(pretty(weekStart))}${weekStart === today ? '' : ' – ' + esc(pretty(today))}</p></div>
      <details id="health-nutrition-days">
        <summary>Manage days</summary>
        <div class="health-nutrition-editor">
          <p class="muted">Check a date to exclude it from this week’s calorie totals.</p>
          <div class="health-nutrition-days">${dates.map(date => `
            <label class="health-exclude-day">
              <input type="checkbox" data-exclude-nutrition="${date}" aria-label="Exclude ${esc(pretty(date))} from weekly totals">
              <span>${esc(pretty(date))}</span>
            </label>`).join('')}</div>
        </div>
      </details>
    </div>
    <dl class="health-week-totals">
      <div><dt>Logged</dt><dd id="health-week-logged">—</dd></div>
      <div><dt>Total burned</dt><dd id="health-week-burned">—</dd></div>
      <div><dt>Estimated balance</dt><dd id="health-week-balance">—</dd></div>
    </dl>
    <p class="health-week-status muted" id="health-week-status" role="status"></p>`;
    const get = name => slot.querySelector('#health-week-' + name);
    let records = new Map();
    let error = '';
    let busy = false;
    let loading = false;
    let caloriesUnavailable = false;
    let request;
    const events = new AbortController();

    function draw() {
      if (events.signal.aborted) return;
      const preferences = getPreferences();
      const {logged, burned, pairedDays, excluded} = summarize(dates, records, preferences);
      const net = logged - burned;
      get('logged').textContent = pairedDays ? integer.format(logged) + ' kcal' : '—';
      get('burned').textContent = pairedDays ? integer.format(burned) + ' kcal' : '—';
      get('balance').textContent = pairedDays
        ? net === 0 ? '0 kcal · balanced' : integer.format(Math.abs(net)) + (net < 0 ? ' kcal deficit' : ' kcal surplus')
        : '—';
      const included = dates.length - excluded;
      const coverage = included ? `Calories matched on ${pairedDays}/${included} days` : 'All days excluded';
      get('status').textContent = loading ? 'Loading this week’s Garmin data…' : [
        error, coverage, excluded && included ? `${excluded} excluded` : '',
        caloriesUnavailable ? 'Garmin calorie data is unavailable.' : '',
      ].filter(Boolean).join(' · ');
      for (const check of slot.querySelectorAll('[data-exclude-nutrition]')) {
        if (!busy) check.checked = preferences[check.dataset.excludeNutrition]?.excluded === true;
        check.disabled = busy;
      }
    }

    async function refresh() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      error = '';
      loading = true;
      draw();
      try {
        const query = new URLSearchParams({start: weekStart, end: today, metrics: 'calories'});
        const response = await fetch('api/garmin?' + query, {signal: controller.signal, cache: 'no-store'});
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted || !slot.isConnected) return;
        records = new Map((data.days || []).map(day => [day.date, day]));
        caloriesUnavailable = data.caloriesUnavailable === true;
      } catch {
        if (!controller.signal.aborted) error = 'Could not refresh this week’s Garmin data.';
      } finally {
        if (request === controller && slot.isConnected) {
          loading = false;
          draw();
        }
      }
    }

    slot.addEventListener('change', async event => {
      const check = event.target;
      if (!check.dataset.excludeNutrition || busy) return;
      busy = true;
      draw();
      try {
        await saveDay(check.dataset.excludeNutrition, check.checked);
      } finally {
        busy = false;
        draw();
        if (check.getClientRects().length) check.focus();
      }
    }, {signal: events.signal});
    refresh();
    return {
      draw,
      refresh,
      dispose() {
        events.abort();
        request?.abort();
        slot.replaceChildren();
      }
    };
  }

  window.DaymarkHealthNutrition = {mount, summarize};
})();
