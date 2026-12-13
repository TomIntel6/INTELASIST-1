import * as React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { REPORT_STATUSES, type Report, type ReportStatus, type ReportUpdate, loadReportWithUpdates, addReportUpdate, updateReportMetadata, uploadEvidenceFile, isVideoEvidence } from '@/lib/supabase'
import { getAuthHeaders, hasAnyRole, useAuth } from '@/lib/auth'
import { usePermissions } from '@/lib/permissions-context'
import type { PermissionKey } from '@/lib/permissions'
import { AuditService } from '@/lib/audit-service'
import { PERMISSIONS } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { downloadReportPdf } from '@/lib/report-pdf'
import { toast } from 'sonner'
import { ArrowLeft, Send, User, Calendar, Car, FileText, Wrench, Image as ImageIcon, ZoomIn, Copy, History, Pencil, Download, Upload, X } from 'lucide-react'

const STATUS_BADGE: Record<string, string> = {
  'Caso Finalizado': 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  'Seguimiento de caso': 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
  'Falta de Informacion': 'bg-destructive/10 text-destructive border-destructive/20',
  'Informativo': 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  'Validacion': 'bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20',
  'Cotizacion': 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20',
}

function getInitials(name: string) {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || '?'
}

function formatDateTimeWithMeridiem(dateString: string) {
  const date = new Date(dateString)
  const datePart = date.toLocaleDateString('es', {
    day: '2-digit', month: 'short', year: 'numeric',
  })
  const timePart = date.toLocaleTimeString('en-US', {
    hour: '2-digit', minute: '2-digit', hour12: true,
  })
  return `${datePart} ${timePart}`
}

function parseObservationComment(comment: string) {
  const trimmed = comment.trim()
  const prefix = 'Motivo:'
  if (trimmed.startsWith(prefix)) {
    const [firstLine, ...rest] = trimmed.split(/\r?\n/)
    const reason = firstLine.slice(prefix.length).trim()
    const text = rest.join('\n').trim()
    return {
      reason: reason || null,
      text,
    }
  }

  return {
    reason: null,
    text: trimmed,
  }
}

function isReportStatusLocked(status: ReportStatus | null | undefined) {
  return status === 'Informativo' || status === 'Validacion'
}

function getAvailableReportUpdateStatuses(report: Report | null) {
  if (!report) {
    return REPORT_STATUSES
  }

  if (isReportStatusLocked(report.status)) {
    return [report.status]
  }

  if (report.status === 'Seguimiento de caso') {
    return REPORT_STATUSES.filter((status) => status === 'Seguimiento de caso' || status === 'Caso Finalizado')
  }

  return REPORT_STATUSES.filter((status) => {
    if (status === 'Cotizacion' || status === 'Falta de Informacion') {
      return false
    }

    if (status === 'Caso Finalizado' && report?.status !== 'Seguimiento de caso') {
      return false
    }

    return true
  })
}

function TimeAgo({ date }: { date: string }) {
  const d = new Date(date)
  const title = d.toLocaleString('es', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  })

  return (
    <span title={title}>
      {formatDateTimeWithMeridiem(date)}
    </span>
  )
}

