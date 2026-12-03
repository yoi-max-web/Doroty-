import {
  auth,
  db,
  onAuthStateChanged,
  signOut,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  handleFirestoreError,
  OperationType,
} from './firebase.js';
import {
  appState,
  getAllowedRoutesForRole,
  getRoleLabel,
  resetSessionData,
  sha256Email,
  truncateText,
} from './state.js';
import { clearTemplateSession } from './driveTemplate.js';
import { closeModal, escapeHtml, openModal, showToast } from './ui.js';
import { initAuthController } from './views/auth.js';
import { renderInicioView } from './views/inicio.js';
import { renderEnviarDatosView } from './views/enviarDatos.js';
import { renderInfoRecibidaView } from './views/infoRecibida.js';
import { renderBoletinesView } from './views/boletines.js';
import { renderConfiguracionView } from './views/configuracion.js';

const authViewEl = document.getElementById('auth-view');
const appShellEl = document.getElementById('app-shell');
const viewRootEl = document.getElementById('view-root');

const sidebarEl = document.getElementById('app-sidebar');
const sidebarBackdropEl = document.getElementById('sidebar-backdrop');
const mobileMenuBtn = document.getElementById('mobile-menu-btn');

const profileMenuEl = document.getElementById('profile-menu');
const profileTriggerEl = document.getElementById('profile-trigger');
const profileDropdownEl = document.getElementById('profile-dropdown');

const notifWrapperEl = document.getElementById('notif-wrapper');
const notifTriggerEl = document.getElementById('notif-trigger');
const notifDropdownEl = document.getElementById('notif-dropdown');
const notifBadgeEl = document.getElementById('notif-badge');
const notifListEl = document.getElementById('notif-list');
const notifMarkReadBtn = document.getElementById('notif-mark-read');

const loginIntentRoleRef = { current: null };
const registrationLockRef = { current: false };
let activeUnsubscribes = [];

function clearSubscriptions() {
  activeUnsubscribes.forEach((unsub) => {
    try {
      unsub();
    } catch {
      // Ignore cleanup errors
    }
  });
  activeUnsubscribes = [];
}

function closeMobileDrawer() {
  sidebarEl?.classList.remove('is-mobile-open');
  sidebarBackdropEl?.classList.add('hidden');
  mobileMenuBtn?.setAttribute('aria-expanded', 'false');
}

function openMobileDrawer() {
  sidebarEl?.classList.add('is-mobile-open');
  sidebarBackdropEl?.classList.remove('hidden');
  mobileMenuBtn?.setAttribute('aria-expanded', 'true');
}

function closeAllPopovers() {
  profileDropdownEl?.classList.add('hidden');
  profileMenuEl?.classList.remove('is-open');
  profileTriggerEl?.setAttribute('aria-expanded', 'false');

  notifDropdownEl?.classList.add('hidden');
  notifTriggerEl?.setAttribute('aria-expanded', 'false');
}

function applyRoleNavigationVisibility(rol) {
  document.querySelectorAll('[data-roles]').forEach((el) => {
    const allowed = (el.getAttribute('data-roles') || '')
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
    el.classList.toggle('hidden', !allowed.includes(rol));
  });
}

function getFirstName(fullName) {
  const cleaned = String(fullName || '').trim().replace(/^Prof\.\s*/i, '');
  if (!cleaned) return 'Docente';
  return cleaned.split(/\s+/)[0] || 'Docente';
}

function syncTopbarProfile() {
  const greetingEl = document.getElementById('topbar-greeting');
  const nameEl = document.getElementById('dropdown-teacher-name');
  const roleEl = document.getElementById('dropdown-teacher-role');
  const roleLabel = getRoleLabel(appState.teacher.rol);
  const displayName = appState.teacher.nombreCompleto || 'Docente';
  const firstName = getFirstName(displayName);

  if (greetingEl) {
    greetingEl.textContent = appState.preferences.mostrarSaludoPersonalizado
      ? `Hola, ${firstName}`
      : 'Hola, Docente';
  }
  if (nameEl) nameEl.textContent = displayName;
  if (roleEl) {
    roleEl.textContent = `${roleLabel} · Grupo ${appState.teacher.grupoAsignado}`;
  }
}

