import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createHostedHandler} from '../hosting/sites-worker.mjs';

const worker = createHostedHandler({'/index.html': {type: 'text/html', body: 'Daymark'}});
const request = (path, user, options = {}) => new Request(`https://daymark.example${path}`, {
  ...options,
  headers: {...options.headers, ...(user ? {'oai-authenticated-user-id': user} : {})},
});

test('hosted pages and planner require a signed-in user', async () => {
  for (const path of ['/', '/api/planner']) assert.equal((await worker.fetch(request(path))).status, 401);
  assert.equal(await (await worker.fetch(request('/', 'owner'))).text(), 'Daymark');
});

test('the hosted store isolates accounts and rejects stale edits', async (t) => {
  let DatabaseSync;
  try { ({DatabaseSync} = await import('node:sqlite')); }
  catch { return t.skip('This Node version has no SQLite module'); }
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../drizzle/0000_planners.sql', import.meta.url), 'utf8'));
  const env = {DB: {prepare: sql => ({bind: (...args) => ({first: async () => db.prepare(sql).get(...args)})})}};
  const get = async user => (await worker.fetch(request('/api/planner', user), env)).json();
  const put = (user, revision) => worker.fetch(request('/api/planner', user, {
    method: 'PUT', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({revision, state: {days: {}, tasks: [{id: 'task'}]}, past: [], future: []}),
  }), env);

  assert.equal((await get('owner')).revision, 0);
  const saves = await Promise.all([put('owner', 0), put('owner', 0)]);
  assert.deepEqual(saves.map(response => response.status).sort(), [200, 409]);
  assert.equal((await get('owner')).state.tasks.length, 1);
  assert.equal((await get('other')).state.tasks.length, 0);
  assert.equal((await put('owner', 1)).status, 200);
  assert.equal((await get('owner')).revision, 2);
});

