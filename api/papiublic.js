// נתונים ציבוריים ללקוחות: טיפולים פעילים, שעות פתוחות ושעות תפוסות.
// אין כאן שמות או טלפונים של לקוחות.
const { sb, ilNow, addDays, getTaken } = require('./_util');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const now = ilNow();
    const [sv, av, tk] = await Promise.all([
      sb('services?active=eq.true&order=sort.asc,name.asc&select=id,name,duration,price'),
      sb(
        'availability?day=gte.' + now.day + '&day=lte.' + addDays(now.day, 60) + '&order=day.asc&select=day,slots'
      ),
      getTaken(now.day),
    ]);
    if (!sv.ok || !av.ok || !tk.ok) return res.status(500).json({ error: 'server' });

    const avail = {};
    av.data.forEach((r) => {
      let s = r.slots || [];
      if (r.day === now.day) s = s.filter((t) => t > now.time); // לא מציעים שעות שעברו
      if (s.length) avail[r.day] = s;
    });
    res.status(200).json({ services: sv.data, avail: avail, taken: tk.taken });
  } catch (e) {
    res.status(500).json({ error: 'server' });
  }
};
