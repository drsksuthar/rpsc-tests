-- RPSC 1st Grade Online Examination Portal — PostgreSQL / Supabase Schema
-- Supports Student Auth, Tests, Questions (Paper-I & Paper-II), Server-Timed Attempts, Bonus Marks & Admin RBAC

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. User Profiles & Roles
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Tests Catalog
CREATE TABLE IF NOT EXISTS tests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,                     -- e.g. 'demo', 'test01'..'test24'
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'संयुक्त टेस्ट',
  prep_date DATE,
  scheduled_at TIMESTAMPTZ NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 135 CHECK (duration_min > 0),
  total_questions INTEGER NOT NULL DEFAULT 135,
  max_marks NUMERIC(6,2) NOT NULL DEFAULT 270.00,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'live', 'hold', 'archived')),
  paper1_syllabus JSONB NOT NULL DEFAULT '[]'::jsonb,
  paper2_syllabus JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Questions Bank (Answer Key Protected from Students Until Submit)
CREATE TABLE IF NOT EXISTS questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  q_number INTEGER NOT NULL,
  paper TEXT NOT NULL CHECK (paper IN ('Paper-I', 'Paper-II')),
  subject TEXT NOT NULL,
  question_text TEXT NOT NULL,
  options JSONB NOT NULL,                        -- Array of 4 strings [A, B, C, D]
  correct_option SMALLINT NOT NULL CHECK (correct_option BETWEEN 0 AND 3),
  explanation TEXT DEFAULT '',
  is_bonus BOOLEAN NOT NULL DEFAULT FALSE,       -- Admin bonus mark override for disputed questions
  UNIQUE (test_id, q_number)
);

-- 4. Exam Attempts (Server-Side Timer & Duplicate Submission Protection)
CREATE TABLE IF NOT EXISTS attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,               -- Server-computed deadline
  submitted_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'auto_submitted')),
  right_count INTEGER DEFAULT 0,
  wrong_count INTEGER DEFAULT 0,
  option_e_count INTEGER DEFAULT 0,
  blank_count INTEGER DEFAULT 0,
  negative_marks NUMERIC(6,2) DEFAULT 0.00,
  paper1_score NUMERIC(6,2) DEFAULT 0.00,
  paper2_score NUMERIC(6,2) DEFAULT 0.00,
  final_score NUMERIC(6,2) DEFAULT 0.00,
  percentage NUMERIC(5,2) DEFAULT 0.00,
  disqualified_blank_rule BOOLEAN DEFAULT FALSE
);

-- Prevent multiple simultaneous in-progress attempts for the same test & student
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_attempt
  ON attempts (test_id, user_id) WHERE status = 'in_progress';

-- 5. Per-Question Responses (Auto-Saved)
CREATE TABLE IF NOT EXISTS attempt_responses (
  attempt_id UUID NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected_option SMALLINT CHECK (selected_option BETWEEN 0 AND 4), -- 0..3 = A..D, 4 = Option E
  marked_for_review BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (attempt_id, question_id)
);

-- 6. Row-Level Security (RLS)
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE attempt_responses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Students read own profile" ON profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Public read published tests" ON tests FOR SELECT USING (status IN ('live', 'upcoming'));
CREATE POLICY "Students manage own attempts" ON attempts FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Students manage own responses" ON attempt_responses
  FOR ALL USING (EXISTS (SELECT 1 FROM attempts a WHERE a.id = attempt_id AND a.user_id = auth.uid()));
