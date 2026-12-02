import { GRUPOS, ASIGNATURAS } from '../data.js';
import {
  auth,
  db,
  doc,
  updateDoc,
  serverTimestamp,
  handleFirestoreError,
  OperationType,
} from '../firebase.js';
import {
  appState,
  getBadgeClassForDesempeno,
  getBadgeClassForEstado,
} from '../state.js';
import { escapeHtml, openModal, closeModal, showToast } from '../ui.js';

export function renderInfoRecibidaView(container, { navigateTo }) {
  if (appState.teacher.rol !== 'titular') {
    navigateTo('inicio');
    return;
  }

  container.innerHTML = `
    <div class="view-animate">
      <div class="page-header">
        <div>
          <h1 class="page-header__title">Información Académica Recibida</h1>
          <p class="page-header__subtitle">
            Consulta los reportes enviados en tiempo real por los docentes de asignatura y prepáralos para boletines.
          </p>
        </div>
        <button type="button" id="recibida-boletines-btn" class="btn btn-primary btn-sm">
          Ir a Boletines
        </button>
      </div>

      <section class="ed-card section-card">
        <div class="filter-toolbar">
          <div class="search-input-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="search"
              id="filter-search"
              class="form-control"
              placeholder="Buscar estudiante, documento o docente..."
              value="${escapeHtml(appState.filters.search)}"
            />
          </div>

          <select id="filter-grupo" class="form-control" aria-label="Filtrar por grupo">
            <option value="Todos">Todos los grupos</option>
            ${GRUPOS.map(
              (g) =>
                `<option value="${escapeHtml(g)}" ${
                  appState.filters.grupo === g ? 'selected' : ''
                }>Grupo ${escapeHtml(g)}</option>`
            ).join('')}
          </select>

          <select id="filter-asignatura" class="form-control" aria-label="Filtrar por asignatura">
            <option value="Todas">Todas las asignaturas</option>
            ${ASIGNATURAS.map(
              (a) =>
                `<option value="${escapeHtml(a)}" ${
                  appState.filters.asignatura === a ? 'selected' : ''
                }>${escapeHtml(a)}</option>`
            ).join('')}
          </select>

          <select id="filter-estado" class="form-control" aria-label="Filtrar por estado">
            <option value="Todos" ${appState.filters.estado === 'Todos' ? 'selected' : ''}>Todos los estados</option>
            <option value="Pendiente de Revisión" ${appState.filters.estado === 'Pendiente de Revisión' ? 'selected' : ''}>Pendiente de Revisión</option>
            <option value="Revisado" ${appState.filters.estado === 'Revisado' ? 'selected' : ''}>Revisado</option>
            <option value="Incluido en Boletín" ${appState.filters.estado === 'Incluido en Boletín' ? 'selected' : ''}>Incluido en Boletín</option>
          </select>
        </div>

        <div id="recibida-table-wrapper"></div>
      </section>
    </div>
  `;

  const searchInput = document.getElementById('filter-search');
  const grupoSelect = document.getElementById('filter-grupo');
  const asignaturaSelect = document.getElementById('filter-asignatura');
  const estadoSelect = document.getElementById('filter-estado');
  const tableWrapper = document.getElementById('recibida-table-wrapper');

  function getFilteredRecords() {
    const q = appState.filters.search.toLowerCase().trim();
    return appState.records.filter((rec) => {
      const matchesSearch =
        !q ||
        rec.estudianteNombre.toLowerCase().includes(q) ||
        rec.estudianteId.toLowerCase().includes(q) ||
        rec.docenteRemitente.toLowerCase().includes(q) ||
        rec.asignatura.toLowerCase().includes(q);
      const matchesGrupo =
        appState.filters.grupo === 'Todos' || rec.grupo === appState.filters.grupo;
      const matchesAsig =
        appState.filters.asignatura === 'Todas' ||
        rec.asignatura === appState.filters.asignatura;
      const matchesEstado =
        appState.filters.estado === 'Todos' || rec.estado === appState.filters.estado;

      return matchesSearch && matchesGrupo && matchesAsig && matchesEstado;
    });
  }

  async function updateRecordStatus(rec, nextStatus) {
    const path = `academicRecords/${rec.id}`;
    try {
      await updateDoc(doc(db, 'academicRecords', rec.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      closeModal();
      showToast({
        title: 'Estado actualizado en Firestore',
        message: `${rec.asignatura} de ${rec.estudianteNombre} quedó como «${nextStatus}».`,
        type: 'success',
      });
    } catch (error) {
      showToast({
        title: 'No se pudo actualizar',
        message: 'Este registro ya está bloqueado en boletín o no tienes permiso.',
        type: 'warning',
      });
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  function openRecordDetail(recordId) {
    const rec = appState.records.find((r) => r.id === recordId);
    if (!rec) return;

    const isFinalized = rec.estado === 'Incluido en Boletín';
    const isRecipientTitular = auth.currentUser?.uid === rec.recipientUid;

    openModal({
      title: `Registro académico · ${rec.asignatura}`,
      bodyHtml: `
        <div class="detail-grid">
          <div class="detail-box">
            <span class="detail-box__label">Estudiante</span>
            <span class="detail-box__value">${escapeHtml(rec.estudianteNombre)}</span>
          </div>
          <div class="detail-box">
            <span class="detail-box__label">Documento y Grupo</span>
            <span class="detail-box__value tabular-nums">${escapeHtml(rec.estudianteId)} · ${escapeHtml(rec.grupo)}</span>
          </div>
          <div class="detail-box">
            <span class="detail-box__label">Asignatura</span>
            <span class="detail-box__value">${escapeHtml(rec.asignatura)} (${escapeHtml(rec.periodo)})</span>
          </div>
          <div class="detail-box">
            <span class="detail-box__label">Docente remitente</span>
            <span class="detail-box__value">${escapeHtml(rec.docenteRemitente)}</span>
          </div>
          <div class="detail-box">
            <span class="detail-box__label">Valoración y Desempeño</span>
            <span class="${getBadgeClassForDesempeno(rec.desempeno)} tabular-nums">
              ${escapeHtml(Number(rec.nota).toFixed(1))} · ${escapeHtml(rec.desempeno)}
            </span>
          </div>
          <div class="detail-box">
            <span class="detail-box__label">Fecha de envío y Asistencia</span>
            <span class="detail-box__value tabular-nums">${escapeHtml(rec.fechaEnvio)} · ${escapeHtml(rec.asistencia)}</span>
          </div>
        </div>

        <div class="detail-box" style="margin-bottom:12px;">
          <span class="detail-box__label">Logros alcanzados</span>
          <p style="margin:4px 0 0;font-size:0.9rem;color:var(--text-primary);">${escapeHtml(rec.logros)}</p>
        </div>

        <div class="detail-box" style="margin-bottom:18px;">
          <span class="detail-box__label">Observaciones del docente</span>
          <p style="margin:4px 0 0;font-size:0.9rem;color:var(--text-primary);">${escapeHtml(rec.observaciones || 'Sin observaciones adicionales.')}</p>
        </div>

        <div class="form-actions-bar" style="margin-top:0;">
          ${
            !isFinalized && isRecipientTitular
              ? `<button type="button" class="btn btn-soft btn-sm" id="modal-mark-revisado">Marcar Revisado</button>
                 <button type="button" class="btn btn-primary btn-sm" id="modal-mark-boletin">Incluir en Boletín</button>`
              : `<span class="status-badge status-badge--success">Consolidado en Boletín</span>`
          }
        </div>
      `,
    });

    document.getElementById('modal-mark-revisado')?.addEventListener('click', () => {
      updateRecordStatus(rec, 'Revisado');
    });

    document.getElementById('modal-mark-boletin')?.addEventListener('click', () => {
      updateRecordStatus(rec, 'Incluido en Boletín');
    });
  }

  function renderTable() {
    const filtered = getFilteredRecords();
    if (!tableWrapper) return;

    if (appState.records.length === 0) {
      tableWrapper.innerHTML = `
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
            <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
          </svg>
          <h4>La bandeja de registros está vacía</h4>
          <p>Cuando los docentes de asignatura envíen reportes a tu correo institucional (${escapeHtml(appState.teacher.correo)}), aparecerán aquí en tiempo real.</p>
        </div>
      `;
      return;
    }

    if (filtered.length === 0) {
      tableWrapper.innerHTML = `
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <h4>No se encontraron registros con esos filtros</h4>
          <p>Ajusta la búsqueda o limpia los criterios seleccionados.</p>
          <button type="button" id="btn-reset-filters" class="btn btn-outline-blue btn-sm">Restablecer filtros</button>
        </div>
      `;
      document.getElementById('btn-reset-filters')?.addEventListener('click', () => {
        appState.filters = { search: '', grupo: 'Todos', asignatura: 'Todas', estado: 'Todos' };
        if (searchInput) searchInput.value = '';
        if (grupoSelect) grupoSelect.value = 'Todos';
        if (asignaturaSelect) asignaturaSelect.value = 'Todas';
        if (estadoSelect) estadoSelect.value = 'Todos';
        renderTable();
      });
      return;
    }

    tableWrapper.innerHTML = `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Estudiante</th>
              <th>Grupo</th>
              <th>Asignatura</th>
              <th>Docente remitente</th>
              <th>Fecha</th>
              <th>Valoración</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map(
                (rec) => `
              <tr>
                <td>
                  <span class="student-cell__name">${escapeHtml(rec.estudianteNombre)}</span>
                  <span class="student-cell__meta tabular-nums">ID ${escapeHtml(rec.estudianteId)}</span>
                </td>
                <td class="tabular-nums">${escapeHtml(rec.grupo)}</td>
                <td>${escapeHtml(rec.asignatura)}</td>
                <td>${escapeHtml(rec.docenteRemitente)}</td>
                <td class="tabular-nums">${escapeHtml(rec.fechaEnvio)}</td>
                <td>
                  <span class="${getBadgeClassForDesempeno(rec.desempeno)} tabular-nums">
                    ${escapeHtml(Number(rec.nota).toFixed(1))} · ${escapeHtml(rec.desempeno)}
                  </span>
                </td>
                <td>
                  <span class="${getBadgeClassForEstado(rec.estado)}">${escapeHtml(rec.estado)}</span>
                </td>
                <td>
                  <div class="table-actions">
                    <button type="button" class="btn btn-soft btn-sm" data-view-record="${escapeHtml(rec.id)}">
                      Ver detalle
                    </button>
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    tableWrapper.querySelectorAll('[data-view-record]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openRecordDetail(btn.getAttribute('data-view-record'));
      });
    });
  }

  searchInput?.addEventListener('input', () => {
    appState.filters.search = searchInput.value;
    renderTable();
  });
  grupoSelect?.addEventListener('change', () => {
    appState.filters.grupo = grupoSelect.value;
    renderTable();
  });
  asignaturaSelect?.addEventListener('change', () => {
    appState.filters.asignatura = asignaturaSelect.value;
    renderTable();
  });
  estadoSelect?.addEventListener('change', () => {
    appState.filters.estado = estadoSelect.value;
    renderTable();
  });

  document.getElementById('recibida-boletines-btn')?.addEventListener('click', () => {
    navigateTo('boletines');
  });

  renderTable();
}
