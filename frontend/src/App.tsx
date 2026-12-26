import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  BellRing, FlaskConical, LayoutDashboard, LineChart, Menu, Search, Table2, Volume2, VolumeX, Wifi, WifiOff, X, Zap,
} from 'lucide-react'
import { api, type Overview } from './api'
import { useLive, type Toast } from './store'
import { CoinBadge, Toasts } from './components/ui'
import { fmtCompact, fmtPrice, pctTone, TFS } from './lib/format'
import Dashboard from './pages/Dashboard'
import Terminal from './pages/Terminal'
import Signals from './pages/Signals'
import Screener from './pages/Screener'
import Backtest from './pages/Backtest'
import Alerts from './pages/Alerts'

export type View = 'dashboard' | 'terminal' | 'signals' | 'screener' | 'backtest' | 'alerts'
export type GoFn = (view: View, symbol?: string, tf?: string) => void

type Route = { view: View; symbol: string; tf: string }

const NAV: { key: View; label: string; hint: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dashboard', label: 'داشبورد بازار', hint: 'نمای کلی و نقشه حرارتی', icon: LayoutDashboard },
  { key: 'terminal', label: 'ترمینال نمودار', hint: 'چارت، تحلیل و عمق بازار', icon: LineChart },
  { key: 'signals', label: 'سیگنال‌های زنده', hint: 'پیشنهادهای کانفلوئنس', icon: Zap },
  { key: 'screener', label: 'اسکنر بازار', hint: 'پایش ۵۶۰+ پرپچوال', icon: Table2 },
  { key: 'backtest', label: 'بک‌تست', hint: 'آزمون استراتژی روی تاریخ', icon: FlaskConical },
  { key: 'alerts', label: 'هشدارها', hint: 'هشدار قیمت لحظه‌ای', icon: BellRing },
]

