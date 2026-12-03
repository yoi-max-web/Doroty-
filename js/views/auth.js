import {
  auth,
  db,
  googleProvider,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  doc,
  setDoc,
  serverTimestamp,
} from '../firebase.js';
import { setDriveAccessToken } from '../driveTemplate.js';
import { appState, sha256Email, truncateText } from '../state.js';
import { openModal, closeModal, showToast, escapeHtml } from '../ui.js';

const EYE_OPEN_SVG = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
`;

const EYE_CLOSED_SVG = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </svg>
`;

function mapAuthErrorMessage(error) {
  const code = error?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos.';
    case 'auth/email-already-in-use':
      return 'Este correo ya se encuentra registrado.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/operation-not-allowed':
      return 'El inicio con correo y contraseña aún no está habilitado en Firebase Console. Usa «Ingresar con Google» o activa Correo/Contraseña en Authentication > Sign-in method.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de acceso con Google antes de completar el ingreso.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos seguidos. Espera unos minutos e intenta de nuevo.';
    default:
      return error?.message || 'No fue posible completar la autenticación.';
  }
}

export function showAuthFeedback(message, type = 'error') {
  const feedback = document.getElementById('login-feedback');
  if (!feedback) return;
  feedback.className = `auth-feedback-banner auth-feedback-banner--${type}`;
  feedback.textContent = message;
}

