(() => {
  'use strict';

  const number = new Intl.NumberFormat('en');
  const dayName = new Intl.DateTimeFormat('en', {weekday: 'short'});
  const syncTime = new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
  const localDate = value => new Date(value + 'T12:00:00');
  const count = value => Number.isSafeInteger(value) ? number.format(value) : '—';
  const calories = [
    {key: 'caloriesLogged', name: 'Logged', className: 'calorie-logged'},
    {key: 'caloriesBurned', name: 'Burned', className: 'calorie-burned'},
  ];
  const secondsPerHour = 3600;

  function duration(seconds) {
    if (!Number.isSafeInteger(seconds)) return '—';
    const minutes = Math.round(seconds / 60);
    return Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm';
  }

  function axisStep(values) {
    const interval = Math.max(400, ...values) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(interval));
    return [1, 2, 2.5, 3, 4, 5, 10].find(multiplier => multiplier * magnitude >= interval) * magnitude;
  }

  function mount(view, {hosted, today, weekStart, addDays, pretty, esc, getPreferences, saveNutritionDay}) {
    if (!hosted) {
      view.innerHTML = '<section class="health-view panel health-setup"><h2>Garmin Connect</h2><p class="muted">Garmin sync is available in the hosted lifesolver app.</p></section>';
      return;
    }

    view.innerHTML = `<div class="health-view">
      <div class="health-source">
        <p id="health-status" role="status" class="muted">Checking Garmin connection…</p>
        <button type="button" class="btn" id="health-sync" hidden>Sync now</button>
      </div>
      <div class="health-content" id="health-content" hidden>
        <div class="health-toolbar">
          <div class="view-switcher segmented" role="group" aria-label="Health view">
            <button type="button" id="health-week" aria-pressed="true">7 days</button>
            <button type="button" id="health-history" aria-pressed="false">History</button>
            <span class="view-switcher-highlight" aria-hidden="true"></span>
          </div>
          <label class="health-jump"><span>Jump to date</span><input type="date" id="health-date" max="${today}" value="${today}" required></label>
        </div>
        <section class="panel health-panel" id="health-panel" aria-labelledby="health-chart-title">
          <div class="health-panel-header">
            <div><h2 id="health-chart-title">Daily trends</h2><p id="health-period" class="muted"></p></div>
            <div class="health-selection" id="health-selection">
              <p><time id="health-selected-date"></time></p>
              <p id="health-goal-key" class="health-outcome-key muted" hidden><span>${goalMark('Goal met')} Goal met</span><span>${goalMark('Below goal')} Below goal</span></p>
            </div>
            <div class="health-period-controls" role="group" aria-label="Browse dates">
              <button type="button" class="btn" id="health-previous">Previous</button>
              <button type="button" class="btn" id="health-current">Today</button>
              <button type="button" class="btn" id="health-next">Next</button>
            </div>
          </div>
          <div id="health-data">
            <div class="health-charts" id="health-dashboard">
              <section class="health-chart-section calories-chart" aria-labelledby="health-calories-chart-title">
                <h3 id="health-calories-chart-title"><span class="health-chart-icon"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M13 3c1 4-1 5-1 8 2 0 3-2 3-4 5 4 6 8 4 11a8 8 0 0 1-14 0c-2-4 0-8 4-11-1 3 0 5 1 5-1-4 1-6 3-9Z"/></svg></span>Calories</h3>
                <section class="health-nutrition" id="health-weekly" aria-labelledby="health-weekly-title"></section>
                <div class="health-calorie-key" role="group" aria-label="Calories for the selected day">
                  ${calories.map(({key, name, className}) => `<span class="${className}"><span class="health-calorie-swatch" aria-hidden="true"></span><span>${name}</span><strong id="health-${key}-chart">—</strong></span>`).join('')}
                </div>
                <div id="health-calories-plot"></div>
                <p class="health-chart-note muted" id="health-calorie-note"></p>
              </section>
              <section class="health-chart-section steps-chart" aria-labelledby="health-steps-chart-title">
                <div class="health-chart-header">
                  <h3 id="health-steps-chart-title"><span class="health-chart-icon"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 14c3.5 0 5-2.5 6-6l3 1 2 5h3a3 3 0 0 1 3 3v2H3v-3a2 2 0 0 1 1-2Zm-1 3h18m-10-5 2-1m0 3 2-1"/></svg></span>Steps</h3>
                  <div class="health-chart-reading"><p id="health-steps" class="health-chart-value">—</p><p class="health-stat-goal" id="health-steps-goal" hidden></p></div>
                </div>
                <div id="health-steps-plot"></div>
              </section>
              <section class="health-chart-section sleep-chart" aria-labelledby="health-sleep-chart-title">
                <div class="health-chart-header">
                  <h3 id="health-sleep-chart-title"><span class="health-chart-icon"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M20.9 13.3A9 9 0 1 1 10.7 3.1 7.2 7.2 0 0 0 20.9 13.3Z"/></svg></span>Sleep</h3>
                  <div class="health-chart-reading"><p id="health-sleep" class="health-chart-value">—</p><p class="health-stat-goal" id="health-sleep-goal" hidden></p></div>
                </div>
                <div id="health-sleep-plot"></div>
                <p class="health-chart-note muted">Sleep is shown on the day it ended.</p>
              </section>
            </div>
            <div id="health-history-data" hidden></div>
          </div>
        </section>
      </div>
      <details class="panel health-setup" id="health-connection" hidden>
        <summary id="health-connection-title"><span>Connect Garmin</span></summary>
        <div class="health-setup-body">
          <p>Create a key in <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener noreferrer">Garmin Connect</a> and enter it here to show your health stats in lifesolver.</p>
          <form id="health-key-form" class="health-key-form" autocomplete="off">
            <label>Personal API key<input id="health-key" type="password" required maxlength="2048" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
            <button id="health-connect" class="btn primary" type="submit">Connect Garmin</button>
          </form>
          <button type="button" class="btn danger-text" id="health-disconnect" hidden>Disconnect Garmin</button>
          <p id="health-connection-error" class="danger-text" role="alert" hidden></p>
        </div>
      </details>
    </div>`;
    const root = view.firstElementChild;
    const get = name => root.querySelector('#health-' + name);
    const endpoint = 'api/garmin';
    let connected = null;
    let reconnect = false;
    let mode = 'week';
    let stepsEnd = today;
    let selected = today;
    let historyEnd = today;
    let displayDays = new Map();
    let caloriesUnavailable = false;
    let syncedAt = '';
    let error = '';
    let connectionError = '';
    let controller;
    let loading = false;
    let changingKey = false;
    let nutrition;

    function clearNutrition() {
      nutrition?.dispose();
      nutrition = undefined;
    }

    function period() {
      if (mode === 'history') return [addDays(historyEnd, -27), historyEnd];
      return [addDays(stepsEnd, -6), stepsEnd];
    }

    function draw() {
      const [start, end] = period();
      get('status').textContent = changingKey ? 'Updating Garmin connection…'
        : error ? error
        : loading ? 'Syncing with Garmin Connect…'
        : syncedAt ? 'Garmin Connect · Synced ' + syncTime.format(new Date(syncedAt))
        : connected === false ? 'Garmin Connect is disconnected.' : 'Garmin Connect';
      get('sync').hidden = connected === false;
      get('sync').disabled = loading || changingKey;
      get('connection').hidden = connected === null;
      const showAsFooter = connected && !reconnect;
      get('connection').classList.toggle('panel', !showAsFooter);
      get('connection').classList.toggle('health-connection-footer', Boolean(showAsFooter));
      get('connection-title').firstElementChild.textContent = connected ? 'Manage Garmin connection' : 'Connect Garmin';
      get('connection-error').textContent = connectionError;
      get('connection-error').hidden = !connectionError;
      get('connect').textContent = connected ? 'Replace key' : 'Connect Garmin';
      get('key').disabled = changingKey;
      get('connect').disabled = changingKey;
      get('disconnect').hidden = !connected;
      get('disconnect').disabled = changingKey;
      get('content').hidden = !connected || reconnect;
      get('week').setAttribute('aria-pressed', String(mode === 'week'));
      get('history').setAttribute('aria-pressed', String(mode === 'history'));
      get('date').value = end;
      get('selection').hidden = mode === 'history';
      get('chart-title').textContent = mode === 'history' ? 'Daily history' : 'Daily trends';
      get('chart-title').classList.toggle('sr-only', mode === 'week');
      get('panel').classList.toggle('is-dashboard', mode === 'week');
      get('dashboard').hidden = mode === 'history';
      get('history-data').hidden = mode === 'week';
      if (mode === 'history') get('goal-key').hidden = true;
      get('period').textContent = pretty(start) + ' – ' + pretty(end);
      get('next').disabled = end >= today;
      get('previous').setAttribute('aria-label', mode === 'week' ? 'Previous 7 days' : 'Previous 28 days');
      get('next').setAttribute('aria-label', mode === 'week' ? 'Next 7 days' : 'Next 28 days');

      if (!connected || reconnect) {
        clearNutrition();
        return;
      }
      nutrition ??= window.DaymarkHealthNutrition.mount(get('weekly'), {
        today, weekStart, addDays, pretty, esc, getPreferences, saveDay: saveNutritionDay,
      });
      if (mode === 'week') drawWeek(start);
      else drawHistory(start, end);
    }

    function selectDay(date) {
      selected = date;
      const day = displayDays.get(date);
      get('selected-date').dateTime = date;
      get('selected-date').textContent = date === today ? 'Today · ' + pretty(date) : pretty(date);
      get('steps').textContent = count(day?.steps);
      get('sleep').textContent = duration(day?.sleepSeconds);
      showGoal('steps', day?.steps, day?.stepGoal, count);
      showGoal('sleep', day?.sleepSeconds, day?.sleepGoalSeconds, duration);
      for (const {key} of calories) {
        const value = day?.[key];
        get(key + '-chart').textContent = Number.isSafeInteger(value) ? count(value) + ' kcal' : '—';
      }
      for (const chart of get('data').querySelectorAll('.health-chart-bars')) {
        chart.querySelectorAll('[data-health-day]').forEach((button, index) => {
          const active = button.dataset.healthDay === date;
          button.setAttribute('aria-pressed', String(active));
          if (active) chart.style.setProperty('--selected-day', index);
        });
      }
    }

    function goalStatus(value, goal) {
      if (!Number.isSafeInteger(value)) return '';
      return value >= goal ? 'Goal met' : 'Below goal';
    }

    function showGoal(stat, value, goal, format) {
      const element = get(stat + '-goal');
      element.hidden = !(goal > 0);
      if (element.hidden) return;
      const status = goalStatus(value, goal);
      element.textContent = (status ? status + ' · ' : 'Goal · ') + format(goal);
    }

    function goalLabelPosition(value, goal, limit) {
      // Allow two lines for bar values on narrow screens, leaving room at the top and baseline.
      const measured = value ?? 0;
      if (Math.max(measured, goal) <= limit / 4) return ' is-above';
      if (measured >= goal || goal - measured >= limit * .38) return '';
      return goal < limit * .82 ? ' is-above' : ' is-offset';
    }

    function goalMark(status) {
      const path = status === 'Goal met' ? 'M3.5 8l3 3 6-6' : 'M4 8h8';
      return `<span class="health-goal-mark${status === 'Goal met' ? ' is-met' : ''}" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="${path}"/></svg></span>`;
    }

    function drawWeek(start) {
      const dates = Array.from({length: 7}, (_, index) => addDays(start, index));
      const days = dates.map(date => ({date, ...displayDays.get(date)}));
      const stepsIncrement = axisStep(days.flatMap(day => [day.steps ?? 0, day.stepGoal ?? 0]));
      const maxSleep = Math.max(...days.flatMap(day => [day.sleepSeconds ?? 0, day.sleepGoalSeconds ?? 0]));
      const sleepIncrementHours = Math.max(3, Math.ceil(maxSleep / (4 * secondsPerHour)));
      get('goal-key').hidden = !days.some(day => day.stepGoal > 0 || day.sleepGoalSeconds > 0);
      get('steps-plot').innerHTML = drawBars(days, {
        metric: 'steps', goalMetric: 'stepGoal', increment: stepsIncrement, formatValue: count,
        formatTick: number.format, unit: 'steps', goalLabel: 'Garmin step goal',
      });
      get('sleep-plot').innerHTML = drawBars(days, {
        metric: 'sleepSeconds', goalMetric: 'sleepGoalSeconds', increment: sleepIncrementHours * secondsPerHour,
        formatValue: duration, formatTick: seconds => seconds / secondsPerHour + 'h', unit: 'sleep', goalLabel: 'Garmin Sleep Coach goal',
      });
      get('calories-plot').innerHTML = drawCalorieBars(days);
      get('calorie-note').textContent = calorieNote(days);
      selectDay(selected);
    }

    function calorieNote(days) {
      if (loading && !days.some(day => calories.some(({key}) => Number.isSafeInteger(day[key])))) return 'Loading calories…';
      if (error || caloriesUnavailable) return 'Calorie data could not be loaded from Garmin.';
      if (!days.some(day => Number.isSafeInteger(day.caloriesLogged))) return 'Logged calories appear after they sync to Garmin Connect.';
      return 'Total burn includes resting and active calories.';
    }

    function drawChart(days, increment, formatTick, hasGoals, drawDay) {
      return `<div class="health-chart">
        <div class="health-chart-grid" aria-hidden="true">
          ${[4, 3, 2, 1, 0].map(mark => `<div class="health-axis-tick"><span>${formatTick(mark * increment)}</span></div>`).join('')}
        </div>
        <div class="health-chart-bars${hasGoals ? ' has-goals' : ''}">
          ${days.map(drawDay).join('')}<span class="health-day-highlight" aria-hidden="true"></span>
        </div>
      </div>`;
    }

    function drawCalorieBars(days) {
      const increment = axisStep(days.flatMap(day => calories.map(({key}) => day[key] ?? 0)));
      return drawChart(days, increment, number.format, false, day => {
        const description = calories.map(({key, name}) => Number.isSafeInteger(day[key]) ? name + ' ' + count(day[key]) + ' kcal' : name + ' unavailable').join(', ');
        return `<button type="button" class="health-day" aria-label="${esc(pretty(day.date) + ', ' + description)}" data-health-day="${day.date}">
          <span class="health-day-plot" aria-hidden="true">
            ${calories.map(({key, className}) => {
              const value = day[key];
              const available = Number.isSafeInteger(value);
              const height = available ? 100 * value / (increment * 4) : 0;
              return `<span class="health-bar ${className}${available ? '' : ' is-missing'}" style="--bar-size:max(2px, ${height}%)"></span>`;
            }).join('')}
          </span>
          <span class="health-weekday" aria-hidden="true">${dayName.format(localDate(day.date))}</span>
        </button>`;
      });
    }

    function drawBars(days, {metric, goalMetric, increment, formatValue, formatTick, unit, goalLabel}) {
      const limit = increment * 4;
      const percent = value => (100 * value / limit) + '%';
      const goals = days.map(day => day[goalMetric]);
      const hasGoals = goals.some(goal => goal > 0);
      return drawChart(days, increment, formatTick, hasGoals, (day, index) => {
          const {date} = day;
          const value = day[metric];
          const label = formatValue(value);
          const available = Number.isSafeInteger(value);
          const height = percent(available ? value : 0);
          const description = available ? label + ' ' + unit : 'no ' + unit + ' data';
          const goal = goals[index];
          const status = goal > 0 ? goalStatus(value, goal) : '';
          const goalValue = formatValue(goal);
          const goalDescription = goal > 0 ? `, ${goalLabel} ${goalValue}${status ? ', ' + status : ''}` : '';
          const previousGoal = goals[index - 1];
          const nextGoal = goals[index + 1];
          const goalLine = goal > 0 ? `
            <span class="health-goal-line${previousGoal > 0 ? ' has-previous' : ''}${nextGoal > 0 ? ' has-next' : ''}" aria-hidden="true"></span>
            <span class="health-goal-value${goalLabelPosition(value, goal, limit)}${status === 'Goal met' ? ' is-met' : ''}" aria-hidden="true"><span>${goalValue.split(' ').join('<wbr> ')}</span></span>
            ${nextGoal > 0 && goal !== nextGoal ? `<span class="health-goal-join" style="bottom:${percent(Math.min(goal, nextGoal))}; height:${percent(Math.abs(goal - nextGoal))}" aria-hidden="true"></span>` : ''}` : '';
          return `<button type="button" class="health-day" aria-label="${esc(pretty(date) + ', ' + description + goalDescription)}" data-health-day="${date}">
            <span class="health-day-plot" style="--bar-height:${height};${goal > 0 ? '--goal-height:' + percent(goal) : ''}">
              <span class="health-bar${available ? '' : ' is-missing'}"></span>
              ${goalLine}
              <span class="health-bar-label" aria-hidden="true">${label.split(' ').map(part => `<span>${part}</span>`).join('')}</span>
            </span>
            <span class="health-day-footer" aria-hidden="true">
              <span class="health-weekday">${dayName.format(localDate(date))}</span>
              ${status ? goalMark(status) : ''}
            </span>
          </button>`;
      });
    }

    function drawHistory(start, end) {
      const metrics = ['steps', 'sleepSeconds', ...calories.map(({key}) => key)];
      const days = [...displayDays.values()].filter(day =>
        day.date >= start && day.date <= end && metrics.some(metric => day[metric] !== undefined)
      ).reverse();
      get('history-data').innerHTML = days.length ? `<table class="health-history">
        <thead><tr><th scope="col">Date</th><th scope="col">Steps</th><th scope="col">Sleep</th><th scope="col">Logged (kcal)</th><th scope="col">Burned (kcal)</th></tr></thead>
        <tbody>${days.map(day => `<tr><th scope="row">${esc(pretty(day.date))}</th><td>${count(day.steps)}</td><td>${duration(day.sleepSeconds)}</td><td>${count(day.caloriesLogged)}</td><td>${count(day.caloriesBurned)}</td></tr>`).join('')}</tbody>
      </table>${caloriesUnavailable ? '<p class="health-chart-note muted">Calorie data could not be loaded from Garmin.</p>' : ''}` : `<p class="empty">${loading ? 'Loading history…' : error ? 'History is unavailable for this period.' : 'No Garmin records for this date range.'}</p>`;
    }

    async function load({clear = false} = {}) {
      controller?.abort();
      const task = new AbortController();
      controller = task;
      error = '';
      loading = true;
      if (clear) {
        displayDays = new Map();
        caloriesUnavailable = false;
      }
      draw();
      try {
        const [start, end] = period();
        const query = new URLSearchParams({start, end});
        const response = await fetch(endpoint + '?' + query, {signal: task.signal, cache: 'no-store'});
        const data = await response.json();
        if (task.signal.aborted || !root.isConnected) return;
        if (!response.ok) {
          if (data.reconnect) {
            connected = true;
            reconnect = true;
            get('connection').open = true;
          }
          throw new Error(data.error || 'Could not sync with Garmin.');
        }
        if (connected !== data.connected) get('connection').open = !data.connected;
        connected = data.connected;
        reconnect = false;
        displayDays = new Map((data.days || []).map(day => [day.date, day]));
        caloriesUnavailable = data.caloriesUnavailable === true;
        syncedAt = data.syncedAt || '';
      } catch (failure) {
        if (task.signal.aborted || !root.isConnected) return;
        error = failure.message === 'Failed to fetch' || failure instanceof SyntaxError ? 'Could not sync with Garmin.' : failure.message;
      } finally {
        if (task === controller && root.isConnected) {
          loading = false;
          draw();
        }
      }
    }

    async function setConnection(method, key) {
      if (changingKey) return;
      const startingConnection = !connected || reconnect;
      changingKey = true;
      error = '';
      connectionError = '';
      controller?.abort();
      loading = false;
      draw();
      try {
        const options = method === 'PUT' ? {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify({key})} : {method};
        const response = await fetch(endpoint, options);
        const data = await response.json();
        if (!root.isConnected) return;
        if (!response.ok) {
          connectionError = data.error || 'Could not update the Garmin connection.';
          return;
        }
        connected = data.connected;
        reconnect = false;
        clearNutrition();
        get('key').value = '';
        displayDays = new Map();
        caloriesUnavailable = false;
        syncedAt = '';
        get('connection').open = !connected;
        if (connected) load({clear: true});
      } catch {
        connectionError = 'Could not update the Garmin connection.';
      } finally {
        if (root.isConnected) {
          changingKey = false;
          draw();
          if (connectionError || !connected) get('key').focus();
          else if (startingConnection) get('week').focus();
          else get('connection-title').focus();
        }
      }
    }

    function showMode(next) {
      if (mode === next) return;
      if (next === 'history') historyEnd = stepsEnd;
      else if (stepsEnd !== historyEnd) selected = stepsEnd = historyEnd;
      mode = next;
      load({clear: true});
    }

    function browse(direction) {
      if (mode === 'history') {
        const end = addDays(historyEnd, direction * 28);
        historyEnd = end > today ? today : end;
      } else {
        const end = addDays(stepsEnd, direction * 7);
        selected = stepsEnd = end > today ? today : end;
      }
      load({clear: true});
    }

    get('week').addEventListener('click', () => showMode('week'));
    get('history').addEventListener('click', () => showMode('history'));
    get('previous').addEventListener('click', () => browse(-1));
    get('next').addEventListener('click', () => browse(1));
    get('current').addEventListener('click', () => {
      selected = stepsEnd = historyEnd = today;
      load({clear: true});
    });
    get('date').addEventListener('change', event => {
      if (!event.target.validity.valid) return;
      if (mode === 'history') historyEnd = event.target.value;
      else selected = stepsEnd = event.target.value;
      load({clear: true});
    });
    get('data').addEventListener('click', event => {
      const day = event.target.closest('[data-health-day]')?.dataset.healthDay;
      if (day) selectDay(day);
    });
    get('sync').addEventListener('click', () => {
      nutrition?.refresh();
      load();
    });
    get('key-form').addEventListener('submit', event => {
      event.preventDefault();
      setConnection('PUT', get('key').value.trim());
    });
    get('disconnect').addEventListener('click', () => {
      if (window.confirm('Disconnect Garmin from lifesolver?')) setConnection('DELETE');
    });
    load();
    return {
      drawNutrition: () => nutrition?.draw(),
      dispose() {
        controller?.abort();
        clearNutrition();
      }
    };
  }

  window.DaymarkHealth = {mount};
})();
