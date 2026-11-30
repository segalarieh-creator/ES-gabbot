// מחזיר לדפדפן רק את הפרטים הציבוריים של Supabase (כתובת + מפתח anon).
// מפתח ה-anon בטוח לחשיפה: ההרשאות נאכפות במסד הנתונים (RLS).
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    url: process.env.SUPABASE_URL || '',
    anonKey: process.env.SUPABASE_ANON_KEY || '',
  });
};
