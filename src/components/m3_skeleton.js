// Material 3 Expressive Skeleton Loaders
// https://m3.material.io/styles/motion/transitions/transition-patterns

export function getFormSkeletonHtml() {
  return `
    <div class="m3-skel-root m3-skel-form" aria-busy="true" aria-label="Cargando formulario">
      <div class="m3-skel-card">
        <div class="m3-skel-block m3-skel-title" style="width:42%;margin-bottom:18px;"></div>
        <div class="m3-skel-block m3-skel-field"></div>
        <div class="m3-skel-block m3-skel-field"></div>
        <div class="m3-skel-row" style="gap:12px;">
          <div class="m3-skel-block m3-skel-field" style="flex:1;margin-bottom:0;"></div>
          <div class="m3-skel-block m3-skel-field" style="flex:1;margin-bottom:0;"></div>
        </div>
      </div>
      <div class="m3-skel-row" style="gap:12px;margin-top:16px;">
        <div class="m3-skel-block m3-skel-btn" style="flex:1;"></div>
        <div class="m3-skel-block m3-skel-btn" style="flex:1;"></div>
      </div>
    </div>
  `;
}

function getMapSkeletonHtml() {
  return `
    <div class="m3-skel-root m3-skel-map-wrap" aria-busy="true" aria-label="Cargando mapa">
      <div class="m3-skel-block m3-skel-map-canvas">
        <div class="m3-skel-map-pill m3-skel-map-pill-top"></div>
        <div class="m3-skel-map-chip" style="top:22%;left:54%;width:140px;"></div>
        <div class="m3-skel-map-chip" style="top:44%;left:34%;width:155px;"></div>
        <div class="m3-skel-map-chip" style="top:60%;left:20%;width:130px;"></div>
        <div class="m3-skel-map-chip" style="top:64%;left:56%;width:125px;"></div>
        <div class="m3-skel-map-fab"></div>
      </div>
    </div>
  `;
}

function getInventorySkeletonHtml() {
  const row = `
    <div class="m3-skel-item-card">
      <div class="m3-skel-block m3-skel-thumb"></div>
      <div class="m3-skel-col" style="flex:1;gap:8px;">
        <div class="m3-skel-block m3-skel-line" style="width:52%;"></div>
        <div class="m3-skel-block m3-skel-line-sm" style="width:36%;"></div>
      </div>
      <div class="m3-skel-block m3-skel-badge"></div>
    </div>
  `;
  return `
    <div class="m3-skel-root" aria-busy="true" aria-label="Cargando contenido">
      <div class="m3-skel-carousel">
        <div class="m3-skel-block m3-skel-kpi"></div>
        <div class="m3-skel-block m3-skel-kpi"></div>
        <div class="m3-skel-block m3-skel-kpi"></div>
        <div class="m3-skel-block m3-skel-kpi"></div>
      </div>
      <div class="m3-skel-list">
        ${row}${row}${row}${row}
      </div>
    </div>
  `;
}

function getFinanceSkeletonHtml() {
  const row = `
    <div class="m3-skel-item-card">
      <div class="m3-skel-block m3-skel-avatar"></div>
      <div class="m3-skel-col" style="flex:1;gap:8px;">
        <div class="m3-skel-block m3-skel-line" style="width:58%;"></div>
        <div class="m3-skel-block m3-skel-line-sm" style="width:32%;"></div>
      </div>
      <div class="m3-skel-block m3-skel-badge" style="width:76px;"></div>
    </div>
  `;
  return `
    <div class="m3-skel-root" aria-busy="true" aria-label="Cargando cuentas">
      <div class="m3-skel-pills">
        <div class="m3-skel-block m3-skel-pill" style="width:92px;"></div>
        <div class="m3-skel-block m3-skel-pill" style="width:110px;"></div>
        <div class="m3-skel-block m3-skel-pill" style="width:96px;"></div>
      </div>
      <div class="m3-skel-block m3-skel-hero"></div>
      <div class="m3-skel-list">
        ${row}${row}${row}
      </div>
    </div>
  `;
}

function getPeopleSkeletonHtml() {
  const row = `
    <div class="m3-skel-item-card">
      <div class="m3-skel-block m3-skel-avatar"></div>
      <div class="m3-skel-col" style="flex:1;gap:8px;">
        <div class="m3-skel-block m3-skel-line" style="width:48%;"></div>
        <div class="m3-skel-block m3-skel-line-sm" style="width:64%;"></div>
      </div>
      <div class="m3-skel-block m3-skel-badge" style="width:72px;"></div>
    </div>
  `;
  return `
    <div class="m3-skel-root" aria-busy="true" aria-label="Cargando equipo">
      <div class="m3-skel-list">
        ${row}${row}${row}${row}${row}
      </div>
    </div>
  `;
}

function getDetailSkeletonHtml() {
  return `
    <div class="m3-skel-root" aria-busy="true" aria-label="Cargando detalle">
      <div class="m3-skel-block m3-skel-hero" style="height:176px;"></div>
      <div class="m3-skel-carousel">
        <div class="m3-skel-block m3-skel-kpi" style="height:84px;"></div>
        <div class="m3-skel-block m3-skel-kpi" style="height:84px;"></div>
        <div class="m3-skel-block m3-skel-kpi" style="height:84px;"></div>
      </div>
      <div class="m3-skel-card">
        <div class="m3-skel-block m3-skel-title" style="width:38%;margin-bottom:14px;"></div>
        <div class="m3-skel-block m3-skel-line" style="width:92%;margin-bottom:10px;"></div>
        <div class="m3-skel-block m3-skel-line" style="width:76%;margin-bottom:10px;"></div>
        <div class="m3-skel-block m3-skel-line" style="width:60%;"></div>
      </div>
    </div>
  `;
}

function getAuthSkeletonHtml() {
  return `
    <div class="m3-skel-root m3-skel-auth" aria-busy="true" aria-label="Cargando">
      <div class="m3-skel-card" style="max-width:400px;width:100%;padding:32px 24px;">
        <div class="m3-skel-block m3-skel-avatar" style="width:56px;height:56px;margin:0 auto 18px;"></div>
        <div class="m3-skel-block m3-skel-title" style="width:55%;margin:0 auto 22px;"></div>
        <div class="m3-skel-block m3-skel-field"></div>
        <div class="m3-skel-block m3-skel-field"></div>
        <div class="m3-skel-block m3-skel-btn" style="width:100%;margin-top:8px;"></div>
      </div>
    </div>
  `;
}

export function getScreenSkeletonHtml(screenId) {
  const id = String(screenId || 'dashboard');
  if (id === 'dashboard' || id === 'potreros' || id === 'mapa_lotes') {
    return getMapSkeletonHtml();
  }
  if (id === 'gastos') {
    return getFinanceSkeletonHtml();
  }
  if (id === 'personal' || id === 'equipo') {
    return getPeopleSkeletonHtml();
  }
  if (id.startsWith('detalle_') || id === 'plan_ifcafe' || id === 'configuracion' || id === 'perfil') {
    return getDetailSkeletonHtml();
  }
  if (id.startsWith('nuevo_') || id.startsWith('nueva_')) {
    return getFormSkeletonHtml();
  }
  if (id === 'login' || id === 'register' || id === 'recuperar' || id === 'restablecer' || id === 'aceptar_invitacion') {
    return getAuthSkeletonHtml();
  }
  return getInventorySkeletonHtml();
}
