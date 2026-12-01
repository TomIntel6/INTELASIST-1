import * as React from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, Bell, CalendarDays, Clock3, Mail, Phone, Search, Settings, ShieldCheck, Sparkles } from 'lucide-react'
import { SidebarProvider, SidebarInset, SidebarTrigger } from '@/components/ui/sidebar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Badge } from '@/components/ui/badge'
import { useAuth, getRoleColorClasses, getUserRoles } from '@/lib/auth'
import { usePermissions } from '@/lib/permissions-context'
import { normalizeAvatar } from '@/lib/avatar'
import { PERMISSIONS } from '@/lib/permissions'
import { ProfileAvatarEditor } from '@/components/ProfileAvatarEditor'
import { UserAvatar } from '@/components/UserAvatar'
import AppSidebar from './AppSidebar'
import { Separator } from '@/components/ui/separator'
import UpdateNotice from '@/components/UpdateNotice'
import FailedAttemptsAlert from '@/components/FailedAttemptsAlert'
import { ModeToggle } from '@/components/mode-toggle'

export default function AppLayout() {
  const { user, updateCurrentUserProfile, updateCurrentUserAvatar } = useAuth()
  const { hasPermission, permissions, loadError: permissionsError, refreshPermissions } = usePermissions()
  const location = useLocation()
  const [notificationsOpen, setNotificationsOpen] = React.useState(false)
  const [profileOpen, setProfileOpen] = React.useState(false)
  const [profileName, setProfileName] = React.useState('')
  const [profileSaving, setProfileSaving] = React.useState(false)
  const [profileMessage, setProfileMessage] = React.useState<string | null>(null)
  const [globalSearch, setGlobalSearch] = React.useState('')
  const [globalSearchOpen, setGlobalSearchOpen] = React.useState(false)
  const [currentDateTime, setCurrentDateTime] = React.useState(() => new Date())
  const workspaceRef = React.useRef<HTMLElement | null>(null)
  const scrollEndTimerRef = React.useRef<number | null>(null)

  const rawDisplayName = (user?.user_metadata?.full_name as string) ?? user?.email ?? 'Usuario'
  const displayName = profileName || rawDisplayName
  const avatarData = React.useMemo(() => normalizeAvatar(user?.user_metadata?.avatar), [user])
  const userRoles = React.useMemo(() => getUserRoles(user), [user])
  const canViewShifts = userRoles.some(role => ['Admin', 'Support', 'Gerente'].includes(role))
  const canViewAdmin = hasPermission(PERMISSIONS.SYSTEM.MANAGE_PERMISSIONS)
  const canSearchReports =
    hasPermission(PERMISSIONS.REPORTS.VIEW) ||
    hasPermission(PERMISSIONS.REPORTS.VIEW_ALL)
  const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>
  const phoneNumber = typeof metadata.phone === 'string'
    ? metadata.phone
    : typeof metadata.phone_number === 'string'
      ? metadata.phone_number
      : 'Sin teléfono asociado'
  const email = user?.email ?? 'usuario@intelassist.local'

  const canCustomizeAvatar = React.useMemo(
    () =>
      hasPermission(PERMISSIONS.PROFILE.CUSTOMIZE_AVATAR) ||
      userRoles.includes('Admin') ||
      userRoles.includes('Support'),
    [hasPermission, userRoles]
  )

  const canUploadAvatarImage = React.useMemo(
    () =>
      hasPermission(PERMISSIONS.PROFILE.UPLOAD_AVATAR_IMAGE) ||
      userRoles.includes('Admin') ||
      userRoles.includes('Support'),
    [hasPermission, userRoles]
  )

  const canViewSecurityAlerts = React.useMemo(
    () =>
      (userRoles.includes('Admin') || userRoles.includes('Support') || userRoles.includes('Gerente')) &&
      (hasPermission(PERMISSIONS.SYSTEM.VIEW_ALERTS) || hasPermission(PERMISSIONS.SYSTEM.MANAGE_ALERTS)),
    [hasPermission, userRoles]
  )
  const navigate = useNavigate()
  const [securityAlertCount, setSecurityAlertCount] = React.useState(0)

  React.useEffect(() => {
    setProfileName(rawDisplayName)
  }, [rawDisplayName])

  React.useEffect(() => {
    const timer = window.setInterval(() => setCurrentDateTime(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  React.useEffect(() => {
    const workspace = workspaceRef.current
    if (!workspace) return

    const handlePointerMove = (event: PointerEvent) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>(
        '[data-slot="card"], .glass-panel, .floating-surface'
      )
      if (!target) return

      const bounds = target.getBoundingClientRect()
      target.style.setProperty('--mx', `${event.clientX - bounds.left}px`)
      target.style.setProperty('--my', `${event.clientY - bounds.top}px`)
    }

    workspace.addEventListener('pointermove', handlePointerMove)
    return () => workspace.removeEventListener('pointermove', handlePointerMove)
  }, [])

  const handleWorkspaceScroll = React.useCallback(() => {
    const workspace = workspaceRef.current
    if (!workspace) return

    workspace.dataset.scrolling = 'true'
    if (scrollEndTimerRef.current !== null) {
      window.clearTimeout(scrollEndTimerRef.current)
    }

    scrollEndTimerRef.current = window.setTimeout(() => {
      delete workspace.dataset.scrolling
      scrollEndTimerRef.current = null
    }, 140)
  }, [])

  React.useEffect(() => () => {
    if (scrollEndTimerRef.current !== null) {
      window.clearTimeout(scrollEndTimerRef.current)
    }
  }, [])

  React.useEffect(() => {
    const handleSecurityAlert = (event: Event) => {
      const customEvent = event as CustomEvent<{ alert: Record<string, any> }>
      const alert = customEvent.detail?.alert
      if (!alert || !alert.id) {
        return
      }
      setSecurityAlertCount((prev) => prev + 1)
    }

    window.addEventListener('security-alert', handleSecurityAlert as EventListener)
    return () => {
      window.removeEventListener('security-alert', handleSecurityAlert as EventListener)
    }
  }, [])

  const handleProfileSave = async () => {
    if (!user) return

    const nextName = profileName.trim()
    if (!nextName) {
      setProfileMessage('El nombre no puede estar vacío.')
      return
    }

    setProfileSaving(true)
    setProfileMessage(null)

    try {
      await updateCurrentUserProfile(nextName)
      setProfileMessage('Perfil actualizado correctamente.')
    } catch (error) {
      setProfileMessage(error instanceof Error ? error.message : 'No se pudo actualizar el perfil.')
    } finally {
      setProfileSaving(false)
    }
  }

  const handleAvatarSave = async (avatar: ReturnType<typeof normalizeAvatar> extends infer T ? T : never) => {
    await updateCurrentUserAvatar(avatar)
  }

  function getHeaderGreeting() {
    const hour = new Date().getHours()

    if (hour < 5) return 'Buenas noches'
    if (hour < 12) return 'Buenos días'
    if (hour < 19) return 'Buenas tardes'
    return 'Buenas noches'
  }

  const handleGlobalSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const query = globalSearch.trim()
    setGlobalSearchOpen(false)
    navigate(query ? `/informes?search=${encodeURIComponent(query)}` : '/informes')
  }

  return (
    <SidebarProvider className="app-shell">
      <AppSidebar />
      <SidebarInset className="app-shell-inset">
        <header className="app-header sticky top-0 z-30 flex h-[72px] shrink-0 items-center gap-3 px-4 sm:px-6">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="h-5" />
          <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="app-header-monogram flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold tracking-tight">
                IA
              </span>
              <div className="min-w-0 leading-tight">
                <p className="app-greeting-name">
                  {location.pathname === '/dashboard'
                    ? 'Dashboard'
                    : `${getHeaderGreeting()}, ${displayName}`}
                </p>
                <p className="app-greeting-date mt-1 hidden sm:block">
                  {location.pathname === '/dashboard'
                    ? 'Resumen general de operaciones'
                    : currentDateTime.toLocaleDateString('es-PA', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                </p>
              </div>
            </div>

            {canSearchReports ? (
              <form
                role="search"
                onSubmit={handleGlobalSearch}
                className="app-global-search relative mx-3 hidden w-full max-w-[360px] flex-1 md:block"
              >
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Buscar informes"
                  placeholder="Buscar informes..."
                  value={globalSearch}
                  onChange={event => setGlobalSearch(event.target.value)}
                  className="h-10 rounded-xl border-border/70 bg-muted/40 pl-9 pr-16 text-sm shadow-none focus-visible:bg-background"
                />
                <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground lg:block">
                  ENTER
                </kbd>
              </form>
            ) : null}

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 lg:gap-3">
              {canSearchReports ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setGlobalSearchOpen(open => !open)}
                  className="rounded-xl border border-border/70 bg-background/70 text-muted-foreground shadow-sm md:hidden"
                  aria-label="Buscar informes"
                  aria-expanded={globalSearchOpen}
                >
                  <Search className="size-4" />
                </Button>
              ) : null}
              <div className="mr-1 hidden items-center gap-2 border-r border-border/70 pr-3 text-right xl:flex">
                <CalendarDays className="size-4 text-muted-foreground" />
                <span className="text-xs font-medium tabular-nums text-muted-foreground">
                  {currentDateTime.toLocaleTimeString('es-PA', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <ModeToggle />
              {canViewShifts ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => navigate('/turnos')}
                  className="rounded-xl border border-border/70 bg-background/70 text-muted-foreground shadow-sm transition-all hover:scale-[1.02] hover:bg-accent hover:text-foreground"
                  aria-label="Turnos"
                  title="Turnos"
                >
                  <Clock3 className="size-4" />
                </Button>
              ) : null}
              <FailedAttemptsAlert />
              <div className="relative">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setNotificationsOpen(previous => !previous)}
                  className="rounded-xl border border-border/70 bg-background/70 text-muted-foreground shadow-sm transition-all hover:scale-[1.02] hover:bg-accent hover:text-foreground"
                  aria-label="Notificaciones"
                >
                  <Bell className="size-4" />
                </Button>

                {notificationsOpen ? (
                  <div className="absolute right-0 top-12 w-[280px] rounded-2xl border border-border/70 bg-background/95 p-3 shadow-[0_20px_54px_-28px_rgba(15,23,42,0.55)] backdrop-blur-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold">Notificaciones</p>
                      <button
                        type="button"
                        onClick={() => setNotificationsOpen(false)}
                        className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                        aria-label="Cerrar notificaciones"
                      >
                        <span className="sr-only">Cerrar</span>
                        ×
                      </button>
                    </div>
                    <div className="mt-3 rounded-xl bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                      Sin notificaciones nuevas.
                    </div>
                  </div>
                ) : null}
              </div>

              {canViewSecurityAlerts ? (
                <div className="relative">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => navigate('/security/alerts')}
                    className="rounded-xl border border-border/70 bg-background/70 text-muted-foreground shadow-sm transition-all hover:scale-[1.02] hover:bg-accent hover:text-foreground"
                    aria-label="Alertas de seguridad"
                  >
                    <AlertCircle className="size-4" />
                    {securityAlertCount > 0 ? (
                      <span className="absolute -top-1 -right-1 inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-semibold text-white">
                        {securityAlertCount > 9 ? '9+' : securityAlertCount}
                      </span>
                    ) : null}
                  </Button>
                </div>
              ) : null}

              {canViewAdmin ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => navigate('/admin/permisos')}
                  className="rounded-xl border border-border/70 bg-background/70 text-muted-foreground shadow-sm transition-all hover:scale-[1.02] hover:bg-accent hover:text-foreground"
                  aria-label="Gestión de Permisos"
                  title="Gestión de Permisos"
                >
                  <Settings className="size-4" />
                </Button>
              ) : null}

              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setProfileOpen(true)}
                className="rounded-xl border border-border/70 bg-background/70 p-0.5 text-muted-foreground shadow-sm transition-all hover:scale-[1.02] hover:bg-accent hover:text-foreground"
                aria-label="Perfil"
              >
                <UserAvatar
                  avatar={avatarData}
                  name={displayName}
                  fallbackImageUrl={user?.user_metadata?.avatar_url as string | undefined}
                  size={28}
                />
              </Button>
            </div>
          </div>
          {canSearchReports && globalSearchOpen ? (
            <form
              role="search"
              onSubmit={handleGlobalSearch}
              className="app-mobile-search absolute left-4 right-4 top-[calc(100%+0.5rem)] z-40 flex items-center gap-2 rounded-xl border border-border bg-card p-2 shadow-xl md:hidden"
            >
              <Search className="ml-1 size-4 shrink-0 text-muted-foreground" />
              <Input
                autoFocus
                aria-label="Buscar informes"
                placeholder="Buscar informes..."
                value={globalSearch}
                onChange={event => setGlobalSearch(event.target.value)}
                className="h-10 border-0 bg-transparent shadow-none focus-visible:ring-0"
              />
              <Button type="submit" size="sm" className="rounded-lg">Buscar</Button>
            </form>
          ) : null}
        </header>
        <UpdateNotice />

        <Sheet open={profileOpen} onOpenChange={setProfileOpen}>
          <SheetContent side="right" className="w-[440px] max-w-[92vw] overflow-y-auto px-0 py-0">
            <SheetHeader className="border-b border-border/60 px-5 py-4">
              <SheetTitle>Perfil del usuario</SheetTitle>
              <SheetDescription>
                Información del perfil, roles y edición del avatar sin cambiar permisos.
              </SheetDescription>
            </SheetHeader>

            <div className="space-y-4 px-5 py-4">
              <div className="rounded-[24px] border border-border/70 bg-gradient-to-br from-primary/12 via-background to-background p-4 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="rounded-full border border-border/70 bg-background/90 p-1 shadow-sm">
                    <UserAvatar
                      avatar={avatarData}
                      name={displayName}
                      fallbackImageUrl={user?.user_metadata?.avatar_url as string | undefined}
                      size={72}
                      className="border border-border/70"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold text-foreground">{displayName}</p>
                    <p className="truncate text-xs text-muted-foreground">{email}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {userRoles.length ? userRoles.map(role => (
                        <Badge key={role} className={`text-[10px] font-semibold px-2.5 py-1 ${getRoleColorClasses(role, displayName)}`}>
                          {role.toUpperCase()}
                        </Badge>
                      )) : (
                        <Badge className="text-[10px] font-semibold px-2.5 py-1">SIN ROL</Badge>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid gap-3">
                <div className="rounded-2xl border border-border/70 bg-muted/40 p-3.5">
                  <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Sparkles className="size-4 text-primary" />
                    Datos principales
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="profile-name">Nombre completo</Label>
                      <Input
                        id="profile-name"
                        value={profileName}
                        onChange={(event) => setProfileName(event.target.value)}
                        placeholder="Nombre completo"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <Mail className="size-3.5 text-primary" />
                        Correo electrónico
                      </div>
                      <Input id="profile-email" value={email} disabled />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <Phone className="size-3.5 text-primary" />
                        Teléfono
                      </div>
                      <Input id="profile-phone" value={phoneNumber} disabled />
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-border/70 bg-muted/40 p-3.5">
                  <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
                    <ShieldCheck className="size-4 text-primary" />
                    Acceso y roles
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {userRoles.map(role => (
                      <Badge key={role} className={`text-[10px] font-semibold px-2.5 py-1 ${getRoleColorClasses(role, displayName)}`}>
                        {role.toUpperCase()}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-border/70 bg-muted/40 p-3">
                <div className="mb-2 text-sm font-semibold text-foreground">Avatar de perfil</div>
                <ProfileAvatarEditor
                  value={avatarData}
                  displayName={displayName}
                  canCustomize={canCustomizeAvatar}
                  canUploadImage={canUploadAvatarImage}
                  onSave={handleAvatarSave}
                />
              </div>

              {profileMessage ? (
                <p className="rounded-xl bg-muted/55 px-3 py-2 text-sm text-muted-foreground">
                  {profileMessage}
                </p>
              ) : null}
            </div>

            <SheetFooter className="border-t border-border/60 px-5 py-4">
              <Button variant="outline" onClick={() => setProfileOpen(false)} disabled={profileSaving}>
                Cerrar
              </Button>
              <Button onClick={handleProfileSave} disabled={profileSaving}>
                {profileSaving ? 'Guardando...' : 'Guardar nombre'}
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>

        <main
          ref={workspaceRef}
          onScroll={handleWorkspaceScroll}
          className="app-workspace min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
        >
          {permissionsError ? (
            <div
              role="alert"
              className="mx-auto mt-4 flex max-w-7xl flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <p>
                  {permissions
                    ? 'No se pudieron actualizar los permisos. Se conserva la validación disponible.'
                    : 'No se pudieron cargar los permisos. Las acciones restringidas estarán deshabilitadas hasta reintentarlo.'}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => void refreshPermissions()}>
                Reintentar permisos
              </Button>
            </div>
          ) : null}
          <div key={location.pathname} className="app-route-content">
            <React.Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Cargando…</div>}>
              <Outlet />
            </React.Suspense>
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
