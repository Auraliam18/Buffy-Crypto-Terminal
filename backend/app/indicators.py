"""Technical indicators (numpy, vectorized, no external TA dependency)."""
from __future__ import annotations

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

NaN = float("nan")


def _arr(x) -> np.ndarray:
    return np.asarray(x, dtype=float)


def sma(x, n: int) -> np.ndarray:
    x = _arr(x)
    out = np.full(len(x), NaN)
    if n <= 0 or len(x) < n:
        return out
    c = np.cumsum(np.insert(x, 0, 0.0))
    out[n - 1:] = (c[n:] - c[:-n]) / n
    return out


def ema(x, n: int) -> np.ndarray:
    x = _arr(x)
    out = np.full(len(x), NaN)
    if len(x) == 0:
        return out
    a = 2.0 / (n + 1.0)
    out[0] = x[0]
    for i in range(1, len(x)):
        out[i] = a * x[i] + (1.0 - a) * out[i - 1]
    return out


def rma(x, n: int) -> np.ndarray:
    """Wilder smoothing."""
    x = _arr(x)
    out = np.full(len(x), NaN)
    if len(x) < n:
        return out
    out[n - 1] = float(np.mean(x[:n]))
    a = 1.0 / n
    for i in range(n, len(x)):
        out[i] = a * x[i] + (1.0 - a) * out[i - 1]
    return out


def rolling_std(x, n: int) -> np.ndarray:
    x = _arr(x)
    out = np.full(len(x), NaN)
    if len(x) < n:
        return out
    out[n - 1:] = np.std(sliding_window_view(x, n), axis=-1)
    return out


def rolling_max(x, n: int) -> np.ndarray:
    x = _arr(x)
    out = np.full(len(x), NaN)
    if len(x) < n:
        return out
    out[n - 1:] = np.max(sliding_window_view(x, n), axis=-1)
    return out


def rolling_min(x, n: int) -> np.ndarray:
    x = _arr(x)
    out = np.full(len(x), NaN)
    if len(x) < n:
        return out
    out[n - 1:] = np.min(sliding_window_view(x, n), axis=-1)
    return out


def rsi(close, n: int = 14) -> np.ndarray:
    c = _arr(close)
    out = np.full(len(c), NaN)
    if len(c) <= n:
        return out
    d = np.diff(c, prepend=c[0])
    gain = np.where(d > 0, d, 0.0)
    loss = np.where(d < 0, -d, 0.0)
    ag = rma(gain, n)
    al = rma(loss, n)
    with np.errstate(divide="ignore", invalid="ignore"):
        rs = ag / al
        r = 100.0 - 100.0 / (1.0 + rs)
    r = np.where((al == 0) & (ag > 0), 100.0, r)
    out = r
    out[: n] = NaN
    return out


def macd(close, fast: int = 12, slow: int = 26, signal: int = 9):
    c = _arr(close)
    line = ema(c, fast) - ema(c, slow)
    sig = ema(line, signal)
    hist = line - sig
    return line, sig, hist


def bollinger(close, n: int = 20, k: float = 2.0):
    c = _arr(close)
    mid = sma(c, n)
    sd = rolling_std(c, n)
    up = mid + k * sd
    lo = mid - k * sd
    with np.errstate(divide="ignore", invalid="ignore"):
        pctb = (c - lo) / (up - lo)
        width = (up - lo) / mid
    return up, mid, lo, pctb, width


def true_range(high, low, close) -> np.ndarray:
    h, l, c = _arr(high), _arr(low), _arr(close)
    pc = np.roll(c, 1)
    pc[0] = c[0]
    tr = np.maximum(h - l, np.maximum(np.abs(h - pc), np.abs(l - pc)))
    return tr


def atr(high, low, close, n: int = 14) -> np.ndarray:
    return rma(true_range(high, low, close), n)


def stochastic(high, low, close, k_period: int = 14, k_smooth: int = 3, d_smooth: int = 3):
    h, l, c = _arr(high), _arr(low), _arr(close)
    hh = rolling_max(h, k_period)
    ll = rolling_min(l, k_period)
    with np.errstate(divide="ignore", invalid="ignore"):
        raw = 100.0 * (c - ll) / (hh - ll)
    k = sma(np.nan_to_num(raw, nan=50.0), k_smooth)
    k[: k_period - 1] = NaN
    d = sma(np.nan_to_num(k, nan=50.0), d_smooth)
    d[: k_period + k_smooth - 2] = NaN
    return k, d


