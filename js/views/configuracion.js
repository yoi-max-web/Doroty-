import { GRUPOS, ASIGNATURAS, PERIODOS } from '../data.js';
import {
  auth,
  db,
  doc,
  setDoc,
  updateDoc,
  serverTimestamp,
  handleFirestoreError,
  OperationType,
} from '../firebase.js';
import { appState, getRoleLabel, sha256Email, truncateText } from '../state.js';
import { escapeHtml, showToast } from '../ui.js';

export function renderConfiguracionView(container, { syncTopbarProfile }) {
  const initials =
    appState.teacher.nombreCompleto
      .replace(/^Prof\.\s*/i, '')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('') || 'DB';

  const rolLegible = getRoleLabel(appState.teacher.rol);

  async function savePreferences(nextPrefs) {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const path = `usuarios/${uid}`;
    try {
      await updateDoc(doc(db, 'usuarios', uid), {
        preferences: nextPrefs,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  container.innerHTML = `
    <div class="view-animate">
      <div class="page-header">
        <div>
          <h1 class="page-header__title">Configuración del Perfil</h1>
          <p class="page-header__subtitle">
            Administra tu información institucional y preferencias visuales sincronizadas con Firestore.
          </p>
        </div>
      </div>

      <div class="settings-grid">
        <!-- Perfil e información de cuenta -->
        <section class="ed-card settings-card">
          <div class="profile-banner-card">
            <div class="profile-banner-card__avatar">${escapeHtml(initials)}</div>
            <div>
              <h2 style="margin:0 0 3px;font-size:1.15rem;color:var(--azul-institucional);">
                ${escapeHtml(appState.teacher.nombreCompleto || 'Docente')}
              </h2>
              <p style="margin:0;font-size:0.86rem;color:var(--text-secondary);">
                ${escapeHtml(rolLegible)} · Grupo ${escapeHtml(appState.teacher.grupoAsignado)} · ${escapeHtml(appState.teacher.correo)}
              </p>
            </div>
          </div>

          <form id="settings-profile-form" class="form-fields-stack">
            <div class="form-group">
              <label class="form-label" for="cfg-nombre">Nombre completo</label>
              <input id="cfg-nombre" type="text" class="form-control" maxlength="120" value="${escapeHtml(appState.teacher.nombreCompleto)}" required />
            </div>

            <div class="form-fields-2col">
              <div class="form-group">
                <label class="form-label" for="cfg-correo">Correo institucional</label>
                <input id="cfg-correo" type="email" class="form-control" value="${escapeHtml(appState.teacher.correo)}" disabled />
              </div>

              <div class="form-group">
                <label class="form-label" for="cfg-rol-display">Rol asignado</label>
                <input id="cfg-rol-display" type="text" class="form-control" value="${escapeHtml(rolLegible)}" disabled />
              </div>
            </div>

            <div class="form-fields-2col">
              <div class="form-group">
                <label class="form-label" for="cfg-grupo">Grupo asociado</label>
                <select id="cfg-grupo" class="form-control">
                  ${GRUPOS.map(
                    (g) =>
                      `<option value="${escapeHtml(g)}" ${
                        g === appState.teacher.grupoAsignado ? 'selected' : ''
                      }>${escapeHtml(g)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" for="cfg-asignatura">Asignatura principal</label>
                <select id="cfg-asignatura" class="form-control">
                  ${ASIGNATURAS.map(
                    (a) =>
                      `<option value="${escapeHtml(a)}" ${
                        a === appState.teacher.asignatura ? 'selected' : ''
                      }>${escapeHtml(a)}</option>`
                  ).join('')}
                </select>
              </div>
            </div>

            <div class="form-actions-bar" style="margin-top:8px;">
              <button type="submit" id="cfg-save-btn" class="btn btn-primary">Guardar cambios de perfil</button>
            </div>
          </form>
        </section>

        <!-- Preferencias visuales básicas -->
        <section class="ed-card settings-card">
          <h2 class="form-section-title">
            <span class="form-section-title__icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </span>
            <span>Preferencias visuales</span>
          </h2>

          <div class="toggle-row">
            <div>
              <p class="toggle-row__title">Lectura ampliada para mayor comodidad</p>
              <p class="toggle-row__desc">Aumenta ligeramente el tamaño de textos y filas en tablas.</p>
            </div>
            <label class="switch">
              <input type="checkbox" id="pref-legibility" ${appState.preferences.lecturaAmplia ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </label>
          </div>

          <div class="toggle-row">
            <div>
              <p class="toggle-row__title">Mostrar mi primer nombre en el saludo</p>
              <p class="toggle-row__desc">Muestra tu primer nombre junto a «Hola» en la barra superior.</p>
            </div>
            <label class="switch">
              <input type="checkbox" id="pref-saludo" ${appState.preferences.mostrarSaludoPersonalizado ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </label>
          </div>

          <div class="form-group" style="margin-top:16px;">
            <label class="form-label" for="pref-periodo">Periodo académico predeterminado</label>
            <select id="pref-periodo" class="form-control">
              ${PERIODOS.map(
                (p) =>
                  `<option value="${escapeHtml(p)}" ${
                    p === appState.preferences.periodoActivo ? 'selected' : ''
                  }>${escapeHtml(p)}</option>`
              ).join('')}
            </select>
          </div>
        </section>
      </div>
    </div>
  `;

  document.getElementById('settings-profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const uid = auth.currentUser?.uid;
    if (!uid) return;

    const fullName = truncateText(document.getElementById('cfg-nombre')?.value, 120);
    if (fullName.length < 2) {
      showToast({
        title: 'Nombre inválido',
        message: 'Ingresa al menos 2 caracteres para tu nombre.',
        type: 'warning',
      });
      return;
    }

    const assignedGroup =
      document.getElementById('cfg-grupo')?.value || appState.teacher.grupoAsignado;
    const mainSubject =
      document.getElementById('cfg-asignatura')?.value || appState.teacher.asignatura;

    const saveBtn = document.getElementById('cfg-save-btn');
    if (saveBtn) saveBtn.disabled = true;

    const path = `usuarios/${uid}`;
    try {
      await updateDoc(doc(db, 'usuarios', uid), {
        fullName,
        assignedGroup,
        mainSubject,
        updatedAt: serverTimestamp(),
      });

      if (appState.teacher.rol === 'titular' && appState.teacher.correo) {
        const emailHash = await sha256Email(appState.teacher.correo);
        await setDoc(doc(db, 'titularesLookup', emailHash), {
          uid,
          nombre: fullName,
          grupoAsignado: assignedGroup,
          updatedAt: serverTimestamp(),
        });
      }

      appState.teacher.nombreCompleto = fullName;
      appState.teacher.grupoAsignado = assignedGroup;
      appState.teacher.asignatura = mainSubject;
      syncTopbarProfile?.();

      showToast({
        title: 'Perfil guardado en Firestore',
        message: 'Tus datos institucionales se actualizaron correctamente.',
        type: 'success',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  document.getElementById('pref-legibility')?.addEventListener('change', async (e) => {
    appState.preferences.lecturaAmplia = e.target.checked;
    document.documentElement.classList.toggle('high-legibility', e.target.checked);
    await savePreferences({ ...appState.preferences });
    showToast({
      title: 'Preferencia visual guardada',
      message: e.target.checked
        ? 'Modo de lectura ampliada activado.'
        : 'Tamaño de lectura estándar restaurado.',
      type: 'info',
    });
  });

  document.getElementById('pref-saludo')?.addEventListener('change', async (e) => {
    appState.preferences.mostrarSaludoPersonalizado = e.target.checked;
    syncTopbarProfile?.();
    await savePreferences({ ...appState.preferences });
  });

  document.getElementById('pref-periodo')?.addEventListener('change', async (e) => {
    appState.preferences.periodoActivo = e.target.value;
    appState.boletinSelection.periodo = e.target.value;
    await savePreferences({ ...appState.preferences });
    showToast({
      title: 'Periodo predeterminado actualizado',
      message: `Se utilizará ${e.target.value} en formularios y boletines.`,
      type: 'info',
    });
  });
}
