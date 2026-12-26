import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Search, Star, Table2 } from 'lucide-react'
import { api, type ScreenerRow } from '../api'
import type { GoFn } from '../App'
import { useLive } from '../store'
import { BiasBadge, CoinBadge, EmptyState, PctPill, Skeleton } from '../components/ui'
import { fmtCompact, fmtFunding, fmtPrice } from '../lib/format'

type SortKey = 's' | 'p' | 'chg' | 'vol' | 'rsi' | 'adx'

export default function Screener({ go }: { go: GoFn }) {
  const { tickers, watchlist, toggleWatch } = useLive()
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'all' | 'watch' | 'active' | 'gainers' | 'losers'>('all')
  const [sortKey, setSortKey] = useState<SortKey>('vol')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

  const screener = useQuery({
    queryKey: ['screener'],
    queryFn: () => api<{ items: ScreenerRow[]; ts: number }>('/api/screener?limit=250'),
    refetchInterval: 30_000,
  })

  const rows = useMemo(() => {
    const base = screener.data?.items || []
    const term = q.trim().toUpperCase()
    const merged = base.map((r) => {
      const t = tickers[r.s]
      return { ...r, p: t?.p ?? r.p, chg: t?.chg ?? r.chg, hi: t?.hi ?? r.hi, lo: t?.lo ?? r.lo, vol: t?.vol ?? r.vol }
    })
    const filtered = merged.filter((r) => {
      if (term && !r.s.includes(term)) return false
      if (tab === 'watch' && !watchlist.includes(r.s)) return false
      if (tab === 'active' && !(r.bias === 'LONG' || r.bias === 'SHORT')) return false
      if (tab === 'gainers' && r.chg <= 0) return false
      if (tab === 'losers' && r.chg >= 0) return false
      return true
    })
    const dir = sortDir === 'asc' ? 1 : -1
    filtered.sort((a, b) => {
      if (sortKey === 's') return a.s.localeCompare(b.s) * dir
      const av = (a[sortKey] as number | null) ?? -Infinity
      const bv = (b[sortKey] as number | null) ?? -Infinity
      return (av - bv) * dir
    })
    return filtered
  }, [screener.data, tickers, q, tab, watchlist, sortKey, sortDir])

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(k)
      setSortDir(k === 's' ? 'asc' : 'desc')
    }
  }

  const Th = ({ k, children, className = '' }: { k: SortKey; children: React.ReactNode; className?: string }) => (
    <th className={`whitespace-nowrap px-2 py-2.5 text-right text-[10px] font-medium text-slate-500 ${className}`}>
      <button type="button" onClick={() => toggleSort(k)} className={`inline-flex items-center gap-1 hover:text-slate-200 ${sortKey === k ? 'text-cyan-300' : ''}`}>
        {children}
        {sortKey === k ? (sortDir === 'asc' ? <ArrowUp size={10} /> : <ArrowDown size={10} />) : null}
      </button>
    </th>
  )

  return (
    <div className="space-y-4">
      <div className="panel flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[170px] flex-1 sm:max-w-[260px]">
          <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجوی نماد..." className="inp !py-2 !pr-9" />
        </div>
        <div className="flex flex-wrap rounded-lg border border-white/10 bg-black/20 p-0.5 text-[11px]">
          {([['all', 'همه بازار'], ['watch', 'واچ‌لیست'], ['active', 'دارای سیگنال'], ['gainers', 'صعودی'], ['losers', 'نزولی']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-md px-3 py-1.5 font-semibold ${tab === k ? 'bg-cyan-400/15 text-cyan-300' : 'text-slate-400 hover:text-slate-200'}`}>{l}</button>
          ))}
        </div>
        <span className="ms-auto flex items-center gap-1.5 text-[11px] text-slate-500">
          <Table2 size={12} /> {rows.length} نماد · قیمت‌ها زنده · ستون‌های تکنیکال هر ۳۰ ثانیه از اسکنر سرور
        </span>
      </div>

      <div className="panel overflow-hidden">
        {!screener.data ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-9" />)}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="نمادی با این فیلتر پیدا نشد" text="فیلتر را عوض کنید یا جستجو را پاک کنید." icon={<Search size={20} />} />
        ) : (
          <div className="max-h-[72vh] overflow-auto">
            <table className="w-full min-w-[900px] border-collapse text-right">
              <thead className="sticky top-0 z-10 bg-[#0a1120]/95 backdrop-blur">
                <tr className="border-b border-white/[0.07]">
                  <th className="w-9 px-2 py-2.5" />
                  <Th k="s">نماد</Th>
                  <Th k="p">قیمت زنده</Th>
                  <Th k="chg">تغییر ۲۴س</Th>
                  <Th k="vol">حجم ۲۴س</Th>
                  <Th k="rsi">RSI (۱ساعته)</Th>
                  <Th k="adx">ADX</Th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right text-[10px] font-medium text-slate-500">روند</th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right text-[10px] font-medium text-slate-500">تحلیل کانفلوئنس</th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right text-[10px] font-medium text-slate-500">فاندینگ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const watched = watchlist.includes(r.s)
                  const rsi = r.rsi
                  return (
                    <tr key={r.s} onClick={() => go('terminal', r.s, '1H')} className="cursor-pointer border-b border-white/[0.04] text-xs transition hover:bg-white/[0.03]">
                      <td className="px-2 py-2">
                        <button type="button" onClick={(e) => { e.stopPropagation(); toggleWatch(r.s) }} className={`rounded-md p-1 ${watched ? 'text-amber-300' : 'text-slate-600 hover:text-slate-300'}`} title={watched ? 'حذف از واچ‌لیست' : 'افزودن به واچ‌لیست'} aria-label="واچ‌لیست">
                          <Star size={13} fill={watched ? 'currentColor' : 'none'} />
                        </button>
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-2">
                          <CoinBadge symbol={r.s} size="sm" />
                          <div>
                            <div className="num font-bold text-slate-100">{r.s}</div>
                            <div className="num text-[9px] text-slate-600">USDT PERP</div>
                          </div>
                        </div>
                      </td>
                      <td className="num px-2 py-2 font-semibold text-slate-100">${fmtPrice(r.p)}</td>
                      <td className="px-2 py-2"><PctPill value={r.chg} /></td>
                      <td className="num px-2 py-2 text-slate-300">{fmtCompact(r.vol, 1)}</td>
                      <td className="px-2 py-2">
                        {rsi === null || rsi === undefined ? (
                          <span className="text-[10px] text-slate-600">در صف اسکن</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className={`num w-8 font-semibold ${rsi >= 70 ? 'text-rose-300' : rsi <= 30 ? 'text-emerald-300' : 'text-slate-200'}`}>{rsi.toFixed(0)}</span>
                            <div className="h-1.5 w-14 rounded-full bg-white/[0.06]" dir="ltr">
                              <div className={`h-full rounded-full ${rsi >= 70 ? 'bg-rose-400' : rsi <= 30 ? 'bg-emerald-400' : 'bg-cyan-400'}`} style={{ width: `${Math.max(4, Math.min(100, rsi))}%` }} />
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="num px-2 py-2 text-slate-300">{r.adx !== null && r.adx !== undefined ? r.adx.toFixed(0) : '—'}</td>
                      <td className="px-2 py-2 text-[11px] text-slate-400">{r.trend || '—'}</td>
                      <td className="px-2 py-2">{r.bias === 'LONG' || r.bias === 'SHORT' ? <BiasBadge bias={r.bias} /> : <span className="text-[10px] text-slate-600">—</span>}</td>
                      <td className={`num px-2 py-2 font-semibold ${(r.fundingPct ?? 0) > 0.01 ? 'text-emerald-300' : (r.fundingPct ?? 0) < -0.01 ? 'text-rose-300' : 'text-slate-400'}`} dir="ltr">{r.fundingPct !== null && r.fundingPct !== undefined ? fmtFunding(r.fundingPct) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
