// JavaScript source code

const SUPABASE_URL = 'https://tzslxobwueqwecxpowqm.supabase.co';
const SUPABASE_KEY = 'sb_publishable_tcGF06S2ICA4NNw7T0S0xw_aRee02qV';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let selectedDocIntervals = new Set();
let currentUser = null;
let currentClassId = null;
let studentIds = [];
const saveTimers = new Map();
const dirtyDays = new Map();
let saveRevision = 0;
let rosterSaving = false;
let activeBatches = 0;
let flushingSaves = false;
let loggingOut = false;
const SAVE_DEBOUNCE_MS = 500;
const UNDO_LIMIT = 20;
const DOCUMENT_OVERDUE_DAYS = 15;
let undoStack = [];
let searchQuery = '';
let selectedStudents = new Set();
let studentNotes = {};
let classGroups = [];
let studentGroups = {};
let studentHomeschooled = {};
let isProfiled = false;
let groupActiveQuarter = 0;
let activeQuarterTab = 0;
let docActiveQuarter = 0;

const REASONS = {
  '': { label: 'Присутствует', emoji: '✅', cls: '' },
  'medical': { label: 'По болезни (мед. справка)', emoji: '🏥', cls: 'medical' },
  'health_admin': { label: 'По состоянию здоровья (с разр. мед. работника/админ.)', emoji: '🩺', cls: 'health-admin' },
  'parents_family': { label: 'Заявление родителей (семейные)', emoji: '📄', cls: 'parents-family' },
  'parents_health': { label: 'Заявление родителей (по здоровью)', emoji: '📋', cls: 'parents-health' },
  'survey': { label: 'Посещение врача, медосмотр', emoji: '👨‍⚕️', cls: 'survey' },
  'sport': { label: 'Соревнования', emoji: '🏆', cls: 'sport' },
  'cultural': { label: 'Культ-массовые', emoji: '🎭', cls: 'cultural' },
  'ozdorovlenie': { label: 'Санаторий', emoji: '🌿', cls: 'ozdorovlenie' },
  'norespect': { label: 'Без уважительной', emoji: '⚠️', cls: 'norespect' },
  'other': { label: 'Другие уважительные', emoji: '❓', cls: 'other' }
};
const REASON_KEYS = ['medical', 'health_admin', 'parents_family', 'parents_health', 'survey', 'sport', 'cultural', 'ozdorovlenie', 'norespect', 'other'];
const MEDICAL_REASONS = {
  'cold': 'Простудные', 'infectious': 'Инфекционные', 'skin': 'Кожные',
  'injury': 'Травмы', 'hospital': 'Больница', 'examination': 'Обследование'
};

const LS_THEME = 'attendance_theme_v1';
const LS_ACCENT = 'attendance_accent_v1';
const { todayStr, formatDate, formatDateRu, dateRange, dowOf, escapeHtml, readPages, errorMessage, REPORT_CONSECUTIVE_DAYS, REPORT_LONG_ABSENCE_DAYS } = window.AttendanceCommon;

let students = [];
let absences = {};
let schedule = { 0:0, 1:7, 2:7, 3:7, 4:7, 5:7, 6:0 };
let excludedDates = [];
let specialDays = [];
let quarters = [];
let className = '';
let expandedRows = new Set();
let lastReport1 = null;
let lastReport2 = null;

const dateInput = document.getElementById('date');
const tbody = document.getElementById('tbody');
const statsEl = document.getElementById('stats');
const miniCalEl = document.getElementById('miniCalendar');
const statusDot = document.getElementById('statusDot');
const saveStatus = document.getElementById('saveStatus');

function defaultQuarters() {
  const now = new Date();
  const y = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  const defaultSched = { 0:0, 1:7, 2:7, 3:7, 4:7, 5:7, 6:0 };
  return [
    { name: '1 четверть', from: `${y}-09-01`, to: `${y}-10-31`, schedule: { ...defaultSched } },
    { name: '2 четверть', from: `${y}-11-09`, to: `${y}-12-24`, schedule: { ...defaultSched } },
    { name: '3 четверть', from: `${y+1}-01-11`, to: `${y+1}-03-20`, schedule: { ...defaultSched } },
    { name: '4 четверть', from: `${y+1}-03-29`, to: `${y+1}-05-31`, schedule: { ...defaultSched } }
  ];
}



function getSpecialDay(dateStr) {
  return specialDays.find(s => s.date === dateStr);
}

function getQuarterIndexForDate(dateStr) {
  return quarters.findIndex(q => dateStr >= q.from && dateStr <= q.to);
}

function getDayLessons(dateStr, studentId = null) {
  const dow = dowOf(dateStr);
  const sp = getSpecialDay(dateStr);
  
  if (dow === 0 || dow === 6 || excludedDates.includes(dateStr)) {
     if (!sp) return 0;
  }

  let baseLessons = 7;
  const q = quarters.find(q => dateStr >= q.from && dateStr <= q.to);
  if (q && q.schedule && q.schedule[dow] !== undefined) {
    baseLessons = q.schedule[dow];
  } else if (schedule[dow] !== undefined) {
    baseLessons = schedule[dow];
  }

  if (isProfiled && studentId && studentGroups[studentId]) {
    const grp = classGroups.find(g => g.id === studentGroups[studentId]);
    let grpLessons = 7; 
    if (grp && grp.schedules) {
      const qIdx = getQuarterIndexForDate(dateStr);
      if (qIdx !== -1 && grp.schedules[qIdx]) {
        const sched = grp.schedules[qIdx];
        if (sched[dow] !== undefined) grpLessons = sched[dow];
      }
    }
    return sp ? Math.min(sp.lessons, grpLessons) : grpLessons;
  }

  return sp ? Math.min(sp.lessons, baseLessons) : baseLessons;
}

function isEducationDay(dateStr) {
  return getDayLessons(dateStr) > 0;
}

function setTheme(theme) {
  if (theme === 'auto') {
    const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.body.classList.toggle('light-theme', !isDark);
  } else {
    document.body.classList.toggle('light-theme', theme === 'light');
  }
  document.querySelectorAll('.theme-btn').forEach((btn, i) => {
    const labels = ['dark', 'light', 'auto'];
    btn.classList.toggle('active', labels[i] === theme);
  });
  localStorage.setItem(LS_THEME, theme);
}

function normalizeRgb(rgbStr) {
  const [r, g, b] = String(rgbStr).split(',').map(s => s.trim());
  return `rgb(${r}, ${g}, ${b})`;
}

function setAccent(hex, rgbStr) {
  document.documentElement.style.setProperty('--primary', hex);
  document.documentElement.style.setProperty('--primary-rgb', rgbStr);
  document.documentElement.style.setProperty('--primary-hover', hex);
  document.documentElement.style.setProperty('--primary-dark', hex);
  localStorage.setItem(LS_ACCENT, JSON.stringify({ hex, rgbStr }));
  const target = normalizeRgb(rgbStr).replace(/\s/g, '');
  const targetRgba = `rgba(${target.slice(4, -1)},1)`;
  document.querySelectorAll('.color-dot').forEach(dot => {
    const current = getComputedStyle(dot).backgroundColor.replace(/\s/g, '');
    dot.classList.toggle('active', current === target || current === targetRgba);
  });
}

function loadPrefs() {
  let th = localStorage.getItem(LS_THEME) || 'light';
  const isNewYearSeason = document.body.classList.contains('newyear');
  if (isNewYearSeason && (!localStorage.getItem(LS_THEME) || localStorage.getItem(LS_THEME) === 'auto')) th = 'dark';
  let ac = null;
  try { ac = JSON.parse(localStorage.getItem(LS_ACCENT) || 'null'); } catch (e) { ac = null; }
  setTheme(th);
  if (ac && ac.hex && ac.rgbStr) setAccent(ac.hex, ac.rgbStr);
}

let searchDebounce = null;
function onSearch() {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => {
    const q = document.getElementById('searchInput').value.toLowerCase().trim();
    if (q === searchQuery) return;
    searchQuery = q;
    render();
  }, 200);
}

async function doLogin() {
  const email = document.getElementById('loginEmail').value.trim();
  const pass = document.getElementById('loginPass').value;
  const err = document.getElementById('loginErr');
  const btn = document.getElementById('loginBtn');
  err.textContent = '';
  if (!email || !pass) { err.textContent = 'Введите email и пароль'; return; }
  btn.disabled = true; btn.textContent = 'Вход…';
  const { data, error } = await sb.auth.signInWithPassword({ email, password: pass });
  btn.disabled = false; btn.textContent = 'Войти';
  if (error) { err.textContent = error.message; return; }
  if (!data || !data.user) { err.textContent = 'Не удалось получить пользователя'; return; }
  await afterLogin(data.user);
}

async function doLogout() {
  if (loggingOut || rosterSaving) return;
  loggingOut = true;
  const container = document.querySelector('.container');
  container.inert = true;
  try {
    if (!await flushPendingSaves()) { toast('Есть несохранённые изменения. Повторите сохранение перед выходом.'); return; }
    const { error } = await sb.auth.signOut();
    if (error) { toast(errorMessage(error)); return; }
  } catch (error) { toast(errorMessage(error)); return; }
  finally { loggingOut = false; container.inert = false; }
  clearTimeout(searchDebounce); searchDebounce = null;
  currentUser = null; currentClassId = null; studentIds = []; students = []; absences = {}; studentNotes = {};
  selectedDocIntervals.clear(); currentDocDateTarget = null;
  undoStack = []; searchQuery = ''; selectedStudents.clear(); expandedRows.clear();
  schedule = { 0:0, 1:7, 2:7, 3:7, 4:7, 5:7, 6:0 }; excludedDates = []; specialDays = []; quarters = []; className = '';
  classGroups = []; studentGroups = {}; studentHomeschooled = {}; isProfiled = false;
  lastReport1 = null; lastReport2 = null;
  activeSaves = 0; lastSaveError = false; saveChains.clear();
  for (const id of ['report1Output','report2Output','yearOutput','documentsListTbody','tbody']) { const el = document.getElementById(id); if (el) el.replaceChildren(); }
  statusDot.className = 'status-dot connected'; saveStatus.textContent = '';
  const selectAll = document.getElementById('selectAll'); if (selectAll) selectAll.checked = false;
  updateBulkPanel(); updateHeader();
  document.getElementById('loginScreen').style.display = 'flex';
  document.querySelector('.container').style.display = 'none';
}

function openPasswordModal() {
  document.getElementById('newPassInput').value = '';
  document.getElementById('passwordBackdrop').classList.add('open');
}

async function saveNewPassword() {
  const p = document.getElementById('newPassInput').value;
  if (p.length < 6) { alert('Пароль должен быть минимум 6 символов'); return; }
  const { error } = await sb.auth.updateUser({ password: p });
  if (error) { alert(error.message); return; }
  document.getElementById('passwordBackdrop').classList.remove('open');
  toast('Пароль успешно изменён');
  await logAction('Смена пароля');
}

async function afterLogin(user) {
  currentUser = user;
  const { data: cls, error } = await sb.from('classes').select('*').eq('owner_id', user.id).order('id').limit(1);
  if (error) { toast(error.message); return; }

  let classRow;
  if (!cls || !cls.length) {
    const { data: nc, error: e2 } = await sb.from('classes').insert({ owner_id: user.id, name: '' }).select().single();
    if (e2) { toast(e2.message); return; }
    classRow = nc;
    const { error: e3 } = await sb.from('class_settings').insert({ class_id: classRow.id });
    if (e3) toast('Не удалось создать настройки класса: ' + e3.message);
  } else { classRow = cls[0]; }

  currentClassId = classRow.id;
  className = classRow.name || '';

  if (!await loadAll()) {
    document.getElementById('loginErr').textContent = 'Не удалось полностью загрузить журнал. Повторите вход.';
    currentClassId = null;
    return;
  }

  document.getElementById('loginScreen').style.display = 'none';
  document.querySelector('.container').style.display = '';
  document.getElementById('userEmail').textContent = user.email;
  
  const today = todayStr();
  const startDay = isEducationDay(today) ? today : getLastEducationDay(today);
  dateInput.value = startDay;
  
  updateHeader();
  render();
  refreshQuarterSelect();
  initReportDates();
  loadSettingsForm();
  updateReport1Badge();
  updateReport2Badge();

  if (!isEducationDay(today)) {
    setTimeout(() => toast(`Сегодня выходной. Открыт последний учебный день: ${formatDateRu(startDay)}`), 800);
  }
}

