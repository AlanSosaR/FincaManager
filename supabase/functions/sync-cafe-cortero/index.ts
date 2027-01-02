import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const cafeUrl = (Deno.env.get("CAFE_CORTERO_URL") || "https://eaipcuvvddyrqkbmjmvw.supabase.co").replace(/\/$/, "");
    const cafeKey = Deno.env.get("CAFE_CORTERO_SERVICE_ROLE_KEY") || "";

    if (!cafeKey) {
      return jsonResponse({
        error: "CAFE_CORTERO_SERVICE_ROLE_KEY no está configurada en los secretos de Supabase",
        missing_secret: true,
      }, 500);
    }

    // Validar que el usuario esté autenticado en Finca Manager
    const authHeader = req.headers.get("Authorization") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    if (!authHeader.startsWith("Bearer ") || !supabaseUrl || !supabaseAnonKey) {
      return jsonResponse({ error: "No autorizado" }, 401);
    }

    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: authHeader,
        apikey: supabaseAnonKey,
      },
    });
    if (!userRes.ok) {
      return jsonResponse({ error: "Sesión inválida en Finca Manager" }, 401);
    }

    const body = await req.json();
    const refId = String(body.ref_id || "").trim();
    const tipo = String(body.tipo || "prestamo").trim().toLowerCase();
    const categoria = String(body.categoria || "Préstamo a finca · Corta de café").trim();
    const concepto = String(body.concepto || "").trim();
    const monto = Number(body.monto);
    const metodoPago = String(body.metodo_pago || "Efectivo").trim();
    const notasRaw = String(body.notas || "").trim();

    if (!["ingreso", "egreso", "ahorro", "prestamo"].includes(tipo)) {
      return jsonResponse({ error: "tipo inválido" }, 400);
    }
    if (!concepto) {
      return jsonResponse({ error: "concepto es obligatorio" }, 400);
    }
    if (!Number.isFinite(monto) || monto <= 0) {
      return jsonResponse({ error: "monto debe ser mayor a 0" }, 400);
    }

    const now = new Date();
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.fecha || ""))
      ? String(body.fecha)
      : now.toISOString().slice(0, 10);
    const hora = /^\d{2}:\d{2}:\d{2}$/.test(String(body.hora || ""))
      ? String(body.hora)
      : now.toTimeString().slice(0, 8);

    const refTag = refId ? `[fm_ref:${refId}]` : "";
    const notas = refTag
      ? (notasRaw.includes(refTag) ? notasRaw : `${notasRaw ? `${notasRaw}\n` : ""}${refTag}`)
      : (notasRaw || null);

    const payload: Record<string, unknown> = {
      tipo,
      categoria,
      concepto,
      monto: Math.round(monto * 100) / 100,
      fecha,
      hora,
      metodo_pago: metodoPago,
      notas,
    };

    const cafeHeaders = {
      apikey: cafeKey,
      Authorization: `Bearer ${cafeKey}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    };

    // Si existe ref_id, buscar registro previo para actualizar sin duplicar
    let existingId: string | null = null;
    if (refTag) {
      const searchUrl = `${cafeUrl}/rest/v1/finanzas_movimientos?notas=ilike.*${encodeURIComponent(refTag)}*&select=id&limit=1`;
      const findRes = await fetch(searchUrl, { headers: cafeHeaders });
      if (findRes.ok) {
        const rows = await findRes.json();
        if (Array.isArray(rows) && rows.length > 0 && rows[0]?.id) {
          existingId = String(rows[0].id);
        }
      }
    }

    if (existingId) {
      const patchRes = await fetch(
        `${cafeUrl}/rest/v1/finanzas_movimientos?id=eq.${encodeURIComponent(existingId)}`,
        {
          method: "PATCH",
          headers: cafeHeaders,
          body: JSON.stringify({
            tipo: payload.tipo,
            categoria: payload.categoria,
            concepto: payload.concepto,
            monto: payload.monto,
            fecha: payload.fecha,
            hora: payload.hora,
            metodo_pago: payload.metodo_pago,
            notas: payload.notas,
          }),
        }
      );
      if (!patchRes.ok) {
        const errTxt = await patchRes.text();
        return jsonResponse({ error: `Error actualizando en Café Cortero: ${errTxt}` }, 502);
      }
      const updated = await patchRes.json();
      return jsonResponse({ ok: true, action: "updated", id: existingId, record: Array.isArray(updated) ? updated[0] : updated });
    }

    const postRes = await fetch(`${cafeUrl}/rest/v1/finanzas_movimientos`, {
      method: "POST",
      headers: cafeHeaders,
      body: JSON.stringify(payload),
    });
    if (!postRes.ok) {
      const errTxt = await postRes.text();
      return jsonResponse({ error: `Error insertando en Café Cortero: ${errTxt}` }, 502);
    }
    const inserted = await postRes.json();
    const record = Array.isArray(inserted) ? inserted[0] : inserted;
    return jsonResponse({ ok: true, action: "created", id: record?.id || null, record });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
