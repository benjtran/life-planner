const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'},
});

const empty = () => ({revision: 0, state: {days: {}, tasks: []}, past: [], future: []});
const validState = state => state?.days && typeof state.days === 'object' && !Array.isArray(state.days) && Array.isArray(state.tasks);
const validHistory = entries => Array.isArray(entries) && entries.length <= 25 && entries.every(entry => validState(entry?.state));
const sizeLimit = 1_500_000;

async function readPlanner(db, user) {
  const row = await db.prepare('SELECT revision, payload FROM planners WHERE user_id = ?').bind(user).first();
  return row ? {revision: row.revision, ...JSON.parse(row.payload)} : empty();
}

const garminBase = 'https://personal.connectapi.garmin.com';
const garminTokenPath = '/personalapitoken-service/personal-api/personal-api-key/token';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const dayMs = 86_400_000;
const base64 = bytes => btoa(String.fromCharCode(...bytes));
const fromBase64 = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));

function garminDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return NaN;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp : NaN;
}

class GarminError extends Error {
  constructor(status) {
    super('Garmin request failed');
    this.status = status;
  }
}

function createGarminHandler(fetchGarmin) {
  // Cache only the most recent short-lived token in this Worker isolate.
  let cachedToken;

  async function garminFetch(path, authorization, method = 'GET') {
    const response = await fetchGarmin(garminBase + path, {
      method, headers: {Authorization: authorization},
      // Workers support manual redirects. Reject the resulting 3xx without sending credentials to the destination.
      redirect: 'manual', signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new GarminError(response.status);
    return response;
  }

  async function getToken(key) {
    const response = await garminFetch(garminTokenPath, 'ApiKey ' + key, 'POST');
    const token = (await response.text()).trim();
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new GarminError(502);
    return token;
  }

  function rememberToken(envelope, token) {
    const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    const claims = JSON.parse(decoder.decode(fromBase64(payload)));
    cachedToken = {envelope, token, expires: Math.min(claims.exp * 1000, Date.now() + dayMs)};
  }

  async function getProtein(authorization, start, length) {
    const range = Array.from({length}, (_, index) => new Date(garminDate(start) + index * dayMs).toISOString().slice(0, 10));
    return Promise.allSettled(range.map(async date => {
      const response = await garminFetch('/nutrition-service/food/logs/' + date + '?includeGoals=false&includeMedia=false', authorization);
      const daily = await response.json();
      if (daily?.mealDate !== date) throw new GarminError(502);
      return {date, proteinGrams: daily.dailyNutritionContent?.protein};
    }));
  }

  async function getDays(token, start, end, proteinDays) {
    const headers = 'Bearer ' + token;
    const range = new URLSearchParams({startDate: start, endDate: end});
    const [steps, sleep, summary, protein] = await Promise.all([
      proteinDays ? [] : garminFetch('/usersummary-service/stats/steps/daily/' + start + '/' + end, headers).then(response => response.json()),
      proteinDays ? [] : garminFetch('/sleep-service/sleep/dailySleepSummariesByDate?' + range, headers).then(response => response.json()),
      garminFetch('/usersummary-service/v2/dailysummaries?' + range, headers)
        .then(response => response.json())
        .catch(error => error),
      proteinDays ? getProtein(headers, start, proteinDays) : [],
    ]);
    const summaries = Array.isArray(summary?.data) ? summary.data : null;
    if (proteinDays && summary instanceof GarminError && summary.status === 401 && protein.every(result => result.status === 'rejected')) throw summary;
    const days = new Map();
    const positive = value => Number.isSafeInteger(value) && value > 0 ? value : undefined;
    function record(entries, metrics) {
      if (!Array.isArray(entries)) throw new GarminError(502);
      for (const row of entries) {
        const date = row?.calendarDate;
        if (!Number.isFinite(garminDate(date)) || date < start || date > end) continue;
        for (const [field, value] of Object.entries(metrics(row))) {
          if (!Number.isSafeInteger(value) || value < 0) continue;
          if (!days.has(date)) days.set(date, {date});
          days.get(date)[field] = value;
        }
      }
    }
    record(steps, row => ({steps: row.totalSteps, stepGoal: positive(row.stepGoal)}));
    record(sleep, row => ({
      sleepSeconds: row.sleepTimeSeconds,
      // Garmin supplies the recommendation for this sleep in minutes.
      sleepGoalSeconds: positive(row.sleepNeed?.actual) * 60,
    }));
    // A failure to fetch calories should still let Garmin steps and sleep load.
    if (summaries) record(summaries, row => ({
      caloriesLogged: row.calories?.consumedValue,
      caloriesBurned: row.calories?.burnedTotal,
    }));
    for (const result of protein) {
      if (result.status !== 'fulfilled') continue;
      const {date, proteinGrams} = result.value;
      if (Number.isFinite(proteinGrams) && proteinGrams >= 0) days.set(date, {...days.get(date), date, proteinGrams});
    }
    return {
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
      caloriesUnavailable: summaries === null,
      ...(proteinDays ? {proteinUnavailable: protein.some(result => result.status === 'rejected')} : {}),
    };
  }

  return async (request, env, user, url) => {
    if (!['GET', 'PUT', 'DELETE'].includes(request.method)) return json({error: 'Method not allowed'}, 405);
    if (request.method !== 'GET' && (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site')) {
      return json({error: 'Invalid origin'}, 403);
    }
    try {
      if (request.method === 'DELETE') {
        await env.DB.prepare('DELETE FROM garmin_connections WHERE user_id = ? RETURNING user_id').bind(user).first();
        cachedToken = undefined;
        return json({connected: false});
      }

      const secret = env.GARMIN_KEY_ENCRYPTION_KEY;
      if (!/^[a-f0-9]{64}$/i.test(secret ?? '')) return json({error: 'Garmin setup is temporarily unavailable.'}, 503);
      const encryptionKey = () => crypto.subtle.importKey('raw', Uint8Array.from(secret.match(/../g), value => parseInt(value, 16)), 'AES-GCM', false, ['encrypt', 'decrypt']);
      const algorithm = iv => ({name: 'AES-GCM', iv, additionalData: encoder.encode(user)});
      if (request.method === 'PUT') {
        if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return json({error: 'Invalid request'}, 415);
        // Read only a bounded amount even when Content-Length is absent.
        const reader = request.body?.getReader();
        let body = '';
        if (!reader) return json({error: 'Enter a Garmin Personal API key.'}, 400);
        for (;;) {
          const {value, done} = await reader.read();
          if (done) break;
          if (body.length + value.byteLength > 4096) {
            await reader.cancel();
            return json({error: 'The key is too large.'}, 413);
          }
          body += decoder.decode(value);
        }
        let key;
        try { key = JSON.parse(body)?.key; } catch { /* Report an invalid key below. */ }
        if (typeof key !== 'string' || !/^[!-~]{1,2048}$/.test(key)) return json({error: 'Enter a Garmin Personal API key.'}, 400);
        const token = await getToken(key);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const encrypted = await crypto.subtle.encrypt(algorithm(iv), await encryptionKey(), encoder.encode(key));
        const envelope = base64(iv) + '.' + base64(new Uint8Array(encrypted));
        rememberToken(envelope, token);
        await env.DB.prepare('INSERT INTO garmin_connections (user_id, encrypted_key) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET encrypted_key = excluded.encrypted_key RETURNING user_id').bind(user, envelope).first();
        return json({connected: true});
      }

      const start = url.searchParams.get('start');
      const end = url.searchParams.get('end');
      const length = (garminDate(end) - garminDate(start)) / dayMs + 1;
      if (!(length >= 1 && length <= 28)) return json({error: 'Choose a date range of up to 28 days.'}, 400);
      const proteinDays = url.searchParams.get('protein') === '1' ? length : 0;
      if (proteinDays > 7) return json({error: 'Choose a nutrition date range of up to 7 days.'}, 400);
      const row = await env.DB.prepare('SELECT encrypted_key FROM garmin_connections WHERE user_id = ?').bind(user).first();
      if (!row) return json({connected: false});

      const envelope = row.encrypted_key;
      const refreshToken = async () => {
        const [iv, encrypted] = envelope.split('.').map(fromBase64);
        const bytes = await crypto.subtle.decrypt(algorithm(iv), await encryptionKey(), encrypted);
        const token = await getToken(decoder.decode(bytes));
        rememberToken(envelope, token);
        return token;
      };
      const reusable = cachedToken?.envelope === envelope && cachedToken.expires > Date.now() + 60_000;
      const token = reusable ? cachedToken.token : await refreshToken();
      let metrics;
      try {
        metrics = await getDays(token, start, end, proteinDays);
      } catch (error) {
        if (!reusable || ![401, 403].includes(error.status)) throw error;
        metrics = await getDays(await refreshToken(), start, end, proteinDays);
      }
      return json({connected: true, ...metrics, syncedAt: new Date().toISOString()});
    } catch (error) {
      if (error instanceof GarminError && [400, 401, 403].includes(error.status)) {
        return json({error: 'Garmin could not authorize this key. Check that it is active in Garmin Connect.', ...(request.method === 'GET' && {connected: true, reconnect: true})}, 422);
      }
      const busy = error instanceof GarminError && error.status === 429;
      return json({error: busy ? 'Garmin is busy. Try syncing again in a minute.' : 'Could not reach Garmin right now. Try again.'}, busy ? 429 : 502);
    }
  };
}

export function createHostedHandler(assets, fetchGarmin = fetch) {
  const handleGarmin = createGarminHandler(fetchGarmin);
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const {pathname} = url;
      // Sites' authenticated ingress supplies this stable ID and enforces the private audience.
      const user = request.headers.get('oai-authenticated-user-id');
      if (!user) return json({error: 'Sign-in required'}, 401);

      if (pathname === '/api/garmin') return handleGarmin(request, env, user, url);

      if (pathname === '/api/planner') {
        if (request.method === 'GET') return json(await readPlanner(env.DB, user));
        if (request.method !== 'PUT') return json({error: 'Method not allowed'}, 405);
        if (request.headers.get('Sec-Fetch-Site') === 'cross-site' || request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return json({error: 'Invalid request'}, 403);
        if (Number(request.headers.get('Content-Length')) > sizeLimit) return json({error: 'Planner is too large'}, 413);
        const text = await request.text();
        if (new TextEncoder().encode(text).length > sizeLimit) return json({error: 'Planner is too large'}, 413);
        let payload;
        try { payload = JSON.parse(text); } catch { return json({error: 'Invalid JSON'}, 400); }
        const {revision, state, past, future} = payload || {};
        if (!Number.isSafeInteger(revision) || revision < 0 || !validState(state) || !validHistory(past) || !validHistory(future)) return json({error: 'Invalid planner'}, 400);

        const nextRevision = revision + 1;
        const stored = JSON.stringify({state, past, future});
        const updated = revision === 0
          ? await env.DB.prepare('INSERT INTO planners (user_id, revision, payload) VALUES (?, ?, ?) ON CONFLICT(user_id) DO NOTHING RETURNING revision').bind(user, nextRevision, stored).first()
          : await env.DB.prepare('UPDATE planners SET revision = ?, payload = ? WHERE user_id = ? AND revision = ? RETURNING revision').bind(nextRevision, stored, user, revision).first();
        return updated ? json(updated) : json(await readPlanner(env.DB, user), 409);
      }

      const asset = assets[pathname === '/' ? '/index.html' : pathname];
      if (!asset || !['GET', 'HEAD'].includes(request.method)) return json({error: 'Not found'}, 404);
      const body = asset.base64 ? Uint8Array.from(atob(asset.base64), byte => byte.charCodeAt(0)) : asset.body;
      return new Response(request.method === 'HEAD' ? null : body, {headers: {
        'Content-Type': asset.type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'",
      }});
    },
  };
}