export function initAuthController({ loginIntentRoleRef, registrationLockRef, onRegistrationReady }) {
  const tabLogin = document.getElementById('tab-btn-login');
  const tabRegister = document.getElementById('tab-btn-register');
  const panelLogin = document.getElementById('panel-login');
  const panelRegister = document.getElementById('panel-register');
  const btnToRegister = document.getElementById('btn-switch-to-register');
  const btnToLogin = document.getElementById('btn-switch-to-login');
  const btnForgot = document.getElementById('btn-forgot-password');
  const btnGoogleLogin = document.getElementById('btn-google-login');

  const roleBtnAsignatura = document.getElementById('role-btn-asignatura');
  const roleBtnTitular = document.getElementById('role-btn-titular');
  const titularCodeGroup = document.getElementById('reg-titular-code-group');

  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');

  function setSelectedRole(role) {
    appState.selectedAuthRole = role;
    const isTitular = role === 'titular';

    roleBtnAsignatura?.classList.toggle('is-selected', !isTitular);
    roleBtnAsignatura?.setAttribute('aria-checked', String(!isTitular));
    roleBtnTitular?.classList.toggle('is-selected', isTitular);
    roleBtnTitular?.setAttribute('aria-checked', String(isTitular));

    titularCodeGroup?.classList.toggle('hidden', !isTitular);
    const codeErr = document.getElementById('reg-titular-code-error');
    if (!isTitular && codeErr) codeErr.textContent = '';

    document.getElementById('login-feedback')?.classList.add('hidden');
    document.getElementById('register-feedback')?.classList.add('hidden');
  }

  roleBtnAsignatura?.addEventListener('click', () => setSelectedRole('asignatura'));
  roleBtnTitular?.addEventListener('click', () => setSelectedRole('titular'));

  function setActiveTab(tab) {
    appState.authTab = tab;
    const isLogin = tab === 'login';

    tabLogin?.classList.toggle('is-active', isLogin);
    tabLogin?.setAttribute('aria-selected', String(isLogin));
    tabRegister?.classList.toggle('is-active', !isLogin);
    tabRegister?.setAttribute('aria-selected', String(!isLogin));

    panelLogin?.classList.toggle('hidden', !isLogin);
    panelRegister?.classList.toggle('hidden', isLogin);
  }

  tabLogin?.addEventListener('click', () => setActiveTab('login'));
  tabRegister?.addEventListener('click', () => setActiveTab('register'));
  btnToRegister?.addEventListener('click', () => setActiveTab('register'));
  btnToLogin?.addEventListener('click', () => setActiveTab('login'));

  // Mostrar / ocultar contraseña y código
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    const inputId = btn.getAttribute('data-toggle-password');
    const input = document.getElementById(inputId);
    btn.innerHTML = EYE_CLOSED_SVG;

    btn.addEventListener('click', () => {
      if (!input) return;
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      btn.innerHTML = isPassword ? EYE_OPEN_SVG : EYE_CLOSED_SVG;
      btn.setAttribute(
        'aria-label',
        isPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
      );
    });
  });

  // Acceso con Google respetando el rol elegido
  btnGoogleLogin?.addEventListener('click', async () => {
    const feedback = document.getElementById('login-feedback');
    feedback?.classList.add('hidden');
    btnGoogleLogin.disabled = true;
    const span = btnGoogleLogin.querySelector('span');
    if (span) span.textContent = 'Conectando con Google...';

    loginIntentRoleRef.current = null;

    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setDriveAccessToken(credential.accessToken);
      }
    } catch (error) {
      loginIntentRoleRef.current = null;
      if (feedback) {
        feedback.className = 'auth-feedback-banner auth-feedback-banner--error';
        feedback.textContent = mapAuthErrorMessage(error);
      }
    } finally {
      btnGoogleLogin.disabled = false;
      if (span) span.textContent = 'Ingresar con Google';
    }
  });

  // Inicio de sesión con Correo / Contraseña
  loginForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const emailInput = document.getElementById('login-email');
    const passInput = document.getElementById('login-password');
    const emailBox = document.getElementById('login-email-box');
    const passBox = document.getElementById('login-password-box');
    const emailErr = document.getElementById('login-email-error');
    const passErr = document.getElementById('login-password-error');
    const feedback = document.getElementById('login-feedback');
    const submitBtn = document.getElementById('btn-login-submit');

    const emailVal = emailInput?.value.trim() || '';
    const passVal = passInput?.value || '';

    emailBox?.classList.remove('is-invalid');
    passBox?.classList.remove('is-invalid');
    if (emailErr) emailErr.textContent = '';
    if (passErr) passErr.textContent = '';
    feedback?.classList.add('hidden');

    let valid = true;
    if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      emailBox?.classList.add('is-invalid');
      if (emailErr) emailErr.textContent = 'Ingresa un correo institucional válido.';
      valid = false;
    }
    if (passVal.length < 6) {
      passBox?.classList.add('is-invalid');
      if (passErr) passErr.textContent = 'La contraseña debe tener al menos 6 caracteres.';
      valid = false;
    }

    if (!valid) return;

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.querySelector('span').textContent = 'Verificando...';
    }

    loginIntentRoleRef.current = null;

    try {
      await signInWithEmailAndPassword(auth, emailVal, passVal);
    } catch (error) {
      loginIntentRoleRef.current = null;
      if (feedback) {
        feedback.className = 'auth-feedback-banner auth-feedback-banner--error';
        feedback.textContent = mapAuthErrorMessage(error);
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.querySelector('span').textContent = 'Ingresar';
      }
    }
  });

  // Registro con validación en Firestore del código de titular (sin código en JS)
  registerForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const nameInput = document.getElementById('reg-fullname');
    const areaInput = document.getElementById('reg-area');
    const groupInput = document.getElementById('reg-group');
    const codeInput = document.getElementById('reg-titular-code');
    const emailInput = document.getElementById('reg-email');
    const passInput = document.getElementById('reg-password');

    const nameErr = document.getElementById('reg-fullname-error');
    const codeErr = document.getElementById('reg-titular-code-error');
    const emailErr = document.getElementById('reg-email-error');
    const passErr = document.getElementById('reg-password-error');
    const feedback = document.getElementById('register-feedback');
    const submitBtn = registerForm.querySelector('button[type="submit"]');

    document
      .querySelectorAll('#register-form .auth-input-box')
      .forEach((box) => box.classList.remove('is-invalid'));
    if (nameErr) nameErr.textContent = '';
    if (codeErr) codeErr.textContent = '';
    if (emailErr) emailErr.textContent = '';
    if (passErr) passErr.textContent = '';
    feedback?.classList.add('hidden');

    const selectedRol = appState.selectedAuthRole;
    const fullName = truncateText(nameInput?.value, 120);
    const mainSubject = areaInput?.value || 'Matemáticas';
    const assignedGroup = groupInput?.value || '8°A';
    const codigoTitular = codeInput?.value.trim() || '';
    const email = truncateText(emailInput?.value, 160);
    const password = passInput?.value || '';

    let valid = true;
    if (fullName.length < 4) {
      document.getElementById('reg-fullname-box')?.classList.add('is-invalid');
      if (nameErr) nameErr.textContent = 'Escribe tu nombre completo.';
      valid = false;
    }
    if (selectedRol === 'titular' && !codigoTitular) {
      document.getElementById('reg-titular-code-box')?.classList.add('is-invalid');
      if (codeErr) codeErr.textContent = 'Ingresa el código de titular.';
      valid = false;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      document.getElementById('reg-email-box')?.classList.add('is-invalid');
      if (emailErr) emailErr.textContent = 'Ingresa un correo institucional válido.';
      valid = false;
    }
    if (password.length < 6) {
      document.getElementById('reg-password-box')?.classList.add('is-invalid');
      if (passErr) passErr.textContent = 'La contraseña debe tener mínimo 6 caracteres.';
      valid = false;
    }

    if (!valid) return;

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.querySelector('span').textContent = 'Creando cuenta...';
    }

    registrationLockRef.current = true;
    loginIntentRoleRef.current = selectedRol;

    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: fullName });

      const userPayload = {
        uid: cred.user.uid,
        fullName,
        email,
        rol: selectedRol,
        assignedGroup,
        mainSubject,
        preferences: {
          lecturaAmplia: false,
          mostrarSaludoPersonalizado: true,
          periodoActivo: 'Periodo 2',
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (selectedRol === 'titular') {
        userPayload.codigoTitular = codigoTitular;
      }

      try {
        await setDoc(doc(db, 'usuarios', cred.user.uid), userPayload);

        if (selectedRol === 'titular') {
          const emailHash = await sha256Email(email);
          await setDoc(doc(db, 'titularesLookup', emailHash), {
            uid: cred.user.uid,
            nombre: fullName,
            grupoAsignado: assignedGroup,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (firestoreErr) {
        // Si Firestore rechaza el código de titular, revertimos la creación en Auth
        try {
          await cred.user.delete();
        } catch {
          await signOut(auth);
        }
        registrationLockRef.current = false;
        loginIntentRoleRef.current = null;

        const isPermDenied =
          firestoreErr?.code === 'permission-denied' ||
          String(firestoreErr?.message || '').includes('permission');

        if (selectedRol === 'titular' && isPermDenied) {
          document.getElementById('reg-titular-code-box')?.classList.add('is-invalid');
          if (codeErr) codeErr.textContent = 'Código de titular incorrecto.';
          if (feedback) {
            feedback.className = 'auth-feedback-banner auth-feedback-banner--error';
            feedback.textContent =
              'El código de titular es incorrecto. No se creó la cuenta.';
          }
          return;
        }
        throw firestoreErr;
      }

      registrationLockRef.current = false;
      registerForm.reset();
      await onRegistrationReady(cred.user);
    } catch (error) {
      registrationLockRef.current = false;
      loginIntentRoleRef.current = null;
      if (feedback) {
        feedback.className = 'auth-feedback-banner auth-feedback-banner--error';
        feedback.textContent = mapAuthErrorMessage(error);
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.querySelector('span').textContent = 'Crear cuenta docente';
      }
    }
  });

  // Modal de recuperación de contraseña
  btnForgot?.addEventListener('click', () => {
    const currentEmail = document.getElementById('login-email')?.value.trim() || '';
    openModal({
      title: 'Recuperar contraseña',
      bodyHtml: `
        <p style="margin:0 0 14px;color:var(--text-secondary);font-size:0.92rem;">
          Ingresa tu correo institucional registrado y enviaremos un enlace oficial de restablecimiento.
        </p>
        <form id="forgot-form" class="form-fields-stack">
          <div class="form-group">
            <label class="form-label" for="forgot-email">Correo institucional</label>
            <input id="forgot-email" type="email" class="form-control" value="${escapeHtml(currentEmail)}" placeholder="docente@dorotybarrientos.edu.co" required />
          </div>
          <div class="form-actions-bar" style="margin-top:8px;">
            <button type="button" class="btn btn-soft btn-sm" id="forgot-cancel">Cancelar</button>
            <button type="submit" class="btn btn-primary btn-sm">Enviar enlace</button>
          </div>
        </form>
      `,
    });

    document.getElementById('forgot-cancel')?.addEventListener('click', closeModal);
    document.getElementById('forgot-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const targetEmail = document.getElementById('forgot-email')?.value.trim() || '';
      if (!targetEmail) return;
      try {
        await sendPasswordResetEmail(auth, targetEmail);
        closeModal();
        showToast({
          title: 'Correo enviado',
          message: `Se envió el enlace de recuperación a ${targetEmail}.`,
          type: 'success',
        });
      } catch (error) {
        showToast({
          title: 'No se pudo enviar',
          message: mapAuthErrorMessage(error),
          type: 'warning',
        });
      }
    });
  });

  return { setActiveTab, setSelectedRole };
}
