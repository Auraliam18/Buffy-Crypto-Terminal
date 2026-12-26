import { useMemo, useState } from 'react'
import { Activity, Clock, Filter, Gauge, LineChart, Search, Target, TrendingUp, Zap } from 'lucide-react'
import type { Signal } from '../api'
import type { GoFn } from '../App'
import { useLive } from '../store'
import { CoinBadge, EmptyState, PctPill, SideBadge, StatCard } from '../components/ui'
import { fmtPrice, livePnl, OUTCOME_FA, pctTone, TF_FA, timeAgo, timeLeft, TFS } from '../lib/format'

function OutcomeChip({ s }: { s: Signal }) {
  if (s.status === 'ACTIVE') {
    if (s.stage >= 2) return <span className="chip border-emerald-400/35 bg-emerald-400/15 font-bold text-emerald-300">TP2 لمس شد</span>
    if (s.stage >= 1) return <span className="chip border-emerald-400/35 bg-emerald-400/15 font-bold text-emerald-300">TP1 لمس شد</span>
    return <span className="chip border-cyan-400/35 bg-cyan-400/15 font-bold text-cyan-300"><span className="h-1.5 w-1.5 rounded-full bg-cyan-300 live-dot" /> فعال</span>
  }
  const o = s.outcome || ''
  if (['TP1', 'TP2', 'TP3'].includes(o)) return <span className="chip border-emerald-400/35 bg-emerald-400/15 font-bold text-emerald-300">بسته · {OUTCOME_FA[o]}</span>
  if (o === 'SL') return <span className="chip border-rose-400/35 bg-rose-400/15 font-bold text-rose-300">بسته · حد ضرر</span>
  return <span className="chip border-slate-500/35 bg-slate-500/15 font-bold text-slate-300">بسته · {OUTCOME_FA[o] || o}</span>
}