function renderNotifications() {
  const unreadCount = appState.notifications.filter((n) => !n.leida).length;
  if (notifBadgeEl) {
    notifBadgeEl.textContent = String(unreadCount);
    notifBadgeEl.classList.toggle('hidden', unreadCount === 0);
  }

  if (!notifListEl) return;
  if (appState.notifications.length === 0) {
    notifListEl.innerHTML = `<p style="padding:14px 12px;margin:0;font-size:0.84rem;color:var(--text-muted);text-align:center;">Sin notificaciones recientes.</p>`;
    return;
  }

  notifListEl.innerHTML = appState.notifications
    .map(
      (n) => `
      <div class="notif-item ${n.leida ? '' : 'is-unread'}">
        <p class="notif-item__title">${escapeHtml(n.titulo)}</p>
        <p class="notif-item__meta">${escapeHtml(n.detalle)} · ${escapeHtml(n.tiempo)}</p>
      </div>
    `
    )
    .join('');
}

function renderActiveRoute() {
  if (appState.screen !== 'dashboard' || !viewRootEl) return;

  const allowedRoutes = getAllowedRoutesForRole(appState.teacher.rol);
  if (!allowedRoutes.includes(appState.currentRoute)) {
    appState.currentRoute = 'inicio';
  }

  switch (appState.currentRoute) {
    case 'inicio':
      renderInicioView(viewRootEl, { navigateTo });
      break;
    case 'enviar-datos':
      renderEnviarDatosView(viewRootEl, { navigateTo });
      break;
    case 'informacion-recibida':
      renderInfoRecibidaView(viewRootEl, { navigateTo });
      break;
    case 'boletines':
      renderBoletinesView(viewRootEl, { navigateTo });
      break;
    case 'configuracion':
      renderConfiguracionView(viewRootEl, { syncTopbarProfile });
      break;
    default:
      renderInicioView(viewRootEl, { navigateTo });
  }
}

