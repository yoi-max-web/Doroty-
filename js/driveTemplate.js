// Almacenamiento en memoria del formato Word (.docx) subido manualmente por el titular

let cachedTemplateMeta = null;
let cachedTemplateBuffer = null;

export function clearTemplateSession() {
  cachedTemplateMeta = null;
  cachedTemplateBuffer = null;
}

export function setManualTemplateBuffer(arrayBuffer, fileName) {
  cachedTemplateBuffer = arrayBuffer || null;
  cachedTemplateMeta = arrayBuffer
    ? {
        templateFileName: fileName || 'Formato_boletin.docx',
        source: 'local',
      }
    : null;
}

export function getCachedTemplateBuffer() {
  return cachedTemplateBuffer;
}

export function getCachedTemplateState() {
  return {
    hasBuffer: Boolean(cachedTemplateBuffer),
    meta: cachedTemplateMeta,
  };
}
