'use strict';

const express = require('express');
const { getDb, assertTenantId } = require('./db');
const { requireStudent } = require('./auth');
const {
  cleanText,
  hashPassword,
  verifyPassword,
  parsePositiveInt,
  shuffleArray,
} = require('./security');
const {
  parseOptions,
  parseQuestionOrder,
  finalizeAttempt,
  sweepExpiredAttempts,
  buildAttemptQuestions,
} = require('./examEngine');

const router = express.Router();
router.use(requireStudent);

// ---------- DASHBOARD & AVAILABLE EXAMS ----------
router.get('/dashboard', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const db = getDb();
  sweepExpiredAttempts(db, adminId, studentId);

  const examsRaw = db
    .prepare(
      `SELECT e.id, e.subject_id, sub.name AS subject_name, sub.code AS subject_code,
              e.title, e.description, e.instructions, e.duration_minutes, e.pass_mark_percent,
              e.randomize_questions, e.randomize_options, e.show_result_details, e.max_violations_before_flag,
              (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id AND eq.admin_id = e.admin_id) AS question_count,
              (SELECT COALESCE(SUM(q.marks), 0)
                 FROM exam_questions eq JOIN questions q ON q.id = eq.question_id AND q.admin_id = eq.admin_id
                WHERE eq.exam_id = e.id AND eq.admin_id = e.admin_id) AS total_marks
         FROM exams e
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = e.admin_id
        WHERE e.admin_id = ? AND e.status = 'published'
        ORDER BY sub.name COLLATE NOCASE ASC, e.created_at DESC`
    )
    .all(adminId);

  const attempts = db
    .prepare(
      `SELECT id, exam_id, attempt_number, status, started_at, expires_at, submitted_at,
              score_marks, total_marks, score_percent, passed, correct_count, total_questions,
              violation_count, flagged_for_review, review_status
         FROM exam_attempts
        WHERE admin_id = ? AND student_id = ?
        ORDER BY attempt_number DESC`
    )
    .all(adminId, studentId);

  const retakes = db
    .prepare('SELECT exam_id, extra_attempts FROM exam_retakes WHERE admin_id = ? AND student_id = ?')
    .all(adminId, studentId);
  const retakeMap = new Map(retakes.map((r) => [r.exam_id, Number(r.extra_attempts)]));

  const attemptsByExam = new Map();
  for (const a of attempts) {
    if (!attemptsByExam.has(a.exam_id)) attemptsByExam.set(a.exam_id, []);
    attemptsByExam.get(a.exam_id).push(a);
  }

  const exams = examsRaw
    .filter((e) => e.question_count > 0)
    .map((e) => {
      const list = attemptsByExam.get(e.id) || [];
      const inProgress = list.find((a) => a.status === 'in_progress') || null;
      const completed = list.filter((a) => a.status !== 'in_progress');
      const latestCompleted = completed[0] || null;
      const maxAllowed = 1 + (retakeMap.get(e.id) || 0);
      const canStart = !inProgress && list.length < maxAllowed;
      return {
        ...e,
        in_progress_attempt_id: inProgress ? inProgress.id : null,
        in_progress_expires_at: inProgress ? inProgress.expires_at : null,
        attempts_used: list.length,
        max_attempts: maxAllowed,
        can_start: canStart,
        retake_authorised: Boolean(retakeMap.get(e.id) && canStart && completed.length > 0),
        latest_attempt: latestCompleted,
      };
    });

  const completedAttempts = attempts.filter((a) => a.status !== 'in_progress');
  const stats = {
    available_exams: exams.filter((e) => e.can_start || e.in_progress_attempt_id).length,
    completed_exams: completedAttempts.length,
    avg_score: completedAttempts.length
      ? Math.round((completedAttempts.reduce((s, a) => s + Number(a.score_percent), 0) / completedAttempts.length) * 10) / 10
      : 0,
    highest_score: completedAttempts.length
      ? Math.max(...completedAttempts.map((a) => Number(a.score_percent)))
      : 0,
  };

  res.json({
    workspace: {
      workspace_name: req.auth.user.workspace_name,
      workspace_code: req.auth.user.workspace_code,
      admin_name: req.auth.user.admin_name,
    },
    stats,
    exams,
  });
});

