/**
 * Estado reactivo en memoria sincronizado en tiempo real con Cloud Firestore
 */
export const appState = {
  screen: 'auth', // 'auth' | 'dashboard'
  authTab: 'login', // 'login' | 'register'
  selectedAuthRole: 'asignatura', // 'asignatura' | 'titular'
  currentRoute: 'inicio',
  authReady: false,
  user: null,
  teacher: {
    uid: '',
    nombreCompleto: '',
    correo: '',
    rol: 'asignatura', // 'asignatura' | 'titular'
    grupoAsignado: '8°A',
    asignatura: 'Matemáticas',
  },
  preferences: {
    mostrarSaludoPersonalizado: true,
    lecturaAmplia: false,
    periodoActivo: 'Periodo 2',
  },
  students: [],
  records: [],
  notifications: [],
  filters: {
    search: '',
    grupo: 'Todos',
    asignatura: 'Todas',
    estado: 'Todos',
  },
  boletinSelection: {
    grupo: '',
    estudianteId: '',
    periodo: 'Periodo 2',
  },
};

export function getRoleLabel(rol) {
  return rol === 'titular' ? 'Titular' : 'Docente de asignatura';
}

export function getAllowedRoutesForRole(rol) {
  if (rol === 'titular') {
    return ['inicio', 'informacion-recibida', 'boletines', 'configuracion'];
  }
  return ['inicio', 'enviar-datos', 'configuracion'];
}

export function resetSessionData() {
  appState.user = null;
  appState.currentRoute = 'inicio';
  appState.teacher = {
    uid: '',
    nombreCompleto: '',
    correo: '',
    rol: 'asignatura',
    grupoAsignado: '8°A',
    asignatura: 'Matemáticas',
  };
  appState.preferences = {
    mostrarSaludoPersonalizado: true,
    lecturaAmplia: false,
    periodoActivo: 'Periodo 2',
  };
  appState.students = [];
  appState.records = [];
  appState.notifications = [];
  appState.boletinSelection = {
    grupo: '',
    estudianteId: '',
    periodo: 'Periodo 2',
  };
  document.documentElement.classList.remove('high-legibility');
}

export function calcularDesempeno(nota) {
  const valor = Number(nota);
  if (Number.isNaN(valor)) return 'Básico';
  if (valor >= 4.6) return 'Superior';
  if (valor >= 4.0) return 'Alto';
  if (valor >= 3.0) return 'Básico';
  return 'Bajo';
}

export function getBadgeClassForDesempeno(desempeno) {
  switch (desempeno) {
    case 'Superior':
      return 'status-badge status-badge--success';
    case 'Alto':
      return 'status-badge status-badge--info';
    case 'Básico':
      return 'status-badge status-badge--warning';
    case 'Bajo':
      return 'status-badge status-badge--danger';
    default:
      return 'status-badge status-badge--info';
  }
}

export function getBadgeClassForEstado(estado) {
  switch (estado) {
    case 'Incluido en Boletín':
      return 'status-badge status-badge--success';
    case 'Revisado':
      return 'status-badge status-badge--info';
    case 'Pendiente de Revisión':
      return 'status-badge status-badge--purple';
    default:
      return 'status-badge status-badge--info';
  }
}

export function sanitizeId(raw) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '');
}

export function truncateText(raw, maxLen) {
  return String(raw || '').trim().slice(0, maxLen);
}

/**
 * Hash SHA-256 en minúsculas para buscar titulares en titularesLookup sin exponer correos
 */
export async function sha256Email(email) {
  const normalized = String(email || '').trim().toLowerCase();
  const data = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
