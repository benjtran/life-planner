(() => {
  'use strict';

  const key = 'daymark-planner-v1';
  const $ = (id) => document.getElementById(id);
  const hosted = Boolean(document.querySelector('meta[name="daymark-hosted"]'));
  const mobileLayout = window.matchMedia('(max-width: 660px)');
  const mobileWorkoutActions = $('mobile-workout-actions');
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const pad = (value) => String(value).padStart(2, '0');
  const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const parseDate = (value) => new Date(`${value}T12:00:00`);
  const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(parseDate(value)) === value;
  const addDays = (value, days) => {
    const date = parseDate(value);
    date.setDate(date.getDate() + days);
    return dateKey(date);
  };
  const pretty = (value) => validDate(value) ? new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric', year: 'numeric'}).format(parseDate(value)) : '';
  const today = dateKey(new Date());
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const id = () => globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const {withDefaults, exerciseNameKey, workoutFor, pinWorkout, hasSavedWorkout, moveSavedWorkout, emptyWorkout, blankSet, activitiesFor, workoutItemId, formatRunPace, splitRunPace, applyWorkoutInputs, addSessionExercise, removeSessionExercise} = window.DaymarkSchedule;
  const blankDay = () => ({workout: emptyWorkout(), cardio: ''});
  const taskTone = (due) => !due ? 'none' : due === today ? 'today' : due === addDays(today, 1) ? 'tomorrow' : due < today ? 'overdue' : 'later';
  const mondayOf = (value) => addDays(value, -((parseDate(value).getDay() + 6) % 7));

  function storageRead(name) {
    try { return JSON.parse(localStorage.getItem(name)); } catch { return null; }
  }
  function storageWrite(name, value) {
    try { localStorage.setItem(name, JSON.stringify(value)); } catch { return false; }
    return true;
  }

  const saved = hosted ? null : storageRead(key);
  let state = withDefaults(saved?.state ?? {days: {}, tasks: []});
  let past = saved?.past || [];
  let future = saved?.future || [];
  let section = 'calendar';
  let date = today;
  let workoutDate = today;
  let view = 'month';
  let progressExercise = '';
  let progressMetric = '';
  let chartPoint = null;
  let chartPointPinned = false;
  const taskFilters = {day: 'all', all: 'open'};
  let taskScope = 'day';
  let trainingView = 'workout';
  let healthView;
  let templateId = '';
  let runTypeId = '';
  let toastTimer;
  const sync = {code: '', host: false, busy: false};
  let revision = saved?.revision ?? -1;
  const sections = {calendar: 'Calendar', tasks: 'Tasks', training: 'Training', health: 'Health'};
  const icons = {
    mark: '<circle cx="12" cy="12" r="2.5"/><path d="M8 5H7a2 2 0 0 0-2 2v1M19 8V7a2 2 0 0 0-2-2h-1M16 19h1a2 2 0 0 0 2-2v-1M5 16v1a2 2 0 0 0 2 2h1"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 5h2m3 0h2m3 0h1"/>',
    tasks: '<path d="m3 7 2 2 3-4m-5 9 2 2 3-4m3-5h10m-10 7h10m-10 5h10"/>',
    training: '<path d="M3 10v4m3-7v10m12-10v10m3-7v4m-15-2h12"/>',
    health: '<path d="M20.8 5.9a4.6 4.6 0 0 0-6.5 0L12 8.2 9.7 5.9a4.6 4.6 0 0 0-6.5 6.5l8.8 8.1 8.8-8.1a4.6 4.6 0 0 0 0-6.5Z"/><path d="M3 12h5l1.5-2.5 2.5 5 1.5-2.5H21"/>',
    plus: '<path d="M12 5v14M5 12h14"/>'
  };
  const icon = (name) => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${icons[name]}</svg>`;
  const themeIcon = `<svg class="icon theme-icon" aria-hidden="true" viewBox="0 0 24 24">
    <defs>
      <mask id="theme-crescent" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="white" stroke="none"/>
        <circle class="theme-cutout" cx="24" cy="0" r="7.1" fill="black" stroke="none"/>
      </mask>
    </defs>
    <g mask="url(#theme-crescent)">
      <circle class="theme-disc" cx="12" cy="12" r="4.75" fill="currentColor" stroke="none"/>
    </g>
    <path class="theme-rays" d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19"/>
  </svg>`;
  const brand = (extra = '') => `<div class="brand ${extra}"><span class="brand-mark">${icon('mark')}</span>lifesolver</div>`;
  const manualTask = task => ({...task, kind: 'task'});
  const itemsFor = (value) => [...state.tasks.filter(task => task.due === value).map(manualTask), ...activitiesFor(state, value, today)];

  function placeWorkoutActions() {
    const session = $('view').querySelector('.workout-session');
    if (!session) return;
    const actions = mobileWorkoutActions.firstElementChild || session.querySelector('.workout-actions');
    const destination = mobileLayout.matches ? mobileWorkoutActions : session;
    if (!actions || actions.parentElement === destination) return;
    const focused = document.activeElement;
    destination.append(actions);
    if (actions.contains(focused)) focused.focus({preventScroll: true});
  }

  function render() {
    const focused = document.activeElement;
    const focusRegion = focused?.closest('#sidebar, #mobile-nav, #mobile-workout-actions, #topbar, #heading, #view');
    const focusData = focused?.matches('button[data-action]') ? Object.entries(focused.dataset) : null;
    mobileWorkoutActions.replaceChildren();
    const previousCalendarPeriod = $('view').querySelector('.planner-calendar')?.dataset.period;
    const previousWeek = $('view').querySelector('.planner-schedule.is-week');
    const previousWeekDate = previousWeek?.querySelector('.schedule-day.is-selected [data-action="select-date"]')?.dataset.date;
    const previousWeekScroll = previousWeek?.scrollLeft;
    const previousChart = $('view').querySelector('.chart-scroll');
    const openRemovedExercises = $('view').querySelector('.removed-exercises[open]')?.dataset.date;
    const chartExercise = previousChart?.dataset.chartExercise;
    const chartScroll = previousChart?.scrollLeft;
    const chartAtEnd = previousChart && previousChart.scrollWidth - previousChart.clientWidth - chartScroll < 2;
    closeChartPoint();
    const nav = Object.entries(sections).map(([name, label]) => `<button class="nav-button" type="button" data-action="navigate" data-section="${name}"${section === name ? ' aria-current="page"' : ''}>${icon(name)}<span>${label}</span></button>`).join('') +
      '<span class="view-switcher-highlight" aria-hidden="true"></span>';
    $('sidebar').innerHTML = `${brand()}<nav class="section-switcher" aria-label="Main navigation">${nav}</nav>`;
    $('mobile-nav').innerHTML = nav;
    const dark = document.documentElement?.dataset.theme === 'dark';
    const themeToggle = `<button type="button" class="btn icon-button theme-toggle" data-action="toggle-theme" aria-label="Dark theme" title="Switch theme" aria-pressed="${dark}">${themeIcon}</button>`;
    $('topbar').innerHTML = `${brand('top-brand')}${themeToggle}`;
    $('heading').innerHTML = `<div class="page-heading"><h1>${sections[section]}</h1>${section === 'tasks' ? `<button type="button" class="btn primary" data-action="new-task">${icon('plus')} Add task</button>` : ''}</div>`;
    const trainingTabs = $('training-tabs');
    let activeTrainingTab;
    trainingTabs.hidden = section !== 'training';
    if (!trainingTabs.hidden) {
      Array.from(trainingTabs.querySelectorAll('button')).forEach((tab, index) => {
        const selected = tab.dataset.view === trainingView;
        tab.setAttribute('aria-pressed', String(selected));
        if (selected) {
          activeTrainingTab = tab;
          trainingTabs.style.setProperty('--active-tab', index);
        }
      });
    }
    if (section === 'health') {
      if (!$('view').querySelector('.health-view')) {
        const healthToday = dateKey(new Date());
        healthView = window.DaymarkHealth.mount($('view'), {
          hosted, today: healthToday, weekStart: mondayOf(healthToday), addDays, pretty, esc,
          getPreferences: () => state.nutritionDays || {}, saveNutritionDay,
        });
      } else healthView?.drawNutrition();
      return;
    }
    const weekStart = mondayOf(date);
    const allItems = section === 'tasks' && taskScope === 'all' ? [...state.tasks.map(manualTask), ...Array.from({length: 7}, (_, offset) => activitiesFor(state, addDays(weekStart, offset), today)).flat()] : [];
    const ctx = {state, date: section === 'training' ? workoutDate : date, today, view, esc, pretty, addDays, taskTone, taskFilter: taskFilters[taskScope], taskScope, itemsFor, allItems, weekStart, trainingView, templateId, runTypeId, progressExercise, progressMetric};
    $('view').innerHTML = window.DaymarkViews[section](ctx);
    placeWorkoutActions();
    const calendar = $('view').querySelector('.planner-calendar');
    if (calendar && previousCalendarPeriod && calendar.dataset.period !== previousCalendarPeriod) {
      calendar.classList.add('period-changed');
    }
    const removedExercises = $('view').querySelector('.removed-exercises');
    if (removedExercises && removedExercises.dataset.date === openRemovedExercises) removedExercises.open = true;
    const chart = $('view').querySelector('.chart-scroll');
    if (chart) chart.scrollLeft = chart.dataset.chartExercise === chartExercise && !chartAtEnd ? chartScroll : chart.scrollWidth;
    const week = $('view').querySelector('.planner-schedule.is-week');
    if (week) {
      const selected = week.querySelector('.schedule-day.is-selected');
      week.scrollLeft = date === previousWeekDate ? previousWeekScroll : selected?.offsetLeft || 0;
      if (focused === previousWeek) week.focus({preventScroll: true});
    }
    if (focusRegion && focusData) {
      const replacement = Array.from(focusRegion.querySelectorAll('button[data-action]')).find(button => !button.disabled && button.getClientRects().length && focusData.every(([key, value]) => button.dataset[key] === value));
      const fallback = (focusRegion === $('view') || focusRegion === mobileWorkoutActions) &&
        (activeTrainingTab || focusRegion.querySelector('[data-action="calendar-view"][aria-pressed="true"], [data-action="task-filter"][aria-pressed="true"]'));
      (replacement || fallback)?.focus?.({preventScroll: true});
    }
  }

  function renderViewSwitch(selector, update = render) {
    // Keep the highlight's current position if a second switch interrupts the first.
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
    const start = motion ? document.querySelector(selector)?.getBoundingClientRect() : null;
    update();
    if (!start?.width) return;
    const highlight = document.querySelector(selector);
    const end = highlight?.getBoundingClientRect();
    if (!end?.width) return;
    highlight.animate?.([
      {transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${start.width / end.width}, ${start.height / end.height})`},
      {transform: 'none'}
    ], {duration: 190, easing: 'cubic-bezier(.2, .75, .3, 1)'});
  }

  function persist() {
    return hosted || storageWrite(key, {state, revision, past: past.slice(-25), future: future.slice(-25)});
  }

  const plannerHeaders = () => sync.code ? {'X-Daymark-Code': sync.code} : {};

  function notify(message, canUndo = false) {
    clearTimeout(toastTimer);
    $('toast').innerHTML = `<span>${esc(message)}</span>${canUndo ? '<button class="btn" type="button" data-action="undo">Undo</button>' : ''}<button class="btn icon-button" type="button" data-action="dismiss-toast" aria-label="Dismiss notification">×</button>`;
    $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5800);
  }

  async function useState(next, nextPast, nextFuture, message, undoable = true) {
    next = withDefaults(next);
    if (hosted && revision < 0) { notify('lifesolver is still connecting. Try again in a moment.'); return false; }
    if (sync.busy) { notify('A change is still saving. Try again in a moment.'); return false; }
    if (JSON.stringify(next) === JSON.stringify(state)) { notify(message); return true; }
    if (hosted || sync.code) {
      sync.busy = true;
      try {
        const response = await fetch('api/planner', {method: 'PUT', headers: {'Content-Type': 'application/json', ...plannerHeaders()}, body: JSON.stringify({revision, state: next, past: nextPast.slice(-25), future: nextFuture.slice(-25)})});
        if (response.status === 409) {
          takeRemote(await response.json());
          notify('Another device changed the planner. Review it and try your edit again.');
          return false;
        }
        if (!response.ok) throw new Error('Save failed');
        revision = (await response.json()).revision;
      } catch {
        notify(hosted ? 'Couldn’t sync the planner. Check your connection and try again.' : 'Couldn’t save to the computer. Check the Wi‑Fi connection and try again.');
        return false;
      } finally { sync.busy = false; }
    }
    state = next;
    past = nextPast.slice(-25);
    future = nextFuture.slice(-25);
    const persisted = persist();
    render();
    notify(persisted || sync.code ? message : `${message} Browser storage is unavailable.`, undoable);
    return true;
  }

  function change(message, apply) {
    const next = copy(state);
    apply(next);
    return useState(next, [...past, {state, message}], [], message);
  }

  function saveNutritionDay(date, excluded) {
    const message = excluded ? 'Day excluded from weekly calories.' : 'Day included in weekly calories.';
    return change(message, next => {
      const days = next.nutritionDays ??= {};
      const day = {...days[date], excluded};
      if (!day.excluded) delete day.excluded;
      if (Object.keys(day).length) days[date] = day;
      else delete days[date];
    });
  }

  async function changeCompletion(item, message, apply) {
    const saved = await change(message, apply);
    if (saved && !item.done) {
      const button = Array.from($('view').querySelectorAll('.task-check[aria-pressed="true"]')).find(entry => entry.dataset.id === item.id);
      button?.classList.add('just-completed');
    }
    return saved;
  }

  function undo() {
    const entry = past.at(-1);
    if (entry) return useState(entry.state, past.slice(0, -1), [...future, {state, message: entry.message}], 'Change undone.', false);
  }

  function redo() {
    const entry = future.at(-1);
    if (entry) return useState(entry.state, [...past, {state, message: entry.message}], future.slice(0, -1), 'Change redone.');
  }

  function takeRemote(result) {
    if (!result.state || revision === result.revision) return;
    state = withDefaults(result.state);
    revision = result.revision;
    past = Array.isArray(result.past) ? result.past.slice(-25) : [];
    future = Array.isArray(result.future) ? result.future.slice(-25) : [];
    persist();
    render();
  }

  async function pair(code) {
    const response = await fetch('api/planner', {headers: {'X-Daymark-Code': code}, cache: 'no-store'});
    if (!response.ok) throw new Error('Pairing failed');
    let remote = await response.json();
    if (!remote.state && sync.host) {
      const initial = await fetch('api/planner', {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-Daymark-Code': code}, body: JSON.stringify({revision: remote.revision, state, past, future})});
      if (!initial.ok && initial.status !== 409) throw new Error('Setup failed');
      remote = await initial.json();
    }
    sync.code = code;
    try { sessionStorage.setItem('daymark-code', code); } catch { /* Pairing lasts until refresh. */ }
    if (revision === remote.revision && remote.state && JSON.stringify(state) !== JSON.stringify(remote.state)) revision = -1;
    if (remote.state) takeRemote(remote);
    else { revision = remote.revision; persist(); }
    render();
  }

  function showPairingDialog(message = '') {
    const dialog = $('devices');
    dialog.innerHTML = `<div class="dialog-title"><h2 id="device-title">Connect to your computer</h2><button class="btn icon-button" type="button" data-action="close-devices" aria-label="Close pairing dialog">×</button></div>
      <div class="device-body"><p>Enter the code from the pairing address printed by the launcher.</p>
        <form data-form="pair"><label>Pairing code<input name="code" inputmode="numeric" autocomplete="off" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label><button class="btn primary" type="submit">Connect</button></form>
        ${message ? `<p role="alert">${esc(message)}</p>` : ''}<div class="actions"><button type="button" class="btn" data-action="start-empty">Clear planner</button></div>
      </div>`;
    if (!dialog.open) dialog.showModal();
  }

  function taskEditor(itemId) {
    const task = itemId ? state.tasks.find((item) => item.id === itemId) : null;
    if (itemId && !task) return;
    const dialog = $('task-editor');
    dialog.innerHTML = `<div class="dialog-title"><h2 id="task-editor-title">${task ? 'Edit task' : 'Add task'}</h2><button class="btn icon-button" type="button" data-action="close-task-editor" aria-label="Close task editor">×</button></div>
      <form class="device-body" data-form="save-task" data-id="${esc(task?.id)}">
        <label>Task<input name="title" value="${esc(task?.title)}" maxlength="200" required autofocus enterkeyhint="next"></label>
        <label>Due date<input name="due" type="date" value="${esc(task?.due ?? (taskScope === 'day' ? date : today))}"></label>
        <div class="actions"><button class="btn primary" type="submit">${task ? 'Save task' : 'Add task'}</button>${task ? `<button class="btn danger-text" type="button" data-action="delete-task" data-id="${esc(task.id)}">Delete task</button>` : ''}</div>
      </form>`;
    dialog.showModal();
  }

  function navigate(target) {
    if (!(target in sections)) return;
    const changed = target !== section;
    if (changed && section === 'health') {
      healthView?.dispose();
      healthView = undefined;
    }
    if (changed && target === 'tasks' && taskScope === 'all') taskFilters.all = 'open';
    section = target;
    render();
    $('workspace').scrollTop = 0;
    window.scrollTo(0, 0);
    if (changed) {
      const heading = $('workspace').querySelector('h1');
      heading.tabIndex = -1;
      heading.focus({preventScroll: true});
    }
  }

  function stepDate(direction) {
    if (view === 'week') return addDays(date, direction * 7);
    const current = parseDate(date);
    const next = new Date(current.getFullYear(), current.getMonth() + direction, 1, 12);
    const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(last, current.getDate()));
    return dateKey(next);
  }

  const workoutForms = () => [...$('view').querySelectorAll('[data-form="save-set"], [data-form="save-cardio"]')];
  const formEdited = form => [...form.querySelectorAll('input')].some(input => input.value !== input.defaultValue || input.validity.badInput);
  const assignedWeekdays = data => [...new Set(data.getAll('weekday').map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))];

  function setExerciseRename(row, editing) {
    const form = row.querySelector('[data-form="rename-template-exercise"]');
    form.hidden = !editing;
    row.classList.toggle('is-renaming', editing);
    if (editing) {
      const input = form.elements.namedItem('name');
      input.focus();
      input.select();
    } else {
      form.reset();
      row.querySelector('[data-action="edit-template-exercise"]').focus();
    }
  }

  async function changeTemplateExercises(message, templateId, update) {
    const editor = $('view').querySelector('[data-form="save-template"]');
    const draft = editor?.dataset.id === templateId ? new FormData(editor) : null;
    const saved = await change(message, next => {
      const template = next.templates.find(entry => entry.id === templateId);
      if (template) update(template, next);
    });
    const current = $('view').querySelector('[data-form="save-template"]');
    if (saved && draft && current?.dataset.id === templateId) {
      current.elements.namedItem('title').value = draft.get('title');
      const weekdays = assignedWeekdays(draft);
      for (const checkbox of current.querySelectorAll('input[name="weekday"]')) {
        checkbox.checked = weekdays.includes(Number(checkbox.value));
      }
    }
    return saved;
  }

  const findLibraryExercise = (existingId, name) => state.exerciseLibrary.find(entry => existingId ? entry.id === existingId : exerciseNameKey(entry.name) === exerciseNameKey(name));

  async function addTemplateExercise(templateId, {existingId, name}) {
    const template = state.templates.find(entry => entry.id === templateId);
    if (!template) return;
    const existing = findLibraryExercise(existingId, name);
    if (existingId && !existing) return notify('Choose an exercise to add.');
    if (existing && template.exercises.some(entry => entry.id === existing.id)) return notify('This exercise is already on this workout day.');
    const exercise = existing || {id: id(), name};
    const saved = await changeTemplateExercises(existing ? 'Existing exercise added to workout day.' : 'Exercise created and added to workout day.', templateId, (entry, next) => {
      if (!existing) next.exerciseLibrary.push(exercise);
      entry.exercises.push(exercise);
    });
    if (saved) {
      const selector = existingId ? '[data-form="link-template-exercise"] select' : '[data-form="add-template-exercise"] input';
      ($('view').querySelector(selector) || $('view').querySelector('[data-form="add-template-exercise"] input'))?.focus();
    }
  }

  const isEntryField = field => field instanceof HTMLInputElement
    && ['text', 'number', 'date', 'email', 'tel', 'url', 'search', 'password'].includes(field.type)
    && !field.matches(':disabled, [readonly]') && field.getClientRects().length > 0;

  function advanceEntry(event) {
    const field = event.target;
    if (event.key !== 'Enter' || event.isComposing || event.repeat || event.defaultPrevented
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !isEntryField(field) || !field.form) return;
    const workout = field.closest('.exercise-list');
    const fields = [...(workout ? workout.querySelectorAll('input') : field.form.elements)].filter(isEntryField);
    const next = fields[fields.indexOf(field) + 1];
    if (!next && !workout) return;
    event.preventDefault();
    if (!field.reportValidity()) return;
    if (next) next.focus();
    else field.form.requestSubmit();
  }

  function changeWorkout(message, update, preserveEntriesOnUndo = false) {
    const forms = workoutForms();
    if (forms.some(form => !form.reportValidity())) return false;
    const inputs = forms.filter(formEdited).map(form => ({...form.dataset, values: Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, value.trim()]))}));
    const next = copy(state);
    const workout = inputs.length ? applyWorkoutInputs(next, workoutDate, inputs, today) : pinWorkout(next, workoutDate, today);
    const before = preserveEntriesOnUndo && inputs.length ? copy(next) : state;
    update(workout, next);
    return useState(next, [...past, {state: before, message}], [], message);
  }

  function openSessionExercisePicker() {
    if (workoutForms().some(form => !form.reportValidity())) return;
    const dialog = $('session-exercise-picker');
    dialog.innerHTML = window.DaymarkViews.sessionExercisePicker(state, workoutFor(state, workoutDate, today), esc);
    dialog.showModal();
    dialog.querySelector('select, input')?.focus({preventScroll: true});
  }

  async function saveSessionExercise({existingId, name}) {
    const dialog = $('session-exercise-picker');
    const notice = dialog.querySelector('[data-session-exercise-error]');
    const showError = message => {
      notice.textContent = message;
      notice.hidden = false;
    };
    if (!existingId && !name) return showError('Enter an exercise name.');
    const existing = findLibraryExercise(existingId, name);
    if (existingId && !existing) return showError('Choose an exercise from your library.');
    if (existing && workoutFor(state, workoutDate, today).exercises.some(entry => !entry.removedFromPlan && (entry.exerciseId || entry.id) === existing.id)) {
      return showError('This exercise is already in this session.');
    }
    const exercise = existing || {id: id(), name};
    let rowId;
    notice.hidden = true;
    const saved = await changeWorkout('Exercise added to this session.', (workout, next) => {
      if (!existing) next.exerciseLibrary.push(exercise);
      rowId = addSessionExercise(next, workoutDate, workout, exercise).id;
    }, true);
    if (!saved) return showError('Couldn’t save the exercise. Try again.');
    dialog.close();
    const firstSet = workoutForms().find(form => form.dataset.id === rowId);
    (firstSet?.elements.namedItem('reps') || $('view').querySelector('[data-action="open-session-exercise-picker"]'))?.focus();
  }

  function saveWorkoutProgress() {
    if (!workoutForms().some(formEdited)) return notify('Workout progress is up to date.');
    return changeWorkout('Workout progress saved.', () => {});
  }

  async function leaveWorkout(onSaved) {
    if (workoutForms().some(formEdited) && !await saveWorkoutProgress()) return false;
    onSaved();
    return true;
  }

  function showWorkoutDate(nextDate, nextView = trainingView) {
    return leaveWorkout(() => {
      workoutDate = nextDate;
      trainingView = nextView;
      render();
      $('training-date')?.focus({preventScroll: true});
    });
  }

  function openMoveWorkout() {
    if (!hasSavedWorkout(state, workoutDate)) return;
    const dialog = $('move-workout');
    const title = state.days[workoutDate].workout.title || 'Workout';
    dialog.innerHTML = `<div class="dialog-title"><h2 id="move-workout-title">Move workout</h2>
      <button class="btn icon-button" type="button" data-action="close-move-workout" aria-label="Close Move workout">×</button></div>
      <form class="device-body" data-form="move-workout">
        <p class="muted">${esc(title)} · ${esc(pretty(workoutDate))}</p>
        <label>New session date<input type="date" name="destination" max="${today}" required autofocus></label>
        <p class="danger-text" role="alert" hidden></p>
        <div class="actions"><button class="btn primary" type="submit">Move to this date</button></div>
      </form>`;
    dialog.showModal();
  }

  async function saveMovedWorkout(destination, form) {
    const source = workoutDate;
    const explain = message => {
      const error = form.querySelector('[role="alert"]');
      error.textContent = message;
      error.hidden = false;
    };
    if (!validDate(destination) || destination > today || destination === source) return explain('Choose a different date, up to today.');
    const preview = copy(state);
    if (!moveSavedWorkout(preview, source, destination)) return explain('Choose an empty date. An existing workout will be kept.');

    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const edited = workoutForms().some(formEdited);
      if (edited && !await saveWorkoutProgress()) return explain('Save your workout entries before moving it.');
      const next = edited ? copy(state) : preview;
      if (edited && !moveSavedWorkout(next, source, destination)) return explain('That date is no longer available.');
      const message = 'Workout moved to ' + pretty(destination) + '.';
      if (!await useState(next, [...past, {state, message}], [], message)) return explain('Couldn’t move the workout. Try again.');
      $('move-workout').close();
      await showWorkoutDate(destination);
    } finally {
      submit.disabled = false;
    }
  }

  function createWorkoutForm() {
    trainingView = 'templates';
    templateId = '';
    render();
    $('view').querySelector('[data-form="save-template"] input[name="title"]')?.focus();
  }

  function closeChartPoint() {
    if (!chartPoint) return;
    chartPoint.classList.remove('is-inspected');
    chartPoint.closest('.chart-frame').querySelector('.chart-tooltip').hidden = true;
    chartPoint = null;
    chartPointPinned = false;
  }

  function positionChartTooltip() {
    if (!chartPoint) return;
    const anchor = chartPoint.getBoundingClientRect();
    const scroller = chartPoint.closest('.chart-scroll').getBoundingClientRect();
    const center = anchor.left + anchor.width / 2;
    if (center < scroller.left || center > scroller.right || anchor.bottom < 0 || anchor.top > innerHeight) {
      closeChartPoint();
      return;
    }
    const tooltip = chartPoint.closest('.chart-frame').querySelector('.chart-tooltip');
    tooltip.style.left = `${Math.max(8, Math.min(center - tooltip.offsetWidth / 2, innerWidth - tooltip.offsetWidth - 8))}px`;
    const above = anchor.top - tooltip.offsetHeight - 6;
    tooltip.style.top = `${above >= 8 ? above : Math.min(anchor.bottom + 6, innerHeight - tooltip.offsetHeight - 8)}px`;
  }

  function showChartPoint(point, pinned = false) {
    closeChartPoint();
    chartPoint = point;
    chartPointPinned = pinned;
    point.classList.add('is-inspected');
    const tooltip = point.closest('.chart-frame').querySelector('.chart-tooltip');
    const {pointDate, pointLabel, pointValue} = point.dataset;
    const [date, label, value] = tooltip.children;
    date.textContent = pointDate;
    label.textContent = pointLabel;
    value.textContent = pointValue;
    tooltip.hidden = false;
    positionChartTooltip();
  }

  $('view').addEventListener('pointerover', (event) => {
    const point = event.target.closest('[data-chart-point]');
    if (point && point !== chartPoint && event.pointerType !== 'touch') showChartPoint(point);
  });
  $('view').addEventListener('pointerout', (event) => {
    if (chartPoint === event.target && !chartPointPinned && chartPoint !== document.activeElement) closeChartPoint();
  });
  $('view').addEventListener('focusin', (event) => {
    if (event.target.matches('[data-chart-point]') && event.target !== chartPoint) showChartPoint(event.target);
  });
  $('view').addEventListener('focusout', (event) => {
    if (chartPoint === event.target) closeChartPoint();
  });
  window.addEventListener('scroll', positionChartTooltip, {capture: true, passive: true});
  window.addEventListener('resize', positionChartTooltip);
  mobileLayout.addEventListener('change', placeWorkoutActions);

  document.addEventListener('click', (event) => {
    const point = event.target.closest('[data-chart-point]');
    if (point) {
      if (point === chartPoint && chartPointPinned) closeChartPoint();
      else showChartPoint(point, true);
      return;
    }
    closeChartPoint();
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled) return;
    const {action, id: itemId, index, exercise: exerciseId} = button.dataset;
    const actionDate = validDate(button.dataset.date) ? button.dataset.date : date;
    switch (action) {
      case 'navigate': {
        const target = button.dataset.section;
        if (target === section) return;
        const nav = button.closest('#mobile-nav') ? '#mobile-nav' : '#sidebar nav';
        return leaveWorkout(() => {
          if (target === 'training' && trainingView === 'workout') workoutDate = today;
          renderViewSwitch(`${nav} > .view-switcher-highlight`, () => navigate(target));
        });
      }
      case 'new-task': return taskEditor();
      case 'open-workout': workoutDate = actionDate; trainingView = 'workout'; return navigate('training');
      case 'edit-session': return showWorkoutDate(actionDate, 'workout');
      case 'exercise-progress': return leaveWorkout(() => {
        progressExercise = exerciseId;
        progressMetric = '';
        trainingView = 'progress';
        render();
        $('view').querySelector('[data-change="progress-exercise"]')?.focus();
      });
      case 'training-view': {
        const target = button.dataset.view;
        if (target === trainingView) return;
        return leaveWorkout(() => {
          trainingView = target;
          if (target === 'workout') workoutDate = today;
          render();
        });
      }
      case 'task-filter':
        if (taskFilters[taskScope] === button.dataset.filter) return;
        taskFilters[taskScope] = button.dataset.filter;
        return renderViewSwitch('.task-filters > .view-switcher-highlight');
      case 'task-scope':
        if (taskScope === button.dataset.scope) return;
        taskScope = button.dataset.scope;
        if (taskScope === 'all') taskFilters.all = 'open';
        return renderViewSwitch('.tasks-scope > .view-switcher-highlight');
      case 'task-prev': date = addDays(date, -1); return render();
      case 'task-next': date = addDays(date, 1); return render();
      case 'task-today': date = today; return render();
      case 'select-template': templateId = itemId; return render();
      case 'delete-template': return change('Workout day deleted.', (next) => { next.templates = next.templates.filter(template => template.id !== itemId); });
      case 'edit-template-exercise': {
        const open = $('view').querySelector('.template-exercise.is-renaming');
        if (open) setExerciseRename(open, false);
        return setExerciseRename(button.closest('.template-exercise'), true);
      }
      case 'cancel-exercise-rename': return setExerciseRename(button.closest('.template-exercise'), false);
      case 'delete-template-exercise': return changeTemplateExercises('Exercise removed from workout day.', itemId, template => {
        template.exercises = template.exercises.filter(entry => entry.id !== exerciseId);
      }).then(saved => {
        if (saved) $('view').querySelector('[data-form="add-template-exercise"] input')?.focus();
      });
      case 'select-run-type':
        runTypeId = itemId;
        render();
        return $('view').querySelector('[data-form="save-run-type"] input[name="title"]')?.focus();
      case 'delete-run-type': return change('Run type deleted.', (next) => { next.runTypes = next.runTypes.filter(run => run.id !== itemId); });
      case 'select-date':
        date = actionDate;
        taskScope = 'day';
        taskFilters.day = 'all';
        return navigate('tasks');
      case 'calendar-view':
        if (view === button.dataset.view) return;
        view = button.dataset.view;
        return renderViewSwitch('.calendar-views .view-switcher-highlight');
      case 'calendar-prev': date = stepDate(-1); return render();
      case 'calendar-next': date = stepDate(1); return render();
      case 'calendar-today': date = today; return render();
      case 'edit-task': return taskEditor(itemId);
      case 'close-task-editor': return $('task-editor').close();
      case 'toggle-task': {
        const task = state.tasks.find((item) => item.id === itemId);
        if (task) return changeCompletion(task, task.done ? 'Task restored.' : 'Task completed.', (next) => { next.tasks.find((item) => item.id === itemId).done = !task.done; });
        return;
      }
      case 'delete-task': return change('Task deleted.', (next) => { next.tasks = next.tasks.filter((item) => item.id !== itemId); }).then((saved) => { if (saved) $('task-editor').close(); });
      case 'toggle-planned': {
        const item = activitiesFor(state, actionDate, today).find(entry => entry.id === itemId);
        if (item) return changeCompletion(item, item.done ? 'Marked as to do.' : 'Marked complete.', (next) => {
          if (item.kind === 'workout' && !item.done) pinWorkout(next, actionDate, today);
          next.plannedCompletions[itemId] = !item.done;
        });
        return;
      }
      case 'workout-today': return showWorkoutDate(today);
      case 'open-move-workout': return openMoveWorkout();
      case 'close-move-workout': return $('move-workout').close();
      case 'open-session-exercise-picker': return openSessionExercisePicker();
      case 'close-session-exercise-picker': return $('session-exercise-picker').close();
      case 'remove-session-exercise': return changeWorkout('Exercise removed from this session.', workout => removeSessionExercise(workout, itemId), true);
      case 'add-set': {
        let nextSet;
        return Promise.resolve(changeWorkout('Set added.', (workout) => {
          const entry = workout.exercises.find(exercise => exercise.id === itemId);
          if (!entry) return;
          const sets = entry.sets ||= [];
          nextSet = sets.length;
          sets.push(blankSet());
        }, true)).then(saved => {
          if (!saved) return;
          workoutForms().find(form => form.dataset.id === itemId && Number(form.dataset.index) === nextSet)?.elements.namedItem('reps')?.focus();
        });
      }
      case 'delete-set': return changeWorkout('Set deleted.', (workout) => workout.exercises.find(entry => entry.id === itemId)?.sets.splice(Number(index), 1), true);
      case 'save-workout-progress': return saveWorkoutProgress();
      case 'progress-metric': progressMetric = button.dataset.metric; return render();
      case 'finish-workout': {
        const session = workoutDate;
        return Promise.resolve(changeWorkout('Workout completed.', (_, next) => {
          next.plannedCompletions[workoutItemId(session)] = true;
        }, true)).then(saved => {
          if (saved && workoutDate === session) document.querySelector('.workout-actions [data-action="view-workout-task"]')?.focus({preventScroll: true});
        });
      }
      case 'view-workout-task': return leaveWorkout(() => {
        date = workoutDate;
        taskScope = 'day';
        taskFilters.day = 'all';
        navigate('tasks');
      });
      case 'toggle-theme': return window.LifesolverAppearance.toggle();
      case 'undo': return undo();
      case 'dismiss-toast': $('toast').hidden = true; return;
      case 'close-devices': return $('devices').close();
      case 'start-empty':
        if (!window.confirm('Clear all workouts, runs, and tasks? You can undo this.')) return;
        $('devices').close();
        return change('Planner cleared.', (next) => {
          next.days = Object.fromEntries(Object.entries(next.days).filter(([, day]) => day.meals).map(([key, day]) => [key, {...blankDay(), meals: day.meals}]));
          next.tasks = [];
          next.templates = [];
          next.runs = [];
          next.runTypes = [];
          next.plannedCompletions = {};
        });
    }
  });

  document.addEventListener('change', async (event) => {
    const field = event.target;
    if (field.dataset.change === 'workout-date') {
      if (!validDate(field.value) || !await showWorkoutDate(field.value)) field.value = workoutDate;
    }
    if (field.dataset.change === 'progress-exercise') { progressExercise = field.value; render(); $('view').querySelector('[data-change="progress-exercise"]')?.focus(); }
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    const {form: action, id: itemId, exercise: exerciseId} = form.dataset;
    if (!action) return;
    event.preventDefault();
    const data = new FormData(form);
    const get = (name) => String(data.get(name) ?? '').trim();
    switch (action) {
      case 'move-workout': return saveMovedWorkout(get('destination'), form);
      case 'link-session-exercise': return saveSessionExercise({existingId: get('exercise')});
      case 'create-session-exercise': return saveSessionExercise({name: get('name')});
      case 'save-task': {
        const title = get('title');
        if (!title) return;
        const due = validDate(get('due')) ? get('due') : '';
        const saved = await change(itemId ? 'Task updated.' : 'Task added.', (next) => {
          if (itemId) {
            const task = next.tasks.find((item) => item.id === itemId);
            if (task) Object.assign(task, {title, due});
          } else next.tasks.push({id: id(), title, due, done: false});
        });
        if (saved) {
          $('task-editor').close();
          if (taskScope === 'day' && due) date = due;
          if (!due && taskScope === 'day') {
            taskScope = 'all';
            taskFilters.all = 'open';
          }
          if (section === 'tasks' && !itemId && taskFilters[taskScope] === 'done') taskFilters[taskScope] = 'open';
          render();
          $('heading').querySelector('[data-action="new-task"]')?.focus({preventScroll: true});
        }
        return;
      }
      case 'save-template': {
        const title = get('title');
        if (!title) return;
        const weekdays = assignedWeekdays(data);
        const entryId = itemId || id();
        const committed = await change(itemId ? 'Workout saved.' : 'Workout created. Add exercises below.', (next) => {
          const entry = next.templates.find(template => template.id === entryId);
          if (entry) Object.assign(entry, {title, weekdays});
          else next.templates.push({id: entryId, title, weekdays, exercises: [], startDate: today});
        });
        if (committed && itemId) createWorkoutForm();
        else if (committed) { templateId = entryId; render(); $('view').querySelector('[data-form="add-template-exercise"] input')?.focus(); }
        return;
      }
      case 'add-template-exercise': {
        const name = get('name');
        if (!name) return notify('Enter an exercise name.');
        return addTemplateExercise(itemId, {name});
      }
      case 'link-template-exercise': {
        const existingId = get('exercise');
        if (!existingId) return notify('Choose an exercise to add.');
        return addTemplateExercise(itemId, {existingId});
      }
      case 'rename-template-exercise': {
        const name = get('name');
        if (!name) return notify('Enter an exercise name.');
        if (state.exerciseLibrary.some(entry => entry.id !== exerciseId && exerciseNameKey(entry.name) === exerciseNameKey(name))) {
          return notify('That name is already used by another exercise.');
        }
        const saved = await changeTemplateExercises('Exercise renamed across workouts and progress.', itemId, (_, next) => {
          const exercise = next.exerciseLibrary.find(entry => entry.id === exerciseId);
          if (exercise) exercise.name = name;
        });
        if (saved) {
          const edit = [...$('view').querySelectorAll('[data-action="edit-template-exercise"]')].find(button => button.dataset.id === itemId && button.dataset.exercise === exerciseId);
          if (edit) {
            const row = edit.closest('.template-exercise');
            if (row.classList.contains('is-renaming')) setExerciseRename(row, false);
            else edit.focus();
          }
        }
        return;
      }
      case 'save-run-type': {
        const title = get('title');
        const distance = Number(get('distance'));
        const pace = formatRunPace(get('paceMinutes'), get('paceSeconds'));
        const intensity = get('intensity');
        const weekdays = assignedWeekdays(data);
        if (!title || !Number.isFinite(distance) || distance <= 0 || !['high', 'low'].includes(intensity)) return;
        if (pace === null) { notify('Enter a pace greater than zero, with seconds between 0 and 59.'); return; }
        const committed = await change(itemId || !weekdays.length ? 'Run type saved.' : 'Run scheduled.', (next) => {
          const type = next.runTypes.find(entry => entry.id === itemId);
          const details = {title, distance, pace, intensity, weekdays};
          if (!pace && type?.pace && !splitRunPace(type.pace)) details.pace = type.pace;
          if (type) Object.assign(type, details);
          else next.runTypes.push({id: id(), startDate: today, ...details});
        });
        if (committed) { runTypeId = ''; render(); }
        return;
      }
      case 'save-set':
      case 'save-cardio': return saveWorkoutProgress();
      case 'pair':
        try { await pair(get('code')); $('devices').close(); notify('Device connected.'); }
        catch { showPairingDialog('Couldn’t connect. Check the code and try again.'); }
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeChartPoint();
      const rename = event.target.closest?.('.template-exercise.is-renaming');
      if (rename) setExerciseRename(rename, false);
    }
    advanceEntry(event);
    if ((!event.metaKey && !event.ctrlKey) || event.altKey || event.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const char = event.key.toLowerCase();
    if (char === 'z' || char === 'y') {
      event.preventDefault();
      if (event.shiftKey || char === 'y') redo(); else undo();
    }
  });

  async function initConnection() {
    if (!location.protocol.startsWith('http')) return;
    if (hosted) return refreshFromHost();
    try {
      const response = await fetch('api/config', {cache: 'no-store'});
      if (!response.ok) return;
      const config = await response.json();
      sync.host = config.host;
      const previousCode = config.code || sessionStorage.getItem('daymark-code');
      if (previousCode) {
        try { await pair(previousCode); } catch { if (!sync.host) showPairingDialog('Enter the computer’s current pairing code.'); }
      } else if (!sync.host) showPairingDialog();
    } catch { /* The standalone browser version works without the launcher. */ }
    render();
  }

  async function refreshFromHost() {
    const editing = () => document.activeElement?.closest('form') || workoutForms().some(formEdited);
    if ((!hosted && !sync.code) || sync.busy || document.hidden || (revision >= 0 && editing())) return;
    try {
      const seenRevision = revision;
      const response = await fetch('api/planner', {headers: plannerHeaders(), cache: 'no-store'});
      if (!response.ok) return;
      const remote = await response.json();
      if (!sync.busy && revision === seenRevision && (revision < 0 || !editing())) takeRemote(remote);
    } catch { /* Check again on the next interval. */ }
  }

  render();
  persist();
  initConnection();
  setInterval(refreshFromHost, 3000);
})();
