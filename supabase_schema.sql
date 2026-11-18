-- ==============================================================================
-- SUAS: Smart University Attendance System
-- Complete Supabase Database Schema, Security Policies, Functions & Seed Data
-- ==============================================================================

-- 1. Enable Required Extensions
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- 2. Drop existing tables if needed (safe rebuild in correct dependency order)
drop table if exists public.attendance_records cascade;
drop table if exists public.attendance_sessions cascade;
drop table if exists public.enrollments cascade;
drop table if exists public.courses cascade;
drop table if exists public.profiles cascade;

-- ==============================================================================
-- 3. Create Tables
-- ==============================================================================

-- 3.1 Profiles Table
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text unique not null,
  role text not null check (role in ('student', 'instructor', 'admin')),
  student_no text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3.2 Courses Table
create table public.courses (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  title text not null,
  instructor_id uuid references public.profiles(id) on delete set null,
  room text default 'A204',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3.3 Enrollments Table
create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint unique_student_course unique (student_id, course_id)
);

-- 3.4 Attendance Sessions Table
create table public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  qr_token text unique not null,
  status text not null check (status in ('Active', 'Closed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- 3.5 Attendance Records Table
create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  scanned_at timestamptz not null default now(),
  status text not null default 'Present',
  constraint unique_session_student unique (session_id, student_id)
);

-- ==============================================================================
-- 4. Enable Row Level Security (RLS) & Define Access Policies
-- ==============================================================================

alter table public.profiles enable row level security;
alter table public.courses enable row level security;
alter table public.enrollments enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;

-- Profiles Policies
create policy "Allow public read access to profiles"
  on public.profiles for select using (true);

create policy "Allow insert access to profiles"
  on public.profiles for insert with check (true);

create policy "Allow update access to profiles"
  on public.profiles for update using (true);

-- Courses Policies
create policy "Allow public read access to courses"
  on public.courses for select using (true);

create policy "Allow insert access to courses"
  on public.courses for insert with check (true);

create policy "Allow update access to courses"
  on public.courses for update using (true);

-- Enrollments Policies
create policy "Allow public read access to enrollments"
  on public.enrollments for select using (true);

create policy "Allow insert access to enrollments"
  on public.enrollments for insert with check (true);

create policy "Allow delete access to enrollments"
  on public.enrollments for delete using (true);

-- Attendance Sessions Policies
create policy "Allow public read access to attendance_sessions"
  on public.attendance_sessions for select using (true);

create policy "Allow insert access to attendance_sessions"
  on public.attendance_sessions for insert with check (true);

create policy "Allow update access to attendance_sessions"
  on public.attendance_sessions for update using (true);

-- Attendance Records Policies
create policy "Allow public read access to attendance_records"
  on public.attendance_records for select using (true);

create policy "Allow insert access to attendance_records"
  on public.attendance_records for insert with check (true);

create policy "Allow update access to attendance_records"
  on public.attendance_records for update using (true);

-- ==============================================================================
-- 5. Trigger: Automatically Create Profile on Auth Sign Up
-- ==============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_full_name text;
  v_student_no text;
begin
  v_role := coalesce(new.raw_user_meta_data->>'role', 'student');
  v_full_name := coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1));
  v_student_no := new.raw_user_meta_data->>'student_no';

  -- Fallback logic for role deduction if not explicitly provided in metadata
  if v_role is null or v_role = '' then
    if new.email like 'admin%' then
      v_role := 'admin';
    elsif new.email like '%.%' and new.email not similar to '%[0-9]%' then
      v_role := 'instructor';
    else
      v_role := 'student';
    end if;
  end if;

  insert into public.profiles (id, full_name, email, role, student_no, is_active)
  values (
    new.id,
    v_full_name,
    new.email,
    v_role,
    v_student_no,
    true
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    student_no = coalesce(excluded.student_no, public.profiles.student_no),
    is_active = excluded.is_active;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ==============================================================================
-- 6. RPC Validation Function: submit_qr_attendance
-- ==============================================================================

create or replace function public.submit_qr_attendance(
  p_token text,
  p_student_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session record;
  v_enrolled boolean;
  v_already_scanned boolean;
  v_student record;
begin
  -- 0. Check student profile existence and active status
  select id, is_active, role
  into v_student
  from public.profiles
  where id = p_student_id;

  if not found then
    return jsonb_build_object(
      'success', false,
      'code', 'INVALID_STUDENT',
      'message', 'Student record not found.'
    );
  end if;

  if not v_student.is_active then
    return jsonb_build_object(
      'success', false,
      'code', 'STUDENT_INACTIVE',
      'message', 'Your student account is deactivated. Contact administration.'
    );
  end if;

  -- 1. Does p_token exist in attendance_sessions?
  select id, course_id, status, expires_at
  into v_session
  from public.attendance_sessions
  where upper(trim(qr_token)) = upper(trim(p_token));

  if not found then
    return jsonb_build_object(
      'success', false,
      'code', 'INVALID',
      'message', 'Invalid QR code.'
    );
  end if;

  -- 2. Is status = 'Active' and now() < expires_at?
  if v_session.status <> 'Active' or now() >= v_session.expires_at then
    return jsonb_build_object(
      'success', false,
      'code', 'EXPIRED',
      'message', 'QR token has expired or session is closed.'
    );
  end if;

  -- 3. Is p_student_id enrolled in that session's course_id?
  select exists (
    select 1
    from public.enrollments
    where student_id = p_student_id
      and course_id = v_session.course_id
  ) into v_enrolled;

  if not v_enrolled then
    return jsonb_build_object(
      'success', false,
      'code', 'NOT_ENROLLED',
      'message', 'You are not enrolled in this course.'
    );
  end if;

  -- 4. Has p_student_id already scanned for this session_id?
  select exists (
    select 1
    from public.attendance_records
    where session_id = v_session.id
      and student_id = p_student_id
  ) into v_already_scanned;

  if v_already_scanned then
    return jsonb_build_object(
      'success', false,
      'code', 'DUPLICATE',
      'message', 'Attendance already recorded for this session.'
    );
  end if;

  -- 5. Otherwise -> Insert into attendance_records & return success
  insert into public.attendance_records (
    session_id,
    student_id,
    scanned_at,
    status
  ) values (
    v_session.id,
    p_student_id,
    now(),
    'Present'
  );

  return jsonb_build_object(
    'success', true,
    'code', 'SUCCESS',
    'message', 'Attendance recorded successfully!'
  );
end;
$$;

-- Grant execution to anon and authenticated users
grant execute on function public.submit_qr_attendance(text, uuid) to anon, authenticated, service_role;

-- ==============================================================================
-- 7. Enable Supabase Realtime
-- ==============================================================================

alter table public.attendance_records replica identity full;
alter table public.attendance_sessions replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'attendance_records'
  ) then
    alter publication supabase_realtime add table public.attendance_records;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'attendance_sessions'
  ) then
    alter publication supabase_realtime add table public.attendance_sessions;
  end if;
