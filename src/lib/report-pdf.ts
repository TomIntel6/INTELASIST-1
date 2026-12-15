import { isVideoEvidence, type Report } from '@/lib/supabase'

const COMPANY_NAME = 'INTELASIST'
const COMPANY_TAGLINE = 'Asistencia y gestión de servicios'
const RESPONSIBLE_ROLE = 'Gerente de cabina'
const RESPONSIBLE_PERSON = 'Manuel Barria'
const MAX_EVIDENCE_IMAGE_BYTES = 12 * 1024 * 1024
type Rgb = readonly [number, number, number]

const COLORS = {
  navy: [11, 37, 69] as Rgb,
  blue: [19, 87, 155] as Rgb,
  card: [238, 243, 249] as Rgb,
  border: [213, 221, 232] as Rgb,
  text: [28, 36, 48] as Rgb,
  muted: [91, 103, 119] as Rgb,
  amber: [183, 121, 31] as Rgb,
  amberBackground: [253, 243, 220] as Rgb,
  headerMuted: [218, 227, 238] as Rgb,
  headerCell: [238, 242, 247] as Rgb,
  white: [255, 255, 255] as Rgb,
}

const LETTER_PAGE_WIDTH = 215.9
const LETTER_PAGE_HEIGHT = 279.4
const SIDE_MARGIN = 17.78
const HEADER_HEIGHT = 21.59
const FOOTER_LINE_Y = LETTER_PAGE_HEIGHT - 13
const BODY_TOP = HEADER_HEIGHT + 8
const BODY_BOTTOM = FOOTER_LINE_Y - 6
const BODY_WIDTH = LETTER_PAGE_WIDTH - SIDE_MARGIN * 2
const BODY_HEIGHT = BODY_BOTTOM - BODY_TOP

function cleanText(value: string | number | null | undefined) {
  if (value === null || value === undefined) return ''

  return String(value)
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD]/g, '')
    .replace(/(?:Ã[\u0080-\u00BF]|Â[\u0080-\u00BF])/g, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0E\uFE0F\u200D]/gu, '')
}

function printableValue(value: string | number | null | undefined) {
  return cleanText(value) || '—'
}

function sanitizeFilename(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'INFORME'
}

type EmbeddedEvidenceImage = {
  data: string
  width: number
  height: number
}

type Field = {
  label: string
  value: string | number | null | undefined
}

type CellLayout = {
  labelLines: string[]
  valueLines: string[]
  height: number
}

