'use strict';

const express = require('express');
const { getDb, assertTenantId } = require('./db');
const { requireAdmin, createUniqueWorkspaceCode } = require('./auth');
const {
  cleanText,
  normalizeEmail,
  isValidEmail,
  hashPassword,
  verifyPassword,
  parsePositiveInt,
  csvEscape,
} = require('./security');
const { parseOptions, sweepExpiredAttempts, buildAttemptQuestions } = require('./examEngine');

const router = express.Router();
router.use(requireAdmin);

function normalizeQuestionPayload(body) {
  const prompt = cleanText(body?.prompt, 4000);
  const subjectId = parsePositiveInt(body?.subject_id);
  const marksRaw = Number(body?.marks);
  const marks = Number.isFinite(marksRaw) && marksRaw > 0 && marksRaw <= 100 ? Math.round(marksRaw * 100) / 100 : 1;
  const difficultyRaw = String(body?.difficulty || 'medium').toLowerCase();
  const difficulty = ['easy', 'medium', 'hard'].includes(difficultyRaw) ? difficultyRaw : 'medium';
  const explanation = cleanText(body?.explanation, 2000);

  let rawOptions = body?.options;
  if (!Array.isArray(rawOptions)) {
    return { error: 'Question options must be provided as an array.' };
  }

  const keys = ['A', 'B', 'C', 'D', 'E', 'F'];
  const options = [];
  rawOptions.forEach((opt, idx) => {
    if (idx >= 6) return;
    if (typeof opt === 'string') {
      const text = cleanText(opt, 1000);
      if (text) options.push({ key: keys[idx], text });
    } else if (opt && typeof opt === 'object') {
      const text = cleanText(opt.text, 1000);
      const key = cleanText(opt.key || keys[idx], 4).toUpperCase();
      if (text && keys.includes(key)) options.push({ key, text });
    }
  });

  if (!prompt || prompt.length < 3) return { error: 'Question prompt must be at least 3 characters.' };
  if (!subjectId) return { error: 'Please select a valid subject.' };
  if (options.length < 2) return { error: 'Provide at least 2 answer options.' };

  // Deduplicate option keys cleanly
  const uniqueKeys = new Set(options.map((o) => o.key));
  if (uniqueKeys.size !== options.length) {
    return { error: 'Answer option labels must be unique.' };
  }

  const correctKey = cleanText(String(body?.correct_key || ''), 4).toUpperCase();
  if (!uniqueKeys.has(correctKey)) {
    return { error: `Correct answer key "${correctKey || '(empty)'}" must match one of the provided options.` };
  }

  return {
    subjectId,
    prompt,
    options,
    correctKey,
    marks,
    difficulty,
    explanation,
  };
}

// ---------- DASHBOARD OVERVIEW ----------
router.get('/dashboard', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const db = getDb();
  sweepExpiredAttempts(db, adminId);

  const stats = {
    subjects: db.prepare('SELECT COUNT(*) AS c FROM subjects WHERE admin_id = ?').get(adminId).c,
    questions: db.prepare('SELECT COUNT(*) AS c FROM questions WHERE admin_id = ?').get(adminId).c,
    exams: db.prepare('SELECT COUNT(*) AS c FROM exams WHERE admin_id = ?').get(adminId).c,
    published_exams: db.prepare("SELECT COUNT(*) AS c FROM exams WHERE admin_id = ? AND status = 'published'").get(adminId).c,
    students: db.prepare('SELECT COUNT(*) AS c FROM students WHERE admin_id = ?').get(adminId).c,
    submissions: db.prepare("SELECT COUNT(*) AS c FROM exam_attempts WHERE admin_id = ? AND status != 'in_progress'").get(adminId).c,
    flagged_attempts: db.prepare("SELECT COUNT(*) AS c FROM exam_attempts WHERE admin_id = ? AND flagged_for_review = 1 AND review_status = 'pending'").get(adminId).c,
    avg_score: (() => {
      const r = db.prepare("SELECT AVG(score_percent) AS avg FROM exam_attempts WHERE admin_id = ? AND status != 'in_progress'").get(adminId);
      return r?.avg !== null && r?.avg !== undefined ? Math.round(Number(r.avg) * 10) / 10 : 0;
    })(),
  };

  const recentAttempts = db
    .prepare(
      `SELECT a.id, a.exam_id, a.student_id, a.status, a.score_percent, a.score_marks, a.total_marks,
              a.passed, a.violation_count, a.flagged_for_review, a.review_status, a.submitted_at, a.started_at,
              s.full_name AS student_name, s.email AS student_email,
              e.title AS exam_title, sub.name AS subject_name
         FROM exam_attempts a
         JOIN students s ON s.id = a.student_id AND s.admin_id = a.admin_id
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = a.admin_id
        WHERE a.admin_id = ?
        ORDER BY COALESCE(a.submitted_at, a.started_at) DESC
        LIMIT 8`
    )
    .all(adminId);

  const flaggedQueue = db
    .prepare(
      `SELECT a.id, a.exam_id, a.student_id, a.score_percent, a.violation_count, a.review_status, a.submitted_at, a.started_at, a.status,
              s.full_name AS student_name, s.student_code,
              e.title AS exam_title
         FROM exam_attempts a
         JOIN students s ON s.id = a.student_id AND s.admin_id = a.admin_id
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
        WHERE a.admin_id = ? AND a.flagged_for_review = 1 AND a.review_status = 'pending'
        ORDER BY a.violation_count DESC, COALESCE(a.submitted_at, a.started_at) DESC
        LIMIT 6`
    )
    .all(adminId);

  const examPerformance = db
    .prepare(
      `SELECT e.id, e.title, sub.name AS subject_name, e.status,
              COUNT(CASE WHEN a.status != 'in_progress' THEN 1 END) AS attempt_count,
              ROUND(AVG(CASE WHEN a.status != 'in_progress' THEN a.score_percent END), 1) AS avg_score,
              SUM(CASE WHEN a.flagged_for_review = 1 AND a.review_status = 'pending' THEN 1 ELSE 0 END) AS flagged_count
         FROM exams e
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = e.admin_id
         LEFT JOIN exam_attempts a ON a.exam_id = e.id AND a.admin_id = e.admin_id
        WHERE e.admin_id = ?
        GROUP BY e.id
        ORDER BY e.created_at DESC
        LIMIT 6`
    )
    .all(adminId);

  res.json({ stats, recent_attempts: recentAttempts, flagged_queue: flaggedQueue, exam_performance: examPerformance });
});

