/* Shared classic-script helpers. No database or DOM mutations. */
(function (global) {
  'use strict';
  const REPORT_CONSECUTIVE_DAYS = 3;
  const REPORT_LONG_ABSENCE_DAYS = 5;
  const SUPABASE_PAGE_SIZE = 500;
  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  function formatDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  function formatDateRu(str) {
    if (!str) return '';
    const [y, m, d] = str.split('-');
    return `${d}.${m}.${y}`;
  }

  function dateRange(from, to) {
    const res = [];
    let cur = new Date(from + 'T00:00:00');
    const end = new Date(to + 'T00:00:00');
    while (cur <= end) {
      res.push(formatDate(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return res;
  }

  function dowOf(str) {
    return new Date(str + 'T00:00:00').getDay();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  }

  function maxConsecutiveFull(absences, idx, eduDays, reason = null) {
    let max = 0, cur = 0;
    for (const d of eduDays) {
      const a = absences[d]?.[idx];
      const match = a && a.full && (!reason || a.reason === reason);
      if (match) { cur++; if (cur > max) max = cur; } else cur = 0;
    }
    return max;
  }

  function buildReport1(students, absences, from, to, eduDays) {
    // Список причин, которые считаются "Уважительными с документами"
    const RESP_REASONS = ['parents_family', 'survey', 'sport', 'cultural', 'ozdorovlenie'];

    const analysis = students.map((name, idx) => {
      const healthAdminMax = Math.max(maxConsecutiveFull(absences, idx, eduDays, 'health_admin'), maxConsecutiveFull(absences, idx, eduDays, 'parents_health'));
    
      // Считаем, сколько ВСЕГО полных дней ученик пропустил по уважительным причинам
      let totalRespDays = 0;
      for (const d of eduDays) {
        const a = absences[d]?.[idx];
        if (a && a.full && RESP_REASONS.includes(a.reason)) {
          totalRespDays++;
        }
      }

      return {
        name,
        anyMax: maxConsecutiveFull(absences, idx, eduDays),
        medMax: maxConsecutiveFull(absences, idx, eduDays, 'medical'),
        healthAdminMax: healthAdminMax,
        respTotalDays: totalRespDays, // <--- НОВОЕ ПОЛЕ
        norespMax: maxConsecutiveFull(absences, idx, eduDays, 'norespect'),
        otherMax: maxConsecutiveFull(absences, idx, eduDays, 'other')
      };
    });

    const f = pred => analysis.filter(pred).map(a => a.name);

    return {
      from, to,
      total: students.length,
      s3plus: f(a => a.anyMax >= REPORT_CONSECUTIVE_DAYS),
      med4: f(a => a.medMax >= REPORT_CONSECUTIVE_DAYS),
      healthAdmin4: f(a => a.healthAdminMax >= REPORT_CONSECUTIVE_DAYS),
      // В уважительные попадают те, у кого СУММА дней по всем этим причинам >= 3
      resp: f(a => a.respTotalDays >= REPORT_CONSECUTIVE_DAYS),
      noresp: f(a => a.norespMax >= REPORT_CONSECUTIVE_DAYS),
      other: f(a => a.otherMax >= REPORT_CONSECUTIVE_DAYS)
    };
  }


  // buildQuery must return a fresh, deterministically ordered SELECT builder.
  async function fetchAllPages(buildQuery) {
    const rows = [];
    for (let offset = 0; ;) {
      const { data, error } = await buildQuery().range(offset, offset + SUPABASE_PAGE_SIZE - 1);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('Некорректный ответ Supabase');
      if (!data.length) return rows;
      for (const row of data) rows.push(row);
      offset += data.length;
    }
  }
  async function readPages(buildQuery) {
    try { return { data: await fetchAllPages(buildQuery), error: null }; }
    catch (error) { return { data: null, error }; }
  }
  function errorMessage(error) {
    const code = String(error?.code || error?.status || '');
    if (['42501','403'].includes(code)) return 'Нет прав доступа. Проверьте учётную запись.';
    if (['401','PGRST301','PGRST303'].includes(code)) return 'Сессия истекла. Войдите повторно.';
    if (code === '23505') return 'Конфликт записей. Не повторяйте операцию без проверки данных.';
    if (code === '23503') return 'Запись связана с другими данными. Удаление невозможно.';
    return error?.message || 'Проверьте интернет и повторите попытку.';
  }
  global.AttendanceCommon = Object.freeze({ todayStr, formatDate, formatDateRu, dateRange,
    dowOf, escapeHtml, maxConsecutiveFull, buildReport1, fetchAllPages, readPages,
    errorMessage, REPORT_CONSECUTIVE_DAYS, REPORT_LONG_ABSENCE_DAYS, SUPABASE_PAGE_SIZE });
})(window);
