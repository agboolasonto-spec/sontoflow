'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = process.env.SONTOFLOW_DB_PATH || path.join(DATA_DIR, 'sontoflow.sqlite');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

let dbInstance = null;

function getDb() {
  if (dbInstance) return dbInstance;
  ensureDir(path.dirname(DB_PATH));
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  initSchema(db);
  dbInstance = db;
  return db;
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      workspace_name TEXT NOT NULL,
      workspace_code TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      student_code TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
      UNIQUE (admin_id, email)
    );
    CREATE INDEX IF NOT EXISTS idx_students_admin ON students(admin_id);
    CREATE INDEX IF NOT EXISTS idx_students_email ON students(email);

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'student')),
      user_id INTEGER NOT NULL,
      admin_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
      UNIQUE (admin_id, name)
    );
    CREATE INDEX IF NOT EXISTS idx_subjects_admin ON subjects(admin_id);

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      prompt TEXT NOT NULL,
      options_json TEXT NOT NULL,
      correct_key TEXT NOT NULL,
      marks REAL NOT NULL DEFAULT 1,
      difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
      explanation TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_questions_admin_subject ON questions(admin_id, subject_id);

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 1 AND duration_minutes <= 600),
      pass_mark_percent REAL NOT NULL DEFAULT 50 CHECK (pass_mark_percent >= 0 AND pass_mark_percent <= 100),
      randomize_questions INTEGER NOT NULL DEFAULT 1,
      randomize_options INTEGER NOT NULL DEFAULT 1,
      show_result_details INTEGER NOT NULL DEFAULT 1,
      max_violations_before_flag INTEGER NOT NULL DEFAULT 3,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_exams_admin_subject ON exams(admin_id, subject_id);
    CREATE INDEX IF NOT EXISTS idx_exams_admin_status ON exams(admin_id, status);

    CREATE TABLE IF NOT EXISTS exam_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      exam_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
      UNIQUE (exam_id, question_id)
    );
    CREATE INDEX IF NOT EXISTS idx_exam_questions_admin_exam ON exam_questions(admin_id, exam_id);

    CREATE TABLE IF NOT EXISTS exam_retakes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      exam_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      extra_attempts INTEGER NOT NULL DEFAULT 1 CHECK (extra_attempts >= 0),
      note TEXT NOT NULL DEFAULT '',
      granted_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      UNIQUE (exam_id, student_id)
    );
    CREATE INDEX IF NOT EXISTS idx_exam_retakes_admin ON exam_retakes(admin_id, exam_id, student_id);

    CREATE TABLE IF NOT EXISTS exam_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      exam_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'auto_submitted')),
      started_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      submitted_at INTEGER,
      question_order_json TEXT NOT NULL,
      total_marks REAL NOT NULL DEFAULT 0,
      score_marks REAL NOT NULL DEFAULT 0,
      score_percent REAL NOT NULL DEFAULT 0,
      passed INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      answered_count INTEGER NOT NULL DEFAULT 0,
      total_questions INTEGER NOT NULL DEFAULT 0,
      violation_count INTEGER NOT NULL DEFAULT 0,
      flagged_for_review INTEGER NOT NULL DEFAULT 0,
      review_status TEXT NOT NULL DEFAULT 'none' CHECK (review_status IN ('none', 'pending', 'cleared', 'reviewed')),
      review_note TEXT NOT NULL DEFAULT '',
      reviewed_at INTEGER,
      rules_acknowledged_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      UNIQUE (exam_id, student_id, attempt_number)
    );
    CREATE INDEX IF NOT EXISTS idx_attempts_admin_exam ON exam_attempts(admin_id, exam_id);
    CREATE INDEX IF NOT EXISTS idx_attempts_admin_student ON exam_attempts(admin_id, student_id);
    CREATE INDEX IF NOT EXISTS idx_attempts_admin_flagged ON exam_attempts(admin_id, flagged_for_review);

    CREATE TABLE IF NOT EXISTS attempt_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      attempt_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      selected_key TEXT,
      is_flagged INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
      FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
      UNIQUE (attempt_id, question_id)
    );
    CREATE INDEX IF NOT EXISTS idx_attempt_answers_attempt ON attempt_answers(admin_id, attempt_id);

    CREATE TABLE IF NOT EXISTS violations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      attempt_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      exam_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('tab_switch', 'window_blur', 'page_leave', 'fullscreen_exit')),
      details TEXT NOT NULL DEFAULT '',
      occurred_at INTEGER NOT NULL,
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE,
      FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_violations_admin_attempt ON violations(admin_id, attempt_id);
    CREATE INDEX IF NOT EXISTS idx_violations_admin_student ON violations(admin_id, student_id);

    -- Database-level multi-tenant isolation triggers
    -- Guarantee that no row can ever reference a record belonging to another administrator.

    CREATE TRIGGER IF NOT EXISTS trg_questions_tenant_ins
    BEFORE INSERT ON questions
    WHEN (SELECT admin_id FROM subjects WHERE id = NEW.subject_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: subject does not belong to admin');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_questions_tenant_upd
    BEFORE UPDATE ON questions
    WHEN (SELECT admin_id FROM subjects WHERE id = NEW.subject_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: subject does not belong to admin');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_exams_tenant_ins
    BEFORE INSERT ON exams
    WHEN (SELECT admin_id FROM subjects WHERE id = NEW.subject_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: subject does not belong to admin');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_exams_tenant_upd
    BEFORE UPDATE ON exams
    WHEN (SELECT admin_id FROM subjects WHERE id = NEW.subject_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: subject does not belong to admin');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_exam_questions_tenant_ins
    BEFORE INSERT ON exam_questions
    WHEN (SELECT admin_id FROM exams WHERE id = NEW.exam_id) != NEW.admin_id
      OR (SELECT admin_id FROM questions WHERE id = NEW.question_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: exam or question does not belong to admin');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_exam_questions_tenant_upd
    BEFORE UPDATE ON exam_questions
    WHEN (SELECT admin_id FROM exams WHERE id = NEW.exam_id) != NEW.admin_id
      OR (SELECT admin_id FROM questions WHERE id = NEW.question_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: exam or question does not belong to admin');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_exam_retakes_tenant_ins
    BEFORE INSERT ON exam_retakes
    WHEN (SELECT admin_id FROM exams WHERE id = NEW.exam_id) != NEW.admin_id
      OR (SELECT admin_id FROM students WHERE id = NEW.student_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: exam or student does not belong to admin');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_exam_attempts_tenant_ins
    BEFORE INSERT ON exam_attempts
    WHEN (SELECT admin_id FROM exams WHERE id = NEW.exam_id) != NEW.admin_id
      OR (SELECT admin_id FROM students WHERE id = NEW.student_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: exam or student does not belong to admin');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_attempt_answers_tenant_ins
    BEFORE INSERT ON attempt_answers
    WHEN (SELECT admin_id FROM exam_attempts WHERE id = NEW.attempt_id) != NEW.admin_id
      OR (SELECT admin_id FROM questions WHERE id = NEW.question_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: attempt or question does not belong to admin');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_violations_tenant_ins
    BEFORE INSERT ON violations
    WHEN (SELECT admin_id FROM exam_attempts WHERE id = NEW.attempt_id) != NEW.admin_id
      OR (SELECT admin_id FROM students WHERE id = NEW.student_id) != NEW.admin_id
      OR (SELECT admin_id FROM exams WHERE id = NEW.exam_id) != NEW.admin_id
    BEGIN
      SELECT RAISE(ABORT, 'Cross-tenant violation: violation reference mismatch');
    END;
  `);
}

function assertTenantId(adminId) {
  const id = Number(adminId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Tenant admin_id is required for workspace-scoped query');
  }
  return id;
}

module.exports = {
  DB_PATH,
  getDb,
  closeDb,
  assertTenantId,
};