// History of all submitted attempts for this student
router.get('/history', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const db = getDb();
  sweepExpiredAttempts(db, adminId, studentId);

  const history = db
    .prepare(
      `SELECT a.id, a.exam_id, a.attempt_number, a.status, a.started_at, a.submitted_at,
              a.score_marks, a.total_marks, a.score_percent, a.passed,
              a.correct_count, a.answered_count, a.total_questions,
              a.violation_count, a.flagged_for_review, a.review_status,
              e.title AS exam_title, e.duration_minutes, e.pass_mark_percent, e.show_result_details,
              sub.name AS subject_name, sub.code AS subject_code
         FROM exam_attempts a
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = a.admin_id
        WHERE a.admin_id = ? AND a.student_id = ?
        ORDER BY COALESCE(a.submitted_at, a.started_at) DESC, a.id DESC`
    )
    .all(adminId, studentId);

  res.json({ history });
});

// Pre-exam briefing info
router.get('/exams/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const examId = parsePositiveInt(req.params.id);
  if (!examId) return res.status(400).json({ error: 'Invalid exam ID.' });

  const db = getDb();
  sweepExpiredAttempts(db, adminId, studentId);

  const exam = db
    .prepare(
      `SELECT e.id, e.subject_id, sub.name AS subject_name, sub.code AS subject_code,
              e.title, e.description, e.instructions, e.duration_minutes, e.pass_mark_percent,
              e.randomize_questions, e.randomize_options, e.max_violations_before_flag,
              (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id AND eq.admin_id = e.admin_id) AS question_count,
              (SELECT COALESCE(SUM(q.marks), 0)
                 FROM exam_questions eq JOIN questions q ON q.id = eq.question_id AND q.admin_id = eq.admin_id
                WHERE eq.exam_id = e.id AND eq.admin_id = e.admin_id) AS total_marks
         FROM exams e
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = e.admin_id
        WHERE e.id = ? AND e.admin_id = ? AND e.status = 'published'`
    )
    .get(examId, adminId);

  if (!exam) return res.status(404).json({ error: 'Examination not found or unavailable.' });

  const attempts = db
    .prepare('SELECT id, status, expires_at FROM exam_attempts WHERE admin_id = ? AND exam_id = ? AND student_id = ? ORDER BY attempt_number DESC')
    .all(adminId, examId, studentId);
  const retake = db
    .prepare('SELECT extra_attempts FROM exam_retakes WHERE admin_id = ? AND exam_id = ? AND student_id = ?')
    .get(adminId, examId, studentId);
  const maxAllowed = 1 + (retake ? Number(retake.extra_attempts) : 0);
  const inProgress = attempts.find((a) => a.status === 'in_progress') || null;

  res.json({
    exam,
    in_progress_attempt_id: inProgress ? inProgress.id : null,
    attempts_used: attempts.length,
    max_attempts: maxAllowed,
    can_start: !inProgress && attempts.length < maxAllowed,
  });
});

