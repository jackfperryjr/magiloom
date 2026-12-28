import { useState, useEffect, useRef, useCallback } from 'react'
import { Tooltip } from './Tooltip'
import { CodeEditor } from './CodeEditor'
import { PopoutButton } from './PopoutButton'
import { useScriptPopout } from './ScriptPopouts'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useFlash } from '../../hooks/useFlash'
import { isSyncedPath } from '../../lib/profileSyncWorkflow'
import { onActivateKey } from '../../lib/a11y'

// Editor for a user's Lich profiles (<Char>-setup.yaml) and custom scripts (.lic),
// embedded in Settings → Lich. Backed by the path-jailed dr.lich.* file API — on
// the web client these live in the user's server-side Lich home; on desktop, the
// local Lich install's scripts/.

interface LichFileEntry {
  dir: 'profiles' | 'custom'
  name: string
  size: number
  mtime: number
}

const GROUPS: { dir: 'profiles' | 'custom'; label: string; ext: RegExp; suffix: string; hint: string }[] = [
  { dir: 'profiles', label: 'Character setups', ext: /\.ya?ml$/i, suffix: '.yaml', hint: 'Charname-setup.yaml' },
  { dir: 'custom', label: 'Custom scripts', ext: /\.lic$/i, suffix: '.lic', hint: 'script.lic' },
]

