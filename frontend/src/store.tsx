import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, type Alert, type Signal, type SignalStats, type Ticker } from './api'
import { deriveStats, fmtPrice, OUTCOME_FA } from './lib/format'

export type ToastKind = 'signal' | 'alert' | 'info' | 'success' | 'error'
export type Toast = { id: number; kind: ToastKind; title: string; body?: string; symbol?: string; tf?: string }

type LiveCtx = {
  tickers: Record<string, Ticker>
  status: 'connecting' | 'live' | 'offline'
  signals: Signal[]
  stats: SignalStats
  newSignalId: string | null
  alerts: Alert[]
  toasts: Toast[]
  sound: boolean
  toggleSound: () => void
  dismissToast: (id: number) => void
  watchlist: string[]
  toggleWatch: (s: string) => void
  addAlert: (symbol: string, direction: 'above' | 'below', price: number, note: string) => Promise<void>
  removeAlert: (id: string) => Promise<void>
  clearTriggeredAlerts: () => Promise<void>
}

const Ctx = createContext<LiveCtx | null>(null)

const DEFAULT_WATCH = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE']

function loadWatch(): string[] {
  try {
    const raw = localStorage.getItem('buffy_watchlist')
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr) && arr.length) return arr
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_WATCH
}

export function LiveProvider({ children }: { children: ReactNode }) {
  const [tickers, setTickers] = useState<Record<string, Ticker>>({})
  const [status, setStatus] = useState<'connecting' | 'live' | 'offline'>('connecting')
  const [signals, setSignals] = useState<Signal[]>([])
  const [newSignalId, setNewSignalId] = useState<string | null>(null)
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const [sound, setSound] = useState<boolean>(() => localStorage.getItem('buffy_sound') !== 'off')
  const [watchlist, setWatchlist] = useState<string[]>(loadWatch)

  const soundRef = useRef(sound)
  soundRef.current = sound
  const audioRef = useRef<AudioContext | null>(null)
  const audioReadyRef = useRef(false)

  // Browsers only allow audio after the first user gesture.
  useEffect(() => {
    const wake = () => {
      audioReadyRef.current = true
      try {
        if (audioRef.current && audioRef.current.state === 'suspended') void audioRef.current.resume()
      } catch {
        /* ignore */
      }
    }
    window.addEventListener('pointerdown', wake)
    window.addEventListener('keydown', wake)
    return () => {
      window.removeEventListener('pointerdown', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [])

  const beep = useCallback((kind: 'signal' | 'alert') => {
    if (!soundRef.current || !audioReadyRef.current) return
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!audioRef.current) audioRef.current = new AC()
      const ac = audioRef.current
      if (ac.state === 'suspended') void ac.resume()
      const osc = ac.createOscillator()
      const gain = ac.createGain()
      osc.connect(gain)
      gain.connect(ac.destination)
      const now = ac.currentTime
      const f1 = kind === 'signal' ? 880 : 620
      osc.type = 'sine'
      osc.frequency.setValueAtTime(f1, now)
      osc.frequency.setValueAtTime(f1 * 1.335, now + 0.13)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42)
      osc.start(now)
      osc.stop(now + 0.45)
    } catch {
      /* autoplay blocked until first interaction */
    }
  }, [])

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const pushToast = useCallback((t: Omit<Toast, 'id'>, ttl = 6500) => {
    const id = Date.now() + Math.random()
    setToasts((prev) => [{ ...t, id }, ...prev].slice(0, 5))
    window.setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), ttl)
  }, [])

  const refreshAlerts = useCallback(() => {
    api<{ items: Alert[] }>('/api/alerts')
      .then((d) => setAlerts(d.items))
      .catch(() => undefined)
  }, [])

  const refreshSignals = useCallback(() => {
    api<{ items: Signal[]; stats: SignalStats }>('/api/signals?limit=300')
      .then((d) => setSignals(d.items))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    refreshSignals()
    refreshAlerts()
    let ws: WebSocket | null = null
    let stopped = false
    let attempt = 0
    let pingTimer = 0
    let retryTimer = 0

    const connect = () => {
      if (stopped) return
      setStatus('connecting')
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      try {
        ws = new WebSocket(`${proto}://${location.host}/ws`)
      } catch {
        setStatus('offline')
        return
      }
      ws.onopen = () => {
        attempt = 0
        setStatus('live')
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === 1) ws.send('ping')
        }, 20000)
      }
      ws.onclose = () => {
        window.clearInterval(pingTimer)
        if (stopped) return
        setStatus('offline')
        attempt = Math.min(attempt + 1, 6)
        retryTimer = window.setTimeout(connect, Math.min(8000, 600 * attempt * attempt))
      }
      ws.onerror = () => {
        try {
          ws?.close()
        } catch {
          /* ignore */
        }
      }
      ws.onmessage = (ev) => {
        let msg: { type: string; [k: string]: unknown }
        try {
          msg = JSON.parse(ev.data as string)
        } catch {
          return
        }
        if (msg.type === 'tickers') {
          const rows = msg.d as [string, number, number, number, number, number][]
          const next: Record<string, Ticker> = {}
          for (const r of rows) next[r[0]] = { s: r[0], p: r[1], chg: r[2], vol: r[3], hi: r[4], lo: r[5] }
          setTickers(next)
        } else if (msg.type === 'signal_new') {
          const s = msg.data as Signal
          setSignals((prev) => (prev.some((x) => x.id === s.id) ? prev : [s, ...prev].slice(0, 300)))
          setNewSignalId(s.id)
          pushToast({
            kind: 'signal',
            title: `سیگنال جدید ${s.side === 'LONG' ? 'خرید' : 'فروش'} · ${s.symbol}`,
            body: `${s.tf} · اعتماد ${s.confidence}٪ · ورود ${fmtPrice(s.entry)} · حد ضرر ${fmtPrice(s.sl)}`,
            symbol: s.symbol,
            tf: s.tf,
          })
          beep('signal')
        } else if (msg.type === 'signal_update') {
          const s = msg.data as Signal
          setSignals((prev) => {
            const old = prev.find((x) => x.id === s.id)
            if (old) {
              if (s.outcome && s.outcome !== old.outcome) {
                const win = ['TP1', 'TP2', 'TP3'].includes(s.outcome)
                pushToast({
                  kind: s.outcome === 'SL' ? 'error' : 'success',
                  title: `${s.symbol} · ${s.side} به ${OUTCOME_FA[s.outcome] || s.outcome} رسید`,
                  body: s.outcome === 'SL' ? 'حد ضرر فعال شد؛ مدیریت ریسک را رعایت کنید.' : `نتیجه: ${s.final_r !== null ? `${s.final_r}R` : '—'} (${s.pnl_pct !== null ? `${s.pnl_pct}%` : '—'})`,
                  symbol: s.symbol,
                  tf: s.tf,
                })
                beep(s.outcome === 'SL' ? 'alert' : 'signal')
              } else if (s.stage > old.stage && s.stage > 0 && s.status === 'ACTIVE') {
                pushToast({
                  kind: 'signal',
                  title: `${s.symbol} · لمس TP${s.stage}`,
                  body: `سیگنال ${s.side} تایم‌فریم ${s.tf} به هدف ${s.stage} رسید؛ می‌توانید حد ضرر را جابه‌جا کنید.`,
                  symbol: s.symbol,
                  tf: s.tf,
                })
                beep('signal')
              }
              return prev.map((x) => (x.id === s.id ? s : x))
            }
            return [s, ...prev]
          })
        } else if (msg.type === 'alert') {
          const a = msg.data as Alert
          setAlerts((prev) => (prev.some((x) => x.id === a.id) ? prev.map((x) => (x.id === a.id ? a : x)) : [a, ...prev]))
          pushToast({
            kind: 'alert',
            title: `هشدار قیمت فعال شد · ${a.symbol}`,
            body: `${a.direction === 'above' ? 'بالای' : 'زیر'} ${fmtPrice(a.price)} ${a.note ? `· ${a.note}` : ''}`,
            symbol: a.symbol,
          })
          beep('alert')
        } else if (msg.type === 'alert_new') {
          const a = msg.data as Alert
          setAlerts((prev) => (prev.some((x) => x.id === a.id) ? prev : [a, ...prev]))
        }
      }
    }

    connect()
    return () => {
      stopped = true
      window.clearInterval(pingTimer)
      window.clearTimeout(retryTimer)
      try {
        ws?.close()
      } catch {
        /* ignore */
      }
    }
  }, [beep, pushToast, refreshAlerts, refreshSignals])

  const toggleSound = useCallback(() => {
    audioReadyRef.current = true
    setSound((prev) => {
      const next = !prev
      localStorage.setItem('buffy_sound', next ? 'on' : 'off')
      if (next) {
        try {
          const AC = window.AudioContext
          if (!audioRef.current) audioRef.current = new AC()
          void audioRef.current.resume()
        } catch {
          /* ignore */
        }
      }
      return next
    })
  }, [])

  const toggleWatch = useCallback((sym: string) => {
    setWatchlist((prev) => {
      const next = prev.includes(sym) ? prev.filter((x) => x !== sym) : [sym, ...prev]
      try {
        localStorage.setItem('buffy_watchlist', JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const addAlert = useCallback(async (symbol: string, direction: 'above' | 'below', price: number, note: string) => {
    const item = await api<Alert>('/api/alerts', { method: 'POST', body: JSON.stringify({ symbol, direction, price, note }) })
    setAlerts((prev) => (prev.some((x) => x.id === item.id) ? prev : [item, ...prev]))
  }, [])

  const removeAlert = useCallback(async (id: string) => {
    await api(`/api/alerts/${id}`, { method: 'DELETE' })
    setAlerts((prev) => prev.filter((a) => a.id !== id))
  }, [])

  const clearTriggeredAlerts = useCallback(async () => {
    await api('/api/alerts/clear', { method: 'POST' })
    setAlerts((prev) => prev.filter((a) => a.active))
  }, [])

  const stats = useMemo(() => deriveStats(signals), [signals])

  const value = useMemo<LiveCtx>(
    () => ({
      tickers, status, signals, stats, newSignalId, alerts, toasts, sound, toggleSound, dismissToast,
      watchlist, toggleWatch, addAlert, removeAlert, clearTriggeredAlerts,
    }),
    [tickers, status, signals, stats, newSignalId, alerts, toasts, sound, toggleSound, dismissToast, watchlist, toggleWatch, addAlert, removeAlert, clearTriggeredAlerts],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useLive(): LiveCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useLive must be used inside LiveProvider')
  return ctx
}
