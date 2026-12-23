'use strict';

const { assertTenantId } = require('./db');

const DISPLAY_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

function parseOptions(optionsJson) {
  try {
    const parsed = JSON.parse(optionsJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseQuestionOrder(orderJson) {
  try {
    const parsed = JSON.parse(orderJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function finalizeAttempt(db, attemptId, adminId, { autoSubmitted = false, now = Date.now() } = {}) {
  const tenantId = assertTenantId(adminId);
  const attempt = db
    .prepare(
      `SELECT a.*, e.pass_mark_percent
         FROM exam_attempts a
         JOIN exams e ON e.id = a.exam_id AND e.admin_id = a.admin_id
        WHERE a.id = ? AND a.admin_id = ?`
    )
    .get(attemptId, tenantId);

  if (!attempt) return null;
  if (attempt.status !== 'in_progress') return attempt;

  const order = parseQuestionOrder(attempt.question_order_json);
  const qIds = order.map((item) => item.question_id);

  const answers = db
    .prepare('SELECT question_id, selected_key FROM attempt_answers WHERE attempt_id = ? AND admin_id = ?')
    .all(attemptId, tenantId);
  const answerMap = new Map(answers.map((a) => [a.question_id, a.selected_key]));

  let totalMarks = 0;
  let scoreMarks = 0;
  let correctCount = 0;
  let answeredCount = 0;

  if (qIds.length > 0) {
    const placeholders = qIds.map(() => '?').join(',');
    const questions = db
      .prepare(
        `SELECT id, correct_key, marks FROM questions WHERE admin_id = ? AND id IN (${placeholders})`
      )
      .all(tenantId, ...qIds);
    const qMap = new Map(questions.map((q) => [q.id, q]));

    for (const qId of qIds) {
      const q = qMap.get(qId);
      if (!q) continue;
      const marks = Number(q.marks) || 1;
      totalMarks += marks;
      const selected = answerMap.get(qId);
      if (selected !== null && selected !== undefined && selected !== '') {
        answeredCount += 1;
        if (String(selected) === String(q.correct_key)) {
          correctCount += 1;
          scoreMarks += marks;
        }
      }
    }
  }

  const scorePercent = totalMarks > 0 ? Math.round((scoreMarks / totalMarks) * 10000) / 100 : 0;
  const passed = scorePercent >= Number(attempt.pass_mark_percent) ? 1 : 0;
  const status = autoSubmitted ? 'auto_submitted' : 'submitted';
  const submittedAt = autoSubmitted ? Math.min(now, attempt.expires_at) : now;

  const violationCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM violations WHERE attempt_id = ? AND admin_id = ?')
    .get(attemptId, tenantId);
  const violationCount = Number(violationCountRow?.cnt || 0);

  db.prepare(
    `UPDATE exam_attempts
        SET status = ?,
            submitted_at = ?,
            total_marks = ?,
            score_marks = ?,
            score_percent = ?,
            passed = ?,
            correct_count = ?,
            answered_count = ?,
            total_questions = ?,
            violation_count = ?
      WHERE id = ? AND admin_id = ?`
  ).run(
    status,
    submittedAt,
    totalMarks,
    scoreMarks,
    scorePercent,
    passed,
    correctCount,
    answeredCount,
    qIds.length,
    violationCount,
    attemptId,
    tenantId
  );

  return db
    .prepare('SELECT * FROM exam_attempts WHERE id = ? AND admin_id = ?')
    .get(attemptId, tenantId);
}

// Auto-submits any expired in_progress attempts belonging to this tenant (optionally filtered to one student)
function sweepExpiredAttempts(db, adminId, studentId = null) {
  const tenantId = assertTenantId(adminId);
  const graceMs = 2000;
  const now = Date.now();
  let expired;
  if (studentId) {
    expired = db
      .prepare(
        `SELECT id FROM exam_attempts
          WHERE admin_id = ? AND student_id = ? AND status = 'in_progress' AND expires_at < ?`
      )
      .all(tenantId, studentId, now - graceMs);
  } else {
    expired = db
      .prepare(
        `SELECT id FROM exam_attempts
          WHERE admin_id = ? AND status = 'in_progress' AND expires_at < ?`
      )
      .all(tenantId, now - graceMs);
  }
  for (const row of expired) {
    finalizeAttempt(db, row.id, tenantId, { autoSubmitted: true, now });
  }
}

// Builds attempt question list. NEVER exposes correct_key or explanation while in progress!
function buildAttemptQuestions(db, attempt, adminId, { includeAnswers = false } = {}) {
  const tenantId = assertTenantId(adminId);
  const order = parseQuestionOrder(attempt.question_order_json);
  const qIds = order.map((item) => item.question_id);
  if (qIds.length === 0) return [];

  const placeholders = qIds.map(() => '?').join(',');
  const questions = db
    .prepare(
      `SELECT id, prompt, options_json, correct_key, marks, difficulty, explanation
         FROM questions
        WHERE admin_id = ? AND id IN (${placeholders})`
    )
    .all(tenantId, ...qIds);
  const qMap = new Map(questions.map((q) => [q.id, q]));

  const savedRows = db
    .prepare(
      'SELECT question_id, selected_key, is_flagged FROM attempt_answers WHERE attempt_id = ? AND admin_id = ?'
    )
    .all(attempt.id, tenantId);
  const savedMap = new Map(savedRows.map((r) => [r.question_id, r]));

  const result = [];
  order.forEach((entry, idx) => {
    const q = qMap.get(entry.question_id);
    if (!q) return;
    const rawOptions = parseOptions(q.options_json);
    const optMap = new Map(rawOptions.map((o) => [String(o.key), o.text]));
    const orderKeys = Array.isArray(entry.option_order) && entry.option_order.length
      ? entry.option_order
      : rawOptions.map((o) => String(o.key));

    const options = orderKeys
      .filter((k) => optMap.has(String(k)))
      .map((origKey, optIdx) => ({
        key: String(origKey), // original key submitted back to server (opaque to student)
        display_label: DISPLAY_LABELS[optIdx] || String(optIdx + 1),
        text: optMap.get(String(origKey)),
      }));

    const saved = savedMap.get(q.id);
    const item = {
      number: idx + 1,
      question_id: q.id,
      prompt: q.prompt,
      marks: Number(q.marks) || 1,
      difficulty: q.difficulty,
      options,
      selected_key: saved?.selected_key || null,
      is_flagged: Boolean(saved?.is_flagged),
    };

    if (includeAnswers) {
      item.correct_key = q.correct_key;
      item.is_correct = Boolean(saved?.selected_key && String(saved.selected_key) === String(q.correct_key));
      item.explanation = q.explanation || '';
    }

    result.push(item);
  });

  return result;
}

module.exports = {
  DISPLAY_LABELS,
  parseOptions,
  parseQuestionOrder,
  finalizeAttempt,
  sweepExpiredAttempts,
  buildAttemptQuestions,
};
