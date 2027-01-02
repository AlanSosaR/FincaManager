import { restFetch } from '../auth.js';
import db from '../db.js';

export async function renderNuevoPersonal(personalId, returnScreen, returnId) {
  if (personalId === 'null') personalId = null;
  let persona = null;
  if (personalId) {
    persona = await restFetch(`/rest/v1/personal?id=eq.${encodeURIComponent(personalId)}&select=*`).then(r => r?.[0]).catch(() => null);
  }

  const isEdit = !!persona;
  const isFromLote = returnScreen === 'detalle_lote';
  const backAction = isFromLote
    ? `window.navigateTo('detalle_lote', '${returnId}')`
    : `window.navigateTo('personal')`;
  const title = isEdit ? 'Editar Trabajador' : 'Nuevo Trabajador';
  const subtitle = isEdit ? 'Actualiza los datos del trabajador' : 'Registro de Personal';
  const btnLabel = isEdit ? 'Actualizar Personal' : 'Guardar Personal';
  const val = (field) => persona ? (persona[field] || '') : '';

  return `
    <div class="m3-form-screen">
      <div class="m3-form-card">
        <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
          <div class="da-stat-icon" style="width: 48px; height: 48px; border-radius: 12px; background: rgba(69,87,67,0.1); color: #6b8245; font-size: 24px;">
            <span class="material-icons">groups</span>
          </div>
          <div>
            <div class="da-hero-subtitle" style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--m3-on-surface-variant); letter-spacing: 0.5px;">${subtitle}</div>
            <h2 class="da-hero-title" style="margin: 0; font-size: 24px; font-family: 'Work Sans', sans-serif; color: var(--m3-on-surface); font-weight: 800;">${title}</h2>
          </div>
        </div>

        <form id="form-nuevo-personal">
          ${personalId ? `<input type="hidden" name="personal_id" value="${personalId}">` : ''}
          <div class="m3-grid-2col">
            <div class="m3-field m3-col-span-2 ${val('nombre') ? 'has-value' : ''}">
              <input type="text" name="nombre" placeholder=" " value="${val('nombre')}" required>
              <label>Nombre Completo</label>
            </div>

            <div class="m3-field m3-col-span-2 ${val('rol') ? 'has-value' : ''}">
              <input type="text" name="rol" placeholder=" " value="${val('rol')}">
              <label>Rol / Cargo</label>
            </div>

            <div class="m3-field ${val('pago_diario') ? 'has-value' : ''}">
              <input type="number" name="pago_diario" placeholder=" " min="0" step="0.01" value="${val('pago_diario')}">
              <label>Pago por día (L)</label>
            </div>
          </div>

          <div class="da-form-actions" style="border-top: none; margin-top: 24px; padding-top: 0; display: flex; justify-content: flex-end; gap: 12px;">
            <button type="button" class="da-action-btn secondary" onclick="${backAction}" style="padding: 12px 24px; border-radius: 12px; background: transparent; border: 1px solid var(--m3-outline); color: var(--m3-primary); font-weight: 600; font-size: 14px; cursor: pointer; font-family: 'Work Sans', sans-serif;">
              Cancelar
            </button>
            <button type="submit" class="da-action-btn primary" style="padding: 12px 32px; border-radius: 12px; background: #2d3e2c; border: none; color: white; font-weight: 700; font-size: 14px; cursor: pointer; display: flex; align-items: center; gap: 8px; box-shadow: 0 4px 12px rgba(45,62,44,0.4); font-family: 'Work Sans', sans-serif;">
              <span class="material-symbols-outlined" style="font-size: 20px;">save</span>
              <span>${btnLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function initNuevoPersonal(personalId, returnScreen, returnId) {
  if (personalId === 'null') personalId = null;
  const form = document.getElementById('form-nuevo-personal');
  if (!form) return;

  if (window.refreshM3Fields) window.refreshM3Fields();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    delete data.personal_id;
    delete data.iniciales;
    if (data.pago_diario !== '' && data.pago_diario != null) {
      data.pago_diario = parseFloat(data.pago_diario);
    } else {
      delete data.pago_diario;
    }

    try {
      if (personalId) {
        const patchBody = { ...data };
        delete patchBody.id;
        delete patchBody.created_at;
        delete patchBody.empresa_id;
        await restFetch(`/rest/v1/personal?id=eq.${encodeURIComponent(personalId)}`, {
          method: 'PATCH',
          body: JSON.stringify(patchBody),
        }).catch(() => {});
        await db.personal.put({ ...data, id: personalId, updated_at: new Date().toISOString() });
        window.Snackbar.show('Personal actualizado');
      } else {
        const record = { ...data };
        record.id = crypto.randomUUID();
        record.created_at = new Date().toISOString();
        if (window._currentEmpresaId) record.empresa_id = window._currentEmpresaId;

        try {
          const serverRecord = await restFetch('/rest/v1/personal', {
            method: 'POST',
            body: JSON.stringify(record),
          });
          const created = Array.isArray(serverRecord) ? serverRecord[0] : serverRecord;
          await db.personal.put(created || record);
        } catch {
          await db.personal.put(record);
          await db._sync_queue.add({
            table: 'personal',
            action: 'insert',
            record_id: record.id,
            data: record,
            timestamp: new Date().toISOString(),
          });
          if (window.__syncPending) window.__syncPending();
        }
        window.Snackbar.show('Personal registrado');
      }

      const isFromLote = returnScreen === 'detalle_lote';
      if (typeof window.closeMobileFormSheet === 'function') {
        window.closeMobileFormSheet();
      }
      if (isFromLote) {
        window.clearScreenCache?.('detalle_lote');
        window.navigateTo('detalle_lote', returnId);
      } else {
        window.clearScreenCache?.('personal');
        if (typeof window._refreshListaPersonalView === 'function' && document.querySelector('.lp-list')) {
          await window._refreshListaPersonalView();
        } else {
          window.navigateTo('personal');
        }
      }
    } catch (err) {
      console.error(err);
      window.Snackbar.show('Error: ' + err.message, { type: 'error' });
    }
  });

  form.querySelectorAll('input, textarea, select').forEach(el => {
    el.addEventListener('input', () => {
      const parent = el.closest('.m3-field');
      if (parent && el.value.trim() !== '') {
        parent.classList.add('has-value');
      } else if (parent) {
        parent.classList.remove('has-value');
      }
    });
  });
}
