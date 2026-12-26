import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Clock, Flame, Gauge, Globe, Layers, Newspaper, Star, Target, TrendingDown, TrendingUp, Zap } from 'lucide-react'
import { api, type FundingItem, type Mover, type NewsItem, type Overview, type TopCoin, type TrendingCoin } from '../api'
import type { GoFn } from '../App'
import { useLive } from '../store'
import { BiasBadge, CoinBadge, EmptyState, FngGauge, PanelHeader, PctPill, ScoreBar, SideBadge, Skeleton, Sparkline, StatCard } from '../components/ui'
import { fmtCompact, fmtFunding, fmtPrice, livePnl, pctTone, timeAgo } from '../lib/format'

function pulseOf(ov: Overview | undefined): { value: number; label: string } {
  if (!ov) return { value: 50, label: '—' }
  const fng = ov.fng?.value ?? 50
  const breadth = ov.breadth?.pctUp ?? 50
  const avg = Math.max(0, Math.min(100, ((ov.avgChange ?? 0) + 5) * 10))
  const value = Math.round(fng * 0.45 + breadth * 0.35 + avg * 0.2)
  const label = value < 20 ? 'ترس شدید' : value < 40 ? 'ترس' : value < 60 ? 'خنثی' : value < 80 ? 'طمع' : 'طمع شدید'
  return { value, label }
}

function heatColor(chg: number): string {
  if (chg >= 0) return `rgba(16, 185, 129, ${Math.min(0.7, 0.13 + chg * 0.055)})`
  return `rgba(244, 63, 94, ${Math.min(0.7, 0.13 + Math.abs(chg) * 0.055)})`
}