async function loadAll() {
  statusDot.className = 'status-dot connected';

  const { data: st, error: stErr } = await readPages(() => sb.from('students').select('id, full_name, position, note, group_id, is_homeschooled').eq('class_id', currentClassId).order('position').order('id'));
  if (stErr) {
    toast('Ошибка загрузки учеников: ' + stErr.message);
    return false;
  } else {
    students = (st || []).map(r => r.full_name);
    studentIds = (st || []).map(r => r.id);
    studentNotes = {}; studentGroups = {}; studentHomeschooled = {};
    (st || []).forEach(r => { 
      if (r.note) studentNotes[r.id] = r.note; 
      if (r.group_id) studentGroups[r.id] = r.group_id;
      if (r.is_homeschooled) studentHomeschooled[r.id] = true;
    });
  }

  absences = {};
  if (studentIds.length) {
    const { data: ab, error: abErr } = await readPages(() => sb.from('absences').select('*').in('student_id', studentIds).order('id'));
    if (abErr) { toast('Ошибка загрузки пропусков: ' + errorMessage(abErr)); return false; } 
    else {
      const idToIdx = new Map();
      studentIds.forEach((id, i) => idToIdx.set(String(id), i));
      (ab || []).forEach(a => {
        const idx = idToIdx.get(String(a.student_id));
        if (idx === undefined) return;
        if (!absences[a.date]) absences[a.date] = {};
        absences[a.date][idx] = {
          reason: a.reason, full: a.is_full_day !== false,
          from: a.lesson_from, to: a.lesson_to,
          comment: a.comment || '', medical_reason: a.medical_reason || '',
          doc: a.is_document_provided || false,
          docDate: a.document_date || null, // <--- ДОБАВИЛ
          archived: a.is_document_archived || false
        };
      });
    }
  }

  const { data: cfg, error: cfgErr } = await sb.from('class_settings').select('*').eq('class_id', currentClassId).maybeSingle();
  if (cfgErr) { toast('Ошибка загрузки настроек: ' + errorMessage(cfgErr)); return false; } 
  else if (cfg) {
    schedule = cfg.schedule || schedule;
    quarters = (Array.isArray(cfg.quarters) && cfg.quarters.length === 4) ? cfg.quarters : defaultQuarters();
    excludedDates = Array.isArray(cfg.excluded_dates) ? cfg.excluded_dates : [];
    specialDays = Array.isArray(cfg.special_days) ? cfg.special_days : [];
    isProfiled = cfg.is_profiled || false;
  }

  if (!quarters.length) quarters = defaultQuarters();
  if (!Object.keys(schedule).length) schedule = { 0:0, 1:7, 2:7, 3:7, 4:7, 5:7, 6:0 };

  const { data: grps, error: groupError } = await readPages(() => sb.from('class_groups').select('*').eq('class_id', currentClassId).order('id'));
  if (groupError) { toast('Ошибка загрузки групп: ' + errorMessage(groupError)); return false; }
  classGroups = grps || [];
  return true;
}

let activeSaves = 0;
let lastSaveError = false;
const saveChains = new Map();
function refreshSaveStatus() {
  const retry = document.getElementById('retrySaveBtn');
  if (retry) retry.hidden = activeSaves > 0 || activeBatches > 0 || flushingSaves || !dirtyDays.size;
  if (activeSaves || activeBatches || flushingSaves) { statusDot.className = 'status-dot saving'; saveStatus.textContent = 'Сохранение...'; }
  else if (dirtyDays.size) {
    statusDot.className = lastSaveError ? 'status-dot save-error' : 'status-dot saving';
    saveStatus.textContent = lastSaveError ? 'Ошибка: изменения не сохранены' : 'Есть несохранённые изменения';
  } else {
    statusDot.className = 'status-dot connected';
    saveStatus.textContent = '✓ Сохранено';
  }
}
function beginSave() { activeSaves++; refreshSaveStatus(); }
function endSave(ok) {
  activeSaves = Math.max(0, activeSaves - 1);
  if (!ok) lastSaveError = true;
  else if (!dirtyDays.size) lastSaveError = false;
  refreshSaveStatus();
}
async function saveAbsencesForDay(day) {
  if (!currentClassId || !currentUser || !day) return false;
  if (saveTimers.has(day)) { clearTimeout(saveTimers.get(day)); saveTimers.delete(day); }
  const revision = ++saveRevision;
  dirtyDays.set(day, revision);
  const ids = studentIds.slice();
  const data = structuredClone(absences[day] || {});
  const classId = currentClassId, userId = currentUser.id;
  const prev = saveChains.get(day) || Promise.resolve();
  const next = prev.catch(() => false).then(async () => {
    if (currentClassId !== classId || currentUser?.id !== userId) return false;
    beginSave();
    let ok = false;
    try {
      await doSaveAbsencesForDay(day, ids, data);
      ok = true;
      if (dirtyDays.get(day) === revision) dirtyDays.delete(day);
      return true;
    } catch (error) {
      console.warn('Ошибка сохранения посещаемости', error?.code || 'network');
      toast('Ошибка сохранения: ' + errorMessage(error));
      return false;
    } finally { endSave(ok); }
  });
  saveChains.set(day, next);
  refreshSaveStatus();
  try { return await next; } finally { if (saveChains.get(day) === next) saveChains.delete(day); }
}
async function doSaveAbsencesForDay(day, ids, dayData) {
  if (!ids.length) return;
  const existing = await AttendanceCommon.fetchAllPages(() => sb.from('absences').select('id, student_id').eq('date', day).in('student_id', ids).order('id'));
  const existingByStudent = new Map(existing.map(e => [String(e.student_id), e.id]));
  const toDelete = [], toUpsert = [];
  ids.forEach((sid, idx) => {
    const a = dayData[idx];
    if (!a) { if (existingByStudent.has(String(sid))) toDelete.push(existingByStudent.get(String(sid))); return; }
    toUpsert.push({ student_id: sid, date: day, reason: a.reason,
      is_full_day: a.full !== false, lesson_from: a.full === false ? a.from : null,
      lesson_to: a.full === false ? a.to : null, comment: a.comment || null,
      medical_reason: a.reason === 'medical' ? (a.medical_reason || null) : null,
      is_document_provided: a.doc || false, document_date: a.docDate || null,
      is_document_archived: a.archived || false });
  });
  // Write replacements before destructive operations. Still not a transaction.
  if (toUpsert.length) {
    const { data, error } = await sb.from('absences').upsert(toUpsert, { onConflict: 'student_id,date' }).select('id');
    if (error) throw error;
    if (data?.length !== toUpsert.length) throw new Error('Не все записи сохранены');
  }
  if (toDelete.length) {
    const { data, error } = await sb.from('absences').delete().in('id', toDelete).select('id');
    if (error) throw error;
    if (data?.length !== toDelete.length) throw new Error('Не все записи удалены');
  }
}
async function saveDays(days) {
  const unique = [...new Set(days)];
  if (!unique.length) return true;
  unique.forEach(day => { if (!dirtyDays.has(day)) dirtyDays.set(day, ++saveRevision); });
  activeBatches++;
  refreshSaveStatus();
  let ok = true;
  try {
    // Limit concurrent requests for bulk document / interval changes.
    for (let i = 0; i < unique.length; i += 4) {
      const results = await Promise.all(unique.slice(i, i + 4).map(saveAbsencesForDay));
      if (results.some(result => !result)) ok = false;
    }
  } finally { activeBatches--; refreshSaveStatus(); }
  if (!ok) toast('Сохранено не всё. Повторите сохранение в журнале.');
  return ok;
}
async function flushPendingSaves() {
  if (activeBatches || flushingSaves) { toast('Дождитесь окончания текущего сохранения'); return false; }
  flushingSaves = true;
  refreshSaveStatus();
  try {
    for (const timer of saveTimers.values()) clearTimeout(timer);
    saveTimers.clear();
    await Promise.all([...saveChains.values()]);
    const ok = await saveDays([...dirtyDays.keys()]);
    return ok && !dirtyDays.size && !saveChains.size;
  } finally { flushingSaves = false; refreshSaveStatus(); }
}
window.addEventListener('beforeunload', event => {
  if (dirtyDays.size || saveChains.size || rosterSaving || activeBatches) { event.preventDefault(); event.returnValue = ''; }
});

async function logAction(action) {
  try { const { error } = await sb.from('logs').insert({ user_id: currentUser.id, action }); if (error) console.warn('Журнал действий не записан', error.code); } catch (_) { console.warn('Журнал действий недоступен'); }
}

function persistChange(desc = '') {
  const day = dateInput.value;
  if (saveTimers.has(day)) clearTimeout(saveTimers.get(day));
  dirtyDays.set(day, ++saveRevision);
  saveTimers.set(day, setTimeout(() => saveAbsencesForDay(day), SAVE_DEBOUNCE_MS));
  refreshSaveStatus();
  if (desc) logAction(desc);
}

function pushUndo(desc) {
  undoStack.push({ date: dateInput.value, data: structuredClone(absences[dateInput.value] || {}), desc });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
}

async function undoLast() {
  if (!undoStack.length) { toast('Нечего отменять'); return; }
  const state = undoStack.pop();
  if (state.type === 'interval') {
    const restoredDates = state.dates || [];
    for (const item of restoredDates) absences[item.date] = structuredClone(item.data || {});
    if (!await saveDays(restoredDates.map(item => item.date))) { render(); return; }
    const restoredDateSet = new Set(restoredDates.map(item => item.date));
    if (!restoredDateSet.has(dateInput.value) && restoredDates.length) {
      dateInput.value = restoredDates[0].date; expandedRows.clear(); selectedStudents.clear();
    }
    updateBulkPanel();
  } else {
    absences[state.date] = state.data;
    if (dateInput.value !== state.date) dateInput.value = state.date;
    if (!await saveAbsencesForDay(state.date)) { render(); return; }
  }
  render(); toast(`Отменено: ${state.desc}`);
}

function updateHeader() {
  const safeClass = (className || '').trim();
  const classEl = document.getElementById('sideClassName');
  if (classEl) classEl.textContent = safeClass ? `${safeClass} класс` : 'Класс не указан';
  const uxChip = document.getElementById('uxClassIndicator');
  if (uxChip) uxChip.innerHTML = '<span class="ux-indicator-dot"></span>' + (safeClass ? `${escapeHtml(safeClass)} класс` : 'Класс не указан');
  document.title = safeClass ? `Посещаемость ${safeClass}` : 'Посещаемость';
}

function onDateChange() { expandedRows.clear(); selectedStudents.clear(); updateBulkPanel(); render(); }
function changeDate(days) {
  const d = new Date(dateInput.value + 'T00:00:00'); d.setDate(d.getDate() + days);
  dateInput.value = formatDate(d); expandedRows.clear(); selectedStudents.clear(); updateBulkPanel(); render();
}
function setToday() {
  const today = todayStr();
  dateInput.value = isEducationDay(today) ? today : getLastEducationDay(today);
  expandedRows.clear(); selectedStudents.clear(); updateBulkPanel(); render();
}
function getLastEducationDay(fromDateStr) {
  let d = new Date(fromDateStr + 'T00:00:00');
  for (let i = 0; i < 30; i++) {
    const str = formatDate(d); if (isEducationDay(str)) return str;
    d.setDate(d.getDate() - 1);
  }
  return fromDateStr;
}
function collapseAllRows() { expandedRows.clear(); render(); toast('Все детали свёрнуты'); }

function renderMiniCalendar() {
  miniCalEl.innerHTML = '';
  const today = new Date();
  for (let i = -30; i <= 30; i++) {
    const d = new Date(today); d.setDate(today.getDate() + i);
    const str = formatDate(d); const dow = d.getDay(); const sp = getSpecialDay(str);
    const isWeekend = (dow === 0 || dow === 6) && !sp;
    const el = document.createElement('div');
    el.className = 'mini-day' + (str === dateInput.value ? ' active' : '') + (isWeekend ? ' is-weekend' : '');
    if (sp) el.classList.add('is-special');
    if (absences[str] && Object.keys(absences[str]).length > 0) el.classList.add('has-absences');
    el.innerHTML = `<span class="mini-dow">${['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][dow]}</span><span class="mini-num">${d.getDate()}</span><span class="mini-dot"></span>`;
    if (!isWeekend) {
      el.onclick = () => { dateInput.value = str; expandedRows.clear(); selectedStudents.clear(); updateBulkPanel(); render(); };
    }
    miniCalEl.appendChild(el);
  }
  setTimeout(() => {
    const activeDay = miniCalEl.querySelector('.mini-day.active');
    if (activeDay) {
      const containerWidth = miniCalEl.offsetWidth;
      const activeDayLeft = activeDay.offsetLeft;
      const activeDayWidth = activeDay.offsetWidth;
      const scrollTo = activeDayLeft - (containerWidth / 2) + (activeDayWidth / 2);
      miniCalEl.scrollTo({ left: scrollTo, behavior: 'smooth' });
    }
  }, 50);
}

