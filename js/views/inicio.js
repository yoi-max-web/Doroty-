import { appState, getBadgeClassForDesempeno, getBadgeClassForEstado } from '../state.js';
import { escapeHtml } from '../ui.js';

export function renderInicioView(container, { navigateTo }) {
  const rol = appState.teacher.rol;
  const isTitular = rol === 'titular';

  const bannerTitle = isTitular
    ? 'Bienvenido, <span class="brand-report">titular</span>'
    : 'Bienvenido, <span class="brand-edu">docente de asignatura</span>';

  const bannerDesc = isTitular
    ? 'Consulta la información académica recibida y elabora los boletines descriptivos de tus estudiantes.'
    : 'Envía información académica organizada por estudiante y asignatura directamente al titular correspondiente.';

  const targetRoute = isTitular ? 'informacion-recibida' : 'enviar-datos';

  const totalRegistros = appState.records.length;
  const pendientes = appState.records.filter(
    (r) => r.estado === 'Pendiente de Revisión'
  ).length;
  const estudiantesConDatos = new Set(appState.records.map((r) => r.estudianteId)).size;
  const recientes = appState.records.slice(0, 5);

  const quickCardsHtml = isTitular
    ? `
      <article class="ed-card ed-card--interactive quick-card" data-jump="informacion-recibida" tabindex="0" role="button">
        <div class="quick-card__top">
          <div class="quick-card__icon quick-card__icon--purple" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
              <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
            </svg>
          </div>
          <span class="quick-card__stat tabular-nums">${pendientes}</span>
        </div>
        <div>
          <h2 class="quick-card__title">Información Recibida</h2>
          <p class="quick-card__desc">Registros pendientes por revisar enviados por los docentes de asignatura.</p>
        </div>
        <span class="quick-card__link">
          Revisar bandeja
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
        </span>
      </article>

      <article class="ed-card ed-card--interactive quick-card" data-jump="boletines" tabindex="0" role="button">
        <div class="quick-card__top">
          <div class="quick-card__icon quick-card__icon--yellow" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm-1 7V3.5L18.5 9ZM8 13h8v1.8H8Zm0 3.6h8v1.8H8Zm0-7.2h3.5v1.8H8Z" />
            </svg>
          </div>
          <span class="status-badge status-badge--info">Formato .docx</span>
        </div>
        <div>
          <h2 class="quick-card__title">Boletines Descriptivos</h2>
          <p class="quick-card__desc">Sube tu formato oficial .docx, registra los indicadores y genera los boletines de Sección U.</p>
        </div>
        <span class="quick-card__link">
          Abrir boletines
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
        </span>
      </article>

      <article class="ed-card ed-card--interactive quick-card" data-jump="configuracion" tabindex="0" role="button">
        <div class="quick-card__top">
          <div class="quick-card__icon quick-card__icon--blue" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19.14 12.94a7.49 7.49 0 0 0 .05-.94 7.49 7.49 0 0 0-.05-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.12 7.12 0 0 0-1.63-.94l-.36-2.54A.49.49 0 0 0 13.89 2h-3.78a.49.49 0 0 0-.49.42l-.36 2.54a7.12 7.12 0 0 0-1.63.94l-2.39-.96a.5.5 0 0 0-.61.22L2.71 8.48a.49.49 0 0 0 .12.64l2.03 1.58a7.49 7.49 0 0 0-.05.94 7.49 7.49 0 0 0 .05.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .61.22l2.39-.96c.5.39 1.05.71 1.63.94l.36 2.54a.49.49 0 0 0 .49.42h3.78a.49.49 0 0 0 .49-.42l.36-2.54c.58-.23 1.13-.55 1.63-.94l2.39.96a.5.5 0 0 0 .61-.22l1.92-3.32a.49.49 0 0 0-.12-.64ZM12 15.5A3.5 3.5 0 1 1 15.5 12 3.5 3.5 0 0 1 12 15.5Z" />
            </svg>
          </div>
          <span class="quick-card__stat tabular-nums">${totalRegistros}</span>
        </div>
        <div>
          <h2 class="quick-card__title">Configuración del Titular</h2>
          <p class="quick-card__desc">Actualiza tu perfil institucional y preferencias visuales.</p>
        </div>
        <span class="quick-card__link">
          Ir a configuración
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
        </span>
      </article>
    `
    : `
      <article class="ed-card ed-card--interactive quick-card" data-jump="enviar-datos" tabindex="0" role="button">
        <div class="quick-card__top">
          <div class="quick-card__icon quick-card__icon--blue" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
              <path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z" />
            </svg>
          </div>
          <span class="quick-card__stat tabular-nums">${totalRegistros}</span>
        </div>
        <div>
          <h2 class="quick-card__title">Enviar Datos Académicos</h2>
          <p class="quick-card__desc">Registra valoraciones, logros y observaciones para el titular correspondiente.</p>
        </div>
        <span class="quick-card__link">
          Ir al formulario
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
        </span>
      </article>

      <article class="ed-card ed-card--interactive quick-card" data-jump="configuracion" tabindex="0" role="button">
        <div class="quick-card__top">
          <div class="quick-card__icon quick-card__icon--purple" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19.14 12.94a7.49 7.49 0 0 0 .05-.94 7.49 7.49 0 0 0-.05-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.12 7.12 0 0 0-1.63-.94l-.36-2.54A.49.49 0 0 0 13.89 2h-3.78a.49.49 0 0 0-.49.42l-.36 2.54a7.12 7.12 0 0 0-1.63.94l-2.39-.96a.5.5 0 0 0-.61.22L2.71 8.48a.49.49 0 0 0 .12.64l2.03 1.58a7.49 7.49 0 0 0-.05.94 7.49 7.49 0 0 0 .05.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .61.22l2.39-.96c.5.39 1.05.71 1.63.94l.36 2.54a.49.49 0 0 0 .49.42h3.78a.49.49 0 0 0 .49-.42l.36-2.54c.58-.23 1.13-.55 1.63-.94l2.39.96a.5.5 0 0 0 .61-.22l1.92-3.32a.49.49 0 0 0-.12-.64ZM12 15.5A3.5 3.5 0 1 1 15.5 12 3.5 3.5 0 0 1 12 15.5Z" />
            </svg>
          </div>
          <span class="quick-card__stat tabular-nums">${estudiantesConDatos}</span>
        </div>
        <div>
          <h2 class="quick-card__title">Configuración Docente</h2>
          <p class="quick-card__desc">Administra tu asignatura principal, perfil institucional y preferencias.</p>
        </div>
        <span class="quick-card__link">
          Abrir configuración
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
        </span>
      </article>

      <article class="ed-card quick-card">
        <div class="quick-card__top">
          <div class="quick-card__icon quick-card__icon--yellow" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </div>
          <span class="quick-card__stat tabular-nums">${pendientes}</span>
        </div>
        <div>
          <h2 class="quick-card__title">Envíos en Revisión</h2>
          <p class="quick-card__desc">Registros enviados por ti que esperan validación del titular receptor.</p>
        </div>
        <span class="quick-card__link" style="color:var(--text-muted);cursor:default;">
          Sincronizado en tiempo real
        </span>
      </article>
    `;

  container.innerHTML = `
    <div class="view-animate">
      <!-- BANNER PRINCIPAL: Reproducción exacta de Banner_Principal_f16b943a.webp -->
      <section class="hero-banner" aria-label="Bienvenida a EduReport">
        <div class="hero-banner__media">
          <img
            src="/assets/edureport/ilustracion_libreta.png"
            alt="Ilustración de libreta académica con lápiz"
            class="hero-banner__illustration"
          />
        </div>
        <div class="hero-banner__body">
          <h1 class="hero-banner__title">${bannerTitle}</h1>
          <p class="hero-banner__desc">${escapeHtml(bannerDesc)}</p>
          <button type="button" id="banner-comenzar-btn" class="btn btn-yellow hero-banner__cta">
            <span>Comenzar</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>
      </section>

      <!-- Accesos rápidos permitidos según el rol -->
      <section class="quick-grid" aria-label="Resumen operativo según rol">
        ${quickCardsHtml}
      </section>

      <!-- Actividad reciente en Firestore -->
      <section class="ed-card section-card">
        <div class="section-card__head">
          <h2 class="section-card__title">${
            isTitular ? 'Últimos registros recibidos' : 'Últimos registros enviados'
          }</h2>
          <button type="button" id="inicio-ver-todos" class="btn btn-soft btn-sm">
            ${isTitular ? 'Ir a Información Recibida' : 'Enviar nuevo reporte'}
          </button>
        </div>

        ${
          recientes.length > 0
            ? `
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Estudiante</th>
                  <th>Grupo</th>
                  <th>Asignatura</th>
                  <th>${isTitular ? 'Docente remitente' : 'Titular receptor'}</th>
                  <th>Desempeño</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                ${recientes
                  .map(
                    (rec) => `
                  <tr>
                    <td>
                      <span class="student-cell__name">${escapeHtml(rec.estudianteNombre)}</span>
                      <span class="student-cell__meta tabular-nums">Doc. ${escapeHtml(rec.estudianteId)}</span>
                    </td>
                    <td class="tabular-nums">${escapeHtml(rec.grupo)}</td>
                    <td>${escapeHtml(rec.asignatura)}</td>
                    <td>${escapeHtml(isTitular ? rec.docenteRemitente : rec.recipientEmail)}</td>
                    <td>
                      <span class="${getBadgeClassForDesempeno(rec.desempeno)} tabular-nums">
                        ${escapeHtml(Number(rec.nota).toFixed(1))} · ${escapeHtml(rec.desempeno)}
                      </span>
                    </td>
                    <td>
                      <span class="${getBadgeClassForEstado(rec.estado)}">${escapeHtml(rec.estado)}</span>
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
            : `
          <div class="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
            <h4>${
              isTitular
                ? 'Aún no has recibido registros académicos'
                : 'Aún no has enviado registros académicos'
            }</h4>
            <p>${
              isTitular
                ? 'Cuando un docente de asignatura envíe un informe a tu correo institucional, aparecerá aquí al instante.'
                : 'Utiliza «Enviar Datos» para registrar el primer reporte académico hacia un titular.'
            }</p>
            <button type="button" id="inicio-crear-primero" class="btn btn-primary btn-sm">
              ${isTitular ? 'Ver Información Recibida' : 'Registrar primer informe'}
            </button>
          </div>
        `
        }
      </section>
    </div>
  `;

  document.getElementById('banner-comenzar-btn')?.addEventListener('click', () => {
    navigateTo(targetRoute);
  });

  document.getElementById('inicio-ver-todos')?.addEventListener('click', () => {
    navigateTo(targetRoute);
  });

  document.getElementById('inicio-crear-primero')?.addEventListener('click', () => {
    navigateTo(targetRoute);
  });

  container.querySelectorAll('[data-jump]').forEach((card) => {
    const target = card.getAttribute('data-jump');
    card.addEventListener('click', () => navigateTo(target));
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        navigateTo(target);
      }
    });
  });
}