function navigateTo(route) {
  const allowedRoutes = getAllowedRoutesForRole(appState.teacher.rol);
  const safeRoute = allowedRoutes.includes(route) ? route : 'inicio';

  if (route !== safeRoute) {
    showToast({
      title: 'Acceso restringido por rol',
      message: `Esta sección no corresponde al rol ${getRoleLabel(appState.teacher.rol)}.`,
      type: 'warning',
    });
  }

  appState.currentRoute = safeRoute;
  closeAllPopovers();
  closeMobileDrawer();

  document.querySelectorAll('.sidebar__item[data-route]').forEach((item) => {
    const active = item.getAttribute('data-route') === safeRoute;
    item.classList.toggle('is-active', active);
    item.setAttribute('aria-current', active ? 'page' : 'false');
  });

  renderActiveRoute();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function askTitularCodeForGoogleSignup(user) {
  return new Promise((resolve) => {
    let settled = false;

    openModal({
      title: 'Verificación de Titular',
      bodyHtml: `
        <p style="margin:0 0 14px;color:var(--text-secondary);font-size:0.92rem;">
          Para crear tu cuenta con rol <strong>Titular</strong> usando Google, ingresa el código institucional de titular.
        </p>
        <form id="google-titular-code-form" class="form-fields-stack">
          <div class="form-group">
            <label class="form-label" for="google-titular-code">Código de titular</label>
            <input id="google-titular-code" type="password" class="form-control" placeholder="Ingresa el código de titular" required />
            <span id="google-titular-error" class="field-error"></span>
          </div>
          <div class="form-actions-bar" style="margin-top:8px;">
            <button type="button" class="btn btn-soft btn-sm" id="google-titular-cancel">Cancelar</button>
            <button type="submit" class="btn btn-primary btn-sm" id="google-titular-submit">Validar y continuar</button>
          </div>
        </form>
      `,
    });

    const cancelAndCleanup = async () => {
      if (settled) return;
      settled = true;
      closeModal();
      await signOut(auth);
      resolve(null);
    };

    document.getElementById('google-titular-cancel')?.addEventListener('click', cancelAndCleanup);
    document.getElementById('active-modal-close')?.addEventListener('click', cancelAndCleanup);

    document.getElementById('google-titular-code-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const codeInput = document.getElementById('google-titular-code');
      const errEl = document.getElementById('google-titular-error');
      const submitBtn = document.getElementById('google-titular-submit');
      const codigoTitular = codeInput?.value.trim() || '';

      if (!codigoTitular) {
        if (errEl) errEl.textContent = 'Ingresa el código de titular.';
        return;
      }

      if (submitBtn) submitBtn.disabled = true;

      const fullName = truncateText(
        user.displayName || user.email?.split('@')[0] || 'Titular',
        120
      );

      try {
        const profileData = {
          uid: user.uid,
          fullName,
          email: truncateText(user.email || '', 160),
          rol: 'titular',
          codigoTitular,
          assignedGroup: '8°A',
          mainSubject: 'Matemáticas',
          preferences: {
            lecturaAmplia: false,
            mostrarSaludoPersonalizado: true,
            periodoActivo: 'Periodo 2',
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        await setDoc(doc(db, 'usuarios', user.uid), profileData);

        if (user.email) {
          const emailHash = await sha256Email(user.email);
          await setDoc(doc(db, 'titularesLookup', emailHash), {
            uid: user.uid,
            nombre: fullName,
            grupoAsignado: '8°A',
            updatedAt: serverTimestamp(),
          });
        }

        settled = true;
        closeModal();
        resolve(profileData);
      } catch (error) {
        if (submitBtn) submitBtn.disabled = false;
        const isPermDenied =
          error?.code === 'permission-denied' ||
          String(error?.message || '').includes('permission');
        if (errEl) {
          errEl.textContent = isPermDenied
            ? 'Código de titular incorrecto. Verifica e intenta de nuevo.'
            : 'No se pudo validar el código.';
        }
      }
    });
  });
}

function askRoleForFirstGoogleSignup(user) {
  return new Promise((resolve) => {
    let settled = false;
    let selectedRol = 'asignatura';

    openModal({
      title: 'Completa tu registro',
      bodyHtml: `
        <p style="margin:0 0 12px;color:var(--text-secondary);font-size:0.92rem;">
          Es tu primer ingreso con Google. Elige tu tipo de cuenta para continuar:
        </p>
        <div class="role-selector" role="radiogroup" aria-label="Tipo de cuenta" style="margin-bottom:14px;">
          <button type="button" id="g-role-asignatura" class="role-option is-selected" role="radio" aria-checked="true">
            <span>Docente de asignatura</span>
          </button>
          <button type="button" id="g-role-titular" class="role-option" role="radio" aria-checked="false">
            <span>Titular</span>
          </button>
        </div>
        <form id="google-role-form" class="form-fields-stack">
          <div class="form-group hidden" id="google-role-code-group">
            <label class="form-label" for="google-role-code">Código de titular</label>
            <input id="google-role-code" type="password" class="form-control" placeholder="Ingresa el código de titular" />
            <span id="google-role-error" class="field-error"></span>
          </div>
          <div class="form-actions-bar" style="margin-top:8px;">
            <button type="button" class="btn btn-soft btn-sm" id="google-role-cancel">Cancelar</button>
            <button type="submit" class="btn btn-primary btn-sm" id="google-role-submit">Continuar</button>
          </div>
        </form>
      `,
    });

    const btnAsig = document.getElementById('g-role-asignatura');
    const btnTit = document.getElementById('g-role-titular');
    const codeGroup = document.getElementById('google-role-code-group');
    const errEl = document.getElementById('google-role-error');

    const updateModalRole = (rol) => {
      selectedRol = rol;
      const isTit = rol === 'titular';
      btnAsig?.classList.toggle('is-selected', !isTit);
      btnAsig?.setAttribute('aria-checked', String(!isTit));
      btnTit?.classList.toggle('is-selected', isTit);
      btnTit?.setAttribute('aria-checked', String(isTit));
      codeGroup?.classList.toggle('hidden', !isTit);
      if (!isTit && errEl) errEl.textContent = '';
    };

    btnAsig?.addEventListener('click', () => updateModalRole('asignatura'));
    btnTit?.addEventListener('click', () => updateModalRole('titular'));

    const cancelAndCleanup = async () => {
      if (settled) return;
      settled = true;
      closeModal();
      await signOut(auth);
      resolve(null);
    };

    document.getElementById('google-role-cancel')?.addEventListener('click', cancelAndCleanup);
    document.getElementById('active-modal-close')?.addEventListener('click', cancelAndCleanup);

    document.getElementById('google-role-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const codeInput = document.getElementById('google-role-code');
      const submitBtn = document.getElementById('google-role-submit');
      const codigoTitular = codeInput?.value.trim() || '';

      if (selectedRol === 'titular' && !codigoTitular) {
        if (errEl) errEl.textContent = 'Ingresa el código de titular.';
        return;
      }

      if (submitBtn) submitBtn.disabled = true;

      const fullName = truncateText(
        user.displayName || user.email?.split('@')[0] || 'Docente',
        120
      );

      const profileData = {
        uid: user.uid,
        fullName,
        email: truncateText(user.email || '', 160),
        rol: selectedRol,
        assignedGroup: '8°A',
        mainSubject: 'Matemáticas',
        preferences: {
          lecturaAmplia: false,
          mostrarSaludoPersonalizado: true,
          periodoActivo: 'Periodo 2',
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (selectedRol === 'titular') {
        profileData.codigoTitular = codigoTitular;
      }

      try {
        await setDoc(doc(db, 'usuarios', user.uid), profileData);

        if (selectedRol === 'titular' && user.email) {
          const emailHash = await sha256Email(user.email);
          await setDoc(doc(db, 'titularesLookup', emailHash), {
            uid: user.uid,
            nombre: fullName,
            grupoAsignado: '8°A',
            updatedAt: serverTimestamp(),
          });
        }

        settled = true;
        closeModal();
        resolve(profileData);
      } catch (error) {
        if (submitBtn) submitBtn.disabled = false;
        const isPermDenied =
          error?.code === 'permission-denied' ||
          String(error?.message || '').includes('permission');
        if (errEl) {
          errEl.textContent = isPermDenied
            ? 'Código de titular incorrecto. Verifica e intenta de nuevo.'
            : 'No se pudo completar el registro.';
        }
      }
    });
  });
}

async function resolveUserProfileAndRole(user) {
  const userRef = doc(db, 'usuarios', user.uid);
  const path = `usuarios/${user.uid}`;
  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }

  const intentRole = loginIntentRoleRef.current;

  if (!snap.exists()) {
    // Primer ingreso (por ejemplo con Google) sin documento previo en usuarios/{uid}
    if (!intentRole) {
      return await askRoleForFirstGoogleSignup(user);
    }

    if (intentRole === 'titular') {
      const created = await askTitularCodeForGoogleSignup(user);
      if (!created) return null;
      return created;
    }

    const fullName = truncateText(
      user.displayName || user.email?.split('@')[0] || 'Docente',
      120
    );
    const profileData = {
      uid: user.uid,
      fullName,
      email: truncateText(user.email || '', 160),
      rol: 'asignatura',
      assignedGroup: '8°A',
      mainSubject: 'Matemáticas',
      preferences: {
        lecturaAmplia: false,
        mostrarSaludoPersonalizado: true,
        periodoActivo: 'Periodo 2',
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(userRef, profileData);
    return profileData;
  }

  const data = snap.data();

  // Asegurar que todo Titular esté indexado en titularesLookup para recibir reportes
  if (data.rol === 'titular' && data.email) {
    try {
      const emailHash = await sha256Email(data.email);
      await setDoc(doc(db, 'titularesLookup', emailHash), {
        uid: user.uid,
        nombre: data.fullName || user.displayName || 'Titular',
        grupoAsignado: data.assignedGroup || '8°A',
        updatedAt: serverTimestamp(),
      });
    } catch {
      // No bloquear acceso si ya existe
    }
  }

  return data;
}

function attachRealtimeListeners(user, rol) {
  clearSubscriptions();

  const studentBuckets = { owned: new Map(), directed: new Map() };
  const recordBuckets = { sent: new Map(), received: new Map() };

  function syncMergedStudents() {
    const merged = new Map([...studentBuckets.owned, ...studentBuckets.directed]);
    appState.students = Array.from(merged.values()).sort((a, b) =>
      a.nombre.localeCompare(b.nombre, 'es')
    );
    if (
      appState.currentRoute === 'boletines' ||
      appState.currentRoute === 'enviar-datos'
    ) {
      renderActiveRoute();
    }
  }

  function syncMergedRecords() {
    const merged = new Map([...recordBuckets.sent, ...recordBuckets.received]);
    appState.records = Array.from(merged.values()).sort((a, b) =>
      String(b.fechaEnvio).localeCompare(String(a.fechaEnvio))
    );
    if (
      appState.currentRoute === 'inicio' ||
      appState.currentRoute === 'informacion-recibida' ||
      appState.currentRoute === 'boletines'
    ) {
      renderActiveRoute();
    }
  }

  function mapStudentDoc(docSnap) {
    const d = docSnap.data();
    return {
      id: d.studentDoc || docSnap.id,
      nombre: d.fullName,
      grupo: d.group,
      acudiente: d.guardianName,
      createdByUid: d.createdByUid,
      directorUid: d.directorUid,
      directorEmail: d.directorEmail,
    };
  }

  function mapRecordDoc(docSnap) {
    const d = docSnap.data();
    return {
      id: docSnap.id,
      estudianteId: d.studentDoc,
      estudianteNombre: d.studentName,
      grupo: d.group,
      asignatura: d.subject,
      periodo: d.period,
      nota: Number(d.score),
      desempeno: d.performance,
      asistencia: d.attendance,
      logros: d.achievements,
      observaciones: d.observations,
      senderUid: d.senderUid,
      docenteRemitente: d.senderName,
      recipientUid: d.recipientUid,
      recipientEmail: d.recipientEmail,
      fechaEnvio: d.submissionDate,
      estado: d.status,
    };
  }

  // 1. Perfil y rol en usuarios/{uid}
  const userPath = `usuarios/${user.uid}`;
  activeUnsubscribes.push(
    onSnapshot(
      doc(db, 'usuarios', user.uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        appState.teacher = {
          uid: d.uid,
          nombreCompleto: d.fullName,
          correo: d.email,
          rol: d.rol,
          grupoAsignado: d.assignedGroup,
          asignatura: d.mainSubject,
        };
        if (d.preferences) {
          appState.preferences = { ...d.preferences };
          appState.boletinSelection.periodo = d.preferences.periodoActivo || 'Periodo 2';
          document.documentElement.classList.toggle(
            'high-legibility',
            Boolean(d.preferences.lecturaAmplia)
          );
        }
        applyRoleNavigationVisibility(d.rol);
        syncTopbarProfile();
        if (appState.currentRoute === 'configuracion') {
          renderActiveRoute();
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, userPath)
    )
  );

  // 2. Estudiantes y registros según rol
  if (rol === 'asignatura') {
    activeUnsubscribes.push(
      onSnapshot(
        query(collection(db, 'students'), where('createdByUid', '==', user.uid)),
        (snap) => {
          studentBuckets.owned.clear();
          snap.forEach((docSnap) => {
            studentBuckets.owned.set(docSnap.id, mapStudentDoc(docSnap));
          });
          syncMergedStudents();
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'students')
      )
    );

    activeUnsubscribes.push(
      onSnapshot(
        query(collection(db, 'academicRecords'), where('senderUid', '==', user.uid)),
        (snap) => {
          recordBuckets.sent.clear();
          snap.forEach((docSnap) => {
            recordBuckets.sent.set(docSnap.id, mapRecordDoc(docSnap));
          });
          syncMergedRecords();
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'academicRecords')
      )
    );
  } else {
    activeUnsubscribes.push(
      onSnapshot(
        query(collection(db, 'students'), where('directorUid', '==', user.uid)),
        (snap) => {
          studentBuckets.directed.clear();
          snap.forEach((docSnap) => {
            studentBuckets.directed.set(docSnap.id, mapStudentDoc(docSnap));
          });
          syncMergedStudents();
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'students')
      )
    );

    activeUnsubscribes.push(
      onSnapshot(
        query(collection(db, 'academicRecords'), where('recipientUid', '==', user.uid)),
        (snap) => {
          recordBuckets.received.clear();
          snap.forEach((docSnap) => {
            recordBuckets.received.set(docSnap.id, mapRecordDoc(docSnap));
          });
          syncMergedRecords();
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'academicRecords')
      )
    );
  }

  // 3. Notificaciones del usuario
  activeUnsubscribes.push(
    onSnapshot(
      query(collection(db, 'notifications'), where('recipientUid', '==', user.uid)),
      (snap) => {
        const list = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const ts = d.createdAt?.toDate ? d.createdAt.toDate() : null;
          list.push({
            id: docSnap.id,
            titulo: d.title,
            detalle: d.detail,
            leida: Boolean(d.read),
            tiempo: ts
              ? ts.toLocaleDateString('es-CO', { month: 'short', day: 'numeric' })
              : 'Reciente',
            ms: ts ? ts.getTime() : 0,
          });
        });
        appState.notifications = list.sort((a, b) => b.ms - a.ms).slice(0, 15);
        renderNotifications();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'notifications')
    )
  );
}

function showDashboard(rol) {
  appState.screen = 'dashboard';
  authViewEl?.classList.add('hidden');
  appShellEl?.classList.remove('hidden');
  applyRoleNavigationVisibility(rol);
  syncTopbarProfile();
  renderNotifications();
  navigateTo('inicio');
}

function showAuthScreen() {
  clearSubscriptions();
  clearTemplateSession();
  resetSessionData();
  closeAllPopovers();
  closeMobileDrawer();
  appState.screen = 'auth';
  appShellEl?.classList.add('hidden');
  authViewEl?.classList.remove('hidden');
}

async function enterSessionForUser(user) {
  const profile = await resolveUserProfileAndRole(user);
  if (!profile) return;

  loginIntentRoleRef.current = null;
  appState.user = user;
  appState.teacher = {
    uid: user.uid,
    nombreCompleto: profile.fullName || user.displayName || user.email || 'Docente',
    correo: profile.email || user.email || '',
    rol: profile.rol,
    grupoAsignado: profile.assignedGroup || '8°A',
    asignatura: profile.mainSubject || 'Matemáticas',
  };
  if (profile.preferences) {
    appState.preferences = { ...profile.preferences };
  }

  attachRealtimeListeners(user, profile.rol);
  showDashboard(profile.rol);
}

async function logoutToAuth() {
  loginIntentRoleRef.current = null;
  try {
    await signOut(auth);
    showToast({
      title: 'Sesión cerrada',
      message: 'Has salido del panel institucional de EduReport.',
      type: 'info',
    });
  } catch {
    showAuthScreen();
  }
}

initAuthController({
  loginIntentRoleRef,
  registrationLockRef,
  onRegistrationReady: async (user) => {
    await enterSessionForUser(user);
  },
});

// Mantener sesión y rol automáticamente al recargar la página
onAuthStateChanged(auth, async (user) => {
  appState.authReady = true;

  if (registrationLockRef.current) {
    return;
  }

  if (user) {
    await enterSessionForUser(user);
  } else {
    clearTemplateSession();
    showAuthScreen();
  }
});

// Navegación del menú lateral
document.querySelectorAll('.sidebar__item[data-route]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const route = btn.getAttribute('data-route');
    if (route) navigateTo(route);
  });
});

