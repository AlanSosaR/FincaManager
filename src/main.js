
import './style.css';
import './components.css';
import './pickers.css';
import './detalle_motor.css';
import './asistente.css';
import './snackbar.js';
import './action_sheet.js';
import { getScreenSkeletonHtml, getFormSkeletonHtml } from './components/m3_skeleton.js';
import { initGlobalM3DatePickers } from './utils/m3_date_picker.js';
import { initGlobalM3Selects } from './utils/m3_select_picker.js';

import { registerSW } from 'virtual:pwa-register';

let refreshing = false;
navigator.serviceWorker?.addEventListener('controllerchange', () => {
  if (!refreshing) { refreshing = true; window.location.reload(); }
});
window.__openNotifTarget = async (url, meta = {}) => {
  if (!url) return;
  const parts = String(url).replace(/^\/?#?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (!parts[0]) return;

  const isMobile = window.innerWidth <= 1024 || window.matchMedia?.('(pointer: coarse)')?.matches;
  if (isMobile) {
    if (parts[0] === 'detalle_lote' && parts[1]) {
      const loteId = parts[1];
      const hint = `${parts[2] || ''} ${meta?.title || ''} ${meta?.type || ''} ${meta?.refId || ''}`;
      let tab = 'manejo';
      if (/cosecha|latas|cos_pend_/i.test(hint)) tab = 'cosecha';
      else if (/balance|aprobar|apr_/i.test(hint)) tab = 'balance';
      else if (/timeline|foto|tiempo|caf_foto_/i.test(hint)) tab = 'timeline';
      else if (parts[2]) tab = parts[2];

      if (typeof window.__openLoteInDashboard === 'function' && window.__openLoteInDashboard(loteId, tab)) {
        return;
      }
      window._pendingOpenLote = { loteId, tab };
      if (typeof window.navigateTo === 'function') {
        window.navigateTo('dashboard');
      } else {
        window.location.hash = '#dashboard';
      }
      return;
    }

    if (parts[0] === 'detalle_motor' && parts[1]) {
      const motorId = parts[1];
      if (!window.location.hash.startsWith('#motores') && typeof window.navigateTo === 'function') {
        window.navigateTo('motores');
      }
      for (let i = 0; i < 20; i++) {
        if (document.getElementById('motor-list-sheet') && typeof window.handleMotorCardClick === 'function') break;
        await new Promise(r => setTimeout(r, 120));
      }
      let cardEl = null;
      for (let i = 0; i < 10; i++) {
        cardEl = document.querySelector(`.motor-card-compact[data-id="${CSS.escape(motorId)}"]`);
        if (cardEl) break;
        await new Promise(r => setTimeout(r, 100));
      }
      if (!cardEl) {
        cardEl = { dataset: { id: motorId, nombre: 'Detalle de Equipo' } };
      }
      if (typeof window.handleMotorCardClick === 'function') {
        await window.handleMotorCardClick(null, cardEl);
        return;
      }
    }

    if (parts[0] === 'detalle_animal' && parts[1] && typeof window.openActionBottomSheet === 'function') {
      const animalId = parts[1];
      if (!window.location.hash.startsWith('#ganado') && typeof window.navigateTo === 'function') {
        window.navigateTo('ganado');
      }
      let row = null;
      for (let i = 0; i < 20; i++) {
        row = document.querySelector(`.ganado-row[data-animal-id="${CSS.escape(animalId)}"]`);
        if (row) break;
        await new Promise(r => setTimeout(r, 120));
      }
      if (!row) {
        row = document.createElement('div');
        row.className = 'ganado-row';
        row.dataset.animalId = animalId;
      }
      const btn = row.querySelector?.('.ganado-btn-more') || row;
      const menu = row.querySelector?.('.action-menu') || document.createElement('div');
      window.openActionBottomSheet(btn, menu);
      return;
    }

    if (parts[0] === 'detalle_potrero' && parts[1]) {
      const potreroId = parts[1];
      if (window.location.hash.startsWith('#potreros') && typeof window.__selectPotreroInMap === 'function') {
        const opened = window.__selectPotreroInMap(potreroId);
        if (opened) return;
      }
      window._pendingOpenPotreroId = potreroId;
      if (typeof window.navigateTo === 'function') {
        window.navigateTo('potreros');
      } else {
        window.location.hash = '#potreros';
      }
      return;
    }

    if (parts[0] === 'detalle_personal' && parts[1]) {
      const personalId = parts[1];
      if (!window.location.hash.startsWith('#personal') && typeof window.navigateTo === 'function') {
        window.navigateTo('personal');
      }
      for (let i = 0; i < 20; i++) {
        if (document.querySelector('.lp-list') && typeof window.openPersonalCard === 'function') break;
        await new Promise(r => setTimeout(r, 120));
      }
      if (typeof window.openPersonalCard === 'function') {
        await window.openPersonalCard(personalId);
        return;
      }
    }
  }

  if (typeof window.navigateTo === 'function') {
    window.navigateTo(parts[0], ...parts.slice(1));
  } else {
    window.location.hash = String(url).replace(/^\/?#?/, '#');
  }
};

navigator.serviceWorker?.addEventListener('message', (event) => {
  if (event.data?.type === 'PUSH_NAVIGATE' && event.data?.url) {
    if (event.data?.notifId) {
      removeNotif(`db-${event.data.notifId}`);
      restFetch(`/rest/v1/notifications?id=eq.${encodeURIComponent(event.data.notifId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ read: true }),
      }).catch(() => {});
    }
    window.__openNotifTarget(event.data.url, event.data);
  }
});

let _swRegistration = null;
const updateSW = registerSW({
  immediate: true,
  onRegistered(r) {
    _swRegistration = r || null;
    if (r) {
      setInterval(() => {
        if (navigator.onLine) r.update().catch(() => {});
      }, 10 * 60 * 1000);
    }
  },
  onNeedRefresh() {
    addNotif(
      'app-update',
      'system_update',
      'Nueva versión disponible',
      'Hay una nueva versión de Finca Manager lista para instalar.',
      [
        {
          label: 'Actualizar',
          handler: async () => {
            const setBtnState = (text, disabled = true) => {
              const item = notifs.find(x => x.id === 'app-update');
              if (item?.actions?.[0]) item.actions[0].label = text;
              const liveBtn = document.getElementById('notif-act-app-update-0');
              if (liveBtn) {
                liveBtn.disabled = disabled;
                liveBtn.style.opacity = disabled ? '0.85' : '1';
                liveBtn.style.cursor = disabled ? 'wait' : 'pointer';
                liveBtn.textContent = text;
              }
            };

            const steps = [0, 15, 30, 50, 70, 85, 100];
            try {
              for (const pct of steps) {
                setBtnState(`Actualizando... ${pct}%`, true);
                if (pct < 100) await new Promise(r => setTimeout(r, 200));
              }
              await updateSW(true);
              setTimeout(() => {
                if (!refreshing) {
                  refreshing = true;
                  window.location.reload();
                }
              }, 600);
            } catch {
              setBtnState('Actualizar', false);
              window.Snackbar?.show('No se pudo instalar la actualización', { type: 'warning' });
            }
          },
        },
      ]
    );
  },
});

import { isOnline, processSyncQueue, incrementalSync, fullDownload } from './sync.js';
import { registerPushToken, initForegroundPush, checkPushAlerts } from './push/push.js';
import { checkPendingVaccines, checkPendingFumigaciones, checkOverdueVaccines, checkUpcomingVaccines, checkAnalisisSueloPendiente, checkEnmiendaCal, checkPartosProximos, checkMotoresAceite } from './wa.js';
import db from './db.js';
import { isAuthenticated, loadEmpresaId, getUser, restFetch, getUserEmpresas, switchEmpresa, tryRefreshSession, loadWhatsAppConfig, SUPABASE_URL, SUPABASE_KEY } from './auth.js';
import { initRealtime, disconnectRealtime } from './realtime.js';
import { migrateExistingImagesToExternal } from './utils/image_uploader.js';


const syncIcon = document.getElementById('sync-icon');
const syncBadge = document.getElementById('sync-badge');
const notifDropdown = document.getElementById('notif-dropdown');
let notifs = [];
let notifOpen = false;

function addNotif(id, icon, title, desc, actionOrActions, opts = {}) {
  notifs = notifs.filter(n => n.id !== id);
  const actions = Array.isArray(actionOrActions)
    ? actionOrActions
    : (actionOrActions ? [actionOrActions] : []);
  notifs.unshift({ id, icon, title, desc, actions, read: Boolean(opts.read) });
  updateNotifUI();
}

function removeNotif(id) {
  notifs = notifs.filter(n => n.id !== id);
  updateNotifUI();
}

function updateNotifUI() {
  const unread = notifs.filter(n => !n.read).length;
  const syncArea = document.getElementById('sync-status-area');
  if (syncArea) {
    syncArea.style.display = (notifs.length > 0 || notifOpen) ? 'inline-flex' : 'none';
  }
  if (syncIcon) {
    syncIcon.style.color = notifs.length > 0 ? '#ea580c' : '';
  }
  if (syncBadge) {
    syncBadge.style.display = unread ? 'flex' : 'none';
    syncBadge.textContent = unread > 9 ? '9+' : unread;
  }
  if (!notifOpen || !notifDropdown) return;
  if (!notifs.length) {
    notifDropdown.innerHTML = '<div style="padding:32px;text-align:center;color:#999;font-size:13px;">Sin notificaciones</div>';
    return;
  }
  notifDropdown.innerHTML = notifs.map(n => `
    <div style="display:flex;gap:12px;padding:12px 16px;transition:background .15s;align-items:flex-start;${n.read ? 'opacity:.85;' : ''}">
      <span class="material-icons" style="font-size:22px;color:var(--m3-primary,#2d3e2c);margin-top:2px;">${n.icon}</span>
      <div style="flex:1;min-width:0;">
        <div style="font-weight:700;font-size:14px;color:#2d3e2c;">${n.title}</div>
        <div style="font-size:13px;color:#4a5a48;margin-top:2px;line-height:1.35;">${n.desc}</div>
        ${n.actions?.length ? `
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
            ${n.actions.map((act, idx) => `
              <button type="button"
                id="notif-act-${n.id}-${idx}"
                onclick="event.stopPropagation(); window.__notifAction('${n.id}', ${idx});"
                style="background:${act.variant === 'secondary' ? '#eef3ed' : 'var(--m3-primary,#2d3e2c)'};color:${act.variant === 'secondary' ? '#2d3e2c' : '#ffffff'};border:${act.variant === 'secondary' ? '1px solid #d5e0d4' : 'none'};padding:7px 14px;border-radius:12px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;">
                ${act.label}
              </button>
            `).join('')}
          </div>
        ` : ''}
      </div>
    </div>
  `).join('');
}

window.__notifAction = (id, idx = 0) => {
  const n = notifs.find(x => x.id === id);
  const act = n?.actions?.[idx];
  if (act && typeof act.handler === 'function') act.handler();
};

function toggleNotif() {
  notifOpen = !notifOpen;
  notifDropdown.style.display = notifOpen ? 'block' : 'none';
  if (notifOpen) {
    notifs.forEach(n => n.read = true);
    updateNotifUI();
  }
}

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#sync-status-area')) {
      notifOpen = false;
      if (notifDropdown) notifDropdown.style.display = 'none';
      updateNotifUI();
    }
  });

const container = document.getElementById('screen-container');

async function initApp() {
  if (!isAuthenticated()) return;
  await tryRefreshSession();
  if (!isAuthenticated()) return;

  loadEmpresaId();

  if (!window._currentEmpresaId) {
    try {
      const user = await getUser();
      if (user?.id) {
        const data = await restFetch(`/rest/v1/usuario_empresas?usuario_id=eq.${encodeURIComponent(user.id)}&select=empresa_id`);
        if (data && data.length > 0) {
          localStorage.setItem('current_empresa_id', data[0].empresa_id);
          loadEmpresaId();
        }
      }
    } catch (e) {
      console.warn('empresa recovery failed:', e);
    }
  }

  if (window._currentEmpresaId) {
    await loadWhatsAppConfig(window._currentEmpresaId);
  }

  await updateSidebarEmpresaName();
  await initEmpresaSelector();

  const syncArea = document.getElementById('sync-status-area');
  if (syncArea) syncArea.style.display = 'inline-flex';

  let wasOffline = !isOnline();

  const showOfflineNotif = () => {
    removeNotif('back-online');
    addNotif(
      'offline',
      'cloud_off',
      'Sin conexión a internet',
      'Usando datos locales. Los cambios se sincronizarán al volver la conexión.'
    );
  };

  const showBackOnlineNotif = () => {
    removeNotif('offline');
    addNotif(
      'back-online',
      'wifi',
      'Conectado a internet',
      'Se restableció la conexión. Los cambios se sincronizarán automáticamente.',
      [
        {
          label: 'Aceptar',
          handler: () => {
            removeNotif('back-online');
            if (notifOpen && notifs.length === 0) {
              notifOpen = false;
              if (notifDropdown) notifDropdown.style.display = 'none';
              updateNotifUI();
            }
          },
        },
      ]
    );
  };

  window.__onOfflineDownloadComplete = () => {
    removeNotif('offline-download');
  };

  const maybePromptOfflineDownload = () => {
    const alreadyDownloaded = !!localStorage.getItem('offline_data_downloaded_at');
    const dismissed = localStorage.getItem('offline_download_dismissed') === '1';
    if (!alreadyDownloaded && !dismissed && isOnline()) {
      addNotif(
        'offline-download',
        'cloud_download',
        'Descargar datos sin internet',
        'Descarga todos los datos para usar todos los módulos cuando no tengas conexión.',
        [
          {
            label: 'Descargar',
            handler: async () => {
              const btnEl = document.getElementById('notif-act-offline-download-0');
              if (btnEl) {
                btnEl.disabled = true;
                btnEl.textContent = 'Descargando... 0%';
              }
              const ok = await fullDownload((pct) => {
                const liveBtn = document.getElementById('notif-act-offline-download-0');
                if (liveBtn) liveBtn.textContent = `Descargando... ${pct}%`;
              });
              if (ok) {
                removeNotif('offline-download');
                window.Snackbar?.show('Datos descargados para usar sin internet ✓');
              } else {
                if (btnEl) {
                  btnEl.disabled = false;
                  btnEl.textContent = 'Descargar';
                }
                window.Snackbar?.show('No se pudo completar la descarga', { type: 'warning' });
              }
            },
          },
          {
            label: 'Omitir',
            variant: 'secondary',
            handler: () => {
              localStorage.setItem('offline_download_dismissed', '1');
              removeNotif('offline-download');
              window.Snackbar?.show('Omitido. Puedes descargarlo desde Configuración');
            },
          },
        ]
      );
    }
  };

  window.addEventListener('offline', () => {
    wasOffline = true;
    showOfflineNotif();
  });
  window.addEventListener('online', () => {
    if (wasOffline) {
      wasOffline = false;
      showBackOnlineNotif();
    } else {
      removeNotif('offline');
    }
    _swRegistration?.update().catch(() => {});
    maybePromptOfflineDownload();
  });

  if (isOnline()) {
    initOnlineSync();
    initRealtime();
    maybePromptOfflineDownload();

    const addPushBellNotif = ({ notifId, title, body, url, refId, type }) => {
      if (refId) {
        notifs = notifs.filter(n => n.refId !== String(refId));
      }
      const uiId = notifId ? `db-${notifId}` : `push-${Date.now()}`;
      addNotif(uiId, 'notifications_active', title, body, [
        {
          label: 'Ver',
          handler: () => {
            notifOpen = false;
            if (notifDropdown) notifDropdown.style.display = 'none';
            removeNotif(uiId);
            if (notifId) {
              restFetch(`/rest/v1/notifications?id=eq.${encodeURIComponent(notifId)}`, {
                method: 'PATCH',
                body: JSON.stringify({ read: true }),
              }).catch(() => {});
            }
            if (url) {
              window.__openNotifTarget?.(url, { title, type, refId });
            }
          },
        },
      ]);
      const entry = notifs.find(n => n.id === uiId);
      if (entry && refId) entry.refId = String(refId);
    };
    window.__addPushBellNotif = addPushBellNotif;

    window.clearPushBellByRef = (refId) => {
      if (!refId) return;
      const target = String(refId);
      notifs = notifs.filter(n => n.refId !== target);
      updateNotifUI();
      restFetch(`/rest/v1/notifications?ref_id=eq.${encodeURIComponent(target)}&read=eq.false`, {
        method: 'PATCH',
        body: JSON.stringify({ read: true }),
      }).catch(() => {});
    };

    // Cargar notificaciones no leídas al abrir la app
    (async () => {
      try {
        const empId = window._currentEmpresaId;
        const filter = empId ? `empresa_id=eq.${encodeURIComponent(empId)}&` : '';
        const rows = await restFetch(`/rest/v1/notifications?${filter}read=eq.false&order=created_at.desc&limit=15`);
        if (Array.isArray(rows)) {
          rows.reverse().forEach((r) => {
            addPushBellNotif({ notifId: r.id, title: r.title, body: r.body, url: r.url, refId: r.ref_id, type: r.type });
          });
        }
      } catch {}
    })();

    initForegroundPush(({ notifId, title, body, url, refId, payload }) => {
      addPushBellNotif({ notifId, title, body, url, refId, type: payload?.data?.type });
      window.Snackbar?.show(`${title}: ${body}`);
    });
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      registerPushToken().catch(() => {});
    }
    setTimeout(() => checkPushAlerts().catch(() => {}), 6000);
  } else {
    showOfflineNotif();
  }
}
loadEmpresaId();
initApp();

// ─── Empresa selector & sidebar name ─────────────────────────────────────────

let _empresaList = [];

async function updateSidebarEmpresaName() {
  const el = document.getElementById('sidebar-empresa-name');
  const empresaId = window._currentEmpresaId;
  if (!empresaId) {
    window._empresaNombre = '';
    if (el) el.textContent = '';
    return;
  }
  const setNombre = (nombre) => {
    window._empresaNombre = nombre;
    if (el) el.textContent = nombre;
  };
  try {
    const emp = await db.empresas?.get(empresaId);
    if (emp?.nombre) { setNombre(emp.nombre); return; }
  } catch {}
  const found = _empresaList.find(e => e.id === empresaId);
  if (found) { setNombre(found.nombre); return; }
  try {
    const data = await restFetch(`/rest/v1/empresas?id=eq.${encodeURIComponent(empresaId)}&select=nombre`);
    if (data?.[0]?.nombre) { setNombre(data[0].nombre); return; }
  } catch {}
  setNombre('');
}

window.__empresaNombreChanged = function() {
  updateSidebarEmpresaName();
};

async function initEmpresaSelector() {
  const selector = document.getElementById('empresa-selector');
  const nameEl = document.getElementById('empresa-selector-name');
  if (!selector || !nameEl) return;

  try {
    const empresas = await getUserEmpresas();
    _empresaList = empresas;

    if (empresas.length <= 1) {
      selector.style.display = 'none';
      return;
    }

    const current = empresas.find(e => e.id === window._currentEmpresaId);
    nameEl.textContent = current?.nombre || 'Seleccionar empresa';
    selector.style.display = 'inline-flex';
    await updateSidebarEmpresaName();
  } catch (e) {
    console.warn('initEmpresaSelector error:', e);
    selector.style.display = 'none';
  }
}

window.openEmpresaSwitcher = function() {
  if (!_empresaList.length) return;
  const overlay = document.getElementById('modal-container');
  const body = document.getElementById('modal-body');
  overlay.style.display = 'flex';
  body.innerHTML = `
    <div class="m3-card" style="padding:24px;max-width:360px;width:100%;">
      <h3 class="m3-title-medium m3-font-bold" style="color:#2d3e2c;margin-bottom:16px;">Seleccionar empresa</h3>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${_empresaList.map(e => `
          <button class="empresa-switch-btn" data-id="${e.id}" style="display:flex;align-items:center;gap:12px;width:100%;padding:14px 16px;border-radius:12px;background:${e.id === window._currentEmpresaId ? '#2d3e2c' : 'var(--m3-surface-container-low)'};color:${e.id === window._currentEmpresaId ? '#fff' : '#2d3e2c'};border:none;font-weight:600;font-size:14px;cursor:pointer;text-align:left;transition:background .15s;font-family:'Work Sans',sans-serif;"
            onmouseover="this.style.background='${e.id === window._currentEmpresaId ? '#3a5240' : '#e8e6dd'}'" onmouseout="this.style.background='${e.id === window._currentEmpresaId ? '#2d3e2c' : 'var(--m3-surface-container-low)'}'">
            <span class="material-icons" style="font-size:20px;">${e.id === window._currentEmpresaId ? 'check_circle' : 'business'}</span>
            <span style="flex:1;">${e.nombre}</span>
            <span style="font-size:11px;opacity:.7;text-transform:capitalize;">${e.rol}</span>
          </button>
        `).join('')}
      </div>
      <button onclick="document.getElementById('modal-container').style.display='none'" style="display:block;width:100%;margin-top:16px;padding:12px;border-radius:12px;background:transparent;border:none;color:#888;font-size:13px;cursor:pointer;">Cancelar</button>
    </div>
  `;
  overlay.onclick = (e) => { if (e.target === overlay) overlay.style.display = 'none'; };

  body.querySelectorAll('.empresa-switch-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      if (id === window._currentEmpresaId) {
        overlay.style.display = 'none';
        return;
      }
      overlay.style.display = 'none';
      const nameEl = document.getElementById('empresa-selector-name');
      if (nameEl) nameEl.textContent = btn.querySelector('span:last-child')?.textContent || '...';
      document.getElementById('sidebar-empresa-name').textContent = _empresaList.find(e => e.id === id)?.nombre || '';
      await switchEmpresa(id);
    });
  });
};

syncIcon?.addEventListener('click', toggleNotif);

// ─── Sync infrastructure (registered immediately, always) ────────────────────

window.__syncPending = () => {
  if (navigator.onLine) {
    setTimeout(processSyncQueue, 500);
  }
};

function initOnlineSync() {
  if (!isAuthenticated()) return;

  window.addEventListener('online', async () => {
    if (!isAuthenticated()) return;
    try {
      await processSyncQueue();
      await incrementalSync();
      initRealtime();
    } catch (e) { /* silent */ }
  });

  let lastVisibilitySync = Date.now();
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && navigator.onLine && isAuthenticated()) {
      try {
        await processSyncQueue();
        const now = Date.now();
        if (now - lastVisibilitySync > 30 * 60 * 1000) { // Throttle a 1 vez cada 30 minutos
          lastVisibilitySync = now;
          await incrementalSync();
        }
      } catch (e) { /* silent */ }
    }
  });

  // Queue flush — writes pendientes cada 15s (solo si hay internet y sesión)
  setInterval(async () => {
    if (navigator.onLine && isAuthenticated()) {
      try {
        await processSyncQueue();
      } catch (e) { /* silent */ }
    }
  }, 15000);

  // WhatsApp checkers throttled — máximo 1 vez cada 6 horas para ahorrar Egress de Supabase
  async function runWhatsAppCheckersThrottled(force = false) {
    if (!navigator.onLine || !isAuthenticated()) return;
    const WA_CHECK_INTERVAL = 6 * 60 * 60 * 1000; // 6 horas
    const lastCheck = parseInt(localStorage.getItem('wa_last_check_timestamp') || '0', 10);
    const now = Date.now();
    if (!force && (now - lastCheck < WA_CHECK_INTERVAL)) return;

    try {
      localStorage.setItem('wa_last_check_timestamp', String(now));
      await checkPendingVaccines();
      await checkPendingFumigaciones();
      await checkOverdueVaccines();
      await checkUpcomingVaccines();
      await checkAnalisisSueloPendiente();
      await checkEnmiendaCal();
      await checkPartosProximos();
      await checkMotoresAceite();
    } catch (e) { /* silent */ }
  }

  // Ejecutar checkers al iniciar/cargar app
  setTimeout(() => runWhatsAppCheckersThrottled(), 5000);

  // Auto-migrar imágenes Base64 pesadas existentes hacia ImgBB en segundo plano
  setTimeout(async () => {
    if (navigator.onLine && isAuthenticated()) {
      try {
        await migrateExistingImagesToExternal(db, restFetch);
      } catch (e) { /* silent */ }
    }
  }, 10000);

  // Comprobar si corresponde ejecutar cada 30 minutos
  setInterval(() => {
    runWhatsAppCheckersThrottled();
  }, 1800000);

  // Full sync safety net — cada 1 hora (en vez de cada 5 minutos)
  setInterval(async () => {
    if (navigator.onLine && isAuthenticated()) {
      try {
        await incrementalSync();
      } catch (e) { /* silent */ }
    }
  }, 3600000);
}

// ─── Screen imports ──────────────────────────────────────────────────────────

import { renderDashboard, initDashboard } from './screens/dashboard.js';
import { renderMotores, initMotores } from './screens/motores.js';
import { renderHerramientas, initHerramientas } from './screens/herramientas.js';
import { renderNuevaHerramienta, initNuevaHerramienta } from './screens/nueva_herramienta.js';
import { renderGastos, initGastos } from './screens/gastos.js';
import { renderNuevoGasto, initNuevoGasto } from './screens/nuevo_gasto.js';
import { renderCultivos, initCultivos } from './screens/cultivos.js';
import { renderNuevoCultivo, initNuevoCultivo } from './screens/nuevo_cultivo.js';
import { renderGanado, initGanado } from './screens/ganado.js';
import { renderPotreros, initPotreros } from './screens/potreros.js';
import { renderDetalleMotor } from './screens/detalle_motor.js';
import { renderDetallePotrero, initDetallePotrero } from './screens/detalle_potrero.js';
import { renderDetalleAnimal, initDetalleAnimal } from './screens/detalle_animal.jsx';
import { renderDetalleHerramienta } from './screens/detalle_herramienta.js';
import { renderNuevoMotor, initNuevoMotor } from './screens/nuevo_motor.js';
import { renderNuevoAnimal, initNuevoAnimal } from './screens/nuevo_animal.js';
import { renderNuevoPotrero, initNuevoPotrero } from './screens/nuevo_potrero.js';
import { renderNuevoLote, setupNuevoLoteListeners } from './screens/nuevo_lote.js';
import { renderDetalleLote, initDetalleLote } from './screens/detalle_lote.js';
import { renderNuevaActividad, initNuevaActividad } from './screens/nueva_actividad.js';
import { renderNuevoPersonal, initNuevoPersonal } from './screens/nuevo_personal.js';
import { renderDetallePersonal, initDetallePersonal } from './screens/detalle_personal.js';
import { renderListaPersonal, initListaPersonal } from './screens/lista_personal.js';
import { renderPlanIfcafe, initPlanIfcafe } from './screens/plan_ifcafe.js';
import { renderMapaLotes, initMapaLotes } from './screens/mapa_lotes.js';
import { renderLogin, initLogin } from './screens/login.js';
import { renderRegister, initRegister } from './screens/register.js';
import { renderPerfil, initPerfil } from './screens/perfil.js';
import { renderConfiguracion, initConfiguracion } from './screens/configuracion.js';
import { renderEquipo, initEquipo } from './screens/equipo.js';
import { renderAceptarInvitacion } from './screens/aceptar_invitacion.js';
import { renderRecuperar, initRecuperar } from './screens/recuperar.js';
import { renderRestablecer, initRestablecer } from './screens/restablecer.js';
import { renderAsistente, initAsistente } from './screens/asistente.js';
import { showModal } from './modals.js';

const screens = {
    dashboard: { title: 'Dashboard Cafetal', render: renderDashboard },
    motores: { title: 'Lista de Motores', render: renderMotores },
    herramientas: { title: 'Inventario de Herramientas', render: renderHerramientas },
    gastos: { title: 'Cuentas', render: renderGastos },
    nuevo_gasto: { title: 'Nuevo Gasto', backTo: 'gastos', render: renderNuevoGasto },
    cultivos: { title: 'Cultivos', render: renderCultivos },
    nuevo_cultivo: { title: 'Nuevo Cultivo', backTo: 'cultivos', render: renderNuevoCultivo },
    ganado: { title: 'Gestion de Ganado', render: renderGanado },
    potreros: { title: 'Control de Potreros', render: renderPotreros },
    personal: { title: 'Personal', render: renderListaPersonal },
    detalle_motor: { title: 'Detalle de Motor', backTo: 'motores', render: renderDetalleMotor },
    detalle_potrero: { title: 'Detalle de Potrero', backTo: 'potreros', render: renderDetallePotrero },
    detalle_animal: { title: 'Detalle de Animal', backTo: 'ganado', render: renderDetalleAnimal },
    detalle_herramienta: { title: 'Detalle de Herramienta', backTo: 'herramientas', render: renderDetalleHerramienta },
    nueva_herramienta: { 
        title: 'Nueva Herramienta', 
        backTo: (id) => (id && id !== 'null' && id !== 'undefined') ? ['detalle_herramienta', id] : 'herramientas', 
        render: renderNuevaHerramienta 
    },
    nuevo_motor: { 
        title: 'Nuevo Equipo', 
        backTo: (id) => (id && id !== 'null' && id !== 'undefined') ? ['detalle_motor', id] : 'motores', 
        render: renderNuevoMotor 
    },
    nuevo_animal: { 
        title: 'Registrar Animal', 
        backTo: (id) => (id && id !== 'null' && id !== 'undefined') ? ['detalle_animal', id] : 'ganado', 
        render: renderNuevoAnimal 
    },
    nuevo_potrero: { 
        title: 'Nuevo Potrero', 
        backTo: (id) => (id && id !== 'null' && id !== 'undefined') ? ['detalle_potrero', id] : 'potreros', 
        render: renderNuevoPotrero 
    },
    nuevo_lote:    { 
        title: 'Nuevo Lote de Cafetal', 
        backTo: (id) => (id && id !== 'null' && id !== 'undefined') ? ['detalle_lote', id] : 'dashboard', 
        render: (id) => renderNuevoLote(id) 
    },
    detalle_lote:  { title: 'Detalle de Lote', backTo: 'dashboard', render: renderDetalleLote },
    nueva_actividad: { 
        title: 'Nueva Actividad', 
        backTo: (...args) => args[0] ? ['detalle_lote', args[0]] : 'dashboard',
        highlight: 'dashboard',
        render: renderNuevaActividad 
    },
    nuevo_personal: { title: 'Nuevo Personal', backTo: 'personal', highlight: 'personal', render: renderNuevoPersonal },
    detalle_personal: { title: 'Detalle de Personal', backTo: 'personal', render: renderDetallePersonal },
    login: { title: 'Iniciar Sesión', render: renderLogin, noAuth: true },
    register: { title: 'Crear Cuenta', render: renderRegister, noAuth: true },
    perfil: { title: 'Mi Perfil', render: renderPerfil },
    equipo: { title: 'Equipo', render: renderEquipo },
    configuracion: { title: 'Configuración', render: renderConfiguracion },
    aceptar_invitacion: { title: 'Invitación', render: renderAceptarInvitacion, noAuth: true },
    recuperar: { title: 'Recuperar Contraseña', render: renderRecuperar, noAuth: true },
    restablecer: { title: 'Restablecer Contraseña', render: renderRestablecer },
    plan_ifcafe: { title: 'Manejo del Cafetal', backTo: (id) => (id && id !== 'null' ? ['detalle_lote', id] : 'dashboard'), render: renderPlanIfcafe },
    mapa_lotes: { title: 'Mapa del Cafetal', backTo: 'dashboard', render: renderMapaLotes },
    asistente: { title: 'Asistente Virtual', render: renderAsistente },
};

window.navigateTo = function(screenId, ...args) {
    const event = new CustomEvent('navigate', { detail: { screenId, args } });
    document.dispatchEvent(event);
};

function handleAuthCallback() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash.includes('access_token=')) return false;
    const params = new URLSearchParams(hash);
    const access_token = params.get('access_token');
    const refresh_token = params.get('refresh_token') || '';
    const type = params.get('type') || '';
    if (!access_token) return false;
    localStorage.setItem('supabase_session', JSON.stringify({ access_token, refresh_token, expires_in: 3600 }));

    if (type === 'recovery') {
        window.location.hash = '#restablecer';
        return true;
    }

    (async () => {
        let inviteToken = '';
        try {
            const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
                headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${access_token}` },
            });
            if (res.ok) {
                const user = await res.json();
                inviteToken = user?.user_metadata?.invite_token || '';
            }
        } catch (e) { console.error('Auth callback error:', e); }
        if (inviteToken) sessionStorage.setItem('finca_from_invite_email', '1');
        window.location.hash = inviteToken
            ? `#aceptar_invitacion?token=${encodeURIComponent(inviteToken)}`
            : '#dashboard';
        window.location.reload();
    })();
    return true;
}

