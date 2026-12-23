'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sontoflow-test-'));
const tmpDb = path.join(tmpDir, 'test.sqlite');
process.env.SONTOFLOW_DB_PATH = tmpDb;

const { createApp } = require('../src/server');
const { getDb, closeDb } = require('../src/db');

function makeClient(baseUrl) {
  let cookie = '';
  return async function req(url, { method = 'GET', body } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${url}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      cookie = setCookie.split(';')[0];
    }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data, res };
  };
}

async function run() {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const adminA = makeClient(baseUrl);
  const adminB = makeClient(baseUrl);
  const studentA = makeClient(baseUrl);
  const anon = makeClient(baseUrl);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let passed = 0;
  const check = (label, fn) => {
    fn();
    passed += 1;
    console.log(`  PASS: ${label}`);
  };

  try {
    console.log('Running SontoFlow API, security & isolation tests...\n');

    // 1. Unauthenticated checks
    let r = await anon('/api/admin/dashboard');
    check('Unauthenticated cannot access admin API (401)', () => assert.equal(r.status, 401));
    r = await anon('/api/student/dashboard');
    check('Unauthenticated cannot access student API (401)', () => assert.equal(r.status, 401));

    // 2. Admin A & Admin B Registration
    r = await adminA('/api/auth/admin/register', {
      method: 'POST',
      body: { full_name: 'Admin Alpha', email: 'alpha@test.dev', password: 'Password123!', workspace_name: 'Alpha School' },
    });
    check('Admin A registers independent workspace', () => {
      assert.equal(r.status, 201);
      assert.ok(r.data.user.workspace_code.startsWith('SF-'));
    });
    const adminAId = r.data.user.id;
    const codeA = r.data.user.workspace_code;

    r = await adminB('/api/auth/admin/register', {
      method: 'POST',
      body: { full_name: 'Admin Beta', email: 'beta@test.dev', password: 'Password123!', workspace_name: 'Beta School' },
    });
    check('Admin B registers separate workspace', () => {
      assert.equal(r.status, 201);
      assert.notEqual(r.data.user.workspace_code, codeA);
    });
    const adminBId = r.data.user.id;

    // 3. Admin A creates Subject, Question, Bulk Import, Exam
    r = await adminA('/api/admin/subjects', {
      method: 'POST',
      body: { name: 'Mathematics', code: 'MTH101', description: 'Algebra' },
    });
    check('Admin A creates subject', () => assert.equal(r.status, 201));
    const subAId = r.data.subject.id;

    r = await adminA('/api/admin/questions', {
      method: 'POST',
      body: {
        subject_id: subAId,
        prompt: 'What is 2 + 2?',
        options: [{ key: 'A', text: '3' }, { key: 'B', text: '4' }, { key: 'C', text: '5' }],
        correct_key: 'B',
        marks: 2,
        difficulty: 'easy',
      },
    });
    check('Admin A creates question', () => assert.equal(r.status, 201));
    const q1Id = r.data.question.id;

    r = await adminA('/api/admin/questions/import', {
      method: 'POST',
      body: {
        subject_id: subAId,
        questions: [
          {
            prompt: 'What is 5 × 5?',
            options: [{ key: 'A', text: '20' }, { key: 'B', text: '25' }, { key: 'C', text: '30' }],
            correct_key: 'B',
            marks: 3,
          },
          {
            prompt: 'What is 10 − 3?',
            options: [{ key: 'A', text: '7' }, { key: 'B', text: '6' }],
            correct_key: 'A',
            marks: 5,
          },
        ],
      },
    });
    check('Admin A bulk imports questions', () => {
      assert.equal(r.status, 201);
      assert.equal(r.data.imported, 2);
    });

    const qList = await adminA(`/api/admin/questions?subject_id=${subAId}`);
    const qIds = qList.data.questions.map((q) => q.id);
    assert.equal(qIds.length, 3);

    r = await adminA('/api/admin/exams', {
      method: 'POST',
      body: {
        title: 'Alpha Midterm',
        subject_id: subAId,
        duration_minutes: 10,
        pass_mark_percent: 50,
        instructions: 'Answer carefully.',
        randomize_questions: true,
        randomize_options: true,
        show_result_details: true,
        status: 'published',
        question_ids: qIds,
      },
    });
    check('Admin A creates and publishes exam', () => assert.equal(r.status, 201));
    const examAId = r.data.exam.id;

    // 4. Student registers into Admin A workspace (wrong code rejected)
    r = await studentA('/api/auth/student/register', {
      method: 'POST',
      body: { full_name: 'Student One', email: 'stu1@test.dev', password: 'Password123', workspace_code: 'SF-NOPE99' },
    });
    check('Student registration rejects unknown workspace code', () => assert.equal(r.status, 404));

    r = await studentA('/api/auth/student/register', {
      method: 'POST',
      body: { full_name: 'Student One', email: 'stu1@test.dev', password: 'Password123', workspace_code: codeA, student_code: 'A-01' },
    });
    check('Student registers into Admin A workspace', () => {
      assert.equal(r.status, 201);
      assert.equal(r.data.user.workspace_code, codeA);
    });
    const studentAId = r.data.user.id;

    // 5. Role-based access control
    r = await studentA('/api/admin/subjects');
    check('Student blocked from admin API (403)', () => assert.equal(r.status, 403));
    r = await adminA('/api/student/dashboard');
    check('Admin blocked from student API (403)', () => assert.equal(r.status, 403));

    // 6. Strict multi-tenant isolation checks (Admin B vs Admin A)
    r = await adminB('/api/admin/subjects');
    check('Admin B sees 0 of Admin A subjects', () => assert.equal(r.data.subjects.length, 0));
    r = await adminB(`/api/admin/subjects/${subAId}`, { method: 'PUT', body: { name: 'Hacked' } });
    check('Admin B cannot edit Admin A subject (404)', () => assert.equal(r.status, 404));
    r = await adminB(`/api/admin/subjects/${subAId}`, { method: 'DELETE' });
    check('Admin B cannot delete Admin A subject (404)', () => assert.equal(r.status, 404));
    r = await adminB(`/api/admin/questions/${q1Id}`);
    check('Admin B cannot view Admin A question (404)', () => assert.equal(r.status, 404));
    r = await adminB(`/api/admin/questions/${q1Id}`, { method: 'DELETE' });
    check('Admin B cannot delete Admin A question (404)', () => assert.equal(r.status, 404));
    r = await adminB(`/api/admin/exams/${examAId}`);
    check('Admin B cannot view Admin A exam (404)', () => assert.equal(r.status, 404));
    r = await adminB(`/api/admin/students/${studentAId}`);
    check('Admin B cannot view Admin A student (404)', () => assert.equal(r.status, 404));
    r = await adminB('/api/admin/students');
    check('Admin B student list excludes Admin A students', () => assert.equal(r.data.students.length, 0));

    // Admin B cannot attach Admin A's subject/question to a new Admin B exam
    r = await adminB('/api/admin/exams', {
      method: 'POST',
      body: { title: 'Steal', subject_id: subAId, duration_minutes: 10, question_ids: [q1Id] },
    });
    check('Admin B cannot create exam using Admin A subject (404)', () => assert.equal(r.status, 404));

    // 7. Database-level trigger test (even direct SQL cannot link cross-tenant records!)
    const db = getDb();
    let triggerBlocked = false;
    try {
      db.prepare(
        "INSERT INTO questions (admin_id, subject_id, prompt, options_json, correct_key, marks, difficulty, explanation, created_at, updated_at) VALUES (?, ?, 'bad', '[]', 'A', 1, 'easy', '', 0, 0)"
      ).run(adminBId, subAId);
    } catch (e) {
      triggerBlocked = /Cross-tenant violation/i.test(e.message);
    }
    check('SQLite trigger blocks cross-tenant foreign reference at DB layer', () => assert.equal(triggerBlocked, true));

    // 8. Student Exam Workflow: rules acknowledgment, start, answer stripping, auto-save, monitoring, marking
    r = await studentA(`/api/student/exams/${examAId}/start`, { method: 'POST', body: { rules_acknowledged: false } });
    check('Exam start requires acknowledging monitoring rules', () => assert.equal(r.status, 400));

    r = await studentA(`/api/student/exams/${examAId}/start`, { method: 'POST', body: { rules_acknowledged: true } });
    check('Student starts examination attempt', () => assert.equal(r.status, 201));
    const attemptId = r.data.attempt_id;

    // Fetch active attempt — verify correct_key is NEVER leaked!
    r = await studentA(`/api/student/attempts/${attemptId}`);
    check('Active exam payload strips correct_key and explanation', () => {
      assert.equal(r.status, 200);
      assert.equal(r.data.questions.length, 3);
      for (const q of r.data.questions) {
        assert.equal(q.correct_key, undefined);
        assert.equal(q.explanation, undefined);
      }
    });
    const activeOrder = r.data.questions.map((q) => q.question_id);

    // Reloading active attempt keeps deterministic order
    const rReload = await studentA(`/api/student/attempts/${attemptId}`);
    check('Refreshing preserves randomized question order', () => {
      assert.deepEqual(rReload.data.questions.map((q) => q.question_id), activeOrder);
    });

    // Save answers: answer 2+2 (2 mks, B correct), 5x5 (3 mks, B correct), 10-3 (5 mks, B WRONG -> 5/10 = 50% PASS!)
    const qByPrompt = new Map(qList.data.questions.map((q) => [q.prompt, q]));
    await studentA(`/api/student/attempts/${attemptId}/answer`, { method: 'PUT', body: { question_id: qByPrompt.get('What is 2 + 2?').id, selected_key: 'B' } });
    await studentA(`/api/student/attempts/${attemptId}/answer`, { method: 'PUT', body: { question_id: qByPrompt.get('What is 5 × 5?').id, selected_key: 'B' } });
    r = await studentA(`/api/student/attempts/${attemptId}/answer`, { method: 'PUT', body: { question_id: qByPrompt.get('What is 10 − 3?').id, selected_key: 'B', is_flagged: true } });
    check('Answers auto-save reliably', () => assert.equal(r.status, 200));

    // Violation monitoring: 3 violations with cooldown -> auto-flagged on 3rd!
    const v1 = await studentA(`/api/student/attempts/${attemptId}/violation`, { method: 'POST', body: { type: 'tab_switch', details: 'Test 1' } });
    check('1st violation recorded without flagging', () => {
      assert.equal(v1.data.violation_count, 1);
      assert.equal(v1.data.flagged_for_review, false);
    });

    // Rapid duplicate within 1.5s is deduplicated
    const vDup = await studentA(`/api/student/attempts/${attemptId}/violation`, { method: 'POST', body: { type: 'window_blur', details: 'Dup' } });
    check('Rapid duplicate violation signal deduplicated', () => assert.equal(vDup.data.deduplicated, true));

    await sleep(1600);
    const v2 = await studentA(`/api/student/attempts/${attemptId}/violation`, { method: 'POST', body: { type: 'window_blur', details: 'Test 2' } });
    check('2nd violation recorded without flagging', () => {
      assert.equal(v2.data.violation_count, 2);
      assert.equal(v2.data.flagged_for_review, false);
    });

    await sleep(1600);
    const v3 = await studentA(`/api/student/attempts/${attemptId}/violation`, { method: 'POST', body: { type: 'page_leave', details: 'Test 3' } });
    check('3rd violation automatically flags attempt for admin review', () => {
      assert.equal(v3.data.violation_count, 3);
      assert.equal(v3.data.flagged_for_review, true);
      assert.equal(v3.data.just_flagged, true);
    });

    // Submit & automatic marking
    r = await studentA(`/api/student/attempts/${attemptId}/submit`, { method: 'POST', body: { auto_submit: false } });
    check('Submission marks objective questions accurately (5/10 = 50% PASS)', () => {
      assert.equal(r.status, 200);
      assert.equal(r.data.score_marks, 5);
      assert.equal(r.data.total_marks, 10);
      assert.equal(r.data.score_percent, 50);
      assert.equal(r.data.passed, true);
      assert.equal(r.data.correct_count, 2);
      assert.equal(r.data.flagged_for_review, true);
    });

    // Block second attempt without admin authorisation
    r = await studentA(`/api/student/exams/${examAId}/start`, { method: 'POST', body: { rules_acknowledged: true } });
    check('Blocks repeat attempt without admin authorisation (403)', () => assert.equal(r.status, 403));

    // Admin B cannot inspect or review Admin A's attempt
    r = await adminB(`/api/admin/attempts/${attemptId}`);
    check('Admin B cannot inspect Admin A attempt (404)', () => assert.equal(r.status, 404));
    r = await adminB(`/api/admin/attempts/${attemptId}/review`, { method: 'PUT', body: { review_status: 'cleared' } });
    check('Admin B cannot modify Admin A attempt review (404)', () => assert.equal(r.status, 404));

    // Admin A sees violations & clears review
    r = await adminA(`/api/admin/attempts/${attemptId}`);
    check('Admin A sees full 3-event violation history', () => {
      assert.equal(r.status, 200);
      assert.equal(r.data.violations.length, 3);
    });
    r = await adminA(`/api/admin/attempts/${attemptId}/review`, {
      method: 'PUT',
      body: { review_status: 'cleared', review_note: 'Verified accidental tab switch.' },
    });
    check('Admin A clears review flag with note', () => {
      assert.equal(r.status, 200);
      assert.equal(r.data.attempt.review_status, 'cleared');
      assert.equal(r.data.attempt.flagged_for_review, 0);
    });

    // Admin A authorises retake -> student can start Attempt #2
    r = await adminA('/api/admin/retakes', { method: 'POST', body: { exam_id: examAId, student_id: studentAId } });
    check('Admin A authorises retake', () => assert.equal(r.status, 201));

    r = await studentA(`/api/student/exams/${examAId}/start`, { method: 'POST', body: { rules_acknowledged: true } });
    check('Student starts Attempt #2 after retake authorisation', () => assert.equal(r.status, 201));
    const att2Id = r.data.attempt_id;
    assert.notEqual(att2Id, attemptId);

    // Server-side expiry auto-submission test
    db.prepare('UPDATE exam_attempts SET expires_at = ? WHERE id = ?').run(Date.now() - 5000, att2Id);
    r = await studentA(`/api/student/attempts/${att2Id}`);
    check('Expired attempt auto-submits server-side', () => {
      assert.equal(r.status, 200);
      assert.equal(r.data.attempt.status, 'auto_submitted');
    });

    // Export CSV test
    r = await adminA('/api/admin/results/export');
    check('Admin A can export results CSV', () => {
      assert.equal(r.status, 200);
      assert.ok(String(r.data).includes('Student One'));
    });

    // Confirm Admin B's CSV does NOT include Admin A's student
    r = await adminB('/api/admin/results/export');
    check('Admin B CSV export contains none of Admin A records', () => {
      assert.equal(r.status, 200);
      assert.ok(!String(r.data).includes('Student One'));
    });

    // Verify clean separation of adminIds in DB
    const badCheck = db
      .prepare('SELECT COUNT(*) AS c FROM exam_attempts WHERE admin_id = ?')
      .get(adminBId).c;
    check('Database has zero leaked attempts under Admin B', () => assert.equal(badCheck, 0));

    // Verify Admin A still owns both attempts intact
    const ownCheck = db
      .prepare('SELECT COUNT(*) AS c FROM exam_attempts WHERE admin_id = ?')
      .get(adminAId).c;
    check('Admin A retains complete history (2 attempts)', () => assert.equal(ownCheck, 2));

    console.log(`\nALL ${passed} TESTS PASSED SUCCESSFULLY.`);
  } finally {
    server.close();
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
