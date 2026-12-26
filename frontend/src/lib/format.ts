import type { Signal, SignalStats } from '../api'

export const TFS = ['1m', '5m', '15m', '1H', '4H', '1D', '1W']

export const TF_FA: Record<string, string> = {
  '1m': '۱ دقیقه', '5m': '۵ دقیقه', '15m': '۱۵ دقیقه', '1H': '۱ ساعت', '4H': '۴ ساعت', '1D': '۱ روز', '1W': '۱ هفته',
}

export const OUTCOME_FA: Record<string, string> = {
  TP1: 'هدف اول', TP2: 'هدف دوم', TP3: 'هدف سوم', SL: 'حد ضرر', EXPIRED: 'منقضی', REVERSED: 'معکوس‌شده',
}

export const ENDPOINT_FA: Record<string, string> = { TP1: 'TP1', TP2: 'TP2', TP3: 'TP3', SL: 'SL' }

export function fmtPrice(p: number | null | undefined, digits?: number): string {
  if (p === null || p === undefined || !isFinite(p)) return '—'
  const a = Math.abs(p)
  let d = digits
  if (d === undefined) {
    if (a >= 1000) d = 2
    else if (a >= 100) d = 2
    else if (a >= 1) d = 4
    else if (a >= 0.01) d = 5
    else if (a >= 0.0001) d = 6
    else d = 8
  }
  return p.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d })
}

export function fmtCompact(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !isFinite(n)) return '—'
  const a = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (a >= 1e12) return `${sign}$${(a / 1e12).toFixed(digits)}T`
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(digits)}B`
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(digits)}M`
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}K`
  return `${sign}$${a.toFixed(2)}`
}

export function fmtNumCompact(n: number | null | undefined): string {
  if (n === null || n === undefined || !isFinite(n)) return '—'
  const a = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (a >= 1e12) return `${sign}${(a / 1e12).toFixed(2)}T`
  if (a >= 1e9) return `${sign}${(a / 1e9).toFixed(2)}B`
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(1)}M`
  if (a >= 1e3) return `${sign}${(a / 1e3).toFixed(1)}K`
  return `${sign}${a.toFixed(1)}`
}

export function fmtPct(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !isFinite(n)) return '—'
  const sign = n > 0 ? '+' : ''
  return `${sign}${n.toFixed(digits)}%`
}

export function pctTone(n: number | null | undefined): string {
  if (n === null || n === undefined || !isFinite(n) || n === 0) return 'text-slate-400'
  return n > 0 ? 'text-emerald-400' : 'text-rose-400'
}

export function fmtFunding(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !isFinite(pct)) return '—'
  const sign = pct > 0 ? '+' : ''
  return `${sign}${pct.toFixed(4)}%`
}

export function fmtTime(ts: number | null | undefined): string {
  if (!ts) return '—'
  const d = new Date(ts)
  return d.toLocaleDateString('fa-IR', { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })
}

export function fmtClock(ts: number | null | undefined): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function timeAgo(ts: number | null | undefined): string {
  if (!ts) return '—'
  const diff = Math.max(0, Date.now() - ts)
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'همین حالا'
  if (m < 60) return `${m} دقیقه پیش`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} ساعت پیش`
  const d = Math.floor(h / 24)
  return `${d} روز پیش`
}

export function timeLeft(ts: number | null | undefined): string {
  if (!ts) return '—'
  const diff = ts - Date.now()
  if (diff <= 0) return 'پایان‌یافته'
  const m = Math.floor(diff / 60000)
  const h = Math.floor(m / 60)
  const d = Math.floor(h / 24)
  if (d >= 1) return `${d} روز و ${h % 24} ساعت`
  if (h >= 1) return `${h} ساعت و ${m % 60} دقیقه`
  return `${m} دقیقه`
}

export function coinHue(sym: string): number {
  let h = 0
  for (let i = 0; i < sym.length; i++) h = (h * 31 + sym.charCodeAt(i)) % 360
  return h
}

export function livePnl(s: Signal, price: number | undefined): { pct: number; r: number } | null {
  if (!price || !s.entry) return null
  const raw = ((price - s.entry) / s.entry) * 100 * (s.side === 'LONG' ? 1 : -1)
  return { pct: raw, r: s.riskPct > 0 ? raw / s.riskPct : 0 }
}

export function deriveStats(signals: Signal[]): SignalStats {
  const closed = signals.filter((s) => s.status === 'CLOSED')
  const wins = closed.filter((s) => ['TP1', 'TP2', 'TP3'].includes(s.outcome || ''))
  const losses = closed.filter((s) => s.outcome === 'SL')
  const active = signals.filter((s) => s.status === 'ACTIVE')
  const dayStart = Math.floor(Date.now() / 86400000) * 86400000
  const today = signals.filter((s) => s.created_at >= dayStart)
  const totalR = closed.reduce((acc, s) => acc + (s.final_r || 0), 0)
  const byTf: SignalStats['byTf'] = {}
  for (const s of signals) {
    const tf = s.tf || '?'
    if (!byTf[tf]) byTf[tf] = { total: 0, active: 0, wins: 0, losses: 0 }
    byTf[tf].total++
    if (s.status === 'ACTIVE') byTf[tf].active++
    else if (['TP1', 'TP2', 'TP3'].includes(s.outcome || '')) byTf[tf].wins++
    else if (s.outcome === 'SL') byTf[tf].losses++
  }
  const confs = signals.map((s) => s.confidence || 0)
  return {
    total: signals.length, active: active.length, closed: closed.length, wins: wins.length, losses: losses.length,
    winRate: wins.length + losses.length > 0 ? Math.round((wins.length / (wins.length + losses.length)) * 1000) / 10 : null,
    totalR: Math.round(totalR * 100) / 100, today: today.length,
    avgConfidence: confs.length ? Math.round((confs.reduce((a, b) => a + b, 0) / confs.length) * 10) / 10 : null,
    byTf,
  }
}
