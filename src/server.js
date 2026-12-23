'use strict';

const path = require('node:path');
const express = require('express');
const { getDb } = require('./db');
const { router: authRouter } = require('./auth');
const adminRouter = require('./adminRoutes');
const studentRouter = require('./studentRoutes');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

function createApp() {
  // Ensure database schema & triggers are initialized on startup
  getDb();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'"
    );
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  // Health endpoint
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', app: 'SontoFlow', timestamp: Date.now() });
  });

  // API Routes
  app.use('/api', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/student', studentRouter);

  // Unknown API routes return JSON 404
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Static frontend assets
  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir, { extensions: ['html'] }));

  // SPA fallback
  app.get('/{*splat}', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  // Global error handler
  app.use((err, req, res, next) => {
    console.error('[SontoFlow Error]', err.message);
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request payload.' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Payload too large. Maximum size is 5 MB.' });
    }
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  return app;
}

if (require.main === module) {
  const app = createApp();
  app.listen(PORT, HOST, () => {
    console.log(`SontoFlow server running at http://localhost:${PORT}`);
  });
}

module.exports = { createApp };
