'use strict';

window.SF = window.SF || {};

(function (SF) {
  SF.state = {
    role: null,
    user: null,
    prefillWorkspace: '',
  };

  function getQueryParam(name) {
    return new URLSearchParams(window.location.search).get(name) || '';
  }

  SF.renderLanding = function renderLanding() {
    if (SF.student && SF.student.teardownExamMonitor) SF.student.teardownExamMonitor();
    const app = document.getElementById('app');
    app.innerHTML = `
      <header class="landing-nav">
        <div class="landing-nav-inner">
          <a class="brand" href="#/" data-nav="landing">
            <span class="brand-mark">S</span>
            <span class="brand-name">SontoFlow</span>
          </a>
          <nav class="landing-nav-links" aria-label="Primary">
            <a href="#capabilities">Capabilities</a>
            <a href="#workspaces">Workspaces</a>
            <a href="#monitoring">Fair Monitoring</a>
          </nav>
          <div class="landing-nav-actions">
            <button class="btn btn-ghost" data-go-auth="login:admin">Sign In</button>
            <button class="btn btn-primary" data-go-auth="register:admin">Create Admin Workspace</button>
          </div>
        </div>
      </header>

      <main>
        <section class="hero">
          <div>
            <div class="hero-eyebrow">Online Examination Platform</div>
            <h1>Run independent, secure exams with clarity and trust.</h1>
            <p class="hero-lead">
              SontoFlow gives every educator, department, and institution their own private examination workspace—complete with question banks, bulk uploads, randomised scripts, automatic marking, and fair browser monitoring.
            </p>
            <div class="hero-actions">
              <button class="btn btn-primary btn-lg" data-go-auth="register:admin">Create Administrator Account</button>
              <button class="btn btn-secondary btn-lg" data-go-auth="login:student">Student Sign In</button>
            </div>
            <div class="hero-meta">
              <span>${SF.icons.lock} Database-isolated workspaces</span>
              <span>${SF.icons.clock} Server-enforced timers</span>
              <span>${SF.icons.check} Instant objective marking</span>
            </div>
          </div>

          <div class="hero-media">
            <div class="hero-image-frame">
              <img src="/images/hero-exam.jpg" alt="Modern minimalist examination desk with laptop and fountain pen" />
            </div>
          </div>
        </section>

        <section class="landing-section" id="capabilities">
          <div class="section-head">
            <div class="kicker">Built for real assessments</div>
            <h2>Everything required to author, deliver, and grade examinations.</h2>
            <p>Designed without clutter so administrators work quickly and students stay focused on the questions in front of them.</p>
          </div>
          <div class="feature-grid">
            <article class="feature-card">
              <div class="feature-num">01</div>
              <h3>Strict Workspace Isolation</h3>
              <p>Every administrator operates inside a private workspace backed by database-level ownership checks and triggers. Records are never shared across accounts.</p>
            </article>
            <article class="feature-card">
              <div class="feature-num">02</div>
              <h3>Question Bank &amp; Bulk Upload</h3>
              <p>Organise multiple-choice questions by subject, difficulty, and marks. Create items manually or import dozens at once using CSV or JSON templates.</p>
            </article>
            <article class="feature-card">
              <div class="feature-num">03</div>
              <h3>Per-Student Randomisation</h3>
              <p>Shuffle both question sequences and answer option orders for every attempt while preserving each student's exact layout if their page refreshes.</p>
            </article>
            <article class="feature-card">
              <div class="feature-num">04</div>
              <h3>Resilient Timed Delivery</h3>
              <p>Countdown timers are enforced by the server, answers auto-save immediately on selection, and scripts submit automatically when time expires.</p>
            </article>
            <article class="feature-card">
              <div class="feature-num">05</div>
              <h3>Instant Automatic Marking</h3>
              <p>Objective questions are marked the moment a script is submitted, displaying scores, pass status, and optional answer explanations right away.</p>
            </article>
            <article class="feature-card" id="monitoring">
              <div class="feature-num">06</div>
              <h3>Fair Browser Monitoring</h3>
              <p>Tab switches and window focus changes trigger calm warnings and log timestamps. After three events, attempts are flagged for human review—never accused automatically.</p>
            </article>
          </div>
        </section>

        <section class="landing-section" id="workspaces">
          <div class="section-head">
            <div class="kicker">Two dedicated portals</div>
            <h2>A focused experience for administrators and students.</h2>
          </div>
          <div class="workspace-split">
            <div class="role-panel">
              <span class="badge badge-success" style="align-self:flex-start">For Administrators</span>
              <h3>Your own examination platform</h3>
              <p class="muted text-sm">Register once to receive a private workspace code and invite link. Share it with your students so they enrol strictly under your account.</p>
              <ul class="role-list">
                <li>${SF.icons.check} Manage subjects, question banks, and CSV/JSON imports</li>
                <li>${SF.icons.check} Configure durations, instructions, pass marks, and retakes</li>
                <li>${SF.icons.check} Inspect student scores, export CSV results, and review flagged attempts</li>
                <li>${SF.icons.check} Zero visibility into any other administrator's records</li>
              </ul>
              <div class="row-wrap" style="margin-top:6px">
                <button class="btn btn-primary" data-go-auth="register:admin">Create Admin Account</button>
                <button class="btn btn-secondary" data-go-auth="login:admin">Admin Sign In</button>
              </div>
            </div>

            <div class="role-panel">
              <span class="badge badge-info" style="align-self:flex-start">For Students</span>
              <h3>Calm, distraction-free exams</h3>
              <p class="muted text-sm">Register using your administrator's workspace code to access published assessments assigned to your course or institution.</p>
              <ul class="role-list">
                <li>${SF.icons.check} View available exams organised by subject</li>
                <li>${SF.icons.check} Read clear instructions and monitoring rules before starting</li>
                <li>${SF.icons.check} Flag questions to revisit with live auto-save progress</li>
                <li>${SF.icons.check} See immediate results and track examination history</li>
              </ul>
              <div class="row-wrap" style="margin-top:6px">
                <button class="btn btn-primary" data-go-auth="register:student">Register as Student</button>
                <button class="btn btn-secondary" data-go-auth="login:student">Student Sign In</button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer class="landing-footer">
        <div class="landing-footer-inner">
          <div class="row">
            <span class="brand-mark" style="width:26px;height:26px;font-size:15px">S</span>
            <span><strong>SontoFlow</strong> — Secure Multi-Workspace Online Examination Platform</span>
          </div>
          <span>Privacy-first, role-isolated assessments</span>
        </div>
      </footer>
    `;

    app.querySelectorAll('[data-go-auth]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [mode, role] = btn.dataset.goAuth.split(':');
        SF.renderAuth({ mode, role });
      });
    });
  };

  SF.renderAuth = function renderAuth({ mode = 'login', role = 'admin', workspaceCode = '' } = {}) {
    if (SF.student && SF.student.teardownExamMonitor) SF.student.teardownExamMonitor();
    const initialCode = (workspaceCode || SF.state.prefillWorkspace || '').toUpperCase();
    let curMode = mode;
    let curRole = role;
    let verifiedWs = null;
    let requireWsOnLogin = false;

    const app = document.getElementById('app');

    const draw = () => {
      const isAdmin = curRole === 'admin';
      const isReg = curMode === 'register';

      app.innerHTML = `
        <div class="auth-page">
          <header class="auth-topbar">
            <a class="brand" data-back-home>
              <span class="brand-mark">S</span>
              <span class="brand-name">SontoFlow</span>
            </a>
            <button class="btn btn-ghost btn-sm" data-back-home>${SF.icons.arrowLeft} Back to overview</button>
          </header>

          <main class="auth-container">
            <div class="auth-card">
              <h1>${isReg ? (isAdmin ? 'Create your workspace' : 'Student registration') : (isAdmin ? 'Administrator sign in' : 'Student sign in')}</h1>
              <p class="auth-subtitle">
                ${isReg
                  ? (isAdmin
                      ? 'Set up a private, independent examination workspace under your account.'
                      : 'Enrol into your administrator’s examination workspace using their code.')
                  : (isAdmin
                      ? 'Access your private subjects, question bank, students, and results.'
                      : 'Access your assigned examinations and view your score history.')}
              </p>

              <div class="segmented" role="tablist" aria-label="Account role">
                <button type="button" role="tab" aria-selected="${isAdmin}" class="${isAdmin ? 'active' : ''}" data-role="admin">Administrator</button>
                <button type="button" role="tab" aria-selected="${!isAdmin}" class="${!isAdmin ? 'active' : ''}" data-role="student">Student</button>
              </div>

              <div class="auth-tabs">
                <button type="button" class="${!isReg ? 'active' : ''}" data-mode="login">Sign In</button>
                <button type="button" class="${isReg ? 'active' : ''}" data-mode="register">Create Account</button>
              </div>

              <form id="auth-form" class="form-grid" novalidate>
                <div id="auth-error" class="form-error hidden"></div>

                ${isReg ? `
                  <div class="field">
                    <label for="auth-name">Full Name</label>
                    <input id="auth-name" class="input" name="full_name" type="text" required placeholder="${isAdmin ? 'e.g. Dr. Ada Okafor' : 'e.g. Zainab Bello'}" autocomplete="name" />
                  </div>
                ` : ''}

                ${isReg && isAdmin ? `
                  <div class="field">
                    <label for="auth-ws-name">Institution / Workspace Name <span class="muted">(optional)</span></label>
                    <input id="auth-ws-name" class="input" name="workspace_name" type="text" placeholder="e.g. Meridian Science Academy" />
                  </div>
                ` : ''}

                ${(!isAdmin && (isReg || requireWsOnLogin || initialCode)) ? `
                  <div class="field">
                    <label for="auth-ws-code">Workspace Code ${isReg ? '' : '<span class="muted">(optional unless shared email)</span>'}</label>
                    <input id="auth-ws-code" class="input mono" name="workspace_code" type="text" value="${SF.esc(initialCode)}" placeholder="SF-XXXXXX" style="text-transform:uppercase;letter-spacing:0.06em" ${isReg ? 'required' : ''} />
                    <div id="ws-verify-msg" class="text-xs muted"></div>
                  </div>
                ` : ''}

                ${isReg && !isAdmin ? `
                  <div class="field">
                    <label for="auth-stu-code">Student / Registration ID <span class="muted">(optional)</span></label>
                    <input id="auth-stu-code" class="input mono" name="student_code" type="text" placeholder="e.g. 2026/001" />
                  </div>
                ` : ''}

                <div class="field">
                  <label for="auth-email">${isAdmin ? 'Administrator Email Address' : 'Email Address'}</label>
                  <input id="auth-email" class="input" name="email" type="email" required placeholder="you@institution.edu" autocomplete="email" />
                </div>

                <div class="field">
                  <label for="auth-password">Password</label>
                  <input id="auth-password" class="input" name="password" type="password" required placeholder="${isReg ? (isAdmin ? 'At least 8 characters' : 'At least 6 characters') : 'Enter your password'}" autocomplete="${isReg ? 'new-password' : 'current-password'}" />
                </div>

                <button type="submit" id="auth-submit" class="btn btn-primary btn-lg btn-block" style="margin-top:4px">
                  ${isReg ? (isAdmin ? 'Create Private Workspace' : 'Complete Registration') : 'Sign In'}
                </button>
              </form>

              ${!isReg ? `
                <details class="demo-box">
                  <summary>Explore sample workspaces (optional)</summary>
                  <div class="demo-grid">
                    ${isAdmin ? `
                      <div class="demo-item">
                        <div>
                          <strong>Dr. Ada Okafor</strong><br />
                          <span class="mono">ada.okafor@sontoflow.demo</span>
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm" data-fill="ada.okafor@sontoflow.demo|AdminPass123!|">Fill</button>
                      </div>
                      <div class="demo-item">
                        <div>
                          <strong>Prof. Chidi Eze</strong> (isolated workspace)<br />
                          <span class="mono">chidi.eze@sontoflow.demo</span>
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm" data-fill="chidi.eze@sontoflow.demo|AdminPass123!|">Fill</button>
                      </div>
                    ` : `
                      <div class="demo-item">
                        <div>
                          <strong>Zainab Bello</strong> (SF-MER101)<br />
                          <span class="mono">zainab.bello@student.demo</span>
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm" data-fill="zainab.bello@student.demo|StudentPass123!|SF-MER101">Fill</button>
                      </div>
                      <div class="demo-item">
                        <div>
                          <strong>Tobi Adeyemi</strong> (SF-CRW202)<br />
                          <span class="mono">tobi.adeyemi@crestwood.demo</span>
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm" data-fill="tobi.adeyemi@crestwood.demo|StudentPass123!|SF-CRW202">Fill</button>
                      </div>
                    `}
                  </div>
                </details>
              ` : ''}
            </div>
          </main>
        </div>
      `;

      app.querySelectorAll('[data-back-home]').forEach((el) => el.addEventListener('click', (e) => {
        e.preventDefault();
        SF.renderLanding();
      }));
      app.querySelectorAll('[data-role]').forEach((btn) => btn.addEventListener('click', () => {
        curRole = btn.dataset.role;
        requireWsOnLogin = false;
        draw();
      }));
      app.querySelectorAll('[data-mode]').forEach((btn) => btn.addEventListener('click', () => {
        curMode = btn.dataset.mode;
        requireWsOnLogin = false;
        draw();
      }));

      // Demo quick-fill buttons
      app.querySelectorAll('[data-fill]').forEach((btn) => btn.addEventListener('click', () => {
        const [em, pw, code] = btn.dataset.fill.split('|');
        const emailEl = document.getElementById('auth-email');
        const pwEl = document.getElementById('auth-password');
        const codeEl = document.getElementById('auth-ws-code');
        if (emailEl) emailEl.value = em;
        if (pwEl) pwEl.value = pw;
        if (codeEl && code) codeEl.value = code;
      }));

      // Live verify workspace code for students
      const wsInput = document.getElementById('auth-ws-code');
      const wsMsg = document.getElementById('ws-verify-msg');
      let wsTimer = null;
      const checkWorkspace = async (code) => {
        const trimmed = String(code || '').trim().toUpperCase();
        if (!trimmed || trimmed.length < 5) {
          wsMsg.textContent = '';
          verifiedWs = null;
          return;
        }
        try {
          const data = await SF.api(`/api/workspaces/${encodeURIComponent(trimmed)}`);
          verifiedWs = data.workspace;
          wsMsg.innerHTML = `<span style="color:var(--accent);font-weight:600">Workspace found:</span> ${SF.esc(data.workspace.workspace_name)} (${SF.esc(data.workspace.admin_name)})`;
        } catch {
          verifiedWs = null;
          wsMsg.innerHTML = `<span style="color:var(--danger)">Workspace code not found. Double-check with your administrator.</span>`;
        }
      };
      if (wsInput && wsMsg) {
        if (wsInput.value) checkWorkspace(wsInput.value);
        wsInput.addEventListener('input', () => {
          clearTimeout(wsTimer);
          wsTimer = setTimeout(() => checkWorkspace(wsInput.value), 350);
        });
      }

      // Form submission
      const form = document.getElementById('auth-form');
      const errBox = document.getElementById('auth-error');
      const submitBtn = document.getElementById('auth-submit');

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errBox.classList.add('hidden');
        submitBtn.disabled = true;
        const originalText = submitBtn.textContent;
        submitBtn.textContent = isReg ? 'Creating account…' : 'Signing in…';

        const fd = new FormData(form);
        const payload = Object.fromEntries(fd.entries());
        const endpoint = `/api/auth/${curRole}/${curMode}`;

        try {
          const data = await SF.api(endpoint, { method: 'POST', body: payload });
          SF.state.role = data.role;
          SF.state.user = data.user;
          SF.state.prefillWorkspace = '';
          if (window.location.search.includes('workspace=')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
          SF.toast(isReg ? 'Account created successfully.' : `Welcome back, ${data.user.full_name}.`, 'success');
          if (data.role === 'admin') {
            SF.admin.mount('overview');
          } else {
            SF.student.mount('dashboard');
          }
        } catch (err) {
          if (err.data?.require_workspace_code) {
            requireWsOnLogin = true;
            draw();
            const newErr = document.getElementById('auth-error');
            newErr.textContent = err.message;
            newErr.classList.remove('hidden');
            return;
          }
          errBox.textContent = err.message || 'Authentication failed. Please try again.';
          errBox.classList.remove('hidden');
          submitBtn.disabled = false;
          submitBtn.textContent = originalText;
        }
      });
    };

    draw();
  };

  SF.logout = async function logout() {
    if (SF.student && SF.student.teardownExamMonitor) SF.student.teardownExamMonitor();
    try {
      await SF.api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    SF.state.role = null;
    SF.state.user = null;
    SF.toast('You have been signed out.');
    SF.renderLanding();
  };

  async function bootstrap() {
    const inviteCode = getQueryParam('workspace');
    if (inviteCode) {
      SF.state.prefillWorkspace = inviteCode.toUpperCase();
    }

    try {
      const me = await SF.api('/api/auth/me');
      if (me.authenticated) {
        SF.state.role = me.role;
        SF.state.user = me.user;
        if (me.role === 'admin') {
          SF.admin.mount('overview');
        } else {
          SF.student.mount('dashboard');
        }
        return;
      }
    } catch {
      // fall through to landing/auth
    }

    if (inviteCode) {
      SF.renderAuth({ mode: 'register', role: 'student', workspaceCode: inviteCode });
    } else {
      SF.renderLanding();
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})(window.SF);