function parseHash(): Route {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  const view = (NAV.some((n) => n.key === parts[0]) ? parts[0] : 'dashboard') as View
  const symbol = (parts[1] || 'BTC').toUpperCase()
  const tf = parts[2] && TFS.includes(parts[2]) ? parts[2] : '1H'
  return { view, symbol, tf }
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400/20 to-violet-500/20 ring-1 ring-cyan-400/40">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none">
          <path d="M3 17 L8.5 10.5 L13 14 L21 4.5" stroke="url(#bg1)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="21" cy="4.5" r="2" fill="#34d399" />
          <defs>
            <linearGradient id="bg1" x1="3" y1="17" x2="21" y2="4.5">
              <stop stopColor="#22d3ee" />
              <stop offset="1" stopColor="#a78bfa" />
            </linearGradient>
          </defs>
        </svg>
      </div>
      <div className="leading-tight">
        <div className="flex items-center gap-1.5">
          <span className="text-base font-extrabold tracking-tight text-white">Buffy</span>
          <span className="rounded-md bg-cyan-400/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">TERMINAL</span>
        </div>
        <div className="text-[10px] text-slate-400">ترمینال تحلیل زنده کریپتو</div>
      </div>
    </div>
  )
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseHash())
  const [drawer, setDrawer] = useState(false)
  const [q, setQ] = useState('')
  const [focused, setFocused] = useState(false)
  const searchRef = useRef<HTMLDivElement>(null)
  const { tickers, status, signals, alerts, toasts, sound, toggleSound, dismissToast, watchlist } = useLive()

  useEffect(() => {
    const onHash = () => setRoute(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setFocused(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  const go = useCallback<GoFn>(
    (view, symbol, tf) => {
      const s = (symbol || route.symbol || 'BTC').toUpperCase()
      const t = tf || route.tf || '1H'
      const hash = `#/${view}${view === 'terminal' ? `/${s}/${t}` : ''}`
      if (location.hash !== hash) location.hash = hash
      setRoute({ view, symbol: s, tf: t })
      setDrawer(false)
      setFocused(false)
      setQ('')
      window.scrollTo({ top: 0 })
    },
    [route.symbol, route.tf],
  )

  const overview = useQuery({
    queryKey: ['overview'],
    queryFn: () => api<{ overview: Overview }>('/api/market/overview'),
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
  const ov = overview.data?.overview
  const btc = tickers['BTC']
  const activeCount = useMemo(() => signals.filter((s) => s.status === 'ACTIVE').length, [signals])
  const triggeredCount = useMemo(() => alerts.filter((a) => !a.active).length, [alerts])

  const results = useMemo(() => {
    const term = q.trim().toUpperCase()
    if (!term) return []
    return Object.values(tickers)
      .filter((t) => t.s.includes(term))
      .sort((a, b) => b.vol - a.vol)
      .slice(0, 9)
  }, [q, tickers])

  const openToast = (t: Toast) => {
    if (t.symbol) go('terminal', t.symbol, t.tf || '1H')
    else if (t.kind === 'signal' || t.kind === 'success' || t.kind === 'error') go('signals')
    else if (t.kind === 'alert') go('alerts')
  }

  const statusPill = status === 'live'
    ? { cls: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300', dot: 'bg-emerald-400 live-dot', label: 'داده زنده', icon: <Wifi size={12} /> }
    : status === 'connecting'
      ? { cls: 'border-amber-400/30 bg-amber-400/10 text-amber-300', dot: 'bg-amber-400', label: 'در حال اتصال', icon: <Wifi size={12} /> }
      : { cls: 'border-rose-400/30 bg-rose-400/10 text-rose-300', dot: 'bg-rose-400', label: 'اتصال قطع شد', icon: <WifiOff size={12} /> }

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-5 pt-5">
        <Brand />
      </div>
      <div className="mx-4 glow-line" />
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {NAV.map((n) => {
          const Icon = n.icon
          const active = route.view === n.key
          const badge = n.key === 'signals' ? activeCount : n.key === 'alerts' ? triggeredCount : 0
          return (
            <button
              key={n.key}
              type="button"
              onClick={() => go(n.key)}
              className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition ${
                active
                  ? 'border border-cyan-400/25 bg-gradient-to-l from-cyan-400/15 to-violet-500/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                  : 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
              }`}
            >
              <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${active ? 'bg-cyan-400/15 text-cyan-300' : 'bg-white/[0.04] text-slate-400 group-hover:text-slate-200'}`}>
                <Icon size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-bold">{n.label}</span>
                <span className="block truncate text-[10px] text-slate-500">{n.hint}</span>
              </span>
              {badge > 0 && <span className="num rounded-full bg-cyan-400/15 px-1.5 py-0.5 text-[10px] font-bold text-cyan-300">{badge}</span>}
            </button>
          )
        })}
      </nav>
      <div className="m-3 rounded-xl border border-white/5 bg-white/[0.03] p-3">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-300">
          <span className={`h-2 w-2 rounded-full ${statusPill.dot}`} />
          {statusPill.label}
        </div>
        <p className="mt-1.5 text-[10px] leading-4 text-slate-500">
          موتور سیگنال ۹ استراتژی + اسکنر خودکار روی OKX USDT Perpetual. داده‌ها لحظه‌ای از سرور مرکزی می‌آیند.
        </p>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen">
      {/* desktop sidebar (right side in RTL) */}
      <aside className="fixed inset-y-0 right-0 z-40 hidden w-[248px] border-l border-white/5 bg-[#070b15]/85 backdrop-blur-xl lg:block">
        {sidebar}
      </aside>

      {/* mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 right-0 w-[270px] border-l border-white/10 bg-[#070b15]">
            <button type="button" onClick={() => setDrawer(false)} className="absolute left-3 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-white/5" aria-label="بستن منو">
              <X size={16} />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="lg:ms-[248px]">
        <header className="sticky top-0 z-30 border-b border-white/5 bg-[#05070d]/80 backdrop-blur-xl">
          <div className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-5">
            <button type="button" onClick={() => setDrawer(true)} className="btn !p-2 lg:hidden" aria-label="منو">
              <Menu size={16} />
            </button>

            <div ref={searchRef} className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onFocus={() => setFocused(true)}
                placeholder="جستجوی نماد... مثلا BTC یا ETH"
                className="inp !py-2 !pr-9"
              />
              {focused && q.trim() && (
                <div className="panel absolute right-0 top-full z-50 mt-1.5 w-full overflow-hidden p-1.5">
                  {results.length === 0 && <div className="px-3 py-2 text-xs text-slate-500">نمادی پیدا نشد</div>}
                  {results.map((t) => (
                    <button key={t.s} type="button" onClick={() => go('terminal', t.s, '1H')} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-right hover:bg-white/5">
                      <CoinBadge symbol={t.s} size="sm" />
                      <span className="num flex-1 text-xs font-bold text-slate-200">{t.s}/USDT</span>
                      <span className="num text-[11px] text-slate-300">{fmtPrice(t.p)}</span>
                      <span className={`num w-14 text-left text-[11px] ${pctTone(t.chg)}`}>{t.chg > 0 ? '+' : ''}{t.chg.toFixed(2)}%</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="hidden items-center gap-3 md:flex">
              {btc && (
                <button type="button" onClick={() => go('terminal', 'BTC', route.view === 'terminal' ? route.tf : '1H')} className="flex items-center gap-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-1.5">
                  <span className="text-[10px] font-bold text-slate-400">BTC</span>
                  <span className="num text-xs font-bold text-slate-100">${fmtPrice(btc.p)}</span>
                  <span className={`num text-[10px] font-semibold ${pctTone(btc.chg)}`} dir="ltr">{btc.chg > 0 ? '+' : ''}{btc.chg.toFixed(2)}%</span>
                </button>
              )}
              {ov && (
                <div className="hidden items-center gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-1.5 xl:flex">
                  <span className="text-[10px] text-slate-400">ارزش کل بازار</span>
                  <span className="num text-xs font-bold text-slate-100">{fmtCompact(ov.mcap)}</span>
                  <span className={`num text-[10px] font-semibold ${pctTone(ov.mcapChange)}`} dir="ltr">{ov.mcapChange !== null ? `${ov.mcapChange > 0 ? '+' : ''}${ov.mcapChange.toFixed(2)}%` : ''}</span>
                </div>
              )}
            </div>

            <div className="ms-auto flex items-center gap-2">
              <span className={`chip border font-semibold ${statusPill.cls}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dot}`} />
                <span className="hidden sm:inline">{statusPill.label}</span>
              </span>
              <button type="button" onClick={toggleSound} className="btn !p-2" title={sound ? 'صدای هشدار روشن است' : 'صدای هشدار خاموش است'} aria-label="صدا">
                {sound ? <Volume2 size={15} className="text-cyan-300" /> : <VolumeX size={15} className="text-slate-500" />}
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] p-3 sm:p-4 lg:p-5">
          {route.view === 'dashboard' && <Dashboard go={go} />}
          {route.view === 'terminal' && <Terminal go={go} symbol={route.symbol} tf={route.tf} />}
          {route.view === 'signals' && <Signals go={go} />}
          {route.view === 'screener' && <Screener go={go} />}
          {route.view === 'backtest' && <Backtest />}
          {route.view === 'alerts' && <Alerts go={go} />}
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-4 text-[10px] text-slate-600">
            <span>Buffy Crypto Terminal · موتور تحلیل و سیگنال‌دهی زنده</span>
            <span>داده‌های بازار: OKX · CoinGecko · Alternative.me · RSS خبری</span>
            <span>این ابزار توصیه سرمایه‌گذاری نیست؛ مدیریت ریسک بر عهده شماست.</span>
          </footer>
        </main>
      </div>

      <Toasts toasts={toasts} onDismiss={dismissToast} onOpen={openToast} />
      {watchlist.length === 0 && null}
    </div>
  )
}
