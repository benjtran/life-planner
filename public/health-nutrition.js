(() => {
  'use strict';

  const integer = new Intl.NumberFormat('en');
  const grams = new Intl.NumberFormat('en', {maximumFractionDigits: 1});
  const hasCalories = value => Number.isSafeInteger(value) && value >= 0;
  const hasProtein = value => Number.isFinite(value) && value >= 0;

  function summarize(dates, records, preferences) {
    const totals = {logged: 0, burned: 0, pairedDays: 0, protein: 0, proteinDays: 0, excluded: 0};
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
      const protein = day?.proteinGrams ?? preference?.proteinGrams;
      if (hasProtein(protein)) {
        totals.protein += protein;
        totals.proteinDays++;
      }
    }
    return totals;
  }

  function mount(slot, {today, weekStart, addDays, pretty, esc, getPreferences, saveDay}) {
    const dates = [];
    for (let date = weekStart; date <= today; date = addDays(date, 1)) dates.push(date);
    slot.innerHTML = `<div class="health-nutrition-header">
      <div><h2 id="health-weekly-title">This week’s nutrition</h2><p id="health-week-range" class="muted">${esc(pretty(weekStart))}${weekStart === today ? '' : ' – ' + esc(pretty(today))}</p></div>
      <details id="health-nutrition-days">
        <summary>Manage days</summary>
        <div class="health-nutrition-editor">
          <p class="muted">Check a date to exclude its calories and protein. If you log protein in MyFitnessPal, enter the daily grams here.</p>
          <div class="health-nutrition-days">${dates.map(date => `
            <div class="health-nutrition-day" data-nutrition-day="${date}">
              <label class="health-exclude-day"><input type="checkbox" data-exclude-nutrition="${date}" aria-label="Exclude ${esc(pretty(date))} from weekly totals"><span>${esc(pretty(date))}</span></label>
              <span class="health-protein-source muted" data-protein-synced hidden></span>
              <form data-protein-form="${date}" class="health-protein-form">
                <input type="number" min="0" step="any" inputmode="decimal" placeholder="Protein (g)" data-manual-protein="${date}" aria-label="Protein in grams for ${esc(pretty(date))}">
                <button type="submit" class="btn">Save</button>
              </form>
            </div>`).join('')}</div>
        </div>
      </details>
    </div>
    <dl class="health-week-totals">
      <div><dt>Logged</dt><dd id="health-week-logged">—</dd></div>
      <div><dt>Total burned</dt><dd id="health-week-burned">—</dd></div>
      <div><dt>Estimated balance</dt><dd id="health-week-balance">—</dd></div>
      <div><dt>Protein</dt><dd id="health-week-protein">—</dd></div>
    </dl>
    <div class="health-week-footer">
      <p class="health-week-status muted" id="health-week-status" role="status"></p>
      <button type="button" class="text-action" id="health-week-add-protein" hidden>Add protein</button>
    </div>`;
    const get = name => slot.querySelector('#health-week-' + name);
    let records = new Map();
    let error = '';
    let busy = false;
    let loading = false;
    let proteinUnavailable = false;
    let caloriesUnavailable = false;
    let request;
    const events = new AbortController();

    function draw() {
      if (events.signal.aborted) return;
      const preferences = getPreferences();
      const {logged, burned, pairedDays, protein, proteinDays, excluded} = summarize(dates, records, preferences);
      const net = logged - burned;
      get('logged').textContent = pairedDays ? integer.format(logged) + ' kcal' : '—';
      get('burned').textContent = pairedDays ? integer.format(burned) + ' kcal' : '—';
      get('balance').textContent = pairedDays
        ? net === 0 ? '0 kcal · balanced' : integer.format(Math.abs(net)) + (net < 0 ? ' kcal deficit' : ' kcal surplus')
        : '—';
      get('protein').textContent = proteinDays ? grams.format(protein) + ' g' : '—';
      const included = dates.length - excluded;
      const coverage = included ? [
        `Calories matched on ${pairedDays}/${included} days`,
        proteinDays ? `Protein available for ${proteinDays}/${included} days` : 'No protein data received from Garmin',
      ].join(' · ') : 'All days excluded';
      get('status').textContent = loading ? 'Loading this week’s Garmin data…' : [
        error, coverage, excluded && included ? `${excluded} excluded` : '',
        caloriesUnavailable ? 'Garmin calorie data is unavailable.' : '',
        proteinUnavailable && proteinDays ? 'Some Garmin protein data is unavailable.' : '',
      ].filter(Boolean).join(' · ');
      get('add-protein').hidden = loading || proteinDays >= included;
      for (const row of slot.querySelectorAll('[data-nutrition-day]')) {
        const date = row.dataset.nutritionDay;
        const preference = preferences[date];
        const syncedProtein = records.get(date)?.proteinGrams;
        const check = row.querySelector('[data-exclude-nutrition]');
        const input = row.querySelector('[data-manual-protein]');
        const source = row.querySelector('[data-protein-synced]');
        if (!busy) check.checked = preference?.excluded === true;
        check.disabled = busy;
        const remote = hasProtein(syncedProtein);
        source.textContent = remote ? grams.format(syncedProtein) + ' g from Garmin' : '';
        source.hidden = !remote;
        input.form.hidden = remote;
        input.form.querySelector('button').disabled = busy;
        if (input.value === input.defaultValue) {
          input.value = input.defaultValue = hasProtein(preference?.proteinGrams) ? String(preference.proteinGrams) : '';
        }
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
        const query = new URLSearchParams({start: weekStart, end: today, protein: '1'});
        const response = await fetch('api/garmin?' + query, {signal: controller.signal, cache: 'no-store'});
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted || !slot.isConnected) return;
        records = new Map((data.days || []).map(day => [day.date, day]));
        proteinUnavailable = data.proteinUnavailable === true;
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

    async function save(date, details, input) {
      if (busy) return;
      busy = true;
      draw();
      try {
        if (await saveDay(date, details) && input) input.defaultValue = input.value;
      } finally {
        busy = false;
        draw();
        if (input?.getClientRects().length) input.focus();
      }
    }

    get('add-protein').addEventListener('click', () => {
      const preferences = getPreferences();
      const date = dates.findLast(date => !preferences[date]?.excluded &&
        !hasProtein(records.get(date)?.proteinGrams ?? preferences[date]?.proteinGrams));
      if (!date) return;
      slot.querySelector('#health-nutrition-days').open = true;
      slot.querySelector(`[data-manual-protein="${date}"]`)?.focus();
    }, {signal: events.signal});
    slot.addEventListener('change', event => {
      const check = event.target;
      if (!check.dataset.excludeNutrition) return;
      save(check.dataset.excludeNutrition, {excluded: check.checked});
    }, {signal: events.signal});
    slot.addEventListener('submit', event => {
      const form = event.target;
      if (!form.dataset.proteinForm) return;
      event.preventDefault();
      const input = form.querySelector('[data-manual-protein]');
      if (input.value !== '' && !hasProtein(input.valueAsNumber)) return;
      save(form.dataset.proteinForm, {proteinGrams: input.value === '' ? null : input.valueAsNumber}, input);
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