// ---------- SUBJECTS ----------
router.get('/subjects', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT sub.id, sub.name, sub.code, sub.description, sub.created_at, sub.updated_at,
              (SELECT COUNT(*) FROM questions q WHERE q.subject_id = sub.id AND q.admin_id = sub.admin_id) AS question_count,
              (SELECT COUNT(*) FROM exams e WHERE e.subject_id = sub.id AND e.admin_id = sub.admin_id) AS exam_count
         FROM subjects sub
        WHERE sub.admin_id = ?
        ORDER BY sub.name COLLATE NOCASE ASC`
    )
    .all(adminId);
  res.json({ subjects: rows });
});

router.post('/subjects', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const name = cleanText(req.body?.name, 100);
  const code = cleanText(req.body?.code, 24).toUpperCase();
  const description = cleanText(req.body?.description, 500);
  if (name.length < 2) return res.status(400).json({ error: 'Subject name must be at least 2 characters.' });

  const db = getDb();
  const dup = db.prepare('SELECT id FROM subjects WHERE admin_id = ? AND lower(name) = lower(?)').get(adminId, name);
  if (dup) return res.status(409).json({ error: 'You already have a subject with this name.' });

  const now = Date.now();
  const info = db
    .prepare('INSERT INTO subjects (admin_id, name, code, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(adminId, name, code, description, now, now);

  const subject = db
    .prepare('SELECT id, name, code, description, created_at, updated_at FROM subjects WHERE id = ? AND admin_id = ?')
    .get(Number(info.lastInsertRowid), adminId);
  res.status(201).json({ subject: { ...subject, question_count: 0, exam_count: 0 } });
});

router.put('/subjects/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid subject ID.' });

  const db = getDb();
  const existing = db.prepare('SELECT id FROM subjects WHERE id = ? AND admin_id = ?').get(id, adminId);
  if (!existing) return res.status(404).json({ error: 'Subject not found.' });

  const name = cleanText(req.body?.name, 100);
  const code = cleanText(req.body?.code, 24).toUpperCase();
  const description = cleanText(req.body?.description, 500);
  if (name.length < 2) return res.status(400).json({ error: 'Subject name must be at least 2 characters.' });

  const dup = db
    .prepare('SELECT id FROM subjects WHERE admin_id = ? AND lower(name) = lower(?) AND id != ?')
    .get(adminId, name, id);
  if (dup) return res.status(409).json({ error: 'Another subject with this name already exists.' });

  db.prepare('UPDATE subjects SET name = ?, code = ?, description = ?, updated_at = ? WHERE id = ? AND admin_id = ?')
    .run(name, code, description, Date.now(), id, adminId);

  const updated = db
    .prepare(
      `SELECT sub.id, sub.name, sub.code, sub.description, sub.created_at, sub.updated_at,
              (SELECT COUNT(*) FROM questions q WHERE q.subject_id = sub.id AND q.admin_id = sub.admin_id) AS question_count,
              (SELECT COUNT(*) FROM exams e WHERE e.subject_id = sub.id AND e.admin_id = sub.admin_id) AS exam_count
         FROM subjects sub WHERE sub.id = ? AND sub.admin_id = ?`
    )
    .get(id, adminId);
  res.json({ subject: updated });
});

router.delete('/subjects/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid subject ID.' });

  const db = getDb();
  const info = db.prepare('DELETE FROM subjects WHERE id = ? AND admin_id = ?').run(id, adminId);
  if (info.changes === 0) return res.status(404).json({ error: 'Subject not found.' });
  res.json({ ok: true });
});

// ---------- QUESTIONS ----------
router.get('/questions', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const subjectId = req.query.subject_id ? parsePositiveInt(req.query.subject_id) : null;
  const search = cleanText(req.query.search || '', 120);
  const difficulty = cleanText(req.query.difficulty || '', 20).toLowerCase();

  const db = getDb();
  const clauses = ['q.admin_id = ?'];
  const params = [adminId];
  if (subjectId) {
    clauses.push('q.subject_id = ?');
    params.push(subjectId);
  }
  if (['easy', 'medium', 'hard'].includes(difficulty)) {
    clauses.push('q.difficulty = ?');
    params.push(difficulty);
  }
  if (search) {
    clauses.push('(q.prompt LIKE ? OR q.explanation LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }

  const rows = db
    .prepare(
      `SELECT q.id, q.subject_id, sub.name AS subject_name, sub.code AS subject_code,
              q.prompt, q.options_json, q.correct_key, q.marks, q.difficulty, q.explanation,
              q.created_at, q.updated_at,
              (SELECT COUNT(*) FROM exam_questions eq WHERE eq.question_id = q.id AND eq.admin_id = q.admin_id) AS exam_count
         FROM questions q
         JOIN subjects sub ON sub.id = q.subject_id AND sub.admin_id = q.admin_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY q.created_at DESC, q.id DESC`
    )
    .all(...params);

  const questions = rows.map((r) => ({
    ...r,
    options: parseOptions(r.options_json),
  }));
  res.json({ questions });
});

router.get('/questions/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid question ID.' });

  const db = getDb();
  const row = db
    .prepare(
      `SELECT q.id, q.subject_id, sub.name AS subject_name, q.prompt, q.options_json, q.correct_key,
              q.marks, q.difficulty, q.explanation, q.created_at, q.updated_at
         FROM questions q
         JOIN subjects sub ON sub.id = q.subject_id AND sub.admin_id = q.admin_id
        WHERE q.id = ? AND q.admin_id = ?`
    )
    .get(id, adminId);

  if (!row) return res.status(404).json({ error: 'Question not found.' });
  res.json({ question: { ...row, options: parseOptions(row.options_json) } });
});

router.post('/questions', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const parsed = normalizeQuestionPayload(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const db = getDb();
  const subject = db.prepare('SELECT id, name FROM subjects WHERE id = ? AND admin_id = ?').get(parsed.subjectId, adminId);
  if (!subject) return res.status(404).json({ error: 'Selected subject not found in your workspace.' });

  const now = Date.now();
  const info = db
    .prepare(
      `INSERT INTO questions (admin_id, subject_id, prompt, options_json, correct_key, marks, difficulty, explanation, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      adminId,
      parsed.subjectId,
      parsed.prompt,
      JSON.stringify(parsed.options),
      parsed.correctKey,
      parsed.marks,
      parsed.difficulty,
      parsed.explanation,
      now,
      now
    );

  const created = db
    .prepare(
      `SELECT q.id, q.subject_id, sub.name AS subject_name, q.prompt, q.options_json, q.correct_key,
              q.marks, q.difficulty, q.explanation, q.created_at, q.updated_at
         FROM questions q
         JOIN subjects sub ON sub.id = q.subject_id AND sub.admin_id = q.admin_id
        WHERE q.id = ? AND q.admin_id = ?`
    )
    .get(Number(info.lastInsertRowid), adminId);

  res.status(201).json({ question: { ...created, options: parseOptions(created.options_json), exam_count: 0 } });
});

