import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function escapeHtml(str: string): string {
  return String(str ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[m] || m));
}

function buildInviteEmailHtml(params: {
  empresaNombre: string;
  invitadoPorNombre: string;
  rol: string;
  actionUrl: string;
}): string {
  const emp = escapeHtml(params.empresaNombre);
  const inviter = escapeHtml(params.invitadoPorNombre);
  const rol = escapeHtml(params.rol);
  const url = params.actionUrl;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#f4f6f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2a1e;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f6f3;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8e0;box-shadow:0 4px 16px rgba(45,62,44,0.08);">
          <tr>
            <td style="background-color:#2d3e2c;padding:28px 24px;text-align:center;">
              <img src="https://finca-manager.vercel.app/pwa-192x192.png" alt="Finca Manager" width="64" height="64" style="display:block;margin:0 auto 12px;border-radius:14px;">
              <div style="font-size:12px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#b9d4b6;margin-bottom:4px;">Finca Manager</div>
              <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;letter-spacing:-0.2px;">¡Bienvenido a ${emp}!</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px;text-align:center;">
              <p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#1f2a1e;">
                <strong>${inviter}</strong> te ha invitado a formar parte de una organización en <strong>Finca Manager</strong>.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px;background-color:#f2f6f1;border:1px solid #d5e2d3;border-radius:14px;">
                <tr>
                  <td style="padding:16px 20px;text-align:center;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:0.9px;text-transform:uppercase;color:#556b53;margin-bottom:4px;">Organización / Empresa</div>
                    <div style="font-size:20px;font-weight:800;color:#2d3e2c;">${emp}</div>
                    ${rol ? `<div style="margin-top:6px;font-size:12px;color:#4a5e48;">Rol asignado: <strong style="text-transform:capitalize;">${rol}</strong></div>` : ""}
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#556354;">
                Presiona el botón para aceptar la invitación, activar tu acceso y entrar directamente a la organización <strong>${emp}</strong>.
              </p>

              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto 24px;">
                <tr>
                  <td align="center" style="border-radius:40px;background-color:#2d3e2c;">
                    <a href="${url}" style="display:inline-block;padding:14px 36px;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;border-radius:40px;">
                      Aceptar invitación
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:0;font-size:12px;line-height:1.5;color:#7a8679;">
                Si no esperabas esta invitación de Finca Manager, puedes ignorar este correo de forma segura.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8faf7;padding:16px 24px;text-align:center;border-top:1px solid #eaefe8;">
              <p style="margin:0;font-size:12px;color:#7a8679;">
                <strong>Finca Manager</strong> · Gestión Agrícola y Ganadera
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { email, empresa_id, token, invitado_por_nombre, rol, site_url } = await req.json();

    if (!email || !empresa_id || !token) {
      return new Response(
        JSON.stringify({ error: "Faltan campos requeridos" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const smtpUser = Deno.env.get("SMTP_USER") || "";
    const smtpPass = Deno.env.get("SMTP_PASS") || "";

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: empresa } = await supabase
      .from("empresas")
      .select("nombre")
      .eq("id", empresa_id)
      .single();

    const empresaNombre = empresa?.nombre || "Finca Manager";
    const inviterName = invitado_por_nombre || "El equipo";
    const rolStr = rol || "visitante";

    const defaultSiteUrl = Deno.env.get("PUBLIC_SITE_URL") || "https://finca-manager.vercel.app";
    const allowedOrigin = (typeof site_url === "string" && (
      site_url.startsWith("https://finca-manager.vercel.app") ||
      site_url.startsWith("http://localhost:5173")
    )) ? site_url.replace(/\/+$/, "") : defaultSiteUrl.replace(/\/+$/, "");

    const inviteRedirect = `${allowedOrigin}/#aceptar_invitacion?token=${encodeURIComponent(token)}`;

    // Generar enlace oficial de Supabase (invite para usuarios nuevos, magiclink para existentes)
    let actionUrl = inviteRedirect;
    let alreadyRegistered = false;

    const { data: inviteLinkData, error: inviteLinkErr } = await supabase.auth.admin.generateLink({
      type: "invite",
      email,
      options: {
        redirectTo: allowedOrigin,
        data: {
          invite_token: token,
          empresa_id,
          empresa_nombre: empresaNombre,
          invitado_por_nombre: inviterName,
          rol: rolStr,
        },
      },
    });

    if (!inviteLinkErr && inviteLinkData?.properties?.action_link) {
      actionUrl = inviteLinkData.properties.action_link;
    } else {
      const msg = String(inviteLinkErr?.message || "").toLowerCase();
      if (msg.includes("already been registered") || msg.includes("already registered")) {
        alreadyRegistered = true;
        const { data: magicData } = await supabase.auth.admin.generateLink({
          type: "magiclink",
          email,
          options: {
            redirectTo: inviteRedirect,
          },
        });
        if (magicData?.properties?.action_link) {
          actionUrl = magicData.properties.action_link;
        }
      } else if (inviteLinkErr) {
        console.warn("generateLink invite warning:", inviteLinkErr.message);
      }
    }

    if (!smtpUser || !smtpPass) {
      return new Response(
        JSON.stringify({ error: "Falta configurar SMTP_USER / SMTP_PASS en Supabase Secrets" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const subject = `${empresaNombre} — Invitación a Finca Manager`;
    const html = buildInviteEmailHtml({
      empresaNombre,
      invitadoPorNombre: inviterName,
      rol: rolStr,
      actionUrl,
    });

    await transporter.sendMail({
      from: `"${empresaNombre} · Finca Manager" <${smtpUser}>`,
      to: email,
      subject,
      html,
    });

    return new Response(
      JSON.stringify({ success: true, emailSent: true, alreadyRegistered }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("Unexpected error:", err);
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
