import { restFetch } from '../auth.js';
import { supabase } from '../supabase.js';
import { showModal, closeModal } from '../modals.js';
import { syncCosechaToCafeCortero } from '../utils/cafe_cortero_sync.js';

const DAYS_SHORT = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];
const DAYS_FULL = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getMonday(dateObj) {
  const d = new Date(dateObj);
  const dow = d.getDay();
  d.setDate(d.getDate() - dow + (dow === 0 ? -6 : 1));
  d.setHours(0, 0, 0, 0);
  return d;
}

export function formatLatas(val, emptyDash = false) {
  const n = Math.round((Number(val) || 0) * 4) / 4;
  if (n <= 0) return emptyDash ? '–' : '0';
  const whole = Math.floor(n);
  const frac = Math.round((n - whole) * 4);
  const fracStr = frac === 1 ? '¼' : frac === 2 ? '½' : frac === 3 ? '¾' : '';
  if (whole === 0) return fracStr || '0';
  return fracStr ? `${whole} ${fracStr}` : String(whole);
}

function getInitials(nombre) {
  if (!nombre) return '??';
  return nombre.trim().split(/\s+/).map(p => p[0]).join('').toUpperCase().slice(0, 2);
}

function getAvatarColor(seed) {
  const colors = ['#2d3e2c', '#2c666e', '#7b4f9e', '#6a1b9a', '#c75b39', '#3b5998', '#455743'];
  if (!seed) return colors[0];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = seed.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

function parseCosechaObs(obs) {
  const s = String(obs || '');
  if (!s.startsWith('[COSECHA_JSON]')) return null;
  try {
    return JSON.parse(s.slice('[COSECHA_JSON]'.length));
  } catch (_) {
    return null;
  }
}

export function createCosechaController(lote, containerId = 'dl-cosecha-wrap') {
  const empresaId = window._currentEmpresaId || localStorage.getItem('current_empresa_id') || lote?.empresa_id || '';
  const priceKey = `cosecha_precio_lata_${empresaId || 'default'}`;
  const hiddenKey = `cosecha_hidden_collectors_${empresaId || 'default'}_${lote?.id || 'lote'}`;

  const loadHiddenMap = () => {
    try { return JSON.parse(localStorage.getItem(hiddenKey) || '{}') || {}; } catch (_) { return {}; }
  };
  const saveHiddenMap = (mapObj) => {
    try { localStorage.setItem(hiddenKey, JSON.stringify(mapObj)); } catch (_) {}
  };
  const isHiddenForWeek = (pId, wsIso) => {
    const hMap = loadHiddenMap();
    const fromIso = hMap[String(pId)];
    return Boolean(fromIso && wsIso >= fromIso);
  };

  let currentWeekStart = getMonday(new Date());
  let selectedDateStr = fmtIso(new Date());
  let isDayFilterExplicit = false;
  let cosechaViewMode = 'week'; // 'week' | 'all'
  let allCollectorTotals = new Map(); // colKey -> { latas, pay, daysCount, weeksCount }
  let precioLata = parseFloat(localStorage.getItem(priceKey) || '40') || 40;
  let allPersonal = [];
  let weekRecordsByDate = new Map(); // iso -> { rowId, precio_lata, registros: [{ personal_id, nombre, latas }] }
  let collectorSummaries = [];
  let weekPaidMap = new Map(); // refTag -> { id, monto, descripcion }
  let activePendingWeeks = []; // pending/unupdated weeks (current or past)
  let registerBlockReason = '';

  const formatWeekTitleFullForIso = (wsIsoStr) => {
    const parts = String(wsIsoStr || '').slice(0, 10).split('-').map(Number);
    if (parts.length !== 3) return '';
    const s = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 12, 0, 0);
    if (Number.isNaN(s.getTime())) return '';
    const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6, 12, 0, 0);
    if (s.getMonth() === e.getMonth()) {
      return `Semana ${s.getDate()} - ${e.getDate()} ${MONTHS_FULL[s.getMonth()]} ${s.getFullYear()}`;
    }
    return `Semana ${s.getDate()} ${MONTHS_FULL[s.getMonth()]} - ${e.getDate()} ${MONTHS_FULL[e.getMonth()]} ${e.getFullYear()}`;
  };

  const formatWeekShortForIso = (wsIsoStr) => {
    const parts = String(wsIsoStr || '').slice(0, 10).split('-').map(Number);
    if (parts.length !== 3) return wsIsoStr || '';
    const s = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 12, 0, 0);
    if (Number.isNaN(s.getTime())) return wsIsoStr || '';
    const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6, 12, 0, 0);
    if (s.getMonth() === e.getMonth()) {
      return `${s.getDate()}–${e.getDate()} ${MONTHS_SHORT[s.getMonth()]}`;
    }
    return `${s.getDate()} ${MONTHS_SHORT[s.getMonth()]}–${e.getDate()} ${MONTHS_SHORT[e.getMonth()]}`;
  };

  const getWeekDates = () => {
    const arr = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(currentWeekStart);
      d.setDate(currentWeekStart.getDate() + i);
      arr.push(d);
    }
    return arr;
  };

  const getWeekRangeLabel = () => {
    const days = getWeekDates();
    const s = days[0];
    const e = days[6];
    if (s.getMonth() === e.getMonth()) {
      return `${s.getDate()} – ${e.getDate()} ${MONTHS_SHORT[s.getMonth()]} ${s.getFullYear()}`;
    }
    return `${s.getDate()} ${MONTHS_SHORT[s.getMonth()]} – ${e.getDate()} ${MONTHS_SHORT[e.getMonth()]} ${e.getFullYear()}`;
  };

  const getWeekTitleFull = () => formatWeekTitleFullForIso(fmtIso(getWeekDates()[0]));

  const loadAndRender = async (autoOpenColKey = null) => {
    const wrap = document.getElementById(containerId);
    if (!wrap) return;
    wrap.innerHTML = `<div style="padding:24px; text-align:center; color:#556b53; font-size:13px; font-weight:600;">Cargando cosecha...</div>`;

    try {
      const days = getWeekDates();
      const wsIso = fmtIso(days[0]);
      const weIso = fmtIso(days[6]);
      const eid = window._currentEmpresaId || localStorage.getItem('current_empresa_id') || lote?.empresa_id || '';

      const [personalRes, appsQuery, gastosQuery, cfgRes] = await Promise.all([
        restFetch('/rest/v1/personal?order=nombre.asc&select=*').catch(async () => {
          const loc = await supabase.from('personal').select('*').catch(() => ({ data: [] }));
          return (loc?.data || []).sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || '')));
        }),
        supabase.from('lote_aplicaciones').select('*').eq('lote_id', lote.id).catch(() => ({ data: [] })),
        supabase.from('gastos').select('*').eq('lote_id', lote.id).catch(() => ({ data: [] })),
        empresaId
          ? restFetch(`/rest/v1/empresa_config?empresa_id=eq.${encodeURIComponent(empresaId)}&select=precio_lata`).catch(() => [])
          : Promise.resolve([])
      ]);

      const dbPrecio = Number(Array.isArray(cfgRes) ? cfgRes[0]?.precio_lata : cfgRes?.precio_lata);
      if (dbPrecio > 0) {
        precioLata = dbPrecio;
        localStorage.setItem(priceKey, String(dbPrecio));
      }

      allPersonal = Array.isArray(personalRes) ? personalRes : [];
      const activePersonalIds = new Set(allPersonal.map(p => String(p.id)));
      const normColName = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      const activePersonalNames = new Set(allPersonal.map(p => normColName(p.nombre)).filter(Boolean));
      const allLoteApps = Array.isArray(appsQuery?.data) ? appsQuery.data : [];
      const apps = allLoteApps.filter(app => {
        const f = String(app.fecha || '').slice(0, 10);
        return f && f >= wsIso && f <= weIso;
      });
      const gastos = (gastosQuery?.data || []).filter(g => g.categoria === 'Cosecha');

      weekPaidMap = new Map();
      gastos.forEach(g => {
        const m = String(g.descripcion || '').match(/\[ref:cosecha_[^\]]+\]/g);
        if (m) {
          m.forEach(tag => {
            weekPaidMap.set(tag, {
              id: g.id,
              monto: Number(g.monto) || 0,
              descripcion: g.descripcion || ''
            });
          });
        }
      });

      const isDeletedUnpaidCollector = (r, wKey) => {
        if (!allPersonal.length) return false;
        const pid = r?.personal_id ? String(r.personal_id) : '';
        const nNorm = normColName(r?.nombre);
        const isActive = (pid && activePersonalIds.has(pid)) || (nNorm && activePersonalNames.has(nNorm));
        if (isActive) return false;
        const colKey = String(r?.personal_id || r?.nombre);
        const paid = weekPaidMap.get(`[ref:cosecha_${lote.id}_${colKey}_${wKey}]`);
        return !paid;
      };

      const todayLimitIso = fmtIso(new Date());
      const currentWeekMondayIso = fmtIso(getMonday(new Date()));
      const allWeeksMap = new Map(); // wsIso -> Map<colKey, { colKey, personal_id, nombre, latas, pay }>
      let allLoteTotalLatas = 0;
      let allLoteTotalPay = 0;
      const allLoteCutDays = new Set();
      const weekDaysMap = new Map(); // wKey -> Set<iso>
      const allColsMap = new Map(); // colKey -> totals across the whole lote
      allLoteApps.forEach(app => {
        const parsed = parseCosechaObs(app.observaciones);
        if (!parsed) return;
        const f = String(app.fecha || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return;
        if (f > todayLimitIso) return;
        const wKey = fmtIso(getMonday(new Date(`${f}T12:00:00`)));
        if (!allWeeksMap.has(wKey)) allWeeksMap.set(wKey, new Map());
        const weekCols = allWeeksMap.get(wKey);
        const pPrice = Number(parsed.precio_lata) || precioLata;
        (Array.isArray(parsed.registros) ? parsed.registros : []).forEach(r => {
          const l = Number(r.latas) || 0;
          if (l <= 0) return;
          if (isDeletedUnpaidCollector(r, wKey)) return;
          const colKey = String(r.personal_id || r.nombre);
          if (!weekCols.has(colKey)) {
            weekCols.set(colKey, {
              colKey,
              personal_id: r.personal_id,
              nombre: r.nombre || 'Colaborador',
              latas: 0,
              pay: 0,
            });
          }
          const entry = weekCols.get(colKey);
          entry.latas += l;
          entry.pay += Math.round(l * pPrice);

          allLoteTotalLatas += l;
          allLoteTotalPay += Math.round(l * pPrice);
          allLoteCutDays.add(f);
          if (!weekDaysMap.has(wKey)) weekDaysMap.set(wKey, new Set());
          weekDaysMap.get(wKey).add(f);
          if (!allColsMap.has(colKey)) {
            allColsMap.set(colKey, {
              colKey,
              personal_id: r.personal_id,
              nombre: r.nombre || 'Colaborador',
              latas: 0,
              pay: 0,
              daysSet: new Set(),
              weeksSet: new Set(),
              lastWsIso: ''
            });
          }
          const gEntry = allColsMap.get(colKey);
          gEntry.latas += l;
          gEntry.pay += Math.round(l * pPrice);
          gEntry.daysSet.add(f);
          gEntry.weeksSet.add(wKey);
          if (wKey > gEntry.lastWsIso) gEntry.lastWsIso = wKey;
        });
      });

      const allCollectorsHistory = Array.from(allColsMap.values())
        .map(c => ({ ...c, daysCount: c.daysSet.size, weeksCount: c.weeksSet.size }))
        .sort((a, b) => (b.latas - a.latas) || String(a.nombre || '').localeCompare(String(b.nombre || '')));
      allCollectorTotals = new Map(allCollectorsHistory.map(c => [c.colKey, c]));

      const allWeeksHistory = Array.from(allWeeksMap.entries()).map(([wKey, weekCols]) => {
        let totalLatas = 0;
        let totalPay = 0;
        let colsCount = 0;
        let anyUnsent = false;
        let anyChanged = false;
        for (const c of weekCols.values()) {
          totalLatas += Number(c.latas) || 0;
          totalPay += Number(c.pay) || 0;
          if ((Number(c.latas) || 0) > 0) colsCount++;
          const paid = weekPaidMap.get(`[ref:cosecha_${lote.id}_${c.colKey}_${wKey}]`);
          if (!paid && c.pay > 0) anyUnsent = true;
          else if (paid && Math.round(paid.monto) !== Math.round(c.pay)) anyChanged = true;
        }
        const status = anyChanged ? 'update' : (anyUnsent ? 'unsent' : 'paid');
        return {
          wsIso: wKey,
          weekShort: formatWeekShortForIso(wKey),
          weekYear: wKey.slice(0, 4),
          totalLatas,
          totalPay,
          colsCount,
          cutDaysCount: weekDaysMap.get(wKey)?.size || 0,
          status
        };
      }).filter(w => w.totalLatas > 0).sort((a, b) => b.wsIso.localeCompare(a.wsIso));

      const personalNameById = new Map(allPersonal.map(p => [String(p.id), p.nombre || '']));
      const tagPrefix = `[ref:cosecha_${lote.id}_`;
      for (const [tag, paidObj] of weekPaidMap.entries()) {
        if (!tag.startsWith(tagPrefix) || !tag.endsWith(']')) continue;
        const inner = tag.slice(tagPrefix.length, -1);
        const dateMatch = inner.match(/^(.+)_(\d{4}-\d{2}-\d{2})$/);
        if (!dateMatch) continue;
        const colKey = dateMatch[1];
        const wKey = dateMatch[2];
        if (!allWeeksMap.has(wKey)) allWeeksMap.set(wKey, new Map());
        const weekCols = allWeeksMap.get(wKey);
        if (!weekCols.has(colKey)) {
          weekCols.set(colKey, {
            colKey,
            personal_id: personalNameById.has(colKey) ? colKey : null,
            nombre: personalNameById.get(colKey) || colKey || 'Colaborador',
            latas: 0,
            pay: 0,
          });
        }
      }

      const pendingWeeksList = [];
      for (const [wKey, weekCols] of allWeeksMap.entries()) {
        const newCols = [];
        const changedCols = [];
        let totalLatas = 0;
        let paidTotal = 0;
        let targetTotal = 0;
        for (const col of weekCols.values()) {
          const refTag = `[ref:cosecha_${lote.id}_${col.colKey}_${wKey}]`;
          const paid = weekPaidMap.get(refTag);
          totalLatas += Number(col.latas) || 0;
          if (paid) paidTotal += Math.round(Number(paid.monto) || 0);
          targetTotal += Math.round(Number(col.pay) || 0);
          if (!paid && col.pay > 0) {
            newCols.push({ col, refTag });
          } else if (paid && Math.round(Number(paid.monto) || 0) !== Math.round(Number(col.pay) || 0)) {
            changedCols.push({ col, refTag, paid });
          }
        }
        if (newCols.length > 0 || changedCols.length > 0) {
          pendingWeeksList.push({
            wsIso: wKey,
            weekTitleFull: formatWeekTitleFullForIso(wKey),
            weekShort: formatWeekShortForIso(wKey),
            totalLatas,
            allCols: Array.from(weekCols.values()),
            newCols,
            changedCols,
            paidTotal,
            targetTotal,
            isUpdate: paidTotal > 0,
          });
        }
      }
      pendingWeeksList.sort((a, b) => b.wsIso.localeCompare(a.wsIso));

      const currentPendingWeek = pendingWeeksList.find(w => w.wsIso === wsIso) || null;
      if (currentPendingWeek) {
        activePendingWeeks = [currentPendingWeek];
      } else if (pendingWeeksList.length > 0) {
        activePendingWeeks = pendingWeeksList;
      } else {
        activePendingWeeks = [];
      }

      const otherPendingWeeks = pendingWeeksList.filter(w => w.wsIso !== wsIso);
      const priorPendingWeeks = pendingWeeksList.filter(w => w.wsIso < wsIso);
      if (priorPendingWeeks.length > 0) {
        const hasPriorUpdate = priorPendingWeeks.some(w => w.isUpdate);
        registerBlockReason = hasPriorUpdate
          ? 'Actualiza primero la semana anterior en Cuentas antes de registrar nuevos cortes.'
          : 'Envía primero la semana anterior a Cuentas antes de registrar nuevos cortes.';
      } else if (currentPendingWeek?.isUpdate) {
        registerBlockReason = 'Actualiza primero los cambios pendientes en Cuentas.';
      } else {
        registerBlockReason = '';
      }

      weekRecordsByDate = new Map();
      apps.forEach(app => {
        const parsed = parseCosechaObs(app.observaciones);
        if (!parsed) return;
        const f = String(app.fecha || '').slice(0, 10);
        if (!f) return;
        if (parsed.precio_lata && !localStorage.getItem(priceKey)) {
          precioLata = Number(parsed.precio_lata) || precioLata;
        }
        weekRecordsByDate.set(f, {
          rowId: app.id,
          precio_lata: Number(parsed.precio_lata) || precioLata,
          registros: Array.isArray(parsed.registros) ? parsed.registros : []
        });
      });

      // Aggregate per day and per collector
      const dayTotals = new Map();
      const colMap = new Map();
      let weekTotalLatas = 0;
      let weekTotalPay = 0;

      days.forEach(d => {
        const iso = fmtIso(d);
        const rec = weekRecordsByDate.get(iso);
        let dLatas = 0;
        if (rec) {
          const pPrice = rec.precio_lata || precioLata;
          rec.registros.forEach(r => {
            const l = Number(r.latas) || 0;
            if (l <= 0) return;
            if (isDeletedUnpaidCollector(r, wsIso)) return;
            dLatas += l;
            weekTotalLatas += l;
            const pay = Math.round(l * pPrice);
            weekTotalPay += pay;

            const key = String(r.personal_id || r.nombre);
            if (!colMap.has(key)) {
              colMap.set(key, {
                personal_id: r.personal_id,
                nombre: r.nombre || 'Colaborador',
                latas: 0,
                pay: 0,
                days: []
              });
            }
            const entry = colMap.get(key);
            entry.latas += l;
            entry.pay += pay;
            entry.days.push({ iso, dateObj: d, latas: l, pay, precio: pPrice });
          });
        }
        dayTotals.set(iso, dLatas);
      });

      // Asegurar que todo el personal activo para esta semana aparezca en la lista
      // (quienes fueron ocultados desde wsIso o antes solo salen si ya tienen latas registradas esa semana)
      allPersonal.forEach(p => {
        const key = String(p.id);
        if (!colMap.has(key) && !isHiddenForWeek(key, wsIso)) {
          colMap.set(key, {
            personal_id: p.id,
            nombre: p.nombre || 'Colaborador',
            latas: 0,
            pay: 0,
            days: []
          });
        }
      });

      collectorSummaries = Array.from(colMap.values()).sort((a, b) => {
        if (b.latas !== a.latas) return b.latas - a.latas;
        return String(a.nombre || '').localeCompare(String(b.nombre || ''));
      });

      const todayIso = fmtIso(new Date());
      if (selectedDateStr < wsIso || selectedDateStr > weIso) {
        if (todayIso >= wsIso && todayIso <= weIso) {
          selectedDateStr = todayIso;
        } else {
          const activeDay = [...days].reverse().find(d => (dayTotals.get(fmtIso(d)) || 0) > 0);
          selectedDateStr = activeDay ? fmtIso(activeDay) : wsIso;
        }
      }

      const hasAnyWeekPay = collectorSummaries.some(c => c.pay > 0);
      const hasAnyPaidInWeek = collectorSummaries.some(col => {
        const refTag = `[ref:cosecha_${lote.id}_${col.personal_id || col.nombre}_${wsIso}]`;
        return weekPaidMap.has(refTag);
      });
      const newWeekCols = collectorSummaries.filter(col => {
        const refTag = `[ref:cosecha_${lote.id}_${col.personal_id || col.nombre}_${wsIso}]`;
        return col.pay > 0 && !weekPaidMap.has(refTag);
      });
      const changedWeekCols = collectorSummaries.filter(col => {
        const refTag = `[ref:cosecha_${lote.id}_${col.personal_id || col.nombre}_${wsIso}]`;
        const paid = weekPaidMap.get(refTag);
        return Boolean(paid && Math.round(paid.monto) !== Math.round(col.pay));
      });
      const allWeekSent = hasAnyWeekPay && newWeekCols.length === 0 && changedWeekCols.length === 0;
      const weekNeedsUpdate = hasAnyPaidInWeek && (changedWeekCols.length > 0 || newWeekCols.length > 0);
      const weekPaidTotal = collectorSummaries.reduce((sum, col) => {
        const refTag = `[ref:cosecha_${lote.id}_${col.personal_id || col.nombre}_${wsIso}]`;
        const paid = weekPaidMap.get(refTag);
        return sum + (paid ? Math.round(paid.monto) : 0);
      }, 0);

      const syncCosechaFooterLabel = () => {
        const cosechaRow = document.getElementById('lote-footer-cosecha-row');
        const regBtn = document.getElementById('lote-footer-cos-register');
        if (regBtn) {
          if (selectedDateStr === todayIso) {
            regBtn.textContent = '+ Registrar hoy';
          } else {
            const sp = selectedDateStr.split('-').map(Number);
            regBtn.textContent = `+ Registrar ${sp[2]} ${MONTHS_SHORT[(sp[1] || 1) - 1] || ''}`;
          }
          if (registerBlockReason) {
            regBtn.disabled = true;
            regBtn.style.background = '#d8dfd6';
            regBtn.style.color = '#7a8a78';
            regBtn.style.boxShadow = 'none';
            regBtn.style.cursor = 'not-allowed';
            regBtn.style.opacity = '0.85';
            regBtn.title = registerBlockReason;
          } else {
            regBtn.disabled = false;
            regBtn.style.background = '#2d3e2c';
            regBtn.style.color = '#ffffff';
            regBtn.style.boxShadow = '0 3px 10px rgba(45,62,44,0.22)';
            regBtn.style.cursor = 'pointer';
            regBtn.style.opacity = '1';
            regBtn.title = '';
          }
        }
        const gastosBtn = document.getElementById('lote-footer-cos-gastos');
        if (gastosBtn) {
          if (activePendingWeeks.length === 0) {
            gastosBtn.style.display = 'none';
            if (cosechaRow) cosechaRow.style.gridTemplateColumns = '1fr';
          } else {
            if (cosechaRow) cosechaRow.style.gridTemplateColumns = 'minmax(0, 1.15fr) minmax(0, 1fr)';
            gastosBtn.style.display = 'flex';
            gastosBtn.disabled = false;
            gastosBtn.style.opacity = '1';
            gastosBtn.style.cursor = 'pointer';
            const totalPaidPrev = activePendingWeeks.reduce((s, w) => s + w.paidTotal, 0);
            const totalTargetNew = activePendingWeeks.reduce((s, w) => s + w.targetTotal, 0);
            const isUpdateMode = activePendingWeeks.some(w => w.isUpdate);
            if (isUpdateMode) {
              gastosBtn.style.flexDirection = 'row';
              gastosBtn.style.alignItems = 'center';
              gastosBtn.style.justifyContent = 'center';
              gastosBtn.style.gap = '6px';
              gastosBtn.style.padding = '0 10px';
              gastosBtn.style.background = '#fff3ea';
              gastosBtn.style.borderColor = '#e6b896';
              gastosBtn.style.color = '#b34200';
              gastosBtn.innerHTML = `
                <span class="material-symbols-outlined" style="font-size:17px; color:#b34200; flex-shrink:0;">sync</span>
                <span style="font-size:12.5px; font-weight:800; line-height:1; white-space:nowrap;">Actualizar</span>
                <span style="background:#ffffff; border:1px solid #f0cdb3; color:#b34200; border-radius:999px; padding:3px 8px; font-size:12px; font-weight:800; line-height:1.1; white-space:nowrap;">L ${totalTargetNew.toLocaleString('es-HN')}</span>
              `;
            } else {
              gastosBtn.style.flexDirection = 'row';
              gastosBtn.style.alignItems = 'center';
              gastosBtn.style.justifyContent = 'center';
              gastosBtn.style.gap = '7px';
              gastosBtn.style.padding = '0 12px';
              gastosBtn.style.background = '#edf4eb';
              gastosBtn.style.borderColor = '#c3d6bf';
              gastosBtn.style.color = '#1e3e2b';
              gastosBtn.innerHTML = `
                <span class="material-symbols-outlined" style="font-size:17px; color:#2d3e2c; flex-shrink:0;">payments</span>
                <span style="font-size:12.5px; font-weight:800; line-height:1; white-space:nowrap;">Pagar</span>
                <span style="background:#ffffff; border:1px solid #cde0c9; color:#1b6e1b; border-radius:999px; padding:3px 9px; font-size:12.5px; font-weight:800; line-height:1.1; white-space:nowrap;">L ${totalTargetNew.toLocaleString('es-HN')}</span>
              `;
            }
          }
        }
      };
      syncCosechaFooterLabel();

      const selDayRec = weekRecordsByDate.get(selectedDateStr);
      const selDayPrice = selDayRec?.precio_lata || precioLata;
      const selDayLatasMap = new Map();
      (selDayRec?.registros || []).forEach(r => {
        selDayLatasMap.set(String(r.personal_id || r.nombre), Number(r.latas) || 0);
      });
      const selParts = selectedDateStr.split('-').map(Number);
      const selDateObj = new Date(selParts[0], (selParts[1] || 1) - 1, selParts[2] || 1);
      const selDayLabel = `${DAYS_SHORT[selDateObj.getDay()]} ${selDateObj.getDate()} ${MONTHS_SHORT[selDateObj.getMonth()]}`;

      collectorSummaries.sort((a, b) => {
        if (isDayFilterExplicit) {
          const la = selDayLatasMap.get(String(a.personal_id || a.nombre)) || 0;
          const lb = selDayLatasMap.get(String(b.personal_id || b.nombre)) || 0;
          if (lb !== la) return lb - la;
        }
        if (b.latas !== a.latas) return b.latas - a.latas;
        if (b.pay !== a.pay) return b.pay - a.pay;
        return String(a.nombre || '').localeCompare(String(b.nombre || ''));
      });

      const showOtherInMain = weekTotalLatas === 0 && otherPendingWeeks.length > 0;
      const pendingOtherCols = [];
      if (showOtherInMain) {
        otherPendingWeeks.forEach(pw => {
          [...(pw.changedCols || []), ...(pw.newCols || [])].forEach(entry => {
            if (!entry?.col) return;
            pendingOtherCols.push({
              col: entry.col,
              refTag: entry.refTag,
              paid: entry.paid || null,
              pw
            });
          });
        });
        pendingOtherCols.sort((a, b) => {
          if (b.pw.wsIso !== a.pw.wsIso) return b.pw.wsIso.localeCompare(a.pw.wsIso);
          if ((b.col.latas || 0) !== (a.col.latas || 0)) return (b.col.latas || 0) - (a.col.latas || 0);
          return String(a.col.nombre || '').localeCompare(String(b.col.nombre || ''));
        });
      }
      const showPendingOtherCols = showOtherInMain && pendingOtherCols.length > 0;
      const otherPendingLatas = otherPendingWeeks.reduce((s, w) => s + (Number(w.totalLatas) || 0), 0);
      const otherHasUpdate = otherPendingWeeks.some(w => w.isUpdate);
      const currentWeekUnsent = hasAnyWeekPay && !allWeekSent && !weekNeedsUpdate;

      const summaryTitleText = showOtherInMain
        ? (otherPendingWeeks.length === 1
          ? `Total sem. ${escapeHtml(otherPendingWeeks[0].weekShort)}`
          : `Pendiente · ${otherPendingWeeks.length} semanas`)
        : 'Total de la semana';

      const summaryLatasText = showOtherInMain
        ? `${formatLatas(otherPendingLatas)} latas`
        : `${formatLatas(weekTotalLatas)} latas`;

      const summaryBadgeHtml = showOtherInMain
        ? (otherHasUpdate
          ? `<span style="display:inline-flex; align-items:center; gap:4px; background:#ffede1; border:1px solid #f3cfb7; color:#b34200; font-size:10.5px; font-weight:800; padding:2px 8px; border-radius:999px;">↻ Por actualizar</span>`
          : `<span style="display:inline-flex; align-items:center; gap:4px; background:#fff7e0; border:1px solid #f2d99b; color:#92400e; font-size:10.5px; font-weight:800; padding:2px 8px; border-radius:999px;"><span style="width:6px;height:6px;border-radius:50%;background:#d97706;"></span>Sin pagar</span>`)
        : (allWeekSent
          ? `<span style="display:inline-flex; align-items:center; gap:4px; background:#e2f2e0; border:1px solid #c5e2c1; color:#1b6e1b; font-size:10.5px; font-weight:800; padding:2px 8px; border-radius:999px;">✓ Pagado</span>`
          : (weekNeedsUpdate
            ? `<span style="display:inline-flex; align-items:center; gap:4px; background:#ffede1; border:1px solid #f3cfb7; color:#b34200; font-size:10.5px; font-weight:800; padding:2px 8px; border-radius:999px;">↻ Por actualizar</span>`
            : (currentWeekUnsent
              ? `<span style="display:inline-flex; align-items:center; gap:4px; background:#fff7e0; border:1px solid #f2d99b; color:#92400e; font-size:10.5px; font-weight:800; padding:2px 8px; border-radius:999px;"><span style="width:6px;height:6px;border-radius:50%;background:#d97706;"></span>Sin pagar</span>`
              : '')));

      const otherPendingRowsHtml = otherPendingWeeks.length > 0 ? `
        <div style="border-top:1px dashed #d5e2d2; margin-top:10px; padding-top:8px; display:flex; flex-direction:column; gap:6px;">
          ${(showOtherInMain && otherPendingWeeks.length === 1) ? (() => {
            const pw = otherPendingWeeks[0];
            return `
              <button type="button" class="cos-jump-pending-week" data-ws-iso="${pw.wsIso}" style="width:100%; background:none; border:none; padding:2px 0; display:flex; align-items:center; justify-content:space-between; gap:8px; cursor:pointer; font-family:'Work Sans',sans-serif; text-align:left;">
                <span style="font-size:11.5px; font-weight:600; color:#8a4b24;">${pw.isUpdate ? 'Pendiente de actualizar en Cuentas' : 'Pendiente de enviar a Cuentas'}</span>
                <span style="display:inline-flex; align-items:center; gap:2px; font-size:11.5px; font-weight:700; color:#b34200; white-space:nowrap;">
                  <span>Ver semana</span>
                  <span class="material-symbols-outlined" style="font-size:16px;">chevron_right</span>
                </span>
              </button>
            `;
          })() : otherPendingWeeks.map(pw => `
            <button type="button" class="cos-jump-pending-week" data-ws-iso="${pw.wsIso}" style="width:100%; background:none; border:none; padding:2px 0; display:flex; align-items:center; justify-content:space-between; gap:8px; cursor:pointer; font-family:'Work Sans',sans-serif; text-align:left;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0;">
                <span style="font-size:11.5px; font-weight:700; color:#5a6b58;">Pendiente · Sem. ${escapeHtml(pw.weekShort)}</span>
                ${pw.isUpdate
                  ? `<span style="display:inline-flex; align-items:center; gap:2px; background:#ffede1; color:#b34200; font-size:9.5px; font-weight:800; padding:1px 6px; border-radius:999px;">↻ Por actualizar</span>`
                  : `<span style="display:inline-flex; align-items:center; gap:2px; background:#fef3c7; color:#92400e; font-size:9.5px; font-weight:800; padding:1px 6px; border-radius:999px;">Sin enviar</span>`}
                <span style="font-size:12px; font-weight:800; color:#1b6e1b;">${formatLatas(pw.totalLatas)} latas</span>
              </div>
              <span style="display:inline-flex; align-items:center; gap:2px; font-size:11.5px; font-weight:700; color:#b34200; white-space:nowrap; flex-shrink:0;">
                <span>Ver</span>
                <span class="material-symbols-outlined" style="font-size:16px;">chevron_right</span>
              </span>
            </button>
          `).join('')}
        </div>
      ` : '';

      const toggleBtnHtml = (isAll) => `
        <button type="button" id="cos-toggle-view-btn" style="height:34px; padding:0 13px; border-radius:999px; border:1px solid #d5e2d2; background:#ffffff; color:#1e3e2b; font-size:12px; font-weight:700; display:inline-flex; align-items:center; gap:5px; cursor:pointer; white-space:nowrap; flex-shrink:0; font-family:'Work Sans',sans-serif;">
          <span>${isAll ? 'Ver semana' : 'Toda la cosecha'}</span>
        </button>
      `;

      const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
      const statusChipHtml = (st) => st === 'paid'
        ? '<span style="color:#1b6e1b;font-weight:700;">✔ Pagado</span>'
        : (st === 'update'
          ? '<span style="color:#b34200;font-weight:700;">↻ Por actualizar</span>'
          : '<span style="color:#92400e;font-weight:700;">Sin enviar</span>');

      const allModeHtml = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:12px; margin-bottom:10px; padding:0 2px;">
          <span style="font-size:14.5px; font-weight:800; color:#111827;">Toda la cosecha</span>
          ${toggleBtnHtml(true)}
        </div>

        <div style="background:#f2f5f0; border-radius:16px; padding:12px 14px; margin-bottom:16px;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
            <div>
              <div style="font-size:11.5px; color:#5a6b58; font-weight:600;">Total cosecha del lote</div>
              <div style="font-size:21px; font-weight:800; color:${allLoteTotalLatas > 0 ? '#1b6e1b' : '#111827'}; margin-top:2px;">${formatLatas(allLoteTotalLatas)} ${allLoteTotalLatas === 1 ? 'lata' : 'latas'}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:11.5px; color:#5a6b58; font-weight:600;">Costo de corte</div>
              <div style="font-size:20px; font-weight:800; color:#b34200; margin-top:2px;">L ${Math.round(allLoteTotalPay).toLocaleString('es-HN')}</div>
            </div>
          </div>
          <div style="border-top:1px dashed #d5e2d2; margin-top:10px; padding-top:8px; font-size:11.5px; font-weight:600; color:#5a6b58;">
            ${plural(allWeeksHistory.length, 'semana', 'semanas')} · ${plural(allLoteCutDays.size, 'día de corte', 'días de corte')} · ${plural(allCollectorsHistory.length, 'colaborador', 'colaboradores')}
          </div>
        </div>

        ${allWeeksHistory.length === 0 ? `
          <div style="padding:24px 12px; text-align:center; color:#6b7280; font-size:13px; background:#f5f7f3; border-radius:14px;">
            Aún no hay cosecha registrada en este lote.
          </div>
        ` : `
          <div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; color:#4a5d48; margin-bottom:8px;">
            Total por colaborador · Toca para ver
          </div>
          ${allCollectorsHistory.map(c => `
            <div class="cos-all-col-card" data-col-key="${escapeHtml(c.colKey)}" data-ws-iso="${escapeHtml(c.lastWsIso)}" style="background:#f5f7f3; border-radius:16px; padding:11px 14px; margin-bottom:8px; cursor:pointer; border:1px solid #e6ece4;">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
                <div style="display:flex; align-items:center; gap:12px; min-width:0; flex:1;">
                  <div style="width:40px; height:40px; border-radius:50%; background:${getAvatarColor(c.nombre)}; color:#ffffff; font-size:14px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                    ${escapeHtml(getInitials(c.nombre))}
                  </div>
                  <div style="min-width:0; flex:1;">
                    <div style="font-size:13.5px; font-weight:700; color:#111827; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(c.nombre)}</div>
                    <div style="font-size:12px; color:#5a6b58; margin-top:1px;">
                      <span style="color:#1b6e1b; font-weight:800;">${formatLatas(c.latas)} ${c.latas === 1 ? 'lata' : 'latas'}</span> · ${plural(c.daysCount, 'día', 'días')} · ${plural(c.weeksCount, 'semana', 'semanas')}
                    </div>
                  </div>
                </div>
                <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
                  <span style="font-size:14.5px; font-weight:800; color:#b34200;">L ${Math.round(c.pay).toLocaleString('es-HN')}</span>
                  <span class="material-symbols-outlined" style="font-size:18px; color:#5a6b58;">chevron_right</span>
                </div>
              </div>
            </div>
          `).join('')}
        `}
      `;

      wrap.innerHTML = `
        <!-- Header fijo de Cosecha: Navegación semanal + 7 días + Total de la semana -->
        <div style="position:sticky; top:0; z-index:20; background:#ffffff; padding:4px 0 10px; margin-bottom:2px;">
          <!-- Navegación semanal -->
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; padding:0 2px;">
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
              <button type="button" id="cos-prev-week" aria-label="Semana anterior" style="width:32px; height:32px; border-radius:50%; border:none; background:#f1f5ef; color:#2d3e2c; display:flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0;">
                <span class="material-symbols-outlined" style="font-size:18px;">chevron_left</span>
              </button>
              <span style="font-size:13.5px; font-weight:800; color:#111827; white-space:nowrap;">${escapeHtml(formatWeekShortForIso(wsIso))}</span>
              <button type="button" id="cos-next-week" ${wsIso >= currentWeekMondayIso ? 'disabled' : ''} aria-label="Semana siguiente" style="width:32px; height:32px; border-radius:50%; border:none; background:#f1f5ef; color:#2d3e2c; display:flex; align-items:center; justify-content:center; cursor:${wsIso >= currentWeekMondayIso ? 'default' : 'pointer'}; opacity:${wsIso >= currentWeekMondayIso ? '0.35' : '1'}; flex-shrink:0;">
                <span class="material-symbols-outlined" style="font-size:18px;">chevron_right</span>
              </button>
            </div>
            ${toggleBtnHtml(false)}
          </div>

          <!-- Franja de 7 días -->
          <div style="display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:5px; margin-bottom:10px;">
            ${days.map(d => {
              const iso = fmtIso(d);
              const isSel = iso === selectedDateStr;
              const isToday = iso === todayIso;
              const latas = dayTotals.get(iso) || 0;
              const isFuture = iso > todayLimitIso;
              const isStrong = (isDayFilterExplicit && isSel) || (!isDayFilterExplicit && isToday);
              const pillBg = isStrong ? '#2d3e2c' : (latas > 0 ? '#eef5ec' : '#f5f7f3');
              const pillBorder = isStrong ? '1px solid #2d3e2c' : (latas > 0 ? '1px solid #c5dcc0' : '1px solid transparent');
              const dayLblColor = isStrong ? 'rgba(255,255,255,0.82)' : '#6b7c69';
              const dayNumColor = isToday ? '#f97316' : (isStrong ? '#ffffff' : '#111827');
              const latasHtml = latas > 0
                ? `<span style="margin-top:3px; padding:2px 6px; border-radius:999px; background:${isStrong ? 'rgba(255,255,255,0.18)' : '#ffffff'}; border:${isStrong ? '1px solid rgba(255,255,255,0.22)' : '1px solid #cde0c9'}; font-size:11.5px; font-weight:800; color:${isStrong ? '#ffffff' : '#1b6e1b'}; line-height:1.1; white-space:nowrap;">${formatLatas(latas, true)}</span>`
                : `<span style="margin-top:3px; font-size:11px; font-weight:700; color:${isStrong ? 'rgba(255,255,255,0.5)' : '#9aa698'}; line-height:1.3;">–</span>`;
              const dayShortCap = DAYS_SHORT[d.getDay()].charAt(0) + DAYS_SHORT[d.getDay()].slice(1).toLowerCase();
              return `
                <button type="button" class="cos-day-pill" data-iso="${iso}" style="display:flex; flex-direction:column; align-items:center; justify-content:center; padding:8px 2px 7px; border-radius:14px; border:${pillBorder}; background:${pillBg}; cursor:pointer; font-family:'Work Sans',sans-serif; ${isFuture && !latas ? 'opacity:0.45;' : ''}">
                  <span style="font-size:10px; font-weight:700; color:${dayLblColor};">${dayShortCap}</span>
                  <span style="font-size:15px; font-weight:800; margin:1px 0; color:${dayNumColor}; line-height:1.15;">${d.getDate()}</span>
                  ${latasHtml}
                </button>
              `;
            }).join('')}
          </div>

          <!-- Tarjeta Resumen Semanal -->
          <div style="background:#f4f7f2; border:1px solid #e3ebe0; border-radius:18px; padding:12px 14px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
              <div style="min-width:0;">
                <div style="font-size:11.5px; color:#5a6b58; font-weight:600;">${summaryTitleText}</div>
                <div style="margin-top:5px;">
                  ${(() => {
                    const totalL = showOtherInMain ? otherPendingLatas : weekTotalLatas;
                    const lWord = totalL === 1 ? 'lata' : 'latas';
                    if (totalL <= 0) {
                      return `<span style="font-size:20px; font-weight:800; color:#111827;">0 latas</span>`;
                    }
                    if (allWeekSent && !showOtherInMain) {
                      return `<span style="display:inline-flex; align-items:center; gap:5px; padding:4px 11px; border-radius:999px; background:#e2f2e0; border:1px solid #c5e2c1; color:#1b6e1b; font-size:13px; font-weight:800; line-height:1.15; flex-wrap:wrap;"><span>✓</span><span style="font-size:16px;">${formatLatas(totalL)}</span><span>${lWord}</span><span style="opacity:0.45;">·</span><span style="font-size:15px;">L ${Math.round(weekTotalPay).toLocaleString('es-HN')}</span></span>`;
                    }
                    if ((showOtherInMain && otherHasUpdate) || (!showOtherInMain && weekNeedsUpdate)) {
                      return `<span style="display:inline-flex; align-items:center; gap:6px; padding:4px 11px; border-radius:999px; background:#ffede1; border:1px solid #f3cfb7; color:#b34200; font-size:13px; font-weight:800; line-height:1.15;"><span>↻</span><span style="font-size:16.5px;">${formatLatas(totalL)}</span><span>${lWord} por actualizar</span></span>`;
                    }
                    return `<span style="display:inline-flex; align-items:center; gap:6px; padding:4px 11px; border-radius:999px; background:#fff7e0; border:1px solid #f2d99b; color:#92400e; font-size:13px; font-weight:800; line-height:1.15;"><span style="width:7px;height:7px;border-radius:50%;background:#d97706;flex-shrink:0;"></span><span style="font-size:16.5px; color:#1b6e1b;">${formatLatas(totalL)}</span><span>${lWord} sin pagar</span></span>`;
                  })()}
                </div>
              </div>
              <button type="button" id="cos-edit-price-btn" style="background:#ffffff; border:1px solid #e0e8de; border-radius:14px; padding:9px 13px; cursor:pointer; font-family:'Work Sans',sans-serif; flex-shrink:0; box-shadow:0 2px 6px rgba(45,62,44,0.06); display:inline-flex; align-items:center; justify-content:center; gap:5px;">
                <span style="font-size:14px; font-weight:800; color:#b34200; white-space:nowrap;">L ${precioLata.toLocaleString('es-HN')} / lata</span>
                <span class="material-symbols-outlined" style="font-size:14px; color:#b34200;">edit</span>
              </button>
            </div>
            ${otherPendingRowsHtml}
          </div>
        </div>

        <!-- Por Colaborador -->
        <div>
          ${showPendingOtherCols ? `
            <div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; color:#4a5d48; margin-bottom:8px;">
              Pendientes por pagar · Toca para ver
            </div>
          ` : ''}
          ${(!showPendingOtherCols && isDayFilterExplicit) ? `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; background:#eef4ed; border:1px solid #d5e2d2; border-radius:12px; padding:7px 12px; margin-bottom:10px;">
              <span style="font-size:12px; font-weight:700; color:#2d3e2c;">Filtrando: ${escapeHtml(selDayLabel)}</span>
              <button type="button" id="cos-clear-day-filter" style="background:#ffffff; border:1px solid #c5d5c1; color:#2d3e2c; border-radius:999px; padding:3px 10px; font-size:11.5px; font-weight:700; cursor:pointer; font-family:'Work Sans',sans-serif;">Ver semana ×</button>
            </div>
          ` : ''}
          ${showPendingOtherCols ? pendingOtherCols.map(({ col, paid, pw }) => {
            const colKey = String(col.colKey || col.personal_id || col.nombre);
            const targetPay = Math.round(Number(col.pay) || 0);
            const prevPay = paid ? Math.round(Number(paid.monto) || 0) : 0;
            const badgeHtml = paid
              ? ' · <span style="color:#b34200;font-weight:700;">↻ Por actualizar</span>'
              : '';
            const amountHtml = paid
              ? `<span style="display:inline-flex; flex-direction:column; align-items:flex-end; padding:4px 9px; border-radius:12px; background:#fff4ec; border:1px solid #f0d3bd; line-height:1.1;"><span style="font-size:10px; text-decoration:line-through; color:#6b7280; font-weight:700;">L ${prevPay.toLocaleString('es-HN')}</span><span style="font-size:14.5px; font-weight:800; color:#b34200;"><span style="font-size:11px; font-weight:700; margin-right:2px;">L</span>${targetPay.toLocaleString('es-HN')}</span></span>`
              : `<span style="display:inline-flex; align-items:baseline; padding:5px 10px; border-radius:12px; background:#fff4ec; border:1px solid #f0d3bd; font-size:15px; font-weight:800; color:#b34200; letter-spacing:-0.2px; line-height:1; white-space:nowrap;"><span style="font-size:11px; font-weight:700; margin-right:2px;">L</span>${targetPay.toLocaleString('es-HN')}</span>`;
            const lt = allCollectorTotals.get(String(col.colKey || col.personal_id || col.nombre))?.latas || col.latas;
            return `
              <div class="cos-pending-col-card" data-ws-iso="${escapeHtml(pw.wsIso)}" data-col-key="${escapeHtml(colKey)}" style="background:#f6f8f4; border-radius:16px; padding:10px 14px; margin-bottom:8px; cursor:pointer; border:1px solid #e9efe7;">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
                  <div style="display:flex; align-items:center; gap:11px; min-width:0; flex:1;">
                    <div style="width:36px; height:36px; border-radius:50%; background:${getAvatarColor(col.nombre)}; color:#ffffff; font-size:13px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                      ${escapeHtml(getInitials(col.nombre))}
                    </div>
                    <div style="min-width:0; flex:1;">
                      <div style="font-size:13.5px; font-weight:700; color:#111827; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(col.nombre)}</div>
                      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:12px; color:#5a6b58; margin-top:3px;">
                        <span>Total latas</span>
                        <span style="display:inline-flex; align-items:center; padding:1px 8px; border-radius:999px; background:${lt > 0 ? '#e3f1e1' : '#eef1ed'}; color:${lt > 0 ? '#1b6e1b' : '#5a6b58'}; font-size:13px; font-weight:800; line-height:1.15;">${formatLatas(lt)}</span>${badgeHtml}
                      </div>
                    </div>
                  </div>
                  <div style="display:flex; align-items:center; gap:3px; flex-shrink:0;">
                    ${amountHtml}
                    <span class="material-symbols-outlined" style="font-size:17px; color:#8a9987;">chevron_right</span>
                  </div>
                </div>
              </div>
            `;
          }).join('') : (collectorSummaries.length > 0 ? collectorSummaries.map((col, idx) => {
            const refTag = `[ref:cosecha_${lote.id}_${col.personal_id || col.nombre}_${wsIso}]`;
            const paidInfo = weekPaidMap.get(refTag);
            const isSentSynced = Boolean(paidInfo && Math.round(paidInfo.monto) === Math.round(col.pay));
            const isSentChanged = Boolean(paidInfo && Math.round(paidInfo.monto) !== Math.round(col.pay));
            const statusHtml = isSentSynced
              ? ' · <span style="color:#1b6e1b;font-weight:700;">✔ Pagado</span>'
              : (isSentChanged
                ? ' · <span style="color:#b34200;font-weight:700;">↻ Por actualizar</span>'
                : '');
            const dayLatas = selDayLatasMap.get(String(col.personal_id || col.nombre)) || 0;
            const dayPay = Math.round(dayLatas * selDayPrice);
            const dispLatas = isDayFilterExplicit ? dayLatas : col.latas;
            const dispPay = isDayFilterExplicit ? dayPay : Math.round(col.pay);
            const shownLatas = isDayFilterExplicit
              ? dispLatas
              : (allCollectorTotals.get(String(col.personal_id || col.nombre))?.latas ?? dispLatas);
            const pillBg = isSentSynced ? '#e7f3e5' : (dispPay > 0 ? '#fff4ec' : '#eef1ed');
            const pillBorder = isSentSynced ? '#cde4c9' : (dispPay > 0 ? '#f0d3bd' : '#e0e5df');
            const pillColor = isSentSynced ? '#1b6e1b' : (dispPay > 0 ? '#b34200' : '#6b7280');
            const amountHtml = (!isDayFilterExplicit && isSentChanged && paidInfo)
              ? `<span style="display:inline-flex; flex-direction:column; align-items:flex-end; padding:4px 9px; border-radius:12px; background:#fff4ec; border:1px solid #f0d3bd; line-height:1.1;"><span style="font-size:10px; text-decoration:line-through; color:#6b7280; font-weight:700;">L ${Math.round(paidInfo.monto).toLocaleString('es-HN')}</span><span style="font-size:14.5px; font-weight:800; color:#b34200;"><span style="font-size:11px; font-weight:700; margin-right:2px;">L</span>${dispPay.toLocaleString('es-HN')}</span></span>`
              : `<span style="display:inline-flex; align-items:baseline; padding:5px 10px; border-radius:12px; background:${pillBg}; border:1px solid ${pillBorder}; font-size:15px; font-weight:800; color:${pillColor}; letter-spacing:-0.2px; line-height:1; white-space:nowrap;"><span style="font-size:11px; font-weight:700; margin-right:2px;">L</span>${dispPay.toLocaleString('es-HN')}</span>`;
            return `
              <div class="cos-col-swipe-wrap" data-idx="${idx}" data-pid="${escapeHtml(String(col.personal_id || col.nombre))}" style="position:relative; overflow:hidden; border-radius:16px; margin-bottom:8px;">
                <div class="cos-col-swipe-bg" style="position:absolute; inset:0; background:transparent; display:flex; align-items:center; padding:0 18px; pointer-events:none;">
                  <div class="cos-col-swipe-del" style="color:#ffffff; display:flex; align-items:center; gap:6px; font-size:12.5px; font-weight:700; opacity:0;">
                    <span class="material-symbols-outlined" style="font-size:18px;">person_remove</span>
                    <span>Quitar de lista</span>
                  </div>
                </div>
                <div class="cos-col-card" data-idx="${idx}" style="position:relative; z-index:2; background:#f6f8f4; border:1px solid #e9efe7; border-radius:16px; padding:10px 14px; cursor:pointer; touch-action:pan-y; user-select:none; -webkit-user-select:none; transition:transform .18s ease;">
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
                    <div style="display:flex; align-items:center; gap:11px; min-width:0; flex:1;">
                      <div style="width:36px; height:36px; border-radius:50%; background:${getAvatarColor(col.nombre)}; color:#ffffff; font-size:13px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                        ${escapeHtml(getInitials(col.nombre))}
                      </div>
                      <div style="min-width:0; flex:1;">
                        <div style="font-size:13.5px; font-weight:700; color:#111827; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(col.nombre)}</div>
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:12px; color:#5a6b58; margin-top:3px;">
                          <span>${isDayFilterExplicit ? 'Latas del día' : 'Total latas'}</span>
                          <span style="display:inline-flex; align-items:center; padding:1px 8px; border-radius:999px; background:${shownLatas > 0 ? '#e3f1e1' : '#eef1ed'}; color:${shownLatas > 0 ? '#1b6e1b' : '#5a6b58'}; font-size:13px; font-weight:800; line-height:1.15;">${formatLatas(shownLatas)}</span>${isDayFilterExplicit ? '' : statusHtml}
                        </div>
                      </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:3px; flex-shrink:0;">
                      ${amountHtml}
                      <span class="material-symbols-outlined" style="font-size:17px; color:#8a9987;">chevron_right</span>
                    </div>
                  </div>
                </div>
              </div>
            `;
          }).join('') : `
            <div style="padding:24px 12px; text-align:center; color:#6b7280; font-size:13px; background:#f5f7f3; border-radius:14px;">
              No hay colaboradores activos en esta semana.
            </div>
          `)}
          <button type="button" id="cos-main-add-worker-btn" style="width:100%; height:42px; margin-top:4px; border-radius:999px; border:1.5px dashed #b5c7b2; background:#ffffff; color:#2d3e2c; font-family:'Work Sans',sans-serif; font-size:13px; font-weight:700; cursor:pointer;">
            + Agregar colaborador
          </button>
        </div>
      `;

      if (cosechaViewMode === 'all') {
        wrap.innerHTML = allModeHtml;
        document.getElementById('cos-toggle-view-btn')?.addEventListener('click', () => {
          cosechaViewMode = 'week';
          isDayFilterExplicit = false;
          loadAndRender();
        });
        wrap.querySelectorAll('.cos-all-week-card').forEach(card => {
          card.addEventListener('click', () => {
            const parts = String(card.dataset.wsIso || '').split('-').map(Number);
            if (parts.length !== 3) return;
            currentWeekStart = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 0, 0, 0);
            selectedDateStr = '';
            isDayFilterExplicit = false;
            cosechaViewMode = 'week';
            loadAndRender();
          });
        });
        wrap.querySelectorAll('.cos-all-col-card').forEach(card => {
          card.addEventListener('click', () => {
            const parts = String(card.dataset.wsIso || '').split('-').map(Number);
            if (parts.length !== 3) return;
            currentWeekStart = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 0, 0, 0);
            selectedDateStr = '';
            isDayFilterExplicit = false;
            cosechaViewMode = 'week';
            loadAndRender(card.dataset.colKey || null);
          });
        });
        return;
      }

      document.getElementById('cos-toggle-view-btn')?.addEventListener('click', () => {
        cosechaViewMode = 'all';
        isDayFilterExplicit = false;
        loadAndRender();
      });

      document.getElementById('cos-prev-week')?.addEventListener('click', () => {
        currentWeekStart.setDate(currentWeekStart.getDate() - 7);
        isDayFilterExplicit = false;
        loadAndRender();
      });
      document.getElementById('cos-next-week')?.addEventListener('click', () => {
        if (wsIso >= currentWeekMondayIso) return;
        currentWeekStart.setDate(currentWeekStart.getDate() + 7);
        isDayFilterExplicit = false;
        loadAndRender();
      });

      wrap.querySelectorAll('.cos-jump-pending-week').forEach(btn => {
        btn.addEventListener('click', () => {
          const targetIso = btn.dataset.wsIso;
          const parts = String(targetIso || '').split('-').map(Number);
          if (parts.length !== 3) return;
          currentWeekStart = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 0, 0, 0);
          selectedDateStr = '';
          isDayFilterExplicit = false;
          loadAndRender();
        });
      });

      document.getElementById('cos-clear-day-filter')?.addEventListener('click', () => {
        isDayFilterExplicit = false;
        loadAndRender();
      });

      wrap.querySelectorAll('.cos-pending-col-card').forEach(card => {
        card.addEventListener('click', () => {
          const targetIso = card.dataset.wsIso;
          const colKey = card.dataset.colKey;
          const parts = String(targetIso || '').split('-').map(Number);
          if (parts.length !== 3) return;
          currentWeekStart = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 0, 0, 0);
          selectedDateStr = '';
          isDayFilterExplicit = false;
          loadAndRender(colKey || null);
        });
      });

      document.getElementById('cos-edit-price-btn')?.addEventListener('click', () => {
        showModal('Precio por lata', `
          <div style="display:flex; flex-direction:column; gap:14px;">
            <div style="font-size:13px; color:#5a6b58;">Define cuánto se paga por cada lata cortada en este lote.</div>
            <div class="m3-field" style="margin-bottom:0;">
              <input type="number" id="cos-price-sheet-inp" value="${precioLata}" step="1" min="1" inputmode="decimal" placeholder=" " style="font-size:16px; font-weight:800; color:#b34200; background:#ffffff;">
              <label for="cos-price-sheet-inp" style="background:#ffffff;">Precio por lata (L)</label>
            </div>
            <div id="cos-price-sheet-err" style="display:none; font-size:11.5px; font-weight:600; color:#ba1a1a; padding-left:12px;"></div>
            <div style="display:grid; grid-template-columns:1fr 1.5fr; gap:10px; margin-top:4px;">
              <button type="button" id="cos-price-sheet-cancel" style="height:44px; border-radius:999px; border:1px solid #d5e2d2; background:#ffffff; color:#2d3e2c; font-size:14px; font-weight:700; cursor:pointer;">Cancelar</button>
              <button type="button" id="cos-price-sheet-save" style="height:44px; border-radius:999px; border:none; background:#2d3e2c; color:#ffffff; font-size:14px; font-weight:700; cursor:pointer;">Guardar precio</button>
            </div>
          </div>
        `);
        const inp = document.getElementById('cos-price-sheet-inp');
        const errEl = document.getElementById('cos-price-sheet-err');
        document.getElementById('cos-price-sheet-cancel')?.addEventListener('click', () => closeModal());
        document.getElementById('cos-price-sheet-save')?.addEventListener('click', async () => {
          const num = parseFloat(inp?.value || '');
          if (isNaN(num) || num <= 0) {
            if (errEl) {
              errEl.textContent = 'Ingresa un precio mayor a 0';
              errEl.style.display = 'block';
            }
            inp?.focus();
            return;
          }
          precioLata = num;
          localStorage.setItem(priceKey, String(num));
          if (empresaId) {
            await restFetch('/rest/v1/empresa_config?on_conflict=empresa_id', {
              method: 'POST',
              headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
              body: JSON.stringify({ empresa_id: empresaId, precio_lata: num }),
            }).catch((err) => console.warn('Error guardando precio_lata en BD:', err));
          }
          closeModal();
          loadAndRender();
        });
      });

      wrap.querySelectorAll('.cos-day-pill').forEach(btn => {
        btn.addEventListener('click', () => {
          const picked = btn.dataset.iso;
          if (isDayFilterExplicit && selectedDateStr === picked) {
            isDayFilterExplicit = false;
          } else {
            selectedDateStr = picked;
            isDayFilterExplicit = true;
          }
          loadAndRender();
        });
      });

      wrap.querySelectorAll('.cos-col-swipe-wrap').forEach(sw => {
        const card = sw.querySelector('.cos-col-card');
        const bg = sw.querySelector('.cos-col-swipe-bg');
        const delLbl = sw.querySelector('.cos-col-swipe-del');
        const idx = parseInt(sw.dataset.idx, 10);
        const col = collectorSummaries[idx];
        if (!card || !col) return;

        let startX = 0, startY = 0, dx = 0, dragging = false, locked = null, moved = false;

        const onStart = (x, y) => {
          startX = x; startY = y; dx = 0; dragging = true; locked = null; moved = false;
          card.style.transition = 'none';
        };
        const onMove = (x, y, ev) => {
          if (!dragging) return;
          const mx = x - startX;
          const my = y - startY;
          if (!locked) {
            if (mx > 10 && Math.abs(mx) > Math.abs(my)) locked = 'x';
            else if (Math.abs(my) > 10 || mx < -10) { locked = 'y'; dragging = false; return; }
            else return;
          }
          if (ev && ev.cancelable) ev.preventDefault();
          if (ev) ev.stopPropagation();
          moved = true;
          const maxW = sw.offsetWidth || 320;
          dx = Math.max(0, Math.min(maxW, mx));
          card.style.transform = `translateX(${dx}px)`;
          if (bg) bg.style.background = dx > 6 ? '#ba1a1a' : 'transparent';
          if (delLbl) delLbl.style.opacity = dx > 16 ? '1' : '0';
        };
        const onEnd = () => {
          if (!dragging) return;
          dragging = false;
          card.style.transition = 'transform .2s ease';
          card.style.transform = 'translateX(0)';
          if (bg) bg.style.background = 'transparent';
          if (delLbl) delLbl.style.opacity = '0';

          if (dx >= 60) {
            if (col.latas > 0) {
              window.Snackbar?.show(`${col.nombre} ya tiene latas esta semana. Quítalas primero o ocúltalo la próxima semana.`);
              dx = 0;
              return;
            }
            window.Snackbar?.confirm(
              `¿Quitar a <b>${escapeHtml(col.nombre)}</b> de esta semana y las futuras? Sus semanas anteriores no se borrarán.`,
              () => {
                const hMap = loadHiddenMap();
                hMap[String(col.personal_id || col.nombre)] = wsIso;
                saveHiddenMap(hMap);
                window.Snackbar?.show(`${col.nombre} quitado de la lista`);
                loadAndRender();
              },
              () => {},
              { confirmText: 'Quitar', cancelText: 'Cancelar' }
            );
          }
          dx = 0;
        };

        sw.addEventListener('touchstart', (e) => {
          e.stopPropagation();
          const t = e.touches[0];
          if (t) onStart(t.clientX, t.clientY);
        }, { passive: true });
        sw.addEventListener('touchmove', (e) => {
          const t = e.touches[0];
          if (t) onMove(t.clientX, t.clientY, e);
        }, { passive: false });
        sw.addEventListener('touchend', onEnd, { passive: true });
        sw.addEventListener('touchcancel', onEnd, { passive: true });

        sw.addEventListener('mousedown', (e) => {
          if (e.button !== 0) return;
          onStart(e.clientX, e.clientY);
          const moveH = (me) => onMove(me.clientX, me.clientY, me);
          const upH = () => {
            window.removeEventListener('mousemove', moveH);
            window.removeEventListener('mouseup', upH);
            onEnd();
          };
          window.addEventListener('mousemove', moveH);
          window.addEventListener('mouseup', upH);
        });

        card.addEventListener('click', () => {
          if (moved) { moved = false; return; }
          openCollectorDetailModal(col);
        });
      });

      document.getElementById('cos-main-add-worker-btn')?.addEventListener('click', () => {
        openAddCollectorSheet(wsIso);
      });

      if (autoOpenColKey) {
        const targetCol = collectorSummaries.find(c => String(c.personal_id || c.nombre) === String(autoOpenColKey));
        if (targetCol) openCollectorDetailModal(targetCol);
      }
    } catch (err) {
      wrap.innerHTML = `<div style="padding:20px; text-align:center; color:#ba1a1a; font-size:13px;">Error cargando cosecha: ${escapeHtml(err.message)}</div>`;
    }
  };

  const openAddCollectorSheet = (wsIso) => {
    const hMap = loadHiddenMap();
    const hiddenWorkers = allPersonal.filter(p => {
      const fromIso = hMap[String(p.id)];
      return Boolean(fromIso && wsIso >= fromIso);
    });

    showModal('Agregar colaborador', `
      <div style="display:flex; flex-direction:column; gap:16px;">
        ${hiddenWorkers.length > 0 ? `
          <div>
            <div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; color:#5a6b58; margin-bottom:8px;">
              Reactivar colaborador anterior
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
              ${hiddenWorkers.map(p => `
                <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; background:#f5f7f3; border-radius:14px; padding:10px 12px;">
                  <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
                    <div style="width:36px; height:36px; border-radius:50%; background:${getAvatarColor(p.nombre)}; color:#ffffff; font-size:12.5px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                      ${escapeHtml(getInitials(p.nombre))}
                    </div>
                    <span style="font-size:13.5px; font-weight:700; color:#111827; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(p.nombre)}</span>
                  </div>
                  <button type="button" class="cos-reactivate-btn" data-pid="${escapeHtml(String(p.id))}" data-name="${escapeHtml(p.nombre)}" style="height:32px; padding:0 12px; border-radius:999px; border:none; background:#1b6e1b; color:#ffffff; font-size:12px; font-weight:700; cursor:pointer; white-space:nowrap;">
                    + Reactivar
                  </button>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <div>
          <div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; color:#5a6b58; margin-bottom:8px;">
            Registrar nuevo colaborador
          </div>
          <div class="m3-field" style="margin-bottom:0;">
            <input type="text" id="cos-new-worker-name" placeholder=" " style="font-size:14px; font-weight:600; background:#ffffff;">
            <label for="cos-new-worker-name" style="background:#ffffff;">Nombre completo</label>
          </div>
          <div id="cos-new-worker-err" style="display:none; font-size:11.5px; font-weight:600; color:#ba1a1a; margin-top:4px; padding-left:12px;"></div>
          <div style="font-size:11.5px; color:#5a6b58; margin-top:6px; padding-left:4px;">Se registrará también en Personal como Colaborador (sin pago diario).</div>
          <div style="display:grid; grid-template-columns:1fr 1.5fr; gap:10px; margin-top:12px;">
            <button type="button" id="cos-add-sheet-cancel" style="height:44px; border-radius:999px; border:1px solid #d5e2d2; background:#ffffff; color:#2d3e2c; font-size:14px; font-weight:700; cursor:pointer;">Cancelar</button>
            <button type="button" id="cos-add-sheet-save" style="height:44px; border-radius:999px; border:none; background:#2d3e2c; color:#ffffff; font-size:14px; font-weight:700; cursor:pointer;">Agregar</button>
          </div>
        </div>
      </div>
    `);

    document.querySelectorAll('.cos-reactivate-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.pid;
        const name = btn.dataset.name;
        const mapObj = loadHiddenMap();
        delete mapObj[String(pid)];
        saveHiddenMap(mapObj);
        closeModal();
        window.Snackbar?.show(`✔ ${name} reactivado en la lista`);
        loadAndRender();
      });
    });

    document.getElementById('cos-add-sheet-cancel')?.addEventListener('click', () => closeModal());
    document.getElementById('cos-add-sheet-save')?.addEventListener('click', async () => {
      const inp = document.getElementById('cos-new-worker-name');
      const errEl = document.getElementById('cos-new-worker-err');
      const saveBtn = document.getElementById('cos-add-sheet-save');
      const nombre = String(inp?.value || '').trim();
      if (!nombre) {
        if (errEl) {
          errEl.textContent = 'Ingresa el nombre del colaborador';
          errEl.style.display = 'block';
        }
        inp?.focus();
        return;
      }
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Guardando...';
      }
      try {
        const { error: pErr } = await supabase.from('personal').insert([{
          nombre,
          rol: 'Colaborador',
          pago_diario: 0
        }]);
        if (pErr) throw pErr;
        window.clearScreenCache?.('personal');
        closeModal();
        window.Snackbar?.show(`✔ ${nombre} agregado al equipo`);
        await loadAndRender();
      } catch (err) {
        window.Snackbar?.show('Error agregando colaborador: ' + (err.message || err), { type: 'error' });
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Agregar';
        }
      }
    });
  };

  const openCollectorDetailModal = (colObj) => {
    const colKey = String(colObj.personal_id || colObj.nombre);
    const days = getWeekDates();
    const wsIso = fmtIso(days[0]);
    const col = collectorSummaries.find(c => String(c.personal_id || c.nombre) === colKey) || colObj;
    const refTag = `[ref:cosecha_${lote.id}_${colKey}_${wsIso}]`;
    const paidInfo = weekPaidMap.get(refTag) || null;

    const initialDayMap = new Map();
    const editDayMap = new Map();
    days.forEach(d => {
      const iso = fmtIso(d);
      const found = (col.days || []).find(dy => dy.iso === iso);
      const val = Number(found?.latas) || 0;
      initialDayMap.set(iso, val);
      editDayMap.set(iso, val);
    });

    let editingDayIso = null;
    let isDirty = false;
    let autoSaveTimer = null;
    let autoSaveInFlight = Promise.resolve();

    const persistEditedDays = async () => {
      const eid = window._currentEmpresaId || localStorage.getItem('current_empresa_id') || lote?.empresa_id || '';
      for (const d of days) {
        const iso = fmtIso(d);
        const newVal = editDayMap.get(iso) || 0;
        const prevVal = initialDayMap.get(iso) || 0;
        if (Math.abs(newVal - prevVal) < 0.001) continue;

        const existing = weekRecordsByDate.get(iso);
        const prevRegs = existing?.registros ? [...existing.registros] : [];
        const idx = prevRegs.findIndex(r =>
          String(r.personal_id || r.nombre) === colKey ||
          String(r.nombre || '').trim().toLowerCase() === String(col.nombre || '').trim().toLowerCase()
        );
        if (newVal > 0) {
          const entry = { personal_id: col.personal_id || colKey, nombre: col.nombre, latas: newVal };
          if (idx !== -1) prevRegs[idx] = { ...prevRegs[idx], ...entry };
          else prevRegs.push(entry);
        } else if (idx !== -1) {
          prevRegs.splice(idx, 1);
        }

        const dayTotal = prevRegs.reduce((s, r) => s + (Number(r.latas) || 0), 0);
        const dayPrice = existing?.precio_lata || precioLata;
        const aplPayload = {
          empresa_id: eid,
          lote_id: lote.id,
          fecha: iso,
          tipo: 'Cosecha',
          metodo: 'Corte manual',
          producto: 'Corte de café',
          dosis: `${formatLatas(dayTotal)} latas`,
          operador: prevRegs.map(r => r.nombre).join(', '),
          personal_ids: prevRegs.map(r => r.personal_id).filter(id => id && !String(id).startsWith('extra_')),
          estado: 'Aplicada',
          observaciones: '[COSECHA_JSON]' + JSON.stringify({ precio_lata: dayPrice, registros: prevRegs })
        };
        if (existing?.rowId) {
          const { error: uErr } = await supabase.from('lote_aplicaciones').update(aplPayload).eq('id', existing.rowId);
          if (uErr) throw uErr;
          weekRecordsByDate.set(iso, { rowId: existing.rowId, precio_lata: dayPrice, registros: prevRegs });
        } else if (prevRegs.length > 0) {
          const { data: insRows, error: iErr } = await supabase.from('lote_aplicaciones').insert([aplPayload]);
          if (iErr) throw iErr;
          const insId = Array.isArray(insRows) ? insRows[0]?.id : insRows?.id;
          weekRecordsByDate.set(iso, { rowId: insId || null, precio_lata: dayPrice, registros: prevRegs });
        }
        initialDayMap.set(iso, newVal);
      }

      // Si este colaborador ya fue enviado a Cuentas esta semana, sincronizar automáticamente el gasto sin pedir "Actualizar"
      if (paidInfo?.id) {
        const syncedLatas = days.reduce((s, d) => s + (editDayMap.get(fmtIso(d)) || 0), 0);
        const syncedPay = days.reduce((s, d) => {
          const iso = fmtIso(d);
          const l = editDayMap.get(iso) || 0;
          const p = weekRecordsByDate.get(iso)?.precio_lata || precioLata;
          return s + Math.round(l * p);
        }, 0);
        const weekTitle = getWeekTitleFull();
        const newDesc = `Cosecha ${weekTitle} · ${col.nombre} (${formatLatas(syncedLatas)} ${syncedLatas === 1 ? 'lata' : 'latas'}) ${refTag}`;
        if (syncedPay > 0) {
          const { error: gErr } = await supabase.from('gastos').update({ monto: syncedPay, descripcion: newDesc }).eq('id', paidInfo.id);
          if (gErr) throw gErr;
          weekPaidMap.set(refTag, { id: paidInfo.id, monto: syncedPay, descripcion: newDesc });
        } else {
          const { error: dErr } = await supabase.from('gastos').delete().eq('id', paidInfo.id);
          if (dErr) throw dErr;
          weekPaidMap.delete(refTag);
        }
        window.clearScreenCache?.('gastos');
      }
      window.clearScreenCache?.('personal');
      isDirty = false;
    };

    const scheduleAutoSave = () => {
      isDirty = true;
      if (autoSaveTimer) clearTimeout(autoSaveTimer);
      autoSaveTimer = setTimeout(() => {
        autoSaveTimer = null;
        autoSaveInFlight = autoSaveInFlight
          .then(() => persistEditedDays())
          .catch((err) => console.warn('Auto-save latas error:', err));
      }, 350);
    };

    const flushAutoSave = async () => {
      if (autoSaveTimer) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
      }
      await autoSaveInFlight.catch(() => {});
      if (isDirty) {
        await persistEditedDays();
      }
    };

    const renderModal = () => {
      const totalLatas = days.reduce((s, d) => s + (editDayMap.get(fmtIso(d)) || 0), 0);
      const totalPay = days.reduce((s, d) => {
        const iso = fmtIso(d);
        const l = editDayMap.get(iso) || 0;
        const p = weekRecordsByDate.get(iso)?.precio_lata || precioLata;
        return s + Math.round(l * p);
      }, 0);
      const maxDayLatas = Math.max(1, ...days.map(d => editDayMap.get(fmtIso(d)) || 0));
      const paidMonto = paidInfo ? Math.round(paidInfo.monto) : null;
      const needsUpdate = Boolean(paidInfo && (paidMonto !== Math.round(totalPay) || isDirty));

      const effectivePrice = totalLatas > 0 ? Math.round(totalPay / totalLatas) : precioLata;
      const colList = Array.isArray(collectorSummaries) && collectorSummaries.length > 0 ? collectorSummaries : [col];
      const curColIdx = Math.max(0, colList.findIndex(c => String(c.personal_id || c.nombre) === colKey));
      const canSwitchCol = colList.length > 1;

      showModal('', `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <!-- Tarjeta Resumen del Colaborador -->
          <div style="background:#f3f5f1; border-radius:16px; padding:12px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px;">
            <div>
              <div style="font-size:11.5px; color:#5a6b58; font-weight:600;">Recolectó en la semana</div>
              <div style="font-size:20px; font-weight:800; color:${totalLatas > 0 ? '#1b6e1b' : '#111827'}; margin-top:2px;">${formatLatas(totalLatas)} ${totalLatas === 1 ? 'lata' : 'latas'}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:11.5px; color:#5a6b58; font-weight:600;">${formatLatas(totalLatas)} × L${effectivePrice.toLocaleString('es-HN')} · ${paidInfo ? (needsUpdate ? `En Cuentas: L ${paidMonto.toLocaleString('es-HN')}` : 'En Cuentas') : 'Por pagar'}</div>
              <div style="font-size:20px; font-weight:800; color:${totalPay > 0 ? '#b34200' : '#1b6e1b'}; margin-top:2px;">L ${totalPay.toLocaleString('es-HN')}</div>
            </div>
          </div>

          <div style="font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; color:#5a6b58;">
            Toca cualquier día para editar las latas
          </div>

          <!-- Desglose diario con tarjetas M3, barras y edición inline -->
          <div style="display:flex; flex-direction:column; gap:8px; padding-bottom:12px;">
            ${days.map((d) => {
              const iso = fmtIso(d);
              const l = editDayMap.get(iso) || 0;
              const dayPrice = weekRecordsByDate.get(iso)?.precio_lata || effectivePrice;
              const dayPay = Math.round(l * dayPrice);
              const pct = l > 0 ? Math.max(10, Math.round((l / maxDayLatas) * 100)) : 0;
              const isEd = editingDayIso === iso;
              const todayIsoModal = fmtIso(new Date());
              const isTodayDay = iso === todayIsoModal;
              const isFutureDay = iso > todayIsoModal;
              const whole = Math.floor(l);
              const frac = Math.round((l - whole) * 4) / 4;

              const cardBg = isEd ? '#fff7f0' : (l > 0 ? '#f4f7f2' : '#fafbf9');
              const cardBorder = isEd
                ? '1.5px solid #e8a472'
                : (isTodayDay ? '1.5px solid #2d3e2c' : (l > 0 ? '1px solid #e2eadf' : '1px solid #edf0ec'));
              const badgeBg = isEd ? '#fde7d6' : (l > 0 ? '#e1eee0' : '#eef1ed');
              const badgeColor = isEd ? '#b34200' : (l > 0 ? '#2d3e2c' : '#6b7869');
              const barTrackBg = isEd ? '#f6dfd0' : '#e3eae1';
              const barFillBg = isEd ? '#b34200' : '#2e7d32';

              return `
                <div style="background:${cardBg}; border:${cardBorder}; border-radius:16px; padding:10px 12px; transition:background .15s ease; ${isFutureDay && l <= 0 ? 'opacity:0.48;' : ''}">
                  <div class="${isFutureDay && l <= 0 ? '' : 'cos-col-day-row'}" data-iso="${iso}" style="display:flex; align-items:center; gap:12px; cursor:${isFutureDay && l <= 0 ? 'default' : 'pointer'}; user-select:none;">
                    <div style="width:44px; height:44px; border-radius:12px; background:${badgeBg}; color:${badgeColor}; display:flex; flex-direction:column; align-items:center; justify-content:center; flex-shrink:0; line-height:1.05;">
                      <span style="font-size:9.5px; font-weight:800; letter-spacing:0.4px; text-transform:uppercase;">${DAYS_SHORT[d.getDay()]}</span>
                      <span style="font-size:15px; font-weight:800; margin-top:1px;">${d.getDate()}</span>
                    </div>
                    <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:6px;">
                      <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                        <span style="font-size:11.5px; font-weight:700; color:${isEd ? '#b34200' : (l > 0 ? '#3f523d' : '#8a9688')};">
                          ${isTodayDay ? 'Hoy' : (l > 0 ? 'Registrado' : (isFutureDay ? 'Día futuro' : 'Sin corte'))}
                        </span>
                        <span style="font-size:11.5px; font-weight:700; color:${dayPay > 0 ? '#b34200' : '#9ca3af'};">
                          ${dayPay > 0 ? `L ${dayPay.toLocaleString('es-HN')}` : ''}
                        </span>
                      </div>
                      <div style="width:100%; height:9px; background:${barTrackBg}; border-radius:999px; overflow:hidden;">
                        ${pct > 0 ? `<div style="width:${pct}%; height:100%; background:${barFillBg}; border-radius:999px;"></div>` : ''}
                      </div>
                    </div>
                    ${l > 0 ? `
                      <div style="min-width:58px; height:44px; padding:0 12px; border-radius:12px; background:${isEd ? '#fde7d6' : '#ffffff'}; border:${isEd ? '1px solid #f0c29e' : '1px solid #dce7d8'}; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                        <span style="font-size:22px; font-weight:800; color:${isEd ? '#b34200' : '#1b6e1b'}; white-space:nowrap; letter-spacing:-0.4px; line-height:1;">${formatLatas(l)}</span>
                      </div>
                    ` : (isFutureDay ? `
                      <span style="font-size:12px; font-weight:700; color:#9ca3af; padding:0 8px;">–</span>
                    ` : `
                      <div style="height:36px; padding:0 12px; border-radius:999px; background:${isEd ? '#fde7d6' : '#ffffff'}; border:${isEd ? '1.5px solid #e8a472' : '1.5px dashed #a8b9a5'}; display:inline-flex; align-items:center; justify-content:center; gap:3px; flex-shrink:0;">
                        <span style="font-size:12px; font-weight:700; color:${isEd ? '#b34200' : '#2d3e2c'}; white-space:nowrap;">+ Agregar</span>
                      </div>
                    `)}
                  </div>
                  ${isEd ? `
                    <div style="margin-top:10px; background:#ffffff; border:1px solid #f0c9ad; border-radius:14px; padding:10px 12px;">
                      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
                        <span style="font-size:11.5px; font-weight:700; color:#4a5d48;">Latas completas</span>
                        <div style="display:flex; align-items:center; gap:12px;">
                          <button type="button" class="cos-col-dec" data-iso="${iso}" style="width:34px; height:34px; border-radius:50%; border:1.5px solid #b5c7b2; background:#ffffff; color:#2d3e2c; font-size:19px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center;">−</button>
                          <span style="font-size:19px; font-weight:800; color:#111827; min-width:24px; text-align:center;">${whole}</span>
                          <button type="button" class="cos-col-inc" data-iso="${iso}" style="width:34px; height:34px; border-radius:50%; border:none; background:#2d3e2c; color:#ffffff; font-size:19px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center;">+</button>
                        </div>
                      </div>
                      <div style="display:grid; grid-template-columns:repeat(4,1fr); gap:6px;">
                        ${[{ v: 0, l: '0' }, { v: 0.25, l: '¼' }, { v: 0.5, l: '½' }, { v: 0.75, l: '¾' }].map(f => {
                          const act = Math.abs(frac - f.v) < 0.01;
                          return `<button type="button" class="cos-col-frac" data-iso="${iso}" data-frac="${f.v}" style="height:32px; border-radius:999px; border:1px solid ${act ? '#2d3e2c' : '#d5e2d2'}; background:${act ? '#2d3e2c' : '#ffffff'}; color:${act ? '#ffffff' : '#111827'}; font-size:13px; font-weight:700; cursor:pointer;">${f.l}</button>`;
                        }).join('')}
                      </div>
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `);

      const modalHeader = document.querySelector('#modal-body .modal-header');
      if (modalHeader) {
        modalHeader.style.marginBottom = '10px';
        modalHeader.style.paddingBottom = '6px';
        const h3 = modalHeader.querySelector('h3');
        if (h3) {
          h3.style.margin = '0';
          h3.style.flex = '1';
          h3.style.minWidth = '0';
          h3.innerHTML = `
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
              ${canSwitchCol ? `
                <button type="button" id="cos-col-prev-person" aria-label="Colaborador anterior" style="width:32px; height:32px; border-radius:50%; border:none; background:#eff4ed; color:#2d3e2c; display:flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0;">
                  <span class="material-symbols-outlined" style="font-size:18px;">chevron_left</span>
                </button>
              ` : ''}
              <div style="width:38px; height:38px; border-radius:50%; background:${getAvatarColor(col.nombre)}; color:#ffffff; font-size:13.5px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                ${escapeHtml(getInitials(col.nombre))}
              </div>
              <div style="min-width:0; flex:1;">
                <div style="font-size:15px; font-weight:800; color:#111827; line-height:1.2; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(col.nombre)}</div>
                <div style="font-size:11.5px; font-weight:500; color:#5a6b58; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${canSwitchCol ? `${curColIdx + 1}/${colList.length} · ` : ''}Cosecha · ${escapeHtml(String(lote.nombre || '').replace(/\bcafe\b/gi, 'Café'))}</div>
              </div>
              ${canSwitchCol ? `
                <button type="button" id="cos-col-next-person" aria-label="Siguiente colaborador" style="width:32px; height:32px; border-radius:50%; border:none; background:#eff4ed; color:#2d3e2c; display:flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0; margin-right:4px;">
                  <span class="material-symbols-outlined" style="font-size:18px;">chevron_right</span>
                </button>
              ` : ''}
            </div>
          `;
        }
      }

      document.getElementById('modal-container')?.classList.add('modal-sheet-expanded');

      let savingOnExit = false;
      const saveAndClose = async () => {
        if (savingOnExit) return;
        savingOnExit = true;
        try {
          await flushAutoSave();
          closeModal();
          await loadAndRender();
        } catch (err) {
          window.Snackbar?.show('Error guardando latas: ' + (err.message || err), { type: 'error' });
          closeModal();
        } finally {
          savingOnExit = false;
        }
      };

      const closeBtnEl = document.getElementById('close-modal');
      if (closeBtnEl) {
        const freshClose = closeBtnEl.cloneNode(true);
        closeBtnEl.replaceWith(freshClose);
        freshClose.addEventListener('click', (e) => {
          e.stopPropagation();
          saveAndClose();
        });
      }
      const modalOverlayEl = document.getElementById('modal-container');
      if (modalOverlayEl) {
        modalOverlayEl.onclick = (e) => {
          if (e.target === modalOverlayEl) saveAndClose();
        };
      }

      document.getElementById('cos-col-prev-person')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!canSwitchCol) return;
        await flushAutoSave().catch(() => {});
        await loadAndRender();
        const listNow = Array.isArray(collectorSummaries) && collectorSummaries.length > 0 ? collectorSummaries : colList;
        const idxNow = Math.max(0, listNow.findIndex(c => String(c.personal_id || c.nombre) === colKey));
        const prevCol = listNow[(idxNow - 1 + listNow.length) % listNow.length];
        if (prevCol) openCollectorDetailModal(prevCol);
      });
      document.getElementById('cos-col-next-person')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!canSwitchCol) return;
        await flushAutoSave().catch(() => {});
        await loadAndRender();
        const listNow = Array.isArray(collectorSummaries) && collectorSummaries.length > 0 ? collectorSummaries : colList;
        const idxNow = Math.max(0, listNow.findIndex(c => String(c.personal_id || c.nombre) === colKey));
        const nextCol = listNow[(idxNow + 1) % listNow.length];
        if (nextCol) openCollectorDetailModal(nextCol);
      });

      document.querySelectorAll('.cos-col-day-row').forEach(r => {
        r.addEventListener('click', () => {
          const iso = r.dataset.iso;
          editingDayIso = editingDayIso === iso ? null : iso;
          renderModal();
        });
      });
      document.querySelectorAll('.cos-col-dec').forEach(b => {
        b.addEventListener('click', () => {
          const iso = b.dataset.iso;
          const cur = editDayMap.get(iso) || 0;
          const whole = Math.floor(cur);
          editDayMap.set(iso, Math.max(0, whole - 1) + (cur - whole));
          scheduleAutoSave();
          renderModal();
        });
      });
      document.querySelectorAll('.cos-col-inc').forEach(b => {
        b.addEventListener('click', () => {
          const iso = b.dataset.iso;
          const cur = editDayMap.get(iso) || 0;
          const whole = Math.floor(cur);
          editDayMap.set(iso, (whole + 1) + (cur - whole));
          scheduleAutoSave();
          renderModal();
        });
      });
      document.querySelectorAll('.cos-col-frac').forEach(b => {
        b.addEventListener('click', () => {
          const iso = b.dataset.iso;
          const f = parseFloat(b.dataset.frac || '0') || 0;
          const cur = editDayMap.get(iso) || 0;
          editDayMap.set(iso, Math.floor(cur) + f);
          scheduleAutoSave();
          renderModal();
        });
      });

      document.getElementById('cos-col-save-only-btn')?.addEventListener('click', async () => {
        const btn = document.getElementById('cos-col-save-only-btn');
        if (btn) { btn.disabled = true; btn.textContent = 'Guardando...'; }
        try {
          await persistEditedDays();
          window.clearScreenCache?.('personal');
          closeModal();
          window.Snackbar?.show(`✔ Latas actualizadas para ${col.nombre}`);
          await loadAndRender();
        } catch (err) {
          window.Snackbar?.show('Error guardando latas: ' + (err.message || err), { type: 'error' });
          if (btn) { btn.disabled = false; btn.textContent = 'Guardar latas'; }
        }
      });

      document.getElementById('cos-col-update-btn')?.addEventListener('click', async () => {
        const btn = document.getElementById('cos-col-update-btn');
        if (btn) { btn.disabled = true; btn.textContent = 'Actualizando...'; }
        try {
          if (isDirty) await persistEditedDays();
          const weekTitle = getWeekTitleFull();
          const newDesc = `Cosecha ${weekTitle} · ${col.nombre} (${formatLatas(totalLatas)} ${totalLatas === 1 ? 'lata' : 'latas'}) ${refTag}`;
          if (totalPay > 0) {
            const { error: uErr } = await supabase.from('gastos').update({ monto: totalPay, descripcion: newDesc }).eq('id', paidInfo.id);
            if (uErr) throw uErr;
            weekPaidMap.set(refTag, { id: paidInfo.id, monto: totalPay, descripcion: newDesc });
          } else {
            const { error: dErr } = await supabase.from('gastos').delete().eq('id', paidInfo.id);
            if (dErr) throw dErr;
            weekPaidMap.delete(refTag);
          }
          window.clearScreenCache?.('gastos');
          window.clearScreenCache?.('personal');
          closeModal();
          window.Snackbar?.show(`✔ Actualizado en Cuentas: ${col.nombre} (L ${paidMonto.toLocaleString('es-HN')} → L ${totalPay.toLocaleString('es-HN')})`);
          await loadAndRender();
        } catch (err) {
          window.Snackbar?.show('Error actualizando en Cuentas: ' + (err.message || err), { type: 'error' });
          if (btn) { btn.disabled = false; btn.textContent = `Actualizar en Cuentas (L ${paidMonto.toLocaleString('es-HN')} → L ${totalPay.toLocaleString('es-HN')})`; }
        }
      });

      document.getElementById('cos-col-send-btn')?.addEventListener('click', async () => {
        const btn = document.getElementById('cos-col-send-btn');
        if (totalPay <= 0) return;
        if (btn) { btn.disabled = true; btn.textContent = 'Enviando...'; }
        try {
          if (isDirty) await persistEditedDays();
          const eid = window._currentEmpresaId || localStorage.getItem('current_empresa_id') || lote?.empresa_id || '';
          const weekTitle = getWeekTitleFull();
          const todayIso = fmtIso(new Date());
          const desc = `Cosecha ${weekTitle} · ${col.nombre} (${formatLatas(totalLatas)} ${totalLatas === 1 ? 'lata' : 'latas'}) ${refTag}`;
          const { data: insData, error: iErr } = await supabase.from('gastos').insert([{
            lote_id: lote.id,
            fecha: todayIso,
            categoria: 'Cosecha',
            descripcion: desc,
            monto: totalPay
          }]);
          if (iErr) throw iErr;
          const created = Array.isArray(insData) ? insData[0] : insData;
          weekPaidMap.set(refTag, { id: created?.id || '', monto: totalPay, descripcion: desc });
          window.clearScreenCache?.('gastos');
          window.clearScreenCache?.('personal');
          closeModal();
          window.Snackbar?.show(`✔ Enviado a Cuentas: ${col.nombre} (L ${totalPay.toLocaleString('es-HN')})`);
          await loadAndRender();
        } catch (err) {
          window.Snackbar?.show('Error enviando a Cuentas: ' + (err.message || err), { type: 'error' });
          if (btn) { btn.disabled = false; btn.textContent = `Enviar a Cuentas · L ${totalPay.toLocaleString('es-HN')}`; }
        }
      });
    };

    renderModal();
  };

  const openRegisterDayModal = (dateIso = selectedDateStr || fmtIso(new Date())) => {
    const todayMaxIso = fmtIso(new Date());
    let activeIso = dateIso > todayMaxIso ? todayMaxIso : dateIso;
    const parts = activeIso.split('-').map(Number);
    const dObj = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
    const niceDate = `${DAYS_FULL[dObj.getDay()]} ${dObj.getDate()} ${MONTHS_SHORT[dObj.getMonth()]}`;
    const existing = weekRecordsByDate.get(activeIso);
    let currentRowId = existing?.rowId || null;
    const dayPrice = existing?.precio_lata || precioLata;
    const existingMap = new Map();
    const extraExisting = [];
    const personalIds = new Set(allPersonal.map(p => String(p.id)));
    (existing?.registros || []).forEach(r => {
      const k = String(r.personal_id || r.nombre);
      existingMap.set(k, Number(r.latas) || 0);
      if (!personalIds.has(k) && r.nombre) {
        extraExisting.push({ id: k, nombre: r.nombre, latas: Number(r.latas) || 0 });
      }
    });

    const dayWeekIso = fmtIso(getMonday(dObj));
    const workers = [
      ...allPersonal
        .filter(p => !isHiddenForWeek(String(p.id), dayWeekIso) || (existingMap.get(String(p.id)) || 0) > 0)
        .map(p => {
          const val = Math.round((existingMap.get(String(p.id)) || 0) * 4) / 4;
          const whole = Math.floor(val);
          const frac = Math.round((val - whole) * 4);
          return { id: String(p.id), nombre: p.nombre, whole, frac };
        }),
      ...extraExisting.map(ex => {
        const val = Math.round((ex.latas || 0) * 4) / 4;
        const whole = Math.floor(val);
        const frac = Math.round((val - whole) * 4);
        return { id: ex.id, nombre: ex.nombre, whole, frac };
      })
    ];

    const getWorkerLatas = (w) => w.whole + (w.frac * 0.25);

    const sortWorkers = () => {
      workers.sort((a, b) => {
        const la = getWorkerLatas(a);
        const lb = getWorkerLatas(b);
        if ((la > 0) !== (lb > 0)) return lb > 0 ? 1 : -1;
        if (lb !== la) return lb - la;
        return String(a.nombre || '').localeCompare(String(b.nombre || ''));
      });
    };
    sortWorkers();

    let editingWorkerId = null;
    let isDirty = false;
    let autoSaveTimer = null;
    let autoSaveInFlight = Promise.resolve();

    const persistDayRecords = async () => {
      const registros = workers
        .map(w => ({ personal_id: w.id, nombre: w.nombre, latas: getWorkerLatas(w) }))
        .filter(r => r.latas > 0);
      const totalLatas = registros.reduce((s, r) => s + r.latas, 0);
      const eid = window._currentEmpresaId || localStorage.getItem('current_empresa_id') || lote?.empresa_id || '';

      if (registros.length === 0) {
        if (currentRowId) {
          const { error: dErr } = await supabase.from('lote_aplicaciones').delete().eq('id', currentRowId);
          if (dErr) throw dErr;
          currentRowId = null;
          weekRecordsByDate.delete(activeIso);
        }
      } else {
        const payload = {
          empresa_id: eid,
          lote_id: lote.id,
          fecha: activeIso,
          tipo: 'Cosecha',
          metodo: 'Corte manual',
          producto: 'Corte de café',
          dosis: `${formatLatas(totalLatas)} latas`,
          operador: registros.map(r => r.nombre).join(', '),
          personal_ids: registros.map(r => r.personal_id).filter(id => id && !String(id).startsWith('extra_')),
          estado: 'Aplicada',
          observaciones: '[COSECHA_JSON]' + JSON.stringify({ precio_lata: dayPrice, registros })
        };
        if (currentRowId) {
          const { error: uErr } = await supabase.from('lote_aplicaciones').update(payload).eq('id', currentRowId);
          if (uErr) throw uErr;
        } else {
          const { data: insRows, error: iErr } = await supabase.from('lote_aplicaciones').insert([payload]);
          if (iErr) throw iErr;
          currentRowId = (Array.isArray(insRows) ? insRows[0]?.id : insRows?.id) || null;
        }
        weekRecordsByDate.set(activeIso, { rowId: currentRowId, precio_lata: dayPrice, registros });
      }
      window.clearScreenCache?.('personal');
      isDirty = false;
    };

    const scheduleDayAutoSave = () => {
      isDirty = true;
      if (autoSaveTimer) clearTimeout(autoSaveTimer);
      autoSaveTimer = setTimeout(() => {
        autoSaveTimer = null;
        autoSaveInFlight = autoSaveInFlight
          .then(() => persistDayRecords())
          .catch((err) => console.warn('Auto-save día error:', err));
      }, 350);
    };

    const flushDayAutoSave = async () => {
      if (autoSaveTimer) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
      }
      await autoSaveInFlight.catch(() => {});
      if (isDirty) {
        await persistDayRecords();
      }
    };

    const shiftModalDay = async (delta) => {
      const nextD = new Date(dObj);
      nextD.setDate(nextD.getDate() + delta);
      const nextIso = fmtIso(nextD);
      if (nextIso > todayMaxIso) return;
      await flushDayAutoSave().catch(() => {});
      selectedDateStr = nextIso;
      const nextMon = getMonday(nextD);
      if (fmtIso(nextMon) !== fmtIso(currentWeekStart)) {
        currentWeekStart = nextMon;
        closeModal();
        loadAndRender().then(() => openRegisterDayModal(nextIso));
      } else {
        await loadAndRender();
        openRegisterDayModal(nextIso);
      }
    };

    const renderDayModal = () => {
      const sumDay = workers.reduce((s, w) => s + getWorkerLatas(w), 0);
      const sumPay = Math.round(sumDay * dayPrice);
      const maxWorkerLatas = Math.max(1, ...workers.map(w => getWorkerLatas(w)));
      const isToday = activeIso === fmtIso(new Date());

      showModal('', `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <!-- Tarjeta Resumen del Día -->
          <div style="background:#f3f5f1; border-radius:16px; padding:12px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px;">
            <div>
              <div style="font-size:11.5px; color:#5a6b58; font-weight:600;">${isToday ? 'Recolectado hoy' : 'Recolectado en el día'}</div>
              <div style="font-size:20px; font-weight:800; color:${sumDay > 0 ? '#1b6e1b' : '#111827'}; margin-top:2px;">${formatLatas(sumDay)} ${sumDay === 1 ? 'lata' : 'latas'}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:11.5px; color:#5a6b58; font-weight:600;">${formatLatas(sumDay)} × L${dayPrice.toLocaleString('es-HN')}</div>
              <div style="font-size:20px; font-weight:800; color:${sumPay > 0 ? '#b34200' : '#1b6e1b'}; margin-top:2px;">L ${sumPay.toLocaleString('es-HN')}</div>
            </div>
          </div>

          <div style="font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; color:#5a6b58;">
            Toca cualquier colaborador para editar las latas
          </div>

          <!-- Lista de colaboradores con tarjetas M3 -->
          <div style="display:flex; flex-direction:column; gap:8px; padding-bottom:12px;">
            ${workers.length === 0 ? `
              <div style="padding:24px; text-align:center; color:#6b7280; font-size:13px;">No hay colaboradores registrados.</div>
            ` : workers.map((w, idx) => {
              const l = getWorkerLatas(w);
              const wPay = Math.round(l * dayPrice);
              const pct = l > 0 ? Math.max(10, Math.round((l / maxWorkerLatas) * 100)) : 0;
              const isEd = editingWorkerId === w.id;

              const cardBg = isEd ? '#fff7f0' : (l > 0 ? '#f4f7f2' : '#fafbf9');
              const cardBorder = isEd
                ? '1.5px solid #e8a472'
                : (l > 0 ? '1px solid #e2eadf' : '1px solid #edf0ec');
              const barTrackBg = isEd ? '#f6dfd0' : '#e3eae1';
              const barFillBg = isEd ? '#b34200' : '#2e7d32';

              return `
                <div style="background:${cardBg}; border:${cardBorder}; border-radius:16px; padding:10px 12px; transition:background .15s ease;">
                  <div class="cos-reg-worker-row" data-idx="${idx}" style="display:flex; align-items:center; gap:12px; cursor:pointer; user-select:none;">
                    <div style="width:42px; height:42px; border-radius:50%; background:${getAvatarColor(w.nombre)}; color:#ffffff; font-size:13.5px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                      ${escapeHtml(getInitials(w.nombre))}
                    </div>
                    <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:6px;">
                      <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                        <span style="font-size:13px; font-weight:700; color:${isEd ? '#b34200' : '#111827'}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                          ${escapeHtml(w.nombre)}
                        </span>
                        <span style="font-size:11.5px; font-weight:700; color:${wPay > 0 ? '#b34200' : '#9ca3af'}; flex-shrink:0;">
                          ${wPay > 0 ? `L ${wPay.toLocaleString('es-HN')}` : ''}
                        </span>
                      </div>
                      <div style="width:100%; height:9px; background:${barTrackBg}; border-radius:999px; overflow:hidden;">
                        ${pct > 0 ? `<div style="width:${pct}%; height:100%; background:${barFillBg}; border-radius:999px;"></div>` : ''}
                      </div>
                    </div>
                    ${l > 0 ? `
                      <div style="min-width:58px; height:44px; padding:0 12px; border-radius:12px; background:${isEd ? '#fde7d6' : '#ffffff'}; border:${isEd ? '1px solid #f0c29e' : '1px solid #dce7d8'}; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                        <span style="font-size:22px; font-weight:800; color:${isEd ? '#b34200' : '#1b6e1b'}; white-space:nowrap; letter-spacing:-0.4px; line-height:1;">${formatLatas(l)}</span>
                      </div>
                    ` : `
                      <div style="height:36px; padding:0 12px; border-radius:999px; background:${isEd ? '#fde7d6' : '#ffffff'}; border:${isEd ? '1.5px solid #e8a472' : '1.5px dashed #a8b9a5'}; display:inline-flex; align-items:center; justify-content:center; gap:3px; flex-shrink:0;">
                        <span style="font-size:12px; font-weight:700; color:${isEd ? '#b34200' : '#2d3e2c'}; white-space:nowrap;">+ Agregar</span>
                      </div>
                    `}
                  </div>
                  ${isEd ? `
                    <div style="margin-top:10px; background:#ffffff; border:1px solid #f0c9ad; border-radius:14px; padding:10px 12px;">
                      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
                        <span style="font-size:11.5px; font-weight:700; color:#4a5d48;">Latas completas</span>
                        <div style="display:flex; align-items:center; gap:12px;">
                          <button type="button" class="cos-reg-dec" data-idx="${idx}" style="width:34px; height:34px; border-radius:50%; border:1.5px solid #b5c7b2; background:#ffffff; color:#2d3e2c; font-size:19px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center;">−</button>
                          <span style="font-size:19px; font-weight:800; color:#111827; min-width:24px; text-align:center;">${w.whole}</span>
                          <button type="button" class="cos-reg-inc" data-idx="${idx}" style="width:34px; height:34px; border-radius:50%; border:none; background:#2d3e2c; color:#ffffff; font-size:19px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center;">+</button>
                        </div>
                      </div>
                      <div style="display:grid; grid-template-columns:repeat(4,1fr); gap:6px;">
                        ${[{ f: 0, l: '0' }, { f: 1, l: '¼' }, { f: 2, l: '½' }, { f: 3, l: '¾' }].map(opt => {
                          const act = w.frac === opt.f;
                          return `<button type="button" class="cos-reg-frac" data-idx="${idx}" data-frac="${opt.f}" style="height:32px; border-radius:999px; border:1px solid ${act ? '#2d3e2c' : '#d5e2d2'}; background:${act ? '#2d3e2c' : '#ffffff'}; color:${act ? '#ffffff' : '#111827'}; font-size:13px; font-weight:700; cursor:pointer;">${opt.l}</button>`;
                        }).join('')}
                      </div>
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `);

      const modalHeader = document.querySelector('#modal-body .modal-header');
      if (modalHeader) {
        modalHeader.style.marginBottom = '10px';
        modalHeader.style.paddingBottom = '6px';
        const h3 = modalHeader.querySelector('h3');
        if (h3) {
          h3.style.margin = '0';
          h3.style.flex = '1';
          h3.style.minWidth = '0';
          h3.innerHTML = `
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
              <button type="button" id="cos-reg-prev-day" aria-label="Día anterior" style="width:32px; height:32px; border-radius:50%; border:none; background:#eff4ed; color:#2d3e2c; display:flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0;">
                <span class="material-symbols-outlined" style="font-size:18px;">chevron_left</span>
              </button>
              <div style="min-width:0; flex:1; text-align:center;">
                <div style="font-size:15px; font-weight:800; color:#111827; line-height:1.2; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(niceDate)}</div>
                <div style="font-size:11.5px; font-weight:500; color:#5a6b58; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Registrar latas · ${escapeHtml(String(lote.nombre || '').replace(/\bcafe\b/gi, 'Café'))}</div>
              </div>
              <button type="button" id="cos-reg-next-day" ${activeIso >= todayMaxIso ? 'disabled' : ''} aria-label="Día siguiente" style="width:32px; height:32px; border-radius:50%; border:none; background:#eff4ed; color:#2d3e2c; display:flex; align-items:center; justify-content:center; cursor:${activeIso >= todayMaxIso ? 'default' : 'pointer'}; opacity:${activeIso >= todayMaxIso ? '0.35' : '1'}; flex-shrink:0; margin-right:4px;">
                <span class="material-symbols-outlined" style="font-size:18px;">chevron_right</span>
              </button>
            </div>
          `;
        }
      }

      document.getElementById('modal-container')?.classList.add('modal-sheet-expanded');

      let savingOnExit = false;
      const saveAndCloseDay = async () => {
        if (savingOnExit) return;
        savingOnExit = true;
        try {
          await flushDayAutoSave();
          closeModal();
          await loadAndRender();
        } catch (err) {
          window.Snackbar?.show('Error guardando latas: ' + (err.message || err), { type: 'error' });
          closeModal();
        } finally {
          savingOnExit = false;
        }
      };

      const closeBtnEl = document.getElementById('close-modal');
      if (closeBtnEl) {
        const freshClose = closeBtnEl.cloneNode(true);
        closeBtnEl.replaceWith(freshClose);
        freshClose.addEventListener('click', (e) => {
          e.stopPropagation();
          saveAndCloseDay();
        });
      }
      const modalOverlayEl = document.getElementById('modal-container');
      if (modalOverlayEl) {
        modalOverlayEl.onclick = (e) => {
          if (e.target === modalOverlayEl) saveAndCloseDay();
        };
      }

      document.getElementById('cos-reg-prev-day')?.addEventListener('click', (e) => {
        e.stopPropagation();
        shiftModalDay(-1);
      });
      document.getElementById('cos-reg-next-day')?.addEventListener('click', (e) => {
        e.stopPropagation();
        shiftModalDay(1);
      });

      document.querySelectorAll('.cos-reg-worker-row').forEach(r => {
        r.addEventListener('click', () => {
          const idx = parseInt(r.dataset.idx, 10);
          const clickedId = workers[idx]?.id ?? null;
          editingWorkerId = editingWorkerId === clickedId ? null : clickedId;
          if (editingWorkerId === null) sortWorkers();
          renderDayModal();
        });
      });
      document.querySelectorAll('.cos-reg-dec').forEach(b => {
        b.addEventListener('click', () => {
          const idx = parseInt(b.dataset.idx, 10);
          if (workers[idx] && workers[idx].whole > 0) {
            workers[idx].whole--;
            scheduleDayAutoSave();
            renderDayModal();
          }
        });
      });
      document.querySelectorAll('.cos-reg-inc').forEach(b => {
        b.addEventListener('click', () => {
          const idx = parseInt(b.dataset.idx, 10);
          if (workers[idx]) {
            workers[idx].whole++;
            scheduleDayAutoSave();
            renderDayModal();
          }
        });
      });
      document.querySelectorAll('.cos-reg-frac').forEach(b => {
        b.addEventListener('click', () => {
          const idx = parseInt(b.dataset.idx, 10);
          if (workers[idx]) {
            workers[idx].frac = parseInt(b.dataset.frac, 10) || 0;
            scheduleDayAutoSave();
            renderDayModal();
          }
        });
      });
    };

    renderDayModal();
  };

  let isSendingWeek = false;
  const sendWeekToGastos = () => {
    if (isSendingWeek) return;
    if (!activePendingWeeks.length) {
      window.Snackbar?.show('Todos los cortes ya están al día en Cuentas');
      return;
    }

    const isUpdateFlow = activePendingWeeks.some(w => w.isUpdate);
    const totalCount = activePendingWeeks.reduce((s, w) => s + w.newCols.length + w.changedCols.length, 0);
    const prevSum = activePendingWeeks.reduce((s, w) => s + w.paidTotal, 0);
    const newSum = activePendingWeeks.reduce((s, w) => s + w.targetTotal, 0);
    const weeksLabel = activePendingWeeks.map(w => w.weekTitleFull || `Semana ${w.weekShort}`).join(', ');
    const confirmMsg = isUpdateFlow
      ? `¿Actualizar en Cuentas <b>${totalCount}</b> ${totalCount === 1 ? 'pago de cosecha' : 'pagos de cosecha'} (<b>L ${prevSum.toLocaleString('es-HN')} → L ${newSum.toLocaleString('es-HN')}</b>)?<br><small style="color:#5a6b58;">${escapeHtml(weeksLabel)} · Se sincroniza directo con Café Cortero</small>`
      : `¿Enviar a Cuentas <b>${totalCount}</b> ${totalCount === 1 ? 'pago de cosecha' : 'pagos de cosecha'} (<b>L ${newSum.toLocaleString('es-HN')}</b>)?<br><small style="color:#5a6b58;">${escapeHtml(weeksLabel)} · Se envía directo a Café Cortero</small>`;

    window.Snackbar?.confirm(
      confirmMsg,
      async () => {
        if (isSendingWeek) return;
        const shouldSyncCafeCortero = true;
        isSendingWeek = true;
        const gastosBtn = document.getElementById('lote-footer-cos-gastos');
        if (gastosBtn) {
          gastosBtn.disabled = true;
          gastosBtn.style.opacity = '0.6';
        }
        try {
          const todayIso = fmtIso(new Date());
          for (const w of activePendingWeeks) {
            const weekTitle = w.weekTitleFull || getWeekTitleFull();
            for (const { col, refTag } of w.newCols) {
              const desc = `Cosecha ${weekTitle} · ${col.nombre} (${formatLatas(col.latas)} ${col.latas === 1 ? 'lata' : 'latas'}) ${refTag}`;
              const { data: insData, error: iErr } = await supabase.from('gastos').insert([{
                lote_id: lote.id,
                fecha: todayIso,
                categoria: 'Cosecha',
                descripcion: desc,
                monto: col.pay
              }]);
              if (iErr) throw iErr;
              const created = Array.isArray(insData) ? insData[0] : insData;
              weekPaidMap.set(refTag, { id: created?.id || '', monto: col.pay, descripcion: desc });
            }

            for (const { col, refTag, paid } of w.changedCols) {
              const desc = `Cosecha ${weekTitle} · ${col.nombre} (${formatLatas(col.latas)} ${col.latas === 1 ? 'lata' : 'latas'}) ${refTag}`;
              if (col.pay > 0) {
                const { error: uErr } = await supabase.from('gastos').update({ monto: col.pay, descripcion: desc }).eq('id', paid.id);
                if (uErr) throw uErr;
                weekPaidMap.set(refTag, { id: paid.id, monto: col.pay, descripcion: desc });
              } else {
                const { error: dErr } = await supabase.from('gastos').delete().eq('id', paid.id);
                if (dErr) throw dErr;
                weekPaidMap.delete(refTag);
              }
            }
          }

          let cafeSyncedCount = 0;
          let cafeErrorMsg = '';
          if (shouldSyncCafeCortero) {
            for (const w of activePendingWeeks) {
              if ((Number(w.targetTotal) || 0) <= 0) continue;
              try {
                await syncCosechaToCafeCortero({
                  refId: `cosecha_${lote.id}_${w.wsIso}`,
                  loteNombre: lote.nombre || '',
                  weekLabel: `Sem. ${w.weekShort}`,
                  precioLata,
                  totalLatas: w.totalLatas,
                  totalMonto: w.targetTotal,
                  colaboradores: w.allCols || [],
                  metodoPago: 'Efectivo',
                });
                cafeSyncedCount++;
              } catch (cafeErr) {
                cafeErrorMsg = cafeErr?.message || String(cafeErr);
                console.warn('[sync-cafe-cortero]', cafeErr);
              }
            }
          }

          window.clearScreenCache?.('gastos');
          window.clearScreenCache?.('personal');
          if (cafeErrorMsg) {
            window.Snackbar?.show(
              `✔ Guardado en Cuentas, pero Café Cortero falló: ${cafeErrorMsg}`,
              { type: 'error' }
            );
          } else {
            const cafeSuffix = cafeSyncedCount > 0 ? ' y Café Cortero' : '';
            window.Snackbar?.show(
              isUpdateFlow
                ? `✔ Actualizado en Cuentas${cafeSuffix} (L ${prevSum.toLocaleString('es-HN')} → L ${newSum.toLocaleString('es-HN')})`
                : `✔ Enviado a Cuentas${cafeSuffix}: ${totalCount === 1 ? '1 pago de cosecha' : `${totalCount} pagos de cosecha`}`
            );
          }
          await loadAndRender();
        } catch (err) {
          window.Snackbar?.show('Error sincronizando con Cuentas: ' + (err.message || err), { type: 'error' });
          if (gastosBtn) {
            gastosBtn.disabled = false;
            gastosBtn.style.opacity = '1';
          }
        } finally {
          isSendingWeek = false;
        }
      },
      () => {},
      { confirmText: isUpdateFlow ? 'Actualizar en Cuentas' : 'Enviar a Cuentas', cancelText: 'Cancelar' }
    );
  };

  return {
    loadAndRender,
    openRegisterToday: () => {
      if (registerBlockReason) {
        window.Snackbar?.show(registerBlockReason);
        return;
      }
      openRegisterDayModal(selectedDateStr || fmtIso(new Date()));
    },
    sendWeekToGastos
  };
}
