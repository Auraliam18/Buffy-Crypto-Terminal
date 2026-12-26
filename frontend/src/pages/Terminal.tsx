import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AreaSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, LineStyle, createChart, createSeriesMarkers,
} from 'lightweight-charts'
import { Activity, Calculator, Layers, RefreshCw, Star, Target, Zap } from 'lucide-react'
import { api, type Analysis, type CandleResponse, type MtfItem, type Orderbook, type Signal } from '../api'
import type { GoFn } from '../App'
import { useLive } from '../store'
import { BiasBadge, CoinBadge, PctPill, ScoreBar, Skeleton } from '../components/ui'
import { fmtCompact, fmtPrice, pctTone, TF_FA, TFS, timeAgo } from '../lib/format'

const TF_SEC: Record<string, number> = { '1m': 60, '5m': 300, '15m': 900, '1H': 3600, '4H': 14400, '1D': 86400, '1W': 604800 }

type IndState = { ema20: boolean; ema50: boolean; ema200: boolean; bb: boolean; st: boolean; vwap: boolean; vol: boolean; rsi: boolean; macd: boolean }
const DEFAULT_IND: IndState = { ema20: true, ema50: true, ema200: false, bb: false, st: false, vwap: false, vol: true, rsi: true, macd: true }
const IND_LABELS: { key: keyof IndState; label: string }[] = [
  { key: 'ema20', label: 'EMA 20' }, { key: 'ema50', label: 'EMA 50' }, { key: 'ema200', label: 'EMA 200' },
  { key: 'bb', label: 'بولینگر' }, { key: 'st', label: 'سوپرترند' }, { key: 'vwap', label: 'VWAP' },
  { key: 'vol', label: 'حجم' }, { key: 'rsi', label: 'RSI' }, { key: 'macd', label: 'MACD' },
]

type PanelTab = 'analysis' | 'book' | 'calc'

