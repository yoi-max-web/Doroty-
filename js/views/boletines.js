import { GRUPOS, PERIODOS } from '../data.js';
import { appState, calcularDesempeno, getBadgeClassForDesempeno } from '../state.js';
import { escapeHtml, showToast } from '../ui.js';

export function renderBoletinesView(container, { navigateTo }) {
  if (appState.teacher.rol !== 'titular') {
    navigateTo('inicio');
    return;
  }

  function renderView() {
    const availableGroups = Array.from(
      new Set(appState.students.map((s) => s.grupo))
    );
    const groupList = availableGroups.length > 0 ? availableGroups : GRUPOS;

    if (!appState.boletinSelection.grupo || !groupList.includes(appState.boletinSelection.grupo)) {
      appState.boletinSelection.grupo = groupList[0];
    }

    const selectedGroup = appState.boletinSelection.grupo;
    const studentsOfGroup = appState.students.filter((s) => s.grupo === selectedGroup);

    if (
      studentsOfGroup.length > 0 &&
      !studentsOfGroup.some((s) => s.id === appState.boletinSelection.estudianteId)
    ) {
      appState.boletinSelection.estudianteId = studentsOfGroup[0].id;
    }

    const currentStudent =
      appState.students.find((s) => s.id === appState.boletinSelection.estudianteId) ||
      studentsOfGroup[0] ||
      null;

    const studentRecords = currentStudent
      ? appState.records.filter(
          (r) =>
            r.estudianteId === currentStudent.id &&
            r.periodo === appState.boletinSelection.periodo
        )
      : [];

    const promedio =
      studentRecords.length > 0
        ? (
            studentRecords.reduce((acc, item) => acc + Number(item.nota), 0) /
            studentRecords.length
          ).toFixed(2)
        : '—';

    const desempenoGeneral =
      studentRecords.length > 0 ? calcularDesempeno(Number(promedio)) : 'Sin registros';

    container.innerHTML = `
      <div class="view-animate">
        <div class="page-header no-print">
          <div>
            <h1 class="page-header__title">Consolidado de Boletines Académicos</h1>
            <p class="page-header__subtitle">
              Visualiza las asignaturas recibidas en Firestore y prepara el boletín por estudiante.
            </p>
          </div>
        </div>

        <!-- Controles de selección y exportación -->
        <section class="ed-card boletin-controls no-print">
          <div class="form-group">
            <label class="form-label" for="bol-grupo">Grupo</label>
            <select id="bol-grupo" class="form-control">
              ${groupList
                .map(
                  (g) =>
                    `<option value="${escapeHtml(g)}" ${
                      g === selectedGroup ? 'selected' : ''
                    }>Grado ${escapeHtml(g)}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="bol-periodo">Periodo</label>
            <select id="bol-periodo" class="form-control">
              ${PERIODOS.map(
                (p) =>
                  `<option value="${escapeHtml(p)}" ${
                    p === appState.boletinSelection.periodo ? 'selected' : ''
                  }>${escapeHtml(p)}</option>`
              ).join('')}
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="bol-estudiante">Estudiante</label>
            <select id="bol-estudiante" class="form-control" ${studentsOfGroup.length === 0 ? 'disabled' : ''}>
              ${
                studentsOfGroup.length > 0
                  ? studentsOfGroup
                      .map(
                        (s) =>
                          `<option value="${escapeHtml(s.id)}" ${
                            currentStudent?.id === s.id ? 'selected' : ''
                          }>${escapeHtml(s.nombre)} (${escapeHtml(s.id)})</option>`
                      )
                      .join('')
                  : '<option value="">Sin estudiantes recibidos aún</option>'
              }
            </select>
          </div>

          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" id="btn-export-boletin" class="btn btn-yellow" ${!currentStudent || studentRecords.length === 0 ? 'disabled' : ''}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>Exportar Boletín</span>
            </button>
            <button type="button" id="btn-print-boletin" class="btn btn-outline-blue" ${!currentStudent || studentRecords.length === 0 ? 'disabled' : ''}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="6 9 6 2 18 2 18 9" />
                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                <rect x="6" y="14" width="12" height="8" />
              </svg>
              <span>Imprimir</span>
            </button>
          </div>
        </section>

        <!-- Hoja de Boletín Académico -->
        <section class="ed-card boletin-sheet">
          <div class="boletin-sheet__header">
            <div class="boletin-sheet__school">
              <img
                src="/assets/edureport/escudo_doroty.png"
                alt="Escudo I.E. Doroty Barrientos"
                class="boletin-sheet__crest"
              />
              <div>
                <h2 class="boletin-sheet__title">Institución Educativa Doroty Barrientos</h2>
                <p class="boletin-sheet__subtitle">
                  Informe Académico Consolidado · ${escapeHtml(appState.boletinSelection.periodo)} · Año Lectivo ${new Date().getFullYear()}
                </p>
              </div>
            </div>
            <span class="status-badge status-badge--purple">Sistema EduReport</span>
          </div>

          ${
            currentStudent
              ? `
            <div class="boletin-meta-grid">
              <div>
                <span class="boletin-meta-item__label">Estudiante</span>
                <span class="boletin-meta-item__value">${escapeHtml(currentStudent.nombre)}</span>
              </div>
              <div>
                <span class="boletin-meta-item__label">Documento</span>
                <span class="boletin-meta-item__value tabular-nums">${escapeHtml(currentStudent.id)}</span>
              </div>
              <div>
                <span class="boletin-meta-item__label">Grado / Grupo</span>
                <span class="boletin-meta-item__value tabular-nums">${escapeHtml(currentStudent.grupo)}</span>
              </div>
              <div>
                <span class="boletin-meta-item__label">Promedio Consolidado</span>
                <span class="boletin-meta-item__value tabular-nums">${escapeHtml(promedio)} (${escapeHtml(desempenoGeneral)})</span>
              </div>
            </div>

            ${
              studentRecords.length > 0
                ? `
              <div class="table-scroll">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Asignatura</th>
                      <th>Docente remitente</th>
                      <th>Nota</th>
                      <th>Desempeño</th>
                      <th>Logros y observaciones reportadas</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${studentRecords
                      .map(
                        (rec) => `
                      <tr>
                        <td><strong>${escapeHtml(rec.asignatura)}</strong></td>
                        <td>${escapeHtml(rec.docenteRemitente)}</td>
                        <td class="tabular-nums"><strong>${escapeHtml(Number(rec.nota).toFixed(1))}</strong></td>
                        <td>
                          <span class="${getBadgeClassForDesempeno(rec.desempeno)}">${escapeHtml(rec.desempeno)}</span>
                        </td>
                        <td>
                          <div style="font-size:0.86rem;color:var(--text-primary);margin-bottom:3px;">${escapeHtml(rec.logros)}</div>
                          <div style="font-size:0.8rem;color:var(--text-muted);">${escapeHtml(rec.observaciones || '')}</div>
                        </td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>

              <div class="boletin-summary-footer">
                <div style="font-size:0.88rem;color:var(--text-secondary);">
                  <strong>Titular responsable:</strong> ${escapeHtml(appState.teacher.nombreCompleto)} ·
                  <strong>Acudiente:</strong> ${escapeHtml(currentStudent.acudiente)}
                </div>
                <span class="status-badge status-badge--success tabular-nums">
                  ${studentRecords.length} asignatura(s) consolidadas
                </span>
              </div>
            `
                : `
              <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
                <h4>Sin asignaturas reportadas para ${escapeHtml(currentStudent.nombre)} en ${escapeHtml(appState.boletinSelection.periodo)}</h4>
                <p>Cuando los docentes de asignatura envíen informes para este estudiante, aparecerán aquí automáticamente.</p>
                <button type="button" id="bol-go-recibida" class="btn btn-primary btn-sm">Ir a Información Recibida</button>
              </div>
            `
            }
          `
              : `
            <div class="empty-state">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
              </svg>
              <h4>Aún no hay estudiantes recibidos en Firestore</h4>
              <p>Cuando los docentes de asignatura te envíen los primeros reportes académicos, podrás consolidar sus boletines aquí.</p>
              <button type="button" id="bol-go-recibida" class="btn btn-primary btn-sm">Ver Información Recibida</button>
            </div>
          `
          }
        </section>
      </div>
    `;

    document.getElementById('bol-grupo')?.addEventListener('change', (e) => {
      appState.boletinSelection.grupo = e.target.value;
      renderView();
    });

    document.getElementById('bol-periodo')?.addEventListener('change', (e) => {
      appState.boletinSelection.periodo = e.target.value;
      renderView();
    });

    document.getElementById('bol-estudiante')?.addEventListener('change', (e) => {
      appState.boletinSelection.estudianteId = e.target.value;
      renderView();
    });

    document.getElementById('bol-go-recibida')?.addEventListener('click', () => {
      navigateTo('informacion-recibida');
    });

    document.getElementById('btn-print-boletin')?.addEventListener('click', () => {
      window.print();
    });

    document.getElementById('btn-export-boletin')?.addEventListener('click', () => {
      if (!currentStudent) return;
      const lines = [
        'INSTITUCIÓN EDUCATIVA DOROTY BARRIENTOS - EDUREPORT',
        `BOLETÍN ACADÉMICO (${appState.boletinSelection.periodo})`,
        `Estudiante: ${currentStudent.nombre}`,
        `Documento: ${currentStudent.id} | Grupo: ${currentStudent.grupo}`,
        `Titular responsable: ${appState.teacher.nombreCompleto}`,
        `Promedio: ${promedio} (${desempenoGeneral})`,
        '------------------------------------------------------------',
        ...studentRecords.map(
          (r) =>
            `${r.asignatura} | Nota: ${Number(r.nota).toFixed(1)} (${r.desempeno}) | Docente: ${r.docenteRemitente}\nLogros: ${r.logros}\nObservaciones: ${r.observaciones || ''}\n`
        ),
      ];
      const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Boletin_${currentStudent.id}_${currentStudent.grupo}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      showToast({
        title: 'Boletín exportado correctamente',
        message: `Se generó el archivo de boletín para ${currentStudent.nombre}.`,
        type: 'success',
      });
    });
  }

  renderView();
}
