'use strict';

const { getDb, closeDb } = require('./db');
const { hashPassword, shuffleArray } = require('./security');
const { finalizeAttempt } = require('./examEngine');

function seed() {
  const db = getDb();
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get();
  if (existing.cnt > 0) {
    console.log('Database already contains administrator accounts; skipping seed.');
    return;
  }

  const now = Date.now();
  console.log('Seeding two isolated SontoFlow workspaces...');

  // Workspace 1: Dr. Ada Okafor (Meridian Academy)
  const admin1Id = Number(
    db
      .prepare(
        `INSERT INTO admins (full_name, email, password_hash, workspace_name, workspace_code, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'Dr. Ada Okafor',
        'ada.okafor@sontoflow.demo',
        hashPassword('AdminPass123!'),
        'Meridian Science Academy',
        'SF-MER101',
        now - 10 * 86400000,
        now
      ).lastInsertRowid
  );

  // Workspace 2: Prof. Chidi Eze (Crestwood College) — COMPLETELY SEPARATE TENANT
  const admin2Id = Number(
    db
      .prepare(
        `INSERT INTO admins (full_name, email, password_hash, workspace_name, workspace_code, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'Prof. Chidi Eze',
        'chidi.eze@sontoflow.demo',
        hashPassword('AdminPass123!'),
        'Crestwood Computing College',
        'SF-CRW202',
        now - 8 * 86400000,
        now
      ).lastInsertRowid
  );

  // --- Workspace 1 Subjects & Questions ---
  const subMath = Number(
    db
      .prepare(
        'INSERT INTO subjects (admin_id, name, code, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(admin1Id, 'Mathematics', 'MTH101', 'Core algebra, calculus foundations, and quantitative reasoning.', now, now)
      .lastInsertRowid
  );
  const subBio = Number(
    db
      .prepare(
        'INSERT INTO subjects (admin_id, name, code, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(admin1Id, 'Biology', 'BIO102', 'Cell biology, human physiology, and genetics.', now, now)
      .lastInsertRowid
  );

  const insertQ = db.prepare(
    `INSERT INTO questions (admin_id, subject_id, prompt, options_json, correct_key, marks, difficulty, explanation, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const mathQuestions = [
    [
      'If 3x + 7 = 22, what is the value of x?',
      [
        { key: 'A', text: '3' },
        { key: 'B', text: '5' },
        { key: 'C', text: '6' },
        { key: 'D', text: '7' },
      ],
      'B',
      2,
      'easy',
      'Subtract 7 from both sides to get 3x = 15, then divide by 3 to get x = 5.',
    ],
    [
      'What is the derivative of f(x) = 4x³ − 2x + 9 with respect to x?',
      [
        { key: 'A', text: '12x² − 2' },
        { key: 'B', text: '12x³ − 2' },
        { key: 'C', text: '4x² − 2' },
        { key: 'D', text: '12x² + 9' },
      ],
      'A',
      2,
      'medium',
      'Apply the power rule term by term: d/dx(4x³) = 12x², d/dx(−2x) = −2, d/dx(9) = 0.',
    ],
    [
      'A fair six-sided die is rolled once. What is the probability of rolling a prime number?',
      [
        { key: 'A', text: '1/3' },
        { key: 'B', text: '1/2' },
        { key: 'C', text: '2/3' },
        { key: 'D', text: '1/6' },
      ],
      'B',
      2,
      'easy',
      'The prime numbers on a six-sided die are 2, 3, and 5 (3 out of 6 outcomes = 1/2).',
    ],
    [
      'What is the sum of the interior angles of a regular hexagon?',
      [
        { key: 'A', text: '540°' },
        { key: 'B', text: '640°' },
        { key: 'C', text: '720°' },
        { key: 'D', text: '900°' },
      ],
      'C',
      2,
      'medium',
      'Using (n − 2) × 180° with n = 6 gives 4 × 180° = 720°.',
    ],
    [
      'If log₁₀(x) = 2.5, which expression equals x?',
      [
        { key: 'A', text: '25' },
        { key: 'B', text: '100√10' },
        { key: 'C', text: '250' },
        { key: 'D', text: '1000' },
      ],
      'B',
      2,
      'hard',
      '10^2.5 = 10^2 × 10^0.5 = 100√10.',
    ],
  ];

  const mathQIds = mathQuestions.map((q) =>
    Number(insertQ.run(admin1Id, subMath, q[0], JSON.stringify(q[1]), q[2], q[3], q[4], q[5], now, now).lastInsertRowid)
  );

  const bioQuestions = [
    [
      'Which organelle is primarily responsible for producing ATP through cellular respiration?',
      [
        { key: 'A', text: 'Golgi apparatus' },
        { key: 'B', text: 'Mitochondrion' },
        { key: 'C', text: 'Lysosome' },
        { key: 'D', text: 'Ribosome' },
      ],
      'B',
      2,
      'easy',
      'Mitochondria carry out aerobic cellular respiration to synthesize ATP.',
    ],
    [
      'During which phase of mitosis do sister chromatids separate and move toward opposite poles?',
      [
        { key: 'A', text: 'Prophase' },
        { key: 'B', text: 'Metaphase' },
        { key: 'C', text: 'Anaphase' },
        { key: 'D', text: 'Telophase' },
      ],
      'C',
      2,
      'medium',
      'In anaphase, spindle fibers shorten and pull sister chromatids apart to opposite poles.',
    ],
    [
      'Which molecule carries genetic instructions from DNA in the nucleus to ribosomes in the cytoplasm?',
      [
        { key: 'A', text: 'tRNA' },
        { key: 'B', text: 'mRNA' },
        { key: 'C', text: 'ATP' },
        { key: 'D', text: 'Lipid' },
      ],
      'B',
      2,
      'easy',
      'Messenger RNA (mRNA) is transcribed from DNA and translated at the ribosome.',
    ],
    [
      'In human blood, which component is responsible for transporting the majority of oxygen?',
      [
        { key: 'A', text: 'Platelets' },
        { key: 'B', text: 'Hemoglobin inside red blood cells' },
        { key: 'C', text: 'White blood cells' },
        { key: 'D', text: 'Plasma proteins' },
      ],
      'B',
      2,
      'easy',
      'Hemoglobin binds oxygen molecules inside erythrocytes for transport to tissues.',
    ],
  ];

  const bioQIds = bioQuestions.map((q) =>
    Number(insertQ.run(admin1Id, subBio, q[0], JSON.stringify(q[1]), q[2], q[3], q[4], q[5], now, now).lastInsertRowid)
  );

  // Exams in Workspace 1
  const examMathId = Number(
    db
      .prepare(
        `INSERT INTO exams (admin_id, subject_id, title, description, instructions, duration_minutes, pass_mark_percent,
                            randomize_questions, randomize_options, show_result_details, max_violations_before_flag, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 3, 'published', ?, ?)`
      )
      .run(
        admin1Id,
        subMath,
        'Mid-Term Quantitative Assessment',
        'Covers linear equations, derivatives, probability, geometry, and logarithms.',
        'Read each question carefully. You may revisit flagged questions before submitting. Ensure a stable internet connection before beginning.',
        15,
        50,
        now,
        now
      ).lastInsertRowid
  );

  const examBioId = Number(
    db
      .prepare(
        `INSERT INTO exams (admin_id, subject_id, title, description, instructions, duration_minutes, pass_mark_percent,
                            randomize_questions, randomize_options, show_result_details, max_violations_before_flag, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 3, 'published', ?, ?)`
      )
      .run(
        admin1Id,
        subBio,
        'Cell Biology & Genetics Quiz',
        'Foundational quiz on organelles, mitosis, transcription, and oxygen transport.',
        'Answer all questions within the 10-minute window. Your answers are saved automatically on selection.',
        10,
        50,
        now,
        now
      ).lastInsertRowid
  );

  const linkEQ = db.prepare(
    'INSERT INTO exam_questions (admin_id, exam_id, question_id, position) VALUES (?, ?, ?, ?)'
  );
  mathQIds.forEach((qid, i) => linkEQ.run(admin1Id, examMathId, qid, i));
  bioQIds.forEach((qid, i) => linkEQ.run(admin1Id, examBioId, qid, i));

  // Students in Workspace 1
  const stu1Id = Number(
    db
      .prepare(
        `INSERT INTO students (admin_id, full_name, email, student_code, password_hash, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(admin1Id, 'Zainab Bello', 'zainab.bello@student.demo', 'MER-2026-001', hashPassword('StudentPass123!'), now, now)
      .lastInsertRowid
  );
  const stu2Id = Number(
    db
      .prepare(
        `INSERT INTO students (admin_id, full_name, email, student_code, password_hash, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(admin1Id, 'Daniel Mensah', 'daniel.mensah@student.demo', 'MER-2026-002', hashPassword('StudentPass123!'), now, now)
      .lastInsertRowid
  );

  // Sample completed attempt for Zainab (clean, 0 violations)
  const zOrder = shuffleArray(mathQIds).map((qid) => ({
    question_id: qid,
    option_order: shuffleArray(['A', 'B', 'C', 'D']),
  }));
  const att1Id = Number(
    db
      .prepare(
        `INSERT INTO exam_attempts (admin_id, exam_id, student_id, attempt_number, status, started_at, expires_at,
                                    question_order_json, rules_acknowledged_at)
         VALUES (?, ?, ?, 1, 'in_progress', ?, ?, ?, ?)`
      )
      .run(admin1Id, examMathId, stu1Id, now - 3600000, now - 2700000, JSON.stringify(zOrder), now - 3600000)
      .lastInsertRowid
  );
  const insAns = db.prepare(
    'INSERT INTO attempt_answers (admin_id, attempt_id, question_id, selected_key, is_flagged, updated_at) VALUES (?, ?, ?, ?, 0, ?)'
  );
  // Zainab gets 4/5 right (80%)
  mathQIds.forEach((qid, idx) => {
    const chosen = idx === 4 ? 'A' : mathQuestions[idx][2];
    insAns.run(admin1Id, att1Id, qid, chosen, now - 3000000);
  });
  finalizeAttempt(db, att1Id, admin1Id, { autoSubmitted: false, now: now - 2950000 });

  // Sample completed attempt for Daniel WITH 3 violations (flagged for admin review!)
  const dOrder = shuffleArray(mathQIds).map((qid) => ({
    question_id: qid,
    option_order: shuffleArray(['A', 'B', 'C', 'D']),
  }));
  const att2Id = Number(
    db
      .prepare(
        `INSERT INTO exam_attempts (admin_id, exam_id, student_id, attempt_number, status, started_at, expires_at,
                                    question_order_json, rules_acknowledged_at, flagged_for_review, review_status)
         VALUES (?, ?, ?, 1, 'in_progress', ?, ?, ?, ?, 1, 'pending')`
      )
      .run(admin1Id, examMathId, stu2Id, now - 7200000, now - 6300000, JSON.stringify(dOrder), now - 7200000)
      .lastInsertRowid
  );
  mathQIds.forEach((qid, idx) => {
    const chosen = idx < 3 ? mathQuestions[idx][2] : 'D';
    insAns.run(admin1Id, att2Id, qid, chosen, now - 6600000);
  });
  const insViol = db.prepare(
    'INSERT INTO violations (admin_id, attempt_id, student_id, exam_id, type, details, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  insViol.run(admin1Id, att2Id, stu2Id, examMathId, 'tab_switch', 'Browser tab became hidden during exam.', now - 7000000);
  insViol.run(admin1Id, att2Id, stu2Id, examMathId, 'window_blur', 'Examination window lost focus.', now - 6800000);
  insViol.run(admin1Id, att2Id, stu2Id, examMathId, 'tab_switch', 'Browser tab became hidden during exam (review threshold reached).', now - 6650000);
  finalizeAttempt(db, att2Id, admin1Id, { autoSubmitted: false, now: now - 6500000 });

  // --- Workspace 2 Subjects, Questions, Exam, Student (completely isolated!) ---
  const subCs = Number(
    db
      .prepare(
        'INSERT INTO subjects (admin_id, name, code, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(admin2Id, 'Computer Science', 'CSC201', 'Algorithms, data structures, and web security.', now, now)
      .lastInsertRowid
  );

  const csQuestions = [
    [
      'What is the average time complexity of searching for a key in a balanced hash table?',
      [
        { key: 'A', text: 'O(1)' },
        { key: 'B', text: 'O(log n)' },
        { key: 'C', text: 'O(n)' },
        { key: 'D', text: 'O(n log n)' },
      ],
      'A',
      2,
      'easy',
      'Hash tables provide constant-time O(1) lookup on average.',
    ],
    [
      'Which HTTP status code indicates that a user is authenticated but lacks permission for a resource?',
      [
        { key: 'A', text: '401 Unauthorized' },
        { key: 'B', text: '403 Forbidden' },
        { key: 'C', text: '404 Not Found' },
        { key: 'D', text: '409 Conflict' },
      ],
      'B',
      2,
      'medium',
      '403 Forbidden indicates valid identity without sufficient authorization.',
    ],
    [
      'Which SQL technique prevents SQL injection vulnerabilities?',
      [
        { key: 'A', text: 'Concatenating user input directly' },
        { key: 'B', text: 'Parameterized queries / prepared statements' },
        { key: 'C', text: 'Using uppercase SQL keywords' },
        { key: 'D', text: 'Disabling database indexes' },
      ],
      'B',
      2,
      'easy',
      'Prepared statements strictly separate SQL structure from user-supplied data.',
    ],
  ];

  const csQIds = csQuestions.map((q) =>
    Number(insertQ.run(admin2Id, subCs, q[0], JSON.stringify(q[1]), q[2], q[3], q[4], q[5], now, now).lastInsertRowid)
  );

  const examCsId = Number(
    db
      .prepare(
        `INSERT INTO exams (admin_id, subject_id, title, description, instructions, duration_minutes, pass_mark_percent,
                            randomize_questions, randomize_options, show_result_details, max_violations_before_flag, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 3, 'published', ?, ?)`
      )
      .run(
        admin2Id,
        subCs,
        'Systems & Security Diagnostic',
        'Assesses foundational knowledge in data structures, HTTP semantics, and secure coding.',
        'Complete all questions independently. Browser focus changes are logged for fair review.',
        12,
        60,
        now,
        now
      ).lastInsertRowid
  );
  csQIds.forEach((qid, i) => linkEQ.run(admin2Id, examCsId, qid, i));

  db.prepare(
    `INSERT INTO students (admin_id, full_name, email, student_code, password_hash, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(admin2Id, 'Tobi Adeyemi', 'tobi.adeyemi@crestwood.demo', 'CRW-2026-014', hashPassword('StudentPass123!'), now, now);

  console.log('Seed complete:');
  console.log('  Admin 1: ada.okafor@sontoflow.demo / AdminPass123! (Workspace: SF-MER101)');
  console.log('  Admin 2: chidi.eze@sontoflow.demo  / AdminPass123! (Workspace: SF-CRW202)');
  console.log('  Student 1 (SF-MER101): zainab.bello@student.demo / StudentPass123!');
  console.log('  Student 2 (SF-MER101): daniel.mensah@student.demo / StudentPass123!');
  console.log('  Student 3 (SF-CRW202): tobi.adeyemi@crestwood.demo / StudentPass123!');
}

if (require.main === module) {
  seed();
  closeDb();
}

module.exports = { seed };