end $$;

-- ==============================================================================
-- 8. Seed Data: NMU Team, Courses, Enrollments & Sample Active Session
-- ==============================================================================

do $$
declare
  v_inst_id uuid := '10000000-0000-0000-0000-000000000001';
  v_admin_id uuid := '20000000-0000-0000-0000-000000000001';
  v_s1_id uuid := '30000000-0000-0000-0000-000000000001';
  v_s2_id uuid := '30000000-0000-0000-0000-000000000002';
  v_s3_id uuid := '30000000-0000-0000-0000-000000000003';
  v_s4_id uuid := '30000000-0000-0000-0000-000000000004';

  v_c1_id uuid := '40000000-0000-0000-0000-000000000001';
  v_c2_id uuid := '40000000-0000-0000-0000-000000000002';
  v_c3_id uuid := '40000000-0000-0000-0000-000000000003';
  v_c4_id uuid := '40000000-0000-0000-0000-000000000004';
  
  v_session_id uuid := '50000000-0000-0000-0000-000000000001';
  v_encrypted_pw text;
begin
  -- Generate encrypted password for standard password 'SUAS2026!'
  v_encrypted_pw := crypt('SUAS2026!', gen_salt('bf'));

  -- 8.1 Insert seed users into auth.users (if not already existing)
  -- Instructor
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (
    v_inst_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'tarek.elsayed@nmu.edu.eg', v_encrypted_pw, now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Dr. Tarek El-Sayed","role":"instructor"}'::jsonb,
    now(), now()
  ) on conflict (id) do nothing;

  -- Admin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (
    v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'admin.suas@nmu.edu.eg', v_encrypted_pw, now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Eng. Mona Hassan","role":"admin"}'::jsonb,
    now(), now()
  ) on conflict (id) do nothing;

  -- Student 1: Youssef Radwan
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (
    v_s1_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'youssef223101408@nmu.edu.eg', v_encrypted_pw, now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Youssef Radwan","role":"student","student_no":"223101408"}'::jsonb,
    now(), now()
  ) on conflict (id) do nothing;

  -- Student 2: Abdelrahman Mohamed
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (
    v_s2_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'abdelrahman223101230@nmu.edu.eg', v_encrypted_pw, now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Abdelrahman Mohamed","role":"student","student_no":"223101230"}'::jsonb,
    now(), now()
  ) on conflict (id) do nothing;

  -- Student 3: Abdelrahman Shoman
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (
    v_s3_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'abdelrahman223101221@nmu.edu.eg', v_encrypted_pw, now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Abdelrahman Shoman","role":"student","student_no":"223101221"}'::jsonb,
    now(), now()
  ) on conflict (id) do nothing;

  -- Student 4: Ahmed Tawakkol
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (
    v_s4_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'ahmed223101120@nmu.edu.eg', v_encrypted_pw, now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Ahmed Tawakkol","role":"student","student_no":"223101120"}'::jsonb,
    now(), now()
  ) on conflict (id) do nothing;

  -- 8.2 Ensure rows exist in public.profiles
  insert into public.profiles (id, full_name, email, role, student_no, is_active) values
    (v_inst_id, 'Dr. Tarek El-Sayed', 'tarek.elsayed@nmu.edu.eg', 'instructor', 'INS-1042', true),
    (v_admin_id, 'Eng. Mona Hassan', 'admin.suas@nmu.edu.eg', 'admin', 'ADM-0001', true),
    (v_s1_id, 'Youssef Radwan', 'youssef223101408@nmu.edu.eg', 'student', '223101408', true),
    (v_s2_id, 'Abdelrahman Mohamed', 'abdelrahman223101230@nmu.edu.eg', 'student', '223101230', true),
    (v_s3_id, 'Abdelrahman Shoman', 'abdelrahman223101221@nmu.edu.eg', 'student', '223101221', true),
    (v_s4_id, 'Ahmed Tawakkol', 'ahmed223101120@nmu.edu.eg', 'student', '223101120', true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    student_no = excluded.student_no,
    is_active = excluded.is_active;

  -- 8.3 Insert Sample Courses
  insert into public.courses (id, code, title, instructor_id, room, is_active) values
    (v_c1_id, 'CS302', 'Software Engineering', v_inst_id, 'A204', true),
    (v_c2_id, 'CS301', 'Database Systems', v_inst_id, 'B102', true),
    (v_c3_id, 'CS303', 'Computer Networks', v_inst_id, 'C105', true),
    (v_c4_id, 'MA301', 'Applied Statistics', v_inst_id, 'B210', true)
  on conflict (code) do update set
    title = excluded.title,
    instructor_id = excluded.instructor_id,
    room = excluded.room;

  -- 8.4 Enroll Students into Courses
  insert into public.enrollments (student_id, course_id) values
    (v_s1_id, v_c1_id), (v_s1_id, v_c2_id), (v_s1_id, v_c3_id), (v_s1_id, v_c4_id),
    (v_s2_id, v_c1_id), (v_s2_id, v_c2_id),
    (v_s3_id, v_c1_id), (v_s3_id, v_c2_id),
    (v_s4_id, v_c1_id), (v_s4_id, v_c3_id)
  on conflict on constraint unique_student_course do nothing;

  -- 8.5 Insert Sample Active Attendance Session for CS302 (Software Engineering)
  insert into public.attendance_sessions (id, course_id, qr_token, status, created_at, expires_at)
  values (
    v_session_id,
    v_c1_id,
    'NMU-4829',
    'Active',
    now(),
    now() + interval '4 hours'
  ) on conflict (qr_token) do update set
    status = 'Active',
    expires_at = now() + interval '4 hours';

  -- 8.6 Insert Sample Attendance Record for Abdelrahman Mohamed
  insert into public.attendance_records (session_id, student_id, scanned_at, status)
  values (
    v_session_id,
    v_s2_id,
    now() - interval '5 minutes',
    'Present'
  ) on conflict on constraint unique_session_student do nothing;

end $$;