function render() {
  renderMiniCalendar();
  const dateHeader = document.getElementById('currentDateHeader');
  if (dateHeader && dateInput.value) {
    dateHeader.textContent = formatDateRu(dateInput.value);
  }
  const day = getDayData();
  const total = students.length;
  const absentCount = Object.keys(day).length;
  
  statsEl.innerHTML = `
    <div class="stat total"><div class="label">Всего</div><div class="value">${total}</div></div>
    <div class="stat present"><div class="label">Присутствуют</div><div class="value">${total - absentCount}</div></div>
    <div class="stat absent"><div class="label">Отсутствуют</div><div class="value">${absentCount}</div></div>`;

  const today = todayStr();
  const currentQ = quarters.find(q => today >= q.from && today <= q.to) || quarters[0] || null;
  const eduDaysThisQuarter = currentQ ? getEducationDays(currentQ.from, today) : [];
  const warnNames = [];
  
  students.forEach((name, i) => {
    if (countDaysWithReason(i, eduDaysThisQuarter, 'parents_health') >= 5) warnNames.push(name);
  });
  
  const banner = document.getElementById('warningBanner');
  if (warnNames.length > 0) {
    banner.classList.add('visible');
    document.getElementById('warningText').textContent = `У ${warnNames.length} учеников 5+ дней пропусков по заявлению (здоровье) за текущую четверть: ${warnNames.join(', ')}`;
  } else { banner.classList.remove('visible'); }

  const frag = document.createDocumentFragment();
  if (students.length === 0) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="5"><div class="empty-state"><span class="emoji">📭</span>Список класса пуст. Добавьте учеников через «Редактировать список».</div></td>`;
    frag.appendChild(tr); tbody.innerHTML = ''; tbody.appendChild(frag); return;
  }

  const sp = getSpecialDay(dateInput.value);
  let renderedCount = 0;

  students.forEach((name, i) => {
    if (searchQuery && !name.toLowerCase().includes(searchQuery)) return;
    renderedCount++;

    const cur = day[i] || null;
    const curReason = cur?.reason || '';
    const isHome = studentHomeschooled[studentIds[i]];
    const lessonsToday = getDayLessons(dateInput.value, studentIds[i]); 

    const tr = document.createElement('tr');
    if (curReason && !isHome) tr.className = 'r-' + curReason;
    if (isHome) tr.style.background = 'rgba(251,191,36,0.04)';

    const options = Object.entries(REASONS).map(([val, r]) =>
      `<option value="${val}"${val === curReason ? ' selected' : ''}>${r.emoji} ${r.label}</option>`
    ).join('');

    let detailHtml = '';
    if (curReason && !isHome) {
      if (expandedRows.has(i)) {
        let fieldsHtml = '';
        if (lessonsToday > 0) {
          const fV = cur.full ? 1 : cur.from;
          const tV = cur.full ? lessonsToday : cur.to;
          fieldsHtml += `<div class="partial-inputs">
            <input type="number" class="partial-from" data-index="${i}" min="1" max="${lessonsToday}" value="${fV}">
            <span>—</span>
            <input type="number" class="partial-to" data-index="${i}" min="1" max="${lessonsToday}" value="${tV}">
          </div>`;
        }
        
        if (curReason === 'medical') {
          const medOptions = Object.entries(MEDICAL_REASONS).map(([val, label]) => 
            `<option value="${val}"${cur.medical_reason === val ? ' selected' : ''}>${label}</option>`
          ).join('');
          fieldsHtml += `<select class="medical-reason-select" data-index="${i}" style="margin-bottom: 8px; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--input-bg); color: var(--text); font-family: inherit; font-size: 12px; width: 100%; outline: none;">
            <option value="">-- Уточните причину справки (необязательно) --</option>${medOptions}
          </select>`;
        }

        // Галочка документа в раскрытых деталях
        const needDoc = ['medical', 'parents_family', 'parents_health', 'survey', 'sport'].includes(curReason);
        if (needDoc) {
          fieldsHtml += `
            <label style="display:flex; align-items:center; gap:8px; margin-bottom:8px; font-size:12px; color:var(--text); cursor:pointer; user-select:none; background:rgba(var(--primary-rgb),0.05); padding:6px 10px; border-radius:8px; border:1px solid var(--border);">
              <input type="checkbox" class="doc-checkbox" data-index="${i}" ${cur.doc ? 'checked' : ''} style="width:16px; height:16px; margin:0;">
              📄 Документ сдан
            </label>
          `;
        }

        fieldsHtml += `<input type="text" class="comment-input" data-index="${i}" placeholder="Комментарий (справка №...)" value="${escapeHtml(cur.comment || '')}">`;
        detailHtml = `<div class="row-details">${fieldsHtml}<div class="row-details-actions"><button class="btn-collapse-row" data-index="${i}">✓ Свернуть</button></div></div>`;
      } else {
        let hint = '';
        if (lessonsToday > 0) {
          hint = cur.full ? `весь день (${lessonsToday} ур.)` : `уроки ${cur.from}–${cur.to}`;
          if (sp) hint += ' 🔔';
        } else { hint = 'нерабочий день'; }
        const commentIcon = cur.comment ? ` · 📝 ${escapeHtml(cur.comment.substring(0, 30))}${cur.comment.length > 30 ? '…' : ''}` : '';
        
        // Быстрая галочка в свернутом виде
        const needDoc = ['medical', 'parents_family', 'parents_health', 'survey', 'sport'].includes(curReason);
        let docHtml = '';
        if (needDoc) {
           docHtml = `
            <label style="display:inline-flex; align-items:center; gap:6px; margin-top:6px; padding: 4px 8px; border-radius: 6px; border: 1px solid ${cur.doc ? 'var(--success)' : 'var(--border)'}; background: ${cur.doc ? 'rgba(74,222,128,0.1)' : 'transparent'}; color: ${cur.doc ? 'var(--success)' : 'var(--muted)'}; font-size: 11px; font-weight: 600; cursor: pointer; transition: all 0.2s;">
              <input type="checkbox" class="quick-doc-checkbox" data-index="${i}" ${cur.doc ? 'checked' : ''} style="width:14px; height:14px; accent-color: var(--success); margin:0;">
              📄 Справка сдана
            </label>
           `;
        }
        
        detailHtml = `<div class="compact-info">
          <span class="compact-hint">${hint}${commentIcon}</span>
          <button class="btn-expand-row" data-index="${i}">✎ Детали</button>
          ${docHtml}
        </div>`;
      }
    }

    const hasNote = studentNotes[studentIds[i]];
    const noteIcon = hasNote ? `<span class="note-icon" title="${escapeHtml(hasNote)}" data-index="${i}">📝</span>` : '';

    let statusHtml = '';
    if (isHome) {
      statusHtml = `<span class="badge" style="background:rgba(251,191,36,0.15); color:#fbbf24;">🏠 Надомное</span>`;
    } else {
      statusHtml = `<span class="badge ${curReason ? 'absent' : 'present'}">${curReason ? '🔴 Отсутствует' : '🟢 Присутствует'}</span>`;
    }

    const selectHtml = `<select class="reason-select ${curReason ? 'v-' + curReason : ''}" data-index="${i}">${options}</select>${detailHtml}`;

    tr.innerHTML = `
      <td><input type="checkbox" class="chk-student" data-index="${i}" ${selectedStudents.has(i) ? 'checked' : ''}></td>
      <td style="color:var(--muted);font-weight:600;">${i + 1}</td>
      <td class="student-name"><span class="name-text" data-index="${i}">${escapeHtml(name)}</span>${noteIcon}<button class="btn-quick-interval" data-index="${i}" aria-label="Добавить интервал" title="Добавить интервал">📅</button></td>
      <td>${statusHtml}</td>
      <td>${selectHtml}</td>`;
    frag.appendChild(tr);
  });

  if (renderedCount === 0) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="5"><div class="empty-state"><span class="emoji">🔍</span>Ничего не найдено по запросу</div></td>`;
    frag.appendChild(tr);
  }
  tbody.innerHTML = ''; tbody.appendChild(frag);
}

function setupTableDelegation() {
  tbody.addEventListener('change', e => {
    const t = e.target;
    if (t.classList.contains('chk-student')) toggleSelect(parseInt(t.dataset.index, 10));
    else if (t.classList.contains('reason-select')) {
      const idx = parseInt(t.dataset.index, 10);
      setReason(idx, t.value);
      if (!t.value) expandedRows.delete(idx);
      render();
    } else if (t.classList.contains('medical-reason-select')) setMedicalReason(parseInt(t.dataset.index, 10), t.value);
    else if (t.classList.contains('partial-from') || t.classList.contains('partial-to')) {
      const idx = parseInt(t.dataset.index, 10);
      const fromEl = tbody.querySelector(`.partial-from[data-index="${idx}"]`);
      const toEl = tbody.querySelector(`.partial-to[data-index="${idx}"]`);
      const f = fromEl ? fromEl.value : '', tt = toEl ? toEl.value : '';
      setPartial(idx, f === '' ? null : parseInt(f, 10), tt === '' ? null : parseInt(tt, 10));
      render();
    } else if (t.classList.contains('comment-input')) setComment(parseInt(t.dataset.index, 10), t.value);
    else if (t.classList.contains('doc-checkbox') || t.classList.contains('quick-doc-checkbox')) {
      setDocumentStatus(parseInt(t.dataset.index, 10), t.checked);
      render(); // Перерисовываем, чтобы обновить стиль галочки
    }
  });

  tbody.addEventListener('click', e => {
    const t = e.target;
    if (t.classList.contains('btn-expand-row')) { expandedRows.add(parseInt(t.dataset.index, 10)); render(); }
    else if (t.classList.contains('btn-collapse-row')) { expandedRows.delete(parseInt(t.dataset.index, 10)); render(); }
    else if (t.classList.contains('btn-quick-interval')) { e.stopPropagation(); openIntervalModal(parseInt(t.dataset.index, 10)); }
    else if (t.classList.contains('name-text') || t.classList.contains('note-icon')) {
      const idx = parseInt(t.dataset.index, 10); if (!Number.isNaN(idx)) openStudentStats(idx);
    }
  });
}

function markAllPresent() {
  if (!confirm('Отметить всех присутствующими? Все отметки за этот день будут удалены.')) return;
  pushUndo('Сброс дня'); absences[dateInput.value] = {};
  expandedRows.clear(); selectedStudents.clear(); updateBulkPanel();
  persistChange(`Сброс дня на ${formatDateRu(dateInput.value)}`); render();
}

function copyYesterday() {
  if (!confirm('Скопировать отметки со вчерашнего дня?\n\n⚠️ ВНИМАНИЕ: Все текущие отметки за этот день будут перезаписаны!')) return;
  const cur = new Date(dateInput.value + 'T00:00:00'); cur.setDate(cur.getDate() - 1);
  const yStr = formatDate(cur); const yData = absences[yStr];
  if (!yData || Object.keys(yData).length === 0) { toast('Вчера отсутствующих не было'); return; }
  pushUndo('Копирование со вчера'); absences[dateInput.value] = structuredClone(yData);
  expandedRows.clear(); selectedStudents.clear(); updateBulkPanel();
  persistChange(`Копирование со вчера на ${formatDateRu(dateInput.value)}`); render();
  toast('Отметки скопированы со вчерашнего дня');
}

async function copyToWeek() {
  if (!confirm('Скопировать отметки на 5 учебных дней ВПЕРЕД?\n\n⚠️ ВНИМАНИЕ: Все текущие отметки за эти 5 дней будут перезаписаны!')) return;
  const yData = absences[dateInput.value];
  if (!yData || Object.keys(yData).length === 0) { toast('Сегодня отсутствующих нет'); return; }
  let d = new Date(dateInput.value + 'T00:00:00'); const daysToCopy = []; const savedStates = [];
  for (let i = 1; i <= 5; i++) {
    d.setDate(d.getDate() + 1); const str = formatDate(d);
    if (!isEducationDay(str)) continue;
    daysToCopy.push(str); savedStates.push({ date: str, data: structuredClone(absences[str] || {}) });
  }
  if (!daysToCopy.length) { toast('В ближайшие 5 дней нет учебных дней'); return; }
  undoStack.push({ type: 'interval', desc: 'Копирование на 5 дней', dates: savedStates });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  for (const str of daysToCopy) absences[str] = structuredClone(yData);
  render(); if (!await saveDays(daysToCopy)) return;
  logAction(`Копирование на 5 дней с ${formatDateRu(dateInput.value)}`);
  toast(`Скопировано на ${daysToCopy.length} учебных дней`);
}

function toggleSelectAll(chk) {
  if (chk.checked) students.forEach((_, i) => selectedStudents.add(i));
  else selectedStudents.clear();
  updateBulkPanel(); render();
}
function toggleSelect(idx) {
  if (selectedStudents.has(idx)) selectedStudents.delete(idx); else selectedStudents.add(idx);
  updateBulkPanel(); render();
}

function updateBulkPanel() {
  const panel = document.getElementById('bulkPanel'); const info = document.getElementById('bulkInfo');
  if (selectedStudents.size > 0) {
    panel.classList.add('visible'); info.textContent = `Выбрано: ${selectedStudents.size}`;
    const sel = document.getElementById('bulkReason');
    if (sel.options.length <= 1) {
      sel.innerHTML = '<option value="">-- Причина --</option>' + Object.entries(REASONS).filter(([k]) => k).map(([k, r]) => `<option value="${k}">${r.emoji} ${r.label}</option>`).join('');
    }
  } else panel.classList.remove('visible');
}
function clearSelection() { selectedStudents.clear(); document.getElementById('selectAll').checked = false; updateBulkPanel(); render(); }
async function applyBulkReason() {
  const reason = document.getElementById('bulkReason').value;
  if (!reason) { toast('Выберите причину'); return; }
  pushUndo('Массовое изменение статуса'); const d = dateInput.value;
  if (!absences[d]) absences[d] = {};
  selectedStudents.forEach(idx => absences[d][idx] = { reason, full: true, comment: '', medical_reason: '' });
  persistChange(`Массовое изменение статуса (${REASONS[reason]?.label || reason})`);
  expandedRows.clear(); selectedStudents.clear(); updateBulkPanel(); render(); toast('Статус обновлён для выбранных');
}