// Botones de cerrar sesión
document.getElementById('sidebar-logout-btn')?.addEventListener('click', logoutToAuth);
document.getElementById('topbar-logout-btn')?.addEventListener('click', logoutToAuth);

// Menú móvil
mobileMenuBtn?.addEventListener('click', () => {
  const isOpen = sidebarEl?.classList.contains('is-mobile-open');
  if (isOpen) closeMobileDrawer();
  else openMobileDrawer();
});
sidebarBackdropEl?.addEventListener('click', closeMobileDrawer);

// Menú desplegable de perfil
profileTriggerEl?.addEventListener('click', (event) => {
  event.stopPropagation();
  const isHidden = profileDropdownEl?.classList.contains('hidden');
  closeAllPopovers();
  if (isHidden) {
    profileDropdownEl?.classList.remove('hidden');
    profileMenuEl?.classList.add('is-open');
    profileTriggerEl.setAttribute('aria-expanded', 'true');
  }
});

profileDropdownEl?.querySelectorAll('[data-profile-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const action = btn.getAttribute('data-profile-action');
    if (action === 'logout') logoutToAuth();
    else if (action) navigateTo(action);
  });
});

// Menú desplegable de notificaciones
notifTriggerEl?.addEventListener('click', (event) => {
  event.stopPropagation();
  const isHidden = notifDropdownEl?.classList.contains('hidden');
  closeAllPopovers();
  if (isHidden) {
    notifDropdownEl?.classList.remove('hidden');
    notifTriggerEl.setAttribute('aria-expanded', 'true');
  }
});

notifMarkReadBtn?.addEventListener('click', async () => {
  const unread = appState.notifications.filter((n) => !n.leida);
  for (const n of unread) {
    const path = `notifications/${n.id}`;
    try {
      await updateDoc(doc(db, 'notifications', n.id), {
        read: true,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
});

// Cierre global de popovers al hacer clic fuera
document.addEventListener('click', (event) => {
  if (
    !profileMenuEl?.contains(event.target) &&
    !notifWrapperEl?.contains(event.target)
  ) {
    closeAllPopovers();
  }
});