document.addEventListener('DOMContentLoaded', () => {
    initGlobalM3DatePickers();
    initGlobalM3Selects();
    const isAuthCallback = handleAuthCallback();
    const titleElement = document.getElementById('current-screen-title');

    const viewCache = new Map();
    const NO_CACHE = new Set([
        'nuevo_motor','nuevo_animal','nuevo_potrero','nuevo_lote',
        'nueva_actividad','nuevo_personal','nueva_herramienta','nuevo_gasto','nuevo_cultivo','aceptar_invitacion',
        'recuperar','restablecer',
        // Detail screens: their render() only returns a spinner skeleton;
        // data is loaded via init(). Caching the spinner causes triple re-renders
        // (cached HTML → initDetalleX → IndexedDB render → REST render).
        'detalle_animal','detalle_motor','motores','detalle_potrero',
        'detalle_herramienta','detalle_lote','detalle_personal','mapa_lotes',
        // potreros: render() solo devuelve el shell del mapa; initPotreros() dibuja
        'potreros',
        'ganado',
        'gastos',
        'personal',
        'configuracion',
        'asistente'
    ]);

    window.clearScreenCache = (screenId) => {
      if (!screenId) { viewCache.clear(); return; }
      for (const key of viewCache.keys()) {
        if (key === screenId || key.startsWith(screenId + '/')) {
          viewCache.delete(key);
        }
      }
    };

    function cacheKey(screenId, args) {
        return screenId + (args.length ? '/' + args.join('/') : '');
    }

    const MOBILE_SHEET_FORMS = new Set([
        'nuevo_motor', 'nuevo_animal', 'nuevo_potrero', 'nuevo_lote',
        'nueva_actividad', 'nueva_herramienta', 'nuevo_gasto', 'nuevo_cultivo', 'nuevo_personal'
    ]);

    function getFormSheetTitle(screenId, args = []) {
        const isEdit = args.length > 0 && Boolean(args[0]) && args[0] !== 'null' && args[0] !== 'undefined';
        if (screenId === 'nuevo_motor') return isEdit ? 'Actualizar Equipo' : 'Nuevo Equipo';
        if (screenId === 'nuevo_animal') return isEdit ? 'Editar Animal' : 'Registrar Animal';
        if (screenId === 'nuevo_potrero') return isEdit ? 'Editar Potrero' : 'Nuevo Potrero';
        if (screenId === 'nuevo_lote') return isEdit ? 'Editar Lote' : 'Nuevo Lote de Cafetal';
        if (screenId === 'nueva_herramienta') return isEdit ? 'Editar Herramienta' : 'Nueva Herramienta';
        if (screenId === 'nuevo_gasto') return isEdit ? 'Editar Gasto' : 'Nuevo Gasto';
        if (screenId === 'nuevo_cultivo') return isEdit ? 'Editar Cultivo' : 'Nuevo Cultivo';
        if (screenId === 'nuevo_personal') return isEdit ? 'Editar Personal' : 'Nuevo Personal';
        if (screenId === 'nueva_actividad') return 'Nueva Actividad';
        return screens[screenId]?.title || 'Registrar';
    }

    function runFormInit(screenId, args) {
        if (screenId === 'nuevo_motor') return initNuevoMotor(...args);
        else if (screenId === 'nueva_herramienta') return initNuevaHerramienta(...args);
        else if (screenId === 'nuevo_gasto') return initNuevoGasto(...args);
        else if (screenId === 'nuevo_cultivo') return initNuevoCultivo(...args);
        else if (screenId === 'nuevo_animal') return initNuevoAnimal(...args);
        else if (screenId === 'nuevo_potrero') return initNuevoPotrero(...args);
        else if (screenId === 'nuevo_lote') return setupNuevoLoteListeners();
        else if (screenId === 'nueva_actividad') return initNuevaActividad(...args);
        else if (screenId === 'nuevo_personal') return initNuevoPersonal(...args);
    }

    function hideMobileFab(removeAfter = true) {
        const fab = document.getElementById('mobile-screen-fab');
        if (!fab) return;
        fab.classList.remove('is-visible');
        if (removeAfter) {
            clearTimeout(fab._hideTimer);
            fab._hideTimer = setTimeout(() => {
                if (!fab.classList.contains('is-visible')) {
                    fab.remove();
                }
            }, 220);
        }
    }

    function closeMobileFormSheet() {
        const scrim = document.getElementById('mobile-form-sheet-scrim');
        const sheet = document.getElementById('mobile-form-sheet');
        if (!sheet) return;
        if (typeof sheet._formCleanup === 'function') {
            try { sheet._formCleanup(); } catch (e) { console.warn('Form sheet cleanup error:', e); }
            sheet._formCleanup = null;
        }
        sheet.classList.remove('open');
        if (scrim) scrim.classList.remove('open');
        const fab = document.getElementById('mobile-screen-fab');
        if (fab) {
            clearTimeout(fab._hideTimer);
            requestAnimationFrame(() => fab.classList.add('is-visible'));
        }
        const restoreInvite = sheet.dataset.restoreInvite === '1';
        if (restoreInvite) {
            const inviteEl = document.getElementById('invite-inline-container');
            const membersList = document.getElementById('members-list');
            if (inviteEl && membersList && membersList.parentElement) {
                inviteEl.innerHTML = '';
                membersList.after(inviteEl);
            }
            delete sheet.dataset.restoreInvite;
        }
        setTimeout(() => {
            if (!sheet.classList.contains('open')) {
                sheet.style.display = 'none';
                if (scrim) scrim.style.display = 'none';
                const body = document.getElementById('mobile-form-sheet-body');
                if (body) body.innerHTML = '';
                const footer = document.getElementById('mobile-form-sheet-footer');
                if (footer) {
                    footer.innerHTML = '';
                    footer.style.display = 'none';
                }
            }
        }, 260);
    }

    window.closeMobileFormSheet = closeMobileFormSheet;
    window.isMobileFormSheetOpen = () => Boolean(document.getElementById('mobile-form-sheet')?.classList.contains('open'));

    async function openMobileFormSheet(titleText, onMount) {
        let scrim = document.getElementById('mobile-form-sheet-scrim');
        let sheet = document.getElementById('mobile-form-sheet');
        if (!scrim) {
            scrim = document.createElement('div');
            scrim.id = 'mobile-form-sheet-scrim';
            scrim.className = 'm3-sub-action-sheet-scrim';
            scrim.onclick = closeMobileFormSheet;
            document.body.appendChild(scrim);
        }
        if (!sheet) {
            sheet = document.createElement('div');
            sheet.id = 'mobile-form-sheet';
            sheet.setAttribute('role', 'dialog');
            sheet.setAttribute('aria-modal', 'true');
            document.body.appendChild(sheet);
        }
        if (typeof sheet._formCleanup === 'function') {
            try { sheet._formCleanup(); } catch (e) { console.warn('Form sheet cleanup error:', e); }
            sheet._formCleanup = null;
        }
        scrim.style.zIndex = '100004';
        sheet.style.zIndex = '100005';
        sheet.className = 'm3-sub-action-sheet m3-mobile-form-sheet expanded';
        sheet.scrollTop = 0;
        sheet.innerHTML = `
            <div class="m3-mobile-form-sheet-header">
                <div class="m3-action-sheet-handle-box" id="mobile-form-sheet-handle">
                    <div class="m3-action-sheet-handle"></div>
                </div>
                <div class="m3-mobile-form-sheet-title-row">
                    <h3 class="m3-mobile-form-sheet-title">${titleText}</h3>
                    <button type="button" class="m3-action-sheet-close-btn" id="mobile-form-sheet-close" aria-label="Cerrar">
                        <span class="material-icons">close</span>
                    </button>
                </div>
            </div>
            <div class="m3-mobile-form-sheet-body" id="mobile-form-sheet-body">
                ${getFormSkeletonHtml()}
            </div>
            <div class="m3-mobile-form-sheet-footer" id="mobile-form-sheet-footer" style="display: none;"></div>
        `;
        sheet.querySelector('#mobile-form-sheet-close')?.addEventListener('click', closeMobileFormSheet);
        hideMobileFab(false);
        scrim.style.display = 'block';
        sheet.style.display = 'flex';
        requestAnimationFrame(() => {
            scrim.classList.add('open');
            sheet.classList.add('open');
        });
        const bodyEl = document.getElementById('mobile-form-sheet-body');
        const footerEl = document.getElementById('mobile-form-sheet-footer');
        if (bodyEl && typeof onMount === 'function') {
            await onMount(bodyEl, sheet);
            const actionsEl = bodyEl.querySelector('.da-form-actions, .m3-form-actions')
                || bodyEl.querySelector('#invite-submit')?.parentElement;
            if (actionsEl && footerEl) {
                const parentForm = actionsEl.closest('form');
                if (parentForm) {
                    if (!parentForm.id) parentForm.id = 'mobile-sheet-active-form';
                    actionsEl.querySelectorAll('button[type="submit"], button:not([type])').forEach(btn => {
                        if (!btn.getAttribute('form')) btn.setAttribute('form', parentForm.id);
                    });
                }
                actionsEl.querySelectorAll('.da-action-btn.secondary, .btn-m3-text, #invite-cancel-inline').forEach(btn => {
                    if (btn.id === 'invite-cancel-inline' || /cancelar|volver/i.test(btn.textContent || '')) {
                        btn.removeAttribute('onclick');
                        btn.addEventListener('click', (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            closeMobileFormSheet();
                        });
                    }
                });
                footerEl.innerHTML = '';
                footerEl.appendChild(actionsEl);
                footerEl.style.display = 'block';
            }
        }
    }

    async function openFormInMobileSheet(screenId, args = []) {
        const targetCfg = screens[screenId];
        if (!targetCfg || typeof targetCfg.render !== 'function') return;
        await openMobileFormSheet(getFormSheetTitle(screenId, args), async (bodyEl, sheetEl) => {
            const prevCleanup = window.__screenCleanup;
            window.__screenCleanup = null;
            try {
                bodyEl.innerHTML = await targetCfg.render(...args);
                await runFormInit(screenId, args);
                sheetEl._formCleanup = window.__screenCleanup;
            } finally {
                window.__screenCleanup = prevCleanup;
            }
        });
    }

    async function renderAndInit(screenId, args, html) {
        if (window.__screenCleanup) {
            try { window.__screenCleanup(); } catch(e) { console.warn('Cleanup error:', e); }
            window.__screenCleanup = null;
        }
        const wasSkeleton = Boolean(container.querySelector('.m3-skel-root'));
        container.innerHTML = html;
        if (wasSkeleton) {
            container.classList.remove('m3-screen-enter');
            void container.offsetWidth;
            container.classList.add('m3-screen-enter');
            const clearEnter = () => container.classList.remove('m3-screen-enter');
            container.addEventListener('animationend', clearEnter, { once: true });
            setTimeout(clearEnter, 260);
        }
        document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
        
        const screenCfg = screens[screenId];
        const highlightId = screenCfg?.highlight || (typeof screenCfg?.backTo === 'string' ? screenCfg.backTo : screenId);
        
        const activeLink = document.querySelector(`.nav-link[data-screen="${highlightId}"]`);
        if (activeLink) activeLink.classList.add('active');

        if (screenId === 'detalle_motor') {
            const { initDetalleMotor } = await import('./screens/detalle_motor.js');
            initDetalleMotor(...args);
        }
        runFormInit(screenId, args);
        if (screenId === 'motores')      initMotores();
        if (screenId === 'herramientas') initHerramientas();
        if (screenId === 'gastos') initGastos();
        if (screenId === 'cultivos') initCultivos();
        if (screenId === 'ganado')       initGanado();
        if (screenId === 'personal')     initListaPersonal();
        if (screenId === 'detalle_animal') initDetalleAnimal(...args);
        if (screenId === 'potreros')     initPotreros();
        if (screenId === 'detalle_potrero') initDetallePotrero(...args);
        if (screenId === 'detalle_herramienta') {
            const { initDetalleHerramienta } = await import('./screens/detalle_herramienta.js');
            initDetalleHerramienta(...args);
        }
        if (screenId === 'detalle_lote') initDetalleLote(...args);
        if (screenId === 'dashboard') initDashboard();
        if (screenId === 'detalle_personal') initDetallePersonal(...args);
        if (screenId === 'plan_ifcafe') initPlanIfcafe();
        if (screenId === 'mapa_lotes') initMapaLotes();
        if (screenId === 'login')    initLogin();
        if (screenId === 'register') initRegister();
        if (screenId === 'perfil') initPerfil();
        if (screenId === 'equipo') initEquipo();
        if (screenId === 'configuracion') initConfiguracion();
        if (screenId === 'recuperar') initRecuperar();
        if (screenId === 'restablecer') initRestablecer();
        if (screenId === 'asistente') initAsistente();
        promoteSplitCtrlToTopbar(screenId);
        const topBar = document.querySelector('.top-bar');
        if (topBar) {
            const h = topBar.getBoundingClientRect().height;
            document.documentElement.style.setProperty('--top-bar-height', `${Math.round(h)}px`);
        }
    }

    const DETAIL_SCREENS = new Set(['detalle_motor','detalle_animal','detalle_potrero','detalle_herramienta','detalle_lote','detalle_personal']);
    const FORM_SCREENS = new Set(['nuevo_motor','nuevo_animal','nuevo_potrero','nuevo_lote','nueva_actividad','nueva_herramienta','nuevo_gasto','nuevo_cultivo']);

    function promoteSplitCtrlToTopbar(screenId) {
        const isMobile = window.matchMedia('(max-width: 768px)').matches;
        const topbarActions = document.getElementById('topbar-actions');
        const prevFab = document.getElementById('mobile-screen-fab');
        const hadPrevFab = Boolean(prevFab);
        if (prevFab) prevFab.remove();
        if (!topbarActions) return;

        const currentScreenId = screenId || (typeof getHashParts === 'function' ? getHashParts()[0] : '') || 'dashboard';
        const screenCfg = screens[currentScreenId];

        if (screenCfg?.backTo || FORM_SCREENS.has(currentScreenId) || DETAIL_SCREENS.has(currentScreenId)) {
            topbarActions.innerHTML = '';
            return;
        }

        if (isMobile) {
            const inPageCtrl = document.querySelector('.main-content .preview-container .ganado-split-ctrl, #app-content .ganado-split-ctrl, .main-content .m3-card-filled .ganado-split-ctrl');
            if (inPageCtrl && !topbarActions.contains(inPageCtrl)) {
                topbarActions.innerHTML = '';
                inPageCtrl.classList.add('expanded');
                topbarActions.appendChild(inPageCtrl);
                const parent = inPageCtrl.parentElement;
                if (parent && (parent.classList.contains('equipo-top-search-container') || parent.classList.contains('ganado-top-actions-container') || parent.classList.contains('motores-top-actions-container'))) {
                    parent.style.display = 'none';
                }
            }
            const ctrl = inPageCtrl || topbarActions.querySelector('.ganado-split-ctrl');
            if (ctrl && currentScreenId !== 'gastos') {
                const primaryAction = ctrl.querySelector('.ganado-split-menu .ganado-split-item') || ctrl.querySelector('.ganado-split-ctrl-reg[onclick]');
                if (primaryAction) {
                    const fab = document.createElement('button');
                    fab.type = 'button';
                    fab.id = 'mobile-screen-fab';
                    fab.className = 'm3-fab m3-mobile-fab';
                    fab.setAttribute('aria-label', primaryAction.getAttribute('title') || primaryAction.textContent.trim() || 'Agregar');
                    fab.innerHTML = '<span class="material-icons">add</span>';
                    fab.onclick = (e) => {
                        e.stopPropagation();
                        const onclickCode = primaryAction.getAttribute('onclick') || '';
                        const navMatch = onclickCode.match(/navigateTo\(([^)]+)\)/);
                        if (navMatch) {
                            const parsedArgs = Array.from(navMatch[1].matchAll(/['"]([^'"]*)['"]/g)).map(m => m[1]);
                            const targetId = parsedArgs[0];
                            const targetArgs = parsedArgs.slice(1);
                            const targetCfg = screens[targetId];
                            if (targetCfg && typeof targetCfg.render === 'function') {
                                openFormInMobileSheet(targetId, targetArgs);
                                return;
                            }
                        }
                        if (onclickCode.includes('toggleInviteInline')) {
                            window.toggleInviteInline?.();
                            return;
                        }
                        primaryAction.click();
                    };
                    document.body.appendChild(fab);
                    if (hadPrevFab) {
                        setTimeout(() => fab.classList.add('is-visible'), 120);
                    } else {
                        requestAnimationFrame(() => requestAnimationFrame(() => fab.classList.add('is-visible')));
                    }
                }
            }
        }
    }

    const navHistoryStack = [];
    let isNavigatingBack = false;

    window.navigateBack = function() {
        if (navHistoryStack.length > 1) {
            navHistoryStack.pop(); // Remove current screen
            const prev = navHistoryStack.pop(); // Pop previous to re-navigate
            isNavigatingBack = true;
            window.navigateTo(prev.screenId, ...(prev.args || []));
            return;
        }
        const hashParts = getHashParts();
        const currentScreenId = hashParts[0] || 'dashboard';
        const currentArgs = hashParts.slice(1);
        const screenCfg = screens[currentScreenId];
        if (screenCfg && screenCfg.backTo) {
            const backTarget = typeof screenCfg.backTo === 'function' ? screenCfg.backTo(...currentArgs) : screenCfg.backTo;
            const targetArr = Array.isArray(backTarget) ? backTarget : [backTarget];
            window.navigateTo(...targetArr);
        } else {
            window.navigateTo('dashboard');
        }
    };

    async function navigate(screenId, ...args) {
        const pushToNavHistory = !isNavigatingBack;
        isNavigatingBack = false;
        if (DETAIL_SCREENS.has(screenId) && (!args || args.length === 0 || !args[0])) {
            const screenCfg = screens[screenId];
            if (screenCfg && screenCfg.backTo) {
                const backTarget = typeof screenCfg.backTo === 'function' ? screenCfg.backTo(...args) : screenCfg.backTo;
                return navigate(...(Array.isArray(backTarget) ? backTarget : [backTarget]));
            }
            return navigate('dashboard');
        }
        if (FORM_SCREENS.has(screenId) && args.length > 0 && !args[0]) {
            const screenCfg = screens[screenId];
            if (screenCfg && screenCfg.backTo) {
                const backTarget = typeof screenCfg.backTo === 'function' ? screenCfg.backTo(...args) : screenCfg.backTo;
                return navigate(...(Array.isArray(backTarget) ? backTarget : [backTarget]));
            }
            return navigate('dashboard');
        }

        const screen = screens[screenId] || screens.dashboard;

        if (screen.noAuth && isAuthenticated()) {
            if (screenId === 'register' && args.length > 0 && args[0]) {
                // Allow authenticated users with invite token
            } else if (screenId === 'aceptar_invitacion' && args.length > 0 && args[0]) {
                // Allow authenticated users with invite token
            } else {
                return navigate('dashboard');
            }
        }

        if (!screen.noAuth && !isAuthenticated()) {
            await tryRefreshSession();
            if (!isAuthenticated()) return navigate('login');
        }

        const isMobile = window.innerWidth <= 1024 || window.matchMedia?.('(pointer: coarse)')?.matches;
        if (isMobile && MOBILE_SHEET_FORMS.has(screenId) && container && container.children.length > 0) {
            await openFormInMobileSheet(screenId, args);
            return;
        }

        if (pushToNavHistory) {
            const last = navHistoryStack[navHistoryStack.length - 1];
            if (!last || last.screenId !== screenId || JSON.stringify(last.args) !== JSON.stringify(args)) {
                navHistoryStack.push({ screenId, args });
            }
        }

        document.body.classList.toggle('screen-auth', !!screen.noAuth);
        document.body.classList.toggle('has-back-nav', !!screen.backTo);

        if (!screen.noAuth && window._currentEmpresaId) {
            updateSidebarEmpresaName();
            if (!_empresaList.length) initEmpresaSelector();
        }

        // Clear topbar actions, mobile FAB, and mobile form sheet on any screen transition
        closeMobileFormSheet();
        hideMobileFab(true);
        const topbarActionsEl = document.getElementById('topbar-actions');
        if (topbarActionsEl) topbarActionsEl.innerHTML = '';
        if (titleElement) titleElement.style.display = '';

        if (screen.backTo) {
            const backTarget = typeof screen.backTo === 'function' ? screen.backTo(...args) : screen.backTo;
            const onClickFallback = Array.isArray(backTarget) 
                ? backTarget.map(s => `'${s}'`).join(', ')
                : `'${backTarget}'`;

            let isEdit = args.length > 0 && args[0];
            let title = isEdit ? 'Editar Animal' : 'Registrar Animal';
            let subtitle = isEdit ? 'Actualizando registro' : 'Nuevo registro de inventario';
            let iconInnerHtml = '';

            if (screenId === 'nuevo_animal') {
                iconInnerHtml = `<img src="/vaca.png" alt="Ganado" style="width: 20px; height: 20px; filter: grayscale(1) opacity(0.85); pointer-events: none;">`;
            } else if (screenId === 'nuevo_lote') {
                title = isEdit ? 'Editar Lote' : 'Nuevo Lote de Cafetal';
                subtitle = isEdit ? 'Actualiza información' : 'Registro de cultivo';
                iconInnerHtml = `<span class="material-icons" style="font-size: 20px; color: #2d3e2c; pointer-events: none;">landscape</span>`;
            } else if (screenId === 'nuevo_motor') {
                title = isEdit ? 'Actualizar Equipo' : 'Nuevo Equipo';
                subtitle = 'Registro de motor';
                iconInnerHtml = `<span class="material-icons" style="font-size: 20px; color: #2d3e2c; pointer-events: none;">precision_manufacturing</span>`;
            } else if (screenId === 'nueva_herramienta') {
                title = isEdit ? 'Editar Herramienta' : 'Nueva Herramienta';
                subtitle = 'Registro de herramienta';
                iconInnerHtml = `<span class="material-icons" style="font-size: 20px; color: #2d3e2c; pointer-events: none;">build</span>`;
            } else if (screenId === 'nuevo_potrero') {
                title = isEdit ? 'Editar Potrero' : 'Nuevo Potrero';
                subtitle = 'Registro de potrero';
                iconInnerHtml = `<span class="material-icons" style="font-size: 20px; color: #2d3e2c; pointer-events: none;">landscape</span>`;
            } else if (screenId === 'nuevo_gasto') {
                title = isEdit ? 'Editar Gasto' : 'Nuevo Gasto';
                subtitle = 'Registro financiero';
                iconInnerHtml = `<span class="material-icons" style="font-size: 20px; color: #2d3e2c; pointer-events: none;">payments</span>`;
            } else if (screenId === 'nuevo_cultivo') {
                title = isEdit ? 'Editar Cultivo' : 'Nuevo Cultivo';
                subtitle = 'Registro de cultivo';
                iconInnerHtml = `<span class="material-icons" style="font-size: 20px; color: #2d3e2c; pointer-events: none;">agriculture</span>`;
            } else if (screenId === 'nuevo_personal') {
                title = isEdit ? 'Editar Personal' : 'Nuevo Personal';
                subtitle = 'Registro de trabajador';
                iconInnerHtml = `<span class="material-icons" style="font-size: 20px; color: #2d3e2c; pointer-events: none;">groups</span>`;
            } else {
                title = screen.title;
                subtitle = '';
            }

            if (screenId === 'detalle_animal' && args[0]) {
                title = 'Detalle de Animal';
                subtitle = '';
                db.ganado.get(args[0]).then(a => {
                    if (a && a.nombre) {
                        const t = document.querySelector('#current-screen-title .topbar-title-text');
                        if (t) t.textContent = a.nombre;
                    }
                }).catch(() => {});
            }

            const backButtonHtml = iconInnerHtml ? `
                <button type="button" class="topbar-back-btn topbar-avatar-icon topbar-avatar-btn" onclick="window.navigateTo(${onClickFallback})" aria-label="Volver atrás" title="Volver atrás">
                    ${iconInnerHtml}
                </button>
            ` : `
                <button type="button" class="topbar-back-btn" onclick="window.navigateTo(${onClickFallback})" aria-label="Volver atrás" title="Volver atrás">
                    <span class="material-icons">arrow_back</span>
                </button>
            `;

            titleElement.innerHTML = `
                <div class="topbar-title-row" style="display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; flex: 1;">
                    ${backButtonHtml}
                    <div style="display: flex; flex-direction: column; min-width: 0; justify-content: center; flex: 1; overflow: hidden;">
                        <span class="topbar-title-text" style="font-size: 16.5px; font-weight: 800; color: #1e3e2b; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${title}</span>
                        ${subtitle ? `<span class="topbar-subtitle-text" style="font-size: 11.5px; color: #556b53; font-weight: 600; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${subtitle}</span>` : ''}
                    </div>
                </div>
            `;
        } else {
            titleElement.innerHTML = `<span class="topbar-title-text">${screen.title}</span>`;
        }

        const key = cacheKey(screenId, args);
        const useCache = !NO_CACHE.has(screenId);

        if (useCache && viewCache.has(key)) {
            const cachedHtml = viewCache.get(key);
            await renderAndInit(screenId, args, cachedHtml);
            screen.render(...args).then(freshHtml => {
                viewCache.set(key, freshHtml);
                const currentParts = getHashParts();
                // Only re-render if the user is still on this screen AND the HTML actually changed
                if (currentParts[0] === screenId && freshHtml !== cachedHtml) {
                    renderAndInit(screenId, args, freshHtml);
                }
            }).catch(() => {});
        } else {
            try {
                document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
                const screenCfg = screens[screenId];
                const highlightId = screenCfg?.highlight || (typeof screenCfg?.backTo === 'string' ? screenCfg.backTo : screenId);
                const activeLink = document.querySelector(`.nav-link[data-screen="${highlightId}"]`);
                if (activeLink) activeLink.classList.add('active');

                // Show Material 3 Skeleton Loader while screen renders
                container.classList.remove('m3-screen-enter');
                container.innerHTML = getScreenSkeletonHtml(screenId);

                const html = await screen.render(...args);
                if (useCache) viewCache.set(key, html);
                await renderAndInit(screenId, args, html);
            } catch (error) {
                console.error(error);
                container.innerHTML = `<div style="padding: 24px; color: red;">Error: ${error.message}</div>`;
            }
        }
        
        let newHash = screenId;
        if (args && args.length > 0) {
            newHash += '/' + args.map(a => encodeURIComponent(String(a))).join('/');
        }
        const href = window.location.href;
        const hashIdx = href.indexOf('#');
        const currentRawHash = hashIdx >= 0 ? href.slice(hashIdx + 1) : '';
        if (currentRawHash !== newHash) {
            window.location.hash = newHash;
        }
    }

    function getHashParts() {
        const href = window.location.href;
        const idx = href.indexOf('#');
        const raw = idx >= 0 ? href.slice(idx + 1) : '';
        const qIdx = raw.indexOf('?');
        if (qIdx >= 0) {
            const screenId = raw.slice(0, qIdx);
            const params = new URLSearchParams(raw.slice(qIdx));
            const token = params.get('token') || '';
            return [screenId, token];
        }
        return raw.split('/').map(decodeURIComponent);
    }

    window.addEventListener('hashchange', () => {
        if (typeof window.__closeConfigOverlayIfOpen === 'function' && window.__closeConfigOverlayIfOpen()) {
            if (window.location.hash !== '#configuracion') {
                window.history.pushState(null, '', '#configuracion');
            }
            return;
        }
        const hashParams = getHashParts();
        const screenId = hashParams[0];
        const args = hashParams.slice(1);
        if (screenId && screens[screenId]) {
            navigate(screenId, ...args);
        }
    });

    document.addEventListener('navigate', (e) => {
        navigate(e.detail.screenId, ...(e.detail.args || []));
    });

    document.addEventListener('click', (e) => {
        const premiumCard = e.target.closest('.motor-card-premium[data-id]');
        if (premiumCard) {
            if (premiumCard.closest('.screen-motores')) {
                navigate('detalle_motor', premiumCard.dataset.id);
            } else if (premiumCard.closest('.screen-ganado')) {
                navigate('detalle_animal', premiumCard.dataset.id);
            }
        }

        const motorCard = e.target.closest('.motor-card[data-id]');
        if (motorCard) {
            navigate('detalle_motor', motorCard.dataset.id);
        }

        const potreroCard = e.target.closest('.potrero-card[data-id]');
        if (potreroCard) {
            navigate('detalle_potrero', potreroCard.dataset.id);
        }

        const animalCard = e.target.closest('.animal-card[data-id]');
        if (animalCard) {
            navigate('detalle_animal', animalCard.dataset.id);
        }

        const toolCard = e.target.closest('.tool-card[data-id]');
        if (toolCard) {
            navigate('detalle_herramienta', toolCard.dataset.id);
        }

        if (e.target.closest('#btn-add-motor')) {
            navigate('nuevo_motor');
        }
        if (e.target.closest('#btn-add-animal')) {
            navigate('nuevo_animal');
        }
    });

    if (!isAuthCallback) {
        const hashParams = getHashParts();
        const initialScreen = hashParams[0] || 'dashboard';
        const initArgs = hashParams.slice(1).filter(s => s !== '');
        const isMobile = window.innerWidth <= 768 || window.matchMedia?.('(pointer: coarse)')?.matches;
        if (isMobile && initialScreen === 'detalle_animal' && initArgs[0]) {
            navigate('ganado');
            setTimeout(() => window.__openNotifTarget?.(`#detalle_animal/${initArgs[0]}`), 250);
        } else {
            navigate(initialScreen, ...initArgs);
        }
    }

    const menuToggle = document.getElementById('menu-toggle');
    const sidebarClose = document.getElementById('sidebar-close');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    const sidebarCollapse = document.getElementById('sidebar-collapse');
    
    if (localStorage.getItem('sidebar-collapsed') === 'true') {
        sidebar.classList.add('collapsed');
    }

    function toggleSidebar() {
        const isOpen = sidebar.classList.toggle('open');
        if (overlay) overlay.classList.toggle('active', isOpen);
        if (isOpen && window.innerWidth <= 1024) {
            sidebar.classList.remove('collapsed');
        }
    }

    function closeSidebar() {
        sidebar.classList.remove('open');
        if (overlay) overlay.classList.remove('active');
    }

    document.getElementById('sidebar-logout')?.addEventListener('click', async () => {
        const { logout } = await import('./auth.js');
        await logout();
        window.location.reload();
    });

    if (sidebarCollapse) {
        sidebarCollapse.addEventListener('click', () => {
            const isCollapsed = sidebar.classList.toggle('collapsed');
            localStorage.setItem('sidebar-collapsed', isCollapsed);
        });
    }

    if (menuToggle) {
        menuToggle.addEventListener('click', () => {
            toggleSidebar();
        });
    }

    if (sidebarClose) {
        sidebarClose.addEventListener('click', () => {
            closeSidebar();
        });
    }

    if (overlay) {
        overlay.addEventListener('click', () => {
            closeSidebar();
        });
    }

    document.querySelectorAll('.nav-link').forEach(link => {
        let lastClick = 0;
        link.addEventListener('click', (e) => {
            const screenId = link.getAttribute('data-screen');
            const now = Date.now();
            
            if (now - lastClick < 350) {
                window.location.reload();
                return;
            }
            lastClick = now;

            if (screenId) {
                e.preventDefault();
                navigate(screenId);

                if (window.innerWidth <= 1024) {
                    closeSidebar();
                }
            }
        });
    });

    const mainContent = document.querySelector('.main-content');
    let touchStartY = 0;
    let pullThresholdReached = false;
    
    if (mainContent && !document.querySelector('.ptr-indicator')) {
        const indicator = document.createElement('div');
        indicator.className = 'ptr-indicator';
        indicator.innerHTML = '<div class="spinner"></div>';
        mainContent.appendChild(indicator);
    }

    if (mainContent) {
        const indicator = document.querySelector('.ptr-indicator');

        mainContent.addEventListener('touchstart', (e) => {
            if (mainContent.scrollTop <= 0) {
                touchStartY = e.touches[0].pageY;
                pullThresholdReached = false;
            } else {
                touchStartY = 0;
            }
        }, { passive: true });

        mainContent.addEventListener('touchmove', (e) => {
            if (touchStartY > 0) {
                const touchMoveY = e.touches[0].pageY;
                const delta = touchMoveY - touchStartY;
                if (delta > 280) {
                    pullThresholdReached = true;
                    if (indicator) indicator.classList.add('active');
                } else if (delta < 250) {
                    pullThresholdReached = false;
                    if (indicator) indicator.classList.remove('active');
                }
            }
        }, { passive: true });

        mainContent.addEventListener('touchend', () => {
            if (pullThresholdReached) {
                setTimeout(() => window.location.reload(), 200);
            } else {
              if (indicator) indicator.classList.remove('active');
            }
            touchStartY = 0;
            pullThresholdReached = false;
        });
    }

    let deferredPrompt;
    const installBtn = document.getElementById('pwa-install');

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        if (installBtn) {
            installBtn.style.display = 'flex';
        }
    });

    if (installBtn) {
        installBtn.addEventListener('click', async () => {
            if (!deferredPrompt) return;
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') {
                installBtn.style.display = 'none';
            }
            deferredPrompt = null;
        });
    }

    window.addEventListener('appinstalled', () => {
        if (installBtn) installBtn.style.display = 'none';
    });

    window.addEventListener('unhandledrejection', (event) => {
        console.error('[ERROR] Promesa rechazada sin manejar:', event.reason);
    });
});