// Start (or resume) an examination attempt
router.post('/exams/:id/start', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const examId = parsePositiveInt(req.params.id);
  if (!examId) return res.status(400).json({ error: 'Invalid exam ID.' });

  const acknowledged = Boolean(req.body?.rules_acknowledged);
  const db = getDb();
  sweepExpiredAttempts(db, adminId, studentId);

  const exam = db
    .prepare("SELECT * FROM exams WHERE id = ? AND admin_id = ? AND status = 'published'")
    .get(examId, adminId);
  if (!exam) return res.status(404).json({ error: 'Examination not found or no longer available.' });

  // Resume existing in-progress attempt if one exists
  const active = db
    .prepare("SELECT * FROM exam_attempts WHERE admin_id = ? AND exam_id = ? AND student_id = ? AND status = 'in_progress'")
    .get(adminId, examId, studentId);
  if (active) {
    return res.json({ attempt_id: active.id, resumed: true });
  }

  if (!acknowledged) {
    return res.status(400).json({
      error: 'Please read and acknowledge the examination and monitoring rules before starting.',
    });
  }

  const prevCount = db
    .prepare('SELECT COUNT(*) AS c FROM exam_attempts WHERE admin_id = ? AND exam_id = ? AND student_id = ?')
    .get(adminId, examId, studentId).c;
  const retake = db
    .prepare('SELECT extra_attempts FROM exam_retakes WHERE admin_id = ? AND exam_id = ? AND student_id = ?')
    .get(adminId, examId, studentId);
  const maxAllowed = 1 + (retake ? Number(retake.extra_attempts) : 0);

  if (prevCount >= maxAllowed) {
    return res.status(403).json({
      error: 'You have already submitted this examination. Contact your administrator if you require a retake.',
    });
  }

  const linked = db
    .prepare(
      `SELECT q.id, q.options_json
         FROM exam_questions eq
         JOIN questions q ON q.id = eq.question_id AND q.admin_id = eq.admin_id
        WHERE eq.exam_id = ? AND eq.admin_id = ?
        ORDER BY eq.position ASC, eq.id ASC`
    )
    .all(examId, adminId);

  if (linked.length === 0) {
    return res.status(400).json({ error: 'This examination does not contain any questions yet.' });
  }

  const orderedQuestions = exam.randomize_questions ? shuffleArray(linked) : linked;
  const questionOrder = orderedQuestions.map((q) => {
    const opts = parseOptions(q.options_json).map((o) => String(o.key));
    return {
      question_id: q.id,
      option_order: exam.randomize_options ? shuffleArray(opts) : opts,
    };
  });

  const now = Date.now();
  const expiresAt = now + Number(exam.duration_minutes) * 60 * 1000;
  const info = db
    .prepare(
      `INSERT INTO exam_attempts (admin_id, exam_id, student_id, attempt_number, status, started_at, expires_at,
                                  question_order_json, total_questions, rules_acknowledged_at)
       VALUES (?, ?, ?, ?, 'in_progress', ?, ?, ?, ?, ?)`
    )
    .run(adminId, examId, studentId, prevCount + 1, now, expiresAt, JSON.stringify(questionOrder), questionOrder.length, now);

  res.status(201).json({ attempt_id: Number(info.lastInsertRowid), resumed: false });
});

// Fetch attempt state (if in progress: NEVER includes correct keys; if submitted: returns immediate score + optional details)
router.get('/attempts/:id', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const attemptId = parsePositiveInt(req.params.id);
  if (!attemptId) return res.status(400).json({ error: 'Invalid attempt ID.' });

  const db = getDb();
  sweepExpiredAttempts(db, adminId, studentId);

  const attempt = db
    .prepare(
      `SELECT a.*, e.title AS exam_title, e.instructions, e.duration_minutes, e.pass_mark_percent,
              e.show_result_details, e.max_violations_before_flag, sub.name AS subject_name, sub.code AS subject_code
         FROM exam_attempts a
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
         JOIN subjects sub ON sub.id = e.subject_id AND sub.admin_id = a.admin_id
        WHERE a.id = ? AND a.admin_id = ? AND a.student_id = ?`
    )
    .get(attemptId, adminId, studentId);

  if (!attempt) return res.status(404).json({ error: 'Examination attempt not found.' });

  const isComplete = attempt.status !== 'in_progress';
  const includeAnswers = isComplete && Boolean(attempt.show_result_details);
  const questions = buildAttemptQuestions(db, attempt, adminId, { includeAnswers });

  const safeAttempt = {
    id: attempt.id,
    exam_id: attempt.exam_id,
    exam_title: attempt.exam_title,
    subject_name: attempt.subject_name,
    subject_code: attempt.subject_code,
    instructions: attempt.instructions,
    duration_minutes: attempt.duration_minutes,
    pass_mark_percent: attempt.pass_mark_percent,
    max_violations_before_flag: attempt.max_violations_before_flag,
    show_result_details: Boolean(attempt.show_result_details),
    attempt_number: attempt.attempt_number,
    status: attempt.status,
    started_at: attempt.started_at,
    expires_at: attempt.expires_at,
    submitted_at: attempt.submitted_at,
    server_now: Date.now(),
    total_questions: attempt.total_questions || questions.length,
    violation_count: attempt.violation_count,
    flagged_for_review: Boolean(attempt.flagged_for_review),
    review_status: attempt.review_status,
  };

  if (isComplete) {
    safeAttempt.total_marks = attempt.total_marks;
    safeAttempt.score_marks = attempt.score_marks;
    safeAttempt.score_percent = attempt.score_percent;
    safeAttempt.passed = Boolean(attempt.passed);
    safeAttempt.correct_count = attempt.correct_count;
    safeAttempt.answered_count = attempt.answered_count;
  }

  res.json({ attempt: safeAttempt, questions: isComplete && !includeAnswers ? [] : questions });
});

