import {
  auth,
  db,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  writeBatch,
  serverTimestamp,
  handleFirestoreError,
  OperationType,
} from '../firebase.js';
import { appState, sanitizeId, truncateText } from '../state.js';
import { closeModal, escapeHtml, openModal, showToast } from '../ui.js';
import {
  getCachedTemplateBuffer,
  getCachedTemplateState,
  setManualTemplateBuffer,
} from '../driveTemplate.js';
import {
  AREAS_SCHEMA,
  AREA_SCALES,
  GRADOS_BOLETIN,
  MOMENTO_PEDAGOGICO,
  SECCIONES_BOLETIN,
  SER_COUNT,
  SER_SCALES,
  TOTAL_AREA_SCALES,
  TOTAL_SER_SCALES,
  cloneIndicadoresBase,
  createEmptyEstudiante,
  createEmptyIndicadoresBase,
  downloadSingleDocx,
  formatBoletinFilename,
  generateAndDownloadAllZip,
  generateStudentDocxBlob,
  getEstudianteValidation,
  normalizeEstudianteFromFirestore,
} from '../boletinDocx.js';

function slugifyGrado(grado) {
  return String(grado || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_\-]/g, '');
}

function getIndicadoresTemplateDocId(uid, grado) {
  return sanitizeId(`${uid}_${slugifyGrado(grado)}`);
}

