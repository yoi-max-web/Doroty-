import {
  auth,
  db,
  driveGoogleProvider,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  linkWithPopup,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from './firebase.js';
import { truncateText } from './state.js';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const GDOC_MIME = 'application/vnd.google-apps.document';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

// Caché únicamente en memoria (nunca en localStorage/sessionStorage)
let cachedDriveToken = null;
let cachedTemplateMeta = null;
let cachedTemplateBuffer = null;

export function setDriveAccessToken(token) {
  cachedDriveToken = token || null;
}

export function getDriveAccessToken() {
  return cachedDriveToken;
}

export function clearDriveSession() {
  cachedDriveToken = null;
  cachedTemplateMeta = null;
  cachedTemplateBuffer = null;
}

export function setManualTemplateBuffer(arrayBuffer, fileName) {
  cachedTemplateBuffer = arrayBuffer;
  cachedTemplateMeta = {
    ...(cachedTemplateMeta || {}),
    templateFileName: fileName || 'Plantilla_local.docx',
    source: 'local',
  };
}

export function getCachedTemplateState() {
  return {
    hasToken: Boolean(cachedDriveToken),
    hasBuffer: Boolean(cachedTemplateBuffer),
    meta: cachedTemplateMeta,
  };
}

export async function loadSavedDriveConfig(uid) {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'boletinConfig', uid));
    if (snap.exists()) {
      cachedTemplateMeta = { ...snap.data(), source: 'drive' };
      return cachedTemplateMeta;
    }
  } catch {
    // Silenciar si aún no hay configuración guardada
  }
  return null;
}

export async function authorizeGoogleDrive() {
  const user = auth.currentUser;
  if (!user) {
    const err = new Error('Debes iniciar sesión antes de autorizar Google Drive.');
    err.code = 'AUTH_REQUIRED';
    throw err;
  }

  const hasGoogleLinked = user.providerData?.some((p) => p.providerId === 'google.com');
  try {
    const result = hasGoogleLinked
      ? await reauthenticateWithPopup(user, driveGoogleProvider)
      : await linkWithPopup(user, driveGoogleProvider);

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      const err = new Error('Google no entregó el token de acceso a Drive. Intenta autorizar de nuevo.');
      err.code = 'TOKEN_MISSING';
      throw err;
    }
    cachedDriveToken = credential.accessToken;
    return cachedDriveToken;
  } catch (error) {
    if (error?.code === 'auth/credential-already-in-use') {
      const err = new Error(
        'Esa cuenta de Google ya está asociada a otro usuario de EduReport. Inicia sesión directamente con esa cuenta de Google o carga el archivo .docx manualmente.'
      );
      err.code = 'CREDENTIAL_IN_USE';
      throw err;
    }
    if (error?.code === 'auth/user-mismatch') {
      const err = new Error(
        'Seleccionaste una cuenta de Google distinta a la de tu sesión actual. Selecciona el mismo correo con el que ingresaste.'
      );
      err.code = 'USER_MISMATCH';
      throw err;
    }
    if (error?.code === 'auth/popup-closed-by-user') {
      const err = new Error('Se cerró la ventana de autorización antes de otorgar el permiso de Google Drive.');
      err.code = 'POPUP_CLOSED';
      throw err;
    }
    throw error;
  }
}

async function driveJsonFetch(url, token) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401 || res.status === 403) {
    cachedDriveToken = null;
    const err = new Error('Falta permiso de acceso a Google Drive o la autorización expiró. Vuelve a autorizar Google Drive.');
    err.code = 'PERMISSION_DENIED';
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`Error al consultar Google Drive (código ${res.status}).`);
    err.code = 'DRIVE_HTTP_ERROR';
    throw err;
  }
  return res.json();
}

