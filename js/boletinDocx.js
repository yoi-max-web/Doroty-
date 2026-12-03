import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';

export const MOMENTO_PEDAGOGICO = 'I Momento Pedagógico 2026-2027';

export const GRADOS_BOLETIN = [
  '1er Grado',
  '2do Grado',
  '3er Grado',
  '4to Grado',
  '5to Grado',
  '6to Grado',
  '1er Año',
  '2do Año',
  '3er Año',
  '4to Año',
  '5to Año',
];

export const SECCIONES_BOLETIN = ['A', 'B', 'C', 'D', 'U'];

export const SER_COUNT = 5;

export const SER_SCALES = [
  { value: 'Siempre', tagSuffix: 'siempre', label: 'Siempre' },
  { value: 'Casi siempre', tagSuffix: 'casi', label: 'Casi siempre' },
  { value: 'Algunas veces', tagSuffix: 'algunas', label: 'Algunas veces' },
  { value: 'Nunca', tagSuffix: 'nunca', label: 'Nunca' },
];

export const AREAS_SCHEMA = [
  { code: 'len', name: 'Lenguaje y Comunicación', rows: 6 },
  { code: 'ing', name: 'Inglés', rows: 5 },
  { code: 'mat', name: 'Matemática', rows: 5 },
  { code: 'cn', name: 'Ciencias Naturales', rows: 6 },
  { code: 'cs', name: 'Ciencias Sociales, Ciudadanía e Identidad', rows: 6 },
  { code: 'ef', name: 'Educación Física, Deporte y Recreación', rows: 5 },
  { code: 'cul', name: 'Cultura', rows: 5 },
];

export const AREA_SCALES = [
  { value: 'EX', tagSuffix: 'ex', label: 'EX' },
  { value: 'MB', tagSuffix: 'mb', label: 'MB' },
  { value: 'BU', tagSuffix: 'bu', label: 'BU' },
  { value: 'ME', tagSuffix: 'me', label: 'ME' },
  { value: 'S/R', tagSuffix: 'sr', label: 'S/R' },
];

export const TOTAL_SER_SCALES = SER_COUNT;
export const TOTAL_AREA_SCALES = AREAS_SCHEMA.reduce((acc, a) => acc + a.rows, 0); // 38

export function createEmptyIndicadoresBase() {
  const areas = {};
  for (const area of AREAS_SCHEMA) {
    areas[area.code] = {
      comp: '',
      ind: Array.from({ length: area.rows }, () => ''),
    };
  }
  return {
    ser: Array.from({ length: SER_COUNT }, () => ''),
    areas,
  };
}

export function cloneIndicadoresBase(base) {
  const safeBase = base || createEmptyIndicadoresBase();
  const ser = Array.from({ length: SER_COUNT }, (_, i) =>
    String(safeBase.ser?.[i] || '').slice(0, 600)
  );
  const areas = {};
  for (const area of AREAS_SCHEMA) {
    const src = safeBase.areas?.[area.code] || {};
    areas[area.code] = {
      comp: String(src.comp || '').slice(0, 800),
      ind: Array.from({ length: area.rows }, (_, i) =>
        String(src.ind?.[i] || '').slice(0, 600)
      ),
    };
  }
  return { ser, areas };
}

export function createEmptyEstudiante(orden, indicadoresBase, boletinId = '', ownerUid = '') {
  const base = cloneIndicadoresBase(indicadoresBase);
  const areas = {};
  for (const area of AREAS_SCHEMA) {
    areas[area.code] = {
      comp: base.areas[area.code].comp,
      ind: [...base.areas[area.code].ind],
      escalas: Array.from({ length: area.rows }, () => ''),
    };
  }
  return {
    id: `est_${orden}`,
    boletinId,
    ownerUid,
    orden,
    nombre: '',
    observaciones: '',
    completo: false,
    ser: {
      ind: [...base.ser],
      escalas: Array.from({ length: SER_COUNT }, () => ''),
    },
    areas,
  };
}

export function normalizeEstudianteFromFirestore(docData, indicadoresBase) {
  const base = cloneIndicadoresBase(indicadoresBase);
  const ser = {
    ind: Array.from({ length: SER_COUNT }, (_, i) =>
      String(docData?.ser?.ind?.[i] ?? base.ser[i] ?? '').slice(0, 600)
    ),
    escalas: Array.from({ length: SER_COUNT }, (_, i) =>
      String(docData?.ser?.escalas?.[i] || '').slice(0, 30)
    ),
  };

  const areas = {};
  for (const area of AREAS_SCHEMA) {
    const src = docData?.areas?.[area.code] || {};
    areas[area.code] = {
      comp: String(src.comp ?? base.areas[area.code].comp ?? '').slice(0, 800),
      ind: Array.from({ length: area.rows }, (_, i) =>
        String(src.ind?.[i] ?? base.areas[area.code].ind[i] ?? '').slice(0, 600)
      ),
      escalas: Array.from({ length: area.rows }, (_, i) =>
        String(src.escalas?.[i] || '').slice(0, 20)
      ),
    };
  }

  const normalized = {
    id: `est_${docData?.orden || 1}`,
    boletinId: String(docData?.boletinId || ''),
    ownerUid: String(docData?.ownerUid || ''),
    orden: Number(docData?.orden || 1),
    nombre: String(docData?.nombre || '').slice(0, 140),
    observaciones: String(docData?.observaciones || '').slice(0, 1000),
    completo: false,
    ser,
    areas,
  };
  normalized.completo = isEstudianteCompleto(normalized);
  return normalized;
}

