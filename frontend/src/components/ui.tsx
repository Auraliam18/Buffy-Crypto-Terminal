import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, BellRing, Check, Info, TriangleAlert, X, Zap } from 'lucide-react'
import { coinHue, fmtPct } from '../lib/format'
import type { Toast } from '../store'

export function CoinBadge({ symbol, size = 'md' }: { symbol: string; size?: 'sm' | 'md' | 'lg' }) {
  const hue = coinHue(symbol)
  const cls = size === 'sm' ? 'w-6 h-6 text-[9px]' : size === 'lg' ? 'w-12 h-12 text-sm' : 'w-9 h-9 text-[11px]'
  return (
    <span
      className={`${cls} inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white shadow-inner ring-1 ring-white/15`}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 72% 46%), hsl(${(hue + 40) % 360} 72% 32%))` }}
    >
      {symbol.slice(0, 4)}
    </span>
  )
}

export function SideBadge({ side, className = '' }: { side: string; className?: string }) {
  if (side === 'LONG') {
    return (
      <span className={`chip border-emerald-400/30 bg-emerald-400/10 font-bold text-emerald-300 ${className}`}>
        <ArrowUpRight size={12} /> خرید (LONG)
      </span>
    )
  }
  if (side === 'SHORT') {
    return (
      <span className={`chip border-rose-400/30 bg-rose-400/10 font-bold text-rose-300 ${className}`}>
        <ArrowDownRight size={12} /> فروش (SHORT)
      </span>
    )
  }
  return <span className={`chip border-slate-500/30 bg-slate-500/10 font-bold text-slate-300 ${className}`}>خنثی</span>
}

export function BiasBadge({ bias, big = false }: { bias: string; big?: boolean }) {
  if (bias === 'LONG') {
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-400/10 font-extrabold text-emerald-300 ${big ? 'px-4 py-2 text-base' : 'px-2.5 py-1 text-xs'}`}>
        <ArrowUpRight size={big ? 18 : 13} /> سیگنال خرید
      </span>
    )
  }
  if (bias === 'SHORT') {
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-400/10 font-extrabold text-rose-300 ${big ? 'px-4 py-2 text-base' : 'px-2.5 py-1 text-xs'}`}>
        <ArrowDownRight size={big ? 18 : 13} /> سیگنال فروش
      </span>
    )
  }
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-500/35 bg-slate-500/10 font-extrabold text-slate-300 ${big ? 'px-4 py-2 text-base' : 'px-2.5 py-1 text-xs'}`}>
      بدون سیگنال · خنثی
    </span>
  )
}

export function PctPill({ value, digits = 2 }: { value: number | null | undefined; digits?: number }) {
  const v = value ?? 0
  const up = v > 0
  const down = v < 0
  const cls = up ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300' : down ? 'border-rose-400/25 bg-rose-400/10 text-rose-300' : 'border-slate-500/25 bg-slate-500/10 text-slate-300'
  return (
    <span className={`chip num font-semibold ${cls}`} dir="ltr">
      {up ? <ArrowUpRight size={11} /> : down ? <ArrowDownRight size={11} /> : null}
      {fmtPct(value, digits)}
    </span>
  )
}

export function ScoreBar({ score }: { score: number }) {
  const pos = Math.max(0, Math.min(100, (score + 100) / 2))
  return (
    <div dir="ltr" className="relative h-2.5 w-full rounded-full bg-gradient-to-r from-rose-500/70 via-slate-600/50 to-emerald-500/70">
      <div className="absolute inset-y-[-3px] left-1/2 w-px bg-white/30" />
      <div
        className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#0b1220] shadow-lg"
        style={{ left: `${pos}%` }}
      />
    </div>
  )
}

export function StatCard({ label, value, sub, icon, tone = 'default', className = '' }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: 'default' | 'up' | 'down' | 'cyan' | 'violet'; className?: string }) {
  const toneCls = tone === 'up' ? 'text-emerald-300' : tone === 'down' ? 'text-rose-300' : tone === 'cyan' ? 'text-cyan-300' : tone === 'violet' ? 'text-violet-300' : 'text-slate-100'
  return (
    <div className={`panel flex items-start justify-between gap-2 p-4 ${className}`}>
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-slate-400">{label}</div>
        <div className={`num mt-1.5 truncate text-lg font-extrabold sm:text-xl ${toneCls}`}>{value}</div>
        {sub !== undefined && <div className="mt-1 text-[11px] text-slate-400">{sub}</div>}
      </div>
      {icon && <div className="rounded-xl border border-white/5 bg-white/[0.04] p-2 text-cyan-300">{icon}</div>}
    </div>
  )
}