export default function Dashboard({ go }: { go: GoFn }) {
  const { tickers, signals, watchlist, toggleWatch, stats } = useLive()
  const [moverTab, setMoverTab] = useState<'gainers' | 'losers'>('gainers')

  const overview = useQuery({
    queryKey: ['overview'],
    queryFn: () => api<{ overview: Overview; trending: TrendingCoin[] }>('/api/market/overview'),
    refetchInterval: 60_000,
  })
  const top = useQuery({
    queryKey: ['market-top'],
    queryFn: () => api<{ items: TopCoin[] }>('/api/market/top?limit=100'),
    refetchInterval: 120_000,
  })
  const movers = useQuery({
    queryKey: ['movers'],
    queryFn: () => api<{ gainers: Mover[]; losers: Mover[] }>('/api/market/movers?limit=8'),
    refetchInterval: 25_000,
  })
  const funding = useQuery({
    queryKey: ['funding'],
    queryFn: () => api<{ items: FundingItem[] }>('/api/market/funding'),
    refetchInterval: 60_000,
  })
  const news = useQuery({
    queryKey: ['news'],
    queryFn: () => api<{ items: NewsItem[] }>('/api/market/news'),
    refetchInterval: 180_000,
  })

  const ov = overview.data?.overview
  const pulse = useMemo(() => pulseOf(ov), [ov])

  const heat = useMemo(() => {
    const list = (top.data?.items || []).filter((c) => c.mcap && c.chg24h !== null).slice(0, 42)
    return [list.slice(0, 7), list.slice(7, 19), list.slice(19, 42)]
  }, [top.data])

  const liveSignals = useMemo(() => signals.filter((s) => s.status === 'ACTIVE').slice(0, 6), [signals])

  return (
    <div className="space-y-4">
      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {!ov ? (
          Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[104px]" />)
        ) : (
          <>
            <StatCard label="ارزش کل بازار" value={fmtCompact(ov.mcap)} sub={<span className="flex items-center gap-1.5"><PctPill value={ov.mcapChange} /><span>۲۴ ساعته</span></span>} icon={<Globe size={17} />} />
            <StatCard label="حجم معاملات ۲۴ ساعته" value={fmtCompact(ov.volume)} sub="نقدینگی کل بازار" icon={<Layers size={17} />} />
            <StatCard label="تسلط بیت‌کوین" value={ov.btcDom !== null ? `${ov.btcDom.toFixed(1)}%` : '—'} sub={`ETH: ${ov.ethDom !== null ? `${ov.ethDom.toFixed(1)}%` : '—'} · ${ov.coins?.toLocaleString('en-US') || '—'} ارز فعال`} icon={<Gauge size={17} />} />
            <StatCard label="شاخص ترس و طمع" value={<span className="flex items-baseline gap-2">{ov.fng?.value ?? '—'}<span className="text-xs font-semibold text-slate-400">{ov.fng?.label}</span></span>} sub={<div className="mt-0.5"><Sparkline data={(ov.fng?.history || []).map((h) => h.v)} color="#fbbf24" width={110} height={26} /></div>} icon={<Flame size={17} />} />
            <div className="panel col-span-2 flex items-center justify-between gap-3 p-4 md:col-span-1">
              <div>
                <div className="text-[11px] font-medium text-slate-400">نبض بازار بافی</div>
                <div className={`num text-xl font-extrabold ${pulse.value >= 60 ? 'text-emerald-300' : pulse.value >= 40 ? 'text-amber-300' : 'text-rose-300'}`}>{pulse.value}</div>
                <div className="mt-1 text-[11px] text-slate-400">{pulse.label}</div>
              </div>
              <div className="w-20"><ScoreBar score={pulse.value * 2 - 100} /></div>
            </div>
            <StatCard label="عرض بازار (۱۰۰ ارز برتر)" value={`${ov.breadth?.pctUp ?? 0}%`} sub={<span className="flex items-center gap-1.5 text-[11px]"><span className="text-emerald-400">{ov.breadth?.up} صعودی</span><span className="text-slate-600">·</span><span className="text-rose-400">{ov.breadth?.down} نزولی</span></span>} icon={<TrendingUp size={17} />} />
          </>
        )}
      </div>

      {/* heatmap + live signals */}
      <div className="grid grid-cols-12 gap-4">
        <section className="panel col-span-12 p-4 xl:col-span-8">
          <PanelHeader
            title="نقشه حرارتی بازار"
            sub="۴۲ ارز برتر بر اساس ارزش بازار · رنگ = تغییر ۲۴ ساعته · اندازه = ارزش بازار"
            icon={<Flame size={16} />}
            action={
              <div className="flex items-center gap-2 text-[10px] text-slate-500">
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-rose-500/80" /> منفی</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-500/80" /> مثبت</span>
              </div>
            }
          />
          {!top.data ? (
            <Skeleton className="h-[280px]" />
          ) : (
            <div className="flex flex-col gap-1" dir="ltr">
              {heat.map((row, ri) => (
                <div key={ri} className="flex gap-1" style={{ height: ri === 0 ? 84 : ri === 1 ? 66 : 52 }}>
                  {row.map((c) => {
                    const hasTicker = !!tickers[c.sym]
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={!hasTicker}
                        onClick={() => hasTicker && go('terminal', c.sym, '1H')}
                        className="flex min-w-0 flex-col items-center justify-center overflow-hidden rounded-md border border-white/10 px-1 transition hover:brightness-125 disabled:cursor-default"
                        style={{ flexGrow: Math.max(1, Math.sqrt(c.mcap || 1)), flexBasis: 0, background: heatColor(c.chg24h ?? 0) }}
                        title={`${c.name} · ${fmtCompact(c.mcap)} · ${(c.chg24h ?? 0) > 0 ? '+' : ''}${(c.chg24h ?? 0).toFixed(2)}%`}
                      >
                        <span className={`num font-extrabold text-white ${ri === 2 ? 'text-[10px]' : 'text-xs'}`}>{c.sym}</span>
                        <span className={`num text-[10px] font-semibold text-white/85 ${ri === 2 ? 'hidden sm:block' : ''}`}>
                          {(c.chg24h ?? 0) > 0 ? '+' : ''}{(c.chg24h ?? 0).toFixed(1)}%
                        </span>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel col-span-12 flex flex-col p-4 xl:col-span-4">
          <PanelHeader
            title="سیگنال‌های زنده"
            sub={`${stats.active} سیگنال فعال · به‌روزرسانی لحظه‌ای`}
            icon={<Zap size={16} />}
            action={<button type="button" onClick={() => go('signals')} className="chip border-cyan-400/30 bg-cyan-400/10 font-semibold text-cyan-300 hover:bg-cyan-400/20">همه سیگنال‌ها</button>}
          />
          {liveSignals.length === 0 ? (
            <EmptyState title="در حال اسکن بازار..." text="موتور کانفلوئنس در حال بررسی نمادها و تایم‌فریم‌های مختلف است. به‌محض صدور سیگنال، اینجا نمایش داده می‌شود." icon={<Zap size={20} />} />
          ) : (
            <div className="flex flex-col divide-y divide-white/5">
              {liveSignals.map((s) => {
                const t = tickers[s.symbol]
                const pnl = livePnl(s, t?.p)
                return (
                  <button key={s.id} type="button" onClick={() => go('terminal', s.symbol, s.tf)} className="flex items-center gap-2.5 py-2.5 text-right transition hover:bg-white/[0.025]">
                    <CoinBadge symbol={s.symbol} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="num text-xs font-extrabold text-slate-100">{s.symbol}</span>
                        <span className="num rounded bg-white/[0.06] px-1 py-0.5 text-[9px] font-bold text-slate-400">{s.tf}</span>
                        <span className="num text-[10px] text-slate-500">{timeAgo(s.created_at)}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <SideBadge side={s.side} className="!px-1.5 !py-0.5 !text-[9px]" />
                        <span className="num text-[10px] text-slate-500">اعتماد {s.confidence}٪</span>
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="num text-xs font-bold text-slate-200">{fmtPrice(t?.p ?? s.entry)}</div>
                      <div className={`num mt-0.5 text-[10px] font-semibold ${pnl ? pctTone(pnl.pct) : 'text-slate-500'}`} dir="ltr">
                        {pnl ? `${pnl.pct > 0 ? '+' : ''}${pnl.pct.toFixed(2)}%` : '—'} {pnl ? `(${pnl.r.toFixed(2)}R)` : ''}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* movers + watchlist + news */}
      <div className="grid grid-cols-12 gap-4">
        <section className="panel col-span-12 p-4 md:col-span-6 xl:col-span-4">
          <PanelHeader
            title="جهش‌گران و ریزش‌گران"
            sub="نمادهای پرحجم بازار فیوچرز"
            icon={<TrendingUp size={16} />}
            action={
              <div className="flex rounded-lg border border-white/10 bg-black/20 p-0.5 text-[10px]">
                <button type="button" onClick={() => setMoverTab('gainers')} className={`rounded-md px-2 py-1 font-semibold ${moverTab === 'gainers' ? 'bg-emerald-400/15 text-emerald-300' : 'text-slate-400'}`}>صعودی‌ها</button>
                <button type="button" onClick={() => setMoverTab('losers')} className={`rounded-md px-2 py-1 font-semibold ${moverTab === 'losers' ? 'bg-rose-400/15 text-rose-300' : 'text-slate-400'}`}>نزولی‌ها</button>
              </div>
            }
          />
          {!movers.data ? (
            <Skeleton className="h-[260px]" />
          ) : (
            <div className="flex flex-col divide-y divide-white/5">
              {(moverTab === 'gainers' ? movers.data.gainers : movers.data.losers).map((m, i) => {
                const t = tickers[m.symbol]
                const chg = t?.chg ?? m.chg
                const price = t?.p ?? m.price
                return (
                  <button key={m.symbol} type="button" onClick={() => go('terminal', m.symbol, '1H')} className="flex items-center gap-2.5 py-2.5 text-right transition hover:bg-white/[0.025]">
                    <span className="num w-4 text-[10px] text-slate-600">{i + 1}</span>
                    <CoinBadge symbol={m.symbol} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="num text-xs font-extrabold text-slate-100">{m.symbol}<span className="text-[9px] font-medium text-slate-500">/USDT</span></div>
                      <div className="num mt-0.5 text-[10px] text-slate-500">{fmtCompact(m.vol, 1)} حجم</div>
                    </div>
                    <div className="num text-xs font-semibold text-slate-200">{fmtPrice(price)}</div>
                    <PctPill value={chg} />
                  </button>
                )
              })}
            </div>
          )}
        </section>

        <section className="panel col-span-12 p-4 md:col-span-6 xl:col-span-4">
          <PanelHeader
            title="واچ‌لیست من"
            sub="نمادهای نشان‌شده شما · قیمت زنده"
            icon={<Star size={16} />}
            action={<span className="num chip border-white/10 bg-white/[0.04] text-slate-400">{watchlist.length} نماد</span>}
          />
          {watchlist.length === 0 ? (
            <EmptyState title="واچ‌لیست خالی است" text="در ترمینال یا اسکنر روی ستاره کنار نماد بزنید تا اینجا نمایش داده شود." icon={<Star size={20} />} />
          ) : (
            <div className="flex flex-col divide-y divide-white/5">
              {watchlist.map((s) => {
                const t = tickers[s]
                return (
                  <div key={s} className="flex items-center gap-2.5 py-2.5">
                    <button type="button" onClick={() => go('terminal', s, '1H')} className="flex min-w-0 flex-1 items-center gap-2.5 text-right">
                      <CoinBadge symbol={s} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="num text-xs font-extrabold text-slate-100">{s}<span className="text-[9px] font-medium text-slate-500">/USDT</span></div>
                        <div className="num mt-0.5 text-[10px] text-slate-500">{t ? `$${fmtPrice(t.p)}` : 'در حال دریافت...'}</div>
                      </div>
                      {t && <PctPill value={t.chg} />}
                    </button>
                    <button type="button" onClick={() => toggleWatch(s)} className="rounded-md p-1.5 text-amber-300 hover:bg-white/5" title="حذف از واچ‌لیست" aria-label="حذف از واچ‌لیست">
                      <Star size={13} fill="currentColor" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section className="panel col-span-12 flex flex-col p-4 xl:col-span-4">
          <PanelHeader title="اخبار بازار" sub="آخرین عناوین مهم کریپتو" icon={<Newspaper size={16} />} />
          {!news.data ? (
            <Skeleton className="h-[260px]" />
          ) : (
            <div className="flex max-h-[320px] flex-col divide-y divide-white/5 overflow-y-auto pe-1">
              {news.data.items.slice(0, 10).map((n) => (
                <a key={n.link} href={n.link} target="_blank" rel="noreferrer" className="group flex flex-col gap-1 py-2.5">
                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                    <span className="chip border-cyan-400/20 bg-cyan-400/10 !py-0 text-cyan-300">{n.source}</span>
                    <span className="num">{timeAgo(n.ts * 1000)}</span>
                  </div>
                  <span className="text-[12px] font-medium leading-5 text-slate-300 transition group-hover:text-cyan-300" dir="ltr" style={{ textAlign: 'left' }}>{n.title}</span>
                </a>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* funding & trending */}
      <div className="grid grid-cols-12 gap-4">
        <section className="panel col-span-12 overflow-hidden p-4 xl:col-span-8">
          <PanelHeader title="نرخ فاندینگ و موقعیت‌های باز (OI)" sub="۲۶ نماد پرحجم فیوچرز OKX · فاندینگ مثبت = سوگیری خریداران" icon={<Gauge size={16} />} />
          {!funding.data ? (
            <Skeleton className="h-[240px]" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-right">
                <thead>
                  <tr className="border-b border-white/5 text-[10px] text-slate-500">
                    <th className="pb-2 font-medium">نماد</th>
                    <th className="pb-2 font-medium">قیمت زنده</th>
                    <th className="pb-2 font-medium">فاندینگ بعدی</th>
                    <th className="pb-2 font-medium">موقعیت باز (OI)</th>
                    <th className="pb-2 font-medium">حجم ۲۴س</th>
                    <th className="pb-2 font-medium">تغییر ۲۴س</th>
                  </tr>
                </thead>
                <tbody>
                  {funding.data.items.slice(0, 9).map((f) => {
                    const t = tickers[f.symbol]
                    const fp = f.fundingPct ?? 0
                    return (
                      <tr key={f.symbol} onClick={() => go('terminal', f.symbol, '1H')} className="cursor-pointer border-b border-white/[0.04] text-xs last:border-0 hover:bg-white/[0.025]">
                        <td className="py-2.5">
                          <div className="flex items-center gap-2">
                            <CoinBadge symbol={f.symbol} size="sm" />
                            <span className="num font-bold text-slate-100">{f.symbol}</span>
                          </div>
                        </td>
                        <td className="num py-2.5 text-slate-200">{t ? `$${fmtPrice(t.p)}` : '—'}</td>
                        <td className={`num py-2.5 font-semibold ${fp > 0.01 ? 'text-emerald-300' : fp < -0.01 ? 'text-rose-300' : 'text-slate-300'}`} dir="ltr">{fmtFunding(fp)}</td>
                        <td className="num py-2.5 text-slate-300">{fmtCompact(f.oiUsd)}</td>
                        <td className="num py-2.5 text-slate-400">{t ? fmtCompact(t.vol, 1) : '—'}</td>
                        <td className="py-2.5">{t ? <PctPill value={t.chg} /> : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel col-span-12 p-4 xl:col-span-4">
          <PanelHeader title="ترندهای بازار" sub="جستجوهای داغ CoinGecko" icon={<Flame size={16} />} />
          {!overview.data ? (
            <Skeleton className="h-[240px]" />
          ) : (
            <div className="flex flex-col divide-y divide-white/5">
              {(overview.data.trending || []).slice(0, 9).map((c, i) => (
                <div key={c.id || i} className="flex items-center gap-2.5 py-2">
                  <span className="num w-4 text-[10px] text-slate-600">{i + 1}</span>
                  <CoinBadge symbol={(c.sym || '?').toUpperCase()} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-100">{c.name}</div>
                    <div className="num text-[10px] text-slate-500">{c.sym} · رتبه {c.rank ?? '—'}</div>
                  </div>
                  {c.chg24h !== null && c.chg24h !== undefined && <PctPill value={c.chg24h} />}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
