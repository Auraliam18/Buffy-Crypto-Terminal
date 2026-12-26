import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { createChart, AreaSeries, ColorType, CrosshairMode } from 'lightweight-charts'
import { FlaskConical, Play, TriangleAlert, TrendingDown, TrendingUp } from 'lucide-react'
import { api, type BacktestResult } from '../api'
import { PctPill, PanelHeader, ScoreBar, Skeleton, StatCard } from '../components/ui'
import { fmtCompact, fmtPrice, fmtTime, pctTone, TF_FA, TFS, timeAgo } from '../lib/format'

function EquityChart({ data }: { data: { t: number; v: number }[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !data.length) return
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#94a3b8', fontFamily: 'Vazirmatn, Tahoma, sans-serif', fontSize: 11 },
      grid: { vertLines: { color: 'rgba(148,163,184,0.055)' }, horzLines: { color: 'rgba(148,163,184,0.055)' } },
      rightPriceScale: { borderColor: 'rgba(148,163,184,0.12)' },
      timeScale: { borderColor: 'rgba(148,163,184,0.12)', timeVisible: true, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Normal },
      localization: { locale: 'en-US' },
    })
    const up = data[data.length - 1].v >= data[0].v
    const series = chart.addSeries(AreaSeries, {
      lineColor: up ? '#34d399' : '#fb7185',
      topColor: up ? 'rgba(52,211,153,0.32)' : 'rgba(251,113,133,0.32)',
      bottomColor: 'rgba(52,211,153,0.0)',
      lineWidth: 2, priceLineVisible: false,
    })
    series.setData(data.map((d) => ({ time: d.t as any, value: d.v })))
    try { chart.timeScale().fitContent() } catch { /* ignore */ }
    return () => { try { chart.remove() } catch { /* ignore */ } }
  }, [data])
  return <div ref={ref} className="h-[280px] w-full" dir="ltr" />
}

