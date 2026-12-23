'use strict';

window.SF = window.SF || {};

(function (SF) {
  const student = {};
  let currentTab = 'dashboard';

  // Active exam hall state & monitoring cleanup
  let timerInterval = null;
  let monitorCleanup = null;
  let keyCleanup = null;
  let activeAttemptId = null;

  student.teardownExamMonitor = function teardownExamMonitor() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    if (monitorCleanup) {
      monitorCleanup();
      monitorCleanup = null;
    }
    if (keyCleanup) {
      keyCleanup();
      keyCleanup = null;
    }
    activeAttemptId = null;
  };

  function renderShell(title, contentHtml) {
    student.teardownExamMonitor();
    const user = SF.state.user || {};
    const app = document.getElementById('app');

    const navItems = [
      { id: 'dashboard', label: 'Available Exams', icon: SF.icons.grid },
      { id: 'history', label: 'Exam History', icon: SF.icons.history },
      { id: 'settings', label: 'Account Settings', icon: SF.icons.settings },
    ];

    app.innerHTML = `
      <div class="app-shell">
        <div class="sidebar-backdrop" id="sidebar-backdrop"></div>
        <aside class="sidebar" id="sidebar" aria-label="Student navigation">
          <div class="sidebar-top">
            <a class="brand" data-stu-nav="dashboard">
              <span class="brand-mark">S</span>
              <span class="brand-name">SontoFlow</span>
            </a>
            <div class="workspace-chip">
              <div class="workspace-chip-name">${SF.esc(user.workspace_name || 'Examination Workspace')}</div>
              <div class="workspace-chip-sub">
                <span>${SF.esc(user.admin_name || '')}</span>
                <span class="mono">${SF.esc(user.workspace_code || '')}</span>
              </div>
            </div>
          </div>

          <nav class="sidebar-nav">
            <div class="nav-section-label">Student Portal</div>
            ${navItems
              .map(
                (item) => `
              <button type="button" class="nav-item ${currentTab === item.id ? 'active' : ''}" data-stu-nav="${item.id}">
                <span class="nav-item-left">${item.icon}<span>${SF.esc(item.label)}</span></span>
              </button>
            `
              )
              .join('')}
          </nav>

          <div class="sidebar-bottom">
            <div class="user-mini">
              <div class="avatar">${SF.esc(SF.initials(user.full_name))}</div>
              <div class="user-mini-meta">
                <div class="user-mini-name">${SF.esc(user.full_name)}</div>
                <div class="user-mini-email">${SF.esc(user.student_code || user.email)}</div>
              </div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm btn-block" id="btn-logout">
              ${SF.icons.logout} Sign Out
            </button>
          </div>
        </aside>

        <div class="main-area">
          <header class="topbar">
            <div class="topbar-left">
              <button type="button" class="icon-btn mobile-menu-btn" id="btn-mobile-menu" aria-label="Open menu">
                ${SF.icons.menu}
              </button>
              <h1 class="page-title">${SF.esc(title)}</h1>
            </div>
          </header>

          <main class="page-content" id="stu-content">${contentHtml}</main>
        </div>
      </div>
    `;

    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const closeMenu = () => {
      sidebar.classList.remove('open');
      backdrop.classList.remove('open');
    };
    document.getElementById('btn-mobile-menu')?.addEventListener('click', () => {
      sidebar.classList.add('open');
      backdrop.classList.add('open');
    });
    backdrop?.addEventListener('click', closeMenu);
    document.getElementById('btn-logout')?.addEventListener('click', () => SF.logout());
    app.querySelectorAll('[data-stu-nav]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        closeMenu();
        student.mount(el.dataset.stuNav);
      });
    });
  }

  student.mount = function mount(tab = 'dashboard') {
    currentTab = tab;
    switch (tab) {
      case 'dashboard': return loadDashboard();
      case 'history': return loadHistory();
      case 'settings': return loadSettings();
      default: return loadDashboard();
    }
  };

  // ==================== DASHBOARD & AVAILABLE EXAMS ====================
  async function loadDashboard() {
    renderShell('Available Examinations', '<div class="muted">Loading your examinations…</div>');
    try {
      const data = await SF.api('/api/student/dashboard');
      const s = data.stats;
      const exams = data.exams || [];

      // Group subjects for filter bar
      const subjectNames = [...new Set(exams.map((e) => e.subject_name))].sort();
      let selectedSubject = '';

      const renderExams = () => {
        const filtered = selectedSubject ? exams.filter((e) => e.subject_name === selectedSubject) : exams;
        const grid = document.getElementById('stu-exams-grid');
        if (!grid) return;

        if (filtered.length === 0) {
          grid.innerHTML = `
            <div class="card">
              <div class="empty-state">
                <div class="empty-icon">${SF.icons.fileText}</div>
                <h4>No examinations available right now</h4>
                <p>When your administrator (${SF.esc(data.workspace.admin_name)}) publishes an examination, it will appear here immediately.</p>
              </div>
            </div>
          `;
          return;
        }

        // Group by subject visually
        const grouped = new Map();
        filtered.forEach((ex) => {
          if (!grouped.has(ex.subject_name)) grouped.set(ex.subject_name, []);
          grouped.get(ex.subject_name).push(ex);
        });

        grid.innerHTML = `<div class="stack-lg">${[...grouped.entries()].map(([subName, items]) => `
          <section class="stack-sm">
            <h2 style="font-size:15px;font-weight:700;color:var(--ink-2);text-transform:uppercase;letter-spacing:0.05em">${SF.esc(subName)}</h2>
            <div class="cards-grid">
              ${items.map((ex) => {
                let badge = '<span class="badge badge-info">Available</span>';
                let actionBtn = `<button class="btn btn-primary btn-sm" data-brief-exam="${ex.id}">View Instructions</button>`;

                if (ex.in_progress_attempt_id) {
                  badge = '<span class="badge badge-warn">In Progress</span>';
                  actionBtn = `<button class="btn btn-primary btn-sm" data-resume-att="${ex.in_progress_attempt_id}">Resume Exam</button>`;
                } else if (ex.retake_authorised) {
                  badge = '<span class="badge badge-success">Retake Authorised</span>';
                  actionBtn = `<button class="btn btn-primary btn-sm" data-brief-exam="${ex.id}">Start Retake</button>`;
                } else if (!ex.can_start && ex.latest_attempt) {
                  badge = ex.latest_attempt.passed
                    ? `<span class="badge badge-success">Completed · ${ex.latest_attempt.score_percent}%</span>`
                    : `<span class="badge badge-neutral">Completed · ${ex.latest_attempt.score_percent}%</span>`;
                  actionBtn = `<button class="btn btn-secondary btn-sm" data-view-res="${ex.latest_attempt.id}">View Score</button>`;
                }

                return `
                  <article class="entity-card">
                    <div class="entity-card-top">
                      <div>
                        <div style="margin-bottom:6px">${badge}</div>
                        <h3 class="entity-card-title">${SF.esc(ex.title)}</h3>
                      </div>
                    </div>
                    <p class="entity-card-desc">${SF.esc(ex.description || 'Complete all objective questions within the allocated time.')}</p>
                    <div class="entity-meta-row">
                      <span>${SF.icons.clock} ${ex.duration_minutes} min</span>
                      <span>${SF.icons.help} ${ex.question_count} question${ex.question_count === 1 ? '' : 's'}</span>
                      <span>Pass ${ex.pass_mark_percent}%</span>
                    </div>
                    <div class="entity-card-footer">
                      <span class="text-xs muted">${ex.total_marks} mark${ex.total_marks === 1 ? '' : 's'} total</span>
                      ${actionBtn}
                    </div>
                  </article>
                `;
              }).join('')}
            </div>
          </section>
        `).join('')}</div>`;

        grid.querySelectorAll('[data-brief-exam]').forEach((b) => b.addEventListener('click', () => openPreExamBrief(Number(b.dataset.briefExam))));
        grid.querySelectorAll('[data-resume-att]').forEach((b) => b.addEventListener('click', () => openExamHall(Number(b.dataset.resumeAtt))));
        grid.querySelectorAll('[data-view-res]').forEach((b) => b.addEventListener('click', () => openResultView(Number(b.dataset.viewRes))));
      };

      document.getElementById('stu-content').innerHTML = `
        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-label">Available Now</div>
            <div class="stat-value">${s.available_exams}</div>
            <div class="stat-sub">Ready to begin or resume</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Completed</div>
            <div class="stat-value">${s.completed_exams}</div>
            <div class="stat-sub">Submitted scripts</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Average Score</div>
            <div class="stat-value">${s.completed_exams ? `${s.avg_score}%` : '—'}</div>
            <div class="stat-sub">Across all attempts</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Highest Score</div>
            <div class="stat-value">${s.completed_exams ? `${s.highest_score}%` : '—'}</div>
            <div class="stat-sub">Personal best</div>
          </div>
        </div>

        ${subjectNames.length > 1 ? `
          <div class="toolbar">
            <div class="toolbar-group">
              <label for="stu-sub-filter" class="text-sm fw-600 muted">Filter by subject:</label>
              <select id="stu-sub-filter" class="select" style="width:auto;min-width:190px">
                <option value="">All subjects</option>
                ${subjectNames.map((n) => `<option value="${SF.esc(n)}">${SF.esc(n)}</option>`).join('')}
              </select>
            </div>
          </div>
        ` : ''}

        <div id="stu-exams-grid"></div>
      `;

      document.getElementById('stu-sub-filter')?.addEventListener('change', (e) => {
        selectedSubject = e.target.value;
        renderExams();
      });

      renderExams();
    } catch (err) {
      SF.toast(err.message, 'error');
    }
  }

  // ==================== PRE-EXAM BRIEFING ====================
  async function openPreExamBrief(examId) {
    renderShell('Examination Instructions', '<div class="muted">Loading briefing…</div>');
    try {
      const data = await SF.api(`/api/student/exams/${examId}`);
      const ex = data.exam;

      if (data.in_progress_attempt_id) {
        return openExamHall(data.in_progress_attempt_id);
      }

      document.getElementById('stu-content').innerHTML = `
        <div class="brief-shell stack-lg">
          <button class="btn btn-ghost btn-sm" style="align-self:flex-start" id="brief-back">${SF.icons.arrowLeft} Back to exams</button>

          <div class="card card-pad stack">
            <div>
              <span class="badge badge-info" style="margin-bottom:8px">${SF.esc(ex.subject_name)}</span>
              <h2 class="serif" style="font-size:29px;font-weight:500">${SF.esc(ex.title)}</h2>
              ${ex.description ? `<p class="muted" style="margin-top:6px">${SF.esc(ex.description)}</p>` : ''}
            </div>

            <div class="brief-specs">
              <div class="brief-spec"><span>Duration</span><strong>${ex.duration_minutes} min</strong></div>
              <div class="brief-spec"><span>Questions</span><strong>${ex.question_count}</strong></div>
              <div class="brief-spec"><span>Total Marks</span><strong>${ex.total_marks}</strong></div>
              <div class="brief-spec"><span>Pass Mark</span><strong>${ex.pass_mark_percent}%</strong></div>
            </div>

            <div class="stack-sm">
              <h3 style="font-size:15px">Examination Instructions</h3>
              <p style="color:var(--ink-2);white-space:pre-line">${SF.esc(ex.instructions || 'Read each question carefully before selecting your answer. You may navigate freely between questions and flag any item to revisit before submitting.')}</p>
            </div>

            <div class="notice notice-warn">
              ${SF.icons.shield}
              <div class="stack-sm" style="gap:5px">
                <strong>Examination Monitoring Notice</strong>
                <p>To support fair assessment, SontoFlow records when you switch browser tabs, minimise the examination window, or attempt to leave the exam page during an active session.</p>
                <ul style="margin:2px 0 0 18px;padding:0;display:grid;gap:3px">
                  <li>A calm warning will appear whenever a focus change is detected.</li>
                  <li>Every event is logged with a timestamp for your administrator.</li>
                  <li>After <strong>${ex.max_violations_before_flag || 3} recorded events</strong>, your script is automatically flagged for <strong>human review</strong> by your administrator (you will not be automatically accused of cheating, as browser warnings can sometimes happen accidentally).</li>
                </ul>
              </div>
            </div>

            <div class="notice notice-accent">
              ${SF.icons.check}
              <div>Your answers are saved automatically on selection. If the countdown reaches <strong class="mono">00:00</strong>, your script will be submitted automatically.</div>
            </div>

            <label class="checkbox-row" style="padding:8px 0">
              <input type="checkbox" id="brief-ack" />
              <span>I have read the examination instructions and understand the browser monitoring rules.</span>
            </label>

            <div id="brief-err" class="form-error hidden"></div>

            <div class="row-between" style="flex-wrap:wrap">
              <span class="text-xs muted">Once started, your ${ex.duration_minutes}-minute timer runs continuously on the server.</span>
              <button type="button" class="btn btn-primary btn-lg" id="brief-start" disabled>Begin Examination ${SF.icons.arrowRight}</button>
            </div>
          </div>
        </div>
      `;

      document.getElementById('brief-back').addEventListener('click', () => student.mount('dashboard'));
      const ack = document.getElementById('brief-ack');
      const startBtn = document.getElementById('brief-start');
      ack.addEventListener('change', () => { startBtn.disabled = !ack.checked; });

      startBtn.addEventListener('click', async () => {
        const errBox = document.getElementById('brief-err');
        errBox.classList.add('hidden');
        startBtn.disabled = true;
        startBtn.textContent = 'Preparing examination…';
        try {
          const res = await SF.api(`/api/student/exams/${examId}/start`, {
            method: 'POST',
            body: { rules_acknowledged: true },
          });
          openExamHall(res.attempt_id);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
          startBtn.disabled = false;
          startBtn.textContent = 'Begin Examination';
        }
      });
    } catch (err) {
      SF.toast(err.message, 'error');
      student.mount('dashboard');
    }
  }

  // ==================== DISTRACTION-FREE EXAM HALL ====================
  async function openExamHall(attemptId) {
    student.teardownExamMonitor();
    activeAttemptId = attemptId;

    let data;
    try {
      data = await SF.api(`/api/student/attempts/${attemptId}`);
    } catch (err) {
      SF.toast(err.message, 'error');
      return student.mount('dashboard');
    }

    const attempt = data.attempt;
    if (attempt.status !== 'in_progress') {
      return openResultView(attemptId);
    }

    const questions = data.questions || [];
    let currentIdx = 0;
    let violationCount = Number(attempt.violation_count || 0);
    let flaggedForReview = Boolean(attempt.flagged_for_review);
    const threshold = Number(attempt.max_violations_before_flag || 3);
    let submitting = false;
    let warningOpen = false;
    let lastViolationTs = 0;

    // Server clock skew adjustment for accurate countdown
    const clockOffset = Number(attempt.server_now || Date.now()) - Date.now();
    const getRemainingSeconds = () => {
      const serverNow = Date.now() + clockOffset;
      return Math.max(0, Math.floor((Number(attempt.expires_at) - serverNow) / 1000));
    };

    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="exam-hall">
        <header class="exam-bar">
          <div class="exam-bar-title">
            <h2>${SF.esc(attempt.exam_title)}</h2>
            <div class="exam-bar-meta">${SF.esc(attempt.subject_name)} · Attempt #${attempt.attempt_number}</div>
          </div>
          <div class="exam-bar-right">
            <span class="save-status" id="eh-save-status">${SF.icons.check} Saved</span>
            <span class="badge ${flaggedForReview ? 'badge-danger' : violationCount > 0 ? 'badge-warn' : 'badge-neutral'}" id="eh-viol-badge" title="Monitoring notices recorded">
              ${SF.icons.shield} <span id="eh-viol-num">${violationCount}</span>/${threshold}
            </span>
            <div class="timer-pill" id="eh-timer" aria-label="Time remaining">
              ${SF.icons.clock}
              <span id="eh-timer-text">${SF.fmtClock(getRemainingSeconds())}</span>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="eh-submit-btn">Submit Exam</button>
          </div>
        </header>
        <div class="exam-progress-track"><div class="exam-progress-fill" id="eh-progress" style="width:0%"></div></div>

        <main class="exam-layout">
          <section class="exam-question-card" id="eh-q-card"></section>
          <aside class="exam-sidebar-card" aria-label="Question navigator">
            <div class="row-between">
              <strong class="text-sm">Questions</strong>
              <span class="mono text-xs muted" id="eh-answered-count">0 / ${questions.length}</span>
            </div>
            <div class="q-grid" id="eh-q-grid"></div>
            <div class="q-legend">
              <span><i class="dot dot-answered"></i> Answered</span>
              <span><i class="dot dot-flagged"></i> Flagged</span>
              <span><i class="dot dot-blank"></i> Unanswered</span>
            </div>
            <div class="divider"></div>
            <div class="text-xs muted" style="line-height:1.5">
              Shortcuts: <strong>A–D</strong> select option, <strong>← / →</strong> move between questions.
            </div>
          </aside>
        </main>
      </div>
    `;

    const updateProgressAndGrid = () => {
      const answered = questions.filter((q) => Boolean(q.selected_key)).length;
      const pct = questions.length ? Math.round((answered / questions.length) * 100) : 0;
      const progEl = document.getElementById('eh-progress');
      const cntEl = document.getElementById('eh-answered-count');
      const gridEl = document.getElementById('eh-q-grid');
      if (progEl) progEl.style.width = `${pct}%`;
      if (cntEl) cntEl.textContent = `${answered} / ${questions.length}`;
      if (gridEl) {
        gridEl.innerHTML = questions.map((q, idx) => `
          <button type="button" class="q-pill ${q.selected_key ? 'answered' : ''} ${idx === currentIdx ? 'current' : ''} ${q.is_flagged ? 'flagged' : ''}" data-jump="${idx}" aria-label="Question ${idx + 1}">
            ${idx + 1}
          </button>
        `).join('');
        gridEl.querySelectorAll('[data-jump]').forEach((b) => {
          b.addEventListener('click', () => {
            currentIdx = Number(b.dataset.jump);
            renderQuestion();
          });
        });
      }
    };

    const setSaveIndicator = (state) => {
      const el = document.getElementById('eh-save-status');
      if (!el) return;
      if (state === 'saving') {
        el.innerHTML = 'Saving…';
        el.style.color = 'var(--ink-muted)';
      } else if (state === 'error') {
        el.innerHTML = `${SF.icons.alert} Retrying`;
        el.style.color = 'var(--danger)';
      } else {
        el.innerHTML = `${SF.icons.check} Saved`;
        el.style.color = 'var(--accent)';
      }
    };

    const saveAnswer = async (q, patch) => {
      setSaveIndicator('saving');
      try {
        await SF.api(`/api/student/attempts/${attemptId}/answer`, {
          method: 'PUT',
          body: { question_id: q.question_id, ...patch },
        });
        setSaveIndicator('saved');
      } catch (err) {
        if (err.data?.expired) {
          SF.toast(err.message, 'warn');
          return openResultView(attemptId);
        }
        setSaveIndicator('error');
        SF.toast('Could not save answer — retrying on next click. Check connection.', 'error');
      }
    };

    const renderQuestion = () => {
      const q = questions[currentIdx];
      const card = document.getElementById('eh-q-card');
      if (!q || !card) return;

      card.innerHTML = `
        <div class="exam-q-head">
          <span class="exam-q-num">Question ${currentIdx + 1} of ${questions.length} · ${q.marks} mark${q.marks === 1 ? '' : 's'}</span>
          <button type="button" class="btn btn-sm ${q.is_flagged ? 'btn-soft' : 'btn-ghost'}" id="eh-flag-btn">
            ${SF.icons.flag} ${q.is_flagged ? 'Flagged to Revisit' : 'Flag to Revisit'}
          </button>
        </div>

        <div class="exam-q-prompt">${SF.esc(q.prompt)}</div>

        <div class="exam-options">
          ${q.options.map((opt) => `
            <button type="button" class="exam-option ${q.selected_key === opt.key ? 'selected' : ''}" data-opt-key="${SF.esc(opt.key)}">
              <span class="exam-option-key">${SF.esc(opt.display_label)}</span>
              <span>${SF.esc(opt.text)}</span>
            </button>
          `).join('')}
        </div>

        <div class="exam-nav-footer">
          <div class="row">
            <button type="button" class="btn btn-secondary" id="eh-prev" ${currentIdx === 0 ? 'disabled' : ''}>${SF.icons.arrowLeft} Previous</button>
            ${q.selected_key ? `<button type="button" class="btn btn-ghost btn-sm" id="eh-clear">Clear selection</button>` : ''}
          </div>
          ${currentIdx < questions.length - 1
            ? `<button type="button" class="btn btn-primary" id="eh-next">Next Question ${SF.icons.arrowRight}</button>`
            : `<button type="button" class="btn btn-primary" id="eh-finish-btn">Review &amp; Submit</button>`}
        </div>
      `;

      card.querySelectorAll('[data-opt-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          q.selected_key = btn.dataset.optKey;
          renderQuestion();
          saveAnswer(q, { selected_key: q.selected_key });
        });
      });

      card.querySelector('#eh-flag-btn')?.addEventListener('click', () => {
        q.is_flagged = !q.is_flagged;
        renderQuestion();
        saveAnswer(q, { is_flagged: q.is_flagged });
      });

      card.querySelector('#eh-clear')?.addEventListener('click', () => {
        q.selected_key = null;
        renderQuestion();
        saveAnswer(q, { selected_key: null });
      });

      card.querySelector('#eh-prev')?.addEventListener('click', () => {
        if (currentIdx > 0) {
          currentIdx -= 1;
          renderQuestion();
        }
      });

      card.querySelector('#eh-next')?.addEventListener('click', () => {
        if (currentIdx < questions.length - 1) {
          currentIdx += 1;
          renderQuestion();
        }
      });

      card.querySelector('#eh-finish-btn')?.addEventListener('click', promptSubmit);

      updateProgressAndGrid();
    };

    const doSubmit = async (autoSubmit = false) => {
      if (submitting) return;
      submitting = true;
      student.teardownExamMonitor();
      try {
        await SF.api(`/api/student/attempts/${attemptId}/submit`, {
          method: 'POST',
          body: { auto_submit: autoSubmit },
        });
        SF.toast(autoSubmit ? 'Time expired — your script was submitted automatically.' : 'Examination submitted and marked.', 'success');
        openResultView(attemptId);
      } catch (err) {
        SF.toast(err.message, 'error');
        openResultView(attemptId);
      }
    };

    const promptSubmit = async () => {
      const unanswered = questions.filter((q) => !q.selected_key).length;
      const flagged = questions.filter((q) => q.is_flagged).length;
      let msg = 'Are you ready to submit your examination script? Once submitted, you cannot change your answers.';
      if (unanswered > 0 || flagged > 0) {
        const parts = [];
        if (unanswered > 0) parts.push(`${unanswered} unanswered question${unanswered === 1 ? '' : 's'}`);
        if (flagged > 0) parts.push(`${flagged} flagged question${flagged === 1 ? '' : 's'}`);
        msg = `You still have ${parts.join(' and ')}. Are you sure you want to submit now?`;
      }
      const ok = await SF.confirmDialog({
        title: 'Submit Examination?',
        message: msg,
        confirmText: 'Submit Script',
      });
      if (ok) doSubmit(false);
    };

    document.getElementById('eh-submit-btn').addEventListener('click', promptSubmit);

    // Server-authoritative countdown timer
    const tick = () => {
      const rem = getRemainingSeconds();
      const timerEl = document.getElementById('eh-timer');
      const textEl = document.getElementById('eh-timer-text');
      if (textEl) textEl.textContent = SF.fmtClock(rem);
      if (timerEl) {
        timerEl.classList.remove('warn', 'danger');
        if (rem <= 60) timerEl.classList.add('danger');
        else if (rem <= 300) timerEl.classList.add('warn');
      }
      if (rem <= 0) {
        doSubmit(true);
      }
    };
    tick();
    timerInterval = setInterval(tick, 1000);

    // Browser-based examination monitoring
    const recordViolation = async (type, details) => {
      if (submitting || activeAttemptId !== attemptId) return;
      const now = Date.now();
      if (now - lastViolationTs < 1500) return; // client-side cooldown matching server
      lastViolationTs = now;

      try {
        const res = await SF.api(`/api/student/attempts/${attemptId}/violation`, {
          method: 'POST',
          body: { type, details },
        });
        if (res.ignored || res.deduplicated) return;
        violationCount = Number(res.violation_count);
        flaggedForReview = Boolean(res.flagged_for_review);

        const numEl = document.getElementById('eh-viol-num');
        const badgeEl = document.getElementById('eh-viol-badge');
        if (numEl) numEl.textContent = String(violationCount);
        if (badgeEl) {
          badgeEl.className = `badge ${flaggedForReview ? 'badge-danger' : 'badge-warn'}`;
        }

        if (!warningOpen) {
          warningOpen = true;
          const isThirdPlus = violationCount >= threshold;
          SF.openModal({
            title: isThirdPlus ? 'Flagged for Administrator Review' : `Monitoring Notice (${violationCount} of ${threshold})`,
            dismissible: false,
            bodyHtml: `
              <div class="stack">
                <div class="notice ${isThirdPlus ? 'notice-danger' : 'notice-warn'}">
                  ${SF.icons.alert}
                  <div>
                    ${isThirdPlus
                      ? `<strong>Your examination session has been flagged for administrator review.</strong> You may continue answering your questions and submit your script as normal. Your administrator will review the recorded timestamps calmly and fairly.`
                      : `<strong>We detected that you switched tabs, minimised, or left the examination window.</strong> Please remain on this page until you finish. Reaching ${threshold} notices will flag this attempt for administrator review.`}
                  </div>
                </div>
                <p class="text-xs muted">Recorded event: ${SF.esc(SF.violationLabel(type))} · ${SF.esc(details)}</p>
              </div>
            `,
            footerHtml: `<button type="button" class="btn btn-primary" id="viol-ack">I Understand, Return to Exam</button>`,
            onMount: (dlg, close) => {
              dlg.querySelector('#viol-ack').addEventListener('click', () => {
                warningOpen = false;
                close();
              });
            },
          });
        }
      } catch {
        // do not interrupt exam if network hiccups on violation beacon
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        recordViolation('tab_switch', 'Browser tab became hidden or minimised during active examination.');
      }
    };
    const onBlur = () => {
      if (!document.hidden) {
        recordViolation('window_blur', 'Examination window lost focus during active examination.');
      }
    };
    const onBeforeUnload = (e) => {
      if (submitting) return;
      e.preventDefault();
      e.returnValue = '';
      // Best-effort beacon for page leave
      try {
        navigator.sendBeacon(
          `/api/student/attempts/${attemptId}/violation`,
          new Blob([JSON.stringify({ type: 'page_leave', details: 'Attempted to close or reload the examination page.' })], { type: 'application/json' })
        );
      } catch {
        // ignore
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('beforeunload', onBeforeUnload);

    monitorCleanup = () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };

    // Keyboard shortcuts
    const onKeyDown = (e) => {
      if (warningOpen || document.getElementById('modal-root')?.classList.contains('open')) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const q = questions[currentIdx];
      if (!q) return;

      if (e.key === 'ArrowRight' && currentIdx < questions.length - 1) {
        currentIdx += 1;
        renderQuestion();
      } else if (e.key === 'ArrowLeft' && currentIdx > 0) {
        currentIdx -= 1;
        renderQuestion();
      } else {
        const upper = e.key.toUpperCase();
        const opt = q.options.find((o) => o.display_label === upper);
        if (opt) {
          q.selected_key = opt.key;
          renderQuestion();
          saveAnswer(q, { selected_key: q.selected_key });
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    keyCleanup = () => document.removeEventListener('keydown', onKeyDown);

    renderQuestion();
  }

  // ==================== IMMEDIATE RESULT VIEW ====================
  async function openResultView(attemptId) {
    renderShell('Examination Result', '<div class="muted">Calculating and loading your result…</div>');
    try {
      const data = await SF.api(`/api/student/attempts/${attemptId}`);
      const a = data.attempt;
      const questions = data.questions || [];

      document.getElementById('stu-content').innerHTML = `
        <button class="btn btn-ghost btn-sm" style="align-self:flex-start" id="res-back">${SF.icons.arrowLeft} Back to dashboard</button>

        <section class="result-hero">
          <span class="badge ${a.passed ? 'badge-success' : 'badge-danger'}">
            ${a.passed ? 'Passed Examination' : 'Below Pass Mark'}
          </span>
          <h2 class="serif" style="font-size:26px;font-weight:500">${SF.esc(a.exam_title)}</h2>
          <div class="muted text-sm">${SF.esc(a.subject_name)} · Attempt #${a.attempt_number}${a.status === 'auto_submitted' ? ' · Auto-submitted on time expiry' : ''}</div>
          <div class="result-score-big ${a.passed ? 'pass' : 'fail'}">${a.score_percent}%</div>
          <div class="result-stats-row">
            <div class="result-stat-item"><strong>${a.score_marks} / ${a.total_marks}</strong><span>Marks Scored</span></div>
            <div class="result-stat-item"><strong>${a.correct_count} / ${a.total_questions}</strong><span>Correct Answers</span></div>
            <div class="result-stat-item"><strong>${a.pass_mark_percent}%</strong><span>Pass Mark</span></div>
            <div class="result-stat-item"><strong>${SF.fmtDurationBetween(a.started_at, a.submitted_at)}</strong><span>Time Taken</span></div>
          </div>
          ${a.flagged_for_review ? `
            <div class="notice notice-warn" style="max-width:580px;text-align:left;margin-top:8px">
              ${SF.icons.shield}
              <div>This attempt recorded ${a.violation_count} browser monitoring notices and has been flagged for routine review by your administrator. Your recorded score above is preserved.</div>
            </div>
          ` : ''}
        </section>

        ${questions.length > 0 ? `
          <section class="stack">
            <h3 style="font-size:17px">Script Review</h3>
            ${questions.map((q) => `
              <article class="q-item">
                <div class="row-between">
                  <strong class="text-sm">Q${q.number}. ${SF.esc(q.prompt)}</strong>
                  ${q.is_correct
                    ? `<span class="badge badge-success">+${q.marks}</span>`
                    : `<span class="badge badge-danger">0 / ${q.marks}</span>`}
                </div>
                <div class="q-options-grid">
                  ${q.options.map((opt) => {
                    let cls = '';
                    if (opt.key === q.correct_key) cls = 'correct';
                    else if (opt.key === q.selected_key && !q.is_correct) cls = 'wrong';
                    return `<div class="q-opt ${cls}"><span class="q-opt-key">${SF.esc(opt.display_label)}.</span><span>${SF.esc(opt.text)}${opt.key === q.selected_key ? ' <strong>(your answer)</strong>' : ''}</span></div>`;
                  }).join('')}
                </div>
                ${q.explanation ? `<div class="text-xs muted"><strong>Explanation:</strong> ${SF.esc(q.explanation)}</div>` : ''}
              </article>
            `).join('')}
          </section>
        ` : `
          <div class="notice">
            ${SF.icons.lock}
            <div>Detailed question-by-question answers are hidden by your administrator for this examination.</div>
          </div>
        `}
      `;

      document.getElementById('res-back').addEventListener('click', () => student.mount('dashboard'));
    } catch (err) {
      SF.toast(err.message, 'error');
      student.mount('dashboard');
    }
  }

  // ==================== EXAM HISTORY ====================
  async function loadHistory() {
    renderShell('Examination History', '<div class="muted">Loading history…</div>');
    try {
      const data = await SF.api('/api/student/history');
      const history = data.history || [];

      if (history.length === 0) {
        document.getElementById('stu-content').innerHTML = `
          <div class="card">
            <div class="empty-state">
              <div class="empty-icon">${SF.icons.history}</div>
              <h4>No examinations taken yet</h4>
              <p>Completed examinations, scores, and attempt records will appear here once you submit your first script.</p>
              <button class="btn btn-primary" id="hist-go-dash">Browse Available Exams</button>
            </div>
          </div>
        `;
        document.getElementById('hist-go-dash')?.addEventListener('click', () => student.mount('dashboard'));
        return;
      }

      document.getElementById('stu-content').innerHTML = `
        <div class="card">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Examination</th>
                  <th>Subject</th>
                  <th>Attempt</th>
                  <th>Score</th>
                  <th>Result</th>
                  <th>Date</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${history.map((h) => `
                  <tr>
                    <td class="fw-600">${SF.esc(h.exam_title)}</td>
                    <td class="text-sm muted">${SF.esc(h.subject_name)}</td>
                    <td class="mono">#${h.attempt_number}</td>
                    <td class="mono">${h.status === 'in_progress' ? '—' : `${h.score_percent}% <span class="text-xs muted">(${h.score_marks}/${h.total_marks})</span>`}</td>
                    <td>
                      ${h.status === 'in_progress'
                        ? '<span class="badge badge-warn">In Progress</span>'
                        : h.passed
                          ? '<span class="badge badge-success">Passed</span>'
                          : '<span class="badge badge-danger">Failed</span>'}
                    </td>
                    <td class="text-xs muted mono">${SF.fmtDate(h.submitted_at || h.started_at)}</td>
                    <td class="table-actions">
                      ${h.status === 'in_progress'
                        ? `<button class="btn btn-primary btn-sm" data-h-res="${h.id}">Resume</button>`
                        : `<button class="btn btn-soft btn-sm" data-h-view="${h.id}">View Score</button>`}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      document.querySelectorAll('[data-h-res]').forEach((b) => b.addEventListener('click', () => openExamHall(Number(b.dataset.hRes))));
      document.querySelectorAll('[data-h-view]').forEach((b) => b.addEventListener('click', () => openResultView(Number(b.dataset.hView))));
    } catch (err) {
      SF.toast(err.message, 'error');
    }
  }

  // ==================== SETTINGS ====================
  async function loadSettings() {
    const user = SF.state.user || {};
    renderShell('Account Settings', `
      <div class="split-grid-equal">
        <section class="card">
          <div class="card-header"><h3>Student Profile</h3></div>
          <div class="card-body">
            <form id="ss-prof" class="form-grid">
              <div id="ss-prof-msg" class="hidden"></div>
              <div class="field">
                <label>Workspace</label>
                <input class="input" disabled value="${SF.esc(user.workspace_name)} (${SF.esc(user.workspace_code)})" />
              </div>
              <div class="field">
                <label>Email Address</label>
                <input class="input" disabled value="${SF.esc(user.email)}" />
              </div>
              <div class="field">
                <label for="ss-name">Full Name</label>
                <input id="ss-name" name="full_name" class="input" required value="${SF.esc(user.full_name)}" />
              </div>
              <div class="field">
                <label for="ss-code">Student / Registration ID</label>
                <input id="ss-code" name="student_code" class="input mono" value="${SF.esc(user.student_code || '')}" />
              </div>
              <button type="submit" class="btn btn-primary" style="align-self:flex-start">Save Profile</button>
            </form>
          </div>
        </section>

        <section class="card">
          <div class="card-header"><h3>Change Password</h3></div>
          <div class="card-body">
            <form id="ss-pw" class="form-grid">
              <div id="ss-pw-msg" class="hidden"></div>
              <div class="field">
                <label for="ss-cpw">Current Password</label>
                <input id="ss-cpw" name="current_password" type="password" class="input" required />
              </div>
              <div class="field">
                <label for="ss-npw">New Password</label>
                <input id="ss-npw" name="new_password" type="password" class="input" required minlength="6" placeholder="At least 6 characters" />
              </div>
              <button type="submit" class="btn btn-secondary" style="align-self:flex-start">Update Password</button>
            </form>
          </div>
        </section>
      </div>
    `);

    document.getElementById('ss-prof').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('ss-prof-msg');
      const payload = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await SF.api('/api/student/settings', { method: 'PUT', body: payload });
        SF.state.user = res.student;
        msg.className = 'form-success';
        msg.textContent = 'Profile updated.';
        SF.toast('Profile saved.', 'success');
      } catch (err) {
        msg.className = 'form-error';
        msg.textContent = err.message;
      }
    });

    document.getElementById('ss-pw').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('ss-pw-msg');
      const payload = Object.fromEntries(new FormData(e.target).entries());
      try {
        await SF.api('/api/student/settings/password', { method: 'PUT', body: payload });
        e.target.reset();
        msg.className = 'form-success';
        msg.textContent = 'Password updated successfully.';
        SF.toast('Password changed.', 'success');
      } catch (err) {
        msg.className = 'form-error';
        msg.textContent = err.message;
      }
    });
  }

  SF.student = student;
})(window.SF);