router.post('/questions/import', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const defaultSubjectId = req.body?.subject_id ? parsePositiveInt(req.body.subject_id) : null;
  const items = Array.isArray(req.body?.questions) ? req.body.questions : null;
  if (!items || items.length === 0) {
    return res.status(400).json({ error: 'Provide a non-empty array of questions to import.' });
  }
  if (items.length > 500) {
    return res.status(400).json({ error: 'Maximum 500 questions per upload batch.' });
  }

  const db = getDb();
  const subjects = db.prepare('SELECT id, name FROM subjects WHERE admin_id = ?').all(adminId);
  const subjectById = new Map(subjects.map((s) => [s.id, s]));
  const subjectByName = new Map(subjects.map((s) => [s.name.toLowerCase(), s]));

  if (defaultSubjectId && !subjectById.has(defaultSubjectId)) {
    return res.status(404).json({ error: 'Selected default subject not found in your workspace.' });
  }

  const now = Date.now();
  const insertStmt = db.prepare(
    `INSERT INTO questions (admin_id, subject_id, prompt, options_json, correct_key, marks, difficulty, explanation, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const errors = [];
  let imported = 0;

  db.exec('BEGIN TRANSACTION;');
  try {
    items.forEach((raw, idx) => {
      let subjectId = raw?.subject_id ? parsePositiveInt(raw.subject_id) : null;
      if (!subjectId && raw?.subject) {
        const match = subjectByName.get(String(raw.subject).trim().toLowerCase());
        if (match) subjectId = match.id;
      }
      if (!subjectId) subjectId = defaultSubjectId;

      if (!subjectId || !subjectById.has(subjectId)) {
        errors.push({ row: idx + 1, error: 'Missing or unknown subject.' });
        return;
      }

      const normalized = normalizeQuestionPayload({ ...raw, subject_id: subjectId });
      if (normalized.error) {
        errors.push({ row: idx + 1, error: normalized.error });
        return;
      }

      insertStmt.run(
        adminId,
        normalized.subjectId,
        normalized.prompt,
        JSON.stringify(normalized.options),
        normalized.correctKey,
        normalized.marks,
        normalized.difficulty,
        normalized.explanation,
        now,
        now
      );
      imported += 1;
    });
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  res.status(imported > 0 ? 201 : 400).json({ imported, skipped: errors.length, errors });
});

router.put('/questions/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid question ID.' });

  const db = getDb();
  const existing = db.prepare('SELECT id FROM questions WHERE id = ? AND admin_id = ?').get(id, adminId);
  if (!existing) return res.status(404).json({ error: 'Question not found.' });

  const parsed = normalizeQuestionPayload(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const subject = db.prepare('SELECT id FROM subjects WHERE id = ? AND admin_id = ?').get(parsed.subjectId, adminId);
  if (!subject) return res.status(404).json({ error: 'Selected subject not found in your workspace.' });

  db.prepare(
    `UPDATE questions
        SET subject_id = ?, prompt = ?, options_json = ?, correct_key = ?, marks = ?, difficulty = ?, explanation = ?, updated_at = ?
      WHERE id = ? AND admin_id = ?`
  ).run(
    parsed.subjectId,
    parsed.prompt,
    JSON.stringify(parsed.options),
    parsed.correctKey,
    parsed.marks,
    parsed.difficulty,
    parsed.explanation,
    Date.now(),
    id,
    adminId
  );

  const updated = db
    .prepare(
      `SELECT q.id, q.subject_id, sub.name AS subject_name, q.prompt, q.options_json, q.correct_key,
              q.marks, q.difficulty, q.explanation, q.created_at, q.updated_at
         FROM questions q
         JOIN subjects sub ON sub.id = q.subject_id AND sub.admin_id = q.admin_id
        WHERE q.id = ? AND q.admin_id = ?`
    )
    .get(id, adminId);

  res.json({ question: { ...updated, options: parseOptions(updated.options_json) } });
});

router.delete('/questions/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid question ID.' });

  const db = getDb();
  const info = db.prepare('DELETE FROM questions WHERE id = ? AND admin_id = ?').run(id, adminId);
  if (info.changes === 0) return res.status(404).json({ error: 'Question not found.' });
  res.json({ ok: true });
});

// ---------- EXAMS ----------
function fetchExamWithStats(db, examId, adminId) {
  const exam = db
    .prepare(
      `SELECT e.*, sub.name AS subject_name, sub.code AS subject_code,
              (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id AND eq.admin_id = e.admin_id) AS question_count,
              (SELECT COALESCE(SUM(q.marks), 0)
                 FROM exam_questions eq
                 JOIN questions q ON q.id = eq.question_id AND q.admin_id = eq.admin_id
                WHERE eq.exam_id = e.id AND eq.admin_id = e.admin_id) AS total_marks,
              (SELECT COUNT(*) FROM exam_attempts a WHERE a.exam_id = e.id AND a.admin_id = e.admin_id AND a.status != 'in_progress') AS submission_count,
              (SELECT COUNT(*) FROM exam_attempts a WHERE a.exam_id = e.id AND a.admin_id = e.admin_id AND a.flagged_for_review = 1 AND a.review_status = 'pending') AS flagged_count
         FROM exams e
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = e.admin_id
        WHERE e.id = ? AND e.admin_id = ?`
    )
    .get(examId, adminId);
  if (!exam) return null;
  const qIds = db
    .prepare('SELECT question_id FROM exam_questions WHERE exam_id = ? AND admin_id = ? ORDER BY position ASC, id ASC')
    .all(examId, adminId)
    .map((r) => r.question_id);
  return {
    ...exam,
    randomize_questions: Boolean(exam.randomize_questions),
    randomize_options: Boolean(exam.randomize_options),
    show_result_details: Boolean(exam.show_result_details),
    question_ids: qIds,
  };
}

router.get('/exams', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT e.*, sub.name AS subject_name, sub.code AS subject_code,
              (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id AND eq.admin_id = e.admin_id) AS question_count,
              (SELECT COALESCE(SUM(q.marks), 0)
                 FROM exam_questions eq
                 JOIN questions q ON q.id = eq.question_id AND q.admin_id = eq.admin_id
                WHERE eq.exam_id = e.id AND eq.admin_id = e.admin_id) AS total_marks,
              (SELECT COUNT(*) FROM exam_attempts a WHERE a.exam_id = e.id AND a.admin_id = e.admin_id AND a.status != 'in_progress') AS submission_count,
              (SELECT ROUND(AVG(a.score_percent), 1) FROM exam_attempts a WHERE a.exam_id = e.id AND a.admin_id = e.admin_id AND a.status != 'in_progress') AS avg_score,
              (SELECT COUNT(*) FROM exam_attempts a WHERE a.exam_id = e.id AND a.admin_id = e.admin_id AND a.flagged_for_review = 1 AND a.review_status = 'pending') AS flagged_count
         FROM exams e
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = e.admin_id
        WHERE e.admin_id = ?
        ORDER BY e.created_at DESC, e.id DESC`
    )
    .all(adminId);

  res.json({
    exams: rows.map((e) => ({
      ...e,
      randomize_questions: Boolean(e.randomize_questions),
      randomize_options: Boolean(e.randomize_options),
      show_result_details: Boolean(e.show_result_details),
    })),
  });
});