function openStudentStats(idx) {
  const name = students[idx];
  const note = studentNotes[studentIds[idx]] || '';
  document.getElementById('statsTitle').textContent = name;

  let totalAbs = 0; 
  const byReason = {}; 
  REASON_KEYS.forEach(k => byReason[k] = 0);
  Object.values(absences).forEach(day => {
    const a = day[idx]; 
    if (a && a.reason) { totalAbs++; byReason[a.reason] = (byReason[a.reason] || 0) + 1; }
  });

  const labels = { 
    medical: 'Мед. справка', health_admin: 'По состоянию здоровья (с разр.)', 
    parents_family: 'Заявление родителей (семейные)', parents_health: 'Заявление родителей (по здоровью)', 
    survey: 'Посещение врача', sport: 'Соревнования', cultural: 'Культ-массовые', 
    ozdorovlenie: 'Санаторий', norespect: 'Без уважительной', other: 'Иная' 
  };
  const rowsHtml = REASON_KEYS.filter(k => byReason[k] > 0).map(k => `<div class="stats-bar-item"><span>${labels[k]}</span><b>${byReason[k]}</b></div>`).join('');

  const studentGroupId = studentGroups[studentIds[idx]] || '';
  const groupHtml = (isProfiled && classGroups.length) ? `
    <div class="form-group" style="margin-top:15px;">
      <label>Профильная группа</label>
      <select id="studentGroupSelect" style="width:100%; padding:10px; border-radius:10px; border:1px solid var(--border); background:var(--input-bg); color:var(--text);">
        <option value="">Без группы (общее расписание)</option>
        ${classGroups.map(g => `<option value="${g.id}" ${studentGroupId === g.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`).join('')}
      </select>
    </div>
  ` : '';

  const homeHtml = `
    <div class="form-group" style="margin-top:15px; background: rgba(var(--primary-rgb), 0.05); padding: 10px; border-radius: 10px; border: 1px solid var(--border);">
      <label style="display:flex; align-items:center; gap:8px; cursor:pointer; color:var(--text); margin:0;">
        <input type="checkbox" id="studentHomeschooledInput" ${studentHomeschooled[studentIds[idx]] ? 'checked' : ''} style="width:18px; height:18px;">
        🏠 Надомное обучение
      </label>
      <small style="display:block; margin-top:4px; font-size:11px; color:var(--muted);">Ученик не посещает школу. В журнале будет отображаться отдельно.</small>
    </div>
  `;

  // Блок истории пропусков
  const historyHtml = `
    <div style="margin-top: 25px; border-top: 1px solid var(--border); padding-top: 15px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 10px;">
        <h3 style="font-size: 14px; margin:0; color: var(--text);">История пропусков</h3>
        <select id="studentHistoryQuarter" onchange="renderStudentHistory(${idx})" style="padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--input-bg); color: var(--text); font-size: 11px;">
          ${quarters.map((q, i) => `<option value="${i}">${escapeHtml(q.name)}</option>`).join('')}
        </select>
      </div>
      <div id="studentHistoryList" style="max-height: 250px; overflow-y: auto; padding-right: 5px;">
        <!-- Сюда JS отрисует список -->
      </div>
    </div>
  `;

  const html = `
    <p class="hint" style="margin-bottom:12px;">Всего пропусков (дней): <b style="color:var(--danger); font-size:16px;">${totalAbs}</b></p>
    <div class="stats-bar-student">${rowsHtml || '<div class="empty-state">Пропусков нет</div>'}</div>
    ${groupHtml}
    ${homeHtml}
    ${historyHtml}
    <div class="form-group" style="margin-top:20px;">
      <label>Заметка к ученику (видна только вам)</label>
      <textarea id="studentNoteInput" style="min-height:60px;" placeholder="Например: аллергия на физкультуру...">${escapeHtml(note)}</textarea>
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="document.getElementById('studentStatsBackdrop').classList.remove('open')">Закрыть</button>
      <button class="btn-primary" onclick="saveStudentNote(${idx})">Сохранить</button>
    </div>`;
  document.getElementById('studentStatsContent').innerHTML = html;
  document.getElementById('studentStatsBackdrop').classList.add('open');

  // Инициализируем историю
  const historySel = document.getElementById('studentHistoryQuarter');
  const today = todayStr();
  const currentQIdx = quarters.findIndex(q => today >= q.from && today <= q.to);
  historySel.value = currentQIdx !== -1 ? currentQIdx : 0;
  renderStudentHistory(idx);
}

function renderStudentHistory(idx) {
  const sel = document.getElementById('studentHistoryQuarter');
  if (!sel) return;
  const qIdx = parseInt(sel.value, 10);
  const q = quarters[qIdx];
  if (!q) return;

  const listEl = document.getElementById('studentHistoryList');
  const allAbs = [];

  // Собираем все пропуски за выбранную четверть
  const eduDays = getEducationDays(q.from, q.to);
  eduDays.forEach(dateStr => {
    const a = absences[dateStr]?.[idx];
    if (a && a.reason) {
      const lessonsTotal = getDayLessons(dateStr, studentIds[idx]);
      let missed = lessonsTotal;
      if (a.full === false) {
        const f = Math.max(1, a.from);
        const t = Math.min(lessonsTotal, a.to);
        missed = (t >= f) ? (t - f + 1) : 0;
      }
        allAbs.push({ dateStr, reason: a.reason, full: a.full, missed, doc: a.doc, docDate: a.docDate });
    }
  });

  if (allAbs.length === 0) {
    listEl.innerHTML = '<div class="empty-state" style="padding: 10px;">Пропусков за эту четверть нет</div>';
    return;
  }

   // Склеиваем в интервалы (как в документах)
  const intervals = [];
  let current = null;

  for (let i = 0; i < allAbs.length; i++) {
    const item = allAbs[i];
    if (!current) {
       current = { start: item.dateStr, end: item.dateStr, reason: item.reason, full: item.full, missed: item.missed, doc: item.doc, docDate: item.docDate };
    } else {
      const prevDate = new Date(current.end + 'T00:00:00');
      let nextEduDate = new Date(prevDate);
      nextEduDate.setDate(nextEduDate.getDate() + 1);
      while (!isEducationDay(formatDate(nextEduDate))) {
        nextEduDate.setDate(nextEduDate.getDate() + 1);
      }

      if (formatDate(nextEduDate) === item.dateStr && item.reason === current.reason) {
        current.end = item.dateStr;
        current.missed += item.missed;
        if (!item.full) current.full = false;
        if (!current.docDate && item.docDate) current.docDate = item.docDate;
      } else {
        intervals.push(current);
        current = { start: item.dateStr, end: item.dateStr, reason: item.reason, full: item.full, missed: item.missed, doc: item.doc, docDate: item.docDate };
      }
    }
  }
  if (current) intervals.push(current);

  // Сортируем от новых к старым
  intervals.sort((a, b) => b.start.localeCompare(a.start));

  // Рендерим
  listEl.innerHTML = intervals.map(int => {
    const dateText = int.start === int.end ? formatDateRu(int.start) : `${formatDateRu(int.start)} — ${formatDateRu(int.end)}`;
    const daysText = int.full ? `1 дн.` : `<span style="color:var(--danger); font-size:10px;">неполн.</span>`;
    const reasonLabel = REASONS[int.reason]?.label || int.reason;
    const docIcon = int.doc ? (int.docDate ? `📄 (от ${formatDateRu(int.docDate)})` : '📄') : '';

    return `
      <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border-bottom: 1px dashed var(--border); font-size: 12px;">
        <div style="flex: 1; min-width: 0;">
          <div style="font-weight: 600; color: var(--text); margin-bottom: 2px;">${dateText}</div>
          <div style="color: var(--muted); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${reasonLabel} ${docIcon}</div>
        </div>
        <div style="text-align: right; margin-left: 10px;">
          <div style="font-weight: 700; color: var(--primary);">${int.missed} ур.</div>
        </div>
      </div>
    `;
  }).join('');
}

async function saveStudentNote(idx) {
  const note = document.getElementById('studentNoteInput').value.trim();
  const groupSelect = document.getElementById('studentGroupSelect');
  const groupId = groupSelect ? (groupSelect.value || null) : null;
  const homeCheck = document.getElementById('studentHomeschooledInput');
  const isHomeschooled = homeCheck ? homeCheck.checked : false;
  const sid = studentIds[idx];

  const { error } = await sb.from('students').update({ 
    note, group_id: groupId, is_homeschooled: isHomeschooled 
  }).eq('id', sid);
  
  if (error) { toast(error.message); return; }
  
  if (note) studentNotes[sid] = note; else delete studentNotes[sid];
  if (groupId) studentGroups[sid] = groupId; else delete studentGroups[sid];
  if (isHomeschooled) studentHomeschooled[sid] = true; else delete studentHomeschooled[sid];
  
  document.getElementById('studentStatsBackdrop').classList.remove('open');
  toast('Сохранено');
  render();
  logAction(`Обновлены настройки ученика ${students[idx]}`);
}

function openIntervalModal(prefillIdx) {
  if (students.length === 0) { toast('Сначала добавьте учеников'); return; }
  const sel = document.getElementById('intervalStudent');
  sel.innerHTML = students.map((name, i) => `<option value="${i}">${escapeHtml(name)}</option>`).join('');
  if (typeof prefillIdx === 'number' && prefillIdx >= 0 && prefillIdx < students.length) sel.value = prefillIdx;
  
  const reasonSel = document.getElementById('intervalReason');
  reasonSel.innerHTML = Object.entries(REASONS).filter(([k]) => k).map(([k, r]) => `<option value="${k}">${r.emoji} ${r.label}</option>`).join('');
  
  const medWrap = document.getElementById('intervalMedReasonWrap');
  const medSel = document.getElementById('intervalMedReason');
  if (medWrap && medSel) {
    medSel.value = '';
    medWrap.style.display = reasonSel.value === 'medical' ? 'block' : 'none';
    
    // Обработчик смены причины в модалке
    reasonSel.onchange = function() {
      medWrap.style.display = this.value === 'medical' ? 'block' : 'none';
      if (this.value !== 'medical') medSel.value = '';
      
      // Показываем/скрываем галочку документа
      const needDoc = ['medical', 'parents_family', 'parents_health', 'survey', 'sport'].includes(this.value);
      const docWrap = document.getElementById('intervalDocWrap');
      if (docWrap) docWrap.style.display = needDoc ? 'block' : 'none';
    };
  }

  // Сброс галочки при открытии
  const docChk = document.getElementById('intervalDocProvided');
  if (docChk) docChk.checked = false;
  const docWrap = document.getElementById('intervalDocWrap');
  if (docWrap) {
    const needDoc = ['medical', 'parents_family', 'parents_health', 'survey', 'sport'].includes(reasonSel.value);
    docWrap.style.display = needDoc ? 'block' : 'none';
  }

  const d = dateInput.value || todayStr();
  document.getElementById('intervalFrom').value = d;
  document.getElementById('intervalTo').value = d;
  document.getElementById('intervalComment').value = '';
  document.getElementById('intervalBackdrop').classList.add('open');
  setTimeout(() => document.getElementById('intervalFrom').focus(), 100);
}

function closeIntervalModal() { document.getElementById('intervalBackdrop').classList.remove('open'); }

async function saveInterval() {
  const idx = parseInt(document.getElementById('intervalStudent').value, 10);
  const reason = document.getElementById('intervalReason').value;
  const from = document.getElementById('intervalFrom').value;
  const to = document.getElementById('intervalTo').value;
  const comment = document.getElementById('intervalComment').value.trim();
  const skipNonEdu = document.getElementById('intervalSkipNonEdu').checked;
  const medEl = document.getElementById('intervalMedReason');
  const medReason = medEl ? medEl.value : '';
  const docProvided = document.getElementById('intervalDocProvided')?.checked || false;
  
  if (!from || !to) { alert('Заполните обе даты'); return; }
  if (from > to) { alert('Дата «с» должна быть раньше или равна дате «по»'); return; }
  if (!reason) { alert('Выберите причину'); return; }
  if (!students[idx]) { alert('Ученик не найден'); return; }

  const dates = dateRange(from, to);
  const affected = dates.filter(d => !skipNonEdu || isEducationDay(d));
  if (!affected.length) { alert('В выбранном диапазоне не оказалось учебных дней'); return; }

  const desc = `Интервал для ${students[idx]} (${formatDateRu(from)}–${formatDateRu(to)})`;
  undoStack.push({ type: 'interval', desc, dates: affected.map(date => ({ date, data: structuredClone(absences[date] || {}) })) });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();

  for (const d of affected) {
    if (!absences[d]) absences[d] = {};
    absences[d][idx] = { 
      reason, 
      full: true, 
      comment, 
      medical_reason: reason === 'medical' ? medReason : '',
      doc: docProvided, // <--- Передаем статус документа
      archived: false
    };
  }
  closeIntervalModal(); expandedRows.clear(); selectedStudents.clear(); updateBulkPanel(); render();
  if (!await saveDays(affected)) return;
  logAction(desc); toast(`Добавлено ${affected.length} дн.`);
}

function getDayData() {
  if (!absences[dateInput.value]) absences[dateInput.value] = {};
  return absences[dateInput.value];
}

function setReason(idx, reason) {
  pushUndo('Изменение статуса');
  const d = dateInput.value;
  if (!absences[d]) absences[d] = {};
  const prev = absences[d][idx];
  if (!reason) { delete absences[d][idx]; } 
  else if (prev && prev.reason && prev.full === false) {
    absences[d][idx] = { reason, full: false, from: prev.from, to: prev.to, comment: prev.comment, medical_reason: reason === 'medical' ? (prev.medical_reason || '') : '', doc: prev.doc || false, docDate: prev.docDate || null, archived: prev.archived || false };
  } else {
    absences[d][idx] = { reason, full: true, comment: prev ? prev.comment : '', medical_reason: reason === 'medical' ? (prev?.medical_reason || '') : '', doc: prev?.doc || false, docDate: prev?.docDate || null, archived: prev?.archived || false };
  }
  persistChange(`${formatDateRu(d)}: ${students[idx]} — ${REASONS[reason]?.label || 'Присутствует'}`);
}

function setPartial(idx, from, to) {
  pushUndo('Изменение деталей');
  const d = dateInput.value;
  const cur = absences[d]?.[idx];
  if (!cur || !cur.reason) return;
  const lessonsToday = getDayLessons(d, studentIds[idx]);
  const fOk = Number.isFinite(from) && from >= 1;
  const tOk = Number.isFinite(to) && to >= 1 && to >= from;
  if (!fOk || !tOk || (lessonsToday > 0 && from === 1 && to === lessonsToday)) {
    absences[d][idx] = { reason: cur.reason, full: true, comment: cur.comment || '', medical_reason: cur.medical_reason || '', doc: cur.doc || false, docDate: cur.docDate || null, archived: cur.archived || false };
  } else {
    absences[d][idx] = { reason: cur.reason, full: false, from, to, comment: cur.comment || '', medical_reason: cur.medical_reason || '', doc: cur.doc || false, docDate: cur.docDate || null, archived: cur.archived || false };
  }
  persistChange();
}

function setComment(idx, text) {
  pushUndo('Изменение комментария');
  const d = dateInput.value;
  if (!absences[d]?.[idx]) return;
  absences[d][idx].comment = text;
  persistChange();
}

function setMedicalReason(idx, medReason) {
  pushUndo('Уточнение мед. справки');
  const d = dateInput.value;
  if (absences[d]?.[idx]) { absences[d][idx].medical_reason = medReason; persistChange(); }
}

function setDocumentStatus(idx, isChecked) {
  pushUndo('Изменение статуса документа');
  const d = dateInput.value;
  if (!absences[d]?.[idx]) return;
  absences[d][idx].doc = isChecked;
  if (!isChecked) absences[d][idx].docDate = null;
  persistChange();
}

function openEditList() {
  if (rosterSaving || activeBatches || flushingSaves || loggingOut) { toast('Дождитесь окончания текущего сохранения'); return; }
  const list = document.getElementById('rosterExisting');
  list.replaceChildren();
  students.forEach((name, i) => {
    const row = document.createElement('div');
    row.className = 'roster-edit-row'; row.dataset.studentId = String(studentIds[i]);
    const input = document.createElement('input');
    input.type = 'text'; input.value = name; input.className = 'roster-name';
    input.setAttribute('aria-label', `ФИО ученика ${i + 1}`);
    const label = document.createElement('label');
    const remove = document.createElement('input'); remove.type = 'checkbox'; remove.className = 'roster-delete';
    remove.addEventListener('change', () => { input.disabled = remove.checked; });
    label.append(remove, document.createTextNode(' Удалить'));
    row.append(input, label); list.append(row);
  });
  document.getElementById('classListEditor').value = '';
  document.getElementById('modalBackdrop').classList.add('open');
}
async function saveClassList() {
  if (rosterSaving || activeBatches || flushingSaves || loggingOut) return;
  const rows = Array.from(document.querySelectorAll('#rosterExisting .roster-edit-row'));
  const retained = rows.filter(row => !row.querySelector('.roster-delete').checked);
  const removed = rows.filter(row => row.querySelector('.roster-delete').checked);
  const names = document.getElementById('classListEditor').value.split('\n').map(s => s.trim()).filter(Boolean);
  if (!retained.length && !names.length) { alert('Список пуст'); return; }
  if (retained.some(row => !row.querySelector('.roster-name').value.trim())) { alert('Укажите ФИО или отметьте строку на удаление'); return; }
  if (removed.length && !confirm(`Удалить ${removed.length} учеников? История пропусков может быть удалена безвозвратно. Продолжить?`)) return;
  rosterSaving = true;
  const modal = document.getElementById('modalBackdrop');
  const controls = Array.from(modal.querySelectorAll('button, input, textarea'));
  const oldDisabled = controls.map(el => el.disabled);
  controls.forEach(el => { el.disabled = true; });
  try {
    if (!await flushPendingSaves()) { toast('Сначала сохраните все изменения журнала'); return; }
    const classId = currentClassId;
    const existing = await AttendanceCommon.fetchAllPages(() => sb.from('students').select('id, full_name, position').eq('class_id', classId).order('position').order('id'));
    if (existing.length !== rows.length || existing.some((r,i) => String(r.id) !== rows[i].dataset.studentId || r.full_name !== students[i])) {
      alert('Список изменился в другой вкладке. Перезагрузите страницу перед редактированием.'); return;
    }
    const byId = new Map(existing.map(row => [String(row.id), row]));
    // Avoid position conflicts: append new students at free positions; do not renumber existing IDs.
    let position = existing.reduce((max, row) => Math.max(max, Number(row.position) || 0), -1) + 1;
    for (const row of retained) {
      const old = byId.get(row.dataset.studentId);
      const full_name = row.querySelector('.roster-name').value.trim();
      if (full_name === old.full_name) continue;
      const { data, error } = await sb.from('students').update({ full_name }).eq('class_id', classId).eq('id', old.id).select('id');
      if (error) throw error;
      if (data?.length !== 1) throw new Error('Не удалось изменить ученика');
    }
    if (names.length) {
      const payload = names.map(full_name => ({ class_id: classId, full_name, position: position++ }));
      const { data, error } = await sb.from('students').insert(payload).select('id');
      if (error) throw error;
      if (data?.length !== payload.length) throw new Error('Не все ученики добавлены');
    }
    if (removed.length) {
      const ids = removed.map(row => byId.get(row.dataset.studentId).id);
      const { data, error } = await sb.from('students').delete().eq('class_id', classId).in('id', ids).select('id');
      if (error) throw error;
      if (data?.length !== ids.length) throw new Error('Не все ученики удалены');
    }
    modal.classList.remove('open');
    undoStack = []; expandedRows.clear(); selectedStudents.clear(); selectedDocIntervals.clear(); currentDocDateTarget = null;
    lastReport1 = null; lastReport2 = null;
    for (const id of ['report1Output','report2Output','yearOutput']) { const el = document.getElementById(id); if (el) el.textContent = 'Сформируйте отчёт заново'; }
    if (!await loadAll()) throw new Error('Не удалось повторно загрузить данные');
    updateBulkPanel(); render(); loadSettingsForm(); renderDocumentsList();
    toast('Список сохранён'); logAction('Изменён список класса');
  } catch (error) {
    // Several REST requests are not atomic; do not allow editing stale index-based state.
    modal.classList.remove('open');
    document.querySelector('.container').style.display = 'none';
    document.getElementById('loginScreen').style.display = 'flex';
    document.getElementById('loginErr').textContent = 'Список мог сохраниться частично: ' + errorMessage(error) + ' Повторите вход для сверки.';
    currentClassId = null;
    undoStack = []; selectedStudents.clear(); selectedDocIntervals.clear();
  } finally {
    rosterSaving = false; controls.forEach((el, i) => { el.disabled = oldDisabled[i]; });
  }
}

function getEducationDays(from, to) { return dateRange(from, to).filter(d => isEducationDay(d)); }

function maxConsecutiveFull(idx, eduDays, reason = null) {
  return AttendanceCommon.maxConsecutiveFull(absences, idx, eduDays, reason);
}

function countDaysWithReason(idx, eduDays, reason) {
  let count = 0;
  for (const d of eduDays) {
    const a = absences[d]?.[idx];
    if (a && a.full && a.reason === reason) count++;
  }
  return count;
}

function buildReport1(from, to, eduDays) {
  return AttendanceCommon.buildReport1(students, absences, from, to, eduDays);
}

function runReport1() {
  const from = document.getElementById('report1From').value;
  const to = document.getElementById('report1To').value;
  if (!from || !to || from > to) { alert('Проверьте период'); return; }
  const eduDays = getEducationDays(from, to);
  if (!eduDays.length) { document.getElementById('report1Output').innerHTML = `<div class="report-block"><div class="empty-state">Нет учебных дней</div></div>`; return; }
  
  lastReport1 = buildReport1(from, to, eduDays);
  const totalForPct = lastReport1.total || 0;
  const pct = n => totalForPct ? Math.round((n / totalForPct) * 100) : 0;
  const c = (className || '').trim();
  const rows = [
    ['Всего учеников в классе', lastReport1.total, null],
    ['Пропустили 3 и более дня подряд (любая причина)', lastReport1.s3plus.length, lastReport1.s3plus],
    ['Пропустили 3 и более дня по мед. справке', lastReport1.med4.length, lastReport1.med4],
    ['Пропустили 3 и более дня по болезни без мед. документов', lastReport1.healthAdmin4.length, lastReport1.healthAdmin4],
    ['Уважительные с документами', lastReport1.resp.length, lastReport1.resp],
    ['Иная причина', lastReport1.other.length, lastReport1.other],
    ['Без уважительной причины', lastReport1.noresp.length, lastReport1.noresp]
  ];
  document.getElementById('report1Output').innerHTML = `
    <div class="report-block" id="report1Block">
      <div class="report-title-row">
        <h3>📑 Отчёт №1. Сведения об учащихся${c ? ' ' + c + ' класса' : ''}</h3>
        <button class="btn-collapse" onclick="toggleCollapse(1)"><span class="collapse-icon">▲</span> Свернуть</button>
      </div>
      <div class="report-content">
        <p class="meta">Период: <b>${formatDateRu(from)}</b> — <b>${formatDateRu(to)}</b> · Учебных дней: <b>${eduDays.length}</b></p>
        <table class="report-table">
          <thead><tr><th>Показатель</th><th style="width:80px;text-align:right">Кол-во</th><th style="width:80px;text-align:right">Доля</th></tr></thead>
          <tbody>${rows.map(([lbl, cnt, list]) => `<tr><td>${lbl}${list && list.length ? '<br>' + listHtml(list) : ''}</td><td class="num">${cnt}</td><td class="num muted">${cnt ? pct(cnt) + '%' : '—'}</td></tr>`).join('')}</tbody>
        </table>
        <div class="report-actions">
          <button class="btn-secondary" onclick="exportExcel(1)">📊 Скачать Excel</button>
          <button class="btn-secondary" onclick="printReport(1, 'Сведения об учащихся', '${formatDateRu(from)} — ${formatDateRu(to)}')">🖨️ Печать / PDF</button>
        </div>
      </div>
    </div>`;
}

function buildReport2(from, to, eduDays) {
  const byReason = {}; REASON_KEYS.forEach(k => byReason[k] = 0);
  const medBreakdown = { cold: 0, infectious: 0, skin: 0, injury: 0, hospital: 0, examination: 0, unspecified: 0 };  
  let total = 0;
  
  for (const d of eduDays) {
    const dayAbs = absences[d] || {};
    for (const [idxStr, a] of Object.entries(dayAbs)) {
      const idx = parseInt(idxStr, 10);
      if (studentHomeschooled[studentIds[idx]]) continue;
      const lessons = getDayLessons(d, studentIds[idx]); 
      let n = lessons;
      if (a.full === false) {
        const f = Math.max(1, a.from);
        const t = Math.min(lessons, a.to);
        n = (t >= f) ? (t - f + 1) : 0;
      }
      if (n > 0) {
        total += n;
        byReason[a.reason] = (byReason[a.reason] || 0) + n;
        if (a.reason === 'medical') {
          if (a.medical_reason && medBreakdown[a.medical_reason] !== undefined) medBreakdown[a.medical_reason] += n;
          else medBreakdown.unspecified += n;
        }
      }
    }
  }
  
  const longAbs = [];
  students.forEach((name, idx) => {
    let start = null, reasons = [];
    for (let i = 0; i <= eduDays.length; i++) {
      const abs = i < eduDays.length ? absences[eduDays[i]]?.[idx] : null;
      const isFull = abs && abs.reason && abs.full;
      if (isFull) { if (start === null) start = i; reasons.push(abs.reason); } 
      else {
        if (start !== null && (i - start) >= REPORT_LONG_ABSENCE_DAYS) longAbs.push({ name, from: eduDays[start], to: eduDays[i - 1], length: i - start, reasons: [...new Set(reasons)] });
        start = null; reasons = [];
      }
    }
  });
  return { from, to, total, byReason, longAbs, medBreakdown };
}

function runReport2() {
  const mStr = document.getElementById('report2Month').value;
  if (!mStr) { alert('Выберите месяц'); return; }
  const [y, m] = mStr.split('-').map(Number);
  const lastD = new Date(y, m, 0).getDate();
  const from = `${y}-${String(m).padStart(2, '0')}-01`;
  const to = `${y}-${String(m).padStart(2, '0')}-${String(lastD).padStart(2, '0')}`;
  const eduDays = getEducationDays(from, to);
  if (!eduDays.length) { document.getElementById('report2Output').innerHTML = `<div class="report-block"><div class="empty-state">Нет учебных дней</div></div>`; return; }
  
  lastReport2 = buildReport2(from, to, eduDays);
  const c = (className || '').trim();
  const labels = { medical: 'Мед. справка', health_admin: 'По состоянию здоровья (с разр.)', parents_family: 'Заявление родителей (все)', parents_health: 'Заявление родителей (все)', survey: 'Посещение врача', sport: 'Соревнования', cultural: 'Культ-массовые', ozdorovlenie: 'Санаторий', norespect: 'Без уважительной', other: 'Иная' };
  
  let subRows = '';
  REASON_KEYS.forEach(k => {
    if (k === 'parents_health') return;
    if (k === 'medical') {
      subRows += `<tr class="sub"><td>${labels[k]}</td><td class="num">${lastReport2.byReason[k] || 0}</td></tr>`;
      const mb = lastReport2.medBreakdown;
      if (mb) {
        Object.entries(MEDICAL_REASONS).forEach(([key, label]) => { if (mb[key] > 0) subRows += `<tr class="sub-sub"><td>— ${label}</td><td class="num">${mb[key]}</td></tr>`; });
        if (mb.unspecified > 0) subRows += `<tr class="sub-sub"><td>— Без уточнения</td><td class="num">${mb.unspecified}</td></tr>`;
      }
    } else if (k === 'parents_family') {
      const totalParents = (lastReport2.byReason['parents_family'] || 0) + (lastReport2.byReason['parents_health'] || 0);
      subRows += `<tr class="sub"><td>Заявление родителей (все)</td><td class="num">${totalParents}</td></tr>`;
    } else {
      subRows += `<tr class="sub"><td>${labels[k]}</td><td class="num">${lastReport2.byReason[k] || 0}</td></tr>`;
    }
  });
  
  const longRows = lastReport2.longAbs.length
    ? lastReport2.longAbs.map((la, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(la.name)}</td><td>${formatDateRu(la.from)}-${formatDateRu(la.to)}</td><td>${la.reasons.map(r => REASONS[r]?.label || r).join(', ')}</td></tr>`).join('')
    : `<tr><td colspan="4" class="empty-state">🎉 Нет учащихся с 5+ днями пропусков!</td></tr>`;
    
  document.getElementById('report2Output').innerHTML = `
    <div class="report-block" id="report2Block">
      <div class="report-title-row">
        <h3>📚 Отчёт №2. Пропущенные уроки${c ? ' (' + c + ')' : ''}</h3>
        <button class="btn-collapse" onclick="toggleCollapse(2)"><span class="collapse-icon">▲</span> Свернуть</button>
      </div>
      <div class="report-content">
        <p class="meta">Период: <b>${formatDateRu(from)}</b> — <b>${formatDateRu(to)}</b></p>
        <table class="report-table">
          <thead><tr><th>Категория</th><th style="width:120px;text-align:right">Уроков</th></tr></thead>
          <tbody><tr class="total-row"><td>Всего пропущено</td><td class="num" style="font-size:16px">${lastReport2.total}</td></tr>${subRows}</tbody>
        </table>
        <h4 style="margin:20px 0 10px; font-size:15px;">Учащиеся с 5+ днями подряд</h4>
        <div class="table-wrap"><table class="report-table exact-table">
          <thead><tr><th style="width: 50px;">№</th><th>ФИО учащегося</th><th>Дата отсутствия</th><th>Причина</th></tr></thead>
          <tbody>${longRows}</tbody>
        </table></div>
        <div class="report-actions">
          <button class="btn-secondary" onclick="exportExcel(2)">📊 Скачать Excel</button>
          <button class="btn-secondary" onclick="printReport(2, 'Количество пропущенных уроков', '${formatDateRu(from)} — ${formatDateRu(to)}')">🖨️ Печать / PDF</button>
        </div>
      </div>
    </div>`;
}

function runYearSummary() {
  const c = (className || '').trim();
  let rowsHtml = '', hasData = false;
  quarters.forEach(q => {
    if (!q.from || !q.to) return;
    const edu = getEducationDays(q.from, q.to); if (!edu.length) return;
    hasData = true;
    const r = buildReport1(q.from, q.to, edu);
    rowsHtml += `<tr><td>${escapeHtml(q.name)}</td><td class="num">${edu.length}</td><td class="num">${r.s3plus.length}</td><td class="num">${r.med4.length}</td></tr>`;
  });
  document.getElementById('yearOutput').innerHTML = hasData
    ? `<div class="report-block"><h3>📅 Сводка за учебный год ${c ? ' (' + c + ')' : ''}</h3><p class="meta">Сравнение по четвертям</p>
        <table class="report-table"><thead><tr><th>Четверть</th><th style="text-align:right">Учебных дней</th><th style="text-align:right">3+ дня подряд</th><th style="text-align:right">3+ дней по справке</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`
    : `<div class="report-block"><div class="empty-state">Нет данных</div></div>`;
}

function listHtml(arr) {
  if (!arr || !arr.length) return '';
  return `<details class="students-list"><summary>ФИО (${arr.length})</summary><ul>${arr.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul></details>`;
}
function toggleCollapse(n) { const b = document.getElementById('report' + n + 'Block'); if (b) b.classList.toggle('collapsed'); }

function printReport(n, title, period) {
  document.getElementById('printTitle').textContent = title;
  document.getElementById('printClass').textContent = className || '—';
  document.getElementById('printPeriod').textContent = period;
  document.body.classList.add('printing-r' + n);
  setTimeout(() => { window.print(); setTimeout(() => document.body.classList.remove('printing-r' + n), 300); }, 50);
}
function printClassList() {
  document.getElementById('printTitle').textContent = 'Список класса';
  document.getElementById('printClass').textContent = className || '—';
  document.getElementById('printPeriod').textContent = 'Дата: ' + formatDateRu(dateInput.value);
  document.body.classList.add('printing-class');
  setTimeout(() => { window.print(); setTimeout(() => document.body.classList.remove('printing-class'), 300); }, 50);
}

function exportExcel(reportNum) {
  if (reportNum === 1 && !lastReport1) return;
  if (reportNum === 2 && !lastReport2) return;
  const wb = XLSX.utils.book_new(); const wsData = [];
  if (reportNum === 1) {
    const r = lastReport1;
    wsData.push(['Показатель', 'Кол-во', 'ФИО']);
    wsData.push(['Всего учеников', r.total, '']);
    wsData.push(['3 и более дня подряд', r.s3plus.length, r.s3plus.join(', ')]);
    wsData.push(['3 и более дня по справке', r.med4.length, r.med4.join(', ')]);
    wsData.push(['3 и более дня по болезни без мед. документов', r.healthAdmin4.length, r.healthAdmin4.join(', ')]);
    wsData.push(['Уважительные с документами', r.resp.length, r.resp.join(', ')]);
    wsData.push(['Иная причина', r.other.length, r.other.join(', ')]);
    wsData.push(['Без уважительной', r.noresp.length, r.noresp.join(', ')]);
  } else {
    const r = lastReport2;
    wsData.push(['Учащиеся с 5+ днями подряд']); wsData.push(['№', 'ФИО', 'Дата', 'Причина']);
    if (r.longAbs.length) r.longAbs.forEach((la, i) => wsData.push([i + 1, la.name, `${formatDateRu(la.from)}-${formatDateRu(la.to)}`, la.reasons.map(x => REASONS[x]?.label).join(', ')]));
    else wsData.push(['', 'Нет данных', '', '']);
    wsData.push([]); wsData.push(['Всего пропущено уроков', r.total]);
    const labels = { medical: 'Мед. справка', ozdorovlenie: 'Санаторий', health_admin: 'По состоянию здоровья (с разр.)', parents_family: 'Заявление родителей (все)', parents_health: 'Заявление родителей (все)', survey: 'Посещение врача', sport: 'Соревнования', cultural: 'Культ-массовые', norespect: 'Без уважительной', other: 'Иная' };
    REASON_KEYS.forEach(k => {
      if (k === 'parents_health') return;
      if (k === 'parents_family') {
        const totalParents = (r.byReason['parents_family'] || 0) + (r.byReason['parents_health'] || 0);
        if (totalParents) wsData.push(['Заявление родителей (все)', totalParents]);
      } else if (r.byReason[k]) {
        wsData.push([labels[k], r.byReason[k]]);
        if (k === 'medical' && r.medBreakdown) {
          Object.entries(MEDICAL_REASONS).forEach(([key, label]) => { if (r.medBreakdown[key]) wsData.push([`  — ${label}`, r.medBreakdown[key]]); });
          if (r.medBreakdown.unspecified) wsData.push(['  — Без уточнения', r.medBreakdown.unspecified]);
        }
      }
    });
  }
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  XLSX.utils.book_append_sheet(wb, ws, 'Отчёт');
  XLSX.writeFile(wb, `отчёт_${reportNum}_${todayStr()}.xlsx`);
  toast('Excel скачан');
}

function loadSettingsForm() {
  const todayStrVal = todayStr();
  const currentQIdx = quarters.findIndex(q => todayStrVal >= q.from && todayStrVal <= q.to);
  groupActiveQuarter = currentQIdx !== -1 ? currentQIdx : 0;
  activeQuarterTab = groupActiveQuarter;

  document.getElementById('classNameInput').value = className;
  
  const isProf = document.getElementById('isProfiledCheckbox');
  if (isProf) isProf.checked = isProfiled;
  toggleProfiledClass(false);
  
  renderQuarterTabs();
  
  document.getElementById('excludedDatesEditor').value = excludedDates.join('\n');
  renderSpecialDaysList();
}

function renderQuarterTabs() {
  const container = document.getElementById('quartersForm');
  if (!container) return;

  let html = `<div style="display:flex; gap:5px; margin-bottom: 15px; flex-wrap:wrap;">`;
  quarters.forEach((q, i) => {
    html += `<button class="btn-secondary" style="padding: 6px 12px; font-size: 11px; ${activeQuarterTab === i ? 'background:var(--primary); color:#fff; border-color:var(--primary)' : ''}" onclick="switchQuarterTab(${i})">${escapeHtml(q.name)}</button>`;
  });
  html += `</div>`;

  const q = quarters[activeQuarterTab];
  const s = q.schedule || { 0:0, 1:7, 2:7, 3:7, 4:7, 5:7, 6:0 };
  
  html += `
    <div class="quarter-settings-block" style="padding-bottom: 20px;">
      <div class="quarter-row">
        <label>${escapeHtml(q.name)}</label>
        <input type="date" id="qFrom${activeQuarterTab}" value="${q.from}">
        <input type="date" id="qTo${activeQuarterTab}" value="${q.to}">
      </div>
      <div class="schedule-grid" style="margin-top: 10px;">
        <div class="schedule-item"><label>Пн</label><input type="number" id="qSched${activeQuarterTab}_1" min="0" max="15" value="${s[1] ?? 7}"></div>
        <div class="schedule-item"><label>Вт</label><input type="number" id="qSched${activeQuarterTab}_2" min="0" max="15" value="${s[2] ?? 7}"></div>
        <div class="schedule-item"><label>Ср</label><input type="number" id="qSched${activeQuarterTab}_3" min="0" max="15" value="${s[3] ?? 7}"></div>
        <div class="schedule-item"><label>Чт</label><input type="number" id="qSched${activeQuarterTab}_4" min="0" max="15" value="${s[4] ?? 7}"></div>
        <div class="schedule-item"><label>Пт</label><input type="number" id="qSched${activeQuarterTab}_5" min="0" max="15" value="${s[5] ?? 7}"></div>
      </div>
      <div style="margin-top: 15px;"><button class="btn-primary" onclick="saveQuarters()">Сохранить настройки</button></div>
    </div>`;
    
  container.innerHTML = html;
}

function switchQuarterTab(idx) {
  const q = quarters[activeQuarterTab];
  if (q) {
    q.from = document.getElementById(`qFrom${activeQuarterTab}`).value;
    q.to = document.getElementById(`qTo${activeQuarterTab}`).value;
    const newSched = { 0:0, 1:0, 2:0, 3:0, 4:0, 5:0, 6:0 };
    for (let d = 1; d <= 5; d++) newSched[d] = Math.max(0, parseInt(document.getElementById(`qSched${activeQuarterTab}_${d}`).value) || 0);
    q.schedule = newSched;
  }
  activeQuarterTab = idx;
  renderQuarterTabs();
}

async function toggleProfiledClass(saveToDB = true) {
  const checkbox = document.getElementById('isProfiledCheckbox');
  if (!checkbox) return;
  isProfiled = checkbox.checked;
  const wrapper = document.getElementById('regularScheduleWrapper');
  if (wrapper) wrapper.style.display = isProfiled ? 'none' : 'block';
  renderGroups();
  if (saveToDB) await saveSettings();
}

function renderGroups() {
  const card = document.getElementById('groupsSettingsCard');
  if (card) card.style.display = isProfiled ? 'block' : 'none';
  if (!isProfiled) return;

  const list = document.getElementById('groupsList');
  if (!list) return;
  
  let quarterTabs = `<div style="display:flex; gap:5px; margin-bottom: 15px; flex-wrap:wrap;">`;
  quarters.forEach((q, i) => {
    quarterTabs += `<button class="btn-secondary" style="padding: 6px 12px; font-size: 11px; ${groupActiveQuarter === i ? 'background:var(--primary); color:#fff; border-color:var(--primary)' : ''}" onclick="switchGroupQuarter(${i})">${escapeHtml(q.name)}</button>`;
  });
  quarterTabs += `</div>`;

  if (!classGroups.length) {
    list.innerHTML = quarterTabs + '<div class="special-empty">Групп нет. Добавьте группу ниже.</div>';
    return;
  }

  list.innerHTML = quarterTabs + classGroups.map(g => {
    const s = (g.schedules && g.schedules[groupActiveQuarter]) ? g.schedules[groupActiveQuarter] : { 1:7, 2:7, 3:7, 4:7, 5:7 };
    return `<div style="padding: 15px; border: 1px solid var(--border); border-radius: 14px; margin-bottom: 12px; background: var(--input-bg);">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 10px;">
        <input type="text" value="${escapeHtml(g.name)}" 
               onblur="renameClassGroup('${g.id}', this.value); this.style.borderColor='transparent'; this.style.background='transparent';"
               onfocus="this.style.borderColor='var(--primary)'; this.style.background='var(--card)';"
               style="flex:1; padding: 6px 8px; border-radius: 8px; border: 1px solid transparent; background: transparent; color: var(--text); font-weight: 800; font-size: 15px; min-width: 0;">
        <button class="special-item-del" onclick="deleteClassGroup('${g.id}')" aria-label="Удалить группу" title="Удалить группу">✕</button>
      </div>
      <div class="schedule-grid">
        ${[1,2,3,4,5].map(d => `<div class="schedule-item"><label>${['Пн','Вт','Ср','Чт','Пт'][d-1]}</label><input type="number" min="0" max="15" value="${s[d] ?? 7}" onchange="updateGroupSchedule('${g.id}', ${d}, this.value)"></div>`).join('')}
      </div>
    </div>`;
  }).join('');
}

function switchGroupQuarter(idx) {
  groupActiveQuarter = idx;
  renderGroups();
}

async function addClassGroup() {
  const name = document.getElementById('newGroupName').value.trim();
  if (!name) { toast('Введите название'); return; }
  const { data, error } = await sb.from('class_groups').insert({ class_id: currentClassId, name }).select().single();
  if (error) { toast(error.message); return; }
  classGroups.push(data);
  document.getElementById('newGroupName').value = '';
  renderGroups(); toast('Группа добавлена');
}

async function renameClassGroup(id, newName) {
  const val = (newName || '').trim();
  if (!val) { renderGroups(); return; }
  const grp = classGroups.find(g => g.id === id);
  if (!grp || grp.name === val) return;
  const { error } = await sb.from('class_groups').update({ name: val }).eq('id', id);
  if (error) { toast('Ошибка: ' + error.message); renderGroups(); return; }
  grp.name = val; toast('Название обновлено');
}

async function updateGroupSchedule(id, dow, val) {
  const grp = classGroups.find(g => g.id === id);
  if (!grp) return;
  if (!grp.schedules) grp.schedules = {};
  if (!grp.schedules[groupActiveQuarter]) grp.schedules[groupActiveQuarter] = { 1: 7, 2: 7, 3: 7, 4: 7, 5: 7 };
  else {
    for (let d = 1; d <= 5; d++) if (grp.schedules[groupActiveQuarter][d] === undefined) grp.schedules[groupActiveQuarter][d] = 7;
  }
  grp.schedules[groupActiveQuarter][dow] = Math.max(0, parseInt(val, 10) || 0);
  const { data, error } = await sb.from('class_groups').update({ schedules: grp.schedules }).eq('id', id).select('id');
  if (error || data?.length !== 1) { toast('Расписание не сохранено: ' + errorMessage(error)); return; }
  toast('Расписание группы обновлено');
}

async function deleteClassGroup(id) {
  if (!confirm('Удалить группу? Ученики из неё вернутся на общее расписание.')) return;
  const { data, error } = await sb.from('class_groups').delete().eq('id', id).select('id');
  if (error || data?.length !== 1) { toast('Группа не удалена: ' + errorMessage(error)); return; }
  Object.keys(studentGroups).forEach(sid => { if (studentGroups[sid] === id) delete studentGroups[sid]; });
  classGroups = classGroups.filter(g => g.id !== id);
  renderGroups();
}

async function saveClassName() {
  const val = document.getElementById('classNameInput').value.trim();
  const { error } = await sb.from('classes').update({ name: val }).eq('id', currentClassId);
  if (error) { toast('Ошибка: ' + error.message); return; }
  className = val; updateHeader(); toast('Сохранено');
}

async function saveQuarters() {
  const q = quarters[activeQuarterTab];
  if (!q) return;
  q.from = document.getElementById('qFrom' + activeQuarterTab).value;
  q.to = document.getElementById('qTo' + activeQuarterTab).value;
  const newSched = { 0:0, 1:0, 2:0, 3:0, 4:0, 5:0, 6:0 };
  for (let d = 1; d <= 5; d++) newSched[d] = Math.max(0, parseInt(document.getElementById(`qSched${activeQuarterTab}_${d}`).value) || 0);
  q.schedule = newSched;

  const ok = await saveSettings(); if (!ok) return;
  refreshQuarterSelect(); toast('Сохранено');
}

async function saveSchedule() {
  for (let d = 1; d <= 5; d++) schedule[d] = Math.max(0, parseInt(document.getElementById('sched' + d).value) || 0);
  schedule[0] = 0; schedule[6] = 0;
  const ok = await saveSettings(); if (ok) toast('Сохранено');
}

async function saveExcludedDates() {
  excludedDates = document.getElementById('excludedDatesEditor').value.split('\n').map(s => s.trim()).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s)).sort();
  document.getElementById('excludedDatesEditor').value = excludedDates.join('\n');
  const ok = await saveSettings(); if (ok) toast('Сохранено');
}

async function fillBelarusHolidays() {
  const year = new Date().getFullYear();
  const years = [year, year + 1];
  const added = new Set(excludedDates);
  years.forEach(y => {
    added.add(`${y}-01-01`); added.add(`${y}-01-07`); added.add(`${y}-03-08`); added.add(`${y}-05-01`);
    added.add(`${y}-05-09`); added.add(`${y}-07-03`); added.add(`${y}-11-07`); added.add(`${y}-12-25`);
  });
  excludedDates = [...added].sort();
  document.getElementById('excludedDatesEditor').value = excludedDates.join('\n');
  const ok = await saveSettings(); if (ok) toast('Праздники добавлены');
}

async function addSpecialDay() {
  const date = document.getElementById('spDate').value;
  const lessons = Math.max(1, Math.min(15, parseInt(document.getElementById('spLessons').value, 10) || 1));
  if (!date) { alert('Выберите дату'); return; }
  if (specialDays.find(s => s.date === date)) { if (!confirm('Такая дата уже есть. Заменить?')) return; specialDays = specialDays.filter(s => s.date !== date); }
  specialDays.push({ date, lessons }); specialDays.sort((a, b) => a.date.localeCompare(b.date));
  excludedDates = excludedDates.filter(d => d !== date);
  document.getElementById('excludedDatesEditor').value = excludedDates.join('\n');
  document.getElementById('spDate').value = '';
  const ok = await saveSettings(); if (!ok) return;
  renderSpecialDaysList(); toast('Добавлен');
}

async function removeSpecialDay(date) {
  if (!confirm('Удалить?')) return;
  specialDays = specialDays.filter(s => s.date !== date);
  const ok = await saveSettings(); if (!ok) return;
  renderSpecialDaysList(); toast('Удалено');
}

function renderSpecialDaysList() {
  const el = document.getElementById('specialDaysList');
  if (!specialDays.length) { el.innerHTML = '<div class="special-empty">Нет дней</div>'; return; }
  const dowNames = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  el.innerHTML = specialDays.map(s => `<div class="special-item">
    <span class="special-item-date">${formatDateRu(s.date)}</span>
    <span class="special-item-dow">(${dowNames[dowOf(s.date)]})</span>
    <span class="special-item-lessons">${s.lessons} ур.</span>
    <button class="special-item-del" onclick="removeSpecialDay('${s.date}')" aria-label="Удалить особый день">✕</button>
  </div>`).join('');
}

async function saveSettings() {
  if (!currentClassId) return false;
  try {
    const { error } = await sb.from('class_settings').upsert({
      class_id: currentClassId, schedule, quarters, excluded_dates: excludedDates, special_days: specialDays, is_profiled: isProfiled
    }, { onConflict: 'class_id' });
    if (error) { toast('Ошибка сохранения настроек: ' + error.message); return false; }
    return true;
  } catch (e) { toast('Ошибка сохранения: ' + e.message); return false; }
}

function refreshQuarterSelect() {
  const sel = document.getElementById('quarterSelect');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">Вручную</option>' + quarters.map((q, i) => `<option value="${i}">${escapeHtml(q.name)}</option>`).join('');
  if (cur !== '') sel.value = cur;
}

function onQuarterChange() {
  const idx = document.getElementById('quarterSelect').value;
  if (idx === '') return;
  const q = quarters[parseInt(idx, 10)];
  if (q && q.from && q.to) {
    document.getElementById('report1From').value = q.from;
    document.getElementById('report1To').value = q.to;
    updateReport1Badge();
    if (lastReport1) runReport1();
  }
}

function onReport1DateChange() { document.getElementById('quarterSelect').value = ''; updateReport1Badge(); }

function updateReport1Badge() {
  const from = document.getElementById('report1From').value, to = document.getElementById('report1To').value, badge = document.getElementById('report1EduBadge');
  if (!from || !to || from > to) { badge.textContent = '📚 —'; return; }
  badge.textContent = `📚 ${getEducationDays(from, to).length} уч. дн.`;
}

function updateReport2Badge() {
  const mStr = document.getElementById('report2Month').value, badge = document.getElementById('report2EduBadge');
  if (!mStr) { badge.textContent = '📚 —'; return; }
  const [y, m] = mStr.split('-').map(Number); const lastD = new Date(y, m, 0).getDate();
  const from = `${y}-${String(m).padStart(2, '0')}-01`, to = `${y}-${String(m).padStart(2, '0')}-${String(lastD).padStart(2, '0')}`;
  badge.textContent = `📚 ${getEducationDays(from, to).length} уч. дн.`;
}

function initReportDates() {
  const f = document.getElementById('report1From'), t = document.getElementById('report1To'), m = document.getElementById('report2Month');
  if (!f.value) {
    const today = todayStr(); const curQ = quarters.find(q => today >= q.from && today <= q.to) || quarters[0];
    if (curQ) { f.value = curQ.from; t.value = curQ.to; }
  }
  if (!m.value) m.value = todayStr().slice(0, 7);
  updateReport1Badge(); updateReport2Badge();
}

function switchReportPane(name) {
  document.querySelectorAll('.report-tab').forEach(b => b.classList.toggle('active', b.dataset.report === name));
  document.querySelectorAll('.report-pane').forEach(p => p.classList.toggle('active', p.id === 'reportPane-' + name));
}

function exportCSV() {
  const day = getDayData();
  let csv = 'Дата;№;ФИО;Статус;Причина;Комментарий\n';
  students.forEach((name, i) => {
    const a = day[i]; const st = a ? 'Отсутствует' : 'Присутствует';
    const rs = a ? (REASONS[a.reason]?.label || '') : ''; const cm = a && a.comment ? a.comment : '';
    const csvCell = value => String(value).replace(/^[\s]*[=+@-]|^[\t\r\n]/, match => "'" + match).replace(/"/g, '""');
    const safeName = csvCell(name); const safeCm = csvCell(cm);
    csv += `${dateInput.value};${i + 1};"${safeName}";${st};${rs};"${safeCm}"\n`;
  });
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = `день_${dateInput.value}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function switchTab(name) {
  document.querySelectorAll('.side-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
  
  if (name === 'settings') loadSettingsForm();
  if (name === 'reports') initReportDates();
  if (name === 'documents') initDocumentsTab(); // <--- ЭТО ДОЛЖНО БЫТЬ
  
  const body = document.body;
  body.classList.remove('tab-attendance-active', 'tab-reports-active', 'tab-settings-active', 'tab-documents-active');
  body.classList.add('tab-' + name + '-active');
}

// ==========================================
// ЛОГИКА ВКЛАДКИ "ДОКУМЕНТЫ"
// ==========================================

function initDocumentsTab() {
  const sel = document.getElementById('docQuarterSelect');
  if (!sel) return;
  sel.innerHTML = quarters.map((q, i) => `<option value="${i}">${escapeHtml(q.name)}</option>`).join('');
  
  const today = todayStr();
  const currentQIdx = quarters.findIndex(q => today >= q.from && today <= q.to);
  docActiveQuarter = currentQIdx !== -1 ? currentQIdx : 0;
  sel.value = docActiveQuarter;
  
  renderDocumentsList();
}

function renderDocumentsList() {
  const sel = document.getElementById('docQuarterSelect');
  if (!sel) return;
  docActiveQuarter = parseInt(sel.value, 10);
  const q = quarters[docActiveQuarter];
  if (!q) return;

  // Очищаем выделение при перерисовке
  selectedDocIntervals.clear();
  const btnBulk = document.getElementById('docBulkBtn');
  if (btnBulk) btnBulk.style.display = 'none';
  const selAll = document.getElementById('docSelectAll');
  if (selAll) selAll.checked = false;

  const onlyOverdue = document.getElementById('docShowOverdue').checked;
  const tbody = document.getElementById('documentsListTbody');
  const intervals = [];

  const eduDays = getEducationDays(q.from, q.to);
  eduDays.forEach(dateStr => {
    const dayAbs = absences[dateStr] || {};
    Object.entries(dayAbs).forEach(([idxStr, a]) => {
      const idx = parseInt(idxStr, 10);
      const needDoc = ['medical', 'parents_family', 'parents_health', 'survey', 'sport'].includes(a.reason);
      if (needDoc && !a.doc && !a.archived) {
        // Считаем количество уроков, которые пропустил ученик в этот день
        const lessonsTotal = getDayLessons(dateStr, studentIds[idx]);
        let missed = lessonsTotal;
        if (a.full === false) {
          const f = Math.max(1, a.from);
          const t = Math.min(lessonsTotal, a.to);
          missed = (t >= f) ? (t - f + 1) : 0;
        }
        intervals.push({ dateStr, idx, reason: a.reason, full: a.full !== false, missed: missed });
      }
    });
  });

  if (intervals.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><span class="emoji">🎉</span>Все документы сданы! Долгов нет.</div></td></tr>`;
    return;
  }

  const byStudent = {};
  intervals.forEach(item => {
    if (!byStudent[item.idx]) byStudent[item.idx] = [];
    byStudent[item.idx].push(item);
  });

  const finalRows = [];
  const today = new Date(todayStr());
  today.setHours(0,0,0,0);

  Object.entries(byStudent).forEach(([idxStr, items]) => {
    const idx = parseInt(idxStr, 10);
    items.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
    let currentInterval = null;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!currentInterval) {
        currentInterval = { 
          start: item.dateStr, end: item.dateStr, reason: item.reason, 
          dates: [item.dateStr], idx, full: item.full, missedLessons: item.missed 
        };
      } else {
        const prevDate = new Date(currentInterval.end + 'T00:00:00');
        let nextEduDate = new Date(prevDate);
        nextEduDate.setDate(nextEduDate.getDate() + 1);
        
        while (!isEducationDay(formatDate(nextEduDate))) {
          nextEduDate.setDate(nextEduDate.getDate() + 1);
        }
        
        if (formatDate(nextEduDate) === item.dateStr && item.reason === currentInterval.reason) {
          currentInterval.end = item.dateStr;
          currentInterval.dates.push(item.dateStr);
          if (!item.full) currentInterval.full = false; // Если хотя бы один день неполный, помечаем интервал
          currentInterval.missedLessons += item.missed;
        } else {
          finalRows.push(currentInterval);
          currentInterval = { 
            start: item.dateStr, end: item.dateStr, reason: item.reason, 
            dates: [item.dateStr], idx, full: item.full, missedLessons: item.missed 
          };
        }
      }
    }
    if (currentInterval) finalRows.push(currentInterval);
  });

  const rowsHtml = [];
  finalRows.forEach(row => {
    const endDate = new Date(row.end + 'T00:00:00');
    const diffDays = Math.ceil(Math.abs(today - endDate) / (1000 * 60 * 60 * 24));
    const isOverdue = diffDays > DOCUMENT_OVERDUE_DAYS;
    
    if (onlyOverdue && !isOverdue) return;

    const name = students[row.idx];
    const reasonLabel = REASONS[row.reason]?.label || row.reason;
    const dateRange = row.start === row.end ? formatDateRu(row.start) : `${formatDateRu(row.start)} — ${formatDateRu(row.end)}`;
    
    // Визуализация дней и уроков
    let daysText = row.full ? row.dates.length : `${row.dates.length} <span style="color:var(--danger); font-size:10px;">(неполн.)</span>`;
    let lessonsText = row.missedLessons;

    let actionHtml = `<button class="btn-primary" onclick="markDocProvided('${row.start}', '${row.end}', ${row.idx})" style="padding: 6px 10px; font-size: 11px; background:${isOverdue ? '#ef4444' : ''};">✅ Отметить сдачу</button>`;
    
    // НОВАЯ КНОПКА КАЛЕНДАРЯ
    actionHtml += ` <button class="btn-secondary" onclick="openDocDateModal('${row.start}', '${row.end}', ${row.idx})" style="padding: 6px 8px; font-size: 11px;" aria-label="Указать дату сдачи" title="Указать дату сдачи">📅</button>`;

    if (isOverdue) {
      actionHtml += ` <button class="btn-secondary" onclick="archiveDoc('${row.start}', '${row.end}', ${row.idx})" style="padding: 6px 10px; font-size: 11px;" title="Скрыть из списка">🚫 Списать</button>`;
    }

    const rowKey = `${row.idx}_${row.start}_${row.end}`;

    rowsHtml.push(`
      <tr style="${isOverdue ? 'background: rgba(239, 68, 68, 0.05);' : ''}">
        <td><input type="checkbox" class="doc-row-chk" data-key="${rowKey}" onchange="toggleDocRow(this)" style="width:16px; height:16px; cursor:pointer;"></td>
        <td style="text-align:left; padding-left:15px; font-weight:600;">${escapeHtml(name)}</td>
        <td>${dateRange}</td>
        <td>${daysText}</td>
        <td><b>${lessonsText}</b></td>
        <td><span class="badge" style="background:rgba(var(--primary-rgb),0.1); color:var(--primary); font-size:11px;">${escapeHtml(reasonLabel)}</span></td>
        <td>${isOverdue ? '⚠️ ' : ''}${actionHtml}</td>
      </tr>`);
  });

  if (rowsHtml.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state">Нет документов, требующих внимания по выбранному фильтру.</div></td></tr>`;
  } else {
    tbody.innerHTML = rowsHtml.join('');
  }
}

// Обработчик клика по одному чекбоксу
window.toggleDocRow = function(chk) {
  const key = chk.dataset.key;
  if (chk.checked) selectedDocIntervals.add(key);
  else selectedDocIntervals.delete(key);
  
  const btn = document.getElementById('docBulkBtn');
  if (btn) btn.style.display = selectedDocIntervals.size > 0 ? 'inline-flex' : 'none';
};

// Обработчик клика по чекбоксу "Выделить все"
window.toggleDocSelectAll = function(chk) {
  const boxes = document.querySelectorAll('.doc-row-chk');
  boxes.forEach(b => {
    b.checked = chk.checked;
    const key = b.dataset.key;
    if (chk.checked) selectedDocIntervals.add(key);
    else selectedDocIntervals.delete(key);
  });
  const btn = document.getElementById('docBulkBtn');
  if (btn) btn.style.display = selectedDocIntervals.size > 0 ? 'inline-flex' : 'none';
};

// Массовое сохранение выбранных
async function markSelectedDocsProvided() {
  if (selectedDocIntervals.size === 0) return;
  if (!confirm(`Отметить документы сданными для ${selectedDocIntervals.size} записей?`)) return;

  const datesToSave = new Set();

  for (const key of selectedDocIntervals) {
    const [idxStr, start, end] = key.split('_');
    const idx = parseInt(idxStr, 10);
    
    let d = new Date(start + 'T00:00:00');
    const endD = new Date(end + 'T00:00:00');
    
    while (d <= endD) {
      const str = formatDate(d);
      if (absences[str]?.[idx]) {
        absences[str][idx].doc = true;
        datesToSave.add(str);
      }
      d.setDate(d.getDate() + 1);
    }
  }

  if (!await saveDays(Array.from(datesToSave))) { render(); renderDocumentsList(); return; }
  
  selectedDocIntervals.clear();
  const btn = document.getElementById('docBulkBtn');
  if (btn) btn.style.display = 'none';
  const selectAll = document.getElementById('docSelectAll');
  if (selectAll) selectAll.checked = false;
  
  toast('Выбранные документы отмечены как сданные');
  renderDocumentsList();
  render();
}

// Кнопка "Все сдали" (которая была вверху)
// Переменные для запоминания, какую строку мы редактируем
let currentDocDateTarget = null;

function openDocDateModal(startDate, endDate, idx) {
  currentDocDateTarget = { startDate, endDate, idx };
  const input = document.getElementById('docDateInput');
  // По умолчанию ставим сегодняшнюю дату
  input.value = todayStr();
  document.getElementById('docDateBackdrop').classList.add('open');
}

async function saveDocDate() {
  if (!currentDocDateTarget) return;
  const dateVal = document.getElementById('docDateInput').value;
  if (!dateVal) { toast('Выберите дату'); return; }

  const { startDate, endDate, idx } = currentDocDateTarget;
  
  // Идем по всем дням интервала и ставим галочку + дату
  let d = new Date(startDate + 'T00:00:00');
  const endD = new Date(endDate + 'T00:00:00');
  const datesToSave = [];
  
  while (d <= endD) {
    const str = formatDate(d);
    if (absences[str]?.[idx]) {
      absences[str][idx].doc = true;
      absences[str][idx].docDate = dateVal;
      datesToSave.push(str);
    }
    d.setDate(d.getDate() + 1);
  }

  document.getElementById('docDateBackdrop').classList.remove('open');
  currentDocDateTarget = null;

  if (!await saveDays(datesToSave)) { render(); renderDocumentsList(); return; }
  toast('Документ сдан (дата сохранена)');
  renderDocumentsList();
  render();
}

async function markDocProvided(startDate, endDate, idx) {
  if (!confirm('Отметить, что документ сдан за весь этот период?')) return;
  
  let d = new Date(startDate + 'T00:00:00');
  const endD = new Date(endDate + 'T00:00:00');
  const datesToSave = [];
  
  while (d <= endD) {
    const str = formatDate(d);
    if (absences[str]?.[idx]) {
      absences[str][idx].doc = true;
      datesToSave.push(str);
    }
    d.setDate(d.getDate() + 1);
  }
  
  if (!await saveDays(datesToSave)) { render(); renderDocumentsList(); return; }
  toast('Документ отмечен как сданный');
  renderDocumentsList();
  render();
}

async function markAllDocsProvided() {
  const sel = document.getElementById('docQuarterSelect');
  if (!sel) return;
  const q = quarters[parseInt(sel.value, 10)];
  if (!q) return;

  if (!confirm(`Вы уверены, что хотите отметить ВСЕ документы за ${q.name} как сданные?`)) return;

  const datesToSaveSet = new Set(); // Используем Set, чтобы не дублировать дни

  // Ищем все пропуски, требующие документа, в выбранной четверти
  const eduDays = getEducationDays(q.from, q.to);
  eduDays.forEach(dateStr => {
    const dayAbs = absences[dateStr] || {};
    Object.entries(dayAbs).forEach(([idxStr, a]) => {
      const needDoc = ['medical', 'health_admin', 'parents_family', 'parents_health'].includes(a.reason);
      // Если документ нужен и он ещё не сдан/не списан
      if (needDoc && !a.doc && !a.archived) {
        a.doc = true; // Ставим галочку в памяти
        datesToSaveSet.add(dateStr); // Запоминаем день, который нужно сохранить
      }
    });
  });

  const datesToSave = Array.from(datesToSaveSet);
  if (!datesToSave.length) {
    toast('Нет документов, которые нужно сдавать');
    return;
  }

  // Сохраняем все затронутые дни
  if (!await saveDays(datesToSave)) { render(); renderDocumentsList(); return; }
  
  toast(`Все документы за ${q.name} отмечены как сданные`);
  renderDocumentsList(); // Обновляем список (он станет пустым)
  render(); // Обновляем журнал, чтобы чекбоксы там тоже встали
}

async function archiveDoc(startDate, endDate, idx) {
  if (!confirm('Списать документ? Он пропадет из списка, но в журнале причина останется.')) return;
  
  let d = new Date(startDate + 'T00:00:00');
  const endD = new Date(endDate + 'T00:00:00');
  const datesToSave = [];
  
  while (d <= endD) {
    const str = formatDate(d);
    if (absences[str]?.[idx]) {
      absences[str][idx].archived = true;
      datesToSave.push(str);
    }
    d.setDate(d.getDate() + 1);
  }
  
  if (!await saveDays(datesToSave)) { render(); renderDocumentsList(); return; }
  toast('Документ списан');
  renderDocumentsList();
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2600);
}

document.addEventListener('keydown', e => {
  if (loggingOut || rosterSaving || document.querySelector('.modal-backdrop.open') || !currentClassId) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoLast(); return; }

  if (e.key >= '1' && e.key <= '9') {
    const reasonIdx = e.key - 1; const reason = REASON_KEYS[reasonIdx];
    if (!reason) return;
    if (selectedStudents.size > 0) {
      pushUndo('Изменение статуса (горячие клавиши)');
      const d = dateInput.value; if (!absences[d]) absences[d] = {};
      selectedStudents.forEach(idx => {
        const prev = absences[d][idx];
        if (prev && prev.reason && prev.full === false) {
          absences[d][idx] = { reason, full: false, from: prev.from, to: prev.to, comment: prev.comment, medical_reason: reason === 'medical' ? (prev.medical_reason || '') : '', doc: prev.doc || false, docDate: prev.docDate || null, archived: prev.archived || false };
        } else {
          absences[d][idx] = { reason, full: true, comment: prev ? prev.comment : '', medical_reason: reason === 'medical' ? (prev?.medical_reason || '') : '', doc: prev?.doc || false, docDate: prev?.docDate || null, archived: prev?.archived || false };
        }
      });
      persistChange(`Массовое изменение статуса (${REASONS[reason].label})`);
      selectedStudents.clear(); updateBulkPanel(); render(); toast(`Статус "${REASONS[reason].label}" применён к выбранным`);
    } else { toast(`Сначала выделите ученика чекбоксом, затем нажмите ${e.key}`); }
  }
});

async function init() {
  loadPrefs();
  document.querySelectorAll('.side-btn').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  document.getElementById('intervalBackdrop').addEventListener('click', e => { if (e.target.id === 'intervalBackdrop') closeIntervalModal(); });

  setupTableDelegation();

  const { data: { session } } = await sb.auth.getSession();
  if (session && session.user) { await afterLogin(session.user); } 
  else {
    document.getElementById('loginScreen').style.display = 'flex';
    document.querySelector('.container').style.display = 'none';
  }
}

switchTab('attendance');
init();
