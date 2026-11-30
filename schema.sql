-- =====================================================================
-- סכמת מסד הנתונים. מריצים פעם אחת ב-Supabase: SQL Editor -> New query -> Run
-- לפני ההרצה: להחליף את PUT-YOUR-EMAIL@example.com (בסוף הקובץ) באימייל שלך.
-- =====================================================================

create table services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  duration int not null default 30,   -- דקות
  price int not null default 0,       -- ₪
  active boolean not null default true,
  sort int not null default 0
);

-- שעות פתוחות להזמנה, לכל יום: רשימת חצאי שעות כמו {"16:00","16:30"}
create table availability (
  day date primary key,
  slots text[] not null default '{}'
);

create table appointments (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  start_time text not null,           -- "16:00"
  service_id uuid references services(id) on delete set null,
  service_name text,
  duration int,
  price int,
  customer_name text not null,
  phone text not null,                -- 9725XXXXXXXX
  status text not null default 'confirmed' check (status in ('confirmed','cancelled')),
  source text not null default 'web', -- web / admin
  wa_status text,                     -- תוצאת שליחת וואטסאפ
  created_at timestamptz not null default now()
);

-- מונע שני תורים באותה שעת התחלה (הגנה מפני הזמנה כפולה בו-זמנית)
create unique index appointments_one_per_slot
  on appointments (day, start_time) where status = 'confirmed';
create index appointments_day_idx on appointments (day);

-- מי מורשה להיכנס לניהול
create table admins (email text primary key);

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where lower(email) = lower(auth.jwt() ->> 'email'))
$$;
revoke all on function is_admin() from public;
grant execute on function is_admin() to authenticated;

-- ===== הרשאות (RLS): אנונימי לא ניגש לכלום; רק מנהל מחובר =====
alter table services enable row level security;
alter table availability enable row level security;
alter table appointments enable row level security;
alter table admins enable row level security;   -- בלי מדיניות: אף אחד לא קורא ישירות

create policy admin_all on services for all to authenticated using (is_admin()) with check (is_admin());
create policy admin_all on availability for all to authenticated using (is_admin()) with check (is_admin());
create policy admin_all on appointments for all to authenticated using (is_admin()) with check (is_admin());

grant select, insert, update, delete on services, availability, appointments to authenticated;
grant all on services, availability, appointments, admins to service_role;

-- ===== נתוני התחלה (לפי מה שהגדרת באתר הקודם) =====
insert into services (name, duration, price, active, sort) values
  ('עיצוב גבות', 30, 35, true, 1),
  ('עיצוב + צבע', 45, 120, false, 2),
  ('למינציה לגבות', 60, 250, false, 3),
  ('הדגשה בפיגמנט', 45, 150, false, 4);

insert into availability (day, slots) values
  ('2026-12-01', array['16:00','16:30','17:00','17:30','18:00','18:30','19:00','19:30']);

-- !!! להחליף באימייל שלך (אותו אימייל שתיצור/י ב-Authentication -> Users)
insert into admins (email) values ('PUT-YOUR-EMAIL@example.com');