function SignalCard({ s, price, isNew, onOpen }: { s: Signal; price?: number; isNew: boolean; onOpen: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const live = livePnl(s, price)
  const long = s.side === 'LONG'
  const closed = s.status === 'CLOSED'
  const pnlPct = closed ? s.pnl_pct : live?.pct
  const rVal = closed ? s.final_r : live?.r

  // risk→reward axis: SL at 0, TP3 at 1 (in trade direction)
  const frac = (x: number) => {
    const span = long ? s.tp3 - s.sl : s.sl - s.tp3
    if (!span) return 0
    const v = long ? x - s.sl : s.sl - x
    return Math.max(0, Math.min(1, v / span))
  }
  const entryF = frac(s.entry)
  const tp1F = frac(s.tp1)
  const tp2F = frac(s.tp2)
  const priceF = price ? frac(price) : entryF
  const reasons = s.reasons || []
  const conflicts = s.conflicts || []

  return (
    <article className={`panel fade-up flex flex-col p-4 ${isNew ? 'signal-new border-cyan-400/40' : ''}`} dir="rtl">
      <div className="flex items-start gap-3">
        <CoinBadge symbol={s.symbol} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="num text-sm font-extrabold text-slate-50">{s.symbol}<span className="text-[10px] font-medium text-slate-500">/USDT</span></span>
            <span className="num rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-bold text-slate-300">{s.tf} · {TF_FA[s.tf]}</span>
            <span className="num text-[10px] text-slate-500">{timeAgo(s.created_at)}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <SideBadge side={s.side} />
            <span className="chip border-violet-400/30 bg-violet-400/10 font-bold text-violet-300">
              <Gauge size={11} /> اعتماد {s.confidence}٪
            </span>
            <OutcomeChip s={s} />
          </div>
        </div>
        <div className="text-left">
          <div className={`num text-sm font-extrabold ${pctPctTone(pnlPct)}`} dir="ltr">
            {pnlPct !== undefined && pnlPct !== null ? `${pnlPct > 0 ? '+' : ''}${pnlPct.toFixed(2)}%` : '—'}
          </div>
          <div className="num mt-0.5 text-[10px] text-slate-500" dir="ltr">{rVal !== undefined && rVal !== null ? `${rVal > 0 ? '+' : ''}${rVal.toFixed(2)}R` : closed ? '—' : 'شناور'}</div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-5 gap-1.5 text-center">
        {[
          { l: 'ورود', v: s.entry, c: 'text-slate-100 border-white/10 bg-white/[0.04]' },
          { l: 'حد ضرر', v: s.sl, c: 'text-rose-300 border-rose-400/20 bg-rose-400/[0.07]' },
          { l: 'هدف ۱', v: s.tp1, c: 'text-emerald-300 border-emerald-400/20 bg-emerald-400/[0.07]' },
          { l: 'هدف ۲', v: s.tp2, c: 'text-emerald-300 border-emerald-400/20 bg-emerald-400/[0.07]' },
          { l: 'هدف ۳', v: s.tp3, c: 'text-emerald-200 border-emerald-400/25 bg-emerald-400/[0.1]' },
        ].map((it) => (
          <div key={it.l} className={`rounded-lg border px-1 py-1.5 ${it.c}`}>
            <div className="text-[9px] text-slate-400">{it.l}</div>
            <div className="num mt-0.5 truncate text-[11px] font-bold" title={String(it.v)}>{fmtPrice(it.v)}</div>
          </div>
        ))}
      </div>

      {/* live progress bar: SL → TP3 */}
      <div className="mt-3.5">
        <div className="relative h-2 rounded-full bg-white/[0.06]">
          <div className="absolute inset-y-0 left-0 rounded-full bg-rose-500/35" style={{ width: `${entryF * 100}%` }} />
          <div className="absolute inset-y-0 rounded-full bg-gradient-to-r from-cyan-400/40 to-emerald-400/60" style={{ left: `${entryF * 100}%`, width: `${Math.max(0, 1 - entryF) * 100}%` }} />
          {[{ f: tp1F, l: '۱' }, { f: tp2F, l: '۲' }].map((m) => (
            <div key={m.l} className="absolute inset-y-0 w-px bg-white/40" style={{ left: `${m.f * 100}%` }} />
          ))}
          <div className="absolute top-1/2 h-1 w-px -translate-y-1/2 bg-white/50" style={{ left: `${entryF * 100}%` }} />
          {!closed && price && (
            <div className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.9)] transition-all duration-700" style={{ left: `${priceF * 100}%` }} title={`قیمت لحظه‌ای: ${fmtPrice(price)}`} />
          )}
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500">
          <span>ریسک: {s.riskPct}%</span>
          <span className="num" dir="ltr">R:R = 1 : 1 / 1.8 / 3</span>
          <span>{closed ? `بسته شده ${timeAgo(s.closed_at)}` : `اعتبار: ${timeLeft(s.expires_at)}`}</span>
        </div>
      </div>

      {/* reasons */}
      <div className="mt-3 space-y-1.5 rounded-xl border border-white/[0.06] bg-black/20 p-2.5">
        {(expanded ? reasons : reasons.slice(0, 3)).map((r, i) => (
          <div key={i} className="flex items-start gap-1.5 text-[11px] leading-5">
            <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${long ? 'bg-emerald-400' : 'bg-rose-400'}`} />
            <span className="text-slate-400"><span className="font-bold text-slate-200">{r.name}:</span> {r.text}</span>
          </div>
        ))}
        {conflicts.length > 0 && (
          <div className="flex items-start gap-1.5 border-t border-white/5 pt-1.5 text-[11px] leading-5">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
            <span className="text-amber-300/80"><span className="font-bold text-amber-300">احتیاط ({conflicts[0].name}):</span> {conflicts[0].text}</span>
          </div>
        )}
        {reasons.length > 3 && (
          <button type="button" onClick={() => setExpanded((v) => !v)} className="text-[10px] font-semibold text-cyan-300 hover:text-cyan-200">
            {expanded ? 'نمایش کمتر' : `نمایش ${reasons.length - 3} دلیل بیشتر`}
          </button>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="min-w-0 truncate text-[10px] text-slate-500">
          {s.htf ? <span>تایم‌فریم بالاتر ({s.htf.tf}): <span className={s.htf.side === 1 ? 'text-emerald-400' : s.htf.side === -1 ? 'text-rose-400' : 'text-slate-400'}>{s.htf.label}</span></span> : null}
          {closed && s.closeReason ? <span> · {s.closeReason}</span> : null}
        </div>
        <button type="button" onClick={onOpen} className="btn !px-2.5 !py-1.5 !text-[11px]">
          <LineChart size={13} /> نمودار و تحلیل
        </button>
      </div>
    </article>
  )
}

function pctPctTone(v: number | null | undefined): string {
  if (v === null || v === undefined || !isFinite(v)) return 'text-slate-400'
  return v > 0 ? 'text-emerald-400' : v < 0 ? 'text-rose-400' : 'text-slate-400'
}

export default function Signals({ go }: { go: GoFn }) {
  const { signals, stats, tickers, newSignalId } = useLive()
  const [status, setStatus] = useState<'ALL' | 'ACTIVE' | 'CLOSED'>('ALL')
  const [side, setSide] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL')
  const [tf, setTf] = useState<string>('ALL')
  const [q, setQ] = useState('')

  const items = useMemo(() => {
    const term = q.trim().toUpperCase()
    return signals.filter((s) => {
      if (status !== 'ALL' && s.status !== status) return false
      if (side !== 'ALL' && s.side !== side) return false
      if (tf !== 'ALL' && s.tf !== tf) return false
      if (term && !s.symbol.includes(term)) return false
      return true
    })
  }, [signals, status, side, tf, q])

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="سیگنال‌های فعال" value={stats.active} sub={`از مجموع ${stats.total} سیگنال`} icon={<Zap size={17} />} tone="cyan" />
        <StatCard label="سیگنال‌های امروز" value={stats.today} sub="از ابتدای روز" icon={<Activity size={17} />} />
        <StatCard label="نرخ برد بسته‌شده‌ها" value={stats.winRate !== null ? `${stats.winRate}%` : '—'} sub={`${stats.wins} برد · ${stats.losses} باخت`} icon={<Target size={17} />} tone={stats.winRate !== null && stats.winRate >= 50 ? 'up' : 'default'} />
        <StatCard label="مجموع بازده (R)" value={<span dir="ltr">{`${stats.totalR > 0 ? '+' : ''}${stats.totalR}R`}</span>} sub="جمع R سیگنال‌های بسته‌شده" icon={<TrendingUp size={17} />} tone={stats.totalR >= 0 ? 'up' : 'down'} />
        <StatCard label="میانگین اعتماد" value={stats.avgConfidence !== null ? `${stats.avgConfidence}%` : '—'} sub="۹ استراتژی + فیلتر تایم‌فریم بالاتر" icon={<Gauge size={17} />} tone="violet" />
      </div>

      <div className="panel flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[160px] flex-1 sm:max-w-[240px]">
          <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجوی نماد..." className="inp !py-2 !pr-9" />
        </div>
        <div className="flex rounded-lg border border-white/10 bg-black/20 p-0.5 text-[11px]">
          {([['ALL', 'همه'], ['ACTIVE', 'فعال'], ['CLOSED', 'بسته‌شده']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setStatus(k)} className={`rounded-md px-3 py-1.5 font-semibold ${status === k ? 'bg-cyan-400/15 text-cyan-300' : 'text-slate-400 hover:text-slate-200'}`}>{l}</button>
          ))}
        </div>
        <div className="flex rounded-lg border border-white/10 bg-black/20 p-0.5 text-[11px]">
          {([['ALL', 'هر دو سو'], ['LONG', 'خرید'], ['SHORT', 'فروش']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setSide(k)} className={`rounded-md px-3 py-1.5 font-semibold ${side === k ? (k === 'LONG' ? 'bg-emerald-400/15 text-emerald-300' : k === 'SHORT' ? 'bg-rose-400/15 text-rose-300' : 'bg-white/10 text-slate-100') : 'text-slate-400 hover:text-slate-200'}`}>{l}</button>
          ))}
        </div>
        <select value={tf} onChange={(e) => setTf(e.target.value)} className="inp !w-auto !py-2">
          <option value="ALL">همه تایم‌فریم‌ها</option>
          {TFS.map((t) => <option key={t} value={t}>{t} — {TF_FA[t]}</option>)}
        </select>
        <span className="ms-auto flex items-center gap-1.5 text-[11px] text-slate-500"><Filter size={12} /> {items.length} نتیجه</span>
      </div>

      {items.length === 0 ? (
        <div className="panel">
          <EmptyState
            title={signals.length === 0 ? 'موتور سیگنال در حال اسکن بازار است...' : 'سیگنالی با این فیلترها پیدا نشد'}
            text={signals.length === 0 ? 'اسکنر خودکار هر لحظه نمادهای پرحجم را روی تایم‌فریم‌های ۱۵ دقیقه، ۱ ساعت و ۴ ساعت بررسی می‌کند. سیگنال‌های جدید به‌صورت زنده همین‌جا ظاهر می‌شوند.' : 'فیلترها را تغییر دهید یا همه وضعیت‌ها را انتخاب کنید.'}
            icon={<Zap size={20} />}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {items.map((s) => (
            <SignalCard key={s.id} s={s} price={tickers[s.symbol]?.p} isNew={s.id === newSignalId} onOpen={() => go('terminal', s.symbol, s.tf)} />
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 text-[10px] text-slate-600">
        <Clock size={12} />
        سیگنال‌ها با قوانین کانفلوئنس ۹ استراتژی (EMA، سوپرترند، مکدی، RSI و دایورجنس، استوکاستیک، بولینگر، شکست حجمی، ADX/DI و VWAP) و فیلتر تایم‌فریم بالاتر صادر می‌شوند. سیگنال‌های فعال به‌صورت خودکار نسبت به لمس اهداف و حد ضرر پیگیری می‌شوند.
      </div>
    </div>
  )
}