// Auto-save an answer or bookmark flag
router.put('/attempts/:id/answer', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const attemptId = parsePositiveInt(req.params.id);
  const questionId = parsePositiveInt(req.body?.question_id);
  if (!attemptId || !questionId) return res.status(400).json({ error: 'Invalid attempt or question ID.' });

  const db = getDb();
  const attempt = db
    .prepare('SELECT * FROM exam_attempts WHERE id = ? AND admin_id = ? AND student_id = ?')
    .get(attemptId, adminId, studentId);
  if (!attempt) return res.status(404).json({ error: 'Examination attempt not found.' });

  const now = Date.now();
  if (attempt.status !== 'in_progress') {
    return res.status(409).json({ error: 'This examination has already been submitted.', expired: true, status: attempt.status });
  }
  if (now > attempt.expires_at + 2000) {
    finalizeAttempt(db, attemptId, adminId, { autoSubmitted: true, now });
    return res.status(409).json({ error: 'Examination time has expired and your script was automatically submitted.', expired: true });
  }

  const order = parseQuestionOrder(attempt.question_order_json);
  const qEntry = order.find((item) => Number(item.question_id) === questionId);
  if (!qEntry) return res.status(404).json({ error: 'Question does not belong to this attempt.' });

  const existing = db
    .prepare('SELECT id, selected_key, is_flagged FROM attempt_answers WHERE attempt_id = ? AND question_id = ? AND admin_id = ?')
    .get(attemptId, questionId, adminId);

  let selectedKey = existing ? existing.selected_key : null;
  if (req.body?.selected_key !== undefined) {
    if (req.body.selected_key === null || req.body.selected_key === '') {
      selectedKey = null;
    } else {
      const candidate = cleanText(String(req.body.selected_key), 4).toUpperCase();
      if (!qEntry.option_order.includes(candidate)) {
        return res.status(400).json({ error: 'Invalid answer option selected.' });
      }
      selectedKey = candidate;
    }
  }

  const isFlagged = req.body?.is_flagged !== undefined
    ? (req.body.is_flagged ? 1 : 0)
    : (existing ? existing.is_flagged : 0);

  if (existing) {
    db.prepare(
      'UPDATE attempt_answers SET selected_key = ?, is_flagged = ?, updated_at = ? WHERE id = ? AND admin_id = ?'
    ).run(selectedKey, isFlagged, now, existing.id, adminId);
  } else {
    db.prepare(
      'INSERT INTO attempt_answers (admin_id, attempt_id, question_id, selected_key, is_flagged, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(adminId, attemptId, questionId, selectedKey, isFlagged, now);
  }

  res.json({ ok: true, question_id: questionId, selected_key: selectedKey, is_flagged: Boolean(isFlagged), saved_at: now });
});

// Record browser monitoring violation
router.post('/attempts/:id/violation', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const attemptId = parsePositiveInt(req.params.id);
  if (!attemptId) return res.status(400).json({ error: 'Invalid attempt ID.' });

  const typeRaw = String(req.body?.type || 'tab_switch').toLowerCase();
  const type = ['tab_switch', 'window_blur', 'page_leave', 'fullscreen_exit'].includes(typeRaw) ? typeRaw : 'tab_switch';
  const details = cleanText(req.body?.details || '', 400);

  const db = getDb();
  const attempt = db
    .prepare(
      `SELECT a.*, e.max_violations_before_flag
         FROM exam_attempts a
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
        WHERE a.id = ? AND a.admin_id = ? AND a.student_id = ?`
    )
    .get(attemptId, adminId, studentId);
  if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
  if (attempt.status !== 'in_progress') {
    return res.json({ ignored: true, violation_count: attempt.violation_count, flagged_for_review: Boolean(attempt.flagged_for_review) });
  }

  const now = Date.now();
  // Deduplicate rapid duplicate browser signals within 1500ms (e.g. blur + visibilitychange fired together on Alt-Tab)
  const recent = db
    .prepare('SELECT id, occurred_at FROM violations WHERE attempt_id = ? AND admin_id = ? ORDER BY occurred_at DESC LIMIT 1')
    .get(attemptId, adminId);
  if (recent && now - recent.occurred_at < 1500) {
    return res.json({
      deduplicated: true,
      violation_count: attempt.violation_count,
      flagged_for_review: Boolean(attempt.flagged_for_review),
      threshold: attempt.max_violations_before_flag,
    });
  }

  db.prepare(
    'INSERT INTO violations (admin_id, attempt_id, student_id, exam_id, type, details, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(adminId, attemptId, studentId, attempt.exam_id, type, details, now);

  const count = db
    .prepare('SELECT COUNT(*) AS c FROM violations WHERE attempt_id = ? AND admin_id = ?')
    .get(attemptId, adminId).c;

  const threshold = Number(attempt.max_violations_before_flag) || 3;
  const shouldFlag = count >= threshold;
  const newReviewStatus = shouldFlag && attempt.review_status === 'none' ? 'pending' : attempt.review_status;

  db.prepare(
    'UPDATE exam_attempts SET violation_count = ?, flagged_for_review = ?, review_status = ? WHERE id = ? AND admin_id = ?'
  ).run(count, shouldFlag ? 1 : attempt.flagged_for_review, newReviewStatus, attemptId, adminId);

  res.status(201).json({
    violation_count: count,
    flagged_for_review: shouldFlag || Boolean(attempt.flagged_for_review),
    just_flagged: shouldFlag && !attempt.flagged_for_review,
    threshold,
  });
});