router.get('/exams/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid exam ID.' });

  const db = getDb();
  const exam = fetchExamWithStats(db, id, adminId);
  if (!exam) return res.status(404).json({ error: 'Examination not found.' });
  res.json({ exam });
});

router.post('/exams', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const title = cleanText(req.body?.title, 160);
  const subjectId = parsePositiveInt(req.body?.subject_id);
  const description = cleanText(req.body?.description, 1000);
  const instructions = cleanText(req.body?.instructions, 3000);
  const durationMinutes = Number(req.body?.duration_minutes);
  const passMarkRaw = Number(req.body?.pass_mark_percent ?? 50);
  const randomizeQuestions = req.body?.randomize_questions !== false ? 1 : 0;
  const randomizeOptions = req.body?.randomize_options !== false ? 1 : 0;
  const showResultDetails = req.body?.show_result_details !== false ? 1 : 0;
  const statusRaw = String(req.body?.status || 'draft').toLowerCase();
  const status = ['draft', 'published', 'closed'].includes(statusRaw) ? statusRaw : 'draft';
  const questionIds = Array.isArray(req.body?.question_ids)
    ? [...new Set(req.body.question_ids.map(parsePositiveInt).filter(Boolean))]
    : [];

  if (title.length < 3) return res.status(400).json({ error: 'Examination title must be at least 3 characters.' });
  if (!subjectId) return res.status(400).json({ error: 'Please select a valid subject.' });
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 600) {
    return res.status(400).json({ error: 'Duration must be a whole number between 1 and 600 minutes.' });
  }
  if (!Number.isFinite(passMarkRaw) || passMarkRaw < 0 || passMarkRaw > 100) {
    return res.status(400).json({ error: 'Pass mark must be between 0 and 100.' });
  }
  if (status === 'published' && questionIds.length === 0) {
    return res.status(400).json({ error: 'Add at least one question before publishing an examination.' });
  }

  const db = getDb();
  const subject = db.prepare('SELECT id FROM subjects WHERE id = ? AND admin_id = ?').get(subjectId, adminId);
  if (!subject) return res.status(404).json({ error: 'Selected subject not found in your workspace.' });

  // Verify every attached question belongs to this administrator
  if (questionIds.length > 0) {
    const placeholders = questionIds.map(() => '?').join(',');
    const owned = db
      .prepare(`SELECT id FROM questions WHERE admin_id = ? AND id IN (${placeholders})`)
      .all(adminId, ...questionIds);
    if (owned.length !== questionIds.length) {
      return res.status(404).json({ error: 'One or more selected questions were not found in your workspace.' });
    }
  }

  const now = Date.now();
  let examId;
  db.exec('BEGIN TRANSACTION;');
  try {
    const info = db
      .prepare(
        `INSERT INTO exams (admin_id, subject_id, title, description, instructions, duration_minutes, pass_mark_percent,
                            randomize_questions, randomize_options, show_result_details, max_violations_before_flag, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 3, ?, ?, ?)`
      )
      .run(
        adminId,
        subjectId,
        title,
        description,
        instructions,
        durationMinutes,
        Math.round(passMarkRaw * 100) / 100,
        randomizeQuestions,
        randomizeOptions,
        showResultDetails,
        status,
        now,
        now
      );
    examId = Number(info.lastInsertRowid);
    const linkStmt = db.prepare(
      'INSERT INTO exam_questions (admin_id, exam_id, question_id, position) VALUES (?, ?, ?, ?)'
    );
    questionIds.forEach((qid, idx) => linkStmt.run(adminId, examId, qid, idx));
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  res.status(201).json({ exam: fetchExamWithStats(db, examId, adminId) });
});

