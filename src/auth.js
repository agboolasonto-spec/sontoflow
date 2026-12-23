'use strict';

const express = require('express');
const { getDb } = require('./db');
const {
  SESSION_TTL_MS,
  hashPassword,
  verifyPassword,
  generateSessionToken,
  hashToken,
  generateWorkspaceCode,
  setSessionCookie,
  clearSessionCookie,
  extractToken,
  normalizeEmail,
  isValidEmail,
  cleanText,
} = require('./security');

function createUniqueWorkspaceCode(db) {
  const check = db.prepare('SELECT id FROM admins WHERE workspace_code = ?');
  for (let i = 0; i < 20; i++) {
    const code = generateWorkspaceCode();
    if (!check.get(code)) return code;
  }
  throw new Error('Could not generate unique workspace code');
}

function createSession(req, res, { role, userId, adminId }) {
  const db = getDb();
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  // Opportunistic cleanup of expired sessions
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare(
    'INSERT INTO sessions (token_hash, role, user_id, admin_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(tokenHash, role, userId, adminId, expiresAt, now);

  setSessionCookie(req, res, token);
  return { token, expiresAt };
}

function destroySession(req, res) {
  const token = extractToken(req);
  if (token) {
    const db = getDb();
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }
  clearSessionCookie(req, res);
}

function getSessionAuth(req) {
  const token = extractToken(req);
  if (!token) return null;
  const db = getDb();
  const now = Date.now();
  const session = db
    .prepare('SELECT id, role, user_id, admin_id, expires_at FROM sessions WHERE token_hash = ?')
    .get(hashToken(token));

  if (!session) return null;
  if (session.expires_at < now) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
    return null;
  }

  if (session.role === 'admin') {
    const admin = db
      .prepare('SELECT id, full_name, email, workspace_name, workspace_code, created_at FROM admins WHERE id = ?')
      .get(session.user_id);
    if (!admin || admin.id !== session.admin_id) return null;
    return {
      sessionId: session.id,
      role: 'admin',
      userId: admin.id,
      adminId: admin.id,
      user: admin,
    };
  }

  if (session.role === 'student') {
    const student = db
      .prepare(
        `SELECT s.id, s.admin_id, s.full_name, s.email, s.student_code, s.is_active, s.created_at,
                a.workspace_name, a.workspace_code, a.full_name AS admin_name
           FROM students s
           JOIN admins a ON a.id = s.admin_id
          WHERE s.id = ? AND s.admin_id = ?`
      )
      .get(session.user_id, session.admin_id);
    if (!student || !student.is_active) return null;
    return {
      sessionId: session.id,
      role: 'student',
      userId: student.id,
      adminId: student.admin_id,
      user: student,
    };
  }

  return null;
}