async function loadEvidenceImage(url: string): Promise<EmbeddedEvidenceImage> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`La evidencia respondió con estado ${response.status}.`)
  }

  const imageBlob = await response.blob()
  if (imageBlob.size > MAX_EVIDENCE_IMAGE_BYTES) {
    throw new Error('La evidencia supera el límite para incrustarla en el PDF.')
  }
  if (imageBlob.type && !imageBlob.type.startsWith('image/')) {
    throw new Error('El archivo adjunto no es una imagen.')
  }

  const objectUrl = URL.createObjectURL(imageBlob)
  try {
    const image = new Image()
    image.src = objectUrl
    await image.decode()

    const scale = Math.min(1, 2000 / Math.max(image.naturalWidth, image.naturalHeight))
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('No se pudo preparar la imagen para el PDF.')
    }

    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    return { data: canvas.toDataURL('image/jpeg', 0.9), width, height }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function downloadReportPdf(report: Report) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ format: 'letter', unit: 'mm' })
  pdf.setProperties({
    title: `Informe ${report.id} - ${COMPANY_NAME}`,
    subject: `Informe de ${report.insured_name}`,
    author: `${COMPANY_NAME} - ${RESPONSIBLE_ROLE}: ${RESPONSIBLE_PERSON}`,
    creator: COMPANY_NAME,
  })

  const reportPdfResult = { embeddedEvidence: 0, unavailableEvidence: 0 }
  let y = BODY_TOP

  const setFill = (color: Rgb) => pdf.setFillColor(...color)
  const setDraw = (color: Rgb) => pdf.setDrawColor(...color)
  const setText = (color: Rgb) => pdf.setTextColor(...color)

  const addPageHeader = () => {
    setFill(COLORS.navy)
    pdf.rect(0, 0, LETTER_PAGE_WIDTH, HEADER_HEIGHT, 'F')
    setFill(COLORS.blue)
    pdf.rect(0, HEADER_HEIGHT, LETTER_PAGE_WIDTH, 0.7, 'F')

    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(17)
    setText(COLORS.white)
    pdf.text(COMPANY_NAME, SIDE_MARGIN, 9.2)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8.5)
    setText(COLORS.headerMuted)
    pdf.text(COMPANY_TAGLINE, SIDE_MARGIN, 16.3)

    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(10)
    setText(COLORS.white)
    pdf.text('DETALLE DE INFORME', LETTER_PAGE_WIDTH - SIDE_MARGIN, 7.3, { align: 'right' })
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7.5)
    pdf.text(`ID: ${printableValue(report.id)}`, LETTER_PAGE_WIDTH - SIDE_MARGIN, 12.4, { align: 'right' })
    y = BODY_TOP
  }

  const addPage = () => {
    pdf.addPage()
    addPageHeader()
  }

  const sectionHeadingHeight = 9.5
  const drawSectionHeading = (title: string, followingHeight = 5) => {
    if (y + sectionHeadingHeight + followingHeight > BODY_BOTTOM) {
      addPage()
    }
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(10)
    setText(COLORS.navy)
    pdf.text(cleanText(title).toLocaleUpperCase('es-PA'), SIDE_MARGIN, y + 3.8)
    setDraw(COLORS.blue)
    pdf.setLineWidth(0.42)
    pdf.line(SIDE_MARGIN, y + 6.4, LETTER_PAGE_WIDTH - SIDE_MARGIN, y + 6.4)
    y += sectionHeadingHeight
  }

  const layoutCell = (field: Field, width: number): CellLayout => {
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(7.2)
    const labelLines = pdf.splitTextToSize(cleanText(field.label).toLocaleUpperCase('es-PA'), width - 8) as string[]
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(9.5)
    const valueLines = pdf.splitTextToSize(printableValue(field.value), width - 8) as string[]
    const height = Math.max(16, 4 + labelLines.length * 3.2 + 1.2 + valueLines.length * 4.1 + 3)
    return { labelLines, valueLines, height }
  }

  const drawGridCell = (x: number, top: number, width: number, height: number, field: Field, layout: CellLayout) => {
    setFill(COLORS.card)
    setDraw(COLORS.white)
    pdf.setLineWidth(0.6)
    pdf.rect(x, top, width, height, 'FD')

    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(7.2)
    setText(COLORS.muted)
    pdf.text(layout.labelLines, x + 4, top + 4.3)

    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(9.5)
    setText(COLORS.text)
    const valueY = top + 4.3 + layout.labelLines.length * 3.2 + 1.3
    pdf.text(layout.valueLines, x + 4, valueY)
  }

  const makeRows = (fields: Field[], columns: number, firstFullWidth = false) => {
    const rows: Field[][] = []
    let index = 0
    if (firstFullWidth && fields.length > 0) {
      rows.push([fields[0]])
      index = 1
    }
    while (index < fields.length) {
      rows.push(fields.slice(index, index + columns))
      index += columns
    }
    return rows
  }

  const drawGridSection = (title: string, fields: Field[], columns: number, firstFullWidth = false) => {
    if (fields.length === 0) return

    const rows = makeRows(fields, columns, firstFullWidth)
    const rowGap = 1
    const cellGap = 0.8
    const rowLayouts = rows.map(row => {
      const cellWidth = (BODY_WIDTH - cellGap * (row.length - 1)) / row.length
      const layouts = row.map(field => layoutCell(field, cellWidth))
      return { cellWidth, layouts, height: Math.max(...layouts.map(layout => layout.height)) }
    })
    const fullHeight = sectionHeadingHeight + rowLayouts.reduce((total, row) => total + row.height + rowGap, 0) + 2

    if (fullHeight <= BODY_HEIGHT && y + fullHeight > BODY_BOTTOM) {
      addPage()
    }
    if (y + sectionHeadingHeight + rowLayouts[0].height > BODY_BOTTOM) {
      addPage()
    }
    drawSectionHeading(title, rowLayouts[0].height)

    rowLayouts.forEach((row, rowIndex) => {
      if (y + row.height > BODY_BOTTOM) {
        addPage()
        drawSectionHeading(`${title} (continuación)`)
      }

      row.layouts.forEach((layout, cellIndex) => {
        const x = SIDE_MARGIN + cellIndex * (row.cellWidth + cellGap)
        drawGridCell(x, y, row.cellWidth, row.height, rows[rowIndex][cellIndex], layout)
      })
      y += row.height + rowGap
    })
    y += 2
  }

  const drawStatusBadge = (status: string, x: number, top: number, maxWidth: number, height = 7) => {
    const text = printableValue(status).toLocaleUpperCase('es-PA')
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8)
    const width = Math.min(maxWidth, pdf.getTextWidth(text) + 7)
    setFill(COLORS.amberBackground)
    setDraw(COLORS.amber)
    pdf.setLineWidth(0.3)
    pdf.roundedRect(x, top, width, height, 1.8, 1.8, 'FD')
    setText(COLORS.amber)
    pdf.text(text, x + width / 2, top + height / 2 + 1.1, { align: 'center' })
    return { width, height }
  }

  const addHero = () => {
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8)
    const badgeWidth = Math.min(56, pdf.getTextWidth(printableValue(report.status)) + 11)
    const titleWidth = BODY_WIDTH - badgeWidth - 8
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(18)
    const titleLines = pdf.splitTextToSize(printableValue(report.insured_name), titleWidth) as string[]
    const subtitle = `Placa ${printableValue(report.plate)} · Servicio: ${printableValue(report.service_type)}`
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    const subtitleLines = pdf.splitTextToSize(subtitle, BODY_WIDTH - badgeWidth - 8) as string[]
    const height = Math.max(18, titleLines.length * 7.4 + subtitleLines.length * 4.2 + 2)

    if (y + height > BODY_BOTTOM) addPage()
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(18)
    setText(COLORS.navy)
    pdf.text(titleLines, SIDE_MARGIN, y + 7.2)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    setText(COLORS.muted)
    pdf.text(subtitleLines, SIDE_MARGIN, y + 7.2 + titleLines.length * 7.4)
    drawStatusBadge(
      report.status,
      LETTER_PAGE_WIDTH - SIDE_MARGIN - badgeWidth,
      y + 3,
      badgeWidth,
      8
    )
    y += height + 4
  }

  const drawSummary = () => {
    const fields: Field[] = [
      { label: 'Mes', value: report.month },
      { label: 'Categoría', value: report.report_category },
      { label: 'Cobertura', value: report.coverage || '—' },
      { label: 'Estado', value: report.status },
    ]
    const gap = 0.6
    const cellWidth = (BODY_WIDTH - gap * (fields.length - 1)) / fields.length
    const layouts = fields.map(field => layoutCell(field, cellWidth))
    const height = Math.max(21, ...layouts.map(layout => layout.height))
    if (y + height > BODY_BOTTOM) addPage()

    setFill(COLORS.white)
    setDraw(COLORS.border)
    pdf.setLineWidth(0.25)
    pdf.rect(SIDE_MARGIN, y, BODY_WIDTH, height, 'FD')
    setDraw(COLORS.blue)
    pdf.setLineWidth(0.88)
    pdf.line(SIDE_MARGIN, y + 0.2, LETTER_PAGE_WIDTH - SIDE_MARGIN, y + 0.2)

    layouts.forEach((layout, index) => {
      const x = SIDE_MARGIN + index * (cellWidth + gap)
      drawGridCell(x, y + 0.9, cellWidth, height - 1.1, fields[index], layout)
    })
    y += height + 5
  }

  const ensureSpace = (height: number, continuationTitle?: string) => {
    if (y + height > BODY_BOTTOM) {
      addPage()
      if (continuationTitle) drawSectionHeading(continuationTitle)
    }
  }

  const drawEmptyState = (text: string) => {
    const height = 15
    ensureSpace(height)
    setFill(COLORS.white)
    setDraw(COLORS.border)
    pdf.setLineWidth(0.3)
    pdf.rect(SIDE_MARGIN, y, BODY_WIDTH, height, 'FD')
    pdf.setFont('helvetica', 'italic')
    pdf.setFontSize(9)
    setText(COLORS.muted)
    pdf.text(cleanText(text), SIDE_MARGIN + 5, y + 9.3)
    y += height + 4
  }

  const drawObservationTable = (rows: Array<{ label: string; value: string }>) => {
    const labelWidth = BODY_WIDTH * 0.28
    const valueWidth = BODY_WIDTH - labelWidth
    const layouts = rows.map((row, index) => {
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(8.5)
      const labelLines = pdf.splitTextToSize(cleanText(row.label).toLocaleUpperCase('es-PA'), labelWidth - 8) as string[]
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(9.5)
      const valueLines = pdf.splitTextToSize(printableValue(row.value), valueWidth - 8) as string[]
      return {
        row,
        index,
        labelLines,
        valueLines,
        height: Math.max(12, 4 + Math.max(labelLines.length * 3.5, valueLines.length * 4.1) + 4),
      }
    })
    const totalHeight = layouts.reduce((sum, item) => sum + item.height, 0)
    if (totalHeight <= BODY_HEIGHT && y + totalHeight > BODY_BOTTOM) {
      addPage()
      drawSectionHeading('Observación inicial (continuación)')
    }

    layouts.forEach(item => {
      if (y + item.height > BODY_BOTTOM) {
        addPage()
        drawSectionHeading('Observación inicial (continuación)')
      }
      setFill(item.index % 2 === 0 ? COLORS.white : COLORS.card)
      setDraw(COLORS.border)
      pdf.setLineWidth(0.25)
      pdf.rect(SIDE_MARGIN, y, labelWidth, item.height, 'FD')
      pdf.rect(SIDE_MARGIN + labelWidth, y, valueWidth, item.height, 'FD')

      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(8.5)
      setText(COLORS.muted)
      pdf.text(item.labelLines, SIDE_MARGIN + 4, y + 6)
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(9.5)
      setText(COLORS.text)
      pdf.text(item.valueLines, SIDE_MARGIN + labelWidth + 4, y + 6)
      y += item.height
    })
    y += 4
  }

  const addObservation = () => {
    drawSectionHeading('Observación inicial', 24)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8)
    setText(COLORS.blue)
    const author = printableValue(report.created_by_name || report.created_by_email || 'Usuario no especificado')
    pdf.text(`Autor: ${author}`, SIDE_MARGIN, y + 1)
    y += 7

    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(12)
    setText(COLORS.navy)
    pdf.text(printableValue(report.service_type), SIDE_MARGIN, y + 4)
    y += 9

    const observation = cleanText(report.observation_comment || '')
    const [firstLine, ...rest] = observation.split(/\r?\n/)
    const reason = firstLine?.startsWith('Motivo:') ? firstLine.slice('Motivo:'.length).trim() : ''
    const text = reason ? rest.join('\n').trim() : observation.trim()
    drawObservationTable([
      ...(reason ? [{ label: 'Motivo', value: reason }] : []),
      { label: 'Observación', value: text || 'Sin observación adicional.' },
    ])
  }

  const addProviderManagement = () => {
    const tableHeight = 16
    const warningHeight = 12
    drawSectionHeading('Gestión con proveedores de grúa', tableHeight + 3 + warningHeight + 4)
    const halfWidth = BODY_WIDTH / 2
    const headers = ['Proveedor', 'Resultado']
    headers.forEach((header, index) => {
      const x = SIDE_MARGIN + index * halfWidth
      setFill(COLORS.headerCell)
      setDraw(COLORS.border)
      pdf.setLineWidth(0.25)
      pdf.rect(x, y, halfWidth, 7, 'FD')
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(8)
      setText(COLORS.muted)
      pdf.text(header.toLocaleUpperCase('es-PA'), x + 4, y + 4.7)
      setFill(COLORS.white)
      pdf.rect(x, y + 7, halfWidth, tableHeight - 7, 'FD')
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(9.5)
      setText(COLORS.text)
      pdf.text('—', x + 4, y + 12.3)
    })
    y += tableHeight + 3

    setFill(COLORS.amberBackground)
    setDraw(COLORS.amberBackground)
    pdf.rect(SIDE_MARGIN, y, BODY_WIDTH, warningHeight, 'F')
    setFill(COLORS.amber)
    pdf.rect(SIDE_MARGIN, y, 1.5, warningHeight, 'F')
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8.5)
    setText(COLORS.amber)
    pdf.text('No hay datos de proveedores de grúa asociados a este informe.', SIDE_MARGIN + 5, y + 7.5)
    y += warningHeight + 4
  }

  const addEvidenceCard = async (filename: string, url: string) => {
    let image: EmbeddedEvidenceImage | null = null
    const isVideo = isVideoEvidence(filename, url)
    if (!isVideo) {
      try {
        image = await loadEvidenceImage(url)
        reportPdfResult.embeddedEvidence += 1
      } catch {
        reportPdfResult.unavailableEvidence += 1
      }
    }

    const caption = printableValue(filename)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8)
    const captionLines = pdf.splitTextToSize(caption, BODY_WIDTH - 10) as string[]
    const captionHeight = Math.max(5, captionLines.length * 3.6)
    let imageWidth = 0
    let imageHeight = 0
    if (image) {
      const maxImageWidth = BODY_WIDTH - 12
      const maxImageHeight = Math.min(125, BODY_HEIGHT - 28)
      const scale = Math.min(maxImageWidth / image.width, maxImageHeight / image.height)
      imageWidth = image.width * scale
      imageHeight = image.height * scale
    }
    const noteHeight = image ? 0 : 7
    const cardHeight = 10 + captionHeight + imageHeight + noteHeight + 4
    if (cardHeight <= BODY_HEIGHT && y + cardHeight > BODY_BOTTOM) {
      addPage()
      drawSectionHeading('Evidencias subidas (continuación)')
    } else {
      ensureSpace(Math.min(cardHeight, BODY_HEIGHT))
    }

    setFill(COLORS.white)
    setDraw(COLORS.border)
    pdf.setLineWidth(0.3)
    pdf.rect(SIDE_MARGIN, y, BODY_WIDTH, cardHeight, 'FD')
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8)
    setText(COLORS.text)
    pdf.text(captionLines, SIDE_MARGIN + 5, y + 7)
    pdf.link(SIDE_MARGIN + 3, y + 2, BODY_WIDTH - 6, Math.max(7, captionHeight + 5), { url })

    if (image) {
      const imageX = SIDE_MARGIN + (BODY_WIDTH - imageWidth) / 2
      const imageY = y + 10 + captionHeight
      pdf.addImage(image.data, 'JPEG', imageX, imageY, imageWidth, imageHeight)
      pdf.link(imageX, imageY, imageWidth, imageHeight, { url })
    } else {
      pdf.setFont('helvetica', 'italic')
      pdf.setFontSize(8)
      setText(COLORS.muted)
      pdf.text(
        isVideo
          ? 'Video adjunto. Usa el enlace del archivo para reproducirlo.'
          : 'Vista previa no disponible. El archivo conserva el enlace a la evidencia.',
        SIDE_MARGIN + 5,
        y + 10 + captionHeight + 4
      )
    }
    y += cardHeight + 4
  }

  const addUpdateCard = async (update: NonNullable<Report['report_updates']>[number], index: number) => {
    const commentLines = pdf.splitTextToSize(printableValue(update.comment || 'Sin comentario.'), BODY_WIDTH - 10) as string[]
    const author = [update.added_by_name, update.added_by_email].filter(Boolean).map(cleanText).join(' | ') || 'Usuario no especificado'
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7.5)
    const authorLines = pdf.splitTextToSize(author, BODY_WIDTH - 10) as string[]
    const authorHeight = authorLines.length * 3.4 + 4
    let lineIndex = 0

    while (lineIndex < commentLines.length) {
      const reservedHeight = 16 + authorHeight
      let availableLines = Math.floor((BODY_BOTTOM - y - reservedHeight - 3) / 4.1)
      if (availableLines < 1) {
        addPage()
        drawSectionHeading('Actualizaciones del informe (continuación)')
        availableLines = Math.max(1, Math.floor((BODY_BOTTOM - y - reservedHeight - 3) / 4.1))
      }

      const blockLines = commentLines.slice(lineIndex, lineIndex + availableLines)
      const isLastBlock = lineIndex + blockLines.length >= commentLines.length
      const cardHeight = 14 + blockLines.length * 4.1 + (isLastBlock ? authorHeight : 3)
      if (y + cardHeight > BODY_BOTTOM) {
        addPage()
        drawSectionHeading('Actualizaciones del informe (continuación)')
      }

      setFill(COLORS.white)
      setDraw(COLORS.border)
      pdf.setLineWidth(0.3)
      pdf.rect(SIDE_MARGIN, y, BODY_WIDTH, cardHeight, 'FD')
      drawStatusBadge(update.status, SIDE_MARGIN + 4, y + 3, BODY_WIDTH * 0.48, 7)
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(9)
      setText(COLORS.text)
      pdf.text(blockLines, SIDE_MARGIN + 5, y + 16)

      if (isLastBlock) {
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(7.5)
        setText(COLORS.blue)
        pdf.text(authorLines, SIDE_MARGIN + 5, y + cardHeight - authorHeight + 2)
      }
      y += cardHeight + 4
      lineIndex += blockLines.length
    }

    const updateImages = update.evidence_images ?? []
    if (updateImages.length > 0) {
      drawSectionHeading(`Evidencias de actualización ${index + 1}`)
      for (const [imageIndex, image] of updateImages.entries()) {
        await addEvidenceCard(image.filename || `Imagen ${imageIndex + 1}`, image.url)
      }
    }
  }

  addPageHeader()
  addHero()
  drawSummary()

  drawGridSection('Información del asegurado', [
    { label: 'Nombre', value: report.insured_name },
    { label: 'Placa', value: report.plate },
    { label: 'Póliza', value: report.policy },
    { label: 'Servicio', value: report.service_type },
  ], 3)

  drawGridSection('Datos del vehículo', [
    { label: 'Marca', value: report.brand },
    { label: 'Modelo', value: report.model },
    { label: 'Color', value: report.color },
    { label: 'Año', value: report.year_vehicle },
  ], 4)

  const additionalFields: Field[] = [
    { label: 'Tipo de documento', value: report.document_type },
    { label: 'Otro documento', value: report.document_other },
    { label: 'Tipo de ambulancia', value: report.ambulance_type },
    { label: 'Paramédico', value: report.paramedic_name },
  ].filter(field => field.value !== null && field.value !== undefined && field.value !== '')

  drawGridSection('Detalles del expediente', [
    { label: 'ID del informe', value: report.id },
    { label: 'Categoría', value: report.report_category },
    { label: 'Creado por', value: report.created_by_name || report.created_by_email || 'Usuario no especificado' },
    { label: 'Correo del creador', value: report.created_by_email },
    { label: RESPONSIBLE_ROLE, value: RESPONSIBLE_PERSON },
    ...additionalFields,
  ], 3, true)

  addPage()
  addObservation()
  addProviderManagement()

  drawSectionHeading('Evidencias subidas', 15)
  const evidences = report.evidence_urls?.length
    ? report.evidence_urls
    : report.evidence_url
      ? [{ url: report.evidence_url, filename: report.evidence_filename ?? '', path: report.evidence_path ?? '' }]
      : []
  if (evidences.length === 0) {
    drawEmptyState('No hay evidencias adjuntas.')
  } else {
    for (const [index, evidence] of evidences.entries()) {
      await addEvidenceCard(evidence.filename || `Evidencia ${index + 1}`, evidence.url)
    }
  }

  drawSectionHeading('Actualizaciones del informe', 30)
  const updates = report.report_updates ?? []
  if (updates.length === 0) {
    drawEmptyState('No hay actualizaciones registradas.')
  } else {
    for (const [index, update] of updates.entries()) {
      await addUpdateCard(update, index)
    }
  }

  const pageCount = pdf.getNumberOfPages()
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    pdf.setPage(pageNumber)
    setDraw(COLORS.border)
    pdf.setLineWidth(0.25)
    pdf.line(SIDE_MARGIN, FOOTER_LINE_Y, LETTER_PAGE_WIDTH - SIDE_MARGIN, FOOTER_LINE_Y)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7.5)
    setText(COLORS.muted)
    pdf.text(`${COMPANY_NAME} | Documento de informe | Confidencial`, SIDE_MARGIN, FOOTER_LINE_Y + 5.5)
    pdf.text(`Página ${pageNumber}`, LETTER_PAGE_WIDTH - SIDE_MARGIN, FOOTER_LINE_Y + 5.5, { align: 'right' })
  }

  const filename = `${sanitizeFilename(report.insured_name)}_${sanitizeFilename(report.plate)}_${COMPANY_NAME}.pdf`
  pdf.save(filename)
  return reportPdfResult
}
