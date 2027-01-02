import { SUPABASE_URL, SUPABASE_KEY } from '../auth.js';

function getAccessToken() {
  try {
    const raw = localStorage.getItem('supabase_session');
    if (!raw) return '';
    return JSON.parse(raw)?.access_token || '';
  } catch (_) {
    return '';
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getLocalFechaHora() {
  const now = new Date();
  const fecha = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const hora = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
  return { fecha, hora };
}

/**
 * Envía o actualiza un movimiento de Préstamo en Café Cortero (public.finanzas_movimientos)
 * a través de la Edge Function `sync-cafe-cortero`.
 */
export async function syncCosechaToCafeCortero({
  refId,
  loteNombre,
  weekLabel,
  precioLata = 0,
  totalLatas,
  totalMonto,
  colaboradores = [],
  metodoPago = 'Efectivo',
}) {
  const montoNum = Math.round((Number(totalMonto) || 0) * 100) / 100;
  if (montoNum <= 0) return { ok: false, skipped: true };

  const latasNum = Math.round((Number(totalLatas) || 0) * 100) / 100;
  const latasWord = latasNum === 1 ? 'lata' : 'latas';
  const loteTxt = String(loteNombre || '').trim();
  const weekTxt = String(weekLabel || '').trim();

  // Formato exacto para el conteo automático de latas en Préstamos de Café Cortero:
  // incluye "<número> lata(s)" en concepto y categoria "Préstamo a finca · Corta de café"
  const conceptoParts = [`Pago de café · ${latasNum} ${latasWord}`];
  if (loteTxt) conceptoParts.push(loteTxt);
  if (weekTxt) conceptoParts.push(`(${weekTxt})`);
  const concepto = conceptoParts.join(' · ');

  const items = colaboradores
    .filter(c => (Number(c.pay) || 0) > 0)
    .map(c => ({
      nombre: String(c.nombre || '').trim(),
      latas: Math.round((Number(c.latas) || 0) * 100) / 100,
      monto: Math.round((Number(c.pay) || 0) * 100) / 100,
    }));

  const headerLine = [
    loteTxt ? `Lote: ${loteTxt}` : '',
    weekTxt,
    precioLata > 0 ? `L ${Math.round(precioLata)}/lata` : '',
  ].filter(Boolean).join(' · ');

  const lines = items.map(it =>
    `• ${it.nombre} — ${it.latas} ${it.latas === 1 ? 'lata' : 'latas'} — L ${it.monto.toLocaleString('es-HN')}`
  );

  const metaJson = JSON.stringify({
    lote: loteTxt,
    semana: weekTxt,
    precio_lata: Number(precioLata) || 0,
    total_latas: latasNum,
    total_monto: montoNum,
    items,
  });

  const notas = [
    headerLine,
    ...lines,
    `[fm_json:${metaJson}]`,
  ].filter(Boolean).join('\n');

  const { fecha, hora } = getLocalFechaHora();
  const token = getAccessToken();

  const res = await fetch(`${SUPABASE_URL}/functions/v1/sync-cafe-cortero`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      ref_id: refId,
      tipo: 'prestamo',
      categoria: 'Préstamo a finca · Corta de café',
      concepto,
      monto: montoNum,
      fecha,
      hora,
      metodo_pago: metodoPago,
      notas: notas || `Enviado desde Finca Manager (${loteTxt})`,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}
