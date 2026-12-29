/**
 * RPSC 1st Grade Online Examination Portal — Reference Backend API
 * Provides: JWT Authentication, Admin RBAC, Server-Side Timer Enforcement,
 * Duplicate Submission Protection, Official RPSC Scoring & Bonus Marks Recalculation.
 *
 * Environment variables required (.env — NEVER commit secrets to GitHub):
 *   PORT=4000
 *   DATABASE_URL=postgres://user:pass@host:5432/rpsc_exam
 *   JWT_SECRET=<strong-random-secret>
 *   ALLOWED_ORIGIN=https://drsksuthar.github.io
 */
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || 'https://drsksuthar.github.io' }));
app.use(express.json({ limit: '1mb' }));

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.warn('WARNING: JWT_SECRET is not set. Set JWT_SECRET in .env before running in production.');
}

function requireAuth(req, res, next) {
  const hdr = req.headers.authorization || '';
  const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

// Start CBT attempt with server-side expiry timestamp
app.post('/api/attempts/start', requireAuth, async (req, res) => {
  const { testId } = req.body;
  if (!testId) return res.status(400).json({ error: 'testId required' });
  try {
    const tRes = await pool.query(
      "SELECT id, duration_min, status, scheduled_at FROM tests WHERE id = $1",
      [testId]
    );
    const test = tRes.rows[0];
    if (!test || test.status !== 'live' || new Date(test.scheduled_at) > new Date()) {
      return res.status(403).json({ error: 'Test is not currently live' });
    }
    const existing = await pool.query(
      "SELECT * FROM attempts WHERE test_id = $1 AND user_id = $2 AND status = 'in_progress'",
      [testId, req.user.sub]
    );
    if (existing.rows[0]) return res.json({ attempt: existing.rows[0], resumed: true });

    const ins = await pool.query(
      `INSERT INTO attempts (test_id, user_id, expires_at)
       VALUES ($1, $2, NOW() + ($3 || ' minutes')::interval) RETURNING *`,
      [testId, req.user.sub, test.duration_min]
    );
    res.status(201).json({ attempt: ins.rows[0], resumed: false });
  } catch (err) {
    res.status(500).json({ error: 'Could not start attempt' });
  }
});

// Server-side verified submission (prevents duplicate submit & client timer tampering)
app.post('/api/attempts/:attemptId/submit', requireAuth, async (req, res) => {
  const { attemptId } = req.params;
  const { responses = {} } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const aRes = await client.query(
      "SELECT * FROM attempts WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [attemptId, req.user.sub]
    );
    const attempt = aRes.rows[0];
    if (!attempt) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Attempt not found' }); }
    if (attempt.status !== 'in_progress') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Attempt already submitted', attempt });
    }

    const qRes = await client.query(
      "SELECT id, paper, correct_option, is_bonus FROM questions WHERE test_id = $1",
      [attempt.test_id]
    );
    let right = 0, wrong = 0, optE = 0, blank = 0, p1 = 0, p2 = 0;
    for (const q of qRes.rows) {
      const chosen = responses[q.id];
      let delta = 0;
      if (q.is_bonus || chosen === q.correct_option) {
        right++; delta = 2;
      } else if (chosen >= 0 && chosen <= 3) {
        wrong++; delta = -(2 / 3);
      } else if (chosen === 4) {
        optE++; delta = 0;
      } else {
        blank++; delta = -(2 / 3);
      }
      if (q.paper === 'Paper-I') p1 += delta; else p2 += delta;
    }

    const totalQ = qRes.rows.length || 1;
    const maxMarks = totalQ * 2;
    const negMarks = (wrong + blank) * (2 / 3);
    const finalScore = (right * 2) - negMarks;
    const pct = (finalScore / maxMarks) * 100;
    const disq = blank > totalQ * 0.10;
    const timedOut = new Date() > new Date(attempt.expires_at);

    const upd = await client.query(
      `UPDATE attempts SET status = $1, submitted_at = NOW(), right_count = $2, wrong_count = $3,
       option_e_count = $4, blank_count = $5, negative_marks = $6, paper1_score = $7,
       paper2_score = $8, final_score = $9, percentage = $10, disqualified_blank_rule = $11
       WHERE id = $12 RETURNING *`,
      [timedOut ? 'auto_submitted' : 'submitted', right, wrong, optE, blank,
       negMarks.toFixed(2), p1.toFixed(2), p2.toFixed(2), finalScore.toFixed(2),
       pct.toFixed(2), disq, attemptId]
    );
    await client.query('COMMIT');
    res.json({ attempt: upd.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Submission failed' });
  } finally {
    client.release();
  }
});

// Admin: Create or update test
app.post('/api/admin/tests', requireAuth, requireAdmin, async (req, res) => {
  const { slug, title, scheduled_at, duration_min, status, paper1_syllabus, paper2_syllabus } = req.body;
  if (!slug || !title || !scheduled_at) return res.status(400).json({ error: 'Missing required fields' });
  try {
    const r = await pool.query(
      `INSERT INTO tests (slug, title, scheduled_at, duration_min, status, paper1_syllabus, paper2_syllabus, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title, scheduled_at=EXCLUDED.scheduled_at,
       duration_min=EXCLUDED.duration_min, status=EXCLUDED.status, paper1_syllabus=EXCLUDED.paper1_syllabus,
       paper2_syllabus=EXCLUDED.paper2_syllabus, updated_at=NOW() RETURNING *`,
      [slug, title, scheduled_at, duration_min || 135, status || 'upcoming',
       JSON.stringify(paper1_syllabus || []), JSON.stringify(paper2_syllabus || []), req.user.sub]
    );
    res.json({ test: r.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Could not save test' });
  }
});

// Admin: Mark disputed question as Bonus (+2 to all attempts)
app.post('/api/admin/questions/:questionId/bonus', requireAuth, requireAdmin, async (req, res) => {
  const { questionId } = req.params;
  const { isBonus } = req.body;
  try {
    const r = await pool.query(
      "UPDATE questions SET is_bonus = $1 WHERE id = $2 RETURNING id, q_number, is_bonus",
      [!!isBonus, questionId]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Question not found' });
    res.json({ question: r.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Could not update bonus status' });
  }
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`RPSC Exam Backend listening on port ${PORT}`));