function formatDateLabel(ts) {
  if (!ts) return 'Reciente';
  const d = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Reciente';
  return d.toLocaleDateString('es-CO', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusBadge(status) {
  if (status === 'generado') {
    return '<span class="status-badge status-badge--success">Generado</span>';
  }
  if (status === 'completo') {
    return '<span class="status-badge status-badge--info">Completo</span>';
  }
  return '<span class="status-badge status-badge--warning">Borrador</span>';
}

export function renderBoletinesView(container, { navigateTo }) {
  if (appState.teacher.rol !== 'titular') {
    navigateTo('inicio');
    return;
  }

  const state = {
    mode: 'list', // 'list' | 'wizard'
    loadingList: true,
    boletinesList: [],
    filterGrado: 'Todos',
    // Estado del asistente
    step: 1, // 1 | 2 | 3 | 4
    activeBoletinId: null,
    formGrado: GRADOS_BOLETIN[0],
    formSeccion: 'U',
    formCantidad: 8,
    hasSavedGradeIndicators: false,
    indicadoresBase: createEmptyIndicadoresBase(),
    overwriteStudentsOnStep2: true,
    students: [],
    currentStudentIdx: 0,
    autosaveText: 'Borrador sincronizado con Firebase',
    generatedReady: false,
    generatedStudentsSnapshot: [],
    existingCreatedAt: null,
  };

  let autosaveTimer = null;

  function isMounted() {
    return document.body.contains(container);
  }

  function clearAutosaveTimer() {
    if (autosaveTimer) {
      window.clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
  }

  async function refreshBoletinesList() {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    state.loadingList = true;
    render();

    try {
      const q = query(collection(db, 'boletines'), where('ownerUid', '==', uid));
      const snap = await getDocs(q);
      const items = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          id: docSnap.id,
          ...d,
          updatedMs: d.updatedAt?.toMillis ? d.updatedAt.toMillis() : 0,
        });
      });
      items.sort((a, b) => b.updatedMs - a.updatedMs);
      state.boletinesList = items;
    } catch (error) {
      showToast({
        title: 'Error al cargar boletines',
        message: 'No se pudo consultar la lista de boletines en Firestore.',
        type: 'warning',
      });
      handleFirestoreError(error, OperationType.LIST, 'boletines');
    } finally {
      state.loadingList = false;
      if (isMounted()) render();
    }
  }

  async function checkGradeIndicatorsInFirestore(grado) {
    const uid = auth.currentUser?.uid;
    if (!uid) return null;
    const tplId = getIndicadoresTemplateDocId(uid, grado);
    try {
      const snap = await getDoc(doc(db, 'boletinIndicadores', tplId));
      if (snap.exists()) {
        return cloneIndicadoresBase(snap.data());
      }
    } catch {
      // Sin plantilla previa para ese grado
    }
    return null;
  }

  async function saveGradeIndicatorsToFirestore(grado, indicadoresBase) {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const tplId = getIndicadoresTemplateDocId(uid, grado);
    const ref = doc(db, 'boletinIndicadores', tplId);
    const clean = cloneIndicadoresBase(indicadoresBase);

    const snap = await getDoc(ref);

    if (!snap.exists()) {
      await setDoc(ref, {
        ownerUid: uid,
        grado: truncateText(grado, 30),
        ser: clean.ser,
        areas: clean.areas,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const existingData = snap.data() || {};
    const hasValidShape =
      existingData.ownerUid === uid &&
      existingData.grado === truncateText(grado, 30) &&
      isTimestampLike(existingData.createdAt) &&
      isTimestampLike(existingData.updatedAt) &&
      hasExactKeys(existingData, ['ownerUid', 'grado', 'ser', 'areas', 'createdAt', 'updatedAt']) &&
      hasValidIndicadoresBaseShape({ ser: existingData.ser, areas: existingData.areas });

    if (!hasValidShape) {
      await deleteDoc(ref);
      await setDoc(ref, {
        ownerUid: uid,
        grado: truncateText(grado, 30),
        ser: clean.ser,
        areas: clean.areas,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    await updateDoc(ref, {
      ser: clean.ser,
      areas: clean.areas,
      updatedAt: serverTimestamp(),
    });
  }

  function computeBatchProgress() {
    const completosCount = state.students.filter((s) => getEstudianteValidation(s).completo).length;
    const allComplete = state.students.length > 0 && completosCount === state.students.length;
    let nextStatus = 'borrador';
    if (state.generatedReady && allComplete) nextStatus = 'generado';
    else if (allComplete) nextStatus = 'completo';
    return { completosCount, nextStatus };
  }

  function isTimestampLike(val) {
    return Boolean(val) && typeof val === 'object' && typeof val.toMillis === 'function';
  }

  function hasExactKeys(obj, expectedKeys) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    const keys = Object.keys(obj);
    if (keys.length !== expectedKeys.length) return false;
    return expectedKeys.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
  }

  function isValidStringArray(arr, expectedLen, maxLen) {
    return (
      Array.isArray(arr) &&
      arr.length === expectedLen &&
      arr.every((item) => typeof item === 'string' && item.length <= maxLen)
    );
  }

  function hasValidIndicadoresBaseShape(base) {
    if (!hasExactKeys(base, ['ser', 'areas'])) return false;
    if (!isValidStringArray(base.ser, SER_COUNT, 600)) return false;
    const areaCodes = AREAS_SCHEMA.map((a) => a.code);
    if (!hasExactKeys(base.areas, areaCodes)) return false;
    return AREAS_SCHEMA.every((area) => {
      const a = base.areas[area.code];
      return (
        hasExactKeys(a, ['comp', 'ind']) &&
        typeof a.comp === 'string' &&
        a.comp.length <= 800 &&
        isValidStringArray(a.ind, area.rows, 600)
      );
    });
  }

  const ALLOWED_BOLETIN_KEYS = [
    'ownerUid',
    'grado',
    'seccion',
    'momento',
    'cantidadEstudiantes',
    'completosCount',
    'status',
    'indicadoresBase',
    'createdAt',
    'updatedAt',
  ];

  function hasValidBoletinShape(d, uid) {
    if (!hasExactKeys(d, ALLOWED_BOLETIN_KEYS)) return false;
    return (
      d.ownerUid === uid &&
      typeof d.grado === 'string' &&
      d.grado.length >= 1 &&
      d.grado.length <= 30 &&
      typeof d.seccion === 'string' &&
      d.seccion.length >= 1 &&
      d.seccion.length <= 20 &&
      typeof d.momento === 'string' &&
      d.momento.length >= 4 &&
      d.momento.length <= 80 &&
      Number.isInteger(d.cantidadEstudiantes) &&
      d.cantidadEstudiantes >= 1 &&
      d.cantidadEstudiantes <= 60 &&
      Number.isInteger(d.completosCount) &&
      d.completosCount >= 0 &&
      d.completosCount <= 60 &&
      ['borrador', 'completo', 'generado'].includes(d.status) &&
      isTimestampLike(d.createdAt) &&
      isTimestampLike(d.updatedAt) &&
      hasValidIndicadoresBaseShape(d.indicadoresBase)
    );
  }

  const ALLOWED_EST_KEYS = [
    'boletinId',
    'ownerUid',
    'orden',
    'nombre',
    'observaciones',
    'completo',
    'ser',
    'areas',
    'createdAt',
    'updatedAt',
  ];

  function hasValidEstShape(d, boletinId, uid) {
    if (!hasExactKeys(d, ALLOWED_EST_KEYS)) return false;
    const areaCodes = AREAS_SCHEMA.map((a) => a.code);
    const validAreas =
      hasExactKeys(d.areas, areaCodes) &&
      AREAS_SCHEMA.every((area) => {
        const a = d.areas[area.code];
        return (
          hasExactKeys(a, ['comp', 'ind', 'escalas']) &&
          typeof a.comp === 'string' &&
          a.comp.length <= 800 &&
          isValidStringArray(a.ind, area.rows, 600) &&
          isValidStringArray(a.escalas, area.rows, 20)
        );
      });

    return (
      d.boletinId === boletinId &&
      d.ownerUid === uid &&
      Number.isInteger(d.orden) &&
      d.orden >= 1 &&
      d.orden <= 60 &&
      typeof d.nombre === 'string' &&
      d.nombre.length <= 140 &&
      typeof d.observaciones === 'string' &&
      d.observaciones.length <= 1000 &&
      typeof d.completo === 'boolean' &&
      isTimestampLike(d.createdAt) &&
      isTimestampLike(d.updatedAt) &&
      hasExactKeys(d.ser, ['ind', 'escalas']) &&
      isValidStringArray(d.ser.ind, SER_COUNT, 600) &&
      isValidStringArray(d.ser.escalas, SER_COUNT, 30) &&
      validAreas
    );
  }

  function buildSafeBatchPayload(uid, overrideFields = {}) {
    const { completosCount, nextStatus } = computeBatchProgress();
    const rawCant = Number(
      overrideFields.cantidadEstudiantes ?? state.formCantidad ?? state.students.length ?? 8
    );
    const safeCantidad = Math.min(60, Math.max(1, Math.trunc(Number.isFinite(rawCant) ? rawCant : 8)));
    const rawComp = Number(overrideFields.completosCount ?? completosCount);
    const safeCompletos = Math.min(60, Math.max(0, Math.trunc(Number.isFinite(rawComp) ? rawComp : 0)));
    const rawStatus = overrideFields.status ?? nextStatus;
    const safeStatus = ['borrador', 'completo', 'generado'].includes(rawStatus)
      ? rawStatus
      : 'borrador';

    return {
      ownerUid: uid,
      grado: truncateText(overrideFields.grado ?? state.formGrado, 30) || GRADOS_BOLETIN[0],
      seccion: truncateText(overrideFields.seccion ?? state.formSeccion, 20) || 'U',
      momento: MOMENTO_PEDAGOGICO,
      cantidadEstudiantes: safeCantidad,
      completosCount: safeCompletos,
      status: safeStatus,
      indicadoresBase: cloneIndicadoresBase(
        overrideFields.indicadoresBase ?? state.indicadoresBase
      ),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
  }

  async function ensureValidBoletinBatchInFirestore(boletinId, overrideFields = {}) {
    const uid = auth.currentUser?.uid;
    if (!uid || !boletinId) return 'missing';
    const batchRef = doc(db, 'boletines', boletinId);
    const snap = await getDoc(batchRef);
    const basePayload = buildSafeBatchPayload(uid, overrideFields);

    if (!snap.exists()) {
      await setDoc(batchRef, basePayload);
      return 'created';
    }

    if (!hasValidBoletinShape(snap.data(), uid)) {
      await deleteDoc(batchRef);
      await setDoc(batchRef, basePayload);
      return 'recreated';
    }

    return 'valid';
  }

  async function updateOrRecreateBoletinBatch(boletinId, updateFields, overrideFields = {}) {
    const uid = auth.currentUser?.uid;
    if (!uid || !boletinId) return;
    const batchRef = doc(db, 'boletines', boletinId);
    const mergedOverrides = { ...overrideFields, ...updateFields };
    const batchStatus = await ensureValidBoletinBatchInFirestore(boletinId, mergedOverrides);
    if (batchStatus !== 'valid') return;

    try {
      await updateDoc(batchRef, {
        ...updateFields,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      const isPermDenied =
        error?.code === 'permission-denied' ||
        String(error?.message || '').toLowerCase().includes('permission');
      if (!isPermDenied) throw error;

      const snap = await getDoc(batchRef);
      if (snap.exists() && snap.data()?.ownerUid === uid) {
        const cleanPayload = buildSafeBatchPayload(uid, mergedOverrides);
        await deleteDoc(batchRef);
        await setDoc(batchRef, cleanPayload);
        return;
      }
      throw error;
    }
  }

  function buildEstudianteFields(est) {
    const validation = getEstudianteValidation(est);
    est.completo = validation.completo;

    const cleanAreas = {};
    for (const area of AREAS_SCHEMA) {
      const a = est.areas?.[area.code] || {};
      cleanAreas[area.code] = {
        comp: truncateText(a.comp, 800),
        ind: Array.from({ length: area.rows }, (_, i) => truncateText(a.ind?.[i], 600)),
        escalas: Array.from({ length: area.rows }, (_, i) => truncateText(a.escalas?.[i], 20)),
      };
    }

    return {
      orden: Math.min(60, Math.max(1, Math.trunc(Number(est.orden) || 1))),
      nombre: truncateText(est.nombre, 140),
      observaciones: truncateText(est.observaciones, 1000),
      completo: Boolean(est.completo),
      ser: {
        ind: Array.from({ length: SER_COUNT }, (_, i) => truncateText(est.ser?.ind?.[i], 600)),
        escalas: Array.from({ length: SER_COUNT }, (_, i) => truncateText(est.ser?.escalas?.[i], 30)),
      },
      areas: cleanAreas,
      updatedAt: serverTimestamp(),
    };
  }

  async function saveStudentToFirestore(est, { updateParentSummary = true } = {}) {
    const uid = auth.currentUser?.uid;
    const boletinId = state.activeBoletinId;
    if (!uid || !boletinId || !est) return;

    const payloadFields = buildEstudianteFields(est);
    const estDocId = `est_${payloadFields.orden}`;
    const estRef = doc(db, 'boletines', boletinId, 'estudiantes', estDocId);

    let currentPath = `boletines/${boletinId}`;
    let currentOp = OperationType.WRITE;

    try {
      const batchStatus = await ensureValidBoletinBatchInFirestore(boletinId);

      currentPath = `boletines/${boletinId}/estudiantes/${estDocId}`;
      currentOp = OperationType.GET;
      const existingSnap = await getDoc(estRef);
      if (!existingSnap.exists()) {
        currentOp = OperationType.CREATE;
        await setDoc(estRef, {
          boletinId,
          ownerUid: uid,
          ...payloadFields,
          createdAt: serverTimestamp(),
        });
      } else if (!hasValidEstShape(existingSnap.data(), boletinId, uid)) {
        currentOp = OperationType.DELETE;
        await deleteDoc(estRef);
        currentOp = OperationType.CREATE;
        await setDoc(estRef, {
          boletinId,
          ownerUid: uid,
          ...payloadFields,
          createdAt: serverTimestamp(),
        });
      } else {
        currentOp = OperationType.UPDATE;
        await updateDoc(estRef, payloadFields);
      }

      if (updateParentSummary && batchStatus === 'valid') {
        currentPath = `boletines/${boletinId}`;
        currentOp = OperationType.UPDATE;
        const { completosCount, nextStatus } = computeBatchProgress();
        await updateOrRecreateBoletinBatch(boletinId, {
          completosCount,
          status: nextStatus,
        });
      }

      state.autosaveText = 'Borrador guardado automáticamente';
      const pill = document.getElementById('wizard-autosave-pill');
      if (pill) pill.textContent = state.autosaveText;
    } catch (error) {
      state.autosaveText = 'Error al guardar borrador';
      const pill = document.getElementById('wizard-autosave-pill');
      if (pill) pill.textContent = state.autosaveText;
      handleFirestoreError(error, currentOp, currentPath);
    }
  }

  function scheduleStudentAutosave() {
    clearAutosaveTimer();
    state.autosaveText = 'Guardando borrador...';
    const pill = document.getElementById('wizard-autosave-pill');
    if (pill) pill.textContent = state.autosaveText;

    const studentSnapshot = state.students[state.currentStudentIdx];
    autosaveTimer = window.setTimeout(() => {
      if (isMounted() && state.mode === 'wizard' && state.step === 3 && studentSnapshot) {
        saveStudentToFirestore(studentSnapshot, { updateParentSummary: true }).catch(() => {});
      }
    }, 950);
  }

  async function startNewBoletin() {
    clearAutosaveTimer();
    state.mode = 'wizard';
    state.step = 1;
    state.activeBoletinId = null;
    state.formGrado = GRADOS_BOLETIN[0];
    state.formSeccion = 'U';
    state.formCantidad = 8;
    state.indicadoresBase = createEmptyIndicadoresBase();
    state.overwriteStudentsOnStep2 = true;
    state.students = [];
    state.currentStudentIdx = 0;
    state.generatedReady = false;
    state.generatedStudentsSnapshot = [];

    const saved = await checkGradeIndicatorsInFirestore(state.formGrado);
    state.hasSavedGradeIndicators = Boolean(saved);
    if (saved) state.indicadoresBase = saved;
    render();
  }

  async function openExistingBoletin(boletinId, targetStep = 3) {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    clearAutosaveTimer();

    try {
      const batchSnap = await getDoc(doc(db, 'boletines', boletinId));
      if (!batchSnap.exists()) {
        showToast({ title: 'No encontrado', message: 'El boletín ya no existe.', type: 'warning' });
        await refreshBoletinesList();
        return;
      }

      const d = batchSnap.data();
      const base = cloneIndicadoresBase(d.indicadoresBase);

      const estSnap = await getDocs(
        query(collection(db, 'boletines', boletinId, 'estudiantes'), where('ownerUid', '==', uid))
      );
      const mapByOrder = new Map();
      estSnap.forEach((sDoc) => {
        const norm = normalizeEstudianteFromFirestore(sDoc.data(), base);
        mapByOrder.set(norm.orden, norm);
      });

      const students = [];
      const total = Number(d.cantidadEstudiantes || 8);
      for (let i = 1; i <= total; i++) {
        students.push(
          mapByOrder.get(i) || createEmptyEstudiante(i, base, boletinId, uid)
        );
      }

      state.mode = 'wizard';
      state.activeBoletinId = boletinId;
      state.formGrado = d.grado;
      state.formSeccion = 'U';
      state.formCantidad = total;
      state.indicadoresBase = base;
      state.hasSavedGradeIndicators = true;
      state.overwriteStudentsOnStep2 = false;
      state.students = students;
      state.currentStudentIdx = 0;
      state.generatedReady = d.status === 'generado';
      state.generatedStudentsSnapshot = [];
      state.step = targetStep;
      render();
    } catch (error) {
      showToast({
        title: 'Error al abrir boletín',
        message: 'No se pudieron cargar los datos de este boletín.',
        type: 'warning',
      });
      handleFirestoreError(error, OperationType.GET, `boletines/${boletinId}`);
    }
  }

  function confirmDeleteBoletin(boletinItem) {
    openModal({
      title: 'Eliminar boletín',
      bodyHtml: `
        <p style="margin:0 0 16px;color:var(--text-secondary);font-size:0.93rem;">
          ¿Seguro que deseas eliminar el boletín de <strong>${escapeHtml(boletinItem.grado)} — Sección ${escapeHtml(boletinItem.seccion)}</strong> (${escapeHtml(String(boletinItem.cantidadEstudiantes))} estudiantes)? Esta acción no se puede deshacer.
        </p>
        <div class="form-actions-bar" style="margin-top:0;">
          <button type="button" id="del-bol-cancel" class="btn btn-soft btn-sm">Cancelar</button>
          <button type="button" id="del-bol-confirm" class="btn btn-danger btn-sm">Sí, eliminar boletín</button>
        </div>
      `,
    });

    document.getElementById('del-bol-cancel')?.addEventListener('click', closeModal);
    document.getElementById('del-bol-confirm')?.addEventListener('click', async () => {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      const btn = document.getElementById('del-bol-confirm');
      if (btn) btn.disabled = true;

      try {
        const estSnap = await getDocs(
          query(
            collection(db, 'boletines', boletinItem.id, 'estudiantes'),
            where('ownerUid', '==', uid)
          )
        );

        const estRefs = estSnap.docs.map((sDoc) => sDoc.ref);
        for (let i = 0; i < estRefs.length; i += 5) {
          const chunk = estRefs.slice(i, i + 5);
          const batch = writeBatch(db);
          chunk.forEach((ref) => batch.delete(ref));
          await batch.commit();
        }
        await deleteDoc(doc(db, 'boletines', boletinItem.id));

        closeModal();
        showToast({
          title: 'Boletín eliminado',
          message: `Se eliminó ${boletinItem.grado} Sección ${boletinItem.seccion || 'U'}.`,
          type: 'info',
        });
        await refreshBoletinesList();
      } catch (error) {
        if (btn) btn.disabled = false;
        showToast({
          title: 'No se pudo eliminar',
          message: 'Ocurrió un error al borrar los documentos en Firestore.',
          type: 'warning',
        });
        handleFirestoreError(error, OperationType.DELETE, `boletines/${boletinItem.id}`);
      }
    });
  }

  function renderTemplateBannerHtml() {
    const tplState = getCachedTemplateState();
    const metaName = tplState.meta?.templateFileName || '';

    const iconClass = tplState.hasBuffer
      ? 'drive-template-card__icon drive-template-card__icon--ok'
      : 'drive-template-card__icon drive-template-card__icon--warn';
    const title = tplState.hasBuffer
      ? `Formato cargado: ${escapeHtml(metaName)}`
      : 'Sube el formato oficial del boletín (.docx)';
    const desc = tplState.hasBuffer
      ? 'Tu archivo Word está listo para llenar y descargar los boletines de tus estudiantes.'
      : 'Debes subir tu archivo Word (.docx) con el formato oficial antes de generar los boletines.';
    const btnLabel = tplState.hasBuffer ? 'Cambiar formato (.docx)' : 'Subir formato (.docx)';
    const btnClass = tplState.hasBuffer ? 'btn btn-soft btn-sm' : 'btn btn-primary btn-sm';

    return `
      <section class="ed-card drive-template-card">
        <div class="drive-template-card__info">
          <div class="${iconClass}" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
            </svg>
          </div>
          <div>
            <h2 class="drive-template-card__title">${title}</h2>
            <p class="drive-template-card__desc">${desc}</p>
          </div>
        </div>

        <div class="drive-template-card__actions">
          <label class="${btnClass}" style="cursor:pointer;">
            <span>${btnLabel}</span>
            <input type="file" id="input-local-docx" accept=".docx" style="display:none;" />
          </label>
        </div>
      </section>
    `;
  }

  function wireTemplateBannerListeners() {
    document.getElementById('input-local-docx')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
          throw new Error('El archivo seleccionado no es un documento Word (.docx) válido.');
        }
        setManualTemplateBuffer(buffer, file.name);
        showToast({
          title: 'Formato cargado',
          message: `Se usará «${file.name}» para generar los boletines.`,
          type: 'success',
        });
        render();
      } catch (err) {
        showToast({
          title: 'Archivo inválido',
          message: err?.message || 'Selecciona un archivo .docx válido.',
          type: 'warning',
        });
      }
    });
  }

  function renderListView() {
    const filtered = state.boletinesList.filter(
      (b) => state.filterGrado === 'Todos' || b.grado === state.filterGrado
    );

    container.innerHTML = `
      <div class="view-animate">
        <div class="page-header">
          <div>
            <h1 class="page-header__title">Boletines Descriptivos</h1>
            <p class="page-header__subtitle">
              ${escapeHtml(MOMENTO_PEDAGOGICO)} · Sube tu formato Word, configura indicadores por grado y genera los boletines de Sección U.
            </p>
          </div>
          <button type="button" id="btn-crear-boletin" class="btn btn-primary">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>Crear boletín</span>
          </button>
        </div>

        ${renderTemplateBannerHtml()}

        <section class="ed-card section-card">
          <div class="section-card__head">
            <h2 class="section-card__title">Boletines guardados por grado</h2>
            <div style="min-width:210px;">
              <select id="list-filter-grado" class="form-control" aria-label="Filtrar boletines por grado">
                <option value="Todos">Todos los grados</option>
                ${GRADOS_BOLETIN.map(
                  (g) =>
                    `<option value="${escapeHtml(g)}" ${
                      state.filterGrado === g ? 'selected' : ''
                    }>${escapeHtml(g)}</option>`
                ).join('')}
              </select>
            </div>
          </div>

          ${
            state.loadingList
              ? `<div class="empty-state"><p>Cargando boletines desde Firestore...</p></div>`
              : filtered.length === 0
              ? `
                <div class="empty-state">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                  </svg>
                  <h4>No hay boletines creados aún</h4>
                  <p>Haz clic en «Crear boletín» para configurar los indicadores de un grado y registrar los estudiantes.</p>
                  <button type="button" id="btn-crear-boletin-empty" class="btn btn-primary btn-sm">Crear primer boletín</button>
                </div>
              `
              : `
                <div class="table-scroll">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Grado y Sección</th>
                        <th>Estudiantes</th>
                        <th>Estado</th>
                        <th>Creación</th>
                        <th>Última edición</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${filtered
                        .map(
                          (item) => `
                        <tr>
                          <td>
                            <span class="student-cell__name">${escapeHtml(item.grado)} · Sección ${escapeHtml(item.seccion)}</span>
                            <span class="student-cell__meta">${escapeHtml(item.momento || MOMENTO_PEDAGOGICO)}</span>
                          </td>
                          <td class="tabular-nums">
                            <strong>${escapeHtml(String(item.completosCount ?? 0))}</strong> / ${escapeHtml(String(item.cantidadEstudiantes ?? 0))} completos
                          </td>
                          <td>${getStatusBadge(item.status)}</td>
                          <td class="tabular-nums">${escapeHtml(formatDateLabel(item.createdAt))}</td>
                          <td class="tabular-nums">${escapeHtml(formatDateLabel(item.updatedAt))}</td>
                          <td>
                            <div class="table-actions">
                              <button type="button" class="btn btn-soft btn-sm" data-edit-boletin="${escapeHtml(item.id)}">
                                Editar
                              </button>
                              <button type="button" class="btn btn-yellow btn-sm" data-download-boletin="${escapeHtml(item.id)}">
                                Descargar
                              </button>
                              <button type="button" class="btn btn-outline-blue btn-sm" style="color:#b91c1c;border-color:#fca5a5;" data-delete-boletin="${escapeHtml(item.id)}">
                                Eliminar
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
              `
          }
        </section>
      </div>
    `;

    wireTemplateBannerListeners();

    document.getElementById('btn-crear-boletin')?.addEventListener('click', startNewBoletin);
    document.getElementById('btn-crear-boletin-empty')?.addEventListener('click', startNewBoletin);

    document.getElementById('list-filter-grado')?.addEventListener('change', (e) => {
      state.filterGrado = e.target.value;
      renderListView();
    });

    container.querySelectorAll('[data-edit-boletin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openExistingBoletin(btn.getAttribute('data-edit-boletin'), 3);
      });
    });

    container.querySelectorAll('[data-download-boletin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openExistingBoletin(btn.getAttribute('data-download-boletin'), 4);
      });
    });

    container.querySelectorAll('[data-delete-boletin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-delete-boletin');
        const found = state.boletinesList.find((b) => b.id === id);
        if (found) confirmDeleteBoletin(found);
      });
    });
  }

  function renderWizardHeaderHtml() {
    const steps = [
      { num: 1, label: 'Grado y sección' },
      { num: 2, label: 'Indicadores del grado' },
      { num: 3, label: 'Estudiantes' },
      { num: 4, label: 'Resumen y Word' },
    ];

    return `
      <div class="page-header">
        <div>
          <h1 class="page-header__title">
            ${state.activeBoletinId ? `Boletín · ${escapeHtml(state.formGrado)} Sección ${escapeHtml(state.formSeccion)}` : 'Crear Nuevo Boletín'}
          </h1>
          <p class="page-header__subtitle">${escapeHtml(MOMENTO_PEDAGOGICO)}</p>
        </div>
        <button type="button" id="wizard-back-list" class="btn btn-outline-blue btn-sm">
          ← Volver a la lista
        </button>
      </div>

      <div class="wizard-stepper" role="navigation" aria-label="Pasos del boletín">
        ${steps
          .map((s) => {
            const cls =
              state.step === s.num ? 'is-active' : state.step > s.num ? 'is-done' : '';
            const disabled = !state.activeBoletinId && s.num > 1 ? 'disabled' : '';
            return `
              <button type="button" class="wizard-step ${cls}" data-goto-step="${s.num}" ${disabled}>
                <span class="wizard-step__num">${s.num}</span>
                <span>${escapeHtml(s.label)}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function readStep2InputsIntoBase() {
    const nextBase = createEmptyIndicadoresBase();
    for (let i = 0; i < SER_COUNT; i++) {
      const el = document.getElementById(`cfg-ser-${i + 1}`);
      nextBase.ser[i] = truncateText(
        el ? el.value : state.indicadoresBase.ser[i] || '',
        600
      );
    }
    for (const area of AREAS_SCHEMA) {
      const compEl = document.getElementById(`cfg-${area.code}-comp`);
      nextBase.areas[area.code].comp = truncateText(
        compEl ? compEl.value : state.indicadoresBase.areas?.[area.code]?.comp || '',
        800
      );
      for (let r = 0; r < area.rows; r++) {
        const indEl = document.getElementById(`cfg-${area.code}-ind-${r + 1}`);
        nextBase.areas[area.code].ind[r] = truncateText(
          indEl ? indEl.value : state.indicadoresBase.areas?.[area.code]?.ind?.[r] || '',
          600
        );
      }
    }
    state.indicadoresBase = nextBase;
    const chk = document.getElementById('chk-overwrite-students');
    if (chk) state.overwriteStudentsOnStep2 = Boolean(chk.checked);
    return nextBase;
  }

  function wireWizardHeaderListeners() {
    document.getElementById('wizard-back-list')?.addEventListener('click', async () => {
      clearAutosaveTimer();
      if (state.step === 2) {
        readStep2InputsIntoBase();
      } else if (state.step === 3 && state.activeBoletinId && state.students[state.currentStudentIdx]) {
        try {
          await saveStudentToFirestore(state.students[state.currentStudentIdx]);
        } catch {
          showToast({
            title: 'Cambios no sincronizados',
            message: 'Volviste a la lista, pero el último cambio del estudiante no se pudo guardar en Firestore.',
            type: 'warning',
          });
        }
      }
      state.mode = 'list';
      await refreshBoletinesList();
    });

    container.querySelectorAll('[data-goto-step]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = Number(btn.getAttribute('data-goto-step'));
        if (!state.activeBoletinId && target > 1) return;
        if (target === state.step) return;
        if (state.step === 2) {
          readStep2InputsIntoBase();
        } else if (state.step === 3 && state.students[state.currentStudentIdx]) {
          clearAutosaveTimer();
          try {
            await saveStudentToFirestore(state.students[state.currentStudentIdx]);
          } catch {
            showToast({
              title: 'No se pudo sincronizar este estudiante',
              message: 'Puedes cambiar de fase, pero revisa el guardado en Firestore más tarde.',
              type: 'warning',
            });
          }
        }
        state.step = target;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  function renderStep1() {
    container.innerHTML = `
      <div class="view-animate">
        ${renderWizardHeaderHtml()}

        <section class="ed-card form-section-card">
          <h2 class="form-section-title">
            <span class="form-section-title__icon" aria-hidden="true">1</span>
            <span>Paso 1: Selecciona el grado, la sección y el número de estudiantes</span>
          </h2>

          <form id="step1-form" class="form-fields-stack">
            <div class="form-fields-3col">
              <div class="form-group">
                <label class="form-label" for="w-grado">Grado <span class="required-mark">*</span></label>
                <select id="w-grado" class="form-control" required>
                  ${GRADOS_BOLETIN.map(
                    (g) =>
                      `<option value="${escapeHtml(g)}" ${
                        state.formGrado === g ? 'selected' : ''
                      }>${escapeHtml(g)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" for="w-seccion">Sección <span class="required-mark">*</span></label>
                <select id="w-seccion" class="form-control" required>
                  ${SECCIONES_BOLETIN.map(
                    (sec) =>
                      `<option value="${escapeHtml(sec)}" ${
                        state.formSeccion === sec ? 'selected' : ''
                      }>Sección ${escapeHtml(sec)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" for="w-cantidad">Número de estudiantes <span class="required-mark">*</span></label>
                <input
                  id="w-cantidad"
                  type="number"
                  min="1"
                  max="60"
                  class="form-control tabular-nums"
                  value="${escapeHtml(String(state.formCantidad))}"
                  required
                />
              </div>
            </div>

            <div id="step1-template-notice" class="grade-preview-strip">
              <span class="grade-preview-strip__label">
                ${
                  state.hasSavedGradeIndicators
                    ? `Ya existen indicadores guardados en Firebase para ${escapeHtml(state.formGrado)}. Se cargarán automáticamente en el Paso 2.`
                    : `En el siguiente paso podrás escribir los indicadores de ${escapeHtml(state.formGrado)} una sola vez para copiarlos a todo el grupo.`
                }
              </span>
            </div>

            <div class="form-actions-bar">
              <button type="submit" id="step1-next-btn" class="btn btn-primary">
                <span>Continuar a Configurar indicadores</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    `;

    wireWizardHeaderListeners();

    const gradoEl = document.getElementById('w-grado');
    const noticeEl = document.getElementById('step1-template-notice');

    gradoEl?.addEventListener('change', async () => {
      state.formGrado = gradoEl.value;
      const saved = await checkGradeIndicatorsInFirestore(state.formGrado);
      state.hasSavedGradeIndicators = Boolean(saved);
      if (saved && !state.activeBoletinId) {
        state.indicadoresBase = saved;
      }
      if (noticeEl) {
        noticeEl.querySelector('.grade-preview-strip__label').textContent = saved
          ? `Ya existen indicadores guardados en Firebase para ${state.formGrado}. Se cargarán automáticamente en el Paso 2.`
          : `En el siguiente paso podrás escribir los indicadores de ${state.formGrado} una sola vez para copiarlos a todo el grupo.`;
      }
    });

    document.getElementById('step1-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const uid = auth.currentUser?.uid;
      if (!uid) return;

      const grado = document.getElementById('w-grado')?.value || GRADOS_BOLETIN[0];
      const seccion = document.getElementById('w-seccion')?.value || SECCIONES_BOLETIN[0] || 'U';
      const cantidad = Math.min(
        60,
        Math.max(1, parseInt(document.getElementById('w-cantidad')?.value || '8', 10) || 8)
      );

      const submitBtn = document.getElementById('step1-next-btn');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const prevGrado = state.formGrado;
        const prevSeccion = state.formSeccion;
        const prevLen = state.students.length;

        state.formGrado = grado;
        state.formSeccion = seccion;
        state.formCantidad = cantidad;

        if (!state.activeBoletinId) {
          const savedTpl = await checkGradeIndicatorsInFirestore(grado);
          if (savedTpl) {
            state.indicadoresBase = savedTpl;
            state.hasSavedGradeIndicators = true;
          } else {
            state.indicadoresBase = createEmptyIndicadoresBase();
            state.hasSavedGradeIndicators = false;
          }

          const newRef = doc(collection(db, 'boletines'));
          const boletinId = newRef.id;
          const initialStudents = Array.from({ length: cantidad }, (_, i) =>
            createEmptyEstudiante(i + 1, state.indicadoresBase, boletinId, uid)
          );

          await setDoc(newRef, {
            ownerUid: uid,
            grado: truncateText(grado, 30),
            seccion: truncateText(seccion, 20),
            momento: MOMENTO_PEDAGOGICO,
            cantidadEstudiantes: cantidad,
            completosCount: 0,
            status: 'borrador',
            indicadoresBase: cloneIndicadoresBase(state.indicadoresBase),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          state.activeBoletinId = boletinId;
          state.students = initialStudents;
        } else {
          const boletinId = state.activeBoletinId;
          const metadataChanged =
            grado !== prevGrado || seccion !== prevSeccion || cantidad !== prevLen;

          if (cantidad > prevLen) {
            for (let i = prevLen + 1; i <= cantidad; i++) {
              state.students.push(
                createEmptyEstudiante(i, state.indicadoresBase, boletinId, uid)
              );
            }
          } else if (cantidad < prevLen) {
            const removed = state.students.splice(cantidad);
            for (const rem of removed) {
              try {
                await deleteDoc(doc(db, 'boletines', boletinId, 'estudiantes', `est_${rem.orden}`));
              } catch {
                // Ignorar si ese estudiante aún no tenía documento guardado en Firestore
              }
            }
            if (state.currentStudentIdx >= cantidad) {
              state.currentStudentIdx = Math.max(0, cantidad - 1);
            }
          }

          if (metadataChanged) {
            const { completosCount, nextStatus } = computeBatchProgress();
            await updateOrRecreateBoletinBatch(boletinId, {
              grado: truncateText(grado, 30) || GRADOS_BOLETIN[0],
              seccion: truncateText(seccion, 20) || 'U',
              cantidadEstudiantes: cantidad,
              completosCount,
              status: nextStatus,
            });
          }
        }

        state.step = 2;
        render();
      } catch (error) {
        showToast({
          title: 'Error al guardar paso 1',
          message: 'No se pudo inicializar el boletín en Firestore.',
          type: 'warning',
        });
        handleFirestoreError(error, OperationType.WRITE, 'boletines');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  function renderStep2() {
    const base = state.indicadoresBase;

    container.innerHTML = `
      <div class="view-animate">
        ${renderWizardHeaderHtml()}

        <section class="ed-card form-section-card" style="margin-bottom:18px;">
          <h2 class="form-section-title">
            <span class="form-section-title__icon" aria-hidden="true">2</span>
            <span>Paso 2: Configurar indicadores del grado (${escapeHtml(state.formGrado)})</span>
          </h2>
          <p class="page-header__subtitle" style="margin-bottom:14px;">
            Escribe una sola vez los 5 indicadores de Ser y Convivir y la competencia (una por área) e indicadores (uno por fila) de cada área. Se guardarán en Firebase para este grado y se copiarán a los ${escapeHtml(String(state.formCantidad))} estudiantes.
          </p>

          <label style="display:flex;align-items:center;gap:10px;font-size:0.88rem;font-weight:600;color:var(--azul-institucional);">
            <input type="checkbox" id="chk-overwrite-students" ${state.overwriteStudentsOnStep2 ? 'checked' : ''} />
            <span>Copiar estos textos a todos los estudiantes del grupo (luego podrás editar un estudiante específico si lo necesitas)</span>
          </label>
        </section>

        <form id="step2-form">
          <details class="boletin-area-card" open>
            <summary class="boletin-area-card__summary">
              <span>SER Y CONVIVIR (5 indicadores)</span>
              <span class="status-badge status-badge--purple">Escala: Siempre / Casi siempre / Algunas veces / Nunca</span>
            </summary>
            <div class="boletin-area-card__body">
              ${Array.from({ length: SER_COUNT }, (_, idx) => {
                const n = idx + 1;
                return `
                  <div class="form-group">
                    <label class="form-label" for="cfg-ser-${n}">Indicador ${n}</label>
                    <textarea id="cfg-ser-${n}" class="form-control" rows="2" maxlength="600" placeholder="Escribe el indicador ${n} de Ser y Convivir...">${escapeHtml(base.ser[idx] || '')}</textarea>
                  </div>
                `;
              }).join('')}
            </div>
          </details>

          ${AREAS_SCHEMA.map((area, areaIndex) => {
            const areaData = base.areas[area.code] || { comp: '', ind: [] };
            return `
              <details class="boletin-area-card" ${areaIndex === 0 ? 'open' : ''}>
                <summary class="boletin-area-card__summary">
                  <span>${escapeHtml(area.name)} (${area.rows} indicadores)</span>
                  <span class="status-badge status-badge--info">1 Competencia · ${area.rows} filas</span>
                </summary>
                <div class="boletin-area-card__body">
                  <div class="form-group">
                    <label class="form-label" for="cfg-${area.code}-comp">Competencia del área (${escapeHtml(area.name)})</label>
                    <textarea id="cfg-${area.code}-comp" class="form-control" rows="2" maxlength="800" placeholder="Escribe la competencia de ${escapeHtml(area.name)}...">${escapeHtml(areaData.comp || '')}</textarea>
                  </div>
                  ${Array.from({ length: area.rows }, (_, idx) => {
                    const n = idx + 1;
                    return `
                      <div class="form-group">
                        <label class="form-label" for="cfg-${area.code}-ind-${n}">Indicador ${n}</label>
                        <textarea id="cfg-${area.code}-ind-${n}" class="form-control" rows="2" maxlength="600" placeholder="Indicador ${n} de ${escapeHtml(area.name)}...">${escapeHtml(areaData.ind[idx] || '')}</textarea>
                      </div>
                    `;
                  }).join('')}
                </div>
              </details>
            `;
          }).join('')}

          <div class="wizard-footer-bar">
            <button type="button" id="step2-prev-btn" class="btn btn-outline-blue">← Anterior</button>
            <button type="submit" id="step2-save-btn" class="btn btn-primary">
              <span>Guardar indicadores y continuar a Estudiantes →</span>
            </button>
          </div>
        </form>
      </div>
    `;

    wireWizardHeaderListeners();

    document.getElementById('step2-prev-btn')?.addEventListener('click', () => {
      readStep2InputsIntoBase();
      state.step = 1;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.getElementById('step2-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const uid = auth.currentUser?.uid;
      const boletinId = state.activeBoletinId;
      if (!uid || !boletinId) return;

      const submitBtn = document.getElementById('step2-save-btn');
      if (submitBtn) submitBtn.disabled = true;

      let step2Path = `boletinIndicadores/${getIndicadoresTemplateDocId(uid, state.formGrado)}`;
      let step2Op = OperationType.WRITE;

      try {
        const nextBase = readStep2InputsIntoBase();
        const overwrite = state.overwriteStudentsOnStep2;

        step2Op = OperationType.WRITE;
        await saveGradeIndicatorsToFirestore(state.formGrado, nextBase);

        step2Path = `boletines/${boletinId}`;
        step2Op = OperationType.WRITE;
        await updateOrRecreateBoletinBatch(boletinId, {
          indicadoresBase: cloneIndicadoresBase(nextBase),
        });

        if (overwrite) {
          for (const est of state.students) {
            est.ser.ind = [...nextBase.ser];
            for (const area of AREAS_SCHEMA) {
              est.areas[area.code].comp = nextBase.areas[area.code].comp;
              est.areas[area.code].ind = [...nextBase.areas[area.code].ind];
            }
          }

          step2Path = `boletines/${boletinId}/estudiantes`;
          step2Op = OperationType.LIST;
          const existingSnap = await getDocs(
            query(
              collection(db, 'boletines', boletinId, 'estudiantes'),
              where('ownerUid', '==', uid)
            )
          );
          const existingDocsMap = new Map();
          existingSnap.forEach((d) => existingDocsMap.set(d.id, d.data()));

          const docsToSync = state.students.filter((est) =>
            existingDocsMap.has(`est_${est.orden}`)
          );
          for (const est of docsToSync) {
            const estDocId = `est_${est.orden}`;
            step2Path = `boletines/${boletinId}/estudiantes/${estDocId}`;
            const existingData = existingDocsMap.get(estDocId);
            const estRef = doc(db, 'boletines', boletinId, 'estudiantes', estDocId);
            const cleanFields = buildEstudianteFields(est);

            if (!hasValidEstShape(existingData, boletinId, uid)) {
              step2Op = OperationType.DELETE;
              await deleteDoc(estRef);
              step2Op = OperationType.CREATE;
              await setDoc(estRef, {
                boletinId,
                ownerUid: uid,
                ...cleanFields,
                createdAt: serverTimestamp(),
              });
            } else {
              step2Op = OperationType.UPDATE;
              await updateDoc(estRef, {
                ser: cleanFields.ser,
                areas: cleanFields.areas,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        showToast({
          title: 'Indicadores guardados',
          message: `Los indicadores de ${state.formGrado} se guardaron en Firebase y están listos para el grupo.`,
          type: 'success',
        });

        state.step = 3;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (error) {
        const isPermError =
          error?.code === 'permission-denied' ||
          String(error?.message || '').toLowerCase().includes('permission');
        showToast({
          title: 'No se pudieron guardar los indicadores',
          message: isPermError
            ? `Permisos insuficientes en Firestore (${step2Path}).`
            : `No se pudieron guardar los indicadores (${step2Path}).`,
          type: 'warning',
        });
        handleFirestoreError(error, step2Op, step2Path);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  function renderStep3() {
    const total = state.students.length;
    const idx = Math.min(Math.max(0, state.currentStudentIdx), total - 1);
    state.currentStudentIdx = idx;
    const est = state.students[idx];
    if (!est) {
      state.step = 1;
      render();
      return;
    }

    const valInfo = getEstudianteValidation(est);
    const completedCount = state.students.filter((s) => getEstudianteValidation(s).completo).length;
    const pct = total > 0 ? Math.round((completedCount / total) * 100) : 0;

    container.innerHTML = `
      <div class="view-animate">
        ${renderWizardHeaderHtml()}

        <!-- Barra de progreso y selector rápido de estudiantes -->
        <section class="ed-card student-progress-box">
          <div class="student-progress-head">
            <div>
              <strong style="font-size:1.05rem;color:var(--azul-institucional);">
                Registrar estudiante ${est.orden} de ${total}
              </strong>
              <span class="tabular-nums" style="margin-left:10px;font-size:0.84rem;color:var(--text-secondary);">
                (${completedCount} de ${total} estudiantes completos)
              </span>
            </div>
            <span id="wizard-autosave-pill" class="autosave-pill">${escapeHtml(state.autosaveText)}</span>
          </div>

          <div class="student-progress-track" aria-label="Progreso del grupo">
            <div class="student-progress-fill" id="student-progress-fill" style="width:${pct}%"></div>
          </div>

          <div class="student-chips-row">
            ${state.students
              .map((s, sIdx) => {
                const sOk = getEstudianteValidation(s).completo;
                const cls =
                  sIdx === idx ? 'is-current' : sOk ? 'is-complete' : '';
                const shortName = String(s.nombre || '').trim().split(/\s+/)[0];
                return `
                  <button type="button" class="student-chip ${cls}" data-jump-student="${sIdx}">
                    <span>#${s.orden}${shortName ? ` · ${escapeHtml(shortName)}` : ''}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        </section>

        <!-- Datos personales del estudiante -->
        <section class="ed-card form-section-card" style="margin-bottom:16px;">
          <div class="form-fields-2col">
            <div class="form-group">
              <label class="form-label" for="est-nombre">Apellidos y nombres del estudiante <span class="required-mark">*</span></label>
              <input
                id="est-nombre"
                type="text"
                class="form-control"
                maxlength="140"
                placeholder="Ej. Pérez García Ana Sofía"
                value="${escapeHtml(est.nombre)}"
                required
              />
            </div>

            <div class="form-group">
              <label class="form-label">Estado de registro de este estudiante</label>
              <div class="grade-preview-strip">
                <span class="grade-preview-strip__label" id="est-val-summary">
                  Ser y Convivir: ${valInfo.serMarked}/${valInfo.serTotal} · Áreas: ${valInfo.areasMarked}/${valInfo.areasTotal}
                </span>
                <span id="est-val-badge" class="status-badge ${valInfo.completo ? 'status-badge--success' : 'status-badge--warning'}">
                  ${valInfo.completo ? 'Completo' : 'Pendiente'}
                </span>
              </div>
            </div>
          </div>
        </section>

        <!-- SER Y CONVIVIR (5 filas) -->
        <details class="boletin-area-card" open>
          <summary class="boletin-area-card__summary">
            <span>SER Y CONVIVIR</span>
            <span id="badge-ser-count" class="status-badge ${valInfo.serMarked === TOTAL_SER_SCALES ? 'status-badge--success' : 'status-badge--purple'}">
              ${valInfo.serMarked} / ${TOTAL_SER_SCALES} marcadas
            </span>
          </summary>
          <div class="boletin-area-card__body">
            ${Array.from({ length: SER_COUNT }, (_, rIdx) => {
              const indText = est.ser.ind[rIdx] || '';
              const chosen = est.ser.escalas[rIdx] || '';
              return `
                <div class="indicator-eval-row">
                  <div class="indicator-eval-row__top">
                    <p class="indicator-eval-row__text" id="ser-preview-${rIdx}">
                      <strong>${rIdx + 1}.</strong> ${escapeHtml(indText || '(Sin texto de indicador configurado)')}
                    </p>
                    <button type="button" class="indicator-edit-btn" data-toggle-edit="ser-${rIdx}">
                      Editar texto
                    </button>
                  </div>
                  <div id="edit-box-ser-${rIdx}" class="hidden">
                    <textarea class="form-control" rows="2" maxlength="600" data-edit-ser-ind="${rIdx}">${escapeHtml(indText)}</textarea>
                  </div>
                  <div class="scale-group" role="radiogroup" aria-label="Escala Ser y Convivir indicador ${rIdx + 1}">
                    ${SER_SCALES.map(
                      (sc) => `
                        <button
                          type="button"
                          class="scale-btn ${chosen === sc.value ? 'is-selected' : ''}"
                          data-ser-scale="${rIdx}"
                          data-value="${escapeHtml(sc.value)}"
                        >${escapeHtml(sc.label)}</button>
                      `
                    ).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </details>

        <!-- 7 ÁREAS DE APRENDIZAJE -->
        ${AREAS_SCHEMA.map((area, aIdx) => {
          const areaData = est.areas[area.code];
          const marked = areaData.escalas.filter((v) =>
            AREA_SCALES.some((s) => s.value === v)
          ).length;
          return `
            <details class="boletin-area-card" ${aIdx === 0 ? 'open' : ''}>
              <summary class="boletin-area-card__summary">
                <span>${escapeHtml(area.name)}</span>
                <span id="badge-area-${area.code}" class="status-badge ${marked === area.rows ? 'status-badge--success' : 'status-badge--info'}">
                  ${marked} / ${area.rows} marcadas
                </span>
              </summary>
              <div class="boletin-area-card__body">
                <div class="indicator-eval-row" style="background-color:#eef5ff;">
                  <div class="indicator-eval-row__top">
                    <p class="indicator-eval-row__text" id="comp-preview-${area.code}">
                      <strong>Competencia:</strong> ${escapeHtml(areaData.comp || '(Sin competencia configurada)')}
                    </p>
                    <button type="button" class="indicator-edit-btn" data-toggle-edit="comp-${area.code}">
                      Editar competencia
                    </button>
                  </div>
                  <div id="edit-box-comp-${area.code}" class="hidden">
                    <textarea class="form-control" rows="2" maxlength="800" data-edit-area-comp="${area.code}">${escapeHtml(areaData.comp || '')}</textarea>
                  </div>
                </div>

                ${Array.from({ length: area.rows }, (_, rIdx) => {
                  const indText = areaData.ind[rIdx] || '';
                  const chosen = areaData.escalas[rIdx] || '';
                  return `
                    <div class="indicator-eval-row">
                      <div class="indicator-eval-row__top">
                        <p class="indicator-eval-row__text" id="area-preview-${area.code}-${rIdx}">
                          <strong>${rIdx + 1}.</strong> ${escapeHtml(indText || '(Sin texto de indicador configurado)')}
                        </p>
                        <button type="button" class="indicator-edit-btn" data-toggle-edit="area-${area.code}-${rIdx}">
                          Editar texto
                        </button>
                      </div>
                      <div id="edit-box-area-${area.code}-${rIdx}" class="hidden">
                        <textarea class="form-control" rows="2" maxlength="600" data-edit-area-ind="${area.code}:${rIdx}">${escapeHtml(indText)}</textarea>
                      </div>
                      <div class="scale-group" role="radiogroup" aria-label="Escala ${escapeHtml(area.name)} indicador ${rIdx + 1}">
                        ${AREA_SCALES.map(
                          (sc) => `
                            <button
                              type="button"
                              class="scale-btn ${chosen === sc.value ? 'is-selected' : ''}"
                              data-area-scale="${area.code}:${rIdx}"
                              data-value="${escapeHtml(sc.value)}"
                            >${escapeHtml(sc.label)}</button>
                          `
                        ).join('')}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </details>
          `;
        }).join('')}

        <!-- Observaciones opcionales del boletín -->
        <section class="ed-card form-section-card" style="margin-top:16px;">
          <div class="form-group">
            <label class="form-label" for="est-observaciones">Observaciones (opcional)</label>
            <textarea
              id="est-observaciones"
              class="form-control"
              rows="3"
              maxlength="1000"
              placeholder="Observaciones adicionales para el estudiante..."
            >${escapeHtml(est.observaciones || '')}</textarea>
          </div>
        </section>

        <!-- Barra inferior fija de navegación del asistente -->
        <div class="wizard-footer-bar">
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" id="est-prev-btn" class="btn btn-outline-blue">
              ${idx === 0 ? '← Volver a Indicadores' : '← Estudiante anterior'}
            </button>
            <button type="button" id="est-save-draft-btn" class="btn btn-soft">
              Guardar borrador
            </button>
          </div>

          <button type="button" id="est-next-btn" class="btn btn-primary">
            ${idx === total - 1 ? 'Ir al Resumen Final →' : 'Siguiente estudiante →'}
          </button>
        </div>
      </div>
    `;

    wireWizardHeaderListeners();

    function refreshLiveStep3Indicators() {
      const nextVal = getEstudianteValidation(est);
      est.completo = nextVal.completo;

      const summaryEl = document.getElementById('est-val-summary');
      if (summaryEl) {
        summaryEl.textContent = `Ser y Convivir: ${nextVal.serMarked}/${nextVal.serTotal} · Áreas: ${nextVal.areasMarked}/${nextVal.areasTotal}`;
      }
      const badgeEl = document.getElementById('est-val-badge');
      if (badgeEl) {
        badgeEl.className = `status-badge ${nextVal.completo ? 'status-badge--success' : 'status-badge--warning'}`;
        badgeEl.textContent = nextVal.completo ? 'Completo' : 'Pendiente';
      }

      const serBadge = document.getElementById('badge-ser-count');
      if (serBadge) {
        serBadge.className = `status-badge ${nextVal.serMarked === TOTAL_SER_SCALES ? 'status-badge--success' : 'status-badge--purple'}`;
        serBadge.textContent = `${nextVal.serMarked} / ${TOTAL_SER_SCALES} marcadas`;
      }

      for (const area of AREAS_SCHEMA) {
        const areaMarked = est.areas[area.code].escalas.filter((v) =>
          AREA_SCALES.some((s) => s.value === v)
        ).length;
        const aBadge = document.getElementById(`badge-area-${area.code}`);
        if (aBadge) {
          aBadge.className = `status-badge ${areaMarked === area.rows ? 'status-badge--success' : 'status-badge--info'}`;
          aBadge.textContent = `${areaMarked} / ${area.rows} marcadas`;
        }
      }

      const nextCompleteCount = state.students.filter((s) => getEstudianteValidation(s).completo).length;
      const fillEl = document.getElementById('student-progress-fill');
      if (fillEl) {
        fillEl.style.width = `${total > 0 ? Math.round((nextCompleteCount / total) * 100) : 0}%`;
      }
    }

    document.getElementById('est-nombre')?.addEventListener('input', (e) => {
      est.nombre = truncateText(e.target.value, 140);
      refreshLiveStep3Indicators();
      scheduleStudentAutosave();
    });

    document.getElementById('est-observaciones')?.addEventListener('input', (e) => {
      est.observaciones = truncateText(e.target.value, 1000);
      scheduleStudentAutosave();
    });

    container.querySelectorAll('[data-toggle-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-toggle-edit');
        document.getElementById(`edit-box-${key}`)?.classList.toggle('hidden');
      });
    });

    container.querySelectorAll('[data-edit-ser-ind]').forEach((ta) => {
      ta.addEventListener('input', () => {
        const rIdx = Number(ta.getAttribute('data-edit-ser-ind'));
        est.ser.ind[rIdx] = truncateText(ta.value, 600);
        const prev = document.getElementById(`ser-preview-${rIdx}`);
        if (prev) {
          prev.innerHTML = `<strong>${rIdx + 1}.</strong> ${escapeHtml(est.ser.ind[rIdx] || '(Sin texto de indicador configurado)')}`;
        }
        scheduleStudentAutosave();
      });
    });

    container.querySelectorAll('[data-edit-area-comp]').forEach((ta) => {
      ta.addEventListener('input', () => {
        const code = ta.getAttribute('data-edit-area-comp');
        est.areas[code].comp = truncateText(ta.value, 800);
        const prev = document.getElementById(`comp-preview-${code}`);
        if (prev) {
          prev.innerHTML = `<strong>Competencia:</strong> ${escapeHtml(est.areas[code].comp || '(Sin competencia configurada)')}`;
        }
        scheduleStudentAutosave();
      });
    });

    container.querySelectorAll('[data-edit-area-ind]').forEach((ta) => {
      ta.addEventListener('input', () => {
        const [code, rowStr] = ta.getAttribute('data-edit-area-ind').split(':');
        const rIdx = Number(rowStr);
        est.areas[code].ind[rIdx] = truncateText(ta.value, 600);
        const prev = document.getElementById(`area-preview-${code}-${rIdx}`);
        if (prev) {
          prev.innerHTML = `<strong>${rIdx + 1}.</strong> ${escapeHtml(est.areas[code].ind[rIdx] || '(Sin texto de indicador configurado)')}`;
        }
        scheduleStudentAutosave();
      });
    });

    container.querySelectorAll('[data-ser-scale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rIdx = Number(btn.getAttribute('data-ser-scale'));
        const val = btn.getAttribute('data-value');
        est.ser.escalas[rIdx] = val;
        container.querySelectorAll(`[data-ser-scale="${rIdx}"]`).forEach((b) => {
          b.classList.toggle('is-selected', b.getAttribute('data-value') === val);
        });
        refreshLiveStep3Indicators();
        scheduleStudentAutosave();
      });
    });

    container.querySelectorAll('[data-area-scale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-area-scale');
        const [code, rowStr] = key.split(':');
        const rIdx = Number(rowStr);
        const val = btn.getAttribute('data-value');
        est.areas[code].escalas[rIdx] = val;
        container.querySelectorAll(`[data-area-scale="${key}"]`).forEach((b) => {
          b.classList.toggle('is-selected', b.getAttribute('data-value') === val);
        });
        refreshLiveStep3Indicators();
        scheduleStudentAutosave();
      });
    });

    container.querySelectorAll('[data-jump-student]').forEach((chip) => {
      chip.addEventListener('click', async () => {
        const nextIdx = Number(chip.getAttribute('data-jump-student'));
        if (nextIdx === idx) return;
        clearAutosaveTimer();
        try {
          await saveStudentToFirestore(est);
        } catch {
          showToast({
            title: 'No se pudo guardar automáticamente',
            message: 'Cambiaste de estudiante, pero revisa la conexión con Firestore.',
            type: 'warning',
          });
        }
        state.currentStudentIdx = nextIdx;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    document.getElementById('est-save-draft-btn')?.addEventListener('click', async () => {
      clearAutosaveTimer();
      try {
        await saveStudentToFirestore(est);
        showToast({
          title: 'Borrador guardado',
          message: `Se guardaron los datos del estudiante ${est.orden}.`,
          type: 'success',
        });
      } catch {
        showToast({
          title: 'No se pudo guardar el borrador',
          message: 'Ocurrió un error de permisos o conexión con Firestore.',
          type: 'warning',
        });
      }
    });

    document.getElementById('est-prev-btn')?.addEventListener('click', async () => {
      clearAutosaveTimer();
      try {
        await saveStudentToFirestore(est);
      } catch {
        showToast({
          title: 'No se pudo guardar automáticamente',
          message: 'Volviste al paso anterior; recuerda guardar luego.',
          type: 'warning',
        });
      }
      if (idx === 0) {
        state.step = 2;
      } else {
        state.currentStudentIdx = idx - 1;
      }
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.getElementById('est-next-btn')?.addEventListener('click', async () => {
      clearAutosaveTimer();
      try {
        await saveStudentToFirestore(est);
      } catch {
        showToast({
          title: 'No se pudo guardar automáticamente',
          message: 'Avanzaste al siguiente paso, pero revisa los permisos de Firestore.',
          type: 'warning',
        });
      }
      if (idx === total - 1) {
        state.step = 4;
      } else {
        state.currentStudentIdx = idx + 1;
      }
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  function renderStep4() {
    const rows = state.students.map((est, idx) => ({
      est,
      idx,
      val: getEstudianteValidation(est),
    }));

    const incompleteRows = rows.filter((r) => !r.val.completo);
    const allValid = rows.length > 0 && incompleteRows.length === 0;
    const tplState = getCachedTemplateState();
    const hasTemplate = tplState.hasBuffer;
    const canGenerate = allValid && hasTemplate;

    container.innerHTML = `
      <div class="view-animate">
        ${renderWizardHeaderHtml()}
        ${renderTemplateBannerHtml()}

        <section class="ed-card section-card" style="margin-bottom:20px;">
          <div class="section-card__head">
            <div>
              <h2 class="section-card__title">Paso 4: Resumen final del grupo (${escapeHtml(state.formGrado)} · Sección ${escapeHtml(state.formSeccion)})</h2>
              <p class="page-header__subtitle">
                Verifica que todos los estudiantes tengan sus apellidos y nombres completos y todas las escalas marcadas antes de generar los archivos Word.
              </p>
            </div>
            <button type="button" id="step4-generate-btn" class="btn btn-yellow" ${canGenerate ? '' : 'disabled'}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>Generar boletines</span>
            </button>
          </div>

          ${
            !allValid
              ? `
            <div class="auth-feedback-banner auth-feedback-banner--error" style="margin-bottom:16px;">
              Faltan datos en ${incompleteRows.length} estudiante(s). Completa el nombre y todas las escalas (5 de Ser y Convivir y ${TOTAL_AREA_SCALES} de Áreas) para habilitar la generación.
            </div>
          `
              : !hasTemplate
              ? `
            <div class="auth-feedback-banner auth-feedback-banner--error" style="margin-bottom:16px;">
              Todos los ${rows.length} estudiantes están completos. Sube tu formato Word (.docx) en el recuadro superior para habilitar la generación.
            </div>
          `
              : `
            <div class="auth-feedback-banner auth-feedback-banner--info" style="margin-bottom:16px;">
              Todos los ${rows.length} estudiantes están completos y el formato Word está cargado. Haz clic en «Generar boletines» para crear los archivos .docx.
            </div>
          `
          }

          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Apellidos y nombres</th>
                  <th>Ser y Convivir</th>
                  <th>Áreas</th>
                  <th>Estado</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                ${rows
                  .map(({ est, idx, val }) => {
                    const missingParts = [];
                    if (!val.nombreOk) missingParts.push('Falta nombre');
                    if (val.serMarked < val.serTotal) {
                      missingParts.push(`Ser: faltan ${val.serTotal - val.serMarked}`);
                    }
                    if (val.areasMarked < val.areasTotal) {
                      missingParts.push(`Áreas: faltan ${val.areasTotal - val.areasMarked}`);
                    }
                    return `
                      <tr>
                        <td class="tabular-nums"><strong>${est.orden}</strong></td>
                        <td>${est.nombre ? escapeHtml(est.nombre) : '<em style="color:var(--text-muted);">Sin nombre</em>'}</td>
                        <td class="tabular-nums">${val.serMarked} / ${val.serTotal}</td>
                        <td class="tabular-nums">${val.areasMarked} / ${val.areasTotal}</td>
                        <td>
                          ${
                            val.completo
                              ? '<span class="status-badge status-badge--success">Completo</span>'
                              : `<span class="status-badge status-badge--danger">${escapeHtml(missingParts.join(' · '))}</span>`
                          }
                        </td>
                        <td>
                          <button type="button" class="btn btn-soft btn-sm" data-step4-edit="${idx}">
                            Editar estudiante
                          </button>
                        </td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>

        ${
          state.generatedReady && allValid && hasTemplate
            ? `
          <section class="ed-card section-card">
            <div class="section-card__head">
              <div>
                <h2 class="section-card__title">Boletines listos para descargar (.docx y .zip)</h2>
                <p class="page-header__subtitle">
                  Descarga cada boletín de forma individual o todo el grupo en un único archivo .zip.
                </p>
              </div>
              <button type="button" id="btn-download-zip" class="btn btn-primary">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                <span>Descargar todos (.zip)</span>
              </button>
            </div>

            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Estudiante</th>
                    <th>Nombre del archivo Word</th>
                    <th>Descarga individual</th>
                  </tr>
                </thead>
                <tbody>
                  ${state.students
                    .map((est, idx) => {
                      const fname = formatBoletinFilename(est.nombre, state.formGrado, state.formSeccion);
                      return `
                        <tr>
                          <td><strong>${escapeHtml(est.nombre)}</strong></td>
                          <td><code>${escapeHtml(fname)}</code></td>
                          <td>
                            <button type="button" class="btn btn-outline-blue btn-sm" data-dl-single="${idx}">
                              Descargar .docx
                            </button>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          </section>
        `
            : ''
        }

        <div class="wizard-footer-bar">
          <button type="button" id="step4-prev-btn" class="btn btn-outline-blue">← Volver a Estudiantes</button>
          <button type="button" id="step4-list-btn" class="btn btn-soft">Ver lista de boletines</button>
        </div>
      </div>
    `;

    wireWizardHeaderListeners();
    wireTemplateBannerListeners();

    container.querySelectorAll('[data-step4-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.currentStudentIdx = Number(btn.getAttribute('data-step4-edit'));
        state.step = 3;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    document.getElementById('step4-prev-btn')?.addEventListener('click', () => {
      state.step = 3;
      render();
    });

    document.getElementById('step4-list-btn')?.addEventListener('click', async () => {
      state.mode = 'list';
      await refreshBoletinesList();
    });

    function ensureTemplateBuffer() {
      const buffer = getCachedTemplateBuffer();
      if (!buffer) {
        showToast({
          title: 'Falta el formato .docx',
          message: 'Debes subir primero tu formato Word (.docx) en el recuadro superior.',
          type: 'warning',
        });
        return null;
      }
      return buffer;
    }

    document.getElementById('step4-generate-btn')?.addEventListener('click', async () => {
      if (!allValid) return;
      const btn = document.getElementById('step4-generate-btn');
      if (btn) {
        btn.disabled = true;
        btn.querySelector('span').textContent = 'Generando...';
      }

      try {
        const templateBuffer = ensureTemplateBuffer();
        if (!templateBuffer) {
          return;
        }

        // Probar renderizado con el primer estudiante para detectar cualquier error de plantilla
        generateStudentDocxBlob(
          templateBuffer,
          state.students[0],
          state.formGrado,
          state.formSeccion
        );

        state.generatedReady = true;
        if (state.activeBoletinId) {
          try {
            await updateOrRecreateBoletinBatch(state.activeBoletinId, {
              completosCount: state.students.length,
              status: 'generado',
            });
          } catch {
            // Permitir descarga incluso si la actualización de estado en Firestore falla
          }
        }

        showToast({
          title: 'Boletines generados correctamente',
          message: `Se prepararon ${state.students.length} boletines Word listos para descargar.`,
          type: 'success',
        });
        render();
      } catch (error) {
        showToast({
          title: 'Error al generar boletines Word',
          message:
            error?.message ||
            'Verifica que la plantilla Word tenga las etiquetas correctas o vuelva a descargarla.',
          type: 'warning',
        });
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.querySelector('span').textContent = 'Generar boletines';
        }
      }
    });

    container.querySelectorAll('[data-dl-single]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sIdx = Number(btn.getAttribute('data-dl-single'));
        const est = state.students[sIdx];
        if (!est) return;
        try {
          const templateBuffer = ensureTemplateBuffer();
          if (!templateBuffer) return;
          const blob = generateStudentDocxBlob(
            templateBuffer,
            est,
            state.formGrado,
            state.formSeccion
          );
          const filename = formatBoletinFilename(est.nombre, state.formGrado, state.formSeccion);
          downloadSingleDocx(blob, filename);
        } catch (err) {
          showToast({
            title: 'Error al descargar',
            message: err?.message || 'No se pudo generar el archivo Word.',
            type: 'warning',
          });
        }
      });
    });

    document.getElementById('btn-download-zip')?.addEventListener('click', async () => {
      const zipBtn = document.getElementById('btn-download-zip');
      if (zipBtn) zipBtn.disabled = true;
      try {
        const templateBuffer = ensureTemplateBuffer();
        if (!templateBuffer) return;
        await generateAndDownloadAllZip(
          templateBuffer,
          state.students,
          state.formGrado,
          state.formSeccion
        );
        showToast({
          title: 'Archivo ZIP descargado',
          message: `Se comprimieron ${state.students.length} boletines en formato .zip.`,
          type: 'success',
        });
      } catch (err) {
        showToast({
          title: 'Error al generar ZIP',
          message: err?.message || 'No se pudo crear el paquete ZIP.',
          type: 'warning',
        });
      } finally {
        if (zipBtn) zipBtn.disabled = false;
      }
    });
  }

  function render() {
    if (!isMounted()) return;
    if (state.mode === 'list') {
      renderListView();
      return;
    }
    switch (state.step) {
      case 1:
        renderStep1();
        break;
      case 2:
        renderStep2();
        break;
      case 3:
        renderStep3();
        break;
      case 4:
        renderStep4();
        break;
      default:
        renderStep1();
    }
  }

  refreshBoletinesList();
  render();
}