// Submit examination script (manual or triggered when timer hits 0)
router.post('/attempts/:id/submit', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const attemptId = parsePositiveInt(req.params.id);
  if (!attemptId) return res.status(400).json({ error: 'Invalid attempt ID.' });

  const db = getDb();
  const attempt = db
    .prepare('SELECT * FROM exam_attempts WHERE id = ? AND admin_id = ? AND student_id = ?')
    .get(attemptId, adminId, studentId);
  if (!attempt) return res.status(404).json({ error: 'Examination attempt not found.' });

  if (attempt.status !== 'in_progress') {
    return res.json({ already_submitted: true, attempt_id: attempt.id, status: attempt.status });
  }

  const now = Date.now();
  const autoSubmitted = Boolean(req.body?.auto_submit) || now > attempt.expires_at;
  const finalized = finalizeAttempt(db, attemptId, adminId, { autoSubmitted, now });

  res.json({
    ok: true,
    attempt_id: finalized.id,
    status: finalized.status,
    score_marks: finalized.score_marks,
    total_marks: finalized.total_marks,
    score_percent: finalized.score_percent,
    passed: Boolean(finalized.passed),
    correct_count: finalized.correct_count,
    total_questions: finalized.total_questions,
    violation_count: finalized.violation_count,
    flagged_for_review: Boolean(finalized.flagged_for_review),
  });
});

// Student account settings
router.put('/settings', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const db = getDb();
  const current = db.prepare('SELECT * FROM students WHERE id = ? AND admin_id = ?').get(studentId, adminId);

  const fullName = cleanText(req.body?.full_name ?? current.full_name, 120);
  const studentCode = cleanText(req.body?.student_code ?? current.student_code, 60);
  if (fullName.length < 2) return res.status(400).json({ error: 'Full name must be at least 2 characters.' });

  db.prepare('UPDATE students SET full_name = ?, student_code = ?, updated_at = ? WHERE id = ? AND admin_id = ?')
    .run(fullName, studentCode, Date.now(), studentId, adminId);

  const updated = db
    .prepare(
      `SELECT s.id, s.admin_id, s.full_name, s.email, s.student_code, s.is_active, s.created_at,
              a.workspace_name, a.workspace_code, a.full_name AS admin_name
         FROM students s JOIN admins a ON a.id = s.admin_id
        WHERE s.id = ? AND s.admin_id = ?`
    )
    .get(studentId, adminId);
  res.json({ student: updated });
});

router.put('/settings/password', (req, res) => {
  const adminId = assertTenantId(req.auth.adminId);
  const studentId = req.auth.userId;
  const currentPassword = String(req.body?.current_password || '');
  const newPassword = String(req.body?.new_password || '');
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
  }

  const db = getDb();
  const current = db.prepare('SELECT password_hash FROM students WHERE id = ? AND admin_id = ?').get(studentId, adminId);
  if (!verifyPassword(currentPassword, current.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  db.prepare('UPDATE students SET password_hash = ?, updated_at = ? WHERE id = ? AND admin_id = ?')
    .run(hashPassword(newPassword), Date.now(), studentId, adminId);
  res.json({ ok: true });
});

module.exports = router;
