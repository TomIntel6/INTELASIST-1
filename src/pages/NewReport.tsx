import * as React from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getDefaultApiBase } from '@/lib/supabase'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { SERVICE_TYPES, REPORT_STATUSES, MONTHS, REPORT_CATEGORIES, MEDICAL_DOCUMENT_TYPES, AMBULANCE_TYPES, type AmbulanceType, type ReportCategory, type ReportStatus, type Report, createReport, updateReport, loadReportWithUpdates, uploadEvidenceFile, isVideoEvidence } from '@/lib/supabase'
import { getAuthHeaders, useAuth } from '@/lib/auth'
import { usePermissions } from '@/lib/permissions-context'
import { AuditService } from '@/lib/audit-service'
import type { PermissionKey } from '@/lib/permissions'
import { PERMISSIONS } from '@/lib/permissions'
import { ArrowLeft, Save, Upload, X, FileText, User, Car, MessageSquare, ImageIcon } from 'lucide-react'
import { buildIncompleteReportSummary } from '@/lib/report-alerts'

// El comentario se guarda con el prefijo "Motivo: ..." cuando el estado es
// Validacion/Informativo. Al editar separamos el motivo del texto libre.
function splitObservationComment(comment: string): { reason: string | null; text: string } {
  const trimmed = (comment ?? '').trim()
  const prefix = 'Motivo:'
  if (trimmed.startsWith(prefix)) {
    const [firstLine, ...rest] = trimmed.split(/\r?\n/)
    return { reason: firstLine.slice(prefix.length).trim() || null, text: rest.join('\n').trim() }
  }
  return { reason: null, text: trimmed }
}