router.put('/exams/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid exam ID.' });

  const db = getDb();
  const existing = db.prepare('SELECT * FROM exams WHERE id = ? AND admin_id = ?').get(id, adminId);
  if (!existing) return res.status(404).json({ error: 'Examination not found.' });

  const title = cleanText(req.body?.title ?? existing.title, 160);
  const subjectId = req.body?.subject_id ? parsePositiveInt(req.body.subject_id) : existing.subject_id;
  const description = cleanText(req.body?.description ?? existing.description, 1000);
  const instructions = cleanText(req.body?.instructions ?? existing.instructions, 3000);
  const durationMinutes = Number(req.body?.duration_minutes ?? existing.duration_minutes);
  const passMarkRaw = Number(req.body?.pass_mark_percent ?? existing.pass_mark_percent);
  const randomizeQuestions = req.body?.randomize_questions !== undefined ? (req.body.randomize_questions ? 1 : 0) : existing.randomize_questions;
  const randomizeOptions = req.body?.randomize_options !== undefined ? (req.body.randomize_options ? 1 : 0) : existing.randomize_options;
  const showResultDetails = req.body?.show_result_details !== undefined ? (req.body.show_result_details ? 1 : 0) : existing.show_result_details;
  const statusRaw = String(req.body?.status ?? existing.status).toLowerCase();
  const status = ['draft', 'published', 'closed'].includes(statusRaw) ? statusRaw : existing.status;

  if (title.length < 3) return res.status(400).json({ error: 'Examination title must be at least 3 characters.' });
  if (!subjectId) return res.status(400).json({ error: 'Please select a valid subject.' });
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 600) {
    return res.status(400).json({ error: 'Duration must be a whole number between 1 and 600 minutes.' });
  }
  if (!Number.isFinite(passMarkRaw) || passMarkRaw < 0 || passMarkRaw > 100) {
    return res.status(400).json({ error: 'Pass mark must be between 0 and 100.' });
  }

  const subject = db.prepare('SELECT id FROM subjects WHERE id = ? AND admin_id = ?').get(subjectId, adminId);
  if (!subject) return res.status(404).json({ error: 'Selected subject not found in your workspace.' });

  const hasQuestionIds = Array.isArray(req.body?.question_ids);
  const questionIds = hasQuestionIds
    ? [...new Set(req.body.question_ids.map(parsePositiveInt).filter(Boolean))]
    : null;

  if (hasQuestionIds && questionIds.length > 0) {
    const placeholders = questionIds.map(() => '?').join(',');
    const owned = db
      .prepare(`SELECT id FROM questions WHERE admin_id = ? AND id IN (${placeholders})`)
      .all(adminId, ...questionIds);
    if (owned.length !== questionIds.length) {
      return res.status(404).json({ error: 'One or more selected questions were not found in your workspace.' });
    }
  }

  const effectiveCount = hasQuestionIds
    ? questionIds.length
    : db.prepare('SELECT COUNT(*) AS c FROM exam_questions WHERE exam_id = ? AND admin_id = ?').get(id, adminId).c;

  if (status === 'published' && effectiveCount === 0) {
    return res.status(400).json({ error: 'Add at least one question before publishing an examination.' });
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare(
      `UPDATE exams
          SET subject_id = ?, title = ?, description = ?, instructions = ?, duration_minutes = ?, pass_mark_percent = ?,
              randomize_questions = ?, randomize_options = ?, show_result_details = ?, status = ?, updated_at = ?
        WHERE id = ? AND admin_id = ?`
    ).run(
      subjectId,
      title,
      description,
      instructions,
      durationMinutes,
      Math.round(passMarkRaw * 100) / 100,
      randomizeQuestions,
      randomizeOptions,
      showResultDetails,
      status,
      Date.now(),
      id,
      adminId
    );
    if (hasQuestionIds) {
      db.prepare('DELETE FROM exam_questions WHERE exam_id = ? AND admin_id = ?').run(id, adminId);
      const linkStmt = db.prepare(
        'INSERT INTO exam_questions (admin_id, exam_id, question_id, position) VALUES (?, ?, ?, ?)'
      );
      questionIds.forEach((qid, idx) => linkStmt.run(adminId, id, qid, idx));
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  res.json({ exam: fetchExamWithStats(db, id, adminId) });
});

router.delete('/exams/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid exam ID.' });

  const db = getDb();
  const info = db.prepare('DELETE FROM exams WHERE id = ? AND admin_id = ?').run(id, adminId);
  if (info.changes === 0) return res.status(404).json({ error: 'Examination not found.' });
  res.json({ ok: true });
});