export function LichFilesEditor({ charName }: { charName?: string }) {
  const [files, setFiles] = useState<LichFileEntry[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [saved, setSaved] = useState('') // what's on disk, for handing a file to a pop-out
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [status, flash] = useFlash('', 2500)
  const [newFor, setNewFor] = useState<'profiles' | 'custom' | null>(null)
  const [newName, setNewName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const uploadDir = useRef<'profiles' | 'custom'>('custom')
  const pop = useScriptPopout('lich')
  const isMobile = useIsMobile()
  const out = selected !== null && pop.isOut(selected)

  const refresh = useCallback(async () => {
    try {
      setFiles(await window.dr.lich.listFiles())
    } catch (e) {
      setError(String(e))
    }
  }, [])
  useEffect(() => {
    void refresh() // eslint-disable-line react-hooks/set-state-in-effect -- loads on mount; refresh sets state only after its await
  }, [refresh])

  const open = async (rel: string) => {
    try {
      const res = await window.dr.lich.readFile(rel)
      setSelected(rel)
      setContent(res.content)
      setSaved(res.content)
      setDirty(false)
      setError('')
    } catch (e) {
      setError(String(e))
    }
  }

  // GitHub sync (web only): files the repo owns are read-only here. A push landing
  // (from the repo's workflow) refreshes the list and any clean open file.
  const [managed, setManaged] = useState<string[]>([])
  const selectedRef = useRef<{ rel: string | null; dirty: boolean }>({ rel: null, dirty: false })
  useEffect(() => {
    selectedRef.current = { rel: selected, dirty }
  }, [selected, dirty])
  useEffect(() => {
    const api = window.dr.profileSync
    if (!api) return
    void api
      .status()
      .then(s => setManaged(s.managed))
      .catch(() => {})
    return api.onChanged(s => {
      setManaged(s.managed)
      void refresh()
      const cur = selectedRef.current
      if (cur.rel && !cur.dirty) void open(cur.rel)
    })
  }, [refresh])
  const isSynced = (rel: string) => isSyncedPath(rel, managed)
  const locked = selected !== null && isSynced(selected)

  // Same hand-over as CmdFilesEditor: the pop-out owns the file while it's out.
  const popOut = () => {
    if (!selected) return
    pop.popOut(selected, content, dirty ? saved : content)
    setDirty(false)
  }
  const bringBack = () => {
    const entry = selected ? pop.bringBack(selected) : null
    if (entry) {
      setContent(entry.content)
      setSaved(entry.saved)
      setDirty(entry.content !== entry.saved)
    }
  }
  const wasOut = useRef(false)
  useEffect(() => {
    if (wasOut.current && !out && selected && !dirty) void open(selected)
    wasOut.current = out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires on the pop-out coming back only; `selected`/`dirty` are read as of that moment
  }, [out])

  const save = async () => {
    if (!selected) return
    try {
      await window.dr.lich.writeFile(selected, content)
      setSaved(content)
      setDirty(false)
      flash('Saved')
      void refresh()
    } catch (e) {
      setError(String(e))
    }
  }

  const remove = async (rel: string) => {
    try {
      await window.dr.lich.deleteFile(rel)
      setConfirmDelete(null)
      pop.drop(rel)
      if (selected === rel) {
        setSelected(null)
        setContent('')
        setDirty(false)
      }
      flash('Deleted')
      void refresh()
    } catch (e) {
      setError(String(e))
    }
  }

  const createNew = async () => {
    if (!newFor || !newName.trim()) return
    const g = GROUPS.find(x => x.dir === newFor)!
    let name = newName.trim()
    if (!g.ext.test(name)) name += g.suffix
    const rel = `${newFor}/${name}`
    try {
      await window.dr.lich.writeFile(rel, '')
      setNewFor(null)
      setNewName('')
      await refresh()
      void open(rel)
    } catch (e) {
      setError(String(e))
    }
  }

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const rel = `${uploadDir.current}/${file.name}`
      await window.dr.lich.writeFile(rel, await file.text())
      await refresh()
      void open(rel)
      flash('Uploaded ' + file.name)
    } catch (err) {
      setError(String(err))
    }
  }

  const renderGroup = (g: (typeof GROUPS)[number]) => {
    // A Lich home is shared across every character run from this bucket, so its
    // profiles/ holds ALL characters' <Char>-setup.yaml. Only surface the current
    // character's setup(s) here — seeing another character's setup while playing
    // Conradio is confusing (it's yours, but not relevant). Custom scripts are
    // character-agnostic, so they always show.
    const char = charName?.trim().toLowerCase()
    const items = files.filter(f => {
      if (f.dir !== g.dir) return false
      if (g.dir === 'profiles' && char) return f.name.toLowerCase().startsWith(char + '-')
      return true
    })
    return (
      <div className="lf-group" key={g.dir}>
        <div className="lf-group-head">
          <span>{g.label}</span>
          <span className="lf-group-actions">
            <Tooltip text="New file">
              <button
                className="lf-mini"
                onClick={() => {
                  setNewFor(g.dir)
                  setNewName('')
                }}
              >
                +
              </button>
            </Tooltip>
            <Tooltip text="Upload a file">
              <button
                className="lf-mini"
                onClick={() => {
                  uploadDir.current = g.dir
                  fileInputRef.current?.click()
                }}
              >
                ↑
              </button>
            </Tooltip>
          </span>
        </div>
        {newFor === g.dir && (
          <div className="lf-new">
            <input
              autoFocus
              className="lf-new-input"
              placeholder={g.hint}
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') void createNew()
                if (e.key === 'Escape') setNewFor(null)
              }}
            />
            <button className="lf-mini" aria-label="Create" data-tooltip="Create" onClick={() => void createNew()}>
              ✓
            </button>
            <button className="lf-mini" aria-label="Cancel" data-tooltip="Cancel" onClick={() => setNewFor(null)}>
              ×
            </button>
          </div>
        )}
        {items.length === 0 && newFor !== g.dir && <div className="lf-none">— none —</div>}
        {items.map(f => {
          const rel = `${f.dir}/${f.name}`
          return (
            <div key={rel} className={'lf-item' + (selected === rel ? ' active' : '')}>
              <span
                className="lf-item-name"
                role="button"
                tabIndex={0}
                onClick={() => void open(rel)}
                onKeyDown={onActivateKey(() => void open(rel))}
              >
                {f.name}
              </span>
              {isSynced(rel) ? (
                <Tooltip text="Synced from GitHub — edit it in your repo">
                  <span className="lf-synced-badge">GitHub</span>
                </Tooltip>
              ) : confirmDelete === rel ? (
                <span className="lf-confirm">
                  <button className="lf-mini lf-danger" onClick={() => void remove(rel)}>
                    Delete
                  </button>
                  <button className="lf-mini" aria-label="Keep it" data-tooltip="Keep it" onClick={() => setConfirmDelete(null)}>
                    ×
                  </button>
                </span>
              ) : (
                <Tooltip text="Delete">
                  <button className="lf-mini" onClick={() => setConfirmDelete(rel)}>
                    🗑
                  </button>
                </Tooltip>
              )}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="lf-embed">
      <div className="lf-embed-head">
        <span className="settings-label">Profiles &amp; custom scripts</span>
        {status && <span className="lf-status">{status}</span>}
      </div>
      <div className="lf-body lf-body-embed lf-body-code">
        <div className="lf-list">{GROUPS.map(renderGroup)}</div>
        <div className="lf-editor">
          {selected && out ? (
            <div className="lf-empty lf-popped">
              <span>
                <span className="lf-popped-name">{selected}</span> is open in its own window.
              </span>
              <button className="lf-mini" onClick={bringBack}>
                Bring it back here
              </button>
            </div>
          ) : selected ? (
            <>
              <div className="lf-editor-bar">
                <span className="lf-editor-name">
                  {selected}
                  {dirty ? ' •' : ''}
                </span>
                {locked ? (
                  <span className="lf-editor-actions lf-synced-note">Synced from GitHub · read-only</span>
                ) : (
                  <span className="lf-editor-actions">
                    {!isMobile && <PopoutButton className="lf-mini" label="Edit in its own window" onClick={popOut} />}
                    <button className="login-btn login-btn-compact" disabled={!dirty} onClick={() => void save()}>
                      Save
                    </button>
                  </span>
                )}
              </div>
              <CodeEditor
                path={selected}
                value={content}
                readOnly={locked}
                onChange={v => {
                  if (!locked) {
                    setContent(v)
                    setDirty(true)
                  }
                }}
                onSave={() => {
                  if (!locked) void save()
                }}
              />
            </>
          ) : (
            <div className="lf-empty">Select a file to edit, or use + / ↑ to create or upload one.</div>
          )}
        </div>
      </div>
      {error && <div className="lf-error">{error}</div>}
      <input ref={fileInputRef} type="file" accept=".yaml,.yml,.lic" hidden onChange={onUpload} />
    </div>
  )
}