export function getEstudianteValidation(est) {
  const nombreOk = String(est?.nombre || '').trim().length >= 2;
  const serMarked = (est?.ser?.escalas || []).filter((v) =>
    SER_SCALES.some((s) => s.value === v)
  ).length;

  let areasMarked = 0;
  for (const area of AREAS_SCHEMA) {
    const escalas = est?.areas?.[area.code]?.escalas || [];
    areasMarked += escalas.filter((v) =>
      AREA_SCALES.some((s) => s.value === v)
    ).length;
  }

  const completo = nombreOk && serMarked === TOTAL_SER_SCALES && areasMarked === TOTAL_AREA_SCALES;
  return {
    nombreOk,
    serMarked,
    serTotal: TOTAL_SER_SCALES,
    areasMarked,
    areasTotal: TOTAL_AREA_SCALES,
    completo,
  };
}

export function isEstudianteCompleto(est) {
  return getEstudianteValidation(est).completo;
}

export function sanitizeFilenameSegment(text) {
  return String(text || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ');
}

export function formatBoletinFilename(nombre, grado, seccion) {
  const safeName = sanitizeFilenameSegment(nombre) || 'Estudiante';
  const safeGrado = sanitizeFilenameSegment(grado).replace(/\s+/g, '');
  const safeSeccion = sanitizeFilenameSegment(seccion).replace(/\s+/g, '');
  return `Boletin_${safeName}_${safeGrado}${safeSeccion}.docx`;
}

/**
 * Construye el diccionario exacto de etiquetas docxtemplater respetando:
 * {nombre}, {grado}, {seccion}
 * {ser1_ind}..{ser5_ind}, {ser1_siempre}, {ser1_casi}, {ser1_algunas}, {ser1_nunca}
 * {len_comp}, {len1_ind}, {len1_ex}, {len1_mb}, {len1_bu}, {len1_me}, {len1_sr} ...
 */
export function buildDocxTagPayload(est, grado, seccion) {
  const payload = {
    nombre: String(est?.nombre || '').trim(),
    grado: String(grado || '').trim(),
    seccion: String(seccion || '').trim(),
    observaciones: String(est?.observaciones || '').trim(),
  };

  for (let i = 1; i <= SER_COUNT; i++) {
    const idx = i - 1;
    const indText = String(est?.ser?.ind?.[idx] || '').trim();
    const chosenScale = String(est?.ser?.escalas?.[idx] || '');
    payload[`ser${i}_ind`] = indText;
    for (const scale of SER_SCALES) {
      payload[`ser${i}_${scale.tagSuffix}`] = chosenScale === scale.value ? 'X' : '';
    }
  }

  for (const area of AREAS_SCHEMA) {
    const areaData = est?.areas?.[area.code] || {};
    payload[`${area.code}_comp`] = String(areaData.comp || '').trim();
    for (let r = 1; r <= area.rows; r++) {
      const idx = r - 1;
      payload[`${area.code}${r}_ind`] = String(areaData.ind?.[idx] || '').trim();
      const chosenScale = String(areaData.escalas?.[idx] || '');
      for (const scale of AREA_SCALES) {
        payload[`${area.code}${r}_${scale.tagSuffix}`] =
          chosenScale === scale.value ? 'X' : '';
      }
    }
  }

  return payload;
}

/**
 * Rellena la plantilla .docx binaria con docxtemplater + PizZip sin alterar su formato Arial 9pt.
 */
export function generateStudentDocxBlob(templateArrayBuffer, est, grado, seccion) {
  const zip = new PizZip(templateArrayBuffer);
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => '',
  });

  const payload = buildDocxTagPayload(est, grado, seccion);
  doc.render(payload);

  return doc.getZip().generate({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    compression: 'DEFLATE',
  });
}

export function downloadSingleDocx(blob, filename) {
  saveAs(blob, filename);
}

export async function generateAndDownloadAllZip(templateArrayBuffer, students, grado, seccion) {
  const zip = new JSZip();
  const usedNames = new Map();

  for (const est of students) {
    const blob = generateStudentDocxBlob(templateArrayBuffer, est, grado, seccion);
    let filename = formatBoletinFilename(est.nombre, grado, seccion);
    const count = usedNames.get(filename) || 0;
    usedNames.set(filename, count + 1);
    if (count > 0) {
      filename = filename.replace(/\.docx$/i, ` (${count + 1}).docx`);
    }
    zip.file(filename, blob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const safeGrado = sanitizeFilenameSegment(grado).replace(/\s+/g, '');
  const safeSeccion = sanitizeFilenameSegment(seccion).replace(/\s+/g, '');
  saveAs(zipBlob, `Boletines_${safeGrado}${safeSeccion}.zip`);
}
