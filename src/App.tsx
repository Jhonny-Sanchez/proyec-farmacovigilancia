/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  fetchErrores,
  updateError,
  deleteRegistro,
  eliminarPDFs,
  recuperarRegistrosLocales,
  ACCION_ELIMINACION,
  verificarCredenciales,
  cambiarClavePropia,
  establecerClaveInicial,
  establecerClaveComoAdmin,
  soportaClavesSeguras,
  fetchUsuarios,
  insertUsuario,
  updateUsuario,
  deleteUsuario,
  seedUsuarios,
  fetchProgramaciones,
  insertProgramacion,
  updateProgramacion,
  deleteProgramacion,
  fetchVolumenes,
  insertVolumen,
  fetchAuditLogs,
  insertAuditLog,
  fetchMedicos,
  insertMedico,
  deleteMedico,
  seedMedicos,
  fetchTiposError,
  insertTipoError,
  deleteTipoError,
  seedTiposError,
  fetchProtocolos,
  insertProtocolo,
  deleteProtocolo,
  seedProtocolos,
  limpiarPdfsVencidos,
  onSyncError,
  appendEventoIA,
} from './dataService';
import { fechaLocalISO } from './utils';
import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
  Usuario,
  RegistroError,
  VolumenFormulas,
  AuditLog,
  UserRole,
  ErrorStatus,
  AccountStatus,
  ProgramacionCita,
  ProtocoloOncologico,
  DocumentoAdjunto,
  ExpedienteIAContexto,
  RegistrosFiltrosState,
  StateHistoryItem,
  MEDICOS_CATALOG,
  TIPOS_DE_ERROR_CATALOG,
} from './types';
import { INITIAL_USERS } from './initialData';
import {
  DEMO_IA_RECORD_ID,
  calcularFingerprintDocumentosIA,
  construirEventoIA,
  construirExpedienteDemoFicticio,
  crearEventoInvalidacionIA,
  esEvaluacionIAInvalidadaPorDocumentos,
  obtenerAlertasIA,
  obtenerDocumentosRelevantesIA,
  obtenerEstadoIA,
  obtenerUltimoEventoIA,
  puedeRolEvaluarYGuardarIA,
} from './lib/iaEvaluacionUtils';
import {
  analizarDocumentosExpediente,
  obtenerPaqueteVerificadoLocal,
  type ArchivoLocalDocIA,
  type ResultadoAnalisisExpedienteIA,
} from './lib/expedienteIaService';

// Categorías documentales de un expediente (las ocho carpetas de PDF).
const CATEGORIAS_DOC = [
  'historia_clinica',
  'politerapia_monoterapia',
  'formula_medica',
  'consentimiento_informado',
  'resultados_laboratorio',
  'resultados_imagenes',
  'autorizacion_eps',
  'otros_documentos',
] as const;

// Vistas con carga diferida (code splitting): cada módulo se descarga solo
// cuando el usuario navega hacia él, reduciendo el JS inicial de la app.
const DashboardView = lazy(() => import('./components/DashboardView'));
const NuevoRegistroView = lazy(() => import('./components/NuevoRegistroView'));
const RegistrosView = lazy(() => import('./components/RegistrosView'));
const ReportesView = lazy(() => import('./components/ReportesView'));
const ExportarExcelView = lazy(() => import('./components/ExportarExcelView'));
const UsuariosView = lazy(() => import('./components/UsuariosView'));
const RolesPermisosView = lazy(() => import('./components/RolesPermisosView'));
const AuditLogView = lazy(() => import('./components/AuditLogView'));
const ConfiguracionView = lazy(() => import('./components/ConfiguracionView'));
const GuiaUsuarioView = lazy(() => import('./components/GuiaUsuarioView'));
const ProgramacionCitasView = lazy(() => import('./components/ProgramacionCitasView'));
const LaboratorioIAView = lazy(() => import('./components/LaboratorioIAView'));
const ProveedoresIAModule = lazy(() => import('./components/ProveedoresIAModule'));
import type { ProveedorIAId } from './components/ProveedoresIAModule';
import CambiarClaveModal from './components/CambiarClaveModal';

// Icon imports
import {
  Activity,
  LogOut,
  User as UserIcon,
  Bell,
  Search,
  LayoutDashboard,
  PlusCircle,
  FileSpreadsheet,
  BarChart3,
  Users,
  ShieldCheck,
  FileCheck,
  Layers,
  Settings,
  X,
  AlertTriangle,
  Lock,
  BookOpen,
  Calendar,
  KeyRound,
  CheckCircle2,
  BrainCircuit,
  Plug,
} from 'lucide-react';

// Esqueleto de carga mostrado mientras se descarga el módulo de cada vista
function PageLoader() {
  return (
    <div className="space-y-4 animate-pulse" role="status" aria-label="Cargando módulo">
      <div className="h-8 w-64 bg-[#131B2E] rounded-lg" />
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 bg-[#131B2E] border border-[#1F2937] rounded-xl" />
        ))}
      </div>
      <div className="h-64 bg-[#131B2E] border border-[#1F2937] rounded-xl" />
      <span className="sr-only">Cargando…</span>
    </div>
  );
}