export default function Backtest() {
  const [symbol, setSymbol] = useState('BTC')
  const [tf, setTf] = useState('1H')
  const [strategy, setStrategy] = useState('confluence')
  const [bars, setBars] = useState(600)
  const [capital, setCapital] = useState('10000')
  const [risk, setRisk] = useState('1')
  const [target, setTarget] = useState('tp2')
  const [result, setResult] = useState<BacktestResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const ran = useRef(false)

  const strategiesQ = useQuery({
    queryKey: ['bt-strategies'],
    queryFn: () => api<{ items: { key: string; label: string }[] }>('/api/backtest/strategies'),
    staleTime: Infinity,
  })

  const run = async (override?: Partial<{ symbol: string; tf: string; strategy: string; bars: number; capital: string; risk: string; target: string }>) => {
    setLoading(true)
    setError('')
    const p = { symbol, tf, strategy, bars, capital, risk, target, ...override }
    try {
      const res = await api<BacktestResult>('/api/backtest', {
        method: 'POST',
        body: JSON.stringify({
          symbol: p.symbol.trim().toUpperCase(), tf: p.tf, strategy: p.strategy, bars: Number(p.bars),
          capital: parseFloat(p.capital) || 10000, riskPct: parseFloat(p.risk) || 1, fee: 0.0005, target: p.target,
        }),
      })
      setResult(res)
      if (override) {
        if (override.symbol) setSymbol(override.symbol)
        if (override.tf) setTf(override.tf)
        if (override.strategy) setStrategy(override.strategy)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بک‌تست ناموفق بود')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const st = result?.stats
  const strategyLabel = useMemo(() => strategiesQ.data?.items.find((x) => x.key === strategy)?.label || strategy, [strategiesQ.data, strategy])

  return (
    <div className="grid grid-cols-12 gap-4">
      <section className="panel col-span-12 p-4 lg:col-span-4 xl:col-span-3">
        <PanelHeader title="تنظیمات بک‌تست" sub="آزمون استراتژی روی کندل‌های واقعی OKX" icon={<FlaskConical size={16} />} />
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">نماد</label>
              <input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} className="inp num !py-2" dir="ltr" placeholder="BTC" />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">تایم‌فریم</label>
              <select value={tf} onChange={(e) => setTf(e.target.value)} className="inp !py-2">
                {TFS.map((x) => <option key={x} value={x}>{x} — {TF_FA[x]}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[10px] text-slate-400">استراتژی</label>
            <select value={strategy} onChange={(e) => setStrategy(e.target.value)} className="inp !py-2">
              {(strategiesQ.data?.items || [{ key: 'confluence', label: 'کانفلوئنس (همه استراتژی‌ها)' }]).map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">تعداد کندل</label>
              <select value={bars} onChange={(e) => setBars(Number(e.target.value))} className="inp !py-2">
                {[300, 400, 600, 800, 1000].map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">هدف خروج</label>
              <select value={target} onChange={(e) => setTarget(e.target.value)} className="inp !py-2">
                <option value="tp1">هدف ۱ (1R)</option>
                <option value="tp2">هدف ۲ (1.8R)</option>
                <option value="tp3">هدف ۳ (3R)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">سرمایه اولیه (دلار)</label>
              <input value={capital} onChange={(e) => setCapital(e.target.value)} inputMode="decimal" className="inp num !py-2" dir="ltr" />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">ریسک هر معامله (٪)</label>
              <input value={risk} onChange={(e) => setRisk(e.target.value)} inputMode="decimal" className="inp num !py-2" dir="ltr" />
            </div>
          </div>
          <button type="button" onClick={() => void run()} disabled={loading} className="btn btn-primary w-full">
            <Play size={14} /> {loading ? 'در حال اجرا...' : 'اجرای بک‌تست'}
          </button>
          {error && <div className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-[11px] text-rose-300">{error}</div>}
          <div className="rounded-xl border border-white/[0.06] bg-black/20 p-3 text-[10px] leading-5 text-slate-500">
            <div className="mb-1 font-bold text-slate-300">قوانین شبیه‌سازی</div>
            ورود در قیمت بسته‌شدن کندل سیگنال · حد ضرر و اهداف بر پایه ATR (۱.۵ برابر) · کارمزد ۰.۰۵٪ هر طرف · مدیریت سرمایه با ریسک ثابت روی هر معامله · حداکثر نگهداری ۴۸ کندل.
          </div>
        </div>
      </section>

      <div className="col-span-12 space-y-4 lg:col-span-8 xl:col-span-9">
        {!result && loading && (
          <div className="panel space-y-3 p-4">
            <Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-[280px]" />
          </div>
        )}
        {result && st && (
          <>
            <div className="panel flex flex-wrap items-center justify-between gap-2 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="num text-base font-extrabold text-white">{result.symbol}/USDT</span>
                  <span className="num chip border-cyan-400/30 bg-cyan-400/10 font-bold text-cyan-300">{result.tf}</span>
                  <span className="chip border-violet-400/30 bg-violet-400/10 font-bold text-violet-300">{result.strategyLabel}</span>
                </div>
                <div className="num mt-1 text-[10px] text-slate-500">
                  بازه: {fmtTime(result.from * 1000)} تا {fmtTime(result.to * 1000)} · {result.bars} کندل · سرمایه {fmtCompact(result.capital)} · ریسک {result.riskPct}% · هدف {result.target.toUpperCase()}
                </div>
              </div>
              {loading && <span className="chip border-cyan-400/30 bg-cyan-400/10 text-cyan-300">در حال به‌روزرسانی...</span>}
            </div>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              <StatCard label="بازده خالص" value={<span dir="ltr">{`${st.netReturnPct > 0 ? '+' : ''}${st.netReturnPct}%`}</span>} sub={<span className="num" dir="ltr">{`سود/زیان: $${st.netPnl.toLocaleString('en-US', { maximumFractionDigits: 2 })}`}</span>} icon={st.netReturnPct >= 0 ? <TrendingUp size={17} /> : <TrendingDown size={17} />} tone={st.netReturnPct >= 0 ? 'up' : 'down'} />
              <StatCard label="سرمایه نهایی" value={fmtCompact(st.finalEquity)} sub={<span className="num" dir="ltr">{`${result.trades.length ? `${st.longs} خرید · ${st.shorts} فروش` : 'بدون معامله'}`}</span>} />
              <StatCard label="نرخ برد" value={st.winRate !== null ? `${st.winRate}%` : '—'} sub={`${st.wins} سودده · ${st.losses} زیان‌ده (${st.trades} معامله)`} />
              <StatCard label="فاکتور سود" value={st.profitFactor !== null ? st.profitFactor : '—'} sub={<span className="num" dir="ltr">{`میانگین ${st.avgR > 0 ? '+' : ''}${st.avgR}R · شارپ ${st.sharpe ?? '—'}`}</span>} />
              <StatCard label="حداکثر افت سرمایه" value={`${st.maxDrawdownPct}%`} sub={<span className="num" dir="ltr">{`خرید و نگهداری: ${st.buyHoldPct !== null ? `${st.buyHoldPct > 0 ? '+' : ''}${st.buyHoldPct}%` : '—'}`}</span>} icon={<TriangleAlert size={17} />} tone={st.maxDrawdownPct > 20 ? 'down' : 'default'} />
            </div>

            <div className="panel p-4">
              <PanelHeader title="منحنی رشد سرمایه" sub="تغییر ارزش حساب پس از هر معامله بسته‌شده" icon={<TrendingUp size={16} />} />
              <EquityChart data={result.equityCurve} />
            </div>

            <div className="panel overflow-hidden p-4">
              <PanelHeader title="لیست معاملات" sub={`نمایش ${result.trades.length} معامله آخر (جدیدترین اول)`} icon={<FlaskConical size={16} />} />
              {result.trades.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">در این بازه و با این استراتژی معامله‌ای ثبت نشد. تعداد کندل را بیشتر کنید یا استراتژی دیگری را امتحان کنید.</div>
              ) : (
                <div className="max-h-[420px] overflow-auto">
                  <table className="w-full min-w-[720px] text-right">
                    <thead className="sticky top-0 bg-[#0a1120]/95 backdrop-blur">
                      <tr className="border-b border-white/[0.07] text-[10px] text-slate-500">
                        <th className="px-2 py-2 font-medium">#</th>
                        <th className="px-2 py-2 font-medium">جهت</th>
                        <th className="px-2 py-2 font-medium">ورود</th>
                        <th className="px-2 py-2 font-medium">خروج</th>
                        <th className="px-2 py-2 font-medium">نتیجه (R)</th>
                        <th className="px-2 py-2 font-medium">سود / زیان</th>
                        <th className="px-2 py-2 font-medium">دلیل خروج</th>
                        <th className="px-2 py-2 font-medium">کندل</th>
                        <th className="px-2 py-2 font-medium">زمان بسته‌شدن</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.trades.map((tr) => (
                        <tr key={tr.n} className="border-b border-white/[0.04] text-[11px] last:border-0">
                          <td className="num px-2 py-2 text-slate-500">{tr.n}</td>
                          <td className="px-2 py-2">
                            <span className={`chip border font-bold ${tr.side === 'LONG' ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-rose-400/30 bg-rose-400/10 text-rose-300'}`}>{tr.side === 'LONG' ? 'خرید' : 'فروش'}</span>
                          </td>
                          <td className="num px-2 py-2 text-slate-200">{fmtPrice(tr.entry)}</td>
                          <td className="num px-2 py-2 text-slate-200">{fmtPrice(tr.exit)}</td>
                          <td className={`num px-2 py-2 font-bold ${pctTone(tr.r)}`} dir="ltr">{tr.r > 0 ? '+' : ''}{tr.r.toFixed(2)}</td>
                          <td className={`num px-2 py-2 font-semibold ${pctTone(tr.pnl)}`} dir="ltr">{tr.pnl > 0 ? '+' : ''}${tr.pnl.toLocaleString('en-US', { maximumFractionDigits: 2 })}</td>
                          <td className="px-2 py-2 text-[10px] text-slate-400">{tr.reason === 'TP' ? 'هدف سود' : tr.reason === 'SL' ? 'حد ضرر' : 'پایان زمان'}</td>
                          <td className="num px-2 py-2 text-slate-400">{tr.bars}</td>
                          <td className="num px-2 py-2 text-[10px] text-slate-500">{fmtTime(tr.close_time * 1000)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
        {!result && !loading && !error && (
          <div className="panel flex flex-col items-center justify-center gap-2 p-10 text-center text-xs text-slate-500">
            <FlaskConical size={22} />
            برای شروع، تنظیمات را انتخاب کنید و «اجرای بک‌تست» را بزنید.
          </div>
        )}
      </div>
    </div>
  )
}
