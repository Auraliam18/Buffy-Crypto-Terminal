import { useMemo, useState } from 'react'
import { BellPlus, BellRing, Check, Clock, Trash2 } from 'lucide-react'
import type { GoFn } from '../App'
import { useLive } from '../store'
import { CoinBadge, EmptyState, PanelHeader, PctPill } from '../components/ui'
import { fmtPrice, timeAgo } from '../lib/format'

export default function Alerts({ go }: { go: GoFn }) {
  const { alerts, tickers, addAlert, removeAlert, clearTriggeredAlerts } = useLive()
  const [symbol, setSymbol] = useState('BTC')
  const [direction, setDirection] = useState<'above' | 'below'>('above')
  const [price, setPrice] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [flash, setFlash] = useState('')

  const syms = useMemo(() => Object.keys(tickers).sort(), [tickers])
  const live = tickers[symbol]
  const active = alerts.filter((a) => a.active)
  const triggered = alerts.filter((a) => !a.active)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const p = parseFloat(price)
    if (!symbol.trim()) return setError('نماد را وارد کنید')
    if (!(p > 0)) return setError('قیمت هدف باید عددی بزرگ‌تر از صفر باشد')
    setBusy(true)
    try {
      await addAlert(symbol.trim().toUpperCase(), direction, p, note)
      setPrice('')
      setNote('')
      setFlash(`هشدار برای ${symbol.toUpperCase()} ثبت شد`)
      window.setTimeout(() => setFlash(''), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت هشدار ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid grid-cols-12 gap-4">
      <section className="panel col-span-12 p-4 lg:col-span-4">
        <PanelHeader title="ساخت هشدار قیمت" sub="به‌محض عبور قیمت از سطح تعیین‌شده، نوتیفیکیشن زنده دریافت می‌کنید" icon={<BellPlus size={16} />} />
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-slate-400">نماد (OKX USDT Perpetual)</label>
            <input list="buffy-syms" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="مثلا BTC" className="inp num !text-left" dir="ltr" />
            <datalist id="buffy-syms">
              {syms.map((s) => <option key={s} value={s} />)}
            </datalist>
            {live && (
              <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-400">
                <span>قیمت زنده:</span>
                <span className="num font-bold text-slate-100">${fmtPrice(live.p)}</span>
                <PctPill value={live.chg} />
                <button type="button" onClick={() => setPrice(String(live.p))} className="chip border-cyan-400/30 bg-cyan-400/10 font-semibold text-cyan-300 hover:bg-cyan-400/20">استفاده از قیمت فعلی</button>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-slate-400">شرط فعال‌شدن</label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setDirection('above')} className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${direction === 'above' ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-white/10 bg-white/[0.03] text-slate-400'}`}>
                عبور به بالای قیمت
              </button>
              <button type="button" onClick={() => setDirection('below')} className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${direction === 'below' ? 'border-rose-400/40 bg-rose-400/10 text-rose-300' : 'border-white/10 bg-white/[0.03] text-slate-400'}`}>
                افت به زیر قیمت
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-slate-400">قیمت هدف (دلار)</label>
            <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="مثلا 50000" className="inp num !text-left" dir="ltr" />
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-slate-400">یادداشت (اختیاری)</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلا: ناحیه مقاومت روزانه" className="inp" />
          </div>

          {error && <div className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-[11px] text-rose-300">{error}</div>}
          {flash && <div className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-[11px] text-emerald-300">{flash}</div>}

          <button type="submit" disabled={busy} className="btn btn-primary w-full">
            <BellRing size={15} /> {busy ? 'در حال ثبت...' : 'ثبت هشدار'}
          </button>
          <p className="text-[10px] leading-4 text-slate-500">
            هشدارها روی سرور ذخیره می‌شوند و حتی بعد از بستن صفحه هم با قیمت لحظه‌ای OKX بررسی می‌شوند. برای دریافت صدا، دکمه بلندگو در نوار بالا روشن باشد.
          </p>
        </form>
      </section>

      <section className="col-span-12 space-y-4 lg:col-span-8">
        <div className="panel p-4">
          <PanelHeader
            title="هشدارهای فعال"
            sub={`${active.length} هشدار در انتظار فعال‌شدن`}
            icon={<BellRing size={16} />}
            action={triggered.length > 0 ? <button type="button" onClick={() => void clearTriggeredAlerts()} className="btn !px-2.5 !py-1.5 !text-[11px]"><Trash2 size={12} /> پاک‌سازی فعال‌شده‌ها</button> : undefined}
          />
          {active.length === 0 ? (
            <EmptyState title="هشدار فعالی ندارید" text="از فرم سمت راست یک سطح قیمتی برای نماد موردنظر تعیین کنید." icon={<BellRing size={20} />} />
          ) : (
            <div className="flex flex-col divide-y divide-white/5">
              {active.map((a) => {
                const t = tickers[a.symbol]
                const dist = t ? ((a.price - t.p) / t.p) * 100 : null
                return (
                  <div key={a.id} className="flex items-center gap-3 py-3">
                    <CoinBadge symbol={a.symbol} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="num text-xs font-extrabold text-slate-100">{a.symbol}/USDT</span>
                        <span className={`chip border font-bold ${a.direction === 'above' ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-rose-400/30 bg-rose-400/10 text-rose-300'}`}>
                          {a.direction === 'above' ? `بالای ${fmtPrice(a.price)}` : `زیر ${fmtPrice(a.price)}`}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                        <span className="num">ثبت: {timeAgo(a.created_at)}</span>
                        {t && <span className="num">قیمت فعلی: ${fmtPrice(t.p)}</span>}
                        {dist !== null && <span className={`num ${a.direction === 'above' ? (dist > 0 ? 'text-slate-400' : 'text-emerald-400') : dist < 0 ? 'text-slate-400' : 'text-rose-400'}`} dir="ltr">فاصله تا هدف: {Math.abs(dist).toFixed(2)}%</span>}
                        {a.note && <span className="text-slate-400">· {a.note}</span>}
                      </div>
                    </div>
                    <button type="button" onClick={() => go('terminal', a.symbol, '1H')} className="btn !px-2.5 !py-1.5 !text-[11px]">نمودار</button>
                    <button type="button" onClick={() => void removeAlert(a.id)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-400/10 hover:text-rose-300" title="حذف هشدار" aria-label="حذف هشدار">
                      <Trash2 size={14} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="panel p-4">
          <PanelHeader title="هشدارهای فعال‌شده" sub="سوابق عبور قیمت از سطوح تعیین‌شده" icon={<Clock size={16} />} />
          {triggered.length === 0 ? (
            <EmptyState title="هنوز هشداری فعال نشده" icon={<Check size={20} />} />
          ) : (
            <div className="flex flex-col divide-y divide-white/5">
              {triggered.map((a) => (
                <div key={a.id} className="flex items-center gap-3 py-3">
                  <CoinBadge symbol={a.symbol} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="num text-xs font-extrabold text-slate-100">{a.symbol}/USDT</span>
                      <span className="chip border-amber-400/30 bg-amber-400/10 font-bold text-amber-300">{a.direction === 'above' ? `عبور از ${fmtPrice(a.price)}` : `افت زیر ${fmtPrice(a.price)}`}</span>
                    </div>
                    <div className="mt-1 text-[10px] text-slate-500">
                      فعال‌شده در {timeAgo(a.triggered_at)}{a.triggered_price ? ` با قیمت ${fmtPrice(a.triggered_price)}` : ''}{a.note ? ` · ${a.note}` : ''}
                    </div>
                  </div>
                  <button type="button" onClick={() => void removeAlert(a.id)} className="rounded-lg p-2 text-slate-500 hover:bg-rose-400/10 hover:text-rose-300" title="حذف" aria-label="حذف">
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
