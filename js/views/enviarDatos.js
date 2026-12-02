import { GRUPOS, ASIGNATURAS, PERIODOS } from '../data.js';
import {
  auth,
  db,
  doc,
  getDoc,
  collection,
  writeBatch,
  serverTimestamp,
  handleFirestoreError,
  OperationType,
} from '../firebase.js';
import {
  appState,
  calcularDesempeno,
  getBadgeClassForDesempeno,
  sanitizeId,
  sha256Email,
  truncateText,
} from '../state.js';
import { escapeHtml, showToast } from '../ui.js';

const FIXED_TITULAR_EMAIL = 'yeisycruz458@gmail.com';

export function renderEnviarDatosView(container, { navigateTo }) {
  if (appState.teacher.rol !== 'asignatura') {
    navigateTo('inicio');
    return;
  }

  const defaultGroup = appState.teacher.grupoAsignado || '8°A';
  const studentsInGroup = appState.students.filter((s) => s.grupo === defaultGroup);

  container.innerHTML = `
    <div class="view-animate">
      <div class="page-header">
        <div>
          <h1 class="page-header__title">Enviar Información Académica</h1>
          <p class="page-header__subtitle">
            Registra el desempeño y las observaciones del estudiante y envíalas al Titular correspondiente.
          </p>
        </div>
      </div>

      <form id="enviar-datos-form" novalidate>
        <div class="submit-form-grid">
          <!-- Tarjeta 1: Identificación del estudiante -->
          <section class="ed-card form-section-card">
            <h2 class="form-section-title">
              <span class="form-section-title__icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </span>
              <span>Identificación del estudiante</span>
            </h2>

            <div class="form-fields-stack">
              <div class="form-fields-2col">
                <div class="form-group">
                  <label class="form-label" for="env-grupo">Grado / Grupo <span class="required-mark">*</span></label>
                  <select id="env-grupo" class="form-control" required>
                    ${GRUPOS.map(
                      (g) =>
                        `<option value="${escapeHtml(g)}" ${
                          g === defaultGroup ? 'selected' : ''
                        }>${escapeHtml(g)}</option>`
                    ).join('')}
                  </select>
                </div>

                <div class="form-group">
                  <label class="form-label" for="env-estudiante-select">Estudiante guardado</label>
                  <select id="env-estudiante-select" class="form-control">
                    <option value="">-- Registrar nuevo estudiante --</option>
                    ${studentsInGroup
                      .map(
                        (s) =>
                          `<option value="${escapeHtml(s.id)}">${escapeHtml(s.nombre)}</option>`
                      )
                      .join('')}
                  </select>
                </div>
              </div>

              <div class="form-fields-2col">
                <div class="form-group">
                  <label class="form-label" for="env-estudiante-nombre">Nombre completo <span class="required-mark">*</span></label>
                  <input
                    id="env-estudiante-nombre"
                    type="text"
                    class="form-control"
                    placeholder="Nombre del estudiante"
                    maxlength="120"
                    required
                  />
                  <span id="env-nombre-error" class="field-error"></span>
                </div>

                <div class="form-group">
                  <label class="form-label" for="env-estudiante-doc">Documento / Código <span class="required-mark">*</span></label>
                  <input
                    id="env-estudiante-doc"
                    type="text"
                    class="form-control tabular-nums"
                    placeholder="Ej. 1042105832"
                    maxlength="40"
                    required
                  />
                  <span id="env-doc-error" class="field-error"></span>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="env-acudiente">Nombre del acudiente <span class="required-mark">*</span></label>
                <input
                  id="env-acudiente"
                  type="text"
                  class="form-control"
                  placeholder="Nombre completo del acudiente"
                  maxlength="120"
                  required
                />
                <span id="env-acudiente-error" class="field-error"></span>
              </div>
            </div>
          </section>

          <!-- Tarjeta 2: Asignatura y Titular destinatario -->
          <section class="ed-card form-section-card">
            <h2 class="form-section-title">
              <span class="form-section-title__icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                  <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                </svg>
              </span>
              <span>Asignatura y titular destinatario</span>
            </h2>

            <div class="form-fields-stack">
              <div class="form-fields-2col">
                <div class="form-group">
                  <label class="form-label" for="env-asignatura">Asignatura <span class="required-mark">*</span></label>
                  <select id="env-asignatura" class="form-control" required>
                    ${ASIGNATURAS.map(
                      (a) =>
                        `<option value="${escapeHtml(a)}" ${
                          a === appState.teacher.asignatura ? 'selected' : ''
                        }>${escapeHtml(a)}</option>`
                    ).join('')}
                  </select>
                </div>

                <div class="form-group">
                  <label class="form-label" for="env-periodo">Periodo académico <span class="required-mark">*</span></label>
                  <select id="env-periodo" class="form-control" required>
                    ${PERIODOS.map(
                      (p) =>
                        `<option value="${escapeHtml(p)}" ${
                          p === appState.preferences.periodoActivo ? 'selected' : ''
                        }>${escapeHtml(p)}</option>`
                    ).join('')}
                  </select>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="env-docente">Docente de asignatura remitente <span class="required-mark">*</span></label>
                <input
                  id="env-docente"
                  type="text"
                  class="form-control"
                  value="${escapeHtml(appState.teacher.nombreCompleto)}"
                  maxlength="120"
                  required
                />
                <span id="env-docente-error" class="field-error"></span>
              </div>

              <div class="form-group">
                <label class="form-label" for="env-titular-email">Correo institucional del Titular destinatario <span class="required-mark">*</span></label>
                <input
                  id="env-titular-email"
                  type="email"
                  class="form-control"
                  value="${FIXED_TITULAR_EMAIL}"
                  placeholder="${FIXED_TITULAR_EMAIL}"
                  maxlength="160"
                  readonly
                  required
                />
                <span id="env-titular-error" class="field-error"></span>
              </div>
            </div>
          </section>

          <!-- Tarjeta 3: Información Académica y Observaciones -->
          <section class="ed-card form-section-card form-section-card--full">
            <h2 class="form-section-title">
              <span class="form-section-title__icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M9 11l3 3L22 4" />
                  <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                </svg>
              </span>
              <span>Información académica y observaciones</span>
            </h2>

            <div class="form-fields-stack">
              <div class="form-fields-3col">
                <div class="form-group">
                  <label class="form-label" for="env-nota">Valoración numérica (1.0 - 5.0) <span class="required-mark">*</span></label>
                  <input
                    id="env-nota"
                    type="number"
                    min="1.0"
                    max="5.0"
                    step="0.1"
                    class="form-control tabular-nums"
                    value="4.0"
                    required
                  />
                  <span id="env-nota-error" class="field-error"></span>
                </div>

                <div class="form-group">
                  <label class="form-label" for="env-asistencia">Asistencia en el periodo (%)</label>
                  <input
                    id="env-asistencia"
                    type="number"
                    min="0"
                    max="100"
                    class="form-control tabular-nums"
                    value="100"
                  />
                </div>

                <div class="form-group">
                  <label class="form-label">Escala de desempeño calculada</label>
                  <div class="grade-preview-strip">
                    <span class="grade-preview-strip__label">Nivel:</span>
                    <span id="env-desempeno-badge" class="status-badge status-badge--info">Alto</span>
                  </div>
                </div>
              </div>

              <div class="form-fields-2col">
                <div class="form-group">
                  <label class="form-label" for="env-logros">Logros y competencias alcanzadas <span class="required-mark">*</span></label>
                  <textarea
                    id="env-logros"
                    class="form-control"
                    maxlength="1200"
                    placeholder="Describe los avances académicos evidenciados por el estudiante..."
                    required
                  ></textarea>
                  <span id="env-logros-error" class="field-error"></span>
                </div>

                <div class="form-group">
                  <label class="form-label" for="env-observaciones">Observaciones y recomendaciones para boletín</label>
                  <textarea
                    id="env-observaciones"
                    class="form-control"
                    maxlength="1200"
                    placeholder="Sugerencias pedagógicas, aspectos por fortalecer o felicitaciones..."
                  ></textarea>
                </div>
              </div>

              <div class="form-actions-bar">
                <button type="button" id="btn-limpiar-form" class="btn btn-outline-blue">
                  Limpiar campos
                </button>
                <button type="submit" id="btn-submit-academico" class="btn btn-primary">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z" />
                  </svg>
                  <span>Enviar información académica</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </form>
    </div>
  `;

  const grupoSelect = document.getElementById('env-grupo');
  const studentSelect = document.getElementById('env-estudiante-select');
  const nombreInput = document.getElementById('env-estudiante-nombre');
  const docInput = document.getElementById('env-estudiante-doc');
  const acudienteInput = document.getElementById('env-acudiente');
  const titularEmailInput = document.getElementById('env-titular-email');
  const notaInput = document.getElementById('env-nota');
  const badgeEl = document.getElementById('env-desempeno-badge');
  const form = document.getElementById('enviar-datos-form');

  function syncStudentOptions(group) {
    const list = appState.students.filter((s) => s.grupo === group);
    if (!studentSelect) return;
    studentSelect.innerHTML = `
      <option value="">-- Registrar nuevo estudiante --</option>
      ${list
        .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.nombre)}</option>`)
        .join('')}
    `;
  }

  grupoSelect?.addEventListener('change', () => {
    syncStudentOptions(grupoSelect.value);
  });

  studentSelect?.addEventListener('change', () => {
    const found = appState.students.find((s) => s.id === studentSelect.value);
    if (found) {
      if (nombreInput) nombreInput.value = found.nombre;
      if (docInput) docInput.value = found.id;
      if (acudienteInput) acudienteInput.value = found.acudiente || '';
    } else {
      if (nombreInput) nombreInput.value = '';
      if (docInput) docInput.value = '';
      if (acudienteInput) acudienteInput.value = '';
    }
    if (titularEmailInput) titularEmailInput.value = FIXED_TITULAR_EMAIL;
  });

  notaInput?.addEventListener('input', () => {
    const val = parseFloat(notaInput.value);
    const nivel = calcularDesempeno(val);
    if (badgeEl) {
      badgeEl.className = getBadgeClassForDesempeno(nivel);
      badgeEl.textContent = Number.isNaN(val) ? 'Sin definir' : nivel;
    }
  });

  document.getElementById('btn-limpiar-form')?.addEventListener('click', () => {
    if (studentSelect) studentSelect.value = '';
    if (nombreInput) nombreInput.value = '';
    if (docInput) docInput.value = '';
    if (acudienteInput) acudienteInput.value = '';
    if (titularEmailInput) titularEmailInput.value = FIXED_TITULAR_EMAIL;
    document.getElementById('env-logros').value = '';
    document.getElementById('env-observaciones').value = '';
    document.getElementById('env-nota').value = '4.0';
    badgeEl.className = getBadgeClassForDesempeno('Alto');
    badgeEl.textContent = 'Alto';
  });

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const user = auth.currentUser;
    if (!user || appState.teacher.rol !== 'asignatura') return;

    const nombre = truncateText(nombreInput?.value, 120);
    const rawDoc = docInput?.value.trim() || '';
    const studentDoc = sanitizeId(rawDoc);
    const acudiente = truncateText(acudienteInput?.value, 120);
    const grupo = grupoSelect?.value || '8°A';
    const asignatura = document.getElementById('env-asignatura')?.value || 'Matemáticas';
    const periodo = document.getElementById('env-periodo')?.value || 'Periodo 2';
    const docente = truncateText(document.getElementById('env-docente')?.value, 120);
    const titularEmail = FIXED_TITULAR_EMAIL;
    const nota = parseFloat(notaInput?.value || '');
    const asistenciaVal = parseInt(document.getElementById('env-asistencia')?.value || '100', 10);
    const asistencia = `${Math.min(100, Math.max(0, Number.isNaN(asistenciaVal) ? 100 : asistenciaVal))}%`;
    const logros = truncateText(document.getElementById('env-logros')?.value, 1200);
    const observaciones = truncateText(
      document.getElementById('env-observaciones')?.value,
      1200
    );

    const errs = {
      nombre: document.getElementById('env-nombre-error'),
      doc: document.getElementById('env-doc-error'),
      acudiente: document.getElementById('env-acudiente-error'),
      docente: document.getElementById('env-docente-error'),
      titular: document.getElementById('env-titular-error'),
      nota: document.getElementById('env-nota-error'),
      logros: document.getElementById('env-logros-error'),
    };
    Object.values(errs).forEach((el) => {
      if (el) el.textContent = '';
    });
    form.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));

    let isValid = true;
    if (nombre.length < 3) {
      nombreInput?.classList.add('is-invalid');
      if (errs.nombre) errs.nombre.textContent = 'Ingresa el nombre del estudiante (mín. 3 caracteres).';
      isValid = false;
    }
    if (studentDoc.length < 3 || studentDoc.length > 40) {
      docInput?.classList.add('is-invalid');
      if (errs.doc) errs.doc.textContent = 'Usa entre 3 y 40 caracteres alfanuméricos o guiones.';
      isValid = false;
    }
    if (acudiente.length < 2) {
      acudienteInput?.classList.add('is-invalid');
      if (errs.acudiente) errs.acudiente.textContent = 'Ingresa el nombre del acudiente.';
      isValid = false;
    }
    if (docente.length < 2) {
      document.getElementById('env-docente')?.classList.add('is-invalid');
      if (errs.docente) errs.docente.textContent = 'Identifica al docente remitente.';
      isValid = false;
    }
    if (!titularEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(titularEmail)) {
      titularEmailInput?.classList.add('is-invalid');
      if (errs.titular) errs.titular.textContent = 'Ingresa el correo válido del Titular destinatario.';
      isValid = false;
    }
    if (Number.isNaN(nota) || nota < 1.0 || nota > 5.0) {
      notaInput?.classList.add('is-invalid');
      if (errs.nota) errs.nota.textContent = 'La valoración debe estar entre 1.0 y 5.0.';
      isValid = false;
    }
    if (logros.length < 4) {
      document.getElementById('env-logros')?.classList.add('is-invalid');
      if (errs.logros) errs.logros.textContent = 'Describe los logros alcanzados (mín. 4 caracteres).';
      isValid = false;
    }

    if (!isValid) return;

    const submitBtn = document.getElementById('btn-submit-academico');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.querySelector('span').textContent = 'Validando destinatario...';
    }

    try {
      // Resolver UID del Titular destinatario mediante titularesLookup/{sha256(email)}
      const emailHash = await sha256Email(titularEmail);
      const lookupSnap = await getDoc(doc(db, 'titularesLookup', emailHash));

      if (!lookupSnap.exists() || !lookupSnap.data()?.uid) {
        titularEmailInput?.classList.add('is-invalid');
        if (errs.titular) {
          errs.titular.textContent =
            `El destinatario ${FIXED_TITULAR_EMAIL} aún no está registrado con rol de Titular.`;
        }
        showToast({
          title: 'Titular destinatario no registrado',
          message:
            `La cuenta ${FIXED_TITULAR_EMAIL} debe registrarse primero con el rol Titular para recibir reportes.`,
          type: 'warning',
        });
        return;
      }

      const recipientUid = lookupSnap.data().uid;

      if (submitBtn) {
        submitBtn.querySelector('span').textContent = 'Guardando en Firestore...';
      }

      const desempeno = calcularDesempeno(nota);
      const today = new Date().toISOString().slice(0, 10);
      const batch = writeBatch(db);

      const studentRef = doc(db, 'students', studentDoc);
      const existingSnap = await getDoc(studentRef);
      if (!existingSnap.exists()) {
        batch.set(studentRef, {
          studentDoc,
          fullName: nombre,
          group: grupo,
          guardianName: acudiente,
          createdByUid: user.uid,
          directorUid: recipientUid,
          directorEmail: titularEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (existingSnap.data()?.createdByUid === user.uid) {
        batch.update(studentRef, {
          fullName: nombre,
          group: grupo,
          guardianName: acudiente,
          directorEmail: titularEmail,
          updatedAt: serverTimestamp(),
        });
      }

      const recordRef = doc(collection(db, 'academicRecords'));
      batch.set(recordRef, {
        studentDoc,
        studentName: nombre,
        group: grupo,
        subject: asignatura,
        period: periodo,
        score: Number(nota.toFixed(1)),
        performance: desempeno,
        attendance: asistencia,
        achievements: logros,
        observations: observaciones,
        senderUid: user.uid,
        senderName: docente,
        recipientUid,
        recipientEmail: titularEmail,
        submissionDate: today,
        status: 'Pendiente de Revisión',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const notifRef = doc(collection(db, 'notifications'));
      batch.set(notifRef, {
        recipientUid,
        title: truncateText(`Nuevo reporte de ${asignatura} · ${grupo}`, 140),
        detail: truncateText(`${docente} envió información de ${nombre} (${periodo}).`, 300),
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      document.getElementById('env-logros').value = '';
      document.getElementById('env-observaciones').value = '';

      showToast({
        title: 'Enviado al Titular en tiempo real',
        message: `El reporte de ${asignatura} para ${nombre} se envió a ${titularEmail}.`,
        type: 'success',
      });
    } catch (error) {
      showToast({
        title: 'No se pudo enviar el registro',
        message: 'Verifica que tu cuenta sea Docente de asignatura y el destinatario sea Titular.',
        type: 'warning',
      });
      handleFirestoreError(error, OperationType.WRITE, 'academicRecords');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.querySelector('span').textContent = 'Enviar información académica';
      }
    }
  });
}