function requireAuth(req, res, next) {
  const auth = getSessionAuth(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  req.auth = auth;
  next();
}

function requireAdmin(req, res, next) {
  const auth = getSessionAuth(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  if (auth.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  req.auth = auth;
  next();
}

function requireStudent(req, res, next) {
  const auth = getSessionAuth(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  if (auth.role !== 'student') {
    return res.status(403).json({ error: 'Student access required.' });
  }
  req.auth = auth;
  next();
}

const router = express.Router();

// Public: verify a workspace code for student registration invite links
router.get('/workspaces/:code', (req, res) => {
  const code = cleanText(req.params.code, 32).toUpperCase();
  if (!code) return res.status(400).json({ error: 'Workspace code is required.' });
  const db = getDb();
  const ws = db
    .prepare('SELECT workspace_name, workspace_code, full_name AS admin_name FROM admins WHERE workspace_code = ?')
    .get(code);
  if (!ws) {
    return res.status(404).json({ error: 'Workspace not found. Check the code with your administrator.' });
  }
  res.json({ workspace: ws });
});

// Get current session user
router.get('/auth/me', (req, res) => {
  const auth = getSessionAuth(req);
  if (!auth) return res.json({ authenticated: false, user: null, role: null });
  res.json({ authenticated: true, role: auth.role, user: auth.user });
});

// Logout
router.post('/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

// Admin registration (creates independent private workspace)
router.post('/auth/admin/register', (req, res) => {
  const fullName = cleanText(req.body?.full_name, 120);
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const workspaceName = cleanText(req.body?.workspace_name, 140) || `${fullName}'s Workspace`;

  if (fullName.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid administrator email address.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM admins WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'An administrator account with this email already exists.' });
  }

  const workspaceCode = createUniqueWorkspaceCode(db);
  const now = Date.now();
  const passwordHash = hashPassword(password);

  const info = db
    .prepare(
      `INSERT INTO admins (full_name, email, password_hash, workspace_name, workspace_code, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(fullName, email, passwordHash, workspaceName, workspaceCode, now, now);

  const adminId = Number(info.lastInsertRowid);
  const admin = db
    .prepare('SELECT id, full_name, email, workspace_name, workspace_code, created_at FROM admins WHERE id = ?')
    .get(adminId);

  createSession(req, res, { role: 'admin', userId: adminId, adminId });
  res.status(201).json({ role: 'admin', user: admin });
});

// Admin login
router.post('/auth/admin/login', (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const db = getDb();
  const admin = db
    .prepare(
      'SELECT id, full_name, email, password_hash, workspace_name, workspace_code, created_at FROM admins WHERE email = ?'
    )
    .get(email);

  if (!admin || !verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  createSession(req, res, { role: 'admin', userId: admin.id, adminId: admin.id });
  const { password_hash: _, ...safeAdmin } = admin;
  res.json({ role: 'admin', user: safeAdmin });
});

// Student registration (bound to an administrator's workspace code)
router.post('/auth/student/register', (req, res) => {
  const fullName = cleanText(req.body?.full_name, 120);
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const studentCode = cleanText(req.body?.student_code, 60);
  const workspaceCode = cleanText(req.body?.workspace_code, 32).toUpperCase();

  if (fullName.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }
  if (!workspaceCode) {
    return res.status(400).json({ error: 'A workspace code from your administrator is required to register.' });
  }

  const db = getDb();
  const admin = db
    .prepare('SELECT id, workspace_name, workspace_code, full_name FROM admins WHERE workspace_code = ?')
    .get(workspaceCode);

  if (!admin) {
    return res.status(404).json({ error: 'Workspace code not found. Please confirm the code with your administrator.' });
  }

  const existing = db
    .prepare('SELECT id FROM students WHERE admin_id = ? AND email = ?')
    .get(admin.id, email);
  if (existing) {
    return res.status(409).json({ error: 'A student account with this email already exists in this workspace.' });
  }

  const now = Date.now();
  const passwordHash = hashPassword(password);
  const info = db
    .prepare(
      `INSERT INTO students (admin_id, full_name, email, student_code, password_hash, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(admin.id, fullName, email, studentCode, passwordHash, now, now);

  const studentId = Number(info.lastInsertRowid);
  const student = db
    .prepare(
      `SELECT s.id, s.admin_id, s.full_name, s.email, s.student_code, s.is_active, s.created_at,
              a.workspace_name, a.workspace_code, a.full_name AS admin_name
         FROM students s JOIN admins a ON a.id = s.admin_id
        WHERE s.id = ? AND s.admin_id = ?`
    )
    .get(studentId, admin.id);

  createSession(req, res, { role: 'student', userId: studentId, adminId: admin.id });
  res.status(201).json({ role: 'student', user: student });
});

// Student login
router.post('/auth/student/login', (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const workspaceCode = cleanText(req.body?.workspace_code, 32).toUpperCase();

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const db = getDb();
  let candidates;
  if (workspaceCode) {
    candidates = db
      .prepare(
        `SELECT s.id, s.admin_id, s.full_name, s.email, s.student_code, s.password_hash, s.is_active, s.created_at,
                a.workspace_name, a.workspace_code, a.full_name AS admin_name
           FROM students s JOIN admins a ON a.id = s.admin_id
          WHERE s.email = ? AND a.workspace_code = ?`
      )
      .all(email, workspaceCode);
  } else {
    candidates = db
      .prepare(
        `SELECT s.id, s.admin_id, s.full_name, s.email, s.student_code, s.password_hash, s.is_active, s.created_at,
                a.workspace_name, a.workspace_code, a.full_name AS admin_name
           FROM students s JOIN admins a ON a.id = s.admin_id
          WHERE s.email = ?`
      )
      .all(email);
  }

  if (candidates.length === 0) {
    return res.status(401).json({ error: 'Invalid email, workspace code, or password.' });
  }

  if (candidates.length > 1 && !workspaceCode) {
    return res.status(409).json({
      error: 'Your email is registered in multiple workspaces. Please enter your Workspace Code to sign in.',
      require_workspace_code: true,
    });
  }

  const student = candidates[0];
  if (!verifyPassword(password, student.password_hash)) {
    return res.status(401).json({ error: 'Invalid email, workspace code, or password.' });
  }
  if (!student.is_active) {
    return res.status(403).json({ error: 'Your student account has been deactivated. Contact your administrator.' });
  }

  createSession(req, res, { role: 'student', userId: student.id, adminId: student.admin_id });
  const { password_hash: _, ...safeStudent } = student;
  res.json({ role: 'student', user: safeStudent });
});

module.exports = {
  router,
  requireAuth,
  requireAdmin,
  requireStudent,
  createUniqueWorkspaceCode,
  destroySession,
};