test('Garmin is private per account and returns only the requested daily metrics', async (t) => {
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../drizzle/0001_garmin_connections.sql', import.meta.url), 'utf8'));
  const env = {
    GARMIN_KEY_ENCRYPTION_KEY: '11'.repeat(32),
    DB: {prepare: sql => ({bind: (...args) => ({first: async () => db.prepare(sql).get(...args)})})},
  };
  const key = 'garmin-test-key';
  const token = `header.${Buffer.from(JSON.stringify({exp: Math.floor(Date.now() / 1000) + 600})).toString('base64url')}.signature`;
  const upstream = [];
  let summarizingCaloriesFails = false;
  let proteinRequestFails = false;
  const garminWorker = createHostedHandler({}, async (url, {headers, method, redirect}) => {
    const {origin, pathname, searchParams} = new URL(url);
    assert.equal(origin, 'https://personal.connectapi.garmin.com');
    assert.equal(redirect, 'manual');
    upstream.push(pathname);
    if (method === 'POST') {
      if (headers.Authorization === 'ApiKey redirect-test-key') {
        return new Response(null, {status: 302, headers: {Location: 'https://redirect.example/'}});
      }
      return headers.Authorization === 'ApiKey ' + key ? new Response(token) : new Response(null, {status: 401});
    }
    assert.equal(headers.Authorization, 'Bearer ' + token);
    if (pathname.endsWith('/2026-11-23/2026-11-28')) return Response.json([
      {calendarDate: '2026-11-23', totalSteps: 0, stepGoal: 50},
      {calendarDate: '2026-11-24', stepGoal: 6250},
      {calendarDate: '2026-11-28', totalSteps: 4567, totalDistance: 3000, stepGoal: 0},
      {calendarDate: '2026-11-29', totalSteps: 333},
    ]);
    if (pathname === '/usersummary-service/v2/dailysummaries') {
      assert.equal(searchParams.get('startDate'), '2026-11-23');
      assert.equal(searchParams.get('endDate'), '2026-11-28');
      if (summarizingCaloriesFails) return new Response(null, {status: 503});
      return Response.json({data: [
        {calendarDate: '2026-11-23', calories: {burnedTotal: 1965, burnedActive: 465}},
        {calendarDate: '2026-11-25', calories: {consumedValue: 0}},
        {calendarDate: '2026-11-28', calories: {consumedValue: 1520, burnedTotal: 2432, consumedRemaining: 740}, heartRate: {resting: 52}},
        {calendarDate: '2026-11-29', calories: {consumedValue: 2210, burnedTotal: 2400}},
      ]});
    }
    if (pathname.startsWith('/nutrition-service/food/logs/')) {
      assert.equal(searchParams.get('includeGoals'), 'false');
      assert.equal(searchParams.get('includeMedia'), 'false');
      const date = pathname.split('/').at(-1);
      if (date === '2026-11-24' && proteinRequestFails) return new Response(null, {status: 503});
      const grams = {'2026-11-23': 0, '2026-11-24': 80, '2026-11-26': 76.5, '2026-11-28': -5}[date] ?? null;
      return Response.json({mealDate: date, dailyNutritionContent: {protein: grams, fat: 76}, dailyNutritionGoals: {protein: 111}});
    }
    assert.equal(pathname, '/sleep-service/sleep/dailySleepSummariesByDate');
    assert.equal(searchParams.get('startDate'), '2026-11-23');
    assert.equal(searchParams.get('endDate'), '2026-11-28');
    return Response.json([
      {calendarDate: '2026-11-24', sleepNeed: {actual: 0, baseline: 420}, nextSleepNeed: {actual: 460}},
      {calendarDate: '2026-11-28', sleepTimeSeconds: 29100, sleepNeed: {actual: 470, baseline: 480}, nextSleepNeed: {actual: 510}, sleepScore: 88, id: 1234},
    ]);
  });

  const health = '/api/garmin?start=2026-11-23&end=2026-11-28';
  const get = (user, path = health) => garminWorker.fetch(request(path, user), env);
  const connect = (user, origin, value = key) => garminWorker.fetch(request('/api/garmin', user, {
    method: 'PUT', headers: {Origin: origin, 'Content-Type': 'application/json'}, body: JSON.stringify({key: value}),
  }), env);
  assert.equal((await get(undefined)).status, 401);
  assert.equal((await connect('owner', 'https://another.example')).status, 403);
  assert.equal((await get('owner', '/api/garmin?start=2026-10-01&end=2026-11-28')).status, 400);
  assert.equal((await get('owner', '/api/garmin?start=2026-11-31&end=2026-12-01')).status, 400);
  assert.equal((await get('owner', '/api/garmin?start=2026-11-23&end=2026-11-30&protein=1')).status, 400);
  assert.deepEqual(await (await get('owner')).json(), {connected: false});
  assert.equal(upstream.length, 0);
  assert.equal((await connect('owner', 'https://daymark.example', 'redirect-test-key')).status, 502);
  assert.equal(upstream.length, 1);
  assert.deepEqual(await (await get('owner')).json(), {connected: false});

  const connected = await connect('owner', 'https://daymark.example');
  assert.equal(connected.status, 200);
  assert.deepEqual(await connected.json(), {connected: true});
  const row = db.prepare('SELECT * FROM garmin_connections').get();
  assert.equal(row.user_id, 'owner');
  assert.notEqual(row.encrypted_key, key);
  assert.equal(row.encrypted_key.includes(key), false);

  assert.equal((await connect('owner', 'https://daymark.example', 'bad')).status, 422);
  const freshWorker = createHostedHandler({}, async (_url, {headers}) => {
    assert.equal(headers.Authorization, 'ApiKey ' + key);
    return new Response(null, {status: 401});
  });
  const expired = await freshWorker.fetch(request(health, 'owner'), env);
  assert.equal((await expired.json()).reconnect, true);
  const stats = await get('owner');
  assert.equal(stats.headers.get('Cache-Control'), 'no-store');
  const payload = await stats.json();
  assert.deepEqual(payload.days, [
    {date: '2026-11-23', steps: 0, stepGoal: 50, caloriesBurned: 1965},
    {date: '2026-11-24', stepGoal: 6250},
    {date: '2026-11-25', caloriesLogged: 0},
    {date: '2026-11-28', steps: 4567, sleepSeconds: 29100, sleepGoalSeconds: 28200, caloriesLogged: 1520, caloriesBurned: 2432},
  ]);
  assert.equal(payload.caloriesUnavailable, false);
  assert.equal(payload.proteinUnavailable, undefined);
  assert.ok(Number.isFinite(Date.parse(payload.syncedAt)));
  assert.deepEqual(await (await get('other')).json(), {connected: false});
  summarizingCaloriesFails = true;
  const partial = await (await get('owner')).json();
  assert.equal(partial.caloriesUnavailable, true);
  assert.equal(partial.days.at(-1).sleepSeconds, 29100);
  assert.equal(partial.days.at(-1).caloriesBurned, undefined);

  summarizingCaloriesFails = false;
  const beforeNutrition = upstream.length;
  const nutrition = await (await get('owner', health + '&protein=1')).json();
  assert.equal(nutrition.proteinUnavailable, false);
  assert.deepEqual(nutrition.days, [
    {date: '2026-11-23', caloriesBurned: 1965, proteinGrams: 0},
    {date: '2026-11-24', proteinGrams: 80},
    {date: '2026-11-25', caloriesLogged: 0},
    {date: '2026-11-26', proteinGrams: 76.5},
    {date: '2026-11-28', caloriesLogged: 1520, caloriesBurned: 2432},
  ]);
  assert.deepEqual(upstream.slice(beforeNutrition), [
    '/usersummary-service/v2/dailysummaries',
    ...[23, 24, 25, 26, 27, 28].map(day => '/nutrition-service/food/logs/2026-11-' + day),
  ]);
  proteinRequestFails = true;
  const partialNutrition = await (await get('owner', health + '&protein=1')).json();
  assert.equal(partialNutrition.proteinUnavailable, true);
  assert.equal(partialNutrition.caloriesUnavailable, false);
  assert.deepEqual(partialNutrition.days, nutrition.days.filter(day => day.date !== '2026-11-24'));

  const disconnect = (origin, user = 'owner') => garminWorker.fetch(request('/api/garmin', user, {
    method: 'DELETE', headers: {Origin: origin},
  }), env);
  assert.equal((await disconnect('https://another.example')).status, 403);
  assert.equal((await disconnect('https://daymark.example', 'other')).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM garmin_connections').get().count, 1);
  assert.equal((await disconnect('https://daymark.example')).status, 200);
  assert.deepEqual(await (await get('owner')).json(), {connected: false});
});
