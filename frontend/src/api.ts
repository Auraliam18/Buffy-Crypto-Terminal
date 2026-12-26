export type Ticker = { s: string; p: number; chg: number; vol: number; hi: number; lo: number }

export type Vote = {
  key: string; name: string; side: number; strength: number; weight: number; impact: number; text: string
}

export type Levels = { entry: number; sl: number; tp1: number; tp2: number; tp3: number; rr?: number; atr?: number }

export type Htf = { tf: string; side: number; label: string; rsi?: number | null; adx?: number | null } | null

export type Snapshot = Record<string, number | null>

export type Analysis = {
  symbol: string; tf: string; instId: string
  bias: 'LONG' | 'SHORT' | 'NEUTRAL'; side: number
  score: number; confidence: number; dominance: number; alignment: number
  is_signal: boolean; trend: string; price: number; bar: number
  votes: Vote[]; levels: Levels | null; snapshot: Snapshot; htf: Htf
  votes_long: number; votes_short: number
  activeSignal?: Signal | null; createdSignal?: Signal; updated_at?: number; method?: string
}

export type SignalReason = { key?: string; name: string; text: string; strength?: number | null; impact?: number | null }

export type Signal = {
  id: string; symbol: string; instId: string; side: 'LONG' | 'SHORT'; tf: string
  confidence: number; score: number; dominance?: number | null
  entry: number; sl: number; tp1: number; tp2: number; tp3: number; riskPct: number; atr?: number | null
  reasons: SignalReason[]
  conflicts?: SignalReason[]
  htf: Htf; trend?: string; snapshot?: Snapshot
  created_at: number; bar?: number; status: 'ACTIVE' | 'CLOSED'; outcome: string | null
  stage: number; tp1_hit: boolean; tp2_hit: boolean; tp3_hit: boolean
  closed_at: number | null; final_r: number | null; pnl_pct: number | null; exit_price: number | null
  expires_at: number; last_price?: number; closeReason?: string; updated_at?: number
}

export type SignalStats = {
  total: number; active: number; closed: number; wins: number; losses: number
  winRate: number | null; totalR: number; today: number; avgConfidence: number | null
  byTf: Record<string, { total: number; active: number; wins: number; losses: number }>
}

export type Overview = {
  ts: number; mcap: number | null; mcapChange: number | null; volume: number | null
  btcDom: number | null; ethDom: number | null; coins: number | null
  fng: { value: number; label: string; history: { v: number; t: number; label: string }[] }
  breadth: { up: number; down: number; pctUp: number }
  avgChange: number | null
}

export type TopCoin = {
  id: string; sym: string; name: string; price: number | null; mcap: number | null; rank: number | null
  vol: number | null; chg1h: number | null; chg24h: number | null; chg7d: number | null; chg30d: number | null; athChg: number | null
}

export type TrendingCoin = { id: string; name: string; sym: string; rank: number | null; price: number | null; chg24h: number | null }

export type NewsItem = { title: string; link: string; source: string; ts: number }

export type FundingItem = { symbol: string; instId: string; fundingPct?: number; nextFundingTime?: number; oiUsd?: number; oiCcy?: number }

export type Mover = { symbol: string; price: number; chg: number; vol: number }

export type ScreenerRow = {
  s: string; instId: string; p: number; chg: number; hi: number; lo: number; vol: number
  rsi: number | null; adx: number | null; trend: string | null; bias: string | null
  score: number | null; confidence: number | null; fundingPct: number | null; oiUsd: number | null
}

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number }

export type CandleResponse = {
  symbol: string; tf: string; candles: Candle[]
  ind: {
    ema20: (number | null)[]; ema50: (number | null)[]; ema200: (number | null)[]
    bb_up: (number | null)[]; bb_mid: (number | null)[]; bb_lo: (number | null)[]
    supertrend: (number | null)[]; st_dir: number[]; vwap: (number | null)[]
    rsi: (number | null)[]; macd: (number | null)[]; macd_sig: (number | null)[]; macd_hist: (number | null)[]
    stoch_k: (number | null)[]; stoch_d: (number | null)[]; vol_ma: (number | null)[]
  }
  fundingPct?: number | null; oiUsd?: number | null; ts: number
}

export type MtfItem = {
  tf: string; bias?: 'LONG' | 'SHORT' | 'NEUTRAL'; side?: number; score?: number; confidence?: number
  trend?: string; rsi?: number | null; adx?: number | null; price?: number; error?: string
}

export type OrderbookLevel = { p: number; q: number; usd: number; cum: number }
export type Orderbook = { symbol: string; instId: string; bids: OrderbookLevel[]; asks: OrderbookLevel[]; spreadPct: number | null; ts: number }

export type Alert = {
  id: string; symbol: string; direction: 'above' | 'below'; price: number; note: string
  created_at: number; triggered_at: number | null; triggered_price: number | null; active: boolean
}

export type Trade = {
  n: number; side: 'LONG' | 'SHORT'; entry: number; exit: number; sl: number; tp: number
  r: number; pnl: number; pnl_pct: number; reason: string; conf: number
  open_time: number; close_time: number; equity: number; bars: number
}

export type BacktestResult = {
  symbol: string; tf: string; strategy: string; strategyLabel: string; bars: number; from: number; to: number
  capital: number; riskPct: number; fee: number; target: string
  stats: {
    trades: number; wins: number; losses: number; winRate: number | null; netPnl: number
    netReturnPct: number; maxDrawdownPct: number; profitFactor: number | null; avgR: number
    sharpe: number | null; finalEquity: number; longs: number; shorts: number
    bestR: number | null; worstR: number | null; buyHoldPct: number | null
  }
  equityCurve: { t: number; v: number }[]
  trades: Trade[]
  candles: { t: number; c: number }[]
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } })
  if (!r.ok) {
    let msg = r.statusText
    try {
      const j = await r.json()
      msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail || j)
    } catch {
      /* ignore */
    }
    throw new Error(msg || `HTTP ${r.status}`)
  }
  return r.json() as Promise<T>
}
