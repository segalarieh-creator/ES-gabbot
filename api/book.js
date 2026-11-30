// קביעת תור: בדיקות בצד השרת, שמירה במסד, ושליחת וואטסאפ (אליך + אישור ללקוח).
const { sb, ilNow, slotList, getTaken, heWhen, localPhone, sendWA } = require('./_util');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// מספר סלולרי ישראלי -> 9725XXXXXXXX
function normPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.indexOf('00') === 0) d = d.slice(2);
  if (d.indexOf('0') === 0) d = '972' + d.slice(1);
  return /^9725\d{8}$/.test(d) ? d : null;
}

function fail(res, status, error, message) {
  return res.status(status).json({ error: error, message: message });
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return fail(res, 405, 'method', 'Method not allowed');

  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

    // שדה פח-דבש: בוטים ממלאים אותו, בני אדם לא רואים אותו
    if (b.website) return res.status(200).json({ ok: true });

    const name = String(b.name || '').trim().slice(0, 60);
    const phone = normPhone(b.phone);
    const day = String(b.day || '');
    const time = String(b.time || '');

    if (name.length < 2) return fail(res, 400, 'bad_name', 'נא להזין שם מלא');
    if (!phone) return fail(res, 400, 'bad_phone', 'נא להזין מספר סלולרי ישראלי תקין (למשל 0501234567)');
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !/^\d\d:\d\d$/.test(time) || !UUID.test(String(b.service_id || ''))) {
      return fail(res, 400, 'bad_request', 'הבקשה לא תקינה, נסו שוב');
    }

    const now = ilNow();
    if (day < now.day || (day === now.day && time <= now.time)) {
      return fail(res, 409, 'past', 'השעה הזו כבר עברה, בחרו שעה אחרת');
    }

    // הגבלות נגד ספאם: הזמנות אחרונות באתר, ותורים עתידיים לאותו מספר
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const recent = await sb('appointments?source=eq.web&created_at=gte.' + since + '&select=id');
    if (recent.ok && recent.data.length >= 15) {
      return fail(res, 429, 'busy', 'יש כרגע עומס, נסו שוב בעוד כמה דקות');
    }
    const mine = await sb('appointments?status=eq.confirmed&phone=eq.' + phone + '&day=gte.' + now.day + '&select=id');
    if (mine.ok && mine.data.length >= 2) {
      return fail(res, 429, 'limit', 'כבר קבועים עבורך שני תורים. לשינוי או לתור נוסף שלחו לנו הודעה.');
    }

    const sv = await sb('services?id=eq.' + b.service_id + '&active=eq.true&select=*');
    if (!sv.ok || !sv.data.length) return fail(res, 400, 'bad_service', 'הטיפול שנבחר אינו זמין');
    const service = sv.data[0];

    // כל חצאי השעות שהטיפול תופס חייבים להיות פתוחים ופנויים
    const need = slotList(time, service.duration);
    const av = await sb('availability?day=eq.' + day + '&select=slots');
    const open = (av.ok && av.data[0] && av.data[0].slots) || [];
    const tk = await getTaken(day);
    const takenDay = (tk.ok && tk.taken[day]) || [];
    if (!tk.ok || !need.every((t) => open.indexOf(t) > -1 && takenDay.indexOf(t) < 0)) {
      return fail(res, 409, 'taken', 'מישהו הקדים אותך, השעה הזו כבר לא פנויה. בחרו שעה אחרת.');
    }

    const ins = await sb('appointments', {
      method: 'POST',
      body: {
        day: day,
        start_time: time,
        service_id: service.id,
        service_name: service.name,
        duration: service.duration,
        price: service.price,
        customer_name: name,
        phone: phone,
        source: 'web',
      },
    });
    if (!ins.ok) {
      if (ins.status === 409) return fail(res, 409, 'taken', 'מישהו הקדים אותך, השעה הזו כבר לא פנויה. בחרו שעה אחרת.');
      return fail(res, 500, 'server', 'משהו השתבש, נסו שוב');
    }
    const appt = ins.data[0];

    // הודעות וואטסאפ: כשל בשליחה לא מבטל את התור
    const when = heWhen(day, time);
    const ownerMsg =
      '📅 תור חדש באתר!\n' +
      '👤 ' + name + '\n' +
      '📞 ' + localPhone(phone) + '\n' +
      '✨ ' + service.name + '\n' +
      '🗓 ' + when + '\n' +
      '💰 ₪' + service.price;
    const custMsg =
      'היי ' + name + ' 💛\n' +
      'התור שלך נקבע בהצלחה!\n\n' +
      '✨ ' + service.name + '\n' +
      '🗓 ' + when + '\n' +
      '💰 ₪' + service.price + '\n\n' +
      'לשינוי או ביטול אפשר להשיב להודעה הזו.';

    const results = await Promise.all([
      sendWA(process.env.OWNER_PHONE, ownerMsg),
      sendWA(phone, custMsg),
    ]);
    const waStatus = 'owner:' + (results[0].ok ? 'ok' : 'fail') + ',customer:' + (results[1].ok ? 'ok' : 'fail');
    await sb('appointments?id=eq.' + appt.id, { method: 'PATCH', body: { wa_status: waStatus } });

    return res.status(200).json({
      ok: true,
      when: when,
      service: service.name,
      price: service.price,
      customerNotified: results[1].ok,
    });
  } catch (e) {
    return fail(res, 500, 'server', 'משהו השתבש, נסו שוב');
  }
};