export default function Terminal({ go, symbol, tf }: { go: GoFn; symbol: string; tf: string }) {
  const { tickers, signals, watchlist, toggleWatch } = useLive()
  const qc = useQueryClient()
  const [ind, setInd] = useState<IndState>(DEFAULT_IND)
  const [tab, setTab] = useState<PanelTab>('analysis')
  const [scanning, setScanning] = useState(false)
  const [scanMsg, setScanMsg] = useState('')
  const indKey = JSON.stringify(ind)

  const t = tickers[symbol]
  const watched = watchlist.includes(symbol)
  const tfSec = TF_SEC[tf] || 3600

  const candlesQ = useQuery({
    queryKey: ['candles', symbol, tf],
    queryFn: () => api<CandleResponse>(`/api/candles?symbol=${symbol}&tf=${tf}&limit=300`),
    refetchInterval: 35_000,
  })
  const analysisQ = useQuery({
    queryKey: ['analysis', symbol, tf],
    queryFn: () => api<Analysis>(`/api/analysis?symbol=${symbol}&tf=${tf}`),
    refetchInterval: 35_000,
  })
  const mtfQ = useQuery({
    queryKey: ['mtf', symbol],
    queryFn: () => api<{ symbol: string; items: MtfItem[] }>(`/api/mtf?symbol=${symbol}`),
    refetchInterval: 120_000,
  })
  const bookQ = useQuery({
    queryKey: ['orderbook', symbol],
    queryFn: () => api<Orderbook>(`/api/orderbook?symbol=${symbol}&sz=20`),
    refetchInterval: 1_800,
    enabled: tab === 'book',
  })

  const analysis = analysisQ.data
  const activeSig: Signal | null = useMemo(() => {
    const live = signals.find((s) => s.status === 'ACTIVE' && s.symbol === symbol && s.tf === tf)
    if (live) return live
    return analysisQ.data?.activeSignal ?? null
  }, [signals, symbol, tf, analysisQ.data])

  const symbolSignals = useMemo(() => signals.filter((s) => s.symbol === symbol && s.tf === tf).slice(0, 12), [signals, symbol, tf])
  const markersKey = useMemo(() => symbolSignals.map((s) => `${s.id}:${s.status}:${s.stage}`).join('|'), [symbolSignals])

  const quick = useMemo(() => {
    const w = watchlist.filter((s) => tickers[s])
    const top = Object.values(tickers).sort((a, b) => b.vol - a.vol).slice(0, 7).map((x) => x.s)
    return Array.from(new Set([symbol, ...w, ...top])).slice(0, 11)
  }, [tickers, watchlist, symbol])

  const rescan = async () => {
    setScanning(true)
    setScanMsg('')
    try {
      const res = await api<Analysis>('/api/signals/scan', { method: 'POST', body: JSON.stringify({ symbol, tf }) })
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['candles', symbol, tf] }),
        qc.invalidateQueries({ queryKey: ['analysis', symbol, tf] }),
        qc.invalidateQueries({ queryKey: ['mtf', symbol] }),
      ])
      setScanMsg(res.createdSignal ? 'سیگنال جدید صادر شد و به لیست اضافه شد.' : res.is_signal ? 'سیگنال در حال پیگیری است.' : 'در این لحظه ستاپ معتبری وجود ندارد.')
    } catch (e) {
      setScanMsg(e instanceof Error ? e.message : 'اسکن ناموفق بود')
    } finally {
      setScanning(false)
    }
  }

  // ------------------------------------------------------------ chart
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<any>(null)
  const lastPriceRef = useRef<number | undefined>(undefined)
  const [hover, setHover] = useState<{ o: number; h: number; l: number; c: number } | null>(null)
  const data = candlesQ.data

  useEffect(() => {
    const el = containerRef.current
    if (!el || !data || !data.candles.length) return
    if (chartRef.current?.chart) {
      try { chartRef.current.chart.remove() } catch { /* ignore */ }
      chartRef.current = null
    }
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#94a3b8', fontFamily: 'Vazirmatn, Tahoma, sans-serif', fontSize: 11 },
      grid: { vertLines: { color: 'rgba(148,163,184,0.055)' }, horzLines: { color: 'rgba(148,163,184,0.055)' } },
      rightPriceScale: { borderColor: 'rgba(148,163,184,0.12)', scaleMargins: { top: 0.06, bottom: 0.14 } },
      timeScale: { borderColor: 'rgba(148,163,184,0.12)', timeVisible: tfSec < 86400, secondsVisible: false, rightOffset: 4, barSpacing: 7 },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { labelBackgroundColor: '#155e75' }, horzLine: { labelBackgroundColor: '#155e75' } },
      localization: { locale: 'en-US' },
    })

    const candles = data.candles
    const times = candles.map((c) => c.t)
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981', downColor: '#f43f5e', borderVisible: false, wickUpColor: '#34d399', wickDownColor: '#fb7185',
    })
    candleSeries.setData(candles.map((c) => ({ time: c.t as any, open: c.o, high: c.h, low: c.l, close: c.c })))

    if (ind.vol) {
      const volSeries = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false })
      volSeries.setData(candles.map((c) => ({ time: c.t as any, value: c.v, color: c.c >= c.o ? 'rgba(52,211,153,0.32)' : 'rgba(251,113,133,0.32)' })))
      try { chart.priceScale('').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } }) } catch { /* ignore */ }
    }

    const addLine = (values: (number | null)[], color: string, width: 1 | 2 | 3 = 2, extra: Record<string, unknown> = {}) => {
      const s = chart.addSeries(LineSeries, { color, lineWidth: width, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra })
      const pts: { time: any; value: number }[] = []
      for (let i = 0; i < candles.length; i++) {
        const v = values?.[i]
        if (v !== null && v !== undefined && isFinite(v)) pts.push({ time: times[i] as any, value: v })
      }
      s.setData(pts)
      return s
    }
    if (ind.ema20) addLine(data.ind.ema20, '#38bdf8', 2)
    if (ind.ema50) addLine(data.ind.ema50, '#f59e0b', 2)
    if (ind.ema200) addLine(data.ind.ema200, '#f472b6', 2)
    if (ind.bb) {
      addLine(data.ind.bb_up, 'rgba(148,163,184,0.75)', 1)
      addLine(data.ind.bb_mid, 'rgba(148,163,184,0.45)', 1, { lineStyle: LineStyle.Dashed })
      addLine(data.ind.bb_lo, 'rgba(148,163,184,0.75)', 1)
    }
    if (ind.st) addLine(data.ind.supertrend, '#2dd4bf', 2)
    if (ind.vwap) addLine(data.ind.vwap, '#facc15', 1, { lineStyle: LineStyle.Dashed })

    // panes: RSI + MACD
    let pane = 0
    const basePane = 0
    if (ind.rsi) {
      pane += 1
      const rsiSeries = chart.addSeries(LineSeries, { color: '#a78bfa', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: { type: 'price', precision: 0, minMove: 1 } }, pane)
      const pts: { time: any; value: number }[] = []
      for (let i = 0; i < candles.length; i++) {
        const v = data.ind.rsi[i]
        if (v !== null && v !== undefined && isFinite(v)) pts.push({ time: times[i] as any, value: v })
      }
      rsiSeries.setData(pts)
      rsiSeries.createPriceLine({ price: 70, color: 'rgba(251,113,133,0.5)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' })
      rsiSeries.createPriceLine({ price: 30, color: 'rgba(52,211,153,0.5)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' })
      try { rsiSeries.createPriceLine({ price: 50, color: 'rgba(148,163,184,0.22)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: '' }) } catch { /* ignore */ }
    }
    if (ind.macd) {
      pane += 1
      const histSeries = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, pane)
      const hp: { time: any; value: number; color: string }[] = []
      for (let i = 0; i < candles.length; i++) {
        const v = data.ind.macd_hist[i]
        if (v !== null && v !== undefined && isFinite(v)) hp.push({ time: times[i] as any, value: v, color: v >= 0 ? 'rgba(52,211,153,0.5)' : 'rgba(251,113,133,0.5)' })
      }
      histSeries.setData(hp)
      const mkLine = (values: (number | null)[], color: string) => {
        const s = chart.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, pane)
        const pts: { time: any; value: number }[] = []
        for (let i = 0; i < candles.length; i++) {
          const v = values[i]
          if (v !== null && v !== undefined && isFinite(v)) pts.push({ time: times[i] as any, value: v })
        }
        s.setData(pts)
      }
      mkLine(data.ind.macd, '#38bdf8')
      mkLine(data.ind.macd_sig, '#f59e0b')
    }
    try {
      const panes = chart.panes()
      if (panes.length > 1) {
        let idx = 1
        if (ind.rsi) { panes[idx]?.setHeight(84); idx += 1 }
        if (ind.macd) { panes[idx]?.setHeight(92) }
      }
    } catch { /* ignore */ }

    // historical signal markers
    if (symbolSignals.length) {
      const first = times[0]
      const last = times[times.length - 1]
      const markers: any[] = []
      for (const s of symbolSignals) {
        let mt = s.bar || Math.floor(s.created_at / 1000 / tfSec) * tfSec
        if (mt < first || mt > last + tfSec) continue
        markers.push({
          time: mt as any,
          position: s.side === 'LONG' ? 'belowBar' : 'aboveBar',
          color: s.side === 'LONG' ? '#34d399' : '#fb7185',
          shape: s.side === 'LONG' ? 'arrowUp' : 'arrowDown',
          text: `${s.side} ${s.confidence}%`,
        })
      }
      markers.sort((a, b) => a.time - b.time)
      if (markers.length) {
        try { createSeriesMarkers(candleSeries, markers) } catch { /* ignore */ }
      }
    }

    // active signal price lines
    if (activeSig) {
      const lines: [number, string, string][] = [
        [activeSig.entry, '#e2e8f0', 'Entry'], [activeSig.sl, '#fb7185', 'SL'],
        [activeSig.tp1, '#34d399', 'TP1'], [activeSig.tp2, '#10b981', 'TP2'], [activeSig.tp3, '#22d3ee', 'TP3'],
      ]
      for (const [p, color, title] of lines) {
        try {
          candleSeries.createPriceLine({ price: p, color, lineWidth: 1, lineStyle: title === 'Entry' ? LineStyle.Solid : LineStyle.Dashed, axisLabelVisible: true, title })
        } catch { /* ignore */ }
      }
    }

    chart.subscribeCrosshairMove((param: any) => {
      if (!param || !param.time || !param.seriesData) { setHover(null); return }
      const d = param.seriesData.get(candleSeries) as any
      if (!d) { setHover(null); return }
      setHover({ o: d.open, h: d.high, l: d.low, c: d.close })
    })

    const n = candles.length
    try {
      if (n > 130) chart.timeScale().setVisibleLogicalRange({ from: n - 125, to: n + 4 })
      else chart.timeScale().fitContent()
    } catch { /* ignore */ }

    chartRef.current = { chart, candleSeries, lastBar: candles[n - 1], tf: data.tf }
    lastPriceRef.current = undefined
    return () => {
      try { chart.remove() } catch { /* ignore */ }
      chartRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, indKey, tf, symbol, activeSig?.id, markersKey])

  // live price → update last candle
  const livePrice = t?.p
  useEffect(() => {
    const h = chartRef.current
    if (!h || !livePrice || !h.lastBar) return
    const sec = TF_SEC[h.tf] || 3600
    const bucket = Math.floor(Date.now() / 1000 / sec) * sec
    let bar = h.lastBar
    if (bucket > bar.t) bar = { t: bucket, o: livePrice, h: livePrice, l: livePrice, c: livePrice, v: 0 }
    else bar = { ...bar, c: livePrice, h: Math.max(bar.h, livePrice), l: Math.min(bar.l, livePrice) }
    h.lastBar = bar
    try {
      h.candleSeries.update({ time: bar.t, open: bar.o, high: bar.h, low: bar.l, close: bar.c })
    } catch { /* ignore */ }
  }, [livePrice])

  // ---------------------------------------------------------------- render
  const price = t?.p ?? analysis?.price
  const chg = t?.chg
  const snap = analysis?.snapshot
  const levels = activeSig
    ? { entry: activeSig.entry, sl: activeSig.sl, tp1: activeSig.tp1, tp2: activeSig.tp2, tp3: activeSig.tp3 }
    : analysis?.levels
  const showLevels = !!levels && (!!activeSig || (analysis?.bias !== 'NEUTRAL' && !!analysis?.levels))
  const longBias = (activeSig?.side === 'LONG') || analysis?.side === 1

  const legend = hover || (data ? (() => { const c = data.candles[data.candles.length - 1]; return { o: c.o, h: c.h, l: c.l, c: c.c } })() : null)

  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-12 space-y-4 xl:col-span-8">
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-4 py-3">
            <CoinBadge symbol={symbol} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="num text-lg font-extrabold text-white">{symbol}<span className="text-xs font-medium text-slate-500">/USDT</span></h2>
                <span className="chip border-white/10 bg-white/[0.04] text-[10px] text-slate-400">OKX · Perpetual</span>
                <button type="button" onClick={() => toggleWatch(symbol)} className={`rounded-lg p-1.5 ${watched ? 'text-amber-300' : 'text-slate-500 hover:text-slate-200'}`} title={watched ? 'حذف از واچ‌لیست' : 'افزودن به واچ‌لیست'} aria-label="واچ‌لیست">
                  <Star size={14} fill={watched ? 'currentColor' : 'none'} />
                </button>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                <span className="num">۲۴س: بالاترین {fmtPrice(t?.hi ?? snap?.price)}</span>
                <span className="num">پایین‌ترین {fmtPrice(t?.lo ?? snap?.price)}</span>
                {t && <span className="num">حجم {fmtCompact(t.vol, 1)}</span>}
              </div>
            </div>
            <div className="ms-auto text-left">
              <div className="num text-2xl font-extrabold text-white">{price ? `$${fmtPrice(price)}` : '—'}</div>
              <div className="mt-0.5 flex items-center justify-end gap-2">
                {chg !== undefined && <PctPill value={chg} />}
                {data?.fundingPct !== undefined && data.fundingPct !== null && <span className="num chip border-white/10 bg-white/[0.04] text-[10px] text-slate-400">فاندینگ {data.fundingPct > 0 ? '+' : ''}{data.fundingPct.toFixed(4)}%</span>}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.06] px-4 py-2.5">
            <div className="flex rounded-lg border border-white/10 bg-black/25 p-0.5">
              {TFS.map((x) => (
                <button key={x} type="button" onClick={() => go('terminal', symbol, x)} className={`num rounded-md px-2.5 py-1 text-[11px] font-bold transition ${tf === x ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'}`}>{x}</button>
              ))}
            </div>
            <div className="h-4 w-px bg-white/10" />
            <div className="flex flex-wrap items-center gap-1">
              {IND_LABELS.map((b) => (
                <button key={b.key} type="button" onClick={() => setInd((p) => ({ ...p, [b.key]: !p[b.key] }))} className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition ${ind[b.key] ? 'border-cyan-400/40 bg-cyan-400/10 text-cyan-200' : 'border-white/10 bg-white/[0.02] text-slate-500 hover:text-slate-300'}`}>
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <div className="pointer-events-none absolute right-3 top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg bg-[#05070d]/70 px-2 py-1 text-[10px] backdrop-blur-sm" dir="ltr">
              <span className="num font-bold text-slate-200">{symbol} · {tf}</span>
              {legend && (
                <span className="num text-slate-400">
                  O <span className="text-slate-200">{fmtPrice(legend.o)}</span> H <span className="text-emerald-300">{fmtPrice(legend.h)}</span> L <span className="text-rose-300">{fmtPrice(legend.l)}</span> C <span className="text-slate-200">{fmtPrice(legend.c)}</span>
                </span>
              )}
            </div>
            <div ref={containerRef} className="h-[430px] w-full sm:h-[500px] xl:h-[560px]" dir="ltr" />
            {candlesQ.isLoading && <div className="absolute inset-0 flex items-center justify-center"><Skeleton className="h-40 w-3/4" /></div>}
            {candlesQ.isError && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#05070d]/80 text-xs text-rose-300">
                خطا در دریافت نمودار: {(candlesQ.error as Error)?.message}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] px-4 py-2.5">
            <span className="text-[10px] text-slate-500">دسترسی سریع:</span>
            {quick.map((s) => (
              <button key={s} type="button" onClick={() => go('terminal', s, tf)} className={`num rounded-lg border px-2 py-1 text-[10px] font-bold transition ${s === symbol ? 'border-cyan-400/40 bg-cyan-400/10 text-cyan-200' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'}`}>
                {s}
                {tickers[s] && <span className={`ms-1 ${pctTone(tickers[s].chg)}`}>{tickers[s].chg > 0 ? '+' : ''}{tickers[s].chg.toFixed(1)}%</span>}
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* side panel */}
      <div className="col-span-12 space-y-4 xl:col-span-4">
        <section className="panel">
          <div className="flex items-center gap-1 border-b border-white/[0.06] p-2">
            {([['analysis', 'تحلیل لحظه‌ای', <Activity key="a" size={13} />], ['book', 'عمق بازار', <Layers key="b" size={13} />], ['calc', 'ماشین‌حساب ریسک', <Calculator key="c" size={13} />]] as const).map(([k, l, ic]) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-bold transition ${tab === k ? 'bg-cyan-400/15 text-cyan-200' : 'text-slate-400 hover:bg-white/[0.03] hover:text-slate-200'}`}>
                {ic} {l}
              </button>
            ))}
          </div>

          {tab === 'analysis' && (
            <div className="max-h-[720px] space-y-4 overflow-y-auto p-4">
              {!analysis ? (
                <div className="space-y-2"><Skeleton className="h-24" /><Skeleton className="h-40" /></div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <BiasBadge bias={analysis.bias} big />
                    <button type="button" onClick={() => void rescan()} disabled={scanning} className="btn !px-2.5 !py-1.5 !text-[11px]">
                      <RefreshCw size={12} className={scanning ? 'animate-spin' : ''} /> {scanning ? 'در حال اسکن' : 'اسکن مجدد'}
                    </button>
                  </div>
                  {scanMsg && <div className="rounded-lg border border-cyan-400/20 bg-cyan-400/[0.06] px-3 py-2 text-[10px] leading-4 text-cyan-200">{scanMsg}</div>}

                  <div className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">امتیاز جهت‌دار کانفلوئنس</span>
                      <span className={`num font-extrabold ${analysis.score >= 0 ? 'text-emerald-300' : 'text-rose-300'}`} dir="ltr">{analysis.score > 0 ? '+' : ''}{analysis.score}</span>
                    </div>
                    <div className="mt-2"><ScoreBar score={analysis.score} /></div>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-white/[0.03] p-2">
                        <div className="text-[9px] text-slate-500">اعتماد</div>
                        <div className="num text-sm font-extrabold text-cyan-300">{analysis.confidence}%</div>
                      </div>
                      <div className="rounded-lg bg-white/[0.03] p-2">
                        <div className="text-[9px] text-slate-500">تسلط جهت</div>
                        <div className="num text-sm font-extrabold text-slate-100">{Math.round(analysis.dominance * 100)}%</div>
                      </div>
                      <div className="rounded-lg bg-white/[0.03] p-2">
                        <div className="text-[9px] text-slate-500">آرای هم‌جهت</div>
                        <div className="num text-sm font-extrabold text-slate-100" dir="ltr">{longBias ? analysis.votes_long : analysis.votes_short}/{analysis.votes_long + analysis.votes_short}</div>
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                      <span>روند: <span className={analysis.trend === 'صعودی' ? 'text-emerald-400' : analysis.trend === 'نزولی' ? 'text-rose-400' : 'text-slate-400'}>{analysis.trend}</span></span>
                      {analysis.htf && <span>· تایم‌فریم بالاتر ({analysis.htf.tf}): <span className={analysis.htf.side === 1 ? 'text-emerald-400' : analysis.htf.side === -1 ? 'text-rose-400' : 'text-slate-400'}>{analysis.htf.label}</span></span>}
                    </div>
                  </div>

                  {/* levels */}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-200"><Target size={13} className="text-cyan-300" /> سطوح معاملاتی</h4>
                      {activeSig && <span className="chip border-cyan-400/30 bg-cyan-400/10 font-bold text-cyan-300"><span className="h-1.5 w-1.5 rounded-full bg-cyan-300 live-dot" /> سیگنال فعال · {timeAgo(activeSig.created_at)}</span>}
                    </div>
                    {showLevels && levels ? (
                      <div className="grid grid-cols-5 gap-1.5 text-center">
                        {[
                          { l: 'ورود', v: levels.entry, c: 'border-white/10 bg-white/[0.04] text-slate-100' },
                          { l: 'حد ضرر', v: levels.sl, c: 'border-rose-400/20 bg-rose-400/[0.07] text-rose-300' },
                          { l: 'هدف ۱ (1R)', v: levels.tp1, c: 'border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-300' },
                          { l: 'هدف ۲ (1.8R)', v: levels.tp2, c: 'border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-300' },
                          { l: 'هدف ۳ (3R)', v: levels.tp3, c: 'border-emerald-400/25 bg-emerald-400/[0.1] text-emerald-200' },
                        ].map((it) => (
                          <div key={it.l} className={`rounded-lg border px-1 py-1.5 ${it.c}`}>
                            <div className="text-[8px] text-slate-400">{it.l}</div>
                            <div className="num mt-0.5 truncate text-[10px] font-bold" title={String(it.v)}>{fmtPrice(it.v)}</div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-3 text-center text-[11px] leading-5 text-slate-500">
                        در این لحظه ستاپ کانفلوئنس کامل نیست. سیگنال فقط وقتی صادر می‌شود که حداقل ۳ استراتژی هم‌جهت باشند و تسلط جهت به حد نصاب برسد.
                      </div>
                    )}
                    {activeSig && (
                      <div className="mt-2 rounded-lg border border-white/[0.06] bg-black/20 px-3 py-2 text-[10px] leading-4 text-slate-400">
                        ریسک هر معامله: <span className="num font-bold text-slate-200">{activeSig.riskPct}%</span> · وضعیت: <span className="font-bold text-slate-200">{activeSig.stage === 0 ? 'در انتظار هدف اول' : `TP${activeSig.stage} لمس شده`}</span> · اعتبار تا {timeAgo(activeSig.expires_at).replace('پیش', 'بعد') === timeAgo(activeSig.expires_at) ? '—' : ''}
                      </div>
                    )}
                  </div>

                  {/* MTF */}
                  <div>
                    <h4 className="mb-2 text-xs font-bold text-slate-200">هم‌گرایی چند تایم‌فریم</h4>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(mtfQ.data?.items || []).map((m) => (
                        <button key={m.tf} type="button" onClick={() => go('terminal', symbol, m.tf)} className={`rounded-xl border p-2 text-center transition hover:border-cyan-400/30 ${m.tf === tf ? 'border-cyan-400/40 bg-cyan-400/[0.07]' : 'border-white/[0.07] bg-black/20'}`}>
                          <div className="num text-[10px] font-bold text-slate-300">{m.tf}</div>
                          <div className={`mt-1 text-[10px] font-extrabold ${m.bias === 'LONG' ? 'text-emerald-300' : m.bias === 'SHORT' ? 'text-rose-300' : 'text-slate-400'}`}>
                            {m.error ? '—' : m.bias === 'LONG' ? 'خرید' : m.bias === 'SHORT' ? 'فروش' : 'خنثی'}
                          </div>
                          <div className="num mt-1 text-[9px] text-slate-500" dir="ltr">{m.rsi !== undefined && m.rsi !== null ? `RSI ${m.rsi.toFixed(0)}` : m.error ? '' : '—'}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* votes */}
                  <div>
                    <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-200"><Zap size={13} className="text-violet-300" /> رأی ۹ استراتژی</h4>
                    <div className="space-y-2">
                      {analysis.votes.map((v) => (
                        <div key={v.key} className="rounded-lg border border-white/[0.05] bg-black/20 px-2.5 py-2">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-bold text-slate-200">{v.name}</span>
                            <span className={`num text-[10px] font-bold ${v.side === 1 ? 'text-emerald-300' : v.side === -1 ? 'text-rose-300' : 'text-slate-500'}`} dir="ltr">
                              {v.side === 1 ? 'LONG' : v.side === -1 ? 'SHORT' : '—'} {v.strength > 0 ? `${Math.round(v.strength * 100)}%` : ''}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1 w-full rounded-full bg-white/[0.06]" dir="ltr">
                            <div className={`h-full rounded-full ${v.side === 1 ? 'bg-emerald-400' : v.side === -1 ? 'bg-rose-400' : 'bg-slate-600'}`} style={{ width: `${Math.max(v.strength > 0 ? 5 : 0, v.strength * 100)}%` }} />
                          </div>
                          <div className="mt-1 text-[10px] leading-4 text-slate-500">{v.text}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'book' && (
            <div className="p-4">
              {!bookQ.data ? (
                <div className="space-y-2"><Skeleton className="h-8" /><Skeleton className="h-64" /></div>
              ) : (
                <div dir="ltr" className="space-y-1 font-mono text-[11px]">
                  <div className="mb-2 flex items-center justify-between text-[10px] text-slate-500" dir="rtl">
                    <span>عمق سفارشات OKX (۲۰ سطح)</span>
                    <span className="num">اسپرد: {bookQ.data.spreadPct !== null ? `${bookQ.data.spreadPct.toFixed(3)}%` : '—'}</span>
                  </div>
                  {(() => {
                    const maxUsd = Math.max(...bookQ.data.asks.map((a) => a.usd), ...bookQ.data.bids.map((b) => b.usd), 1)
                    return (
                      <>
                        {bookQ.data.asks.slice(0, 11).reverse().map((a, i) => (
                          <div key={`a${i}`} className="relative flex items-center justify-between overflow-hidden rounded px-2 py-[3px]">
                            <div className="absolute inset-y-0 right-0 bg-rose-500/15" style={{ width: `${(a.usd / maxUsd) * 100}%` }} />
                            <span className="relative text-rose-300">{fmtPrice(a.p)}</span>
                            <span className="relative text-slate-400">{fmtCompact(a.usd, 1)}</span>
                          </div>
                        ))}
                        <div className="my-1.5 flex items-center justify-between rounded-lg border border-white/10 bg-black/30 px-2 py-1.5" dir="rtl">
                          <span className="num text-xs font-bold text-slate-100">{price ? `$${fmtPrice(price)}` : '—'}</span>
                          <span className="text-[9px] text-slate-500">قیمت آخرین معامله</span>
                        </div>
                        {bookQ.data.bids.slice(0, 11).map((b, i) => (
                          <div key={`b${i}`} className="relative flex items-center justify-between overflow-hidden rounded px-2 py-[3px]">
                            <div className="absolute inset-y-0 right-0 bg-emerald-500/15" style={{ width: `${(b.usd / maxUsd) * 100}%` }} />
                            <span className="relative text-emerald-300">{fmtPrice(b.p)}</span>
                            <span className="relative text-slate-400">{fmtCompact(b.usd, 1)}</span>
                          </div>
                        ))}
                      </>
                    )
                  })()}
                  <p className="pt-2 text-center text-[9px] text-slate-600" dir="rtl">ستون دوم ارزش تجمعی هر سطح سفارش به دلار است.</p>
                </div>
              )}
            </div>
          )}

          {tab === 'calc' && <RiskCalculator symbol={symbol} tf={tf} activeSig={activeSig} analysis={analysis} />}
        </section>
      </div>
    </div>
  )
}

function RiskCalculator({ symbol, tf, activeSig, analysis }: { symbol: string; tf: string; activeSig: Signal | null; analysis: Analysis | undefined }) {
  const [balance, setBalance] = useState('1000')
  const [risk, setRisk] = useState('1')
  const [lev, setLev] = useState('10')
  const [entry, setEntry] = useState('')
  const [sl, setSl] = useState('')

  useEffect(() => { setEntry(''); setSl('') }, [symbol, tf])
  useEffect(() => {
    const lv = activeSig || analysis?.levels
    if (entry === '' && lv) { setEntry(String(lv.entry)); setSl(String(lv.sl)) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, activeSig, symbol, tf])

  const calc = useMemo(() => {
    const bal = parseFloat(balance) || 0
    const rp = parseFloat(risk) || 0
    const lv = parseFloat(lev) || 1
    const e = parseFloat(entry) || 0
    const s = parseFloat(sl) || 0
    if (!(bal > 0) || !(rp > 0) || !(e > 0) || !(s > 0) || e === s) return null
    const riskAmt = (bal * rp) / 100
    const dist = Math.abs(e - s)
    const units = riskAmt / dist
    const posUsd = units * e
    const margin = posUsd / lv
    const long = s < e
    const dir = long ? 1 : -1
    const liq = long ? Math.max(0, e * (1 - (0.95 / lv))) : e * (1 + 0.95 / lv)
    return {
      riskAmt, dist, distPct: (dist / e) * 100, units, posUsd, margin, long, liq,
      tps: [1, 1.8, 3].map((r) => ({ r, price: e + dir * dist * r, profit: riskAmt * r })),
    }
  }, [balance, risk, lev, entry, sl])

  return (
    <div className="space-y-3 p-4">
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="mb-1 block text-[10px] text-slate-400">سرمایه (دلار)</label>
          <input value={balance} onChange={(e) => setBalance(e.target.value)} inputMode="decimal" className="inp num !py-1.5 !text-xs" dir="ltr" />
        </div>
        <div>
          <label className="mb-1 block text-[10px] text-slate-400">ریسک هر معامله (٪)</label>
          <input value={risk} onChange={(e) => setRisk(e.target.value)} inputMode="decimal" className="inp num !py-1.5 !text-xs" dir="ltr" />
        </div>
        <div>
          <label className="mb-1 block text-[10px] text-slate-400">اهرم</label>
          <input value={lev} onChange={(e) => setLev(e.target.value)} inputMode="decimal" className="inp num !py-1.5 !text-xs" dir="ltr" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="mb-1 block text-[10px] text-slate-400">قیمت ورود</label>
          <input value={entry} onChange={(e) => setEntry(e.target.value)} inputMode="decimal" className="inp num !py-1.5 !text-xs" dir="ltr" />
        </div>
        <div>
          <label className="mb-1 block text-[10px] text-slate-400">حد ضرر</label>
          <input value={sl} onChange={(e) => setSl(e.target.value)} inputMode="decimal" className="inp num !py-1.5 !text-xs" dir="ltr" />
        </div>
      </div>

      {!calc ? (
        <div className="rounded-xl border border-dashed border-white/10 p-3 text-center text-[11px] text-slate-500">
          مقادیر سرمایه، ریسک، ورود و حد ضرر را کامل کنید تا حجم پوزیشن محاسبه شود.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            {[
              { l: 'حجم پوزیشن', v: fmtCompact(calc.posUsd), s: `${fmtCompact(calc.units, 4)} واحد` },
              { l: 'مارجین لازم', v: fmtCompact(calc.margin), s: `با اهرم ${lev}x` },
              { l: 'مبلغ ریسک', v: `$${calc.riskAmt.toLocaleString('en-US', { maximumFractionDigits: 2 })}`, s: `فاصله تا حد ضرر ${calc.distPct.toFixed(2)}%` },
              { l: 'قیمت تقریبی لیکویید', v: `$${fmtPrice(calc.liq)}`, s: calc.long ? 'پوزیشن خرید (LONG)' : 'پوزیشن فروش (SHORT)' },
            ].map((x) => (
              <div key={x.l} className="rounded-xl border border-white/[0.07] bg-black/20 p-2.5">
                <div className="text-[9px] text-slate-500">{x.l}</div>
                <div className="num mt-1 text-sm font-extrabold text-slate-100">{x.v}</div>
                <div className="mt-0.5 text-[9px] text-slate-500">{x.s}</div>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-black/20 p-2.5">
            <div className="mb-2 text-[10px] font-bold text-slate-300">اهداف بر اساس R</div>
            {calc.tps.map((tp) => (
              <div key={tp.r} className="flex items-center justify-between border-t border-white/5 py-1.5 text-[11px] first:border-0">
                <span className="text-slate-400">هدف {tp.r}R</span>
                <span className="num font-bold text-slate-100">${fmtPrice(tp.price)}</span>
                <span className="num font-semibold text-emerald-300">+${tp.profit.toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
              </div>
            ))}
          </div>
          <p className="text-[10px] leading-4 text-slate-500">محاسبه لیکویید تقریبی و بدون احتساب کارمزد و نرخ فاندینگ است. حد ضرر همیشه قبل از لیکویید قرار دهید.</p>
        </>
      )}
    </div>
  )
}