export default function NewReport() {
  const mountedAtRef = React.useRef(performance.now())
  const navigate = useNavigate()
    const [searchParams] = useSearchParams()
  const { id: editId } = useParams<{ id?: string }>()
  const isEditMode = Boolean(editId)
  const { user } = useAuth()
  const { hasPermission } = usePermissions()
  const canCreateReports = hasPermission(PERMISSIONS.REPORTS.CREATE as PermissionKey)
  // La edición de informes ya creados queda restringida al permiso de gestión de permisos.
  const canEditReports = hasPermission(PERMISSIONS.SYSTEM.MANAGE_PERMISSIONS as PermissionKey)
  const canUploadEvidence = hasPermission(PERMISSIONS.EVIDENCE.UPLOAD as PermissionKey)
  const [saving, setSaving] = React.useState(false)
  const [loadingReport, setLoadingReport] = React.useState(isEditMode)
  const existingReportRef = React.useRef<Report | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [periodDate, setPeriodDate] = React.useState(() => new Date())
  const requestedCategory = REPORT_CATEGORIES.find(category => category === searchParams.get('category'))
  const initialCategory = requestedCategory ?? 'Asistencia Vial'
  const isCategoryLocked = !isEditMode && requestedCategory !== undefined

  const currentMonthIdx = periodDate.getMonth()
  const currentYear = periodDate.getFullYear()

  const COVERAGE_OPTIONS = ['No', 'KC', 'K1', 'K8', 'VA', 'FAB', 'FAP', 'FAPM', 'FAV', 'FP', 'FAM', 'FAMM', 'FAE', 'CB', 'CP', 'CV'] as const
  const MEDICAL_SERVICE_TYPES = ['Ambulancia', 'Orientacion Medica', 'Telemedicina'] as const
  const HOME_SERVICE_TYPES = ['Cerrajeria Hogar', 'Electricidad', 'Plomeria', 'Vidrieria'] as const
  const INFORMATIVE_MOTIVOS = ['SERVICIO UTILIZADO', 'NO CUBIERTO POR LA POLIZA', 'OTROS'] as const
  const VALIDATION_MOTIVOS = ['SOAT', 'SALDO MOROSO', 'RENOVACION NO PAGADA', 'BENEFICIO EN 24H', 'POLIZA CANCELADA', 'OTROS'] as const

type NewReportForm = {
    report_category: ReportCategory
    document_type: typeof MEDICAL_DOCUMENT_TYPES[number] | ''
    document_other: string
    ambulance_type: AmbulanceType | ''
    paramedic_name: string
  month: string
  year: number
  insured_name: string
  plate: string
  policy: string
  service_type: string
  coverage: string
  brand: string
  model: string
  color: string
  year_vehicle: string
  status: ReportStatus | ''
  observation_comment: string
  motivo: string
}

const [form, setForm] = React.useState<NewReportForm>({
      report_category: initialCategory,
    document_type: '',
    document_other: '',
    ambulance_type: '',
    paramedic_name: '',
    month: MONTHS[currentMonthIdx],
    year: currentYear,
    insured_name: '',
    plate: '',
    policy: '',
    service_type: '',
    coverage: '',
    brand: '',
    model: '',
    color: '',
    year_vehicle: '',
    status: '',
    observation_comment: '',
    motivo: '',
  })

  const latestFormRef = React.useRef(form)
  const failedAttemptRegisteredRef = React.useRef(false)
  const isMountedRef = React.useRef(true)

  React.useEffect(() => {
    latestFormRef.current = form
  }, [form])

  React.useEffect(() => {
    return () => {
      isMountedRef.current = false
    }
  }, [])

  // Modo edición: carga el informe existente y precarga el formulario.
  React.useEffect(() => {
    if (!editId || !canEditReports) {
      return
    }

    let cancelled = false
    setLoadingReport(true)
    setError(null)

    void (async () => {
      const report = await loadReportWithUpdates(editId)
      if (cancelled) {
        return
      }

      if (!report) {
        setError('No se pudo cargar el informe a editar.')
        setLoadingReport(false)
        return
      }

      existingReportRef.current = report
      const { reason, text } = splitObservationComment(report.observation_comment)
      setForm({
        month: report.month,
        year: report.year,
        report_category: report.report_category,
        document_type: report.document_type ?? '',
        document_other: report.document_other ?? '',
        ambulance_type: report.ambulance_type ?? '',
        paramedic_name: report.paramedic_name ?? '',
        insured_name: report.insured_name ?? '',
        plate: report.plate ?? '',
        policy: report.policy ?? '',
        service_type: report.service_type ?? '',
        coverage: report.coverage ?? '',
        brand: report.brand ?? '',
        model: report.model ?? '',
        color: report.color ?? '',
        year_vehicle: report.year_vehicle != null ? String(report.year_vehicle) : '',
        status: report.status,
        observation_comment: text,
        motivo: reason ?? '',
      })
      setLoadingReport(false)
    })()

    return () => {
      cancelled = true
    }
  }, [editId, canEditReports])

  type EvidenceItem = { file: File; preview: string }
  const [evidenceItems, setEvidenceItems] = React.useState<EvidenceItem[]>([])
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)
  const pasteTextareaRef = React.useRef<HTMLTextAreaElement | null>(null)
  const evidencePreviewUrlsRef = React.useRef(new Set<string>())

  React.useEffect(() => () => {
    evidencePreviewUrlsRef.current.forEach(preview => URL.revokeObjectURL(preview))
    evidencePreviewUrlsRef.current.clear()
  }, [])

  const buildFailedAttemptPayload = React.useCallback((currentForm: NewReportForm, displayName: string) => {
    const summary = buildIncompleteReportSummary(currentForm as Record<string, unknown>)

    return {
      user_id: user?.id || null,
      user_email: user?.email || '',
      user_name: displayName,
      missing_fields: summary.missingFields,
      completed_fields: summary.completedFields,
      missing_field_labels: summary.missingFieldLabels,
      completed_field_labels: summary.completedFieldLabels,
      missing_details: summary.missingFieldEntries,
      completed_details: summary.completedFieldEntries,
    }
  }, [user])

  const getEvidenceFileError = (file: File, fallbackMimeType = '') => {
    const mimeType = file.type || fallbackMimeType
    const isImage = mimeType.startsWith('image/')
    const isVideo = mimeType.startsWith('video/') || isVideoEvidence(file.name)
    if (!isImage && !isVideo) {
      return `El archivo ${file.name} no es una imagen o video válido.`
    }

    const maxSize = isVideo ? 50 * 1024 * 1024 : 5 * 1024 * 1024
    if (file.size > maxSize) {
      return isVideo
        ? `El video ${file.name} no debe superar 50 MB.`
        : `La imagen ${file.name} no debe superar 5 MB.`
    }

    return null
  }

  const addEvidenceFile = (file: File, fallbackMimeType = '') => {
    const fileError = getEvidenceFileError(file, fallbackMimeType)
    if (fileError) {
      setError(fileError)
      return
    }

    const mimeType = file.type || fallbackMimeType
    const isVideo = mimeType.startsWith('video/') || isVideoEvidence(file.name)
    let evidenceFile = file
    if (isVideo && (!isVideoEvidence(file.name) || !file.type)) {
      const extension = ({
        'video/mp4': 'mp4',
        'video/quicktime': 'mov',
        'video/x-m4v': 'm4v',
        'video/webm': 'webm',
        'video/ogg': 'ogv',
        'video/mpeg': 'mpeg',
        'video/3gpp': '3gp',
      } as Record<string, string>)[mimeType] ?? 'mp4'
      evidenceFile = new File([file], `clipboard-${Date.now()}.${extension}`, { type: mimeType || 'video/mp4' })
    } else if (!file.type) {
      evidenceFile = new File([file], file.name || `clipboard-${Date.now()}.png`, { type: mimeType || 'image/png' })
    }

    const preview = URL.createObjectURL(evidenceFile)
    evidencePreviewUrlsRef.current.add(preview)
    setEvidenceItems(prev => [...prev, { file: evidenceFile, preview }])
    setError(null)
  }

  const handleClipboardPaste = (clipboardEvent: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const clipboardData = clipboardEvent.clipboardData
    const mediaItem = Array.from(clipboardData.items).find(item =>
      item.type.startsWith('image/') || item.type.startsWith('video/'))

    if (mediaItem) {
      clipboardEvent.preventDefault()
      if (!canUploadEvidence) {
        setError('No tienes permisos para subir evidencias.')
        return
      }

      const file = mediaItem.getAsFile()
      if (file) {
        addEvidenceFile(file, mediaItem.type)
      } else {
        setError('No se pudo leer el archivo multimedia del portapapeles.')
      }
      return
    }

    if (clipboardData.getData('text').trim()) {
      setError('Pega un archivo de imagen o video desde el portapapeles.')
    }
  }

  // Función para registrar intento fallido (reutilizable)
  const registerFailedAttempt = React.useCallback(async () => {
    const startedAt = performance.now()
    // En modo edición no se registran "intentos fallidos": el informe ya existe.
    if (isEditMode) {
      return
    }

    if (failedAttemptRegisteredRef.current) {
      console.log('⏹️ Intento fallido ya registrado, se omite duplicado')
      return
    }

    const currentForm = latestFormRef.current
    const summary = buildIncompleteReportSummary(currentForm as Record<string, unknown>)

    const hasSomeInput = summary.completedFields.length > 0
    const hasIncompleteData = summary.missingFields.length > 0

    if (hasSomeInput && hasIncompleteData) {
      // Marcamos el registro como hecho ANTES de la petición para que llamadas
      // concurrentes (botón atrás + desmontaje + beforeunload) no disparen la
      // misma alerta varias veces. El backend además deduplica por seguridad.
      failedAttemptRegisteredRef.current = true

      const displayName = user?.user_metadata?.full_name ?? user?.email ?? ''
      const data = buildFailedAttemptPayload(currentForm, displayName)

      console.log(`📤 Registrando intento fallido al abandonar (via ${window.location.pathname})`)

      const API_BASE_URL = getDefaultApiBase()

      try {
        // Intentar fetch primero (más rápido)
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), 2000)

        const response = await fetch(`${API_BASE_URL}/failed-report-attempts/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
          credentials: 'include',
          signal: controller.signal,
        })

        clearTimeout(timeoutId)

        if (response.ok) {
          console.log(`✅ Intento fallido registrado (abandono de ruta)`, { durationMs: Math.round(performance.now() - startedAt) })
          window.dispatchEvent(new CustomEvent('failedAttemptRegistered', { detail: { email: data.user_email } }))
          localStorage.setItem('failedAttemptSignal', JSON.stringify({ ts: Date.now(), email: data.user_email }))
        }
      } catch (err) {
        console.log('⚠️ Fetch falló en cleanup, intentando sendBeacon:', err)
        try {
          const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
          const sent = navigator.sendBeacon(`${API_BASE_URL}/failed-report-attempts/register`, blob)
          if (sent) {
            failedAttemptRegisteredRef.current = true
            console.log(`✅ SendBeacon enviado en cleanup`)
            window.dispatchEvent(new CustomEvent('failedAttemptRegistered', { detail: { email: data.user_email } }))
            localStorage.setItem('failedAttemptSignal', JSON.stringify({ ts: Date.now(), email: data.user_email }))
          }
        } catch (beaconErr) {
          console.error('❌ Error con sendBeacon en cleanup:', beaconErr)
        }
      }
    }
  }, [user, isEditMode])

  // Efecto para detectar cuando el usuario abandona la página (desmonta el componente)
  React.useEffect(() => {
    return () => {
      // Este efecto de cleanup se ejecuta cuando el componente se desmonta
      // Por lo tanto se ejecuta cuando el usuario navega fuera de NewReport
      console.log('🚪 Componente NewReport desmontado, verificando intento fallido...')
      console.info('[new-report] unmounted', { mountedDurationMs: Math.round(performance.now() - mountedAtRef.current) })
      registerFailedAttempt()
    }
  }, [registerFailedAttempt])

  // Efecto para detectar y registrar cuando el usuario abandona sin guardar (cierra pestaña, recarga, etc)
  React.useEffect(() => {
    const summary = buildIncompleteReportSummary(form as Record<string, unknown>)
    const hasSomeInput = summary.completedFields.length > 0
    const hasIncompleteData = summary.missingFields.length > 0

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isEditMode || !hasSomeInput || !hasIncompleteData || saving) {
        return
      }

      console.log('⚠️ beforeunload detectado - Usuario intenta cerrar/recargar con datos parciales')

      // Si hay campos faltantes, registrar intento fallido
      if (summary.missingFields.length > 0) {
        const displayName = user?.user_metadata?.full_name ?? user?.email ?? ''
        
        try {
          // Usar Blob de JSON para sendBeacon (más compatible que FormData)
          const data = buildFailedAttemptPayload(form, displayName)
          const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
          const API_BASE_URL = getDefaultApiBase()
          const sent = navigator.sendBeacon(`${API_BASE_URL}/failed-report-attempts/register`, blob)
          if (sent) {
            failedAttemptRegisteredRef.current = true
          }
          console.log('✅ Enviado vía sendBeacon (beforeunload):', sent)
        } catch (err) {
          console.error('❌ Error con sendBeacon:', err)
        }
      }

      // Mostrar diálogo de confirmación
      e.preventDefault()
      e.returnValue = '¿Estás seguro de que quieres salir? Los cambios no serán guardados.'
    }

    window.addEventListener('beforeunload', handleBeforeUnload)

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [form, user, saving, isEditMode])

  React.useEffect(() => {
    const now = new Date()
    const nextMidnight = new Date(now)
    nextMidnight.setHours(24, 0, 0, 0)

    const timer = window.setTimeout(() => setPeriodDate(new Date()), nextMidnight.getTime() - now.getTime())

    return () => window.clearTimeout(timer)
  }, [periodDate])

  React.useEffect(() => {
    // En modo edición el período proviene del informe cargado; no se sobrescribe.
    if (isEditMode) {
      return
    }
    setForm(prev => ({
      ...prev,
      month: MONTHS[periodDate.getMonth()],
      year: periodDate.getFullYear(),
    }))
  }, [periodDate, isEditMode])

  const set = (field: string, value: string | number) =>
    setForm(prev => ({ ...prev, [field]: value }))

  React.useEffect(() => {
    if (form.status === 'Informativo' && form.motivo && !INFORMATIVE_MOTIVOS.includes(form.motivo as any)) {
      set('motivo', '')
      return
    }

    if (form.status === 'Validacion' && form.motivo && !VALIDATION_MOTIVOS.includes(form.motivo as any)) {
      set('motivo', '')
      return
    }

    if (form.status !== 'Validacion' && form.status !== 'Informativo' && form.motivo) {
      set('motivo', '')
    }
  }, [form.status, form.motivo])

  const isMedicalReport = form.report_category === 'Servicios Médicos'
  const isHomeReport = form.report_category === 'Asistencia en el Hogar'
  const isDocumentReport = isMedicalReport || isHomeReport
  const availableServiceTypes = isMedicalReport
    ? MEDICAL_SERVICE_TYPES
    : isHomeReport
      ? HOME_SERVICE_TYPES
      : SERVICE_TYPES

  React.useEffect(() => {
    const selectedServiceIsValid = isMedicalReport
      ? MEDICAL_SERVICE_TYPES.includes(form.service_type as typeof MEDICAL_SERVICE_TYPES[number])
      : isHomeReport
        ? HOME_SERVICE_TYPES.includes(form.service_type as typeof HOME_SERVICE_TYPES[number])
        : SERVICE_TYPES.includes(form.service_type as typeof SERVICE_TYPES[number])

    if (!selectedServiceIsValid && form.service_type) {
      setForm(prev => ({ ...prev, service_type: '' }))
    }
    if (!isDocumentReport && form.document_type) {
      setForm(prev => ({ ...prev, document_type: '', document_other: '' }))
    }
    if (!isMedicalReport && (form.ambulance_type || form.paramedic_name)) {
      setForm(prev => ({ ...prev, ambulance_type: '', paramedic_name: '' }))
    }
  }, [isMedicalReport, isHomeReport, isDocumentReport, form.service_type, form.document_type, form.ambulance_type, form.paramedic_name])

  const handleEvidenceChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!canUploadEvidence) {
      setError('No tienes permisos para subir evidencias.')
      return
    }

    const files = event.target.files ? Array.from(event.target.files) : []
    if (files.length === 0) return

    const errors: string[] = []

    files.forEach((file) => {
      const fileError = getEvidenceFileError(file)
      if (fileError) {
        errors.push(fileError)
      } else {
        addEvidenceFile(file)
      }
    })

    setError(errors.length > 0 ? errors.join(' ') : null)
    event.currentTarget.value = ''
  }

  const removeEvidence = (index: number) => {
    const item = evidenceItems[index]
    if (item) {
      URL.revokeObjectURL(item.preview)
      evidencePreviewUrlsRef.current.delete(item.preview)
    }
    setEvidenceItems(prev => prev.filter((_, idx) => idx !== index))
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    // Permisos: crear requiere create_reports; editar requiere manage_permissions.
    if (isEditMode) {
      if (!canEditReports) {
        setError('No tienes permisos para editar informes.')
        return
      }
    } else if (!canCreateReports) {
      setError('No tienes permisos para crear informes.')
      return
    }

    // Validar campos requeridos
    const requiredFields: Record<string, string> = {
      service_type: 'tipo de servicio',
      insured_name: 'nombre del asegurado',
      plate: 'placa del vehículo',
      policy: 'número de póliza',
      brand: 'marca del vehículo',
      model: 'modelo del vehículo',
      color: 'color del vehículo',
    }
    if (isDocumentReport) {
      requiredFields.document_type = 'documento'
    } else {
      requiredFields.status = 'estado del caso'
    }
    
    for (const [field, label] of Object.entries(requiredFields)) {
      const value = form[field as keyof typeof form]
      if (!value || String(value).trim() === '') {
        setError(`Por favor completa el ${label}.`)
        setSaving(false)
        return
      }
    }

    if ([form.brand, form.color].some(value => !/\p{L}/u.test(value))) {
      setError('La marca y el color deben incluir al menos una letra.')
      setSaving(false)
      return
    }

    if (isDocumentReport && form.document_type === 'Otro' && !form.document_other.trim()) {
      setError('Por favor especifica el documento.')
      setSaving(false)
      return
    }

    if (!isDocumentReport && (form.status === 'Validacion' || form.status === 'Informativo') && !form.motivo) {
      setError('Por favor selecciona un motivo.')
      setSaving(false)
      return
    }

    if (!form.observation_comment.trim()) {
      setError('Por favor describe lo sucedido en la llamada.')
      setSaving(false)
      return
    }

    if (!isMountedRef.current) {
      return
    }

    setSaving(true)
    setError(null)

    const displayName = user?.user_metadata?.full_name ?? user?.email ?? ''

    // Subir evidencias nuevas (si las hay). En modo edición se añaden a las ya
    // existentes; nunca se eliminan las anteriores.
    let uploadedItems: Array<{ url: string; filename: string; path: string }> = []
    if (evidenceItems.length > 0) {
      try {
        uploadedItems = await Promise.all(
          evidenceItems.map(async (item) => {
            const uploaded = await uploadEvidenceFile(item.file)
            return {
              url: uploaded.url,
              filename: uploaded.filename,
              path: uploaded.path,
            }
          })
        )

        if (!isMountedRef.current) {
          return
        }
      } catch (uploadError) {
        if (isMountedRef.current) {
          setSaving(false)
          setError(uploadError instanceof Error ? uploadError.message : 'No se pudieron subir las imágenes.')
        }
        return
      }
    }

    const observationComment = form.observation_comment.trim()
    const fullObservationComment = (!isDocumentReport && (form.status === 'Validacion' || form.status === 'Informativo')) && form.motivo
      ? `Motivo: ${form.motivo}${observationComment ? `\n\n${observationComment}` : ''}`
      : observationComment

    const coreFields = {
      report_category: form.report_category,
      document_type: isDocumentReport ? form.document_type || null : null,
      document_other: isDocumentReport && form.document_type === 'Otro' ? form.document_other.trim() : null,
      ambulance_type: isMedicalReport ? form.ambulance_type || null : null,
      paramedic_name: isMedicalReport ? form.paramedic_name.trim() || null : null,
      month: form.month,
      year: form.year,
      insured_name: form.insured_name.trim(),
      plate: form.plate.toUpperCase().trim(),
      policy: form.policy.trim(),
      service_type: form.service_type,
      brand: form.brand.trim(),
      model: form.model.trim(),
      color: form.color.trim(),
      year_vehicle: form.year_vehicle ? parseInt(form.year_vehicle) : null,
      status: (isDocumentReport ? 'Informativo' : form.status) as ReportStatus,
      observation_comment: fullObservationComment,
      coverage: form.coverage || null,
    }

    if (isEditMode && editId) {
      // ----- EDICIÓN -----
      const changes: Partial<Report> = { ...coreFields }

      if (uploadedItems.length > 0) {
        const existingEvidence = existingReportRef.current?.evidence_urls ?? []
        const mergedEvidence = [...existingEvidence, ...uploadedItems]
        changes.evidence_urls = mergedEvidence
        changes.evidence_url = mergedEvidence[0]?.url ?? null
        changes.evidence_filename = mergedEvidence[0]?.filename ?? null
        changes.evidence_path = mergedEvidence[0]?.path ?? null
      }

      try {
        const updatedReport = await updateReport(editId, changes, getAuthHeaders())

        if (!isMountedRef.current) {
          return
        }

        try {
          await AuditService.logReportUpdated(
            updatedReport.id,
            existingReportRef.current ?? {},
            {
              insured_name: updatedReport.insured_name,
              plate: updatedReport.plate,
              policy: updatedReport.policy,
              service_type: updatedReport.service_type,
              status: updatedReport.status,
            }
          )
        } catch (auditErr) {
          console.error('Error logging audit event:', auditErr)
        }

        setSaving(false)
        navigate(`/informes/${updatedReport.id}`)
      } catch (err) {
        if (isMountedRef.current) {
          setSaving(false)
          setError(err instanceof Error ? err.message : 'No se pudo guardar el informe.')
        }
      }
      return
    }

    // ----- CREACIÓN -----
    const payload = {
      ...coreFields,
      evidence_url: uploadedItems[0]?.url ?? null,
      evidence_filename: uploadedItems[0]?.filename ?? null,
      evidence_path: uploadedItems[0]?.path ?? null,
      evidence_urls: uploadedItems.length > 0 ? uploadedItems : null,
      created_by: user?.id ?? null,
      created_by_name: displayName,
      created_by_email: user?.email ?? '',
    }

    try {
      const createdReport = await createReport(payload)

      if (!isMountedRef.current) {
        return
      }

      // Validar que el ID existe y es válido
      if (!createdReport?.id || typeof createdReport.id !== 'string' || createdReport.id.trim() === '') {
        throw new Error('El servidor no retornó un ID válido para el informe.')
      }

      // Log audit event for report creation
      try {
        await AuditService.logReportCreated(createdReport.id, {
          insured_name: createdReport.insured_name,
          plate: createdReport.plate,
          policy: createdReport.policy,
          service_type: createdReport.service_type,
          status: createdReport.status,
        })
      } catch (auditErr) {
        console.error('Error logging audit event:', auditErr)
        // Don't fail the operation if audit logging fails
      }

      setSaving(false)
      navigate(`/informes/${createdReport.id}`)
    } catch (err) {
      if (isMountedRef.current) {
        setSaving(false)
        setError(err instanceof Error ? err.message : 'No se pudo guardar el informe.')
      }
    }
  }

  const vehicleYears = Array.from({ length: currentYear - 1969 }, (_, i) => currentYear - i)

  const handleNavigateBack = async () => {
    // Reutilizamos la única vía de registro (con su guard contra duplicados)
    // en lugar de duplicar la lógica de envío aquí.
    await registerFailedAttempt()
    navigate(-1)
  }

  const lacksAccess = isEditMode ? !canEditReports : !canCreateReports
  if (lacksAccess) {
    return (
      <div className="mx-auto max-w-4xl p-6 text-center">
        <div className="glass-panel relative overflow-hidden rounded-[1.5rem] p-8">
          <span className="brand-gradient-bg pointer-events-none absolute inset-x-0 top-0 h-1 opacity-80" aria-hidden="true" />
          <p className="text-lg font-semibold text-destructive">
            {isEditMode ? 'No tienes permisos para editar informes.' : 'No tienes permisos para crear informes.'}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">Solicita a un administrador el permiso correspondiente.</p>
          <div className="mt-4 flex justify-center">
            <Button variant="outline" onClick={() => navigate(-1)}>
              Volver
            </Button>
          </div>
        </div>
      </div>
    )
  }

  if (isEditMode && loadingReport) {
    return (
      <div className="mx-auto flex min-h-[40vh] max-w-4xl items-center justify-center p-6">
        <Spinner className="size-6" />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="glass-panel relative overflow-hidden rounded-[1.5rem] p-5 sm:p-6">
        <span className="brand-gradient-bg pointer-events-none absolute inset-x-0 top-0 h-1 opacity-80" aria-hidden="true" />
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon-sm" onClick={handleNavigateBack}>
            <ArrowLeft className="size-4" />
          </Button>
          <span className="brand-monogram flex size-10 shrink-0 items-center justify-center rounded-xl" aria-hidden="true">
            <FileText className="size-5" />
          </span>
          <div>
            <p className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              <span className="brand-gradient-bg size-1.5 rounded-full" aria-hidden="true" />
              {isEditMode ? 'Editar informe' : 'Nuevo informe'}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{isEditMode ? 'Editar Informe' : 'Nuevo Informe'}</h1>
            <p className="text-sm text-muted-foreground">
              {isEditMode ? 'Modifica la información del informe' : 'Completa la información del servicio'}
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card className="rounded-xl border shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 ring-1 ring-indigo-500/20 dark:text-indigo-400" aria-hidden="true">
                <User className="size-5" />
              </span>
              <div>
                <CardTitle className="text-sm font-semibold">Información del Asegurado</CardTitle>
                <CardDescription className="text-xs">Datos de identificación del asegurado y del servicio.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                          <Label>Tipo de informe <span className="text-destructive">*</span></Label>
                          <Select
                            value={form.report_category}
                            onValueChange={v => set('report_category', v)}
                            disabled={isCategoryLocked}
                          >
                            <SelectTrigger className="bg-muted/50 border-border/70">
                              <SelectValue placeholder="Seleccionar tipo de informe" />
                            </SelectTrigger>
                            <SelectContent>
                              {REPORT_CATEGORIES
                                .filter(category => !isCategoryLocked || category === requestedCategory)
                                .map(category => <SelectItem key={category} value={category}>{category}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
              <Label htmlFor="insured_name">Nombre del Asegurado <span className="text-destructive">*</span></Label>
              <Input
                id="insured_name"
                required
                value={form.insured_name}
                onChange={e => set('insured_name', e.target.value)}
                placeholder="Nombre completo"
                className="bg-muted/50 border-border/70"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plate">Placa <span className="text-destructive">*</span></Label>
              <Input
                id="plate"
                required
                value={form.plate}
                onChange={e => set('plate', e.target.value.toUpperCase())}
                placeholder="ABC-1234"
                className="uppercase bg-muted/50 border-border/70"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="policy">Póliza <span className="text-destructive">*</span></Label>
              <Input
                id="policy"
                required
                value={form.policy}
                onChange={e => set('policy', e.target.value)}
                placeholder="Número de póliza"
                className="bg-muted/50 border-border/70"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Servicio <span className="text-destructive">*</span></Label>
              <Select value={form.service_type} onValueChange={v => set('service_type', v)}>
                <SelectTrigger className={`bg-muted/50 border-border/70 ${!form.service_type ? 'text-muted-foreground' : ''}`}>
                  <SelectValue placeholder="Seleccionar servicio" />
                </SelectTrigger>
                <SelectContent>
                  {availableServiceTypes.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Cobertura</Label>
              <Select value={form.coverage} onValueChange={v => set('coverage', v)}>
                <SelectTrigger className={`bg-muted/50 border-border/70 ${!form.coverage ? 'text-muted-foreground' : ''}`}>
                  <SelectValue placeholder="Seleccionar cobertura" />
                </SelectTrigger>
                <SelectContent className="max-h-52 w-[18rem]">
                  {COVERAGE_OPTIONS.map(option => (
                    <SelectItem key={option} value={option}>{option}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl border shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600 ring-1 ring-violet-500/20 dark:text-violet-400" aria-hidden="true">
                <Car className="size-5" />
              </span>
              <div>
                <CardTitle className="text-sm font-semibold">Datos del Vehículo</CardTitle>
                <CardDescription className="text-xs">Características del vehículo asociado al caso.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="brand">Marca</Label>
              <Input id="brand" required value={form.brand} onChange={e => set('brand', e.target.value)} placeholder="Toyota" className="bg-muted/50 border-border/70" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="model">Modelo</Label>
              <Input id="model" required value={form.model} onChange={e => set('model', e.target.value)} placeholder="Corolla" className="bg-muted/50 border-border/70" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="color">Color</Label>
              <Input id="color" required value={form.color} onChange={e => set('color', e.target.value)} placeholder="Blanco" className="bg-muted/50 border-border/70" />
            </div>
            <div className="space-y-1.5 col-span-2 lg:col-span-2">
              <Label>Año del Vehículo</Label>
              <Select value={form.year_vehicle} onValueChange={v => set('year_vehicle', v)}>
                <SelectTrigger className={`bg-muted/50 border-border/70 ${!form.year_vehicle ? 'text-muted-foreground' : ''}`}>
                  <SelectValue placeholder="Seleccionar año" />
                </SelectTrigger>
                <SelectContent className="max-h-52 w-[18rem]">
                  {vehicleYears.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl border shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 ring-1 ring-amber-500/20 dark:text-amber-400" aria-hidden="true">
                <MessageSquare className="size-5" />
              </span>
              <div>
                <CardTitle className="text-sm font-semibold">Observación</CardTitle>
                <CardDescription className="text-xs">Estado del caso y descripción de lo sucedido en la llamada.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>{isDocumentReport ? 'Documento' : 'Estado del Caso'} <span className="text-destructive">*</span></Label>
              {isDocumentReport ? (
                <Select value={form.document_type} onValueChange={v => set('document_type', v)}>
                  <SelectTrigger className="bg-muted/50 border-border/70">
                    <SelectValue placeholder="Seleccionar documento" />
                  </SelectTrigger>
                  <SelectContent>
                    {MEDICAL_DOCUMENT_TYPES.map(documentType => (
                      <SelectItem key={documentType} value={documentType}>{documentType}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Select value={form.status} onValueChange={v => set('status', v)}>
                <SelectTrigger className="bg-muted/50 border-border/70">
                  <SelectValue placeholder="Seleccionar estado" />
                </SelectTrigger>
                <SelectContent>
                  {REPORT_STATUSES.filter(s => s !== 'Falta de Informacion' && s !== 'Cotizacion' && s !== 'Caso Finalizado').map(s => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
                </Select>
              )}
            </div>
            {isDocumentReport && (
              <div className="space-y-1.5">
                <Label htmlFor="document_other">
                  Información del documento
                  {form.document_type === 'Otro' ? <span className="text-destructive"> *</span> : null}
                </Label>
                <Input
                  id="document_other"
                  disabled={!form.document_type}
                  required={form.document_type === 'Otro'}
                  value={form.document_other}
                  onChange={e => set('document_other', e.target.value)}
                  placeholder={form.document_type ? 'Escribe la información del documento' : 'Selecciona un documento primero'}
                  className="bg-muted/50 border-border/70 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            )}
            {isMedicalReport && (
              <>
                <div className="space-y-1.5">
                  <Label>Tipo de Ambulancia</Label>
                  <Select value={form.ambulance_type} onValueChange={v => set('ambulance_type', v)}>
                    <SelectTrigger className="bg-muted/50 border-border/70">
                      <SelectValue placeholder="Seleccionar tipo" />
                    </SelectTrigger>
                    <SelectContent>
                      {AMBULANCE_TYPES.map(type => <SelectItem key={type} value={type}>{type}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="paramedic_name">Nombre Paramédico o Agente</Label>
                  <Input
                    id="paramedic_name"
                    value={form.paramedic_name}
                    onChange={e => set('paramedic_name', e.target.value)}
                    placeholder="Nombre completo"
                    className="bg-muted/50 border-border/70"
                  />
                </div>
              </>
            )}
            {!isMedicalReport && (form.status === 'Validacion' || form.status === 'Informativo') && (
              <div className="space-y-1.5">
                <Label className="text-sm font-bold uppercase tracking-wide text-foreground">Motivo seleccionado</Label>
                <Select value={form.motivo} onValueChange={v => set('motivo', v)}>
                  <SelectTrigger className="h-12 border-2 border-primary/70 bg-background text-base font-bold text-foreground">
                    <SelectValue placeholder="Seleccionar motivo" />
                  </SelectTrigger>
                  <SelectContent>
                    {(form.status === 'Informativo' ? INFORMATIVE_MOTIVOS : VALIDATION_MOTIVOS).map(option => (
                      <SelectItem key={option} value={option}>{option}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="observation_comment">Comentario <span className="text-destructive">*</span></Label>
              <Textarea
                id="observation_comment"
                required
                value={form.observation_comment}
                onChange={e => set('observation_comment', e.target.value)}
                placeholder="Describe lo sucedido en el servicio..."
                className="min-h-[64px] resize-y bg-muted/50 border-border/70"
              />
            </div>
          </CardContent>
        </Card>

        {!isMedicalReport && <Card className="rounded-xl border shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400" aria-hidden="true">
                <ImageIcon className="size-5" />
              </span>
              <div>
                <CardTitle className="text-sm font-semibold">Evidencias (Imágenes y videos)</CardTitle>
                <CardDescription className="text-xs">Adjunta fotos o videos. Puedes pegarlos o seleccionarlos.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              <textarea
                ref={pasteTextareaRef}
                onPaste={handleClipboardPaste}
                placeholder="Pega una imagen o video aquí (Ctrl+V)"
                className="w-full min-h-[64px] p-2 border border-border rounded-xl bg-muted/40 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <div className="flex gap-2 items-center flex-wrap">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => canUploadEvidence ? fileInputRef.current?.click() : undefined}
                  disabled={!canUploadEvidence}
                >
                  <Upload className="size-4 mr-1" /> Agregar imágenes o videos
                </Button>
                <span className="text-xs text-muted-foreground">Imágenes hasta 5 MB y videos hasta 50 MB.</span>
              </div>
              {!canUploadEvidence && (
                <p className="text-xs text-muted-foreground">No tienes permisos para subir evidencias.</p>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={handleEvidenceChange}
                disabled={!canUploadEvidence}
              />
            </div>
            {evidenceItems.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {evidenceItems.map((item, index) => (
                  <div key={`${item.file.name}-${index}`} className="relative rounded-xl overflow-hidden border border-border bg-background shadow-sm hover-lift hover:shadow-md transition-all">
                    {item.file.type.startsWith('video/') ? (
                      <video
                        src={item.preview}
                        aria-label={`Video de evidencia ${index + 1}`}
                        controls
                        preload="metadata"
                        className="h-20 w-full object-cover"
                      />
                    ) : (
                      <img
                        src={item.preview}
                        alt={`Evidencia ${index + 1}`}
                        className="h-20 w-full object-cover"
                      />
                    )}
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon-sm"
                      className="absolute top-2 right-2"
                      onClick={() => removeEvidence(index)}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>}

        {error && (
          <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">{error}</p>
        )}

        <div className="flex flex-wrap gap-3 justify-end border-t border-border pt-5">
          <Button type="button" variant="outline" onClick={handleNavigateBack}>
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={saving}
            className="brand-gradient-bg gap-2 text-white shadow-sm transition-all hover:shadow-md hover:brightness-105 min-w-[140px]"
          >
            {saving ? <Spinner className="size-4" /> : <Save className="size-4" />}
            {saving ? 'Guardando...' : (isEditMode ? 'Guardar Cambios' : 'Guardar Informe')}
          </Button>
        </div>
      </form>

    </div>
  )
}
