// כלי עזר משותפים לשרת. אין תלויות חיצוניות (Node 18+).

function sbUrl() {
  return (process.env.SUPABASE_URL || '').replace(/\/$/, '');
}

// קריאה ל-Supabase REST עם מפתח השרת (service role). המפתח לא יוצא לדפדפן לעולם.
async function sb(path, opts) {
  opts = opts || {};
  const key = process.env.SUPABASE_SERVICE_KEY;
  const r = await fetch(sbUrl() + '/rest/v1/' + path, {
    method: opts.method || 'GET',
    headers: Object.assign(
      {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      opts.headers || {}
    ),
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  const text = await r.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (e) {
    data = text;
  }
  return { ok: r.ok, status: r.status, data: data };
}

// התאריך והשעה הנוכחיים בישראל
function ilNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const g = (t) => parts.find((p) => p.type === t).value;
  return { day: g('year') + '-' + g('month') + '-' + g('day'), time: g('hour') + ':' + g('minute') };
}

function addDays(day, n) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// תור תופס חצאי שעות רצופים לפי משך הטיפול
function slotList(start, duration) {
  const n = Math.max(1, Math.ceil((duration || 30) / 30));
  const p = start.split(':');
  const m = Number(p[0]) * 60 + Number(p[1]);
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = m + i * 30;
    out.push(String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'));
  }
  return out;
}

// כל החצאי-שעות התפוסים מהיום והלאה: { "2026-12-01": ["16:00","16:30"] }
async function getTaken(fromDay) {
  const r = await sb('appointments?status=eq.confirmed&day=gte.' + fromDay + '&select=day,start_time,duration');
  const taken = {};
  if (r.ok) {
    r.data.forEach((a) => {
      taken[a.day] = (taken[a.day] || []).concat(slotList(a.start_time, a.duration));
    });
  }
  return { ok: r.ok, taken: taken };
}

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
function heWhen(day, time) {
  const d = new Date(day + 'T12:00:00Z');
  return 'יום ' + DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + ' בשעה ' + time;
}

// 972501234567 -> 0501234567
function localPhone(p) {
  return p && p.indexOf('972') === 0 ? '0' + p.slice(3) : p;
}

// שליחת הודעת וואטסאפ דרך Green API. לא זורקת שגיאה: מחזירה {ok}.
async function sendWA(phone, text) {
  try {
    const base = (process.env.GREEN_API_URL || 'https://api.green-api.com').replace(/\/$/, '');
    const id = process.env.GREEN_API_INSTANCE;
    const token = process.env.GREEN_API_TOKEN;
    const digits = String(phone || '').replace(/\D/g, '');
    if (!id || !token || !digits) return { ok: false, error: 'not_configured' };
    const r = await fetch(base + '/waInstance' + id + '/sendMessage/' + token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: digits + '@c.us', message: text }),
      signal: AbortSignal.timeout(7000),
    });
    return { ok: r.ok, status: r.status };
  } catch (e) {
    return { ok: false, error: String(e && e.message) };
  }
}

module.exports = { sb, ilNow, addDays, slotList, getTaken, heWhen, localPhone, sendWA };