export function Sparkline({ data, color = '#22d3ee', width = 120, height = 36 }: { data: number[]; color?: string; width?: number; height?: number }) {
  if (!data.length) return null
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1
  const pts = data.map((v, i) => {
    const x = (i / Math.max(1, data.length - 1)) * width
    const y = height - 3 - ((v - min) / range) * (height - 6)
    return [x, y] as const
  })
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const area = `${line} L${width} ${height} L0 ${height} Z`
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
      <path d={area} fill={color} opacity={0.12} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.4} fill={color} />
    </svg>
  )
}

function polar(cx: number, cy: number, r: number, t: number) {
  const a = Math.PI + t * Math.PI
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }
}
function arcPath(cx: number, cy: number, r: number, t0: number, t1: number) {
  const p0 = polar(cx, cy, r, t0)
  const p1 = polar(cx, cy, r, t1)
  return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${r} ${r} 0 0 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`
}

export function FngGauge({ value, label, compact = false }: { value: number; label?: string; compact?: boolean }) {
  const v = Math.max(0, Math.min(100, value || 0))
  const t = v / 100
  const colors = ['#fb7185', '#fb923c', '#fbbf24', '#a3e635', '#34d399']
  const needle = polar(100, 100, 60, t)
  return (
    <svg viewBox="0 0 200 122" className={compact ? 'h-[92px] w-[150px]' : 'h-[140px] w-[220px]'}>
      {colors.map((c, i) => {
        const t0 = i * 0.2 + 0.014
        const t1 = (i + 1) * 0.2 - 0.014
        return <path key={i} d={arcPath(100, 100, 80, t0, t1)} fill="none" stroke={c} strokeWidth={13} strokeLinecap="round" opacity={v >= i * 20 - 1 && v <= (i + 1) * 20 + 1 ? 1 : 0.32} />
      })}
      <line x1={100} y1={100} x2={needle.x} y2={needle.y} stroke="#f8fafc" strokeWidth={2.6} strokeLinecap="round" />
      <circle cx={100} cy={100} r={5.5} fill="#0b1220" stroke="#f8fafc" strokeWidth={2.2} />
      <text x={100} y={88} textAnchor="middle" fontSize="25" fontWeight="800" fill="#f8fafc" className="num">{Math.round(v)}</text>
      {label && (
        <text x={100} y={116} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#94a3b8" direction="rtl">{label}</text>
      )}
    </svg>
  )
}

export function PanelHeader({ title, sub, icon, action }: { title: string; sub?: string; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        {icon && <span className="text-cyan-300">{icon}</span>}
        <div>
          <h3 className="text-sm font-bold text-slate-100">{title}</h3>
          {sub && <p className="mt-0.5 text-[11px] text-slate-400">{sub}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} />
}

export function EmptyState({ title, text, icon }: { title: string; text?: string; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
      <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3 text-slate-500">{icon || <Info size={20} />}</div>
      <div className="text-sm font-semibold text-slate-300">{title}</div>
      {text && <div className="max-w-xs text-xs leading-5 text-slate-500">{text}</div>}
    </div>
  )
}

const TOAST_TONES: Record<string, string> = {
  signal: 'border-cyan-400/40 bg-[#081826]',
  alert: 'border-amber-400/40 bg-[#231908]',
  success: 'border-emerald-400/40 bg-[#072018]',
  error: 'border-rose-400/40 bg-[#260e18]',
  info: 'border-slate-500/40 bg-[#0e1626]',
}

export function Toasts({ toasts, onDismiss, onOpen }: { toasts: Toast[]; onDismiss: (id: number) => void; onOpen: (t: Toast) => void }) {
  const icons: Record<string, ReactNode> = {
    signal: <Zap size={16} />, alert: <BellRing size={16} />, success: <Check size={16} />, error: <TriangleAlert size={16} />, info: <Info size={16} />,
  }
  const iconTones: Record<string, string> = {
    signal: 'text-cyan-300', alert: 'text-amber-300', success: 'text-emerald-300', error: 'text-rose-300', info: 'text-slate-300',
  }
  return (
    <div className="fixed bottom-4 left-4 z-[70] flex w-[min(370px,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} className={`fade-up flex items-start gap-2.5 rounded-xl border p-3 shadow-2xl backdrop-blur-md ${TOAST_TONES[t.kind] || TOAST_TONES.info}`}>
          <div className={`mt-0.5 ${iconTones[t.kind] || iconTones.info}`}>{icons[t.kind] || icons.info}</div>
          <button type="button" onClick={() => onOpen(t)} className="min-w-0 flex-1 text-right">
            <div className="text-xs font-bold text-slate-100">{t.title}</div>
            {t.body && <div className="mt-0.5 text-[11px] leading-5 text-slate-400">{t.body}</div>}
          </button>
          <button type="button" onClick={() => onDismiss(t.id)} className="rounded-md p-1 text-slate-500 hover:bg-white/5 hover:text-slate-200" aria-label="بستن">
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  )
}