export default function ReportDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { hasPermission } = usePermissions()
  const canViewReports = hasPermission(PERMISSIONS.REPORTS.VIEW as PermissionKey) || hasPermission(PERMISSIONS.REPORTS.VIEW_ALL as PermissionKey)
  const canAddUpdates = hasPermission(PERMISSIONS.UPDATES.ADD as PermissionKey)
  const canUploadEvidence = hasPermission(PERMISSIONS.EVIDENCE.UPLOAD as PermissionKey)
  const canChangeReportStatus = hasPermission(PERMISSIONS.REPORTS.CHANGE_STATUS as PermissionKey)
  // La edición de informes ya creados requiere el permiso de gestión de permisos.
  const canEditReports = hasPermission(PERMISSIONS.SYSTEM.MANAGE_PERMISSIONS as PermissionKey)

  const [report, setReport] = React.useState<Report | null>(null)
  const [updates, setUpdates] = React.useState<ReportUpdate[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [auditEvents, setAuditEvents] = React.useState<any[]>([])
  const [showAuditPanel, setShowAuditPanel] = React.useState(false)

  const [newStatus, setNewStatus] = React.useState<ReportStatus>('Seguimiento de caso')
  const [newComment, setNewComment] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  const [newUpdateImages, setNewUpdateImages] = React.useState<Array<{ file: File; preview: string }>>([])
  const updateImageInputRef = React.useRef<HTMLInputElement | null>(null)
  const updateImagePreviewUrlsRef = React.useRef(new Set<string>())

  const handleNewStatusChange = (value: string) => {
    setNewStatus(value as ReportStatus)
  }
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  React.useEffect(() => () => {
    updateImagePreviewUrlsRef.current.forEach(preview => URL.revokeObjectURL(preview))
    updateImagePreviewUrlsRef.current.clear()
  }, [])

  const handleUpdateImagesChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const acceptedImages: Array<{ file: File; preview: string }> = []
    const errors: string[] = []

    for (const file of Array.from(event.currentTarget.files ?? [])) {
      if (!file.type.startsWith('image/')) {
        errors.push(`${file.name} no es una imagen válida.`)
        continue
      }

      if (file.size > 5 * 1024 * 1024) {
        errors.push(`${file.name} supera el límite de 5 MB.`)
        continue
      }

      const preview = URL.createObjectURL(file)
      updateImagePreviewUrlsRef.current.add(preview)
      acceptedImages.push({ file, preview })
    }

    if (acceptedImages.length > 0) {
      setNewUpdateImages(current => [...current, ...acceptedImages])
    }
    setSubmitError(errors.length > 0 ? errors.join(' ') : null)
    event.currentTarget.value = ''
  }

  const removeNewUpdateImage = (preview: string) => {
    URL.revokeObjectURL(preview)
    updateImagePreviewUrlsRef.current.delete(preview)
    setNewUpdateImages(current => current.filter(image => image.preview !== preview))
  }

  const clearNewUpdateImages = () => {
    updateImagePreviewUrlsRef.current.forEach(preview => URL.revokeObjectURL(preview))
    updateImagePreviewUrlsRef.current.clear()
    setNewUpdateImages([])
  }

  const [showImageModal, setShowImageModal] = React.useState(false)
  const [modalImageUrl, setModalImageUrl] = React.useState<string | null>(null)
  const [copySuccess, setCopySuccess] = React.useState<string | null>(null)
  const [downloadingPdf, setDownloadingPdf] = React.useState(false)
  const [editingMetadata, setEditingMetadata] = React.useState(false)
  const [savingMetadata, setSavingMetadata] = React.useState(false)
  const [metadataDate, setMetadataDate] = React.useState('')
  const [metadataTime, setMetadataTime] = React.useState('')
  const [metadataCreator, setMetadataCreator] = React.useState('')
  const [metadataCreatorEmail, setMetadataCreatorEmail] = React.useState('')
  const canEditReportMetadata = hasAnyRole(user, ['Support', 'Admin'])

  const startEditingMetadata = () => {
    if (!report) return
    const createdAt = new Date(report.created_at)
    if (Number.isNaN(createdAt.getTime())) {
      toast.error('La fecha actual del informe no es válida.')
      return
    }

    const localDate = [
      createdAt.getFullYear(),
      String(createdAt.getMonth() + 1).padStart(2, '0'),
      String(createdAt.getDate()).padStart(2, '0'),
    ].join('-')
    const localTime = `${String(createdAt.getHours()).padStart(2, '0')}:${String(createdAt.getMinutes()).padStart(2, '0')}`

    setMetadataDate(localDate)
    setMetadataTime(localTime)
    setMetadataCreator(report.created_by_name || '')
    setMetadataCreatorEmail(report.created_by_email || '')
    setEditingMetadata(true)
  }

  const handleSaveMetadata = async () => {
    if (!id || !report) return
    const creator = metadataCreator.trim()
    const creatorEmail = metadataCreatorEmail.trim()
    const createdAt = new Date(`${metadataDate}T${metadataTime}`)

    if (!creator) {
      toast.error('Escribe el nombre del agente que creó el informe.')
      return
    }
    if (!metadataDate || !metadataTime || Number.isNaN(createdAt.getTime())) {
      toast.error('Indica una fecha y hora válidas.')
      return
    }
    if (creatorEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(creatorEmail)) {
      toast.error('Escribe un correo electrónico válido.')
      return
    }

    setSavingMetadata(true)
    try {
      const updatedReport = await updateReportMetadata(id, {
        created_by_name: creator,
        created_by_email: creatorEmail,
        created_at: createdAt.toISOString(),
      }, getAuthHeaders())
      setReport(updatedReport)
      setEditingMetadata(false)
      toast.success('Se actualizaron los datos de creación del informe.')
      void AuditService.logReportUpdated(id, {
        created_by_name: report.created_by_name,
        created_by_email: report.created_by_email,
        created_at: report.created_at,
      }, {
        created_by_name: updatedReport.created_by_name,
        created_by_email: updatedReport.created_by_email,
        created_at: updatedReport.created_at,
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudieron actualizar los datos de creación.')
    } finally {
      setSavingMetadata(false)
    }
  }

  const fetchData = React.useCallback(async () => {
    if (!id) return

    try {
      const currentReport = await loadReportWithUpdates(id)
      
      if (!currentReport) {
        setError('No se pudo cargar el informe. Por favor intenta más tarde o verifica que exista.')
        setReport(null)
        setUpdates([])
      } else {
        setReport(currentReport)
        setUpdates(currentReport.report_updates ?? [])
        const allowedStatuses = getAvailableReportUpdateStatuses(currentReport)
        setNewStatus((previousStatus) => {
          if (allowedStatuses.includes(previousStatus)) {
            return previousStatus
          }

          if (allowedStatuses.includes(currentReport.status)) {
            return currentReport.status
          }

          return allowedStatuses[0] ?? 'Seguimiento de caso'
        })
        setError(null)
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Error al cargar el informe.'
      console.error('Error en fetchData:', errorMsg, err)
      setError(errorMsg)
      setReport(null)
      setUpdates([])
    } finally {
      setLoading(false)
    }
  }, [id])

  React.useEffect(() => {
    void fetchData()
  }, [id, fetchData])

  // Sin polling ni refetch por 'visibilitychange' del detalle: se carga una vez
  // al abrir el informe y se refresca tras añadir una actualización (handleAddUpdate).
  // Esto elimina consultas repetidas a GET /reports/:id contra el pooler de Supabase.

  React.useEffect(() => {
    if (!report || !showAuditPanel) {
      return
    }

    let isMounted = true

    const loadAuditEvents = async () => {
      try {
        const { data } = await AuditService.fetchAuditLogs({
          entityId: id,
          module: 'REPORTS',
          limit: 50,
          offset: 0,
        })

        if (isMounted) {
          setAuditEvents(data)
        }
      } catch (err) {
        console.error('Error loading audit events:', err)
      }
    }

    void loadAuditEvents()

    return () => {
      isMounted = false
    }
  }, [report, id, showAuditPanel])

  const handleAddUpdate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newComment.trim()) { setSubmitError('Escribe un comentario.'); return }
    
    // Check permission
    if (!canAddUpdates) {
      setSubmitError('No tienes permisos para agregar actualizaciones.')
      return
    }

    if (newStatus !== report?.status && !canChangeReportStatus) {
      setSubmitError('No tienes permisos para cambiar el estado del informe.')
      return
    }

    if (newUpdateImages.length > 0 && !canUploadEvidence) {
      setSubmitError('No tienes permisos para adjuntar imágenes.')
      return
    }

    setSubmitting(true)
    setSubmitError(null)

    const displayName = user?.user_metadata?.full_name ?? user?.email ?? ''
    const isLocked = isReportStatusLocked(report?.status)
    const statusToSend = isLocked ? report!.status : newStatus

    try {
      const uploadedImages: Awaited<ReturnType<typeof uploadEvidenceFile>>[] = []
      for (const image of newUpdateImages) {
        uploadedImages.push(await uploadEvidenceFile(image.file))
      }

      const createdUpdate = await addReportUpdate(id!, {
        status: statusToSend,
        comment: newComment,
        evidence_images: uploadedImages,
        added_by: user?.id ?? null,
        added_by_name: displayName,
        added_by_email: user?.email ?? '',
      })

      setNewComment('')
      clearNewUpdateImages()
      await fetchData()

      try {
        if (statusToSend !== report?.status) {
          await AuditService.logStatusChanged(
            id!,
            report?.status || 'unknown',
            statusToSend
          )
        }

        await AuditService.logUpdateAdded(id!, createdUpdate.id, {
          status: statusToSend,
          comment: newComment,
          evidence_image_count: uploadedImages.length,
        })

        if (showAuditPanel) {
          const { data: events } = await AuditService.fetchAuditLogs({
            entityId: id,
            module: 'REPORTS',
            limit: 50,
            offset: 0,
          })
          setAuditEvents(events)
        }
      } catch (auditError) {
        console.error('Error registrando la auditoría de la actualización:', auditError)
        toast.warning('La actualización se guardó, pero no se pudo registrar en el historial.')
      }
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'No se pudo agregar la actualización.')
    }

    setSubmitting(false)
  }

  const copyObservationToClipboard = async (text: string) => {
    if (!text) {
      return
    }

    try {
      await navigator.clipboard.writeText(text)
      setCopySuccess('Información copiada al portapapeles')
      window.setTimeout(() => setCopySuccess(null), 2000)
    } catch (err) {
      console.error('Error copiando observación:', err)
      setCopySuccess('No se pudo copiar. Intenta nuevamente.')
      window.setTimeout(() => setCopySuccess(null), 2000)
    }
  }

  const handleDownloadPdf = async () => {
    if (!report) return

    setDownloadingPdf(true)
    try {
      const pdfResult = await downloadReportPdf({ ...report, report_updates: updates })
      if (pdfResult.unavailableEvidence > 0) {
        toast.warning('PDF descargado con evidencias pendientes', {
          description: `No se pudieron incrustar ${pdfResult.unavailableEvidence} imagen(es); sus enlaces siguen disponibles.`,
        })
      } else {
        toast.success('Informe descargado en PDF.')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo descargar el informe en PDF.')
    } finally {
      setDownloadingPdf(false)
    }
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="text-center space-y-3">
          <Spinner className="size-6 mx-auto" />
          <p className="text-sm text-muted-foreground">Cargando informe...</p>
        </div>
      </div>
    )
  }

  if (error || !report) {
    return (
      <div className="p-8 text-center space-y-4">
        <div className="space-y-2">
          <p className="text-sm font-medium text-destructive">{error || 'Informe no encontrado.'}</p>
          <p className="text-xs text-muted-foreground">{error ? 'Verifica tu conexión e intenta de nuevo.' : 'El informe solicitado no existe.'}</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          {error && (
            <Button variant="outline" size="sm" onClick={() => {
              setLoading(true)
              setError(null)
              void fetchData()
            }}>
              Reintentar
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => navigate('/informes')}>
            Volver a informes
          </Button>
        </div>
      </div>
    )
  }

  const observation = parseObservationComment(report.observation_comment || '')
  const observationCopyText = observation.text || ''
  const evidenceImages = report.evidence_urls && report.evidence_urls.length > 0
    ? report.evidence_urls
    : report.evidence_url
      ? [{ url: report.evidence_url, filename: report.evidence_filename ?? '', path: report.evidence_path ?? '' }]
      : []

  if (!canViewReports) {
    return (
      <div className="mx-auto max-w-4xl p-6 text-center">
        <div className="glass-panel relative overflow-hidden rounded-[1.5rem] p-8">
          <span className="brand-gradient-bg pointer-events-none absolute inset-x-0 top-0 h-1 opacity-80" aria-hidden="true" />
          <p className="text-lg font-semibold text-destructive">No tienes permisos para ver este informe.</p>
          <p className="mt-2 text-sm text-muted-foreground">Solicita acceso a un administrador para ver reportes.</p>
          <div className="mt-4 flex justify-center">
            <Button variant="outline" onClick={() => navigate(-1)}>
              Volver
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-3 sm:p-4">
      <div className="border-b border-border/70 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <Button variant="ghost" size="icon-sm" onClick={() => navigate(-1)} className="mt-0.5 shrink-0">
              <ArrowLeft className="size-4" />
            </Button>

            <div className="min-w-0 flex-1">
              <p className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                <span className="brand-gradient-bg size-1.5 rounded-full" aria-hidden="true" />
                Detalle de informe
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <h1 className="truncate text-xl font-semibold text-foreground">{report.insured_name}</h1>
                {report.status ? (
                  <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${STATUS_BADGE[report.status] ?? 'bg-secondary text-secondary-foreground border-border'}`}>
                    {report.status}
                  </span>
                ) : null}
              </div>

              <p className="mt-1 text-sm text-muted-foreground">
                {report.month} {report.year} • Placa: {report.plate}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleDownloadPdf} disabled={downloadingPdf} className="gap-2">
              {downloadingPdf ? <Spinner className="size-4" /> : <Download className="size-4" />}
              Descargar PDF
            </Button>
            {canEditReports ? (
              <Button variant="outline" size="sm" onClick={() => navigate(`/informes/${id}/editar`)} className="gap-2">
                <Pencil className="size-4" />
                Editar
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => setShowAuditPanel(v => !v)} className="gap-2">
              <History className="size-4" />
              Historial
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(260px,0.9fr)]">
        <div className="space-y-3">
          <Card className="rounded-lg border-border/70 shadow-none">
            <CardHeader className="px-4 py-3">
              <CardTitle className="text-base font-semibold">Información del Asegurado</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-x-5 gap-y-3 px-4 pb-4 pt-0 sm:grid-cols-2 text-sm">
              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Nombre</p>
                <p className="text-sm font-medium text-foreground">{report.insured_name}</p>
              </div>

              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Placa</p>
                <p className="text-sm font-medium text-foreground">{report.plate}</p>
              </div>

              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Póliza</p>
                <p className="text-sm font-medium text-foreground">{report.policy || '—'}</p>
              </div>

              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Servicio</p>
                <div className="inline-flex items-center rounded-md border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium text-foreground">
                  {report.service_type}
                </div>
              </div>

              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Estado</p>
                <p className="text-sm font-medium text-foreground">{report.status}</p>
              </div>

              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Mes</p>
                <p className="text-sm font-medium text-foreground">{report.month} {report.year}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-lg border-border/70 shadow-none">
            <CardHeader className="px-4 py-3">
              <CardTitle className="text-base font-semibold">Datos del Vehículo</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-x-5 gap-y-3 px-4 pb-4 pt-0 sm:grid-cols-2 text-sm">
              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Marca</p>
                <p className="text-sm font-medium text-foreground">{report.brand || '—'}</p>
              </div>

              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Modelo</p>
                <p className="text-sm font-medium text-foreground">{report.model || '—'}</p>
              </div>

              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Color</p>
                <p className="text-sm font-medium text-foreground">{report.color || '—'}</p>
              </div>

              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Año</p>
                <p className="text-sm font-medium text-foreground">{report.year_vehicle || '—'}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-lg border-border/70 shadow-none">
            <CardHeader className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="text-base font-semibold">Observación Inicial</CardTitle>
                <Button variant="ghost" size="icon-sm" onClick={() => copyObservationToClipboard(observationCopyText)} disabled={!observationCopyText} title="Copiar observación">
                  <Copy className="size-4" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 px-4 pb-4 pt-0">
              {observation.reason ? (
                <div className="rounded-lg border-2 border-slate-900 bg-slate-950 px-4 py-3 text-white shadow-sm">
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-300">
                    Motivo seleccionado
                  </p>
                  <p className="mt-1 text-lg font-bold leading-tight text-white">
                    {observation.reason}
                  </p>
                </div>
              ) : null}

              <p className="whitespace-pre-line text-base leading-relaxed text-foreground">
                {observation.text || 'Sin observación adicional.'}
              </p>

              {copySuccess ? (
                <p className="text-xs text-emerald-600">{copySuccess}</p>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-3">
          <Card className="rounded-lg border-border/70 shadow-none">
            <CardHeader className="flex-row items-center justify-between gap-3 px-4 py-3">
              <CardTitle className="text-base font-semibold">Detalles</CardTitle>
              {canEditReportMetadata && !editingMetadata ? (
                <Button variant="outline" size="sm" onClick={startEditingMetadata} className="gap-2">
                  <Pencil className="size-3.5" />
                  Editar creación
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3 px-4 pb-4 pt-0 text-sm">
              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Periodo</p>
                <p className="text-sm font-medium text-foreground">{report.month} {report.year}</p>
              </div>

              <div className="space-y-0.5 border-b border-border/60 pb-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Creado por</p>
                <p className="text-sm font-medium text-foreground">{report.created_by_name || report.created_by_email || '—'}</p>
                {report.created_by_email ? (
                  <p className="text-xs text-muted-foreground">{report.created_by_email}</p>
                ) : null}
              </div>

              <div className="space-y-0.5">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Fecha</p>
                <p className="text-sm font-medium text-foreground">{formatDateTimeWithMeridiem(report.created_at)}</p>
              </div>

              {editingMetadata ? (
                <div className="space-y-3 border-t border-border/60 pt-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="metadataCreator">Agente que creó el informe</Label>
                    <Input
                      id="metadataCreator"
                      value={metadataCreator}
                      onChange={event => setMetadataCreator(event.target.value)}
                      maxLength={120}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="metadataCreatorEmail">Correo del agente</Label>
                    <Input
                      id="metadataCreatorEmail"
                      type="email"
                      value={metadataCreatorEmail}
                      onChange={event => setMetadataCreatorEmail(event.target.value)}
                      maxLength={254}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="metadataDate">Fecha de creación</Label>
                      <Input id="metadataDate" type="date" value={metadataDate} onChange={event => setMetadataDate(event.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="metadataTime">Hora de creación</Label>
                      <Input id="metadataTime" type="time" value={metadataTime} onChange={event => setMetadataTime(event.target.value)} />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setEditingMetadata(false)} disabled={savingMetadata}>
                      Cancelar
                    </Button>
                    <Button size="sm" onClick={handleSaveMetadata} disabled={savingMetadata}>
                      {savingMetadata ? <Spinner className="size-4" /> : 'Guardar'}
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card className="rounded-lg border-border/70 shadow-none">
            <CardHeader className="px-4 py-3">
              <CardTitle className="text-base font-semibold">Agregar Actualización</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-4 pb-4 pt-0">
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Estado</Label>
                <Select value={newStatus} onValueChange={handleNewStatusChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Selecciona un estado" />
                  </SelectTrigger>
                  <SelectContent>
                    {getAvailableReportUpdateStatuses(report).map(status => (
                      <SelectItem key={status} value={status}>{status}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="newComment" className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Comentario</Label>
                <Textarea
                  id="newComment"
                  value={newComment}
                  onChange={e => setNewComment(e.target.value)}
                  placeholder="Describe la actualización del caso..."
                  className="min-h-[96px] resize-y text-sm"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    disabled={!canAddUpdates || !canUploadEvidence || submitting}
                    onClick={() => updateImageInputRef.current?.click()}
                  >
                    <Upload className="size-4" />
                    Adjuntar imágenes
                  </Button>
                  <span className="text-xs text-muted-foreground">Imágenes de hasta 5 MB cada una</span>
                </div>
                <input
                  ref={updateImageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleUpdateImagesChange}
                />
                {!canUploadEvidence ? (
                  <p className="text-xs text-muted-foreground">No tienes permiso para adjuntar imágenes.</p>
                ) : null}
                {newUpdateImages.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {newUpdateImages.map(({ file, preview }) => (
                      <div key={preview} className="relative overflow-hidden rounded-md border border-border">
                        <img src={preview} alt={file.name} className="h-24 w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeNewUpdateImage(preview)}
                          className="absolute right-1 top-1 rounded-full bg-background/90 p-1 text-foreground shadow"
                          aria-label={`Quitar ${file.name}`}
                        >
                          <X className="size-3.5" />
                        </button>
                        <p className="truncate px-2 py-1 text-xs text-muted-foreground">{file.name}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              {submitError ? (
                <p className="text-sm text-destructive">{submitError}</p>
              ) : null}

              <Button onClick={handleAddUpdate as any} disabled={submitting || !newComment.trim()} className="w-full gap-2">
                <Send className="size-4" />
                {submitting ? 'Guardando...' : 'Guardar actualización'}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {evidenceImages.length > 0 ? (
        <Card className="rounded-lg border-border/70 shadow-none">
          <CardHeader className="px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex size-8 items-center justify-center rounded-md bg-muted text-muted-foreground" aria-hidden="true">
                  <ImageIcon className="size-4" />
                </span>
                <CardTitle className="text-base font-semibold">Evidencia subida</CardTitle>
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0">
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {evidenceImages.map((image, index) => (
                <div key={`${image.url}-${index}`} className="group relative overflow-hidden rounded-lg border border-border bg-background">
                  {isVideoEvidence(image.filename, image.url) ? (
                    <video
                      src={image.url}
                      aria-label={image.filename || `Video de evidencia ${index + 1}`}
                      controls
                      preload="metadata"
                      className="max-h-[28rem] w-full bg-black"
                    />
                  ) : (
                    <>
                      <img
                        src={image.url}
                        alt={image.filename || `Evidencia ${index + 1}`}
                        className="h-32 w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setModalImageUrl(image.url)
                          setShowImageModal(true)
                        }}
                        className="absolute inset-0 flex items-center justify-center bg-slate-950/20 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                        aria-label={`Ver evidencia ${index + 1}`}
                      >
                        <span className="flex items-center gap-2 rounded-full bg-white/90 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm">
                          <ZoomIn className="size-4" />
                          Ver imagen
                        </span>
                      </button>
                    </>
                  )}
                  {image.filename ? (
                    <p className="truncate px-2 py-1 text-xs text-muted-foreground">{image.filename}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {showAuditPanel ? (
        <Card className="rounded-lg border-border/70 shadow-none">
          <CardHeader className="px-4 py-3">
            <CardTitle className="text-base font-semibold">Historial</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 px-4 pb-4 pt-0">
            {auditEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay historial para este informe.</p>
            ) : (
              auditEvents.map((event, index) => (
                <div key={`${event.id ?? index}`} className="rounded-lg border border-border/70 bg-muted/30 p-2.5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-foreground">{event.action ?? 'Evento'}</span>
                    <span className="text-xs text-muted-foreground">{event.created_at ? TimeAgo({ date: event.created_at }) : '—'}</span>
                  </div>
                  {event.details ? (
                    <p className="mt-2 whitespace-pre-line text-xs text-muted-foreground">{event.details}</p>
                  ) : null}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card className="rounded-lg border-border/70 shadow-none">
        <CardHeader className="px-4 py-3">
          <CardTitle className="text-base font-semibold">Actualizaciones del informe</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 px-4 pb-4 pt-0">
          {updates.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay actualizaciones para este informe.</p>
          ) : (
            updates.map(update => (
              <div key={update.id} className="rounded-lg border border-border/70 bg-muted/30 p-2.5 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <Badge className={STATUS_BADGE[update.status] ?? ''}>{update.status}</Badge>
                  <TimeAgo date={update.created_at} />
                </div>
                <p className="mt-1.5 whitespace-pre-line text-sm text-foreground">{update.comment}</p>
                {update.evidence_images && update.evidence_images.length > 0 ? (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {update.evidence_images.map((image, index) => (
                      <button
                        key={`${image.url}-${index}`}
                        type="button"
                        onClick={() => {
                          setModalImageUrl(image.url)
                          setShowImageModal(true)
                        }}
                        className="group relative overflow-hidden rounded-md border border-border text-left"
                        aria-label={`Ver imagen adjunta ${index + 1}`}
                      >
                        <img
                          src={image.url}
                          alt={image.filename || `Imagen adjunta ${index + 1}`}
                          className="h-28 w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                        <span className="block truncate px-2 py-1 text-xs text-muted-foreground">
                          {image.filename || `Imagen ${index + 1}`}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
                <p className="mt-2 text-xs text-muted-foreground">
                  {update.added_by_name || update.added_by_email || 'Usuario'}
                </p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Dialog open={showImageModal} onOpenChange={open => {
        setShowImageModal(open)
        if (!open) {
          setModalImageUrl(null)
        }
      }}>
        <DialogContent className="max-w-4xl p-0 overflow-hidden">
          {modalImageUrl ? (
            <img src={modalImageUrl} alt="Evidencia ampliada" className="max-h-[80vh] w-full object-contain" />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium mb-0.5">{label}</p>
      <div className="text-sm font-medium text-foreground">{value || '—'}</div>
    </div>
  )
}
