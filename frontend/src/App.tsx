import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

type Source = {
  id: string
  label: string
}

type Output = {
  id: string
  label: string
  sourceId?: string
}

type SwitcherBookmark = {
  host: string
  name: string
}

type RoutingPreset = {
  id: string
  name: string
  routes: Record<string, string>
}

const bookmarksStorageKey = 'bm-audio-matrix.switchers'

function readStored<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? JSON.parse(value) as T : fallback
  } catch {
    return fallback
  }
}

function createPresetId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `preset-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function outputGroupName(label: string) {
  const madi = label.match(/^MADI\s+(\d+)/i)
  if (madi) return `MADI ${madi[1]}`

  const aux = label.match(/^AUX\s?(\d+)/i)
  if (aux) return `AUX ${aux[1]}`

  return label.replace(/\s+\d+(?:\s+\d+\/\d+|\/\d+)?$/, '') || label
}

function parsePresetFile(text: string): Omit<RoutingPreset, 'id'> {
  const data = JSON.parse(text.replace(/^\uFEFF/, ''))
  if (!data || data.version !== 1 || typeof data.name !== 'string' || !data.name.trim()
    || !data.routes || typeof data.routes !== 'object' || Array.isArray(data.routes)
    || !Object.entries(data.routes).every(([output, source]) =>
      /^\d+$/.test(output) && typeof source === 'string' && /^\d*$/.test(source))) {
    throw new Error('Invalid preset file')
  }
  return { name: data.name.trim(), routes: data.routes }
}

function downloadPreset(preset: RoutingPreset) {
  const { name, routes } = preset
  const file = new Blob([JSON.stringify({ version: 1, name, routes }, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  const safeName = name.replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 100).trim()
  link.href = url
  link.download = 'preset-' + (safeName || 'routing') + '.json'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function sourceGroupName(label: string) {
  if (/^Input\s+\d+/i.test(label)) return 'SDI INPUTS'
  if (/^MADI\s+/i.test(label)) return 'MADI'
  if (/^Media Player/i.test(label)) return 'MEDIA PLAYERS'
  if (/Talkback/i.test(label)) return 'TALKBACK'
  if (/^(Program|Aux)/i.test(label)) return 'MIXES'
  if (/^(Microphone|TRS)/i.test(label)) return 'ANALOG'
  return 'SYSTEM'
}

function App() {
  const [routes, setRoutes] = useState<Record<string, string>>({})
  const [connected, setConnected] = useState(false)
  const [sourcesList, setSourcesList] = useState<Source[]>([])
  const [outputs, setOutputs] = useState<Output[]>([])
  const [atemHost, setAtemHost] = useState('')
  const [switcherName, setSwitcherName] = useState('')
  const [deviceName, setDeviceName] = useState('Demo matrix')
  const [connectedHost, setConnectedHost] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [bookmarks, setBookmarks] = useState<SwitcherBookmark[]>(() => readStored(bookmarksStorageKey, []))
  const [presets, setPresets] = useState<Record<string, RoutingPreset[]>>({})
  const [presetName, setPresetName] = useState('')
  const [presetBusy, setPresetBusy] = useState(false)
  const presetFileInput = useRef<HTMLInputElement>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authenticated, setAuthenticated] = useState(false)
  const [loginUsername, setLoginUsername] = useState('admin')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [pendingRoute, setPendingRoute] = useState<string | null>(null)
  const [applyingPresetId, setApplyingPresetId] = useState<string | null>(null)
    const [routingError, setRoutingError] = useState('')
    const [presetError, setPresetError] = useState('')
    const [presetStatus, setPresetStatus] = useState('')
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const [collapsedSourceGroups, setCollapsedSourceGroups] = useState<Set<string>>(new Set())

  const outputGroups = useMemo(() => {
    const grouped = new Map<string, Output[]>()
    outputs.forEach((output) => {
      const name = outputGroupName(output.label)
      grouped.set(name, [...(grouped.get(name) ?? []), output])
    })
    return [...grouped.entries()].map(([name, groupOutputs]) => ({ name, outputs: groupOutputs }))
  }, [outputs])

  const sourceGroups = useMemo(() => {
    const grouped = new Map<string, Source[]>()
    sourcesList.forEach((source) => {
      const name = sourceGroupName(source.label)
      grouped.set(name, [...(grouped.get(name) ?? []), source])
    })
    return [...grouped.entries()].map(([name, groupSources]) => ({ name, sources: groupSources }))
  }, [sourcesList])

  const sourceSlots = useMemo(() => sourceGroups.flatMap((group) => (
    collapsedSourceGroups.has(group.name)
      ? [{ id: `collapsed-${group.name}`, label: group.name, collapsed: true }]
      : group.sources.map((source) => ({ ...source, collapsed: false }))
  )), [collapsedSourceGroups, sourceGroups])

  const applyCapabilities = (capabilities: {
    connected: boolean
    host?: string
    model: string
    sources: Source[]
    outputs: Output[]
  }) => {
    setConnected(capabilities.connected)
    if (!capabilities.connected) setConnectedHost(null)
    if (capabilities.connected && capabilities.host) {
      setConnectedHost(capabilities.host)
      const bookmark = bookmarks.find((item) => item.host === capabilities.host)
      if (bookmark) setSwitcherName(bookmark.name)
    }
    setDeviceName(capabilities.model)
    setSourcesList(capabilities.sources)
    setOutputs(capabilities.outputs)
    setRoutes(Object.fromEntries(capabilities.outputs.map((output) => [output.id, output.sourceId ?? ''])))
    setCollapsedGroups(new Set())
    setCollapsedSourceGroups(new Set())
  }

  const loadCapabilities = async () => {
    const response = await fetch('/api/capabilities', { credentials: 'include' })
    if (response.ok) applyCapabilities(await response.json())
  }

  useEffect(() => {
    fetch('/api/auth/status', { credentials: 'include' })
      .then((response) => response.json())
      .then(async (status) => {
        setAuthenticated(Boolean(status.authenticated))
        if (status.authenticated) await loadCapabilities()
      })
      .catch(() => setAuthenticated(false))
      .finally(() => setAuthLoading(false))
  }, [])

  useEffect(() => {
    localStorage.setItem(bookmarksStorageKey, JSON.stringify(bookmarks))
  }, [bookmarks])

  useEffect(() => {
    if (!authenticated || !connectedHost) return
    fetch(`/api/presets?host=${encodeURIComponent(connectedHost)}`, { credentials: 'include' })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((savedPresets: RoutingPreset[]) => {
        setPresets((current) => ({ ...current, [connectedHost]: savedPresets }))
      })
      .catch(() => setPresetError('Cannot load presets from the server'))
  }, [authenticated, connectedHost])

  const connect = async (host = atemHost) => {
    if (!host.trim()) return
    const normalizedHost = host.trim()
    const knownBookmark = bookmarks.find((bookmark) => bookmark.host === normalizedHost)

    const response = await fetch('/api/connect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ host: normalizedHost }),
    })
    if (!response.ok) return
    applyCapabilities(await response.json())
    setAtemHost(normalizedHost)
    setConnectedHost(normalizedHost)
    const nameToSave = knownBookmark?.name || switcherName.trim()
    if (nameToSave) {
      setSwitcherName(nameToSave)
      setBookmarks((current) => [
        ...current.filter((bookmark) => bookmark.host !== normalizedHost),
        { host: normalizedHost, name: nameToSave },
      ])
    }
  }

  const saveBookmark = () => {
    const host = atemHost.trim()
    if (!host) return
    setBookmarks((current) => [
      ...current.filter((bookmark) => bookmark.host !== host),
      { host, name: switcherName.trim() || host },
    ])
  }

  const removeBookmark = (host: string) => {
    setBookmarks((current) => current.filter((bookmark) => bookmark.host !== host))
  }

  const saveConnectedName = () => {
    if (!connectedHost) return
    const name = switcherName.trim() || 'Unnamed switcher'
    setSwitcherName(name)
    setBookmarks((current) => [
      ...current.filter((bookmark) => bookmark.host !== connectedHost),
      { host: connectedHost, name },
    ])
  }

  const disconnect = async () => {
    await fetch('/api/disconnect', { method: 'POST', credentials: 'include' })
    setConnected(false)
    setConnectedHost(null)
    setSwitcherName('')
  }

  const savePreset = async (file?: File) => {
    if (presetBusy) return
      setPresetError('')
    setPresetStatus('')
    if (!connectedHost) {
      setPresetError('No active switcher')
      return
    }
    if (!file && !presetName.trim()) {
      setPresetError('Enter a preset name')
      return
    }
    setPresetBusy(true)
    try {
      let data = { name: presetName.trim(), routes }
      if (file) {
        try {
          if (file.size > 1024 * 1024) {
            setPresetError('Preset file is too large (maximum 1 MB)')
            return
          }
          data = parsePresetFile(await file.text())
        } catch {
          setPresetError('Cannot read this file as a BM Audio Matrix preset')
          return
        }
      }
      const preset: RoutingPreset = { id: createPresetId(), ...data }
      const response = await fetch('/api/presets', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ host: connectedHost, preset }),
      })
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        setPresetError(error.error ?? 'Cannot save preset')
        return
      }
        const savedPresets = await response.json() as RoutingPreset[]
        setPresets((current) => ({ ...current, [connectedHost]: savedPresets }))
        if (!file) setPresetName('')
        setPresetStatus(file ? 'Preset imported' : 'Preset saved')
    } catch {
      setPresetError('Cannot reach the preset service')
    } finally {
      setPresetBusy(false)
    }
  }

  const deletePreset = async (presetId: string) => {
    if (!connectedHost) return
    const response = await fetch(`/api/presets/${encodeURIComponent(presetId)}?host=${encodeURIComponent(connectedHost)}`, {
      method: 'DELETE',
      credentials: 'include',
    })
    if (!response.ok) return
    const savedPresets = await response.json() as RoutingPreset[]
    setPresets((current) => ({ ...current, [connectedHost]: savedPresets }))
  }

  const activeBookmark = bookmarks.find((bookmark) => bookmark.host === connectedHost)
  const activePresets = connectedHost ? presets[connectedHost] ?? [] : []
  const activeSwitcherName = activeBookmark?.name || switcherName.trim() || 'Unnamed switcher'

  const login = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoginError('')
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      })
      if (!response.ok) {
        setLoginError('Invalid username or password')
        return
      }
      setAuthenticated(true)
      setLoginPassword('')
      await loadCapabilities()
    } catch {
      setLoginError('Cannot reach the authentication server on port 3001')
    }
  }

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
    setAuthenticated(false)
    setConnected(false)
    setConnectedHost(null)
  }

  const routeAudio = async (outputId: string, sourceId: string) => {
    const routeKey = `${outputId}:${sourceId}`
    setPendingRoute(routeKey)
    setRoutingError('')
    try {
      const response = await fetch('/api/routes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ outputId, sourceId }),
      })
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        setRoutingError(error.error ?? 'Routing command was rejected')
        return
      }
      const route = await response.json()
      setRoutes((current) => ({ ...current, [route.outputId]: route.sourceId }))
    } finally {
      setPendingRoute(null)
    }
  }

  const applyPreset = async (preset: RoutingPreset) => {
    if (pendingRoute || applyingPresetId) return
    setApplyingPresetId(preset.id)
    setRoutingError('')
    try {
      const response = await fetch('/api/routes/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ routes: preset.routes }),
      })
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        setRoutingError(error.error ?? 'Preset application failed')
        return
      }
      const result = await response.json()
      setRoutes((current) => ({ ...current, ...result.routes }))
    } finally {
      setApplyingPresetId(null)
    }
  }

  const toggleGroup = (groupName: string) => {
    setCollapsedGroups((current) => {
      const next = new Set(current)
      if (next.has(groupName)) next.delete(groupName)
      else next.add(groupName)
      return next
    })
  }

  const collapseAllGroups = () => setCollapsedGroups(new Set(outputGroups.map((group) => group.name)))

  const toggleSourceGroup = (groupName: string) => {
    setCollapsedSourceGroups((current) => {
      const next = new Set(current)
      if (next.has(groupName)) next.delete(groupName)
      else next.add(groupName)
      return next
    })
  }

  const collapseAll = () => {
    collapseAllGroups()
    setCollapsedSourceGroups(new Set(sourceGroups.map((group) => group.name)))
  }

  const expandAll = () => {
    setCollapsedGroups(new Set())
    setCollapsedSourceGroups(new Set())
  }

  if (authLoading) return <main className="auth-screen">Loading secure session…</main>

  if (!authenticated) {
    return (
      <main className="auth-screen">
        <form className="login-card" onSubmit={login}>
          <span className="brand-mark">BM</span>
          <p className="eyebrow">Protected control interface</p>
          <h1>Sign in</h1>
          <input autoComplete="username" onChange={(event) => setLoginUsername(event.target.value)} placeholder="Username" value={loginUsername} />
          <input autoComplete="current-password" onChange={(event) => setLoginPassword(event.target.value)} placeholder="Password" type="password" value={loginPassword} />
          {loginError && <p className="login-error">{loginError}</p>}
          <button type="submit">Sign in</button>
        </form>
      </main>
    )
  }

  return (
    <main className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : 'closed'}`}>
        <button
          aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          className="sidebar-toggle"
          onClick={() => setSidebarOpen((open) => !open)}
          type="button"
        >
          {sidebarOpen ? '‹' : '›'}
        </button>
        {sidebarOpen && (
          <div className="sidebar-content">
            <div className="sidebar-brand">
              <span className="brand-mark">BM</span>
              <div><p className="eyebrow">Audio router</p><strong>ATEM Matrix</strong></div>
            </div>

            {!connected ? (
              <>
                <section className="sidebar-section">
                  <p className="sidebar-title">ADD SWITCHER</p>
                  <input className="sidebar-input" onChange={(event) => setSwitcherName(event.target.value)} placeholder="Custom name" value={switcherName} />
                  <input className="sidebar-input" onChange={(event) => setAtemHost(event.target.value)} placeholder="IP address" value={atemHost} />
                  <div className="sidebar-actions">
                    <button className="sidebar-button secondary" onClick={saveBookmark} type="button">Save</button>
                    <button className="sidebar-button primary" onClick={() => connect()} type="button">Connect</button>
                  </div>
                </section>
                <section className="sidebar-section bookmarks">
                  <p className="sidebar-title">SAVED SWITCHERS</p>
                  {bookmarks.length === 0 ? <p className="sidebar-empty">No saved switchers.</p> : bookmarks.map((bookmark) => (
                    <div className="bookmark" key={bookmark.host}>
                      <button onClick={() => { setSwitcherName(bookmark.name); connect(bookmark.host) }} type="button">
                        <strong>{bookmark.name}</strong><span>{bookmark.host}</span>
                      </button>
                      <button aria-label={`Remove ${bookmark.name}`} className="remove-button" onClick={() => removeBookmark(bookmark.host)} type="button">×</button>
                    </div>
                  ))}
                </section>
              </>
            ) : (
              <>
                <section className="sidebar-section switcher-details">
                  <p className="sidebar-title">CONNECTED SWITCHER</p>
                  <strong>{activeSwitcherName}</strong>
                  <div className="rename-switcher">
                    <input className="sidebar-input" onChange={(event) => setSwitcherName(event.target.value)} placeholder="Custom name" value={switcherName} />
                    <button className="sidebar-button secondary" onClick={saveConnectedName} type="button">Save name</button>
                  </div>
                  <dl>
                    <div><dt>Device</dt><dd>{deviceName}</dd></div>
                    <div><dt>Address</dt><dd>{connectedHost}</dd></div>
                  </dl>
                  <div className="connected-actions">
                    <button className="sidebar-button disconnect" onClick={disconnect} type="button">Disconnect</button>
                    {activeBookmark && <button className="sidebar-button secondary" onClick={() => removeBookmark(activeBookmark.host)} type="button">Remove bookmark</button>}
                  </div>
                </section>
                <section className="sidebar-section presets">
                  <p className="sidebar-title">ROUTING PRESETS</p>
                  <div className="preset-save">
                    <input className="sidebar-input" onChange={(event) => setPresetName(event.target.value)} placeholder="Preset name" value={presetName} />
                    <button className="sidebar-button primary" disabled={presetBusy} onClick={() => void savePreset()} type="button">Save</button>
                  </div>
                  <input
                    accept=".json,application/json"
                    hidden
                    ref={presetFileInput}
                    type="file"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0]
                      event.currentTarget.value = ''
                      if (file) void savePreset(file)
                    }}
                  />
                  <button className="sidebar-button secondary preset-import" disabled={presetBusy} onClick={() => presetFileInput.current?.click()} type="button">Import JSON</button>
                  {activePresets.length === 0 ? <p className="sidebar-empty">No saved presets.</p> : activePresets.map((preset) => (
                    <div className="preset-row" key={preset.id}>
                      <button className="preset-item" disabled={Boolean(applyingPresetId)} onClick={() => applyPreset(preset)} type="button">
                        {applyingPresetId === preset.id ? 'Applying…' : preset.name}
                      </button>
                      <button aria-label={`Export preset ${preset.name}`} className="preset-export" onClick={() => downloadPreset(preset)} type="button">Export</button>
                      <button aria-label={`Delete preset ${preset.name}`} className="remove-button" disabled={presetBusy} onClick={() => deletePreset(preset.id)} type="button">×</button>
                    </div>
                  ))}
                    {routingError && <p className="routing-error">{routingError}</p>}
                    {presetError && <p className="routing-error">{presetError}</p>}
                    {presetStatus && <p className="preset-status">{presetStatus}</p>}
                </section>
              </>
            )}
          </div>
        )}
      </aside>

      <div className="main-panel">
        <header className="topbar">
          <div className="brand">
            <div>
              <p className="eyebrow">Crosspoint routing</p>
              <h1>Audio Matrix</h1>
            </div>
          </div>
          <div className="connection">
            <span className={`status-dot ${connected ? 'online' : ''}`} />
            <span>{connected ? activeSwitcherName : 'ATEM not connected'}</span>
            <button className="logout-button" onClick={logout} type="button">Sign out</button>
          </div>
        </header>

      <section className="workspace">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">Crosspoint routing</p>
            <h2>Audio routes</h2>
          </div>
          <p className="hint">Select a source in the row of the output you want to route.</p>
        </div>

        {connected ? <div className="matrix-card">
          <div className="matrix-scroll">
            <div className="matrix" style={{ '--source-count': sourceSlots.length } as React.CSSProperties}>
              <div className="corner-cell">
                <div className="group-controls" aria-label="Group controls">
                  <button aria-label="Collapse all groups" onClick={collapseAll} type="button">-</button>
                  <button aria-label="Expand all groups" onClick={expandAll} type="button">+</button>
                </div>
                <span>OUTPUTS</span>
                <span>SOURCES</span>
              </div>
              {sourceGroups.map((group) => {
                const collapsed = collapsedSourceGroups.has(group.name)
                const columnCount = collapsed ? 1 : group.sources.length
                return (
                  <div
                    className={`source-group-heading ${collapsed ? 'collapsed' : ''}`}
                    key={group.name}
                    style={{ '--group-columns': columnCount } as React.CSSProperties}
                  >
                    <button
                      aria-expanded={!collapsed}
                      aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${group.name}`}
                      onClick={() => toggleSourceGroup(group.name)}
                      type="button"
                    >
                      {collapsed ? '+' : '-'}
                    </button>
                    <strong>{group.name}</strong>
                    {!collapsed && <span>{group.sources.length}</span>}
                  </div>
                )
              })}
              {sourceGroups.flatMap((group) => (
                collapsedSourceGroups.has(group.name) ? [] : group.sources
              )).map((source) => (
                <div className="source-header" key={source.id}>
                  <strong>{source.label}</strong>
                </div>
              ))}

              {outputGroups.map((group) => {
                const collapsed = collapsedGroups.has(group.name)
                return (
                  <div className="output-group" key={group.name}>
                    <div className="group-heading">
                      <button
                        aria-expanded={!collapsed}
                        aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${group.name}`}
                        onClick={() => toggleGroup(group.name)}
                        type="button"
                      >
                        {collapsed ? '+' : '-'}
                      </button>
                      <strong>{group.name}</strong>
                      <span>{group.outputs.length}</span>
                    </div>
                    {!collapsed && group.outputs.map((output) => (
                      <div className="output-row" key={output.id}>
                        <div className="output-label">
                          <strong>{output.label}</strong>
                        </div>
                        {sourceSlots.map((source) => {
                          if (source.collapsed) {
                            return <span aria-hidden="true" className="collapsed-source" key={source.id} />
                          }
                          const active = routes[output.id] === source.id
                          const pending = pendingRoute === `${output.id}:${source.id}`
                          return (
                            <button
                              aria-label={`Route ${source.label} to ${output.label}`}
                              className={`crosspoint ${active ? 'active' : ''} ${pending ? 'pending' : ''}`}
                              disabled={pendingRoute !== null}
                              key={source.id}
                              onClick={() => routeAudio(output.id, source.id)}
                              type="button"
                            />
                          )
                        })}
                      </div>
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        </div> : <div className="empty-matrix">
          <span className="status-dot" />
          <strong>No ATEM connected</strong>
          <p>Add a switcher or choose one of your saved switchers in the sidebar.</p>
        </div>}
      </section>

      <footer>
        <span>Local control interface</span>
        <span>Preset storage: <strong>Server</strong> · v1.0.2</span>
      </footer>
      </div>
    </main>
  )
}

export default App