def adx(high, low, close, n: int = 14):
    h, l, c = _arr(high), _arr(low), _arr(close)
    ph = np.roll(h, 1)
    pl = np.roll(l, 1)
    ph[0] = h[0]
    pl[0] = l[0]
    up = h - ph
    dn = pl - l
    plus_dm = np.where((up > dn) & (up > 0), up, 0.0)
    minus_dm = np.where((dn > up) & (dn > 0), dn, 0.0)
    tr = rma(true_range(h, l, c), n)
    pdi = 100.0 * rma(plus_dm, n) / np.where(tr == 0, np.nan, tr)
    mdi = 100.0 * rma(minus_dm, n) / np.where(tr == 0, np.nan, tr)
    with np.errstate(divide="ignore", invalid="ignore"):
        dx = 100.0 * np.abs(pdi - mdi) / (pdi + mdi)
    adx_line = rma(np.nan_to_num(dx, nan=0.0), n)
    return adx_line, pdi, mdi


def supertrend(high, low, close, period: int = 10, mult: float = 3.0):
    h, l, c = _arr(high), _arr(low), _arr(close)
    n = len(c)
    a = atr(h, l, c, period)
    hl2 = (h + l) / 2.0
    basic_up = hl2 + mult * a
    basic_dn = hl2 - mult * a
    line = np.full(n, NaN)
    direction = np.zeros(n, dtype=float)
    up = np.full(n, NaN)
    dn = np.full(n, NaN)
    start = period
    for i in range(start, n):
        if i == start:
            up[i], dn[i] = basic_up[i], basic_dn[i]
            direction[i] = 1.0 if c[i] >= hl2[i] else -1.0
            line[i] = dn[i] if direction[i] > 0 else up[i]
            continue
        prev_up, prev_dn = up[i - 1], dn[i - 1]
        up[i] = basic_up[i] if (np.isnan(prev_up) or basic_up[i] < prev_up or c[i - 1] > prev_up) else prev_up
        dn[i] = basic_dn[i] if (np.isnan(prev_dn) or basic_dn[i] > prev_dn or c[i - 1] < prev_dn) else prev_dn
        if direction[i - 1] > 0:
            direction[i] = -1.0 if c[i] < dn[i - 1] else 1.0
        else:
            direction[i] = 1.0 if c[i] > up[i - 1] else -1.0
        line[i] = dn[i] if direction[i] > 0 else up[i]
    return line, direction


def vwap(high, low, close, vol, times, intraday: bool = True, window: int = 20) -> np.ndarray:
    h, l, c, v = _arr(high), _arr(low), _arr(close), _arr(vol)
    tp = (h + l + c) / 3.0
    out = np.full(len(c), NaN)
    if len(c) == 0:
        return out
    if not intraday:
        pv = sma(tp * v, window) / sma(v, window)
        return pv
    day = None
    cpv = 0.0
    cv = 0.0
    for i in range(len(c)):
        d = int(times[i]) // 86400
        if d != day:
            day = d
            cpv = 0.0
            cv = 0.0
        cpv += tp[i] * v[i]
        cv += v[i]
        out[i] = cpv / cv if cv > 0 else tp[i]
    return out


def obv(close, vol) -> np.ndarray:
    c, v = _arr(close), _arr(vol)
    d = np.sign(np.diff(c, prepend=c[0]))
    return np.cumsum(d * v)


def donchian(high, low, n: int = 20):
    """Returns previous-bar channel (excludes current bar)."""
    h, l = _arr(high), _arr(low)
    hi = rolling_max(h, n)
    lo = rolling_min(l, n)
    out_hi = np.full(len(h), NaN)
    out_lo = np.full(len(l), NaN)
    out_hi[1:] = hi[:-1]
    out_lo[1:] = lo[:-1]
    return out_hi, out_lo


def cci(high, low, close, n: int = 20) -> np.ndarray:
    h, l, c = _arr(high), _arr(low), _arr(close)
    tp = (h + l + c) / 3.0
    m = sma(tp, n)
    out = np.full(len(c), NaN)
    if len(c) < n:
        return out
    w = sliding_window_view(tp, n)
    md = np.mean(np.abs(w - m[n - 1:][:, None]), axis=-1)
    with np.errstate(divide="ignore", invalid="ignore"):
        out[n - 1:] = (tp[n - 1:] - m[n - 1:]) / (0.015 * md)
    return out