async function downloadDriveFileBinary(fileId, mimeType, token) {
  const isGoogleDoc = mimeType === GDOC_MIME;
  const endpoint = isGoogleDoc
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(DOCX_MIME)}`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;

  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 401 || res.status === 403) {
    cachedDriveToken = null;
    const err = new Error('Falta permiso de acceso para descargar la plantilla de Google Drive. Vuelve a autorizar.');
    err.code = 'PERMISSION_DENIED';
    throw err;
  }
  if (res.status === 404) {
    const err = new Error('El archivo guardado en caché ya no existe en Google Drive.');
    err.code = 'NOT_FOUND';
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`No se pudo descargar la plantilla desde Google Drive (código ${res.status}).`);
    err.code = 'DOWNLOAD_FAILED';
    throw err;
  }

  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    const err = new Error('El archivo descargado no tiene un formato .docx válido.');
    err.code = 'INVALID_DOCX';
    throw err;
  }
  return buffer;
}

export async function fetchTemplateFromGoogleDrive({ uid, forceSearch = false } = {}) {
  if (!forceSearch && cachedTemplateBuffer) {
    return { buffer: cachedTemplateBuffer, meta: cachedTemplateMeta };
  }

  const token = cachedDriveToken;
  if (!token) {
    const err = new Error('Conecta o autoriza tu cuenta de Google Drive para descargar la plantilla oficial.');
    err.code = 'AUTH_REQUIRED';
    throw err;
  }

  // 1. Si hay fileId guardado en Firestore y no se fuerza búsqueda, intentar descarga directa
  if (!forceSearch && cachedTemplateMeta?.templateFileId) {
    try {
      const metaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cachedTemplateMeta.templateFileId)}?fields=id,name,mimeType,trashed&supportsAllDrives=true`;
      const metaRes = await fetch(metaUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (metaRes.status === 401 || metaRes.status === 403) {
        cachedDriveToken = null;
        const err = new Error('Falta permiso de acceso a Google Drive o el token expiró.');
        err.code = 'PERMISSION_DENIED';
        throw err;
      }
      if (metaRes.ok) {
        const meta = await metaRes.json();
        if (!meta.trashed) {
          const buffer = await downloadDriveFileBinary(meta.id, meta.mimeType, token);
          cachedTemplateBuffer = buffer;
          cachedTemplateMeta = {
            ...cachedTemplateMeta,
            templateFileId: meta.id,
            templateFileName: meta.name,
            templateMimeType: meta.mimeType,
            source: 'drive',
          };
          return { buffer, meta: cachedTemplateMeta };
        }
      }
    } catch (err) {
      if (err?.code === 'PERMISSION_DENIED') throw err;
      // Si el ID en caché falló o fue eliminado, buscar de nuevo en la carpeta Doroty
    }
  }

  // 2. Buscar carpeta "Doroty"
  const folderQuery = `name = 'Doroty' and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const folderData = await driveJsonFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(folderQuery)}&fields=files(id,name)&includeItemsFromAllDrives=true&supportsAllDrives=true`,
    token
  );

  const folders = folderData.files || [];
  if (folders.length === 0) {
    const err = new Error('No se encontró la carpeta «Doroty» en tu Google Drive.');
    err.code = 'FOLDER_NOT_FOUND';
    throw err;
  }

  // 3. Buscar archivo cuyo nombre empiece por "Informe descriptivo" dentro de la carpeta Doroty
  const parentClause = folders.map((f) => `'${f.id}' in parents`).join(' or ');
  const fileQuery = `(${parentClause}) and name contains 'Informe descriptivo' and trashed = false`;
  const fileData = await driveJsonFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(fileQuery)}&fields=files(id,name,mimeType,parents,modifiedTime)&orderBy=modifiedTime desc&includeItemsFromAllDrives=true&supportsAllDrives=true`,
    token
  );

  const candidates = (fileData.files || []).filter((file) =>
    String(file.name || '').trim().toLowerCase().startsWith('informe descriptivo')
  );

  const chosenFile =
    candidates.find(
      (f) => f.mimeType === DOCX_MIME || String(f.name || '').toLowerCase().endsWith('.docx')
    ) ||
    candidates.find((f) => f.mimeType === GDOC_MIME) ||
    null;

  if (!chosenFile) {
    const err = new Error(
      'Se encontró la carpeta «Doroty», pero no hay ningún archivo cuyo nombre empiece por «Informe descriptivo».'
    );
    err.code = 'FILE_NOT_FOUND';
    throw err;
  }

  const buffer = await downloadDriveFileBinary(chosenFile.id, chosenFile.mimeType, token);
  const parentFolder =
    folders.find((f) => (chosenFile.parents || []).includes(f.id)) || folders[0];

  const savedMeta = {
    uid,
    folderId: truncateText(parentFolder.id, 128),
    folderName: truncateText(parentFolder.name, 120),
    templateFileId: truncateText(chosenFile.id, 128),
    templateFileName: truncateText(chosenFile.name, 200),
    templateMimeType: truncateText(chosenFile.mimeType || DOCX_MIME, 160),
    updatedAt: serverTimestamp(),
  };

  if (uid) {
    await setDoc(doc(db, 'boletinConfig', uid), savedMeta);
  }

  cachedTemplateMeta = { ...savedMeta, source: 'drive' };
  cachedTemplateBuffer = buffer;
  return { buffer, meta: cachedTemplateMeta };
}