// ---------- STUDENTS ----------
router.get('/students', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const search = cleanText(req.query.search || '', 120);
  const db = getDb();
  sweepExpiredAttempts(db, adminId);

  const clauses = ['s.admin_id = ?'];
  const params = [adminId];
  if (search) {
    clauses.push('(s.full_name LIKE ? OR s.email LIKE ? OR s.student_code LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const students = db
    .prepare(
      `SELECT s.id, s.full_name, s.email, s.student_code, s.is_active, s.created_at,
              (SELECT COUNT(*) FROM exam_attempts a WHERE a.student_id = s.id AND a.admin_id = s.admin_id AND a.status != 'in_progress') AS completed_exams,
              (SELECT ROUND(AVG(a.score_percent), 1) FROM exam_attempts a WHERE a.student_id = s.id AND a.admin_id = s.admin_id AND a.status != 'in_progress') AS avg_score,
              (SELECT COUNT(*) FROM violations v WHERE v.student_id = s.id AND v.admin_id = s.admin_id) AS total_violations,
              (SELECT COUNT(*) FROM exam_attempts a WHERE a.student_id = s.id AND a.admin_id = s.admin_id AND a.flagged_for_review = 1 AND a.review_status = 'pending') AS flagged_count
         FROM students s
        WHERE ${clauses.join(' AND ')}
        ORDER BY s.created_at DESC, s.id DESC`
    )
    .all(...params);

  res.json({ students: students.map((s) => ({ ...s, is_active: Boolean(s.is_active) })) });
});

router.post('/students', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const fullName = cleanText(req.body?.full_name, 120);
  const email = normalizeEmail(req.body?.email);
  const studentCode = cleanText(req.body?.student_code, 60);
  const password = String(req.body?.password || '');

  if (fullName.length < 2) return res.status(400).json({ error: 'Student full name must be at least 2 characters.' });
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid student email address.' });
  if (password.length < 6) return res.status(400).json({ error: 'Initial password must be at least 6 characters.' });

  const db = getDb();
  const dup = db.prepare('SELECT id FROM students WHERE admin_id = ? AND email = ?').get(adminId, email);
  if (dup) return res.status(409).json({ error: 'A student with this email already exists in your workspace.' });

  const now = Date.now();
  const info = db
    .prepare(
      `INSERT INTO students (admin_id, full_name, email, student_code, password_hash, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(adminId, fullName, email, studentCode, hashPassword(password), now, now);

  const student = db
    .prepare('SELECT id, full_name, email, student_code, is_active, created_at FROM students WHERE id = ? AND admin_id = ?')
    .get(Number(info.lastInsertRowid), adminId);
  res.status(201).json({
    student: { ...student, is_active: Boolean(student.is_active), completed_exams: 0, avg_score: null, total_violations: 0, flagged_count: 0 },
  });
});

router.get('/students/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid student ID.' });

  const db = getDb();
  sweepExpiredAttempts(db, adminId, id);

  const student = db
    .prepare('SELECT id, full_name, email, student_code, is_active, created_at FROM students WHERE id = ? AND admin_id = ?')
    .get(id, adminId);
  if (!student) return res.status(404).json({ error: 'Student not found.' });

  const attempts = db
    .prepare(
      `SELECT a.id, a.exam_id, a.attempt_number, a.status, a.score_marks, a.total_marks, a.score_percent, a.passed,
              a.violation_count, a.flagged_for_review, a.review_status, a.started_at, a.submitted_at,
              e.title AS exam_title, sub.name AS subject_name
         FROM exam_attempts a
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = a.admin_id
        WHERE a.student_id = ? AND a.admin_id = ?
        ORDER BY a.started_at DESC`
    )
    .all(id, adminId);

  const retakes = db
    .prepare('SELECT exam_id, extra_attempts, note, updated_at FROM exam_retakes WHERE student_id = ? AND admin_id = ?')
    .all(id, adminId);

  const violations = db
    .prepare(
      `SELECT v.id, v.attempt_id, v.exam_id, v.type, v.details, v.occurred_at, e.title AS exam_title
         FROM violations v
         JOIN exams e ON e.id = v.exam_id AND e.admin_id = v.admin_id
        WHERE v.student_id = ? AND v.admin_id = ?
        ORDER BY v.occurred_at DESC`
    )
    .all(id, adminId);

  res.json({
    student: { ...student, is_active: Boolean(student.is_active) },
    attempts,
    retakes,
    violations,
  });
});

router.put('/students/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid student ID.' });

  const db = getDb();
  const existing = db.prepare('SELECT * FROM students WHERE id = ? AND admin_id = ?').get(id, adminId);
  if (!existing) return res.status(404).json({ error: 'Student not found.' });

  const fullName = cleanText(req.body?.full_name ?? existing.full_name, 120);
  const studentCode = cleanText(req.body?.student_code ?? existing.student_code, 60);
  const isActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;
  const newPassword = req.body?.new_password ? String(req.body.new_password) : '';

  if (fullName.length < 2) return res.status(400).json({ error: 'Student name must be at least 2 characters.' });
  if (newPassword && newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }

  if (newPassword) {
    db.prepare(
      'UPDATE students SET full_name = ?, student_code = ?, is_active = ?, password_hash = ?, updated_at = ? WHERE id = ? AND admin_id = ?'
    ).run(fullName, studentCode, isActive, hashPassword(newPassword), Date.now(), id, adminId);
  } else {
    db.prepare(
      'UPDATE students SET full_name = ?, student_code = ?, is_active = ?, updated_at = ? WHERE id = ? AND admin_id = ?'
    ).run(fullName, studentCode, isActive, Date.now(), id, adminId);
  }

  if (!isActive) {
    db.prepare("DELETE FROM sessions WHERE role = 'student' AND user_id = ? AND admin_id = ?").run(id, adminId);
  }

  const updated = db
    .prepare('SELECT id, full_name, email, student_code, is_active, created_at FROM students WHERE id = ? AND admin_id = ?')
    .get(id, adminId);
  res.json({ student: { ...updated, is_active: Boolean(updated.is_active) } });
});

router.delete('/students/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid student ID.' });

  const db = getDb();
  db.prepare("DELETE FROM sessions WHERE role = 'student' AND user_id = ? AND admin_id = ?").run(id, adminId);
  const info = db.prepare('DELETE FROM students WHERE id = ? AND admin_id = ?').run(id, adminId);
  if (info.changes === 0) return res.status(404).json({ error: 'Student not found.' });
  res.json({ ok: true });
});

// Authorise retake for a specific student on a specific exam
router.post('/retakes', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const examId = parsePositiveInt(req.body?.exam_id);
  const studentId = parsePositiveInt(req.body?.student_id);
  const note = cleanText(req.body?.note || 'Retake authorised by administrator.', 300);

  if (!examId || !studentId) return res.status(400).json({ error: 'Valid exam_id and student_id are required.' });

  const db = getDb();
  const exam = db.prepare('SELECT id, title FROM exams WHERE id = ? AND admin_id = ?').get(examId, adminId);
  const student = db.prepare('SELECT id, full_name FROM students WHERE id = ? AND admin_id = ?').get(studentId, adminId);
  if (!exam || !student) return res.status(404).json({ error: 'Examination or student not found in your workspace.' });

  const now = Date.now();
  const existing = db
    .prepare('SELECT id, extra_attempts FROM exam_retakes WHERE admin_id = ? AND exam_id = ? AND student_id = ?')
    .get(adminId, examId, studentId);

  // Ensure student can take one additional attempt above their current completed count
  const attemptCount = db
    .prepare('SELECT COUNT(*) AS c FROM exam_attempts WHERE admin_id = ? AND exam_id = ? AND student_id = ?')
    .get(adminId, examId, studentId).c;
  const neededExtra = Math.max(attemptCount, (existing?.extra_attempts || 0) + 1);

  if (existing) {
    db.prepare('UPDATE exam_retakes SET extra_attempts = ?, note = ?, updated_at = ? WHERE id = ? AND admin_id = ?')
      .run(neededExtra, note, now, existing.id, adminId);
  } else {
    db.prepare(
      'INSERT INTO exam_retakes (admin_id, exam_id, student_id, extra_attempts, note, granted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(adminId, examId, studentId, Math.max(1, neededExtra), note, now, now);
  }

  res.status(201).json({ ok: true, exam_id: examId, student_id: studentId, extra_attempts: Math.max(1, neededExtra) });
});

// ---------- RESULTS & MONITORING ----------
router.get('/results', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const db = getDb();
  sweepExpiredAttempts(db, adminId);

  const examId = req.query.exam_id ? parsePositiveInt(req.query.exam_id) : null;
  const subjectId = req.query.subject_id ? parsePositiveInt(req.query.subject_id) : null;
  const flaggedOnly = req.query.flagged === '1' || req.query.flagged === 'true';
  const search = cleanText(req.query.search || '', 120);

  const clauses = ['a.admin_id = ?'];
  const params = [adminId];
  if (examId) {
    clauses.push('a.exam_id = ?');
    params.push(examId);
  }
  if (subjectId) {
    clauses.push('e.subject_id = ?');
    params.push(subjectId);
  }
  if (flaggedOnly) {
    clauses.push('a.flagged_for_review = 1');
  }
  if (search) {
    clauses.push('(s.full_name LIKE ? OR s.email LIKE ? OR s.student_code LIKE ? OR e.title LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }

  const attempts = db
    .prepare(
      `SELECT a.id, a.exam_id, a.student_id, a.attempt_number, a.status,
              a.started_at, a.expires_at, a.submitted_at,
              a.total_marks, a.score_marks, a.score_percent, a.passed,
              a.correct_count, a.answered_count, a.total_questions,
              a.violation_count, a.flagged_for_review, a.review_status, a.review_note, a.reviewed_at,
              s.full_name AS student_name, s.email AS student_email, s.student_code,
              e.title AS exam_title, e.pass_mark_percent, sub.name AS subject_name
         FROM exam_attempts a
         JOIN students s ON s.id = a.student_id AND s.admin_id = a.admin_id
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = a.admin_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY COALESCE(a.submitted_at, a.started_at) DESC, a.id DESC`
    )
    .all(...params);

  const completed = attempts.filter((a) => a.status !== 'in_progress');
  const summary = {
    total_attempts: attempts.length,
    completed_count: completed.length,
    avg_score: completed.length
      ? Math.round((completed.reduce((s, r) => s + Number(r.score_percent), 0) / completed.length) * 10) / 10
      : 0,
    highest_score: completed.length ? Math.max(...completed.map((r) => Number(r.score_percent))) : 0,
    lowest_score: completed.length ? Math.min(...completed.map((r) => Number(r.score_percent))) : 0,
    pass_rate: completed.length
      ? Math.round((completed.filter((r) => r.passed).length / completed.length) * 1000) / 10
      : 0,
    flagged_count: attempts.filter((a) => a.flagged_for_review).length,
    pending_review_count: attempts.filter((a) => a.flagged_for_review && a.review_status === 'pending').length,
  };

  res.json({ attempts, summary });
});

router.get('/results/export', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const db = getDb();
  sweepExpiredAttempts(db, adminId);

  const examId = req.query.exam_id ? parsePositiveInt(req.query.exam_id) : null;
  const clauses = ['a.admin_id = ?'];
  const params = [adminId];
  if (examId) {
    clauses.push('a.exam_id = ?');
    params.push(examId);
  }

  const rows = db
    .prepare(
      `SELECT s.full_name, s.email, s.student_code, sub.name AS subject_name, e.title AS exam_title,
              a.attempt_number, a.status, a.score_marks, a.total_marks, a.score_percent, a.passed,
              a.violation_count, a.flagged_for_review, a.review_status, a.started_at, a.submitted_at
         FROM exam_attempts a
         JOIN students s ON s.id = a.student_id AND s.admin_id = a.admin_id
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = a.admin_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY COALESCE(a.submitted_at, a.started_at) DESC`
    )
    .all(...params);

  const headers = [
    'Student Name', 'Email', 'Student ID', 'Subject', 'Examination', 'Attempt', 'Status',
    'Score Marks', 'Total Marks', 'Score %', 'Result', 'Violations', 'Flagged For Review', 'Review Status', 'Started At', 'Submitted At',
  ];
  const lines = [headers.map(csvEscape).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.full_name, r.email, r.student_code, r.subject_name, r.exam_title, r.attempt_number, r.status,
        r.score_marks, r.total_marks, r.score_percent, r.status === 'in_progress' ? 'In Progress' : (r.passed ? 'Passed' : 'Failed'),
        r.violation_count, r.flagged_for_review ? 'Yes' : 'No', r.review_status,
        new Date(r.started_at).toISOString(), r.submitted_at ? new Date(r.submitted_at).toISOString() : '',
      ].map(csvEscape).join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="sontoflow-results.csv"');
  res.send(lines.join('\r\n'));
});

router.get('/attempts/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid attempt ID.' });

  const db = getDb();
  sweepExpiredAttempts(db, adminId);

  const attempt = db
    .prepare(
      `SELECT a.*, s.full_name AS student_name, s.email AS student_email, s.student_code,
              e.title AS exam_title, e.duration_minutes, e.pass_mark_percent, sub.name AS subject_name
         FROM exam_attempts a
         JOIN students s ON s.id = a.student_id AND s.admin_id = a.admin_id
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = a.admin_id
        WHERE a.id = ? AND a.admin_id = ?`
    )
    .get(id, adminId);

  if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });

  const questions = buildAttemptQuestions(db, attempt, adminId, { includeAnswers: true });
  const violations = db
    .prepare('SELECT id, type, details, occurred_at FROM violations WHERE attempt_id = ? AND admin_id = ? ORDER BY occurred_at ASC')
    .all(id, adminId);

  res.json({ attempt, questions, violations });
});

router.put('/attempts/:id/review', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid attempt ID.' });

  const reviewStatus = String(req.body?.review_status || '').toLowerCase();
  const reviewNote = cleanText(req.body?.review_note || '', 1000);
  if (!['pending', 'cleared', 'reviewed', 'none'].includes(reviewStatus)) {
    return res.status(400).json({ error: 'Invalid review status.' });
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM exam_attempts WHERE id = ? AND admin_id = ?').get(id, adminId);
  if (!existing) return res.status(404).json({ error: 'Attempt not found.' });

  const flagged = reviewStatus === 'none' || reviewStatus === 'cleared' ? 0 : 1;
  db.prepare(
    'UPDATE exam_attempts SET review_status = ?, review_note = ?, flagged_for_review = ?, reviewed_at = ? WHERE id = ? AND admin_id = ?'
  ).run(reviewStatus, reviewNote, flagged, Date.now(), id, adminId);

  const updated = db.prepare('SELECT * FROM exam_attempts WHERE id = ? AND admin_id = ?').get(id, adminId);
  res.json({ attempt: updated });
});

// ---------- ACCOUNT & WORKSPACE SETTINGS ----------
router.get('/settings', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const db = getDb();
  const admin = db
    .prepare('SELECT id, full_name, email, workspace_name, workspace_code, created_at, updated_at FROM admins WHERE id = ?')
    .get(adminId);
  res.json({ admin });
});

router.put('/settings', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const db = getDb();
  const current = db.prepare('SELECT * FROM admins WHERE id = ?').get(adminId);

  const fullName = cleanText(req.body?.full_name ?? current.full_name, 120);
  const workspaceName = cleanText(req.body?.workspace_name ?? current.workspace_name, 140);
  const email = req.body?.email ? normalizeEmail(req.body.email) : current.email;

  if (fullName.length < 2) return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
  if (workspaceName.length < 2) return res.status(400).json({ error: 'Workspace name must be at least 2 characters.' });
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Please provide a valid email address.' });

  if (email !== current.email) {
    const dup = db.prepare('SELECT id FROM admins WHERE email = ? AND id != ?').get(email, adminId);
    if (dup) return res.status(409).json({ error: 'Another administrator account already uses that email.' });
  }

  db.prepare('UPDATE admins SET full_name = ?, workspace_name = ?, email = ?, updated_at = ? WHERE id = ?')
    .run(fullName, workspaceName, email, Date.now(), adminId);

  const updated = db
    .prepare('SELECT id, full_name, email, workspace_name, workspace_code, created_at, updated_at FROM admins WHERE id = ?')
    .get(adminId);
  res.json({ admin: updated });
});

router.put('/settings/password', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const currentPassword = String(req.body?.current_password || '');
  const newPassword = String(req.body?.new_password || '');
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }

  const db = getDb();
  const admin = db.prepare('SELECT password_hash FROM admins WHERE id = ?').get(adminId);
  if (!verifyPassword(currentPassword, admin.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  db.prepare('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?')
    .run(hashPassword(newPassword), Date.now(), adminId);
  res.json({ ok: true });
});

router.post('/settings/regenerate-code', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const db = getDb();
  const code = createUniqueWorkspaceCode(db);
  db.prepare('UPDATE admins SET workspace_code = ?, updated_at = ? WHERE id = ?').run(code, Date.now(), adminId);
  const updated = db
    .prepare('SELECT id, full_name, email, workspace_name, workspace_code, created_at, updated_at FROM admins WHERE id = ?')
    .get(adminId);
  res.json({ admin: updated });
});

module.exports = router;