// Avisos flotantes: sincronización inicial con Supabase, errores de guardado
// y expedientes recuperados del respaldo local.
function SyncStatus({
  sincronizando,
  syncError,
  avisoRecuperacion,
  onDismiss,
  onDismissRecuperacion,
}: {
  sincronizando: boolean;
  syncError: string | null;
  avisoRecuperacion: string | null;
  onDismiss: () => void;
  onDismissRecuperacion: () => void;
}) {
  return (
    <>
      {avisoRecuperacion && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-start gap-2.5 bg-[#0F1D26] border border-emerald-500/40 rounded-xl px-4 py-3 text-xs text-emerald-200 shadow-2xl max-w-md"
        >
          <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
          <span>{avisoRecuperacion}</span>
          <button
            onClick={onDismissRecuperacion}
            aria-label="Cerrar aviso de recuperación"
            className="text-emerald-400 hover:text-white transition flex-shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {sincronizando && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-2.5 bg-[#131B2E] border border-[#1F2937] rounded-full px-4 py-2 text-xs text-[#9CA3AF] shadow-2xl"
        >
          <span
            className="w-3.5 h-3.5 border-2 border-[#3B82F6] border-t-transparent rounded-full animate-spin"
            aria-hidden="true"
          />
          Sincronizando datos con el servidor…
        </div>
      )}
      {syncError && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-start gap-2.5 bg-[#1F1315] border border-red-500/40 rounded-xl px-4 py-3 text-xs text-red-300 shadow-2xl max-w-md"
        >
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
          <span>{syncError}</span>
          <button
            onClick={onDismiss}
            aria-label="Cerrar aviso de error"
            className="text-red-400 hover:text-white transition flex-shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
}

export default function App() {
  // 1. Core persistent states loaded from LocalStorage
  const [users, setUsers] = useState<Usuario[]>(() => {
    const saved = localStorage.getItem('onco_users');
    return saved ? JSON.parse(saved) : INITIAL_USERS;
  });

  // El sistema arranca vacío: la única fuente de datos es Supabase
  // (localStorage funciona solo como caché de la última lectura).
  const [errors, setErrors] = useState<RegistroError[]>(() => {
    const saved = localStorage.getItem('onco_errors');
    return saved ? JSON.parse(saved) : [];
  });

  const [volumes, setVolumes] = useState<VolumenFormulas[]>(() => {
    const saved = localStorage.getItem('onco_volumes');
    return saved ? JSON.parse(saved) : [];
  });

  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => {
    const saved = localStorage.getItem('onco_audit_logs');
    return saved ? JSON.parse(saved) : [];
  });

  const [currentUser, setCurrentUser] = useState<Usuario | null>(() => {
    const saved = localStorage.getItem('onco_current_user');
    return saved ? JSON.parse(saved) : null;
  });

  const [programaciones, setProgramaciones] = useState<ProgramacionCita[]>(() => {
    const saved = localStorage.getItem('onco_programaciones');
    return saved ? JSON.parse(saved) : [];
  });

  const [medicos, setMedicos] = useState<string[]>(() => {
    const saved = localStorage.getItem('onco_medicos');
    return saved ? JSON.parse(saved) : MEDICOS_CATALOG;
  });

  const [tiposError, setTiposError] = useState<string[]>(() => {
    const saved = localStorage.getItem('onco_tipos_error');
    return saved ? JSON.parse(saved) : TIPOS_DE_ERROR_CATALOG;
  });

  const [protocolos, setProtocolos] = useState<ProtocoloOncologico[]>(() => {
    const saved = localStorage.getItem('onco_protocolos');
    return saved ? JSON.parse(saved) : [];
  });

  const [activePage, setActivePage] = useState<string>('dashboard');
  const [selectedError, setSelectedError] = useState<RegistroError | null>(null);

  // Search input in header
  const [globalSearch, setGlobalSearch] = useState('');

  // Login inputs & public academic AI Lab toggle
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginError, setLoginError] = useState('');
  const [showPublicAiLab, setShowPublicAiLab] = useState(false);

  // Notification list panel toggle
  const [showNotificationPanel, setShowNotificationPanel] = useState(false);

  // Security modal: change own password
  const [showPasswordModal, setShowPasswordModal] = useState(false);

  // Estado de carga inicial (visible) y último error de sincronización
  const [sincronizando, setSincronizando] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [avisoRecuperacion, setAvisoRecuperacion] = useState<string | null>(null);

  // Contraseña de la sesión, SOLO en memoria (nunca en localStorage). La base
  // la exige para que un Administrador pueda restablecer la clave de otra
  // cuenta: así ese permiso se apoya en la identidad de quien lo ejerce.
  const [claveSesion, setClaveSesion] = useState<string | null>(null);

  // Estado IA autenticado, EXCLUSIVAMENTE en memoria de sesión (nunca en localStorage ni en modoPublico)
  const [selectedAiRecordId, setSelectedAiRecordId] = useState<string | null>(null);
  const [aiReturnFromDetail, setAiReturnFromDetail] = useState<boolean>(false);
  const [registrosFiltros, setRegistrosFiltros] = useState<RegistrosFiltrosState | null>(null);
  const [analyzingAiIds, setAnalyzingAiIds] = useState<Record<string, boolean>>({});
  const [extraccionesEnMemoria, setExtraccionesEnMemoria] = useState<
    Record<string, ResultadoAnalisisExpedienteIA>
  >({});
  const [demoAiRecord, setDemoAiRecord] = useState<RegistroError | null>(null);
  const demoArchivoLocalRef = useRef<ArchivoLocalDocIA | null>(null);
  const pendingUpdatePromiseRef = useRef<Record<string, Promise<unknown>>>({});

  // Preferencia UI de proveedor/modelo para explicaciones sintéticas (nunca contiene llaves API)
  const [proveedorIA, setProveedorIA] = useState<ProveedorIAId>(() => {
    const saved = localStorage.getItem('onco_ai_provider');
    if (
      saved === 'gemini' ||
      saved === 'openai' ||
      saved === 'anthropic' ||
      saved === 'deepseek' ||
      saved === 'compatible'
    ) {
      return saved;
    }
    return 'gemini';
  });
  const [modeloIA, setModeloIA] = useState('');
  const actualizarProveedorIA = (id: ProveedorIAId) => {
    setProveedorIA(id);
    localStorage.setItem('onco_ai_provider', id);
  };

  const limpiarEstadoIASesion = () => {
    setSelectedAiRecordId(null);
    setAiReturnFromDetail(false);
    setRegistrosFiltros(null);
    setAnalyzingAiIds({});
    setExtraccionesEnMemoria({});
    setDemoAiRecord(null);
    demoArchivoLocalRef.current = null;
  };

  // Cuando una escritura en Supabase falla, dataService lo notifica aquí
  // para mostrarle al usuario un aviso en pantalla (antes moría en consola).
  useEffect(() => {
    onSyncError((mensaje) => setSyncError(mensaje));
    return () => onSyncError(null);
  }, []);

  // Sync back to local storage
  useEffect(() => {
    localStorage.setItem('onco_users', JSON.stringify(users));
  }, [users]);

  useEffect(() => {
    localStorage.setItem('onco_errors', JSON.stringify(errors));
  }, [errors]);

  useEffect(() => {
    localStorage.setItem('onco_volumes', JSON.stringify(volumes));
  }, [volumes]);

  useEffect(() => {
    localStorage.setItem('onco_audit_logs', JSON.stringify(auditLogs));
  }, [auditLogs]);

  useEffect(() => {
    localStorage.setItem('onco_programaciones', JSON.stringify(programaciones));
  }, [programaciones]);

  useEffect(() => {
    localStorage.setItem('onco_medicos', JSON.stringify(medicos));
  }, [medicos]);

  useEffect(() => {
    localStorage.setItem('onco_tipos_error', JSON.stringify(tiposError));
  }, [tiposError]);

  useEffect(() => {
    localStorage.setItem('onco_protocolos', JSON.stringify(protocolos));
  }, [protocolos]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('onco_current_user', JSON.stringify(currentUser));
    } else {
      localStorage.removeItem('onco_current_user');
    }
  }, [currentUser]);

  // BLOQUEO DE ROL: la sesión activa siempre refleja el registro real del
  // usuario en la base de datos. Si el Administrador le cambia el rol, se
  // actualiza aquí; si la cuenta fue eliminada o inactivada, la sesión se
  // cierra. Esto también neutraliza manipulaciones manuales del
  // localStorage (onco_current_user): el rol adulterado se sobrescribe con
  // el rol verdadero apenas se cargan los usuarios desde Supabase.
  useEffect(() => {
    if (!currentUser) return;
    const enBase = users.find((u) => u.id_usuario === currentUser.id_usuario);
    if (!enBase || enBase.estado_cuenta === 'Inactivo') {
      setCurrentUser(null);
      setActivePage('dashboard');
      setSelectedError(null);
      return;
    }
    if (enBase.rol !== currentUser.rol) {
      setCurrentUser((prev) => (prev ? { ...prev, rol: enBase.rol } : prev));
    }
  }, [users, currentUser]);
  // Cargar todos los datos desde Supabase solo cuando existe una sesión
  // autenticada. La vista pública del experimento académico nunca consulta
  // pacientes ni tablas de Supabase.
  useEffect(() => {
    limpiarEstadoIASesion();
    if (!currentUser) {
      setSincronizando(false);
      return;
    }
    setSincronizando(true);
    // Política de retención: primero se eliminan los PDF de registros
    // gestionados hace más de 4 meses y luego se cargan los datos al día.
    // Un resultado null significa fallo de lectura (se conserva la caché);
    // una lista vacía significa que la base realmente está vacía.
    const cargaErrores = limpiarPdfsVencidos()
      .catch(() => undefined) // la limpieza nunca debe impedir la carga de registros
      .then(() => fetchErrores())
      .then(async (data) => {
        if (!data) return; // falló la lectura: se conserva el respaldo local
        setErrors(data);

        // RED DE SEGURIDAD: expedientes que quedaron guardados solo en este
        // equipo (el fallo de códigos duplicados los dejaba fuera de la base
        // sin avisar). Se reingresan con un código nuevo y sus PDF se
        // reubican. Si el paciente ya está en el servidor no se toca nada.
        const respaldo = localStorage.getItem('onco_errors');
        if (!respaldo) return;
        let locales: RegistroError[] = [];
        try {
          locales = JSON.parse(respaldo);
        } catch {
          return;
        }
        const recuperados = await recuperarRegistrosLocales(locales, data);
        if (recuperados.length === 0) return;

        const alDia = await fetchErrores();
        if (alDia) setErrors(alDia);
        for (const r of recuperados) {
          addAuditLog(
            'Recuperación de Expediente',
            `Se recuperó el expediente de ${r.paciente}, que había quedado guardado únicamente en este equipo por un código duplicado (${r.idOriginal}). Quedó registrado en la base de datos con el código ${r.idNuevo} junto con sus documentos.`
          );
        }
        setAvisoRecuperacion(
          `Se recuperaron ${recuperados.length} expediente(s) que habían quedado guardados solo en este equipo: ${recuperados
            .map((r) => `${r.paciente} → ${r.idNuevo}`)
            .join(', ')}. Ya están en la base de datos.`
        );
      });
    // Las cuentas base solo se siembran cuando la tabla está VACÍA (primera
    // instalación). Así, los usuarios eliminados por el Administrador no
    // "reviven" al recargar la aplicación.
    const cargas: Promise<unknown>[] = [
      cargaErrores,
      fetchUsuarios().then(async (data) => {
        if (data.length > 0) {
          setUsers(data);
        } else {
          await seedUsuarios(INITIAL_USERS);
          const sembrados = await fetchUsuarios();
          if (sembrados.length > 0) setUsers(sembrados);
        }
      }),
      fetchProgramaciones().then((data) => {
        if (data) setProgramaciones(data);
      }),
      fetchVolumenes().then((data) => {
        if (data) setVolumes(data);
      }),
      fetchAuditLogs().then((data) => {
        if (data) setAuditLogs(data);
      }),
      fetchMedicos().then((data) => {
        if (data.length > 0) setMedicos(data);
        else return seedMedicos(MEDICOS_CATALOG); // primera vez: siembra el catálogo base
      }),
      fetchTiposError().then((data) => {
        if (data.length > 0) setTiposError(data);
        else return seedTiposError(TIPOS_DE_ERROR_CATALOG); // primera vez: siembra la clasificación base
      }),
      fetchProtocolos().then(async (data) => {
        if (data === null) return; // falló la lectura: se conserva lo que haya en memoria
        if (data.length > 0) {
          setProtocolos(data);
          return;
        }
        // Primera vez: se siembra el catálogo institucional de protocolos
        // oncológicos. Se carga bajo demanda para no engordar el paquete
        // inicial de la aplicación.
        const { PROTOCOLOS_ONCOLOGIA } = await import('./protocolosCatalogo');
        const hoy = fechaLocalISO();
        const catalogo: ProtocoloOncologico[] = PROTOCOLOS_ONCOLOGIA.map((p) => ({
          ...p,
          creado_por: 'Sistema',
          fecha_creacion: hoy,
        }));
        setProtocolos(catalogo);
        await seedProtocolos(catalogo);
      }),
    ];
    // El indicador de sincronización se oculta cuando todo terminó (bien o mal)
    Promise.allSettled(cargas).then(() => setSincronizando(false));
  }, [currentUser?.id_usuario]);

  // Operational scheduling handlers
  const handleAddProgramacion = (newProg: ProgramacionCita) => {
    setProgramaciones((prev) => [newProg, ...prev]);
    insertProgramacion(newProg);
    addAuditLog(
      'Creación Programación',
      `Agendó sesión para paciente ${newProg.nombre_paciente} ${newProg.apellidos_paciente} (C.C. ${newProg.numero_documento}) para el Ciclo ${newProg.ciclo_actual}, Día ${newProg.dia_aplicacion} el día ${newProg.fecha_aplicacion}.`
    );
  };

  const handleUpdateProgramacionEstado = (id: string, nuevoEstado: 'Programada' | 'Realizada' | 'Cancelada') => {
    setProgramaciones((prev) =>
      prev.map((p) =>
        p.id_programacion === id ? { ...p, estado_programacion: nuevoEstado } : p
      )
    );
    updateProgramacion(id, { estado_programacion: nuevoEstado });
    const item = programaciones.find((p) => p.id_programacion === id);
    if (item) {
      addAuditLog(
        'Modificación Programación',
        `Cambió el estado de programación de la de ${item.nombre_paciente} ${item.apellidos_paciente} a ${nuevoEstado}.`
      );
    }
  };

  const handleUpdateProgramacionConfirmacion = (id: string, confirmacion: 'Si' | 'No' | 'Pendiente', motivo?: string) => {
    setProgramaciones((prev) =>
      prev.map((p) =>
        p.id_programacion === id
          ? { ...p, confirmacion_paciente: confirmacion, motivo_desacuerdo: motivo }
          : p
      )
    );
    updateProgramacion(id, { confirmacion_paciente: confirmacion, motivo_desacuerdo: motivo });
    const item = programaciones.find((p) => p.id_programacion === id);
    if (item) {
      addAuditLog(
        'Confirmación Paciente',
        `Paciente ${item.nombre_paciente} ${item.apellidos_paciente} respondió a notificación: ${confirmacion}.${confirmacion === 'No' && motivo ? ` Motivo de desacuerdo: ${motivo}` : ''}`
      );
    }
  };

  const handleDeleteProgramacion = (id: string) => {
    const item = programaciones.find((p) => p.id_programacion === id);
    setProgramaciones((prev) => prev.filter((p) => p.id_programacion !== id));
    deleteProgramacion(id);
    if (item) {
      addAuditLog(
        'Eliminación Programación',
        `Eliminó la programación de aplicación de ${item.nombre_paciente} ${item.apellidos_paciente} programada para el día ${item.fecha_aplicacion}.`
      );
    }
  };

  // 2. Helper to log events in the immutable Audit Log
  const addAuditLog = (action: string, detail: string) => {
    const now = new Date();
    const yr = now.getFullYear();
    const mo = String(now.getMonth() + 1).padStart(2, '0');
    const dy = String(now.getDate()).padStart(2, '0');
    const hr = String(now.getHours()).padStart(2, '0');
    const mn = String(now.getMinutes()).padStart(2, '0');
    const sc = String(now.getSeconds()).padStart(2, '0');

    const newLog: AuditLog = {
      // Id único por marca de tiempo: evita choques de clave primaria
      // cuando varios equipos escriben en la misma base de datos.
      id: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fecha: `${yr}-${mo}-${dy}`,
      hora: `${hr}:${mn}:${sc}`,
      usuario: currentUser ? currentUser.nombre_usuario : 'Invitado',
      accion: action,
      detalle: detail,
    };
    setAuditLogs((prev) => [newLog, ...prev]);
    insertAuditLog(newLog);
  };

  // 3. Authenticate user
  //
  // La comprobación la hace la BASE DE DATOS (función verificar_credenciales):
  // la contraseña ya no viaja al navegador ni se compara aquí. Mientras el
  // script supabase/setup.sql no esté aplicado, la función no existe y se
  // recurre al método anterior para que nadie quede fuera del sistema.
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');

    if (!loginUser.trim() || !loginPass.trim()) {
      setLoginError('Por favor ingrese su usuario y contraseña.');
      return;
    }

    const remoto = await verificarCredenciales(loginUser.trim(), loginPass);

    if (remoto.errorConexion) {
      setLoginError(remoto.errorConexion);
      return;
    }

    let matched: Usuario | null = null;
    if (remoto.soportado) {
      matched = remoto.usuario;
    } else {
      const buscarEnLista = (lista: Usuario[]) =>
        lista.find(
          (u) =>
            u.nombre_usuario.toLowerCase() === loginUser.trim().toLowerCase() &&
            u.contrasena === loginPass
        ) || null;
      matched = buscarEnLista(users);
      if (!matched) {
        const remotos = await fetchUsuarios();
        if (remotos.length > 0) {
          setUsers(remotos);
          matched = buscarEnLista(remotos);
        }
      }
    }

    if (!matched) {
      setLoginError('Nombre de usuario o contraseña incorrectos.');
      return;
    }

    if (matched.estado_cuenta === 'Inactivo') {
      setLoginError('Su cuenta se encuentra inactiva. Contacte al administrador.');
      return;
    }

    // Success login
    limpiarEstadoIASesion();
    setClaveSesion(loginPass);
    setShowPublicAiLab(false);
    setCurrentUser(matched);
    setActivePage('dashboard');
    setSelectedError(null);

    // Write audit trail
    const tempUser = matched.nombre_usuario;
    const now = new Date();
    const logTime = `${fechaLocalISO(now)} ${now.toTimeString().split(' ')[0]}`;
    // Directly append log using current values to avoid waiting state cycle
    const newLog: AuditLog = {
      id: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fecha: fechaLocalISO(now),
      hora: now.toTimeString().split(' ')[0],
      usuario: tempUser,
      accion: 'Sesión Iniciada',
      detalle: `El usuario ${tempUser} inició sesión exitosamente en el sistema en ${logTime}.`,
    };
    setAuditLogs((prev) => [newLog, ...prev]);
    insertAuditLog(newLog);

    setLoginUser('');
    setLoginPass('');
  };

  const handleLogout = () => {
    if (currentUser) {
      addAuditLog('Sesión Cerrada', `El usuario ${currentUser.nombre_usuario} cerró sesión voluntariamente.`);
    }
    limpiarEstadoIASesion();
    setClaveSesion(null);
    setShowPublicAiLab(false);
    setCurrentUser(null);
    setActivePage('dashboard');
    setSelectedError(null);
  };

  // ==================== CONEXIÓN BANDEJA -> EXPEDIENTE -> LABORATORIO IA ====================

  const aplicarHistorialLocalRegistro = (idRegistro: string, historial: StateHistoryItem[]) => {
    if (idRegistro === DEMO_IA_RECORD_ID) {
      setDemoAiRecord((prev) => (prev ? { ...prev, historial_estados: historial } : prev));
      return;
    }
    setErrors((prev) =>
      prev.map((err) =>
        err.id_registro === idRegistro ? { ...err, historial_estados: historial } : err
      )
    );
    setSelectedError((prev) =>
      prev && prev.id_registro === idRegistro
        ? { ...prev, historial_estados: historial }
        : prev
    );
  };

  const construirExpedienteIAContexto = (registro: RegistroError): ExpedienteIAContexto => {
    const ultimo = obtenerUltimoEventoIA(registro);
    const docs = obtenerDocumentosRelevantesIA(registro).map(({ categoria, doc }) => ({
      categoria,
      id_documento: doc.id_documento,
      nombre_archivo: doc.nombre_archivo,
      fecha_carga: doc.fecha_carga,
      tamano: doc.tamano,
      tiene_archivo_en_nube: Boolean(doc.url && !doc.url.startsWith('blob:')),
    }));

    return {
      id_registro: registro.id_registro,
      estado_actual: registro.estado_actual,
      estado_ia: obtenerEstadoIA(registro),
      documentos_fingerprint: calcularFingerprintDocumentosIA(registro),
      ultimo_evento_ia: ultimo?.evaluacion_ia ?? null,
      invalidado_por_documentos: esEvaluacionIAInvalidadaPorDocumentos(registro),
      documentos_relevantes: docs,
      es_demo_ficticio: registro.id_registro === DEMO_IA_RECORD_ID,
    };
  };

  const guardarEventoEnRegistro = async (
    registro: RegistroError,
    evento: StateHistoryItem
  ): Promise<{ ok: boolean; mensaje?: string; eventoGuardado?: StateHistoryItem }> => {
    if (registro.id_registro === DEMO_IA_RECORD_ID) {
      const siguienteHistorial = [...(registro.historial_estados || []), evento];
      setDemoAiRecord((prev) =>
        prev
          ? { ...prev, historial_estados: siguienteHistorial }
          : { ...registro, historial_estados: siguienteHistorial }
      );
      return { ok: true, eventoGuardado: evento };
    }

    if (pendingUpdatePromiseRef.current[registro.id_registro]) {
      await pendingUpdatePromiseRef.current[registro.id_registro].catch(() => undefined);
    }

    const resp = await appendEventoIA(registro.id_registro, evento);
    if (resp.ok && resp.historialActualizado) {
      aplicarHistorialLocalRegistro(registro.id_registro, resp.historialActualizado);
      return { ok: true, eventoGuardado: resp.eventoGuardado ?? evento };
    }
    return {
      ok: false,
      mensaje: resp.mensaje || 'No se pudo guardar el evento IA en historial_estados.',
    };
  };

  // Extracción local en segundo plano (sin bloquear ni revertir cargas de documentos)
  const ejecutarAnalisisSegundoPlano = async (
    registro: RegistroError,
    archivosLocales: ArchivoLocalDocIA[] = [],
    origen: 'registro_nuevo' | 'adjunto_documento' | 'analisis_manual' = 'adjunto_documento'
  ) => {
    if (!currentUser) return;
    const idReg = registro.id_registro;
    const docsRelevantes = obtenerDocumentosRelevantesIA(registro);

    // Si se modificaron/eliminaron soportes relevantes y ya no quedan PDF relevantes:
    if (docsRelevantes.length === 0) {
      setExtraccionesEnMemoria((prev) => {
        const copia = { ...prev };
        delete copia[idReg];
        return copia;
      });
      if (origen === 'adjunto_documento' && obtenerUltimoEventoIA(registro)) {
        const eventoInvalidacion = crearEventoInvalidacionIA(
          registro,
          currentUser.nombre_usuario,
          'Se actualizaron o retiraron documentos relevantes del expediente; evaluación IA previa invalidada.',
          'invalidacion_documental'
        );
        await guardarEventoEnRegistro(registro, eventoInvalidacion);
      } else if (origen === 'analisis_manual') {
        const eventoSinDocs = construirEventoIA(registro, currentUser.nombre_usuario, {
          estado_ia: 'datos_insuficientes',
          origen: 'analisis_manual',
          documentos_fingerprint: calcularFingerprintDocumentosIA(registro),
          puntaje: null,
          alerta_qf: false,
          variables_resumen: {
            extraidas: 0,
            faltantes: 26,
            conflictos: 0,
            invalidas: 0,
            candidatos_revisar: 0,
          },
          resumen_motivo:
            'El expediente no contiene PDFs en Historia Clínica, Resultados de Laboratorio, Fórmula Médica ni Politerapia/Monoterapia; faltan las 26 variables.',
        });
        await guardarEventoEnRegistro(registro, eventoSinDocs);
      }
      return;
    }

    setAnalyzingAiIds((prev) => ({ ...prev, [idReg]: true }));
    try {
      const archivosParaAnalisis =
        idReg === DEMO_IA_RECORD_ID && archivosLocales.length === 0 && demoArchivoLocalRef.current
          ? [demoArchivoLocalRef.current]
          : archivosLocales;

      const resultado = await analizarDocumentosExpediente({
        registro,
        archivosLocales: archivosParaAnalisis,
      });

      setExtraccionesEnMemoria((prev) => ({ ...prev, [idReg]: resultado }));

      const evento = construirEventoIA(registro, currentUser.nombre_usuario, {
        estado_ia: resultado.extraccion.estadoSugerido,
        origen,
        documentos_fingerprint: resultado.documentos_fingerprint,
        modelo_formato: resultado.modelo_formato,
        modelo_hash: resultado.modelo_hash,
        umbral_referencia: resultado.umbral_referencia,
        puntaje: null,
        alerta_qf: false,
        variables_resumen: {
          extraidas: resultado.extraccion.noNulasCount,
          faltantes: resultado.extraccion.faltantesCount,
          conflictos: resultado.extraccion.conflictosCount,
          invalidas: resultado.extraccion.invalidasCount,
          candidatos_revisar: resultado.extraccion.candidatosCount,
        },
        procedencia_resumen: resultado.procedenciaResumen,
        resumen_motivo: resultado.resumenMotivo,
        invalidado_por_cambio_documental: origen === 'adjunto_documento',
      });

      const guardado = await guardarEventoEnRegistro(registro, evento);
      if (!guardado.ok && idReg !== DEMO_IA_RECORD_ID) {
        setSyncError(
          `Extracción local completada para ${idReg}, pero no se pudo registrar en el servidor: ${guardado.mensaje}`
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Fallo inesperado durante lectura local de PDF.';
      const eventoError = construirEventoIA(registro, currentUser.nombre_usuario, {
        estado_ia: 'error_lectura',
        origen,
        documentos_fingerprint: calcularFingerprintDocumentosIA(registro),
        puntaje: null,
        alerta_qf: false,
        resumen_motivo: msg,
        invalidado_por_cambio_documental: origen === 'adjunto_documento',
      });
      await guardarEventoEnRegistro(registro, eventoError);
    } finally {
      setAnalyzingAiIds((prev) => {
        const copia = { ...prev };
        delete copia[idReg];
        return copia;
      });
    }
  };

  const handleAnalizarDocumentosExpediente = async (registro: RegistroError) => {
    await ejecutarAnalisisSegundoPlano(registro, [], 'analisis_manual');
  };

  const handleGuardarEventoIA = async (
    idRegistro: string,
    evento: StateHistoryItem
  ): Promise<{ ok: boolean; mensaje?: string; eventoGuardado?: StateHistoryItem }> => {
    if (!currentUser || !puedeRolEvaluarYGuardarIA(currentUser.rol)) {
      return {
        ok: false,
        mensaje: 'Solo Químico Farmacéutico o Administrador pueden confirmar y guardar evaluaciones IA.',
      };
    }

    const registroObjetivo =
      idRegistro === DEMO_IA_RECORD_ID
        ? demoAiRecord
        : errors.find((e) => e.id_registro === idRegistro) || null;
    if (!registroObjetivo) {
      return { ok: false, mensaje: `El expediente ${idRegistro} no está disponible en memoria.` };
    }

    const res = await guardarEventoEnRegistro(registroObjetivo, evento);
    if (res.ok && idRegistro !== DEMO_IA_RECORD_ID && evento.evaluacion_ia) {
      addAuditLog(
        'Evaluación IA Experimental',
        `Registró evaluación IA (${evento.evaluacion_ia.estado_ia}) en el expediente ${idRegistro} sin modificar su estado clínico del trámite.`
      );
    }
    return res;
  };

  const handleAbrirLaboratorioIA = (registro: RegistroError, desdeDetalle: boolean) => {
    if (!currentUser) return;
    setSelectedAiRecordId(registro.id_registro);
    setAiReturnFromDetail(desdeDetalle);
    setActivePage('laboratorio_ia');

    // Si aún no tenemos la extracción actualizada en memoria para los documentos vigentes,
    // leer localmente los PDF del expediente sin sobrescribir una evaluación IA ya guardada por el QF.
    const fpActual = calcularFingerprintDocumentosIA(registro);
    const cacheado = extraccionesEnMemoria[registro.id_registro];
    if (!cacheado || cacheado.documentos_fingerprint !== fpActual) {
      const docs = obtenerDocumentosRelevantesIA(registro);
      if (docs.length > 0) {
        const idReg = registro.id_registro;
        setAnalyzingAiIds((prev) => ({ ...prev, [idReg]: true }));
        const archivosLocales =
          idReg === DEMO_IA_RECORD_ID && demoArchivoLocalRef.current
            ? [demoArchivoLocalRef.current]
            : [];
        void analizarDocumentosExpediente({ registro, archivosLocales })
          .then((res) => {
            setExtraccionesEnMemoria((prev) => ({ ...prev, [idReg]: res }));
          })
          .catch(() => undefined)
          .finally(() => {
            setAnalyzingAiIds((prev) => {
              const copia = { ...prev };
              delete copia[idReg];
              return copia;
            });
          });
      }
    }
  };

  const handleVolverDesdeLaboratorioIA = () => {
    const idActual = selectedAiRecordId;
    const regresarDetalle = aiReturnFromDetail;
    setSelectedAiRecordId(null);
    setAiReturnFromDetail(false);

    if (regresarDetalle && idActual && idActual !== DEMO_IA_RECORD_ID) {
      const regActualizado = errors.find((e) => e.id_registro === idActual) || null;
      setSelectedError(regActualizado);
    } else if (!regresarDetalle) {
      setSelectedError(null);
    }
    setActivePage('registros');
  };

  const handleProbarDemoBandejaIA = async () => {
    if (!currentUser) return;
    try {
      const paquete = await obtenerPaqueteVerificadoLocal();
      const { registro, archivoPdfSintetico, bytesPdf } = construirExpedienteDemoFicticio(
        paquete,
        currentUser.nombre_usuario
      );
      const localDoc: ArchivoLocalDocIA = {
        categoria: 'resultados_laboratorio',
        idDocumento: registro.resultados_laboratorio[0].id_documento,
        file: archivoPdfSintetico,
        bytes: bytesPdf,
      };
      demoArchivoLocalRef.current = localDoc;
      setDemoAiRecord(registro);

      const analisis = await analizarDocumentosExpediente({
        registro,
        paquete,
        archivosLocales: [localDoc],
      });
      setExtraccionesEnMemoria((prev) => ({ ...prev, [DEMO_IA_RECORD_ID]: analisis }));

      const eventoInicial = construirEventoIA(registro, currentUser.nombre_usuario, {
        estado_ia: analisis.extraccion.estadoSugerido,
        origen: 'demo_ficticio',
        documentos_fingerprint: analisis.documentos_fingerprint,
        modelo_formato: analisis.modelo_formato,
        modelo_hash: analisis.modelo_hash,
        umbral_referencia: analisis.umbral_referencia,
        puntaje: null,
        alerta_qf: false,
        variables_resumen: {
          extraidas: analisis.extraccion.noNulasCount,
          faltantes: analisis.extraccion.faltantesCount,
          conflictos: analisis.extraccion.conflictosCount,
          invalidas: analisis.extraccion.invalidasCount,
          candidatos_revisar: analisis.extraccion.candidatosCount,
        },
        procedencia_resumen: analisis.procedenciaResumen,
        resumen_motivo: analisis.resumenMotivo,
      });

      setDemoAiRecord({
        ...registro,
        historial_estados: [...registro.historial_estados, eventoInicial],
      });
      setSelectedAiRecordId(DEMO_IA_RECORD_ID);
      setAiReturnFromDetail(false);
      setActivePage('laboratorio_ia');
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? `No se pudo iniciar la demo Bandeja -> IA: ${err.message}`
          : 'No se pudo iniciar la demo Bandeja -> IA.'
      );
    }
  };

  // Alta de un expediente que la BASE DE DATOS YA CONFIRMÓ.
  // El formulario de Nuevo Registro es quien lo crea en el servidor (allí se
  // adjudica el código definitivo y se anexan los PDF); aquí solo se refleja
  // en pantalla y se deja el asiento de auditoría. Antes esta función hacía
  // el insert "a ciegas" y por eso podía anunciar un éxito que nunca ocurrió.
  const handleAddError = (newError: RegistroError) => {
  setErrors((prev) => [newError, ...prev]);
  addAuditLog('Reporte de Error', `Registró con éxito el error ${newError.id_registro} de ${newError.nombre_paciente} ${newError.apellidos_paciente}.`);
};

  // Update validation state transitions
  const handleUpdateErrorStatus = (
  id: string,
  newStatus: ErrorStatus,
  updatedFields?: Partial<RegistroError>
) => {
  const target = errors.find((err) => err.id_registro === id);
  if (!target) return;

  const statusChanged = newStatus !== target.estado_actual;
  const updatedHistory = statusChanged
    ? [
        ...target.historial_estados,
        {
          estado: newStatus,
          fecha: fechaLocalISO(),
          hora: new Date().toTimeString().split(' ')[0],
          usuario: currentUser ? currentUser.nombre_usuario : 'Sistema',
        },
      ]
    : target.historial_estados;

  const updatedRecord: RegistroError = {
    ...target,
    estado_actual: newStatus,
    historial_estados: updatedHistory,
    ...(updatedFields || {}),
  };

  setErrors((prev) => prev.map((err) => (err.id_registro === id ? updatedRecord : err)));

  const promesaUpdate = updateError(id, {
    estado_actual: newStatus,
    historial_estados: updatedHistory,
    ...(updatedFields || {}),
  });
  pendingUpdatePromiseRef.current[id] = promesaUpdate;

  if (statusChanged) {
    addAuditLog('Trazabilidad Estado', `Avanzó el estado del registro ${id} hacia la fase: ${newStatus}.`);
  } else {
    addAuditLog('Modificación Registro', `Se actualizaron datos o documentos del paciente ${id}.`);
  }
};

  // Eliminar definitivamente un expediente (SOLO Administrador).
  //
  // Orden deliberado: primero se deja el asiento de auditoría con todos los
  // datos del expediente (audit_logs es inmutable, así que la huella de lo
  // eliminado sobrevive), luego se borra la fila y por último sus PDF del
  // almacenamiento —la política del bucket solo permite retirar archivos que
  // ya no pertenecen a ningún registro—.
  const handleDeleteError = async (
    id: string,
    motivo: string
  ): Promise<{ ok: boolean; mensaje?: string }> => {
    if (!currentUser || currentUser.rol !== 'Administrador') {
      return { ok: false, mensaje: 'Solo un Administrador puede eliminar expedientes.' };
    }
    const target = errors.find((e) => e.id_registro === id);
    if (!target) return { ok: false, mensaje: 'El expediente ya no existe.' };

    const rutas = CATEGORIAS_DOC.flatMap((cat) =>
      ((target[cat] as DocumentoAdjunto[]) || []).map((d) => d.url).filter((u): u is string => !!u)
    );

    // El asiento va primero y menciona la cédula: además de dejar la huella
    // de lo eliminado, es la marca que impide que la recuperación automática
    // de respaldos locales vuelva a resucitar este expediente en otro equipo.
    addAuditLog(
      ACCION_ELIMINACION,
      `Eliminó definitivamente el expediente ${id} del paciente ${target.nombre_paciente} ${target.apellidos_paciente} (C.C. ${target.numero_documento}, EPS ${target.eps}, médico ${target.medico}), registrado el ${target.fecha_registro} por ${target.usuario_registro} y en estado ${target.estado_actual}, junto con sus ${rutas.length} documento(s) PDF. Motivo indicado: ${motivo}`
    );

    const borrado = await deleteRegistro(id);
    if (!borrado.ok) {
      addAuditLog(
        'Intento de Eliminación',
        `El intento de eliminar el expediente ${id} no prosperó: ${borrado.mensaje || 'error del servidor'}. El expediente sigue en el sistema.`
      );
      return { ok: false, mensaje: borrado.mensaje };
    }

    const eliminados = await eliminarPDFs(rutas);
    if (rutas.length > 0 && eliminados < rutas.length) {
      addAuditLog(
        'Retiro de Documentos',
        `Del expediente ${id} se retiraron ${eliminados} de ${rutas.length} documento(s) del almacenamiento; los restantes quedaron sin expediente asociado.`
      );
    }

    setErrors((prev) => prev.filter((e) => e.id_registro !== id));
    setSelectedError((prev) => (prev && prev.id_registro === id ? null : prev));
    return { ok: true };
  };

  // Create new user account (Admin only).
  // La contraseña inicial la cifra el servidor: nunca se guarda en la tabla
  // como texto legible.
  const handleAddUser = async (newUser: Usuario) => {
    const { contrasena, ...sinClave } = newUser;
    setUsers((prev) => [...prev, sinClave as Usuario]);
    await insertUsuario(newUser);
    if (contrasena && (await soportaClavesSeguras())) {
      await establecerClaveInicial(newUser.id_usuario, contrasena);
    }
    addAuditLog('Gestión Usuarios', `Creó la cuenta de usuario ${newUser.nombre_usuario} (${newUser.rol}).`);
  };

  // Cambiar la identidad de una cuenta (Administrador).
  // Pensado para corregir cuentas creadas con datos de prueba: el nombre de
  // usuario y el nombre completo se pueden rectificar sin borrar la cuenta,
  // conservando su historial en registros y auditoría.
  const handleUpdateUserIdentity = (
    id_usuario: string,
    nuevoUsuario: string,
    nuevoNombreCompleto: string
  ): { ok: boolean; mensaje?: string } => {
    if (!currentUser || currentUser.rol !== 'Administrador') {
      return { ok: false, mensaje: 'Solo un Administrador puede modificar los datos de una cuenta.' };
    }
    const target = users.find((u) => u.id_usuario === id_usuario);
    if (!target) return { ok: false, mensaje: 'La cuenta ya no existe.' };

    const usuarioLimpio = nuevoUsuario.trim().toLowerCase();
    const nombreLimpio = nuevoNombreCompleto.trim();

    if (!usuarioLimpio || !nombreLimpio) {
      return { ok: false, mensaje: 'El nombre de usuario y el nombre completo son obligatorios.' };
    }
    if (!/^[a-z0-9._-]{3,30}$/.test(usuarioLimpio)) {
      return {
        ok: false,
        mensaje: 'El nombre de usuario debe tener entre 3 y 30 caracteres y solo puede contener letras, números, punto, guion y guion bajo.',
      };
    }
    if (
      users.some(
        (u) => u.id_usuario !== id_usuario && u.nombre_usuario.toLowerCase() === usuarioLimpio
      )
    ) {
      return { ok: false, mensaje: `El nombre de usuario "${usuarioLimpio}" ya está en uso por otra cuenta.` };
    }
    if (usuarioLimpio === target.nombre_usuario && nombreLimpio === target.nombre_completo) {
      return { ok: false, mensaje: 'No hay cambios que guardar.' };
    }

    setUsers((prev) =>
      prev.map((u) =>
        u.id_usuario === id_usuario
          ? { ...u, nombre_usuario: usuarioLimpio, nombre_completo: nombreLimpio }
          : u
      )
    );
    if (currentUser.id_usuario === id_usuario) {
      setCurrentUser((prev) =>
        prev ? { ...prev, nombre_usuario: usuarioLimpio, nombre_completo: nombreLimpio } : prev
      );
    }
    updateUsuario(id_usuario, {
      nombre_usuario: usuarioLimpio,
      nombre_completo: nombreLimpio,
    });
    addAuditLog(
      'Gestión Usuarios',
      `Rectificó los datos de la cuenta ${target.nombre_usuario} (${target.nombre_completo}): ahora es ${usuarioLimpio} (${nombreLimpio}). El historial previo de esa cuenta se conserva.`
    );
    return { ok: true };
  };

  // Restablecer la contraseña de OTRA cuenta (Administrador).
  // El servidor exige la contraseña del propio Administrador para aceptarlo.
  const handleResetUserPassword = async (
    id_usuario: string,
    nuevaClave: string
  ): Promise<{ ok: boolean; mensaje?: string }> => {
    if (!currentUser || currentUser.rol !== 'Administrador') {
      return { ok: false, mensaje: 'Solo un Administrador puede restablecer contraseñas.' };
    }
    const target = users.find((u) => u.id_usuario === id_usuario);
    if (!target) return { ok: false, mensaje: 'La cuenta ya no existe.' };
    if (nuevaClave.length < 6) {
      return { ok: false, mensaje: 'La contraseña debe tener mínimo 6 caracteres.' };
    }

    if (await soportaClavesSeguras()) {
      if (!claveSesion) {
        return {
          ok: false,
          mensaje: 'Por seguridad debe volver a iniciar sesión antes de restablecer la contraseña de otra cuenta.',
        };
      }
      const r = await establecerClaveComoAdmin(
        currentUser.nombre_usuario,
        claveSesion,
        id_usuario,
        nuevaClave
      );
      if (!r.ok) return { ok: false, mensaje: r.mensaje || 'El servidor no aceptó el cambio.' };
    } else {
      setUsers((prev) =>
        prev.map((u) => (u.id_usuario === id_usuario ? { ...u, contrasena: nuevaClave } : u))
      );
      updateUsuario(id_usuario, { contrasena: nuevaClave });
    }

    addAuditLog(
      'Gestión Usuarios',
      `Restableció la contraseña de acceso de la cuenta ${target.nombre_usuario} (${target.nombre_completo}).`
    );
    return { ok: true };
  };

  // Manage Medicos (Admin / Programador / Registro etc. - let's allow it in Usuarios view for authorized roles, or admin only. We can pass it)
  const handleAddMedico = (nuevoMedico: string) => {
    setMedicos((prev) => {
      if (prev.includes(nuevoMedico)) return prev;
      return [...prev, nuevoMedico];
    });
    insertMedico(nuevoMedico);
    addAuditLog('Gestión Médicos', `Registró al nuevo médico prescriptor: ${nuevoMedico}.`);
  };

  const handleDeleteMedico = (medicoEliminar: string) => {
    setMedicos((prev) => prev.filter((m) => m !== medicoEliminar));
    deleteMedico(medicoEliminar);
    addAuditLog('Gestión Médicos', `Eliminó al médico prescriptor: ${medicoEliminar}.`);
  };

  // Manage catálogo de tipos de error (clasificación de hallazgo)
  const handleAddTipoError = (nuevoTipo: string) => {
    setTiposError((prev) => {
      if (prev.includes(nuevoTipo)) return prev;
      return [...prev, nuevoTipo];
    });
    insertTipoError(nuevoTipo);
    addAuditLog('Gestión Tipos de Error', `Agregó el tipo de error a la clasificación de hallazgo: ${nuevoTipo}.`);
  };

  const handleDeleteTipoError = (tipoEliminar: string) => {
    setTiposError((prev) => prev.filter((t) => t !== tipoEliminar));
    deleteTipoError(tipoEliminar);
    addAuditLog('Gestión Tipos de Error', `Eliminó el tipo de error de la clasificación de hallazgo: ${tipoEliminar}.`);
  };

  // Manage protocolos oncológicos
  const handleAddProtocolo = (nuevoProtocolo: ProtocoloOncologico) => {
    setProtocolos((prev) => {
      if (prev.some((p) => p.nombre === nuevoProtocolo.nombre)) return prev;
      return [...prev, nuevoProtocolo];
    });
    insertProtocolo(nuevoProtocolo);
    addAuditLog(
      'Gestión Protocolos',
      `Agregó el protocolo oncológico: ${nuevoProtocolo.nombre} — Patología: ${nuevoProtocolo.patologia || 'No especificada'} — Frecuencia: ${nuevoProtocolo.frecuencia_aplicacion} — Ciclos: ${nuevoProtocolo.cantidad_ciclos}.`
    );
  };

  const handleDeleteProtocolo = (nombreProtocolo: string) => {
    setProtocolos((prev) => prev.filter((p) => p.nombre !== nombreProtocolo));
    deleteProtocolo(nombreProtocolo);
    addAuditLog('Gestión Protocolos', `Eliminó el protocolo oncológico: ${nombreProtocolo}.`);
  };

  // Delete a user account permanently (Admin only).
  // Protections: the main 'admin' account and the session's own account
  // can never be deleted (also enforced in the UI and by the RLS policy).
  const handleDeleteUser = (id_usuario: string) => {
    const target = users.find((u) => u.id_usuario === id_usuario);
    if (!target) return;
    if (target.nombre_usuario === 'admin') return;
    if (currentUser && currentUser.id_usuario === id_usuario) return;

    setUsers((prev) => prev.filter((u) => u.id_usuario !== id_usuario));
    deleteUsuario(id_usuario);
    addAuditLog(
      'Gestión Usuarios',
      `Eliminó definitivamente la cuenta de usuario ${target.nombre_usuario} (${target.nombre_completo} - ${target.rol}) del sistema. Su trazabilidad histórica en registros y auditoría se conserva.`
    );
  };

  // Change own password (every logged-in user, security requirement).
  // Con la protección instalada, la contraseña actual la verifica el servidor
  // y solo allí queda guardada (cifrada); el navegador nunca la almacena.
  const handleChangePassword = async (
    claveActual: string,
    nuevaClave: string
  ): Promise<{ ok: boolean; mensaje?: string }> => {
    if (!currentUser) return { ok: false, mensaje: 'No hay una sesión activa.' };
    const id = currentUser.id_usuario;

    const remoto = await cambiarClavePropia(currentUser.nombre_usuario, claveActual, nuevaClave);

    if (remoto.soportado) {
      if (!remoto.ok) {
        return { ok: false, mensaje: remoto.mensaje || 'La contraseña actual es incorrecta.' };
      }
    } else {
      // Método anterior, mientras la base no tenga la protección aplicada.
      if (currentUser.contrasena !== claveActual) {
        return { ok: false, mensaje: 'La contraseña actual es incorrecta.' };
      }
      setUsers((prev) =>
        prev.map((u) => (u.id_usuario === id ? { ...u, contrasena: nuevaClave } : u))
      );
      setCurrentUser((prev) => (prev ? { ...prev, contrasena: nuevaClave } : prev));
      updateUsuario(id, { contrasena: nuevaClave });
    }

    setClaveSesion(nuevaClave);
    addAuditLog(
      'Cambio de Contraseña',
      `El usuario ${currentUser.nombre_usuario} actualizó su propia contraseña de acceso por seguridad.`
    );
    return { ok: true };
  };

  // Toggle user active status (Admin only)
  const handleUpdateUserStatus = (id_usuario: string, status: AccountStatus) => {
    setUsers((prev) =>
      prev.map((u) => (u.id_usuario === id_usuario ? { ...u, estado_cuenta: status } : u))
    );
    updateUsuario(id_usuario, { estado_cuenta: status });
    const targetUsr = users.find((u) => u.id_usuario === id_usuario)?.nombre_usuario || id_usuario;
    addAuditLog('Gestión Usuarios', `Actualizó el estado de la cuenta ${targetUsr} a: ${status}.`);
  };

  // Update user role (Admin only)
  const handleUpdateUserRole = (id_usuario: string, role: UserRole) => {
    // BLOQUEO DE ROL: solo el Administrador gestiona roles y ningún usuario
    // (ni siquiera el Administrador) puede modificar el rol de su propia sesión.
    if (!currentUser || currentUser.rol !== 'Administrador') return;
    if (id_usuario === currentUser.id_usuario) {
      addAuditLog(
        'Gestión Usuarios',
        `Intento bloqueado: ${currentUser.nombre_usuario} intentó modificar su propio rol.`
      );
      return;
    }
    setUsers((prev) =>
      prev.map((u) => (u.id_usuario === id_usuario ? { ...u, rol: role } : u))
    );
    updateUsuario(id_usuario, { rol: role });
    const targetUsr = users.find((u) => u.id_usuario === id_usuario)?.nombre_usuario || id_usuario;
    addAuditLog('Gestión Usuarios', `Modificó el rol de cuenta de ${targetUsr} hacia: ${role}.`);
  };

  // Log formula volumes totals (denominators)
  const handleAddVolume = (newVol: VolumenFormulas) => {
    setVolumes((prev) => [...prev, newVol]);
    insertVolumen(newVol);
    addAuditLog('Carga Denominadores', `Registró ${newVol.cantidad_formulas_validadas} fórmulas validadas totales para la EPS ${newVol.eps}.`);
  };

  // Enforce access control according to the role permissions matrix
  const hasAccess = (page: string): boolean => {
    if (!currentUser) return false;
    const r = currentUser.rol;

    if (r === 'Administrador') return true; // Has total permission

    if (
      page === 'dashboard' ||
      page === 'registros' ||
      page === 'detalle_registro' ||
      page === 'guia_usuario' ||
      page === 'laboratorio_ia' ||
      page === 'proveedores_ia'
    ) {
      return true; // everyone sees these
    }

    if (page === 'nuevo_registro') {
      return r === 'Registro';
    }

    if (page === 'programacion_citas') {
      return r === 'Programador' || r === 'QuimicoFarmaceutico';
    }

    if (page === 'reportes') {
      return r === 'Consulta' || r === 'QuimicoFarmaceutico';
    }

    if (page === 'configuracion') {
      return r === 'QuimicoFarmaceutico';
    }

    // restricted configuration screens
    return false;
  };

  // Calculated inbox alert for current role
  const getPendingAlerts = () => {
    if (!currentUser) return [];
    const r = currentUser.rol;

    if (r === 'QuimicoFarmaceutico') {
      return errors.filter(
        (e) => e.estado_actual === 'ENTREGADO_QF' || e.estado_actual === 'CORREGIDA_PENDIENTE_VERIFICACION'
      );
    }
    if (r === 'Registro') {
      return errors.filter((e) => e.estado_actual === 'CON_ERROR_REGISTRADO');
    }
    return [];
  };

  const pendingInboxAlerts = getPendingAlerts();
  const registrosParaAlertasIA = demoAiRecord ? [demoAiRecord, ...errors] : errors;
  const aiAlerts =
    currentUser && puedeRolEvaluarYGuardarIA(currentUser.rol)
      ? obtenerAlertasIA(registrosParaAlertasIA)
      : [];
  const totalBellAlerts = pendingInboxAlerts.length + aiAlerts.length;

  // Route layout renderer
  const renderPage = () => {
    if (!hasAccess(activePage)) {
      return (
        <div className="bg-[#131B2E] border border-red-500/20 p-8 rounded-xl text-center space-y-4 max-w-xl mx-auto my-12 shadow-2xl">
          <AlertTriangle className="w-12 h-12 text-red-400 mx-auto animate-bounce" />
          <h3 className="text-lg font-bold text-[#F3F4F6]">Acceso Restringido</h3>
          <p className="text-xs text-[#9CA3AF] leading-relaxed">
            Su rol actual (<strong className="text-blue-400">{currentUser?.rol}</strong>) no posee permisos autorizados para acceder a este módulo.
          </p>
          <div className="pt-2">
            <button
              onClick={() => setActivePage('dashboard')}
              className="px-4 py-2 bg-[#3B82F6] hover:bg-blue-600 text-xs font-semibold text-white rounded-lg transition"
            >
              Volver al Dashboard Seguro
            </button>
          </div>
        </div>
      );
    }

    switch (activePage) {
      case 'dashboard':
        return (
          <DashboardView
            errors={errors}
            volumes={volumes}
            onNavigate={(page) => {
              setActivePage(page);
              setSelectedError(null);
            }}
            onSelectError={(err) => {
              setSelectedError(err);
              setActivePage('registros');
            }}
          />
        );
      case 'nuevo_registro':
        return (
          <NuevoRegistroView
            currentUser={currentUser!}
            errors={errors}
            onAddError={handleAddError}
            onUpdateErrorStatus={handleUpdateErrorStatus}
            onNavigate={setActivePage}
            medicos={medicos}
            onTriggerAiExtraction={(registro, archivosLocales, origen) => {
              void ejecutarAnalisisSegundoPlano(registro, archivosLocales, origen);
            }}
          />
        );
      case 'registros':
        return (
          <RegistrosView
            errors={errors}
            currentUser={currentUser!}
            selectedError={selectedError}
            onSelectError={setSelectedError}
            onUpdateErrorStatus={handleUpdateErrorStatus}
            onDeleteError={handleDeleteError}
            onNavigate={setActivePage}
            tiposError={tiposError}
            filtrosBandeja={registrosFiltros}
            onFiltrosBandejaChange={setRegistrosFiltros}
            analyzingAiIds={analyzingAiIds}
            demoAiRecord={demoAiRecord}
            onCerrarDemoAi={() => {
              setDemoAiRecord(null);
              demoArchivoLocalRef.current = null;
              setExtraccionesEnMemoria((prev) => {
                const copia = { ...prev };
                delete copia[DEMO_IA_RECORD_ID];
                return copia;
              });
              if (selectedAiRecordId === DEMO_IA_RECORD_ID) {
                setSelectedAiRecordId(null);
              }
            }}
            onEvaluarEnLaboratorioIA={(registro, desdeDetalle) =>
              handleAbrirLaboratorioIA(registro, desdeDetalle)
            }
            onAnalizarDocumentosIA={(registro) => {
              void handleAnalizarDocumentosExpediente(registro);
            }}
            onTriggerAiExtraction={(registro, archivosLocales, origen) => {
              void ejecutarAnalisisSegundoPlano(registro, archivosLocales, origen);
            }}
            onProbarDemoBandejaIA={() => {
              void handleProbarDemoBandejaIA();
            }}
          />
        );
      case 'reportes':
        return <ReportesView errors={errors} volumes={volumes} onNavigate={setActivePage} medicos={medicos} />;
      case 'exportar_excel':
        return (
          <ExportarExcelView
            errors={errors}
            volumes={volumes}
            auditLogs={auditLogs}
            onNavigate={setActivePage}
            onAddAuditLog={addAuditLog}
          />
        );
      case 'usuarios':
        return (
          <UsuariosView
            users={users}
            currentUser={currentUser!}
            onAddUser={handleAddUser}
            onUpdateUserStatus={handleUpdateUserStatus}
            onUpdateUserRole={handleUpdateUserRole}
            onUpdateUserIdentity={handleUpdateUserIdentity}
            onResetUserPassword={handleResetUserPassword}
            onDeleteUser={handleDeleteUser}
            onNavigate={setActivePage}
            medicos={medicos}
            onAddMedico={handleAddMedico}
            onDeleteMedico={handleDeleteMedico}
            tiposError={tiposError}
            onAddTipoError={handleAddTipoError}
            onDeleteTipoError={handleDeleteTipoError}
            protocolos={protocolos}
            onAddProtocolo={handleAddProtocolo}
            onDeleteProtocolo={handleDeleteProtocolo}
          />
        );
      case 'roles_permisos':
        return <RolesPermisosView onNavigate={setActivePage} onAddAuditLog={addAuditLog} />;
      case 'audit_log':
        return <AuditLogView auditLogs={auditLogs} onNavigate={setActivePage} />;
      case 'configuracion':
        return (
          <ConfiguracionView
            volumes={volumes}
            currentUser={currentUser!}
            onAddVolume={handleAddVolume}
            onNavigate={setActivePage}
            medicos={medicos}
          />
        );
      case 'guia_usuario':
        return (
          <GuiaUsuarioView
            onNavigate={setActivePage}
            currentUserRole={currentUser!.rol}
          />
        );
      case 'programacion_citas':
        return (
          <ProgramacionCitasView
            errors={errors}
            programaciones={programaciones}
            onAddProgramacion={handleAddProgramacion}
            onUpdateProgramacionEstado={handleUpdateProgramacionEstado}
            onUpdateProgramacionConfirmacion={handleUpdateProgramacionConfirmacion}
            onDeleteProgramacion={handleDeleteProgramacion}
            onNavigate={setActivePage}
            currentUser={currentUser!}
            protocolos={protocolos}
          />
        );
      case 'laboratorio_ia': {
        const registroActivoIA =
          selectedAiRecordId === DEMO_IA_RECORD_ID
            ? demoAiRecord
            : selectedAiRecordId
              ? errors.find((e) => e.id_registro === selectedAiRecordId) || null
              : null;
        const contextoExpediente = registroActivoIA
          ? construirExpedienteIAContexto(registroActivoIA)
          : null;
        const extraccionActual = registroActivoIA
          ? extraccionesEnMemoria[registroActivoIA.id_registro]?.extraccion ?? null
          : null;

        return (
          <LaboratorioIAView
            expedienteContexto={contextoExpediente}
            extraccionExpediente={extraccionActual}
            analizandoDocumentos={
              registroActivoIA ? Boolean(analyzingAiIds[registroActivoIA.id_registro]) : false
            }
            currentUserRole={currentUser!.rol}
            onAnalizarDocumentosExpediente={
              registroActivoIA
                ? () => handleAnalizarDocumentosExpediente(registroActivoIA)
                : undefined
            }
            onGuardarEventoIA={handleGuardarEventoIA}
            onVolverExpediente={handleVolverDesdeLaboratorioIA}
            onSalirDemoFicticio={() => {
              setSelectedAiRecordId(null);
              setAiReturnFromDetail(false);
            }}
            proveedorIASeleccionado={proveedorIA}
            onCambiarProveedorIA={actualizarProveedorIA}
            modeloIAPersonalizado={modeloIA}
            onCambiarModeloIA={setModeloIA}
          />
        );
      }
      case 'proveedores_ia':
        return (
          <ProveedoresIAModule
            esVistaIndependiente
            proveedorSeleccionado={proveedorIA}
            onCambiarProveedor={actualizarProveedorIA}
            modeloPersonalizado={modeloIA}
            onCambiarModelo={setModeloIA}
            onVolver={() => {
              setActivePage('dashboard');
              setSelectedError(null);
            }}
            onIrLaboratorio={() => {
              setActivePage('laboratorio_ia');
              setSelectedError(null);
              setSelectedAiRecordId(null);
              setAiReturnFromDetail(false);
            }}
          />
        );
      default:
        return <div className="text-[#F3F4F6] text-xs">Página en construcción</div>;
    }
  };

  // Auth Guard
  if (!currentUser) {
    if (showPublicAiLab) {
      return (
        <Suspense
          fallback={
            <div className="min-h-screen bg-[#0B1120] p-4 sm:p-6">
              <PageLoader />
            </div>
          }
        >
          <LaboratorioIAView
            modoPublico
            onVolverInicio={() => setShowPublicAiLab(false)}
            proveedorIASeleccionado={proveedorIA}
            onCambiarProveedorIA={actualizarProveedorIA}
            modeloIAPersonalizado={modeloIA}
            onCambiarModeloIA={setModeloIA}
          />
        </Suspense>
      );
    }
    return (
      <div className="min-h-screen bg-[#0B1120] text-[#F3F4F6] flex flex-col items-center justify-center p-4 relative font-sans">
        {/* Background ambient lighting dots */}
        <div className="absolute top-1/4 left-1/4 w-72 h-72 bg-blue-500/5 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-1/4 right-1/4 w-72 h-72 bg-cyan-500/5 rounded-full blur-3xl pointer-events-none" />

        <div className="w-full max-w-md space-y-6 relative z-10">
          {/* Logo Title Block */}
          <div className="text-center space-y-2">
            <div className="inline-flex p-3 rounded-2xl bg-[#131B2E] border border-[#1F2937] text-[#22D3EE] shadow-xl animate-pulse">
              <Activity className="w-8 h-8" />
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-[#F3F4F6]">
              Registro de Farmacovigilancia en Oncología
            </h1>
            <p className="text-xs text-[#9CA3AF] max-w-xs mx-auto">
              Sistema de Trazabilidad de Errores en Fórmulas Médicas para Farmacia y Áreas Clínicas
            </p>
          </div>

          {/* Login Credentials Panel */}
          <div className="bg-[#131B2E] border border-[#1F2937] rounded-2xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center gap-2 border-b border-[#1F2937] pb-3 text-[#F3F4F6]">
              <Lock className="w-4 h-4 text-[#3B82F6]" />
              <h2 className="text-sm font-bold">Autenticación de Cuenta</h2>
            </div>

            {loginError && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-[#EF4444] text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#9CA3AF]">Nombre de Usuario</label>
                <input
                  id="login-username-input"
                  type="text"
                  autoComplete="username"
                  placeholder="ej. admin, jregente01..."
                  value={loginUser}
                  onChange={(e) => setLoginUser(e.target.value)}
                  className="w-full bg-[#0B1120] border border-[#1F2937] rounded-lg px-3 py-2 text-xs text-[#F3F4F6] placeholder-gray-600 focus:border-[#3B82F6] outline-none transition"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#9CA3AF]">Contraseña</label>
                <input
                  id="login-password-input"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Ingrese contraseña..."
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  className="w-full bg-[#0B1120] border border-[#1F2937] rounded-lg px-3 py-2 text-xs text-[#F3F4F6] placeholder-gray-600 focus:border-[#3B82F6] outline-none transition font-mono"
                  required
                />
              </div>

              <button
                id="login-submit-btn"
                type="submit"
                className="w-full py-2 bg-[#3B82F6] hover:bg-blue-600 text-xs font-bold text-white rounded-lg transition shadow-md"
              >
                Ingresar al Sistema
              </button>
            </form>
          </div>

          <div className="bg-[#131B2E] border border-[#1F2937] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-[#F3F4F6]">Laboratorio de IA</p>
              <p className="text-[11px] text-[#9CA3AF]">
                Experimento académico R-CHOP ciclo 4 · Acceso público
              </p>
            </div>
            <button
              id="login-public-ai-lab-btn"
              type="button"
              onClick={() => setShowPublicAiLab(true)}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B1120] hover:bg-[#1F2937] border border-[#1F2937] text-xs font-semibold text-[#22D3EE] transition whitespace-nowrap shrink-0"
            >
              <BrainCircuit className="w-4 h-4" aria-hidden="true" />
              Ver experimento académico
            </button>
          </div>

        </div>

        <SyncStatus
          sincronizando={sincronizando}
          syncError={syncError}
          avisoRecuperacion={avisoRecuperacion}
          onDismiss={() => setSyncError(null)}
          onDismissRecuperacion={() => setAvisoRecuperacion(null)}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B1120] text-[#F3F4F6] flex font-sans">
      {/* 1. Collapsible Fixed Sidebar */}
      <aside className="w-64 bg-[#131B2E] border-r border-[#1F2937] flex flex-col justify-between hidden md:flex flex-shrink-0">
        <div className="space-y-6 py-5">
          {/* Logo header */}
          <div className="px-6 py-4 flex items-center gap-3 border-b border-[#1F2937]/50 pb-5">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center font-bold text-white shadow-lg shadow-blue-500/20">
              R
            </div>
            <div>
              <h1 className="text-xs font-bold leading-none text-blue-400 tracking-wider">REGISTRO</h1>
              <p className="text-[9px] text-slate-400 mt-1 uppercase tracking-wider font-semibold font-sans">
                Onco Farmacovigilancia
              </p>
            </div>
          </div>

          {/* Nav list group: PRINCIPAL */}
          <div className="space-y-1">
            <span className="px-5 text-[9px] font-bold text-gray-500 uppercase tracking-widest block pb-1">
              Principal
            </span>

            {/* Dashboard Link */}
            <button
              id="sidebar-link-dashboard"
              onClick={() => {
                setActivePage('dashboard');
                setSelectedError(null);
              }}
              className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                activePage === 'dashboard'
                  ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                  : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
              }`}
            >
              <LayoutDashboard className="w-4 h-4" />
              <span>Dashboard Principal</span>
            </button>

            {/* Nuevo Registro Link (Restricted role check) */}
            {hasAccess('nuevo_registro') && (
              <button
                id="sidebar-link-new"
                onClick={() => {
                  setActivePage('nuevo_registro');
                  setSelectedError(null);
                }}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                  activePage === 'nuevo_registro'
                    ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                    : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
                }`}
              >
                <PlusCircle className="w-4 h-4" />
                <span>Nuevo Registro</span>
              </button>
            )}

            {/* Registros Link */}
            <button
              id="sidebar-link-logs"
              onClick={() => {
                setActivePage('registros');
                setSelectedError(null);
              }}
              className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                activePage === 'registros'
                  ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                  : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
              }`}
            >
              <FileCheck className="w-4 h-4" />
              <span>Bandeja de Fórmulas</span>
            </button>

            {/* Programación Citas Link */}
            {hasAccess('programacion_citas') && (
              <button
                id="sidebar-link-programacion"
                onClick={() => {
                  setActivePage('programacion_citas');
                  setSelectedError(null);
                }}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                  activePage === 'programacion_citas'
                    ? 'bg-cyan-600/15 border-l-4 border-cyan-400 text-cyan-300'
                    : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
                }`}
              >
                <Calendar className="w-4 h-4 text-cyan-400" />
                <span className="flex items-center justify-between w-full pr-2">
                  <span>Programación Aplicación</span>
                  <span className="text-[9px] bg-cyan-500/10 text-cyan-400 font-bold px-1 rounded uppercase tracking-wider font-mono">
                    Citas
                  </span>
                </span>
              </button>
            )}

            {/* Reportes Link (Restricted role check) */}
            {hasAccess('reportes') && (
              <button
                id="sidebar-link-reports"
                onClick={() => {
                  setActivePage('reportes');
                  setSelectedError(null);
                }}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                  activePage === 'reportes'
                    ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                    : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
                }`}
              >
                <BarChart3 className="w-4 h-4" />
                <span>Reportes y Gráficas</span>
              </button>
            )}

            {/* Exportar Link */}
            {hasAccess('exportar_excel') && (
              <button
                id="sidebar-link-excel"
                onClick={() => {
                  setActivePage('exportar_excel');
                  setSelectedError(null);
                }}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                  activePage === 'exportar_excel'
                    ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                    : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Exportar a Excel</span>
              </button>
            )}

            {/* Guía de Usuario Link */}
            <button
              id="sidebar-link-guide"
              onClick={() => {
                setActivePage('guia_usuario');
                setSelectedError(null);
              }}
              className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                activePage === 'guia_usuario'
                  ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                  : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
              }`}
            >
              <BookOpen className="w-4 h-4 text-[#22D3EE]" />
              <span className="flex items-center gap-1.5">
                Guía de Usuario
                <span className="text-[9px] bg-emerald-500/20 text-emerald-400 font-bold px-1.5 py-0.2 rounded uppercase tracking-wider">
                  Nuevo
                </span>
              </span>
            </button>

            {/* Laboratorio de IA Link */}
            <button
              id="sidebar-link-ai-lab"
              onClick={() => {
                setActivePage('laboratorio_ia');
                setSelectedError(null);
                setSelectedAiRecordId(null);
                setAiReturnFromDetail(false);
              }}
              className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                activePage === 'laboratorio_ia'
                  ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                  : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
              }`}
            >
              <BrainCircuit className="w-4 h-4 text-[#22D3EE]" />
              <span>Laboratorio de IA</span>
            </button>

            {/* Conexiones IA (API) Link */}
            <button
              id="sidebar-link-ai-providers"
              onClick={() => {
                setActivePage('proveedores_ia');
                setSelectedError(null);
              }}
              className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                activePage === 'proveedores_ia'
                  ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                  : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
              }`}
            >
              <Plug className="w-4 h-4 text-[#22D3EE]" />
              <span>Conexiones IA (API)</span>
            </button>
          </div>

          {/* Nav list group: CONFIGURACIÓN */}
          <div className="space-y-1 pt-2">
            <span className="px-5 text-[9px] font-bold text-gray-500 uppercase tracking-widest block pb-1">
              Configuración
            </span>

            {/* Volumes totals configuration */}
            {hasAccess('configuracion') && (
              <button
                id="sidebar-link-denominators"
                onClick={() => {
                  setActivePage('configuracion');
                  setSelectedError(null);
                }}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                  activePage === 'configuracion'
                    ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                    : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
                }`}
              >
                <Layers className="w-4 h-4" />
                <span>Config. Denominadores</span>
              </button>
            )}

            {/* Directory Users Link */}
            {currentUser.rol === 'Administrador' && (
              <button
                id="sidebar-link-users"
                onClick={() => {
                  setActivePage('usuarios');
                  setSelectedError(null);
                }}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                  activePage === 'usuarios'
                    ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                    : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Usuarios Sistema</span>
              </button>
            )}

            {/* Roles and Perms Matrix Link */}
            {currentUser.rol === 'Administrador' && (
              <button
                id="sidebar-link-matrix"
                onClick={() => {
                  setActivePage('roles_permisos');
                  setSelectedError(null);
                }}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                  activePage === 'roles_permisos'
                    ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                    : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Roles y Permisos</span>
              </button>
            )}

            {/* Audit Log Link */}
            {currentUser.rol === 'Administrador' && (
              <button
                id="sidebar-link-audit"
                onClick={() => {
                  setActivePage('audit_log');
                  setSelectedError(null);
                }}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-xs font-semibold transition text-left ${
                  activePage === 'audit_log'
                    ? 'bg-blue-600/15 border-l-4 border-[#3B82F6] text-[#22D3EE]'
                    : 'text-[#9CA3AF] hover:bg-[#1F2937]/30 hover:text-[#F3F4F6] border-l-4 border-transparent'
                }`}
              >
                <Settings className="w-4 h-4" />
                <span>Audit Log</span>
              </button>
            )}
          </div>
        </div>

        {/* User profile Section at bottom */}
        <div className="p-4 border-t border-[#1F2937] bg-[#0B1120]/40 text-xs space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-blue-500/10 border border-blue-500/20 text-[#22D3EE] flex items-center justify-center font-bold">
              {currentUser.nombre_usuario.substring(0, 2).toUpperCase()}
            </div>
            <div className="truncate max-w-[130px]">
              <p className="font-bold text-[#F3F4F6] truncate leading-none mb-0.5">
                {currentUser.nombre_completo}
              </p>
              <span className="text-[10px] text-[#3B82F6] font-semibold">{currentUser.rol}</span>
            </div>
          </div>

          <button
            id="sidebar-change-password-btn"
            onClick={() => setShowPasswordModal(true)}
            className="w-full flex items-center justify-center gap-2 py-1.5 rounded-lg border border-[#1F2937] text-[#9CA3AF] hover:text-[#22D3EE] hover:bg-cyan-500/5 hover:border-cyan-500/10 transition text-xs font-bold"
            title="Cambiar mi contraseña de acceso"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Cambiar Contraseña
          </button>

          <button
            id="sidebar-logout-btn"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-1.5 rounded-lg border border-[#1F2937] text-[#9CA3AF] hover:text-[#EF4444] hover:bg-red-500/5 hover:border-red-500/10 transition text-xs font-bold"
          >
            <LogOut className="w-3.5 h-3.5" />
            Cerrar Sesión
          </button>
        </div>
      </aside>

      {/* 2. Main Content Wrapper */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Dynamic Header */}
        <header className="h-16 border-b border-[#1F2937] bg-[#131B2E] px-4 sm:px-6 flex items-center justify-between sticky top-0 z-40">
          <div className="flex items-center gap-4">
            <span className="text-xs text-gray-500 block md:hidden font-mono font-bold text-[#22D3EE]">
              F.V. ONCOLOGÍA
            </span>

            {/* Rol fijo de la sesión: se asigna por el Administrador y no es intercambiable */}
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#9CA3AF]">
              <span className="text-[10px] bg-[#1F2937] px-2 py-0.5 rounded text-gray-400">Rol de sesión:</span>
              <span
                id="header-session-role-badge"
                className="bg-[#0B1120] border border-[#1F2937] text-[#22D3EE] px-2 py-1 rounded text-[11px] font-semibold"
              >
                {currentUser.rol}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {/* Notification alert inbox bell */}
            <div className="relative">
              <button
                id="header-notification-bell"
                onClick={() => setShowNotificationPanel(!showNotificationPanel)}
                className="p-1.5 rounded-lg hover:bg-[#1F2937] text-[#9CA3AF] hover:text-[#F3F4F6] transition relative"
                title="Bandeja de Alertas Clínicas del Rol"
              >
                <Bell className="w-4 h-4" />
                {totalBellAlerts > 0 && (
                  <span className="absolute top-0 right-0 w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                )}
              </button>

              {/* Notification dropdown floating */}
              {showNotificationPanel && (
                <div className="absolute right-0 mt-2.5 w-80 rounded-xl bg-[#131B2E] border border-[#1F2937] shadow-2xl overflow-hidden p-4 space-y-3 font-sans z-50">
                  <div className="flex items-center justify-between border-b border-[#1F2937] pb-2 text-xs">
                    <span className="font-bold text-[#F3F4F6]">Alertas del Rol ({currentUser.rol})</span>
                    <button onClick={() => setShowNotificationPanel(false)}>
                      <X className="w-3.5 h-3.5 text-gray-500 hover:text-white" />
                    </button>
                  </div>

                  <div className="space-y-3 max-h-80 overflow-y-auto text-[11px]">
                    {pendingInboxAlerts.length === 0 && aiAlerts.length === 0 ? (
                      <p className="text-gray-500 text-center py-4">Sin pendientes clínicos urgentes.</p>
                    ) : (
                      <>
                        {aiAlerts.length > 0 && (
                          <div className="space-y-1.5" aria-label="Alertas IA Experimental QF">
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-red-300">
                              Señal IA Experimental ({aiAlerts.length})
                            </span>
                            {aiAlerts.map((alerta) => (
                              <button
                                key={alerta.claveIdempotente}
                                type="button"
                                onClick={() => {
                                  const objetivo = alerta.esDemoFicticio
                                    ? demoAiRecord
                                    : errors.find((err) => err.id_registro === alerta.id_registro) || null;
                                  if (objetivo) {
                                    handleAbrirLaboratorioIA(objetivo, false);
                                  }
                                  setShowNotificationPanel(false);
                                }}
                                className="w-full p-2.5 rounded bg-red-950/35 border border-red-500/40 hover:border-red-400 transition cursor-pointer text-left space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-red-200 font-mono">
                                    {alerta.id_registro}
                                  </span>
                                  <span className="text-[9px] text-amber-300 font-mono">
                                    {alerta.esDemoFicticio ? 'DEMO' : `${alerta.fecha_evento}`}
                                  </span>
                                </div>
                                <p className="text-red-200 font-semibold leading-snug">
                                  {alerta.mensaje}
                                </p>
                                <p className="text-[10px] text-gray-400 font-mono">
                                  Puntaje experimental: {alerta.puntaje.toFixed(4)} (ref.{' '}
                                  {alerta.umbral_referencia})
                                </p>
                              </button>
                            ))}
                          </div>
                        )}

                        {pendingInboxAlerts.length > 0 && (
                          <div className="space-y-1.5">
                            {aiAlerts.length > 0 && (
                              <span className="block text-[10px] font-bold uppercase tracking-wider text-[#22D3EE]">
                                Bandeja del trámite ({pendingInboxAlerts.length})
                              </span>
                            )}
                            {pendingInboxAlerts.map((e) => (
                              <div
                                key={e.id_registro}
                                onClick={() => {
                                  setSelectedError(e);
                                  setActivePage('registros');
                                  setShowNotificationPanel(false);
                                }}
                                className="p-2 rounded bg-[#0B1120] border border-[#1F2937] hover:border-[#3B82F6] transition cursor-pointer text-left space-y-1"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-[#22D3EE] font-mono">{e.id_registro}</span>
                                  <span className="text-[9px] text-gray-500">{e.fecha_registro}</span>
                                </div>
                                <p className="text-gray-300 font-semibold truncate">
                                  {e.nombre_paciente} {e.apellidos_paciente}
                                </p>
                                <p className="text-red-400 font-sans italic truncate">{e.tipo_error}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Active profile short info */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#9CA3AF] hidden sm:inline font-mono font-bold bg-[#0B1120] px-2 py-1 rounded border border-[#1F2937]">
                {currentUser.nombre_usuario}
              </span>
              <button
                id="header-change-password-btn"
                onClick={() => setShowPasswordModal(true)}
                className="p-1.5 rounded-lg hover:bg-cyan-500/10 text-[#9CA3AF] hover:text-[#22D3EE] transition md:hidden"
                title="Cambiar mi contraseña"
              >
                <KeyRound className="w-4 h-4" />
              </button>
              <button
                id="header-logout-btn"
                onClick={handleLogout}
                className="p-1.5 rounded-lg hover:bg-red-500/10 text-[#9CA3AF] hover:text-[#EF4444] transition sm:hidden"
                title="Cerrar Sesión"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Floating responsive navigation drawer helper on tablet/mobile screens */}
        <div className="flex md:hidden bg-[#131B2E] border-b border-[#1F2937] p-2 overflow-x-auto gap-2 text-[11px]">
          <button
            onClick={() => {
              setActivePage('dashboard');
              setSelectedError(null);
            }}
            className={`px-3 py-1 rounded transition ${
              activePage === 'dashboard' ? 'bg-[#3B82F6] text-white' : 'text-[#9CA3AF]'
            }`}
          >
            Dashboard
          </button>
          {hasAccess('nuevo_registro') && (
            <button
              onClick={() => {
                setActivePage('nuevo_registro');
                setSelectedError(null);
              }}
              className={`px-3 py-1 rounded transition ${
                activePage === 'nuevo_registro' ? 'bg-[#3B82F6] text-white' : 'text-[#9CA3AF]'
              }`}
            >
              Nuevo Error
            </button>
          )}
          <button
            onClick={() => {
              setActivePage('registros');
              setSelectedError(null);
            }}
            className={`px-3 py-1 rounded transition ${
              activePage === 'registros' ? 'bg-[#3B82F6] text-white' : 'text-[#9CA3AF]'
            }`}
          >
            Bandeja
          </button>
          {hasAccess('programacion_citas') && (
            <button
              id="mobile-nav-programacion"
              onClick={() => {
                setActivePage('programacion_citas');
                setSelectedError(null);
              }}
              className={`px-3 py-1 rounded transition shrink-0 ${
                activePage === 'programacion_citas' ? 'bg-[#22D3EE] text-[#0B1120] font-bold' : 'text-[#9CA3AF]'
              }`}
            >
              Programación
            </button>
          )}
          {hasAccess('reportes') && (
            <button
              onClick={() => {
                setActivePage('reportes');
                setSelectedError(null);
              }}
              className={`px-3 py-1 rounded transition ${
                activePage === 'reportes' ? 'bg-[#3B82F6] text-white' : 'text-[#9CA3AF]'
              }`}
            >
              Reportes
            </button>
          )}
          {hasAccess('exportar_excel') && (
            <button
              onClick={() => {
                setActivePage('exportar_excel');
                setSelectedError(null);
              }}
              className={`px-3 py-1 rounded transition ${
                activePage === 'exportar_excel' ? 'bg-[#3B82F6] text-white' : 'text-[#9CA3AF]'
              }`}
            >
              Excel
            </button>
          )}
          {hasAccess('configuracion') && (
            <button
              onClick={() => {
                setActivePage('configuracion');
                setSelectedError(null);
              }}
              className={`px-3 py-1 rounded transition ${
                activePage === 'configuracion' ? 'bg-[#3B82F6] text-white' : 'text-[#9CA3AF]'
              }`}
            >
              Carga Denom.
            </button>
          )}
          {currentUser.rol === 'Administrador' && (
            <button
              onClick={() => {
                setActivePage('usuarios');
                setSelectedError(null);
              }}
              className={`px-3 py-1 rounded transition ${
                activePage === 'usuarios' ? 'bg-[#3B82F6] text-white' : 'text-[#9CA3AF]'
              }`}
            >
              Usuarios
            </button>
          )}
          <button
            onClick={() => {
              setActivePage('guia_usuario');
              setSelectedError(null);
            }}
            className={`px-3 py-1 rounded transition whitespace-nowrap ${
              activePage === 'guia_usuario' ? 'bg-[#3B82F6] text-white' : 'text-[#9CA3AF]'
            }`}
          >
            Guía 📖
          </button>
          <button
            id="mobile-nav-ai-lab"
            onClick={() => {
              setActivePage('laboratorio_ia');
              setSelectedError(null);
              setSelectedAiRecordId(null);
              setAiReturnFromDetail(false);
            }}
            className={`px-3 py-1 rounded transition whitespace-nowrap ${
              activePage === 'laboratorio_ia' ? 'bg-[#3B82F6] text-white' : 'text-[#9CA3AF]'
            }`}
          >
            Laboratorio IA
          </button>
          <button
            id="mobile-nav-ai-providers"
            onClick={() => {
              setActivePage('proveedores_ia');
              setSelectedError(null);
            }}
            className={`px-3 py-1 rounded transition whitespace-nowrap ${
              activePage === 'proveedores_ia' ? 'bg-[#22D3EE] text-[#0B1120] font-bold' : 'text-[#9CA3AF]'
            }`}
          >
            Conexiones IA
          </button>
        </div>

        {/* Render page routing content */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#0B1120]">
          <Suspense fallback={<PageLoader />}>{renderPage()}</Suspense>
        </main>
      </div>

      <SyncStatus
        sincronizando={sincronizando}
        syncError={syncError}
        avisoRecuperacion={avisoRecuperacion}
        onDismiss={() => setSyncError(null)}
        onDismissRecuperacion={() => setAvisoRecuperacion(null)}
      />

      {/* Security modal: every user can change their own password */}
      {showPasswordModal && (
        <CambiarClaveModal
          currentUser={currentUser}
          onChangePassword={handleChangePassword}
          onClose={() => setShowPasswordModal(false)}
        />
      )}
    </div>
  );
}
