'use strict';

window.SF = window.SF || {};

(function (SF) {
  const admin = {};
  let currentTab = 'overview';
  let cachedSubjects = [];
  let cachedExams = [];
  let cachedFlaggedCount = 0;

  function renderShell(title, contentHtml, topbarActionsHtml = '') {
    const user = SF.state.user || {};
    const app = document.getElementById('app');

    const navItems = [
      { id: 'overview', label: 'Overview', icon: SF.icons.grid },
      { id: 'subjects', label: 'Subjects', icon: SF.icons.book },
      { id: 'questions', label: 'Question Bank', icon: SF.icons.help },
      { id: 'exams', label: 'Examinations', icon: SF.icons.fileText },
      { id: 'students', label: 'Students', icon: SF.icons.users },
      { id: 'results', label: 'Results & Review', icon: SF.icons.barChart, count: cachedFlaggedCount },
      { id: 'settings', label: 'Workspace Settings', icon: SF.icons.settings },
    ];

    app.innerHTML = `
      <div class="app-shell">
        <div class="sidebar-backdrop" id="sidebar-backdrop"></div>
        <aside class="sidebar" id="sidebar" aria-label="Administrator navigation">
          <div class="sidebar-top">
            <a class="brand" data-admin-nav="overview">
              <span class="brand-mark">S</span>
              <span class="brand-name">SontoFlow</span>
            </a>
            <div class="workspace-chip">
              <div class="workspace-chip-name">${SF.esc(user.workspace_name || 'Private Workspace')}</div>
              <div class="workspace-chip-sub">
                <span class="mono">${SF.esc(user.workspace_code || '')}</span>
                <span>Private</span>
              </div>
            </div>
          </div>

          <nav class="sidebar-nav">
            <div class="nav-section-label">Workspace</div>
            ${navItems
              .map(
                (item) => `
              <button type="button" class="nav-item ${currentTab === item.id ? 'active' : ''}" data-admin-nav="${item.id}">
                <span class="nav-item-left">${item.icon}<span>${SF.esc(item.label)}</span></span>
                ${item.count > 0 ? `<span class="nav-count" title="${item.count} flagged for review">${item.count}</span>` : ''}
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
                <div class="user-mini-email">${SF.esc(user.email)}</div>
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
            <div class="topbar-actions" id="topbar-actions">${topbarActionsHtml}</div>
          </header>

          <main class="page-content" id="admin-content">${contentHtml}</main>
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
    app.querySelectorAll('[data-admin-nav]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        closeMenu();
        admin.mount(el.dataset.adminNav);
      });
    });
  }

  function inviteUrl() {
    const code = SF.state.user?.workspace_code || '';
    return `${window.location.origin}/?workspace=${encodeURIComponent(code)}`;
  }

  async function ensureSubjects() {
    const data = await SF.api('/api/admin/subjects');
    cachedSubjects = data.subjects || [];
    return cachedSubjects;
  }

  async function ensureExams() {
    const data = await SF.api('/api/admin/exams');
    cachedExams = data.exams || [];
    return cachedExams;
  }

  admin.mount = function mount(tab = 'overview', opts = {}) {
    currentTab = tab;
    switch (tab) {
      case 'overview': return loadOverview();
      case 'subjects': return loadSubjects();
      case 'questions': return loadQuestions(opts);
      case 'exams': return loadExams();
      case 'students': return loadStudents();
      case 'results': return loadResults(opts);
      case 'settings': return loadSettings();
      default: return loadOverview();
    }
  };

  // ==================== OVERVIEW ====================
  async function loadOverview() {
    renderShell('Overview', '<div class="muted">Loading workspace summary…</div>',
      `<button class="btn btn-primary btn-sm" id="top-new-exam">${SF.icons.plus} New Examination</button>`);
    document.getElementById('top-new-exam')?.addEventListener('click', () => openExamModal());

    try {
      const data = await SF.api('/api/admin/dashboard');
      const s = data.stats;
      cachedFlaggedCount = s.flagged_attempts || 0;

      const html = `
        <div class="invite-banner">
          <div class="stack-sm" style="gap:3px">
            <strong style="font-size:14px">Student Enrollment Code</strong>
            <span class="text-sm muted">Students who register with this code or invite link are linked exclusively to your private workspace.</span>
          </div>
          <div class="row-wrap">
            <span class="invite-code-box">${SF.esc(SF.state.user.workspace_code)}</span>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-code">${SF.icons.copy} Copy Code</button>
            <button type="button" class="btn btn-soft btn-sm" id="btn-copy-link">${SF.icons.copy} Copy Invite Link</button>
          </div>
        </div>

        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-label">Subjects</div>
            <div class="stat-value">${s.subjects}</div>
            <div class="stat-sub">${s.questions} total question${s.questions === 1 ? '' : 's'}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Examinations</div>
            <div class="stat-value">${s.exams}</div>
            <div class="stat-sub">${s.published_exams} published to students</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Registered Students</div>
            <div class="stat-value">${s.students}</div>
            <div class="stat-sub">${s.submissions} completed script${s.submissions === 1 ? '' : 's'} · Avg ${s.avg_score}%</div>
          </div>
          <div class="stat-card ${s.flagged_attempts > 0 ? 'flagged' : ''}">
            <div class="stat-label">Flagged for Review</div>
            <div class="stat-value">${s.flagged_attempts}</div>
            <div class="stat-sub">${s.flagged_attempts > 0 ? 'Pending administrator review' : 'All attempts clear'}</div>
          </div>
        </div>

        <div class="split-grid">
          <section class="card">
            <div class="card-header">
              <h3>Recent Submissions</h3>
              <button class="btn btn-ghost btn-sm" data-goto="results">View all</button>
            </div>
            ${data.recent_attempts.length === 0 ? `
              <div class="empty-state">
                <div class="empty-icon">${SF.icons.fileText}</div>
                <h4>No submissions yet</h4>
                <p>Publish an examination and share your workspace code with students to see live scores here.</p>
              </div>
            ` : `
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Examination</th>
                      <th>Score</th>
                      <th>Monitoring</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${data.recent_attempts.map((a) => `
                      <tr>
                        <td>
                          <div class="fw-600">${SF.esc(a.student_name)}</div>
                          <div class="text-xs muted">${SF.esc(a.subject_name)}</div>
                        </td>
                        <td>${SF.esc(a.exam_title)}</td>
                        <td class="mono">${a.status === 'in_progress' ? '<span class="badge badge-info">In progress</span>' : `${SF.esc(a.score_percent)}%`}</td>
                        <td>${SF.reviewBadge(a)}</td>
                        <td class="table-actions">
                          <button class="btn btn-ghost btn-sm" data-view-attempt="${a.id}">${SF.icons.eye} View</button>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </section>

          <div class="stack">
            <section class="card">
              <div class="card-header">
                <h3>Flagged Review Queue</h3>
                <button class="btn btn-ghost btn-sm" data-goto-flagged>Open</button>
              </div>
              <div class="card-body">
                ${data.flagged_queue.length === 0 ? `
                  <p class="text-sm muted">No attempts currently require monitoring review.</p>
                ` : `
                  <div class="stack-sm">
                    ${data.flagged_queue.map((f) => `
                      <div class="timeline-item" style="justify-content:space-between;align-items:center">
                        <div>
                          <div class="fw-600 text-sm">${SF.esc(f.student_name)}</div>
                          <div class="text-xs muted">${SF.esc(f.exam_title)} · ${f.violation_count} notices</div>
                        </div>
                        <button class="btn btn-danger-outline btn-sm" data-view-attempt="${f.id}">Review</button>
                      </div>
                    `).join('')}
                  </div>
                `}
              </div>
            </section>

            <section class="card">
              <div class="card-header">
                <h3>Exam Performance</h3>
              </div>
              <div class="card-body">
                ${data.exam_performance.length === 0 ? `
                  <p class="text-sm muted">Create examinations to track average scores by assessment.</p>
                ` : `
                  <div class="bar-list">
                    ${data.exam_performance.map((ep) => {
                      const val = ep.avg_score === null ? 0 : Number(ep.avg_score);
                      const cls = val < 45 ? 'danger' : val < 65 ? 'warn' : '';
                      return `
                        <div>
                          <div class="bar-row-top">
                            <span class="fw-600" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${SF.esc(ep.title)}</span>
                            <span class="mono text-xs muted">${ep.attempt_count ? `${val}% avg` : 'No attempts'}</span>
                          </div>
                          <div class="bar-track"><div class="bar-fill ${cls}" style="width:${ep.attempt_count ? Math.min(100, val) : 0}%"></div></div>
                        </div>
                      `;
                    }).join('')}
                  </div>
                `}
              </div>
            </section>
          </div>
        </div>
      `;

      renderShell('Overview', html, `<button class="btn btn-primary btn-sm" id="top-new-exam">${SF.icons.plus} New Examination</button>`);
      document.getElementById('top-new-exam')?.addEventListener('click', () => openExamModal());
      document.getElementById('btn-copy-code')?.addEventListener('click', () => SF.copyText(SF.state.user.workspace_code, 'Workspace code copied!'));
      document.getElementById('btn-copy-link')?.addEventListener('click', () => SF.copyText(inviteUrl(), 'Student invite link copied!'));
      document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => admin.mount(b.dataset.goto)));
      document.querySelector('[data-goto-flagged]')?.addEventListener('click', () => admin.mount('results', { flaggedOnly: true }));
      document.querySelectorAll('[data-view-attempt]').forEach((b) => b.addEventListener('click', () => openAttemptDetailModal(Number(b.dataset.viewAttempt))));
    } catch (err) {
      SF.toast(err.message, 'error');
    }
  }

  // ==================== SUBJECTS ====================
  async function loadSubjects() {
    renderShell('Subjects', '<div class="muted">Loading subjects…</div>',
      `<button class="btn btn-primary btn-sm" id="top-add-subject">${SF.icons.plus} Add Subject</button>`);
    document.getElementById('top-add-subject')?.addEventListener('click', () => openSubjectModal());

    try {
      const subjects = await ensureSubjects();
      const body = subjects.length === 0 ? `
        <div class="card">
          <div class="empty-state">
            <div class="empty-icon">${SF.icons.book}</div>
            <h4>No subjects created yet</h4>
            <p>Organise your question bank and examinations by adding your first subject (e.g., Mathematics, Biology, Computer Science).</p>
            <button class="btn btn-primary" id="empty-add-subject">${SF.icons.plus} Create First Subject</button>
          </div>
        </div>
      ` : `
        <div class="cards-grid">
          ${subjects.map((sub) => `
            <article class="entity-card">
              <div class="entity-card-top">
                <div>
                  ${sub.code ? `<span class="badge badge-neutral mono" style="margin-bottom:6px">${SF.esc(sub.code)}</span>` : ''}
                  <h3 class="entity-card-title">${SF.esc(sub.name)}</h3>
                </div>
                <div class="row" style="gap:2px">
                  <button class="icon-btn" title="Edit subject" data-edit-sub="${sub.id}">${SF.icons.edit}</button>
                  <button class="icon-btn danger" title="Delete subject" data-del-sub="${sub.id}">${SF.icons.trash}</button>
                </div>
              </div>
              <p class="entity-card-desc">${SF.esc(sub.description || 'No description provided.')}</p>
              <div class="entity-card-footer">
                <div class="entity-meta-row">
                  <span>${SF.icons.help} ${sub.question_count} question${sub.question_count === 1 ? '' : 's'}</span>
                  <span>${SF.icons.fileText} ${sub.exam_count} exam${sub.exam_count === 1 ? '' : 's'}</span>
                </div>
                <button class="btn btn-soft btn-sm" data-open-sub-q="${sub.id}">Questions</button>
              </div>
            </article>
          `).join('')}
        </div>
      `;

      document.getElementById('admin-content').innerHTML = body;
      document.getElementById('empty-add-subject')?.addEventListener('click', () => openSubjectModal());
      document.querySelectorAll('[data-edit-sub]').forEach((b) => {
        b.addEventListener('click', () => {
          const sub = subjects.find((s) => s.id === Number(b.dataset.editSub));
          if (sub) openSubjectModal(sub);
        });
      });
      document.querySelectorAll('[data-del-sub]').forEach((b) => {
        b.addEventListener('click', async () => {
          const sub = subjects.find((s) => s.id === Number(b.dataset.delSub));
          if (!sub) return;
          const ok = await SF.confirmDialog({
            title: `Delete "${sub.name}"?`,
            message: `This will permanently delete the subject along with its ${sub.question_count} question(s) and ${sub.exam_count} examination(s).`,
            confirmText: 'Delete Subject',
            danger: true,
          });
          if (!ok) return;
          try {
            await SF.api(`/api/admin/subjects/${sub.id}`, { method: 'DELETE' });
            SF.toast('Subject deleted.', 'success');
            loadSubjects();
          } catch (err) {
            SF.toast(err.message, 'error');
          }
        });
      });
      document.querySelectorAll('[data-open-sub-q]').forEach((b) => {
        b.addEventListener('click', () => admin.mount('questions', { subjectId: Number(b.dataset.openSubQ) }));
      });
    } catch (err) {
      SF.toast(err.message, 'error');
    }
  }

  function openSubjectModal(subject = null) {
    const isEdit = Boolean(subject);
    SF.openModal({
      title: isEdit ? 'Edit Subject' : 'New Subject',
      bodyHtml: `
        <form id="sub-form" class="form-grid">
          <div id="sub-err" class="form-error hidden"></div>
          <div class="form-row">
            <div class="field">
              <label for="sub-name">Subject Name</label>
              <input id="sub-name" name="name" class="input" required value="${SF.esc(subject?.name || '')}" placeholder="e.g. Physics" />
            </div>
            <div class="field">
              <label for="sub-code">Subject Code <span class="muted">(optional)</span></label>
              <input id="sub-code" name="code" class="input mono" value="${SF.esc(subject?.code || '')}" placeholder="e.g. PHY101" />
            </div>
          </div>
          <div class="field">
            <label for="sub-desc">Description <span class="muted">(optional)</span></label>
            <textarea id="sub-desc" name="description" class="textarea" placeholder="Brief overview of topics covered">${SF.esc(subject?.description || '')}</textarea>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="sub-save">${isEdit ? 'Save Changes' : 'Create Subject'}</button>
      `,
      onMount: (dlg, close) => {
        dlg.querySelector('#sub-save').addEventListener('click', async () => {
          const form = dlg.querySelector('#sub-form');
          const errBox = dlg.querySelector('#sub-err');
          errBox.classList.add('hidden');
          const payload = Object.fromEntries(new FormData(form).entries());
          try {
            if (isEdit) {
              await SF.api(`/api/admin/subjects/${subject.id}`, { method: 'PUT', body: payload });
              SF.toast('Subject updated.', 'success');
            } else {
              await SF.api('/api/admin/subjects', { method: 'POST', body: payload });
              SF.toast('Subject created.', 'success');
            }
            close();
            if (currentTab === 'subjects') loadSubjects();
            else ensureSubjects();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
          }
        });
      },
    });
  }

  // ==================== QUESTION BANK ====================
  async function loadQuestions(opts = {}) {
    let filterSubject = opts.subjectId ? String(opts.subjectId) : '';
    let filterDiff = '';
    let filterSearch = '';

    renderShell('Question Bank', '<div class="muted">Loading questions…</div>', `
      <button class="btn btn-secondary btn-sm" id="top-import-q">${SF.icons.upload} Bulk Upload</button>
      <button class="btn btn-primary btn-sm" id="top-add-q">${SF.icons.plus} Add Question</button>
    `);

    const subjects = await ensureSubjects();
    document.getElementById('top-import-q')?.addEventListener('click', () => openImportQuestionsModal());
    document.getElementById('top-add-q')?.addEventListener('click', () => openQuestionModal(null, filterSubject));

    const fetchAndDraw = async () => {
      const params = new URLSearchParams();
      if (filterSubject) params.set('subject_id', filterSubject);
      if (filterDiff) params.set('difficulty', filterDiff);
      if (filterSearch) params.set('search', filterSearch);
      const data = await SF.api(`/api/admin/questions?${params.toString()}`);
      const list = data.questions || [];

      const listEl = document.getElementById('q-list-wrap');
      if (!listEl) return;

      if (list.length === 0) {
        listEl.innerHTML = `
          <div class="card">
            <div class="empty-state">
              <div class="empty-icon">${SF.icons.help}</div>
              <h4>No questions match</h4>
              <p>${subjects.length === 0 ? 'Create a subject first, then add or bulk upload questions.' : 'Add a question manually or upload a CSV/JSON question bank.'}</p>
              ${subjects.length === 0
                ? `<button class="btn btn-primary" id="q-go-sub">Create a Subject</button>`
                : `<div class="row-wrap"><button class="btn btn-secondary" id="q-empty-imp">${SF.icons.upload} Bulk Upload</button><button class="btn btn-primary" id="q-empty-add">${SF.icons.plus} Add Question</button></div>`}
            </div>
          </div>
        `;
        document.getElementById('q-go-sub')?.addEventListener('click', () => admin.mount('subjects'));
        document.getElementById('q-empty-imp')?.addEventListener('click', () => openImportQuestionsModal());
        document.getElementById('q-empty-add')?.addEventListener('click', () => openQuestionModal(null, filterSubject));
        return;
      }

      listEl.innerHTML = `<div class="stack">${list.map((q) => `
        <article class="q-item">
          <div class="q-item-head">
            <div style="flex:1;min-width:0">
              <div class="q-item-badges">
                <span class="badge badge-info">${SF.esc(q.subject_name)}</span>
                <span class="badge badge-neutral">${SF.esc(q.difficulty)}</span>
                <span class="badge badge-neutral mono">${q.marks} mk${q.marks === 1 ? '' : 's'}</span>
                ${q.exam_count > 0 ? `<span class="badge badge-success">In ${q.exam_count} exam${q.exam_count === 1 ? '' : 's'}</span>` : ''}
              </div>
              <div class="q-prompt">${SF.esc(q.prompt)}</div>
            </div>
            <div class="row" style="gap:2px;flex-shrink:0">
              <button class="icon-btn" title="Edit question" data-edit-q="${q.id}">${SF.icons.edit}</button>
              <button class="icon-btn danger" title="Delete question" data-del-q="${q.id}">${SF.icons.trash}</button>
            </div>
          </div>
          <div class="q-options-grid">
            ${q.options.map((opt) => `
              <div class="q-opt ${opt.key === q.correct_key ? 'correct' : ''}">
                <span class="q-opt-key">${SF.esc(opt.key)}.</span>
                <span>${SF.esc(opt.text)}</span>
              </div>
            `).join('')}
          </div>
          ${q.explanation ? `<div class="text-xs muted"><strong>Explanation:</strong> ${SF.esc(q.explanation)}</div>` : ''}
        </article>
      `).join('')}</div>`;

      listEl.querySelectorAll('[data-edit-q]').forEach((b) => {
        b.addEventListener('click', () => {
          const q = list.find((item) => item.id === Number(b.dataset.editQ));
          if (q) openQuestionModal(q);
        });
      });
      listEl.querySelectorAll('[data-del-q]').forEach((b) => {
        b.addEventListener('click', async () => {
          const q = list.find((item) => item.id === Number(b.dataset.delQ));
          if (!q) return;
          const ok = await SF.confirmDialog({
            title: 'Delete question?',
            message: 'This question will be removed from your question bank and any linked examinations.',
            confirmText: 'Delete Question',
            danger: true,
          });
          if (!ok) return;
          try {
            await SF.api(`/api/admin/questions/${q.id}`, { method: 'DELETE' });
            SF.toast('Question deleted.', 'success');
            fetchAndDraw();
          } catch (err) {
            SF.toast(err.message, 'error');
          }
        });
      });
    };

    document.getElementById('admin-content').innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <input id="q-search" class="input search-input" type="search" placeholder="Search question text…" />
          <select id="q-filter-sub" class="select" style="width:auto;min-width:170px">
            <option value="">All subjects</option>
            ${subjects.map((s) => `<option value="${s.id}" ${String(s.id) === filterSubject ? 'selected' : ''}>${SF.esc(s.name)}</option>`).join('')}
          </select>
          <select id="q-filter-diff" class="select" style="width:auto;min-width:130px">
            <option value="">All difficulties</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </div>
      </div>
      <div id="q-list-wrap"><div class="muted">Loading…</div></div>
    `;

    let st;
    document.getElementById('q-search').addEventListener('input', (e) => {
      filterSearch = e.target.value.trim();
      clearTimeout(st);
      st = setTimeout(fetchAndDraw, 250);
    });
    document.getElementById('q-filter-sub').addEventListener('change', (e) => {
      filterSubject = e.target.value;
      fetchAndDraw();
    });
    document.getElementById('q-filter-diff').addEventListener('change', (e) => {
      filterDiff = e.target.value;
      fetchAndDraw();
    });

    fetchAndDraw();
  }

  async function openQuestionModal(question = null, defaultSubjectId = '') {
    const subjects = await ensureSubjects();
    if (subjects.length === 0) {
      SF.toast('Please create a subject before adding questions.', 'warn');
      admin.mount('subjects');
      return;
    }

    const isEdit = Boolean(question);
    const keys = ['A', 'B', 'C', 'D', 'E', 'F'];
    const opts = isEdit
      ? question.options.slice()
      : [{ key: 'A', text: '' }, { key: 'B', text: '' }, { key: 'C', text: '' }, { key: 'D', text: '' }];
    while (opts.length < 4 && !isEdit) opts.push({ key: keys[opts.length], text: '' });
    let correctKey = question?.correct_key || 'A';

    SF.openModal({
      title: isEdit ? 'Edit Question' : 'Add Question',
      wide: true,
      bodyHtml: `
        <form id="q-form" class="form-grid">
          <div id="q-err" class="form-error hidden"></div>
          <div class="form-row-3">
            <div class="field">
              <label for="qf-sub">Subject</label>
              <select id="qf-sub" class="select" required>
                ${subjects.map((s) => `<option value="${s.id}" ${String(s.id) === String(question?.subject_id || defaultSubjectId || subjects[0].id) ? 'selected' : ''}>${SF.esc(s.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="qf-diff">Difficulty</label>
              <select id="qf-diff" class="select">
                <option value="easy" ${question?.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
                <option value="medium" ${!question || question.difficulty === 'medium' ? 'selected' : ''}>Medium</option>
                <option value="hard" ${question?.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
              </select>
            </div>
            <div class="field">
              <label for="qf-marks">Marks</label>
              <input id="qf-marks" type="number" step="0.5" min="0.5" max="100" class="input mono" value="${SF.esc(question?.marks ?? 1)}" required />
            </div>
          </div>

          <div class="field">
            <label for="qf-prompt">Question Prompt</label>
            <textarea id="qf-prompt" class="textarea" required placeholder="Enter the examination question clearly…">${SF.esc(question?.prompt || '')}</textarea>
          </div>

          <div class="field">
            <div class="row-between">
              <label>Answer Options (select the correct option)</label>
              <button type="button" class="btn btn-ghost btn-sm" id="qf-add-opt">${SF.icons.plus} Add Option</button>
            </div>
            <div id="qf-options" class="options-editor"></div>
          </div>

          <div class="field">
            <label for="qf-expl">Explanation <span class="muted">(optional, shown if result details are enabled)</span></label>
            <textarea id="qf-expl" class="textarea" style="min-height:66px" placeholder="Explain why the correct answer is right…">${SF.esc(question?.explanation || '')}</textarea>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="qf-save">${isEdit ? 'Save Changes' : 'Save Question'}</button>
      `,
      onMount: (dlg, close) => {
        const optWrap = dlg.querySelector('#qf-options');
        const renderOptions = () => {
          optWrap.innerHTML = opts.map((o, i) => `
            <div class="option-editor-row">
              <span class="option-letter-badge">${SF.esc(o.key)}</span>
              <input class="input" data-opt-idx="${i}" value="${SF.esc(o.text)}" placeholder="Option ${SF.esc(o.key)} text" />
              <div class="row" style="gap:6px">
                <label class="option-correct-radio">
                  <input type="radio" name="correct_key" value="${SF.esc(o.key)}" ${o.key === correctKey ? 'checked' : ''} />
                  Correct
                </label>
                ${opts.length > 2 ? `<button type="button" class="icon-btn danger" data-rm-opt="${i}" title="Remove option">${SF.icons.x}</button>` : ''}
              </div>
            </div>
          `).join('');

          optWrap.querySelectorAll('[data-opt-idx]').forEach((inp) => {
            inp.addEventListener('input', () => { opts[Number(inp.dataset.optIdx)].text = inp.value; });
          });
          optWrap.querySelectorAll('input[name="correct_key"]').forEach((r) => {
            r.addEventListener('change', () => { correctKey = r.value; });
          });
          optWrap.querySelectorAll('[data-rm-opt]').forEach((btn) => {
            btn.addEventListener('click', () => {
              opts.splice(Number(btn.dataset.rmOpt), 1);
              opts.forEach((o, i) => { o.key = keys[i]; });
              if (!opts.some((o) => o.key === correctKey)) correctKey = opts[0].key;
              renderOptions();
            });
          });
        };
        renderOptions();

        dlg.querySelector('#qf-add-opt').addEventListener('click', () => {
          if (opts.length >= 6) return SF.toast('Maximum 6 options per question.', 'warn');
          opts.push({ key: keys[opts.length], text: '' });
          renderOptions();
        });

        dlg.querySelector('#qf-save').addEventListener('click', async () => {
          const errBox = dlg.querySelector('#q-err');
          errBox.classList.add('hidden');
          const cleanOpts = opts.filter((o) => o.text.trim() !== '');
          const payload = {
            subject_id: Number(dlg.querySelector('#qf-sub').value),
            difficulty: dlg.querySelector('#qf-diff').value,
            marks: Number(dlg.querySelector('#qf-marks').value),
            prompt: dlg.querySelector('#qf-prompt').value.trim(),
            options: cleanOpts,
            correct_key: correctKey,
            explanation: dlg.querySelector('#qf-expl').value.trim(),
          };
          try {
            if (isEdit) {
              await SF.api(`/api/admin/questions/${question.id}`, { method: 'PUT', body: payload });
              SF.toast('Question updated.', 'success');
            } else {
              await SF.api('/api/admin/questions', { method: 'POST', body: payload });
              SF.toast('Question added.', 'success');
            }
            close();
            if (currentTab === 'questions') loadQuestions({ subjectId: payload.subject_id });
          } catch (err) {
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
          }
        });
      },
    });
  }

  async function openImportQuestionsModal() {
    const subjects = await ensureSubjects();
    if (subjects.length === 0) {
      SF.toast('Please create a subject before importing questions.', 'warn');
      return;
    }

    let parsedQuestions = [];

    SF.openModal({
      title: 'Bulk Upload Questions',
      wide: true,
      bodyHtml: `
        <div class="stack">
          <div id="imp-err" class="form-error hidden"></div>
          <div class="form-row">
            <div class="field">
              <label for="imp-sub">Default Subject (used if row has no subject column)</label>
              <select id="imp-sub" class="select">
                ${subjects.map((s) => `<option value="${s.id}">${SF.esc(s.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>Sample Templates</label>
              <div class="row-wrap">
                <button type="button" class="btn btn-secondary btn-sm" id="dl-csv-tpl">${SF.icons.download} CSV Template</button>
                <button type="button" class="btn btn-secondary btn-sm" id="dl-json-tpl">${SF.icons.download} JSON Template</button>
              </div>
            </div>
          </div>

          <label class="file-drop" for="imp-file">
            <input id="imp-file" type="file" accept=".csv,.json,text/csv,application/json" style="display:none" />
            <div class="stack-sm" style="align-items:center">
              ${SF.icons.upload}
              <strong>Click to select a CSV or JSON file</strong>
              <span class="text-xs muted">CSV columns: prompt, option_a, option_b, option_c, option_d, correct_key, marks, difficulty, explanation, subject</span>
            </div>
          </label>

          <div id="imp-preview" class="hidden stack-sm"></div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="imp-submit" disabled>Import Questions</button>
      `,
      onMount: (dlg, close) => {
        const errBox = dlg.querySelector('#imp-err');
        const preview = dlg.querySelector('#imp-preview');
        const submitBtn = dlg.querySelector('#imp-submit');

        const downloadBlob = (content, filename, type) => {
          const blob = new Blob([content], { type });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          a.click();
          URL.revokeObjectURL(url);
        };

        dlg.querySelector('#dl-csv-tpl').addEventListener('click', () => {
          const csv = [
            'prompt,option_a,option_b,option_c,option_d,correct_key,marks,difficulty,explanation',
            '"What is the SI unit of electric current?","Volt","Ampere","Ohm","Watt","B",2,"easy","Electric current is measured in amperes (A)."',
            '"Which planet is known for its prominent ring system?","Mars","Venus","Saturn","Mercury","C",1,"easy","Saturn has the most extensive ring system in our solar system."',
          ].join('\r\n');
          downloadBlob(csv, 'sontoflow-questions-template.csv', 'text/csv');
        });

        dlg.querySelector('#dl-json-tpl').addEventListener('click', () => {
          const sample = [
            {
              prompt: 'What is the SI unit of force?',
              options: [
                { key: 'A', text: 'Joule' },
                { key: 'B', text: 'Pascal' },
                { key: 'C', text: 'Newton' },
                { key: 'D', text: 'Watt' },
              ],
              correct_key: 'C',
              marks: 2,
              difficulty: 'easy',
              explanation: 'Force is measured in newtons (N).',
            },
          ];
          downloadBlob(JSON.stringify(sample, null, 2), 'sontoflow-questions-template.json', 'application/json');
        });

        dlg.querySelector('#imp-file').addEventListener('change', async (e) => {
          errBox.classList.add('hidden');
          const file = e.target.files?.[0];
          if (!file) return;
          const text = await file.text();
          try {
            if (file.name.toLowerCase().endsWith('.json') || text.trim().startsWith('[')) {
              const raw = JSON.parse(text);
              if (!Array.isArray(raw)) throw new Error('JSON file must contain an array of question objects.');
              parsedQuestions = raw;
            } else {
              const rows = SF.parseCsv(text);
              parsedQuestions = rows.map((r) => ({
                subject: r.subject || '',
                prompt: r.prompt || r.question || '',
                options: [
                  r.option_a ? { key: 'A', text: r.option_a } : null,
                  r.option_b ? { key: 'B', text: r.option_b } : null,
                  r.option_c ? { key: 'C', text: r.option_c } : null,
                  r.option_d ? { key: 'D', text: r.option_d } : null,
                  r.option_e ? { key: 'E', text: r.option_e } : null,
                  r.option_f ? { key: 'F', text: r.option_f } : null,
                ].filter(Boolean),
                correct_key: (r.correct_key || r.correct || r.answer || '').toUpperCase(),
                marks: Number(r.marks) || 1,
                difficulty: (r.difficulty || 'medium').toLowerCase(),
                explanation: r.explanation || '',
              }));
            }

            if (parsedQuestions.length === 0) throw new Error('No valid question rows found in this file.');
            preview.classList.remove('hidden');
            preview.innerHTML = `
              <div class="form-success">Ready to import <strong>${parsedQuestions.length}</strong> question(s). Previewing first ${Math.min(4, parsedQuestions.length)}:</div>
              <div class="stack-sm">
                ${parsedQuestions.slice(0, 4).map((q, i) => `
                  <div class="timeline-item" style="flex-direction:column;gap:4px">
                    <strong class="text-sm">${i + 1}. ${SF.esc(q.prompt || '(missing prompt)')}</strong>
                    <span class="text-xs muted">Correct: ${SF.esc(q.correct_key || '?')} · Marks: ${SF.esc(q.marks || 1)} · Options: ${(q.options || []).length}</span>
                  </div>
                `).join('')}
              </div>
            `;
            submitBtn.disabled = false;
            submitBtn.textContent = `Import ${parsedQuestions.length} Question${parsedQuestions.length === 1 ? '' : 's'}`;
          } catch (err) {
            parsedQuestions = [];
            preview.classList.add('hidden');
            submitBtn.disabled = true;
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
          }
        });

        submitBtn.addEventListener('click', async () => {
          errBox.classList.add('hidden');
          submitBtn.disabled = true;
          try {
            const res = await SF.api('/api/admin/questions/import', {
              method: 'POST',
              body: {
                subject_id: Number(dlg.querySelector('#imp-sub').value),
                questions: parsedQuestions,
              },
            });
            SF.toast(`Imported ${res.imported} question(s)${res.skipped ? `, skipped ${res.skipped}` : ''}.`, res.skipped ? 'warn' : 'success');
            close();
            if (currentTab === 'questions') loadQuestions();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
            submitBtn.disabled = false;
          }
        });
      },
    });
  }

  // ==================== EXAMINATIONS ====================
  async function loadExams() {
    renderShell('Examinations', '<div class="muted">Loading examinations…</div>',
      `<button class="btn btn-primary btn-sm" id="top-add-exam">${SF.icons.plus} New Examination</button>`);
    document.getElementById('top-add-exam')?.addEventListener('click', () => openExamModal());

    try {
      const exams = await ensureExams();
      const body = exams.length === 0 ? `
        <div class="card">
          <div class="empty-state">
            <div class="empty-icon">${SF.icons.fileText}</div>
            <h4>No examinations created yet</h4>
            <p>Combine questions from a subject into a timed, randomised examination ready for your students.</p>
            <button class="btn btn-primary" id="empty-add-exam">${SF.icons.plus} Create Examination</button>
          </div>
        </div>
      ` : `
        <div class="cards-grid">
          ${exams.map((ex) => {
            const statusBadge = ex.status === 'published'
              ? '<span class="badge badge-success">Published</span>'
              : ex.status === 'closed'
                ? '<span class="badge badge-danger">Closed</span>'
                : '<span class="badge badge-neutral">Draft</span>';
            return `
              <article class="entity-card">
                <div class="entity-card-top">
                  <div style="min-width:0">
                    <div class="row-wrap" style="margin-bottom:6px;gap:6px">
                      <span class="badge badge-info">${SF.esc(ex.subject_name)}</span>
                      ${statusBadge}
                      ${ex.flagged_count > 0 ? `<span class="badge badge-danger">${ex.flagged_count} flagged</span>` : ''}
                    </div>
                    <h3 class="entity-card-title">${SF.esc(ex.title)}</h3>
                  </div>
                  <div class="row" style="gap:2px">
                    <button class="icon-btn" title="Edit examination" data-edit-exam="${ex.id}">${SF.icons.edit}</button>
                    <button class="icon-btn danger" title="Delete examination" data-del-exam="${ex.id}">${SF.icons.trash}</button>
                  </div>
                </div>
                <p class="entity-card-desc">${SF.esc(ex.description || 'No description provided.')}</p>
                <div class="entity-meta-row">
                  <span>${SF.icons.clock} ${ex.duration_minutes} min</span>
                  <span>${SF.icons.help} ${ex.question_count} Qs (${ex.total_marks} mks)</span>
                  <span>${SF.icons.users} ${ex.submission_count} submitted</span>
                </div>
                <div class="entity-card-footer">
                  <div class="text-xs muted">
                    ${ex.randomize_questions ? 'Random Qs' : 'Fixed Qs'} · ${ex.randomize_options ? 'Random Opts' : 'Fixed Opts'}
                  </div>
                  <div class="row" style="gap:6px">
                    <button class="btn btn-soft btn-sm" data-exam-results="${ex.id}">Results</button>
                  </div>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `;

      document.getElementById('admin-content').innerHTML = body;
      document.getElementById('empty-add-exam')?.addEventListener('click', () => openExamModal());
      document.querySelectorAll('[data-edit-exam]').forEach((b) => {
        b.addEventListener('click', () => openExamModal(Number(b.dataset.editExam)));
      });
      document.querySelectorAll('[data-exam-results]').forEach((b) => {
        b.addEventListener('click', () => admin.mount('results', { examId: Number(b.dataset.examResults) }));
      });
      document.querySelectorAll('[data-del-exam]').forEach((b) => {
        b.addEventListener('click', async () => {
          const ex = exams.find((e) => e.id === Number(b.dataset.delExam));
          if (!ex) return;
          const ok = await SF.confirmDialog({
            title: `Delete "${ex.title}"?`,
            message: `This will permanently delete the examination and all ${ex.submission_count} associated student attempt(s).`,
            confirmText: 'Delete Examination',
            danger: true,
          });
          if (!ok) return;
          try {
            await SF.api(`/api/admin/exams/${ex.id}`, { method: 'DELETE' });
            SF.toast('Examination deleted.', 'success');
            loadExams();
          } catch (err) {
            SF.toast(err.message, 'error');
          }
        });
      });
    } catch (err) {
      SF.toast(err.message, 'error');
    }
  }

  async function openExamModal(examId = null) {
    const subjects = await ensureSubjects();
    if (subjects.length === 0) {
      SF.toast('Create a subject and add questions before creating an examination.', 'warn');
      admin.mount('subjects');
      return;
    }

    let exam = null;
    if (examId) {
      const data = await SF.api(`/api/admin/exams/${examId}`);
      exam = data.exam;
    }
    const isEdit = Boolean(exam);
    let selectedSubjectId = String(exam?.subject_id || subjects[0].id);
    const selectedIds = new Set(exam?.question_ids || []);

    SF.openModal({
      title: isEdit ? 'Edit Examination' : 'Create Examination',
      wide: true,
      bodyHtml: `
        <form id="ex-form" class="form-grid">
          <div id="ex-err" class="form-error hidden"></div>
          <div class="form-row">
            <div class="field">
              <label for="ex-title">Examination Title</label>
              <input id="ex-title" class="input" required value="${SF.esc(exam?.title || '')}" placeholder="e.g. Final Semester Chemistry Exam" />
            </div>
            <div class="field">
              <label for="ex-sub">Subject</label>
              <select id="ex-sub" class="select">
                ${subjects.map((s) => `<option value="${s.id}" ${String(s.id) === selectedSubjectId ? 'selected' : ''}>${SF.esc(s.name)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="form-row-3">
            <div class="field">
              <label for="ex-dur">Duration (minutes)</label>
              <input id="ex-dur" type="number" min="1" max="600" class="input mono" required value="${SF.esc(exam?.duration_minutes ?? 30)}" />
            </div>
            <div class="field">
              <label for="ex-pass">Pass Mark (%)</label>
              <input id="ex-pass" type="number" min="0" max="100" step="1" class="input mono" required value="${SF.esc(exam?.pass_mark_percent ?? 50)}" />
            </div>
            <div class="field">
              <label for="ex-status">Status</label>
              <select id="ex-status" class="select">
                <option value="draft" ${exam?.status === 'draft' ? 'selected' : ''}>Draft (hidden)</option>
                <option value="published" ${!exam || exam.status === 'published' ? 'selected' : ''}>Published (live)</option>
                <option value="closed" ${exam?.status === 'closed' ? 'selected' : ''}>Closed</option>
              </select>
            </div>
          </div>

          <div class="field">
            <label for="ex-desc">Short Description <span class="muted">(optional)</span></label>
            <input id="ex-desc" class="input" value="${SF.esc(exam?.description || '')}" placeholder="Topics covered in this assessment" />
          </div>

          <div class="field">
            <label for="ex-inst">Examination Instructions</label>
            <textarea id="ex-inst" class="textarea" style="min-height:74px" placeholder="Clear instructions shown to students before they begin…">${SF.esc(exam?.instructions || 'Read each question carefully. Select the best option. Your answers save automatically.')}</textarea>
          </div>

          <div class="form-row">
            <label class="checkbox-row">
              <input id="ex-rand-q" type="checkbox" ${!exam || exam.randomize_questions ? 'checked' : ''} />
              <span>Randomise question order per student</span>
            </label>
            <label class="checkbox-row">
              <input id="ex-rand-o" type="checkbox" ${!exam || exam.randomize_options ? 'checked' : ''} />
              <span>Randomise answer option order</span>
            </label>
          </div>
          <label class="checkbox-row">
            <input id="ex-show-det" type="checkbox" ${!exam || exam.show_result_details ? 'checked' : ''} />
            <span>Allow students to review question-by-question answers after submission</span>
          </label>

          <div class="field">
            <div class="row-between">
              <label>Select Questions (<span id="ex-sel-count" class="mono">0</span> selected)</label>
              <div class="row" style="gap:6px">
                <button type="button" class="btn btn-ghost btn-sm" id="ex-sel-all">Select all</button>
                <button type="button" class="btn btn-ghost btn-sm" id="ex-sel-none">Clear</button>
              </div>
            </div>
            <div id="ex-q-picker" class="q-picker"><div style="padding:14px" class="muted text-sm">Loading questions…</div></div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="ex-save">${isEdit ? 'Save Changes' : 'Create Examination'}</button>
      `,
      onMount: (dlg, close) => {
        const picker = dlg.querySelector('#ex-q-picker');
        const countEl = dlg.querySelector('#ex-sel-count');
        let subjectQuestions = [];

        const updateCount = () => { countEl.textContent = String(selectedIds.size); };

        const loadPicker = async (subId) => {
          picker.innerHTML = `<div style="padding:14px" class="muted text-sm">Loading questions…</div>`;
          const data = await SF.api(`/api/admin/questions?subject_id=${encodeURIComponent(subId)}`);
          subjectQuestions = data.questions || [];
          if (subjectQuestions.length === 0) {
            picker.innerHTML = `<div style="padding:18px;text-align:center" class="muted text-sm">No questions in this subject yet. Save as Draft or add questions first.</div>`;
            updateCount();
            return;
          }
          picker.innerHTML = subjectQuestions.map((q) => `
            <label class="q-picker-item">
              <input type="checkbox" value="${q.id}" ${selectedIds.has(q.id) ? 'checked' : ''} />
              <div style="flex:1;min-width:0">
                <div>${SF.esc(q.prompt)}</div>
                <div class="text-xs muted">${SF.esc(q.difficulty)} · ${q.marks} mk${q.marks === 1 ? '' : 's'}</div>
              </div>
            </label>
          `).join('');
          picker.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
            cb.addEventListener('change', () => {
              const qid = Number(cb.value);
              if (cb.checked) selectedIds.add(qid);
              else selectedIds.delete(qid);
              updateCount();
            });
          });
          updateCount();
        };

        dlg.querySelector('#ex-sub').addEventListener('change', (e) => {
          selectedSubjectId = e.target.value;
          selectedIds.clear();
          loadPicker(selectedSubjectId);
        });
        dlg.querySelector('#ex-sel-all').addEventListener('click', () => {
          subjectQuestions.forEach((q) => selectedIds.add(q.id));
          picker.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = true; });
          updateCount();
        });
        dlg.querySelector('#ex-sel-none').addEventListener('click', () => {
          selectedIds.clear();
          picker.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
          updateCount();
        });

        loadPicker(selectedSubjectId);

        dlg.querySelector('#ex-save').addEventListener('click', async () => {
          const errBox = dlg.querySelector('#ex-err');
          errBox.classList.add('hidden');
          const payload = {
            title: dlg.querySelector('#ex-title').value.trim(),
            subject_id: Number(dlg.querySelector('#ex-sub').value),
            duration_minutes: Number(dlg.querySelector('#ex-dur').value),
            pass_mark_percent: Number(dlg.querySelector('#ex-pass').value),
            status: dlg.querySelector('#ex-status').value,
            description: dlg.querySelector('#ex-desc').value.trim(),
            instructions: dlg.querySelector('#ex-inst').value.trim(),
            randomize_questions: dlg.querySelector('#ex-rand-q').checked,
            randomize_options: dlg.querySelector('#ex-rand-o').checked,
            show_result_details: dlg.querySelector('#ex-show-det').checked,
            question_ids: [...selectedIds],
          };
          try {
            if (isEdit) {
              await SF.api(`/api/admin/exams/${exam.id}`, { method: 'PUT', body: payload });
              SF.toast('Examination updated.', 'success');
            } else {
              await SF.api('/api/admin/exams', { method: 'POST', body: payload });
              SF.toast('Examination created.', 'success');
            }
            close();
            if (currentTab === 'exams' || currentTab === 'overview') admin.mount(currentTab);
          } catch (err) {
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
          }
        });
      },
    });
  }

  // ==================== STUDENTS ====================
  async function loadStudents() {
    renderShell('Students', '<div class="muted">Loading students…</div>',
      `<button class="btn btn-primary btn-sm" id="top-add-stu">${SF.icons.plus} Register Student</button>`);
    document.getElementById('top-add-stu')?.addEventListener('click', () => openAddStudentModal());

    let search = '';
    document.getElementById('admin-content').innerHTML = `
      <div class="invite-banner">
        <div class="text-sm">
          <strong>Invite students directly:</strong> share workspace code <span class="mono fw-600 text-accent">${SF.esc(SF.state.user.workspace_code)}</span> or send them your enrollment link.
        </div>
        <button class="btn btn-soft btn-sm" id="stu-copy-link">${SF.icons.copy} Copy Invite Link</button>
      </div>
      <div class="toolbar">
        <input id="stu-search" class="input search-input" type="search" placeholder="Search by name, email, or student ID…" />
      </div>
      <div class="card" id="stu-table-wrap"><div class="card-pad muted">Loading…</div></div>
    `;
    document.getElementById('stu-copy-link')?.addEventListener('click', () => SF.copyText(inviteUrl(), 'Student invite link copied!'));

    const fetchAndDraw = async () => {
      const data = await SF.api(`/api/admin/students${search ? `?search=${encodeURIComponent(search)}` : ''}`);
      const students = data.students || [];
      const wrap = document.getElementById('stu-table-wrap');
      if (!wrap) return;

      if (students.length === 0) {
        wrap.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon">${SF.icons.users}</div>
            <h4>No students registered yet</h4>
            <p>Students can self-register using your workspace code, or you can add them manually right here.</p>
            <button class="btn btn-primary" id="empty-add-stu">${SF.icons.plus} Add First Student</button>
          </div>
        `;
        document.getElementById('empty-add-stu')?.addEventListener('click', () => openAddStudentModal());
        return;
      }

      wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Student ID</th>
                <th>Completed Exams</th>
                <th>Avg Score</th>
                <th>Notices</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${students.map((st) => `
                <tr>
                  <td>
                    <div class="fw-600">${SF.esc(st.full_name)}</div>
                    <div class="text-xs muted">${SF.esc(st.email)}</div>
                  </td>
                  <td class="mono text-xs">${SF.esc(st.student_code || '—')}</td>
                  <td class="mono">${st.completed_exams}</td>
                  <td class="mono">${st.avg_score !== null ? `${st.avg_score}%` : '—'}</td>
                  <td>
                    ${st.flagged_count > 0
                      ? `<span class="badge badge-danger">${st.flagged_count} flagged</span>`
                      : st.total_violations > 0
                        ? `<span class="badge badge-warn">${st.total_violations} total</span>`
                        : `<span class="badge badge-neutral">0</span>`}
                  </td>
                  <td>${st.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-neutral">Inactive</span>'}</td>
                  <td class="table-actions">
                    <button class="btn btn-ghost btn-sm" data-view-stu="${st.id}">${SF.icons.eye} Profile</button>
                    <button class="icon-btn danger" title="Remove student" data-del-stu="${st.id}">${SF.icons.trash}</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;

      wrap.querySelectorAll('[data-view-stu]').forEach((b) => b.addEventListener('click', () => openStudentProfileModal(Number(b.dataset.viewStu))));
      wrap.querySelectorAll('[data-del-stu]').forEach((b) => {
        b.addEventListener('click', async () => {
          const st = students.find((x) => x.id === Number(b.dataset.delStu));
          if (!st) return;
          const ok = await SF.confirmDialog({
            title: `Remove ${st.full_name}?`,
            message: 'Their account and all examination attempts in your workspace will be permanently deleted.',
            confirmText: 'Remove Student',
            danger: true,
          });
          if (!ok) return;
          try {
            await SF.api(`/api/admin/students/${st.id}`, { method: 'DELETE' });
            SF.toast('Student removed.', 'success');
            fetchAndDraw();
          } catch (err) {
            SF.toast(err.message, 'error');
          }
        });
      });
    };

    let t;
    document.getElementById('stu-search').addEventListener('input', (e) => {
      search = e.target.value.trim();
      clearTimeout(t);
      t = setTimeout(fetchAndDraw, 250);
    });
    fetchAndDraw();
  }

  function openAddStudentModal() {
    SF.openModal({
      title: 'Register Student',
      bodyHtml: `
        <form id="add-stu-form" class="form-grid">
          <div id="as-err" class="form-error hidden"></div>
          <div class="field">
            <label for="as-name">Full Name</label>
            <input id="as-name" name="full_name" class="input" required placeholder="e.g. Samuel Okonkwo" />
          </div>
          <div class="form-row">
            <div class="field">
              <label for="as-email">Email Address</label>
              <input id="as-email" name="email" type="email" class="input" required placeholder="student@school.edu" />
            </div>
            <div class="field">
              <label for="as-code">Student ID <span class="muted">(optional)</span></label>
              <input id="as-code" name="student_code" class="input mono" placeholder="e.g. 2026/042" />
            </div>
          </div>
          <div class="field">
            <label for="as-pw">Initial Password</label>
            <input id="as-pw" name="password" type="text" class="input mono" required minlength="6" placeholder="Minimum 6 characters" />
            <span class="field-hint">Share this password securely with the student so they can sign in and change it.</span>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="as-save">Add Student</button>
      `,
      onMount: (dlg, close) => {
        dlg.querySelector('#as-save').addEventListener('click', async () => {
          const errBox = dlg.querySelector('#as-err');
          errBox.classList.add('hidden');
          const payload = Object.fromEntries(new FormData(dlg.querySelector('#add-stu-form')).entries());
          try {
            await SF.api('/api/admin/students', { method: 'POST', body: payload });
            SF.toast('Student added to your workspace.', 'success');
            close();
            loadStudents();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
          }
        });
      },
    });
  }

  async function openStudentProfileModal(studentId) {
    const [detail, exams] = await Promise.all([
      SF.api(`/api/admin/students/${studentId}`),
      ensureExams(),
    ]);
    const st = detail.student;

    SF.openModal({
      title: st.full_name,
      wide: true,
      bodyHtml: `
        <div class="stack-lg">
          <div class="row-between" style="flex-wrap:wrap">
            <div class="stack-sm" style="gap:2px">
              <div class="text-sm">${SF.esc(st.email)}</div>
              <div class="text-xs muted">Student ID: <span class="mono">${SF.esc(st.student_code || '—')}</span> · Joined ${SF.fmtDate(st.created_at)}</div>
            </div>
            <label class="checkbox-row">
              <input type="checkbox" id="sp-active" ${st.is_active ? 'checked' : ''} />
              <span>Account active</span>
            </label>
          </div>

          <div class="divider"></div>

          <div class="stack-sm">
            <h4>Examination History</h4>
            ${detail.attempts.length === 0 ? `<p class="text-sm muted">No examination attempts recorded yet.</p>` : `
              <div class="table-wrap card">
                <table class="data-table">
                  <thead>
                    <tr><th>Exam</th><th>#</th><th>Score</th><th>Status</th><th>Monitoring</th><th></th></tr>
                  </thead>
                  <tbody>
                    ${detail.attempts.map((a) => `
                      <tr>
                        <td>
                          <div class="fw-600">${SF.esc(a.exam_title)}</div>
                          <div class="text-xs muted">${SF.esc(a.subject_name)}</div>
                        </td>
                        <td class="mono">${a.attempt_number}</td>
                        <td class="mono">${a.status === 'in_progress' ? '—' : `${a.score_percent}%`}</td>
                        <td>${a.status === 'in_progress' ? '<span class="badge badge-info">In progress</span>' : (a.passed ? '<span class="badge badge-success">Passed</span>' : '<span class="badge badge-danger">Failed</span>')}</td>
                        <td>${SF.reviewBadge(a)}</td>
                        <td class="table-actions">
                          <button class="btn btn-ghost btn-sm" data-sp-att="${a.id}">Inspect</button>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>

          ${exams.length > 0 ? `
            <div class="card card-pad" style="background:var(--bg)">
              <div class="row-between" style="flex-wrap:wrap">
                <div>
                  <strong class="text-sm">Authorise Retake</strong>
                  <p class="text-xs muted">Allow this student to sit an examination again while keeping prior records intact.</p>
                </div>
                <div class="row" style="gap:8px">
                  <select id="sp-retake-exam" class="select" style="width:auto;min-width:190px">
                    ${exams.map((e) => `<option value="${e.id}">${SF.esc(e.title)}</option>`).join('')}
                  </select>
                  <button type="button" class="btn btn-soft btn-sm" id="sp-retake-btn">${SF.icons.refresh} Authorise</button>
                </div>
              </div>
            </div>
          ` : ''}

          <div class="stack-sm">
            <h4>Violation History (${detail.violations.length})</h4>
            ${detail.violations.length === 0 ? `<p class="text-sm muted">No browser monitoring notices recorded.</p>` : `
              <div class="timeline">
                ${detail.violations.map((v) => `
                  <div class="timeline-item">
                    <span class="timeline-dot"></span>
                    <div style="flex:1">
                      <div class="row-between">
                        <strong class="text-sm">${SF.esc(SF.violationLabel(v.type))}</strong>
                        <span class="text-xs muted mono">${SF.fmtDate(v.occurred_at)}</span>
                      </div>
                      <div class="text-xs muted">${SF.esc(v.exam_title)}${v.details ? ` — ${SF.esc(v.details)}` : ''}</div>
                    </div>
                  </div>
                `).join('')}
              </div>
            `}
          </div>

          <div class="row-between" style="flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--border)">
            <div class="row" style="flex:1;min-width:220px">
              <input id="sp-new-pw" type="password" class="input" placeholder="Reset password (min 6 chars)" style="max-width:230px" />
              <button type="button" class="btn btn-secondary btn-sm" id="sp-pw-btn">Reset Password</button>
            </div>
          </div>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
      onMount: (dlg) => {
        dlg.querySelector('#sp-active').addEventListener('change', async (e) => {
          try {
            await SF.api(`/api/admin/students/${st.id}`, { method: 'PUT', body: { is_active: e.target.checked } });
            SF.toast(e.target.checked ? 'Student activated.' : 'Student deactivated.', 'success');
            if (currentTab === 'students') loadStudents();
          } catch (err) {
            SF.toast(err.message, 'error');
          }
        });
        dlg.querySelector('#sp-retake-btn')?.addEventListener('click', async () => {
          const examId = Number(dlg.querySelector('#sp-retake-exam').value);
          try {
            await SF.api('/api/admin/retakes', { method: 'POST', body: { exam_id: examId, student_id: st.id } });
            SF.toast('Retake authorised for student.', 'success');
          } catch (err) {
            SF.toast(err.message, 'error');
          }
        });
        dlg.querySelector('#sp-pw-btn')?.addEventListener('click', async () => {
          const pw = dlg.querySelector('#sp-new-pw').value;
          try {
            await SF.api(`/api/admin/students/${st.id}`, { method: 'PUT', body: { new_password: pw } });
            dlg.querySelector('#sp-new-pw').value = '';
            SF.toast('Student password updated.', 'success');
          } catch (err) {
            SF.toast(err.message, 'error');
          }
        });
        dlg.querySelectorAll('[data-sp-att]').forEach((b) => {
          b.addEventListener('click', () => openAttemptDetailModal(Number(b.dataset.spAtt)));
        });
      },
    });
  }

  // ==================== RESULTS & MONITORING ====================
  async function loadResults(opts = {}) {
    let filterExam = opts.examId ? String(opts.examId) : '';
    let filterSub = '';
    let filterFlagged = Boolean(opts.flaggedOnly);
    let filterSearch = '';

    renderShell('Results & Review', '<div class="muted">Loading results…</div>',
      `<a class="btn btn-secondary btn-sm" id="top-export-csv" href="/api/admin/results/export">${SF.icons.download} Export CSV</a>`);

    const [subjects, exams] = await Promise.all([ensureSubjects(), ensureExams()]);

    document.getElementById('admin-content').innerHTML = `
      <div class="stats-grid" id="res-stats"></div>
      <div class="toolbar">
        <div class="toolbar-group">
          <input id="res-search" class="input search-input" type="search" placeholder="Search student or exam…" />
          <select id="res-sub" class="select" style="width:auto;min-width:155px">
            <option value="">All subjects</option>
            ${subjects.map((s) => `<option value="${s.id}">${SF.esc(s.name)}</option>`).join('')}
          </select>
          <select id="res-exam" class="select" style="width:auto;min-width:185px">
            <option value="">All examinations</option>
            ${exams.map((e) => `<option value="${e.id}" ${String(e.id) === filterExam ? 'selected' : ''}>${SF.esc(e.title)}</option>`).join('')}
          </select>
          <label class="checkbox-row" style="margin-left:4px">
            <input type="checkbox" id="res-flagged" ${filterFlagged ? 'checked' : ''} />
            <span class="text-sm">Flagged only</span>
          </label>
        </div>
      </div>
      <div class="card" id="res-table-wrap"><div class="card-pad muted">Loading…</div></div>
    `;

    const fetchAndDraw = async () => {
      const p = new URLSearchParams();
      if (filterExam) p.set('exam_id', filterExam);
      if (filterSub) p.set('subject_id', filterSub);
      if (filterFlagged) p.set('flagged', '1');
      if (filterSearch) p.set('search', filterSearch);

      const exportBtn = document.getElementById('top-export-csv');
      if (exportBtn) exportBtn.href = `/api/admin/results/export${filterExam ? `?exam_id=${encodeURIComponent(filterExam)}` : ''}`;

      const data = await SF.api(`/api/admin/results?${p.toString()}`);
      const s = data.summary;
      cachedFlaggedCount = s.pending_review_count;

      document.getElementById('res-stats').innerHTML = `
        <div class="stat-card">
          <div class="stat-label">Submissions</div>
          <div class="stat-value">${s.completed_count}</div>
          <div class="stat-sub">${s.total_attempts} total attempt${s.total_attempts === 1 ? '' : 's'}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Average Score</div>
          <div class="stat-value">${s.avg_score}%</div>
          <div class="stat-sub">Range: ${s.lowest_score}% – ${s.highest_score}%</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Pass Rate</div>
          <div class="stat-value">${s.pass_rate}%</div>
          <div class="stat-sub">Based on exam pass mark</div>
        </div>
        <div class="stat-card ${s.pending_review_count > 0 ? 'flagged' : ''}">
          <div class="stat-label">Pending Review</div>
          <div class="stat-value">${s.pending_review_count}</div>
          <div class="stat-sub">${s.flagged_count} flagged overall</div>
        </div>
      `;

      const wrap = document.getElementById('res-table-wrap');
      if (data.attempts.length === 0) {
        wrap.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon">${SF.icons.barChart}</div>
            <h4>No matching attempts</h4>
            <p>Adjust your filters or wait for students to submit their examinations.</p>
          </div>
        `;
        return;
      }

      wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Examination</th>
                <th>Score</th>
                <th>Result</th>
                <th>Monitoring</th>
                <th>Submitted</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${data.attempts.map((a) => `
                <tr>
                  <td>
                    <div class="fw-600">${SF.esc(a.student_name)}</div>
                    <div class="text-xs muted">${SF.esc(a.student_code || a.student_email)}</div>
                  </td>
                  <td>
                    <div>${SF.esc(a.exam_title)}</div>
                    <div class="text-xs muted">${SF.esc(a.subject_name)} · Attempt #${a.attempt_number}</div>
                  </td>
                  <td class="mono">${a.status === 'in_progress' ? '—' : `${a.score_percent}% <span class="text-xs muted">(${a.score_marks}/${a.total_marks})</span>`}</td>
                  <td>
                    ${a.status === 'in_progress'
                      ? '<span class="badge badge-info">In progress</span>'
                      : a.passed
                        ? '<span class="badge badge-success">Passed</span>'
                        : '<span class="badge badge-danger">Failed</span>'}
                    ${a.status === 'auto_submitted' ? '<span class="badge badge-neutral" style="margin-left:4px">Auto</span>' : ''}
                  </td>
                  <td>${SF.reviewBadge(a)}</td>
                  <td class="text-xs muted mono">${a.submitted_at ? SF.fmtDate(a.submitted_at) : 'In progress'}</td>
                  <td class="table-actions">
                    <button class="btn btn-soft btn-sm" data-open-att="${a.id}">${SF.icons.eye} Review</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;

      wrap.querySelectorAll('[data-open-att]').forEach((b) => {
        b.addEventListener('click', () => openAttemptDetailModal(Number(b.dataset.openAtt), fetchAndDraw));
      });
    };

    let t;
    document.getElementById('res-search').addEventListener('input', (e) => {
      filterSearch = e.target.value.trim();
      clearTimeout(t);
      t = setTimeout(fetchAndDraw, 250);
    });
    document.getElementById('res-sub').addEventListener('change', (e) => { filterSub = e.target.value; fetchAndDraw(); });
    document.getElementById('res-exam').addEventListener('change', (e) => { filterExam = e.target.value; fetchAndDraw(); });
    document.getElementById('res-flagged').addEventListener('change', (e) => { filterFlagged = e.target.checked; fetchAndDraw(); });

    fetchAndDraw();
  }

  async function openAttemptDetailModal(attemptId, onSaved = null) {
    const data = await SF.api(`/api/admin/attempts/${attemptId}`);
    const a = data.attempt;
    const questions = data.questions || [];
    const violations = data.violations || [];

    SF.openModal({
      title: `${a.student_name} — ${a.exam_title}`,
      wide: true,
      bodyHtml: `
        <div class="stack-lg">
          <div class="brief-specs" style="margin:0">
            <div class="brief-spec"><span>Score</span><strong>${a.status === 'in_progress' ? '—' : `${a.score_percent}%`}</strong></div>
            <div class="brief-spec"><span>Marks</span><strong>${a.score_marks} / ${a.total_marks}</strong></div>
            <div class="brief-spec"><span>Time Taken</span><strong>${SF.fmtDurationBetween(a.started_at, a.submitted_at)}</strong></div>
            <div class="brief-spec"><span>Notices</span><strong>${violations.length}</strong></div>
          </div>

          <div class="card card-pad" style="background:var(--bg)">
            <div class="stack-sm">
              <div class="row-between">
                <strong>Monitoring Review &amp; History</strong>
                ${SF.reviewBadge(a)}
              </div>
              <p class="text-xs muted">Browser monitoring notices can occasionally be triggered unintentionally (e.g., system notifications or brief window shifts). Review the timestamps below before taking action.</p>

              ${violations.length === 0 ? `<div class="text-sm text-accent">No browser focus changes recorded during this attempt.</div>` : `
                <div class="timeline" style="margin:6px 0">
                  ${violations.map((v, i) => `
                    <div class="timeline-item">
                      <span class="timeline-dot ${i >= 2 ? 'severe' : ''}"></span>
                      <div style="flex:1">
                        <div class="row-between">
                          <strong class="text-sm">#${i + 1} · ${SF.esc(SF.violationLabel(v.type))}</strong>
                          <span class="text-xs muted mono">${SF.fmtDate(v.occurred_at)}</span>
                        </div>
                        ${v.details ? `<div class="text-xs muted">${SF.esc(v.details)}</div>` : ''}
                      </div>
                    </div>
                  `).join('')}
                </div>
              `}

              <div class="form-row" style="margin-top:6px">
                <div class="field">
                  <label for="rev-status">Review Status</label>
                  <select id="rev-status" class="select">
                    <option value="none" ${a.review_status === 'none' ? 'selected' : ''}>Clear / No action needed</option>
                    <option value="pending" ${a.review_status === 'pending' ? 'selected' : ''}>Flagged — Pending review</option>
                    <option value="cleared" ${a.review_status === 'cleared' ? 'selected' : ''}>Cleared after review</option>
                    <option value="reviewed" ${a.review_status === 'reviewed' ? 'selected' : ''}>Reviewed (notes recorded)</option>
                  </select>
                </div>
                <div class="field">
                  <label for="rev-note">Administrator Note</label>
                  <input id="rev-note" class="input" value="${SF.esc(a.review_note || '')}" placeholder="Optional review note…" />
                </div>
              </div>
              <div class="row-wrap" style="justify-content:space-between;margin-top:4px">
                <button type="button" class="btn btn-soft btn-sm" id="rev-retake">${SF.icons.refresh} Authorise Retake</button>
                <button type="button" class="btn btn-primary btn-sm" id="rev-save">Save Review Decision</button>
              </div>
            </div>
          </div>

          <div class="stack-sm">
            <h4>Answer Script Breakdown (${questions.length} questions)</h4>
            ${questions.map((q) => `
              <div class="q-item" style="padding:14px 16px">
                <div class="row-between">
                  <strong class="text-sm">Q${q.number}. ${SF.esc(q.prompt)}</strong>
                  ${q.selected_key
                    ? (q.is_correct ? `<span class="badge badge-success">+${q.marks}</span>` : `<span class="badge badge-danger">0 / ${q.marks}</span>`)
                    : `<span class="badge badge-neutral">Unanswered</span>`}
                </div>
                <div class="q-options-grid">
                  ${q.options.map((opt) => {
                    let cls = '';
                    if (opt.key === q.correct_key) cls = 'correct';
                    else if (opt.key === q.selected_key && !q.is_correct) cls = 'wrong';
                    return `<div class="q-opt ${cls}"><span class="q-opt-key">${SF.esc(opt.display_label)}.</span><span>${SF.esc(opt.text)}${opt.key === q.selected_key ? ' <strong>(chosen)</strong>' : ''}</span></div>`;
                  }).join('')}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
      onMount: (dlg, close) => {
        dlg.querySelector('#rev-save').addEventListener('click', async () => {
          try {
            await SF.api(`/api/admin/attempts/${a.id}/review`, {
              method: 'PUT',
              body: {
                review_status: dlg.querySelector('#rev-status').value,
                review_note: dlg.querySelector('#rev-note').value.trim(),
              },
            });
            SF.toast('Review decision saved.', 'success');
            if (typeof onSaved === 'function') onSaved();
            else if (currentTab === 'overview') loadOverview();
            close();
          } catch (err) {
            SF.toast(err.message, 'error');
          }
        });
        dlg.querySelector('#rev-retake').addEventListener('click', async () => {
          try {
            await SF.api('/api/admin/retakes', {
              method: 'POST',
              body: { exam_id: a.exam_id, student_id: a.student_id },
            });
            SF.toast('Retake authorised for this student.', 'success');
          } catch (err) {
            SF.toast(err.message, 'error');
          }
        });
      },
    });
  }

  // ==================== SETTINGS ====================
  async function loadSettings() {
    renderShell('Workspace Settings', '<div class="muted">Loading settings…</div>');
    const data = await SF.api('/api/admin/settings');
    const adm = data.admin;
    SF.state.user = adm;

    document.getElementById('admin-content').innerHTML = `
      <div class="notice notice-accent">
        ${SF.icons.shield}
        <div><strong>Private Workspace Guarantee:</strong> All subjects, questions, examinations, students, scores, and monitoring records you create are isolated to your administrator account (<span class="mono">${SF.esc(adm.workspace_code)}</span>) at the database level. No other administrator can view or modify your data.</div>
      </div>

      <div class="split-grid-equal">
        <section class="card">
          <div class="card-header"><h3>Administrator Profile &amp; Workspace</h3></div>
          <div class="card-body">
            <form id="set-profile" class="form-grid">
              <div id="set-prof-msg" class="hidden"></div>
              <div class="field">
                <label for="sp-name">Full Name</label>
                <input id="sp-name" name="full_name" class="input" required value="${SF.esc(adm.full_name)}" />
              </div>
              <div class="field">
                <label for="sp-email">Administrator Email</label>
                <input id="sp-email" name="email" type="email" class="input" required value="${SF.esc(adm.email)}" />
              </div>
              <div class="field">
                <label for="sp-ws">Workspace / Institution Name</label>
                <input id="sp-ws" name="workspace_name" class="input" required value="${SF.esc(adm.workspace_name)}" />
              </div>
              <button type="submit" class="btn btn-primary" style="align-self:flex-start">Save Profile</button>
            </form>
          </div>
        </section>

        <div class="stack">
          <section class="card">
            <div class="card-header"><h3>Student Enrollment Code</h3></div>
            <div class="card-body stack">
              <div class="row-wrap">
                <span class="invite-code-box" id="set-ws-code">${SF.esc(adm.workspace_code)}</span>
                <button type="button" class="btn btn-secondary btn-sm" id="set-copy-link">${SF.icons.copy} Copy Invite Link</button>
              </div>
              <p class="text-xs muted">Regenerating creates a new code for future students. Students already enrolled remain linked to your workspace.</p>
              <button type="button" class="btn btn-danger-outline btn-sm" id="set-regen" style="align-self:flex-start">${SF.icons.refresh} Regenerate Code</button>
            </div>
          </section>

          <section class="card">
            <div class="card-header"><h3>Change Password</h3></div>
            <div class="card-body">
              <form id="set-pw" class="form-grid">
                <div id="set-pw-msg" class="hidden"></div>
                <div class="field">
                  <label for="cpw">Current Password</label>
                  <input id="cpw" name="current_password" type="password" class="input" required />
                </div>
                <div class="field">
                  <label for="npw">New Password</label>
                  <input id="npw" name="new_password" type="password" class="input" required minlength="8" placeholder="At least 8 characters" />
                </div>
                <button type="submit" class="btn btn-secondary" style="align-self:flex-start">Update Password</button>
              </form>
            </div>
          </section>
        </div>
      </div>
    `;

    document.getElementById('set-profile').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('set-prof-msg');
      const payload = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await SF.api('/api/admin/settings', { method: 'PUT', body: payload });
        SF.state.user = res.admin;
        msg.className = 'form-success';
        msg.textContent = 'Profile and workspace settings saved.';
        SF.toast('Settings saved.', 'success');
      } catch (err) {
        msg.className = 'form-error';
        msg.textContent = err.message;
      }
    });

    document.getElementById('set-copy-link').addEventListener('click', () => SF.copyText(inviteUrl(), 'Student invite link copied!'));

    document.getElementById('set-regen').addEventListener('click', async () => {
      const ok = await SF.confirmDialog({
        title: 'Regenerate workspace code?',
        message: 'Previous invite links will no longer accept new student registrations. Existing students remain unaffected.',
        confirmText: 'Regenerate',
        danger: true,
      });
      if (!ok) return;
      try {
        const res = await SF.api('/api/admin/settings/regenerate-code', { method: 'POST' });
        SF.state.user = res.admin;
        SF.toast('Workspace code updated.', 'success');
        loadSettings();
      } catch (err) {
        SF.toast(err.message, 'error');
      }
    });

    document.getElementById('set-pw').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('set-pw-msg');
      const payload = Object.fromEntries(new FormData(e.target).entries());
      try {
        await SF.api('/api/admin/settings/password', { method: 'PUT', body: payload });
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

  SF.admin = admin;
})(window.SF);
