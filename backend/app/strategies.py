"""Multi-strategy confluence engine: 9 independent strategy voters + aggregation."""
from __future__ import annotations

import math
from typing import Any

import numpy as np

from . import indicators as ta

TF_SECONDS = {
    "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800,
    "1H": 3600, "2H": 7200, "4H": 14400, "6H": 21600, "12H": 43200,
    "1D": 86400, "1W": 604800,
}
HTF_MAP = {"1m": "5m", "3m": "15m", "5m": "15m", "15m": "1H", "30m": "4H", "1H": "4H", "2H": "1D", "4H": "1D", "6H": "1D", "12H": "1D", "1D": "1W", "1W": None}

WARMUP = 200

STRATEGY_NAMES = {
    "trend_ema": "روند EMA",
    "supertrend": "سوپرترند",
    "macd": "مکدی",
    "rsi": "RSI و دایورجنس",
    "stoch": "استوکاستیک",
    "bollinger": "بولینگر",
    "breakout": "شکست حجمی",
    "adx": "ADX / DI",
    "vwap": "VWAP",
}
BASE_WEIGHTS = {
    "trend_ema": 1.3, "supertrend": 1.2, "macd": 1.0, "rsi": 1.0, "stoch": 0.8,
    "bollinger": 0.9, "breakout": 1.1, "adx": 1.0, "vwap": 0.8,
}
STRATEGY_ORDER = list(BASE_WEIGHTS.keys())


def _f(x) -> float:
    try:
        v = float(x)
        return v if math.isfinite(v) else float("nan")
    except Exception:
        return float("nan")


def build_pack(candles: list[dict], tf: str) -> dict[str, Any]:
    o = np.array([c["o"] for c in candles], dtype=float)
    h = np.array([c["h"] for c in candles], dtype=float)
    l = np.array([c["l"] for c in candles], dtype=float)
    c = np.array([c["c"] for c in candles], dtype=float)
    v = np.array([c["v"] for c in candles], dtype=float)
    t = np.array([int(c["t"]) for c in candles], dtype=int)

    e20, e50, e200 = ta.ema(c, 20), ta.ema(c, 50), ta.ema(c, 200)
    up, mid, lo, pctb, width = ta.bollinger(c, 20, 2.0)
    macd_l, macd_s, macd_h = ta.macd(c)
    k, d = ta.stochastic(h, l, c)
    adx_l, pdi, mdi = ta.adx(h, l, c)
    st_line, st_dir = ta.supertrend(h, l, c)
    vol_ma = ta.sma(v, 20)
    don_hi, don_lo = ta.donchian(h, l, 20)
    vw = ta.vwap(h, l, c, v, t, intraday=TF_SECONDS.get(tf, 3600) < 86400, window=20)
    return {
        "tf": tf, "o": o, "h": h, "l": l, "c": c, "v": v, "t": t, "n": len(c),
        "e20": e20, "e50": e50, "e200": e200,
        "bb_up": up, "bb_mid": mid, "bb_lo": lo, "bb_pctb": pctb, "bb_width": width,
        "macd": macd_l, "macd_sig": macd_s, "macd_hist": macd_h,
        "rsi": ta.rsi(c, 14),
        "stoch_k": k, "stoch_d": d,
        "adx": adx_l, "pdi": pdi, "mdi": mdi,
        "st_line": st_line, "st_dir": st_dir,
        "vol_ma": vol_ma, "don_hi": don_hi, "don_lo": don_lo,
        "vwap": vw, "obv": ta.obv(c, v),
        "atr": ta.atr(h, l, c, 14), "cci": ta.cci(h, l, c, 20),
    }


# ----------------------------------------------------------------------------
# Strategy voters: (side, strength, text)  side: 1 long / -1 short / 0 neutral
# ----------------------------------------------------------------------------

def v_trend_ema(p, i):
    e20, e50, e200, c = p["e20"][i], p["e50"][i], p["e200"][i], p["c"][i]
    if not all(math.isfinite(x) for x in (e20, e50, e200, c)):
        return 0, 0.0, "داده کافی برای EMA نیست"
    j = max(0, i - 3)
    slope = e20 - p["e20"][j]
    if e20 > e50 > e200 and c > e20:
        s = 0.66 + (0.14 if slope > 0 else 0.0)
        return 1, min(s, 0.95), "آرایش کامل صعودی EMA (۲۰ > ۵۰ > ۲۰۰)"
    if e20 < e50 < e200 and c < e20:
        s = 0.66 + (0.14 if slope < 0 else 0.0)
        return -1, min(s, 0.95), "آرایش کامل نزولی EMA (۲۰ < ۵۰ < ۲۰۰)"
    if e20 > e50 and c > e20:
        s = 0.46 + (0.08 if slope > 0 else 0.0)
        return 1, s, "روند کوتاه‌مدت صعودی؛ EMA20 بالای EMA50"
    if e20 < e50 and c < e20:
        s = 0.46 + (0.08 if slope < 0 else 0.0)
        return -1, s, "روند کوتاه‌مدت نزولی؛ EMA20 زیر EMA50"
    if c > e200 and e20 > e50:
        return 1, 0.3, "قیمت بالای EMA200 با ساختار صعودی"
    if c < e200 and e20 < e50:
        return -1, 0.3, "قیمت زیر EMA200 با ساختار نزولی"
    return 0, 0.0, "بدون سیگنال واضح روند"


def v_supertrend(p, i):
    d, dp = p["st_dir"][i], p["st_dir"][i - 1] if i > 0 else 0.0
    if d == 0 or not math.isfinite(p["st_line"][i]):
        return 0, 0.0, "داده کافی برای سوپرترند نیست"
    if d > 0 and dp < 0:
        return 1, 0.9, "فلیپ سوپرترند به صعودی"
    if d < 0 and dp > 0:
        return -1, 0.9, "فلیپ سوپرترند به نزولی"
    if d > 0:
        return 1, 0.5, "قیمت بالای خط سوپرترند صعودی"
    return -1, 0.5, "قیمت زیر خط سوپرترند نزولی"


def v_macd(p, i):
    m, s, h = p["macd"][i], p["macd_sig"][i], p["macd_hist"][i]
    mp, sp, hp = p["macd"][i - 1], p["macd_sig"][i - 1], p["macd_hist"][i - 1]
    if not all(math.isfinite(x) for x in (m, s, h, mp, sp, hp)):
        return 0, 0.0, "داده کافی برای مکدی نیست"
    if m > s and mp <= sp:
        return 1, 0.86, "کراس صعودی مکدی (خط سیگنال)"
    if m < s and mp >= sp:
        return -1, 0.86, "کراس نزولی مکدی (خط سیگنال)"
    if m > s and h > 0:
        if h > hp:
            return 1, 0.58, "مکدی صعودی با هیستوگرام فزاینده"
        return 1, 0.34, "مکدی در ناحیه مثبت"
    if m < s and h < 0:
        if h < hp:
            return -1, 0.58, "مکدی نزولی با هیستوگرام فزاینده"
        return -1, 0.34, "مکدی در ناحیه منفی"
    return 0, 0.0, "مکدی خنثی"


def _divergence(p, i, kind: str) -> bool:
    if i < 40:
        return False
    r = p["rsi"]
    if kind == "bull":
        seg = p["l"][i - 30:i - 9]
        if len(seg) == 0:
            return False
        j = int(np.argmin(seg)) + (i - 30)
        recent_min = float(np.min(p["l"][i - 7:i + 1]))
        return bool(recent_min <= p["l"][i] + 1e-12 and p["l"][i] < p["l"][j] * 0.998 and math.isfinite(r[j]) and r[i] > r[j] + 2.0 and r[i] < 52)
    seg = p["h"][i - 30:i - 9]
    if len(seg) == 0:
        return False
    j = int(np.argmax(seg)) + (i - 30)
    recent_max = float(np.max(p["h"][i - 7:i + 1]))
    return bool(recent_max <= p["h"][i] + 1e-12 and p["h"][i] > p["h"][j] * 1.002 and math.isfinite(r[j]) and r[i] < r[j] - 2.0 and r[i] > 48)


def v_rsi(p, i):
    r, rp, r2 = p["rsi"][i], p["rsi"][i - 1], p["rsi"][i - 2] if i >= 2 else p["rsi"][i - 1]
    if not all(math.isfinite(x) for x in (r, rp, r2)):
        return 0, 0.0, "داده کافی برای RSI نیست"
    if _divergence(p, i, "bull"):
        return 1, 0.82, "دایورجنس صعودی RSI (کف پایین‌تر قیمت، کف بالاتر RSI)"
    if _divergence(p, i, "bear"):
        return -1, 0.82, "دایورجنس نزولی RSI (سقف بالاتر قیمت، سقف پایین‌تر RSI)"
    if r < 32 and r > rp:
        return 1, 0.56, "بازگشت RSI از ناحیه اشباع فروش"
    if 52 <= r <= 70 and r > rp and r > r2:
        return 1, 0.5, "مومنتوم صعودی RSI"
    if r > 68 and r < rp:
        return -1, 0.46, "افت RSI از ناحیه اشباع خرید"
    if 30 <= r <= 48 and r < rp and r < r2:
        return -1, 0.5, "مومنتوم نزولی RSI"
    if r >= 70:
        return 1, 0.22, "RSI در اشباع خرید (احتیاط)"
    if r <= 30:
        return -1, 0.22, "RSI در اشباع فروش (احتیاط)"
    return 0, 0.0, "RSI خنثی"


def v_stoch(p, i):
    k, d, kp, dp = p["stoch_k"][i], p["stoch_d"][i], p["stoch_k"][i - 1], p["stoch_d"][i - 1]
    if not all(math.isfinite(x) for x in (k, d, kp, dp)):
        return 0, 0.0, "داده کافی برای استوکاستیک نیست"
    if k < 25 and kp <= dp and k > d:
        return 1, 0.8, "کراس صعودی استوکاستیک در اشباع فروش"
    if k > 75 and kp >= dp and k < d:
        return -1, 0.8, "کراس نزولی استوکاستیک در اشباع خرید"
    if k > d and k > kp and k < 82:
        return 1, 0.4, "استوکاستیک در حال صعود"
    if k < d and k < kp and k > 18:
        return -1, 0.4, "استوکاستیک در حال نزول"
    return 0, 0.0, "استوکاستیک خنثی"


def v_bollinger(p, i):
    c, cp, o = p["c"][i], p["c"][i - 1], p["o"][i]
    up, lo, mid = p["bb_up"][i], p["bb_lo"][i], p["bb_mid"][i]
    up_p, lo_p = p["bb_up"][i - 1], p["bb_lo"][i - 1]
    if not all(math.isfinite(x) for x in (up, lo, mid, up_p, lo_p)):
        return 0, 0.0, "داده کافی برای بولینگر نیست"
    if c > up and cp <= up_p:
        return 1, 0.8, "شکست باند بالایی بولینگر"
    if c < lo and cp >= lo_p:
        return -1, 0.8, "شکست باند پایینی بولینگر"
    start = max(0, i - 60)
    w = p["bb_width"][start:i + 1]
    w = w[np.isfinite(w)]
    squeeze = len(w) > 20 and p["bb_width"][i] <= np.percentile(w, 25)
    if squeeze and c > mid:
        return 1, 0.46, "فشردگی باندهای بولینگر و حرکت به سمت باند بالا"
    if squeeze and c < mid:
        return -1, 0.46, "فشردگی باندهای بولینگر و حرکت به سمت باند پایین"
    if c < lo and c > o:
        return 1, 0.44, "بازگشت صعودی از باند پایین بولینگر"
    if c > up and c < o:
        return -1, 0.44, "بازگشت نزولی از باند بالایی بولینگر"
    return 0, 0.0, "قیمت داخل باندهای بولینگر"


def v_breakout(p, i):
    c, vol, vma = p["c"][i], p["v"][i], p["vol_ma"][i]
    dh, dl = p["don_hi"][i], p["don_lo"][i]
    if not all(math.isfinite(x) for x in (vma, dh, dl)) or vma <= 0:
        return 0, 0.0, "داده کافی برای شکست حجمی نیست"
    vr = vol / vma
    if c > dh and vr >= 1.4:
        return 1, min(0.95, 0.68 + 0.1 * min(vr, 2.0)), f"شکست سقف ۲۰ کندل با حجم {vr:.1f} برابری"
    if c < dl and vr >= 1.4:
        return -1, min(0.95, 0.68 + 0.1 * min(vr, 2.0)), f"شکست کف ۲۰ کندل با حجم {vr:.1f} برابری"
    ob = p["obv"]
    if i >= 5 and math.isfinite(p["e20"][i]):
        if c > p["e20"][i] and ob[i] > ob[i - 5] and vr >= 1.0:
            return 1, 0.36, "تایید حجمی OBV صعودی"
        if c < p["e20"][i] and ob[i] < ob[i - 5] and vr >= 1.0:
            return -1, 0.36, "تایید حجمی OBV نزولی"
    return 0, 0.0, "حجم و کانال دونچیان بدون شکست"


def v_adx(p, i):
    a, ap, pdi, mdi = p["adx"][i], p["adx"][i - 1], p["pdi"][i], p["mdi"][i]
    if not all(math.isfinite(x) for x in (a, ap, pdi, mdi)):
        return 0, 0.0, "داده کافی برای ADX نیست"
    if a > 25 and pdi > mdi:
        return 1, min(0.92, 0.56 + (0.16 if a > ap else 0.0) + (0.1 if a > 40 else 0.0)), f"روند صعودی قوی (ADX {a:.0f})"
    if a > 25 and mdi > pdi:
        return -1, min(0.92, 0.56 + (0.16 if a > ap else 0.0) + (0.1 if a > 40 else 0.0)), f"روند نزولی قوی (ADX {a:.0f})"
    if a > 18 and pdi > mdi:
        return 1, 0.3, "روند ضعیف صعودی (+DI بالای -DI)"
    if a > 18 and mdi > pdi:
        return -1, 0.3, "روند ضعیف نزولی (-DI بالای +DI)"
    return 0, 0.0, "بازار بدون روند مشخص"


def v_vwap(p, i):
    c, cp = p["c"][i], p["c"][i - 1]
    v, vp = p["vwap"][i], p["vwap"][i - 1]
    v2 = p["vwap"][max(0, i - 2)]
    if not all(math.isfinite(x) for x in (v, vp, v2)):
        return 0, 0.0, "داده کافی برای VWAP نیست"
    if c > v and cp <= vp:
        return 1, 0.78, "کراس قیمت به بالای VWAP"
    if c < v and cp >= vp:
        return -1, 0.78, "کراس قیمت به زیر VWAP"
    if c > v and v > v2:
        return 1, 0.38, "قیمت بالای VWAP با شیب صعودی"
    if c < v and v < v2:
        return -1, 0.38, "قیمت زیر VWAP با شیب نزولی"
    return 0, 0.0, "قیمت حول VWAP"


VOTERS = {
    "trend_ema": v_trend_ema, "supertrend": v_supertrend, "macd": v_macd, "rsi": v_rsi,
    "stoch": v_stoch, "bollinger": v_bollinger, "breakout": v_breakout, "adx": v_adx, "vwap": v_vwap,
}


def _weights_for(p, i) -> dict[str, float]:
    a = p["adx"][i] if i < len(p["adx"]) else float("nan")
    w = dict(BASE_WEIGHTS)
    if math.isfinite(a):
        if a > 25:
            for k in ("trend_ema", "supertrend", "adx", "breakout"):
                w[k] *= 1.25
            for k in ("bollinger", "stoch"):
                w[k] *= 0.78
        elif a < 18:
            for k in ("bollinger", "stoch", "rsi"):
                w[k] *= 1.2
            for k in ("trend_ema", "supertrend"):
                w[k] *= 0.82
    return w


def evaluate(p: dict, i: int) -> dict[str, Any]:
    """Evaluate all strategies at bar i and aggregate confluence."""
    w = _weights_for(p, i)
    weights = w
    total = sum(weights.values())
    votes = []
    bull = bear = 0.0
    counts = {1: 0, -1: 0}
    for key in STRATEGY_ORDER:
        side, strength, text = VOTERS[key](p, i)
        strength = float(strength)
        eff = weights[key] * strength
        votes.append({"key": key, "name": STRATEGY_NAMES[key], "side": int(side), "strength": round(strength, 3), "weight": round(weights[key], 2), "impact": round(eff, 3), "text": text})
        if side == 1:
            bull += eff
            counts[1] += 1
        elif side == -1:
            bear += eff
            counts[-1] += 1
    diff = bull - bear
    dom = max(bull, bear) / total if total else 0.0
    align = abs(diff) / (bull + bear) if (bull + bear) > 1e-9 else 0.0
    side = 1 if diff > 0 else (-1 if diff < 0 else 0)
    scount = counts.get(side, 0)
    is_signal = bool(side != 0 and dom >= 0.40 and align >= 0.56 and scount >= 3)
    conf = int(max(35, min(95, round(dom * 118 + align * 18 + scount * 2.0))))
    score = int(max(-100, min(100, round(diff / total * 100 * 2.1))))

    atr_v = _f(p["atr"][i])
    price = _f(p["c"][i])
    levels = None
    if side != 0 and math.isfinite(atr_v) and price > 0:
        risk = 1.5 * atr_v
        risk = max(risk, price * 0.0035)
        risk = min(risk, price * 0.03)
        if side == 1:
            levels = {"entry": price, "sl": price - risk, "tp1": price + risk, "tp2": price + 1.8 * risk, "tp3": price + 3.0 * risk}
        else:
            levels = {"entry": price, "sl": price + risk, "tp1": price - risk, "tp2": price - 1.8 * risk, "tp3": price - 3.0 * risk}
        levels = {k: round_price(v) for k, v in levels.items()}
        levels["rr"] = 1.8
        levels["atr"] = atr_v

    snap = {
        "price": price,
        "rsi": _f(p["rsi"][i]),
        "macd_hist": _f(p["macd_hist"][i]),
        "adx": _f(p["adx"][i]),
        "pdi": _f(p["pdi"][i]),
        "mdi": _f(p["mdi"][i]),
        "atr": atr_v,
        "atr_pct": (atr_v / price * 100.0) if (math.isfinite(atr_v) and price > 0) else float("nan"),
        "ema20": _f(p["e20"][i]), "ema50": _f(p["e50"][i]), "ema200": _f(p["e200"][i]),
        "stoch_k": _f(p["stoch_k"][i]), "stoch_d": _f(p["stoch_d"][i]),
        "bb_width": _f(p["bb_width"][i]), "bb_pctb": _f(p["bb_pctb"][i]),
        "vwap": _f(p["vwap"][i]),
        "vol_ratio": _f(p["v"][i] / p["vol_ma"][i]) if (i < len(p["vol_ma"]) and math.isfinite(p["vol_ma"][i]) and p["vol_ma"][i] > 0) else float("nan"),
        "cci": _f(p["cci"][i]),
        "supertrend_dir": int(p["st_dir"][i]) if math.isfinite(p["st_dir"][i]) else 0,
    }
    snap = {k: (None if isinstance(v, float) and not math.isfinite(v) else v) for k, v in snap.items()}

    trend = "صعودی" if (side == 1 and dom >= 0.26) else ("نزولی" if (side == -1 and dom >= 0.26) else "خنثی")
    return {
        "side": side, "bias": "LONG" if (is_signal and side == 1) else ("SHORT" if (is_signal and side == -1) else "NEUTRAL"),
        "is_signal": is_signal, "score": score, "confidence": conf, "dominance": round(dom, 3),
        "alignment": round(align, 3), "bull": round(bull, 3), "bear": round(bear, 3),
        "votes_long": counts[1], "votes_short": counts[-1], "votes": votes,
        "levels": levels, "snapshot": snap, "trend": trend, "bar": int(p["t"][i]), "price": price,
    }


def round_price(p: float) -> float:
    if p >= 100:
        return round(p, 2)
    if p >= 1:
        return round(p, 4)
    if p >= 0.01:
        return round(p, 5)
    if p >= 0.0001:
        return round(p, 6)
    return float(f"{p:.4g}")


def htf_bias(p: dict) -> dict[str, Any]:
    """Higher-timeframe trend bias from EMA50/EMA200 + ADX."""
    i = p["n"] - 1
    c = _f(p["c"][i]); e50 = _f(p["e50"][i]); e200 = _f(p["e200"][i]); a = _f(p["adx"][i])
    r = _f(p["rsi"][i])
    if not all(math.isfinite(x) for x in (c, e50, e200)):
        return {"side": 0, "label": "نامشخص", "rsi": None, "adx": None}
    if c > e50 and e50 > e200:
        side = 1
    elif c < e50 and e50 < e200:
        side = -1
    elif c > e50 and c > e200:
        side = 1
    elif c < e50 and c < e200:
        side = -1
    else:
        side = 0
    return {
        "side": side, "label": "صعودی" if side == 1 else ("نزولی" if side == -1 else "خنثی"),
        "rsi": round(r, 1) if math.isfinite(r) else None,
        "adx": round(a, 1) if math.isfinite(a) else None,
    }


def indicator_series(p: dict) -> dict[str, list]:
    """Serializable indicator arrays for the chart (null for warmup NaN)."""
    def arr(a):
        return [None if (isinstance(v, float) and not math.isfinite(v)) else (round(float(v), 8) if isinstance(v, (float, np.floating)) else v) for v in a]
    return {
        "ema20": arr(p["e20"]), "ema50": arr(p["e50"]), "ema200": arr(p["e200"]),
        "bb_up": arr(p["bb_up"]), "bb_mid": arr(p["bb_mid"]), "bb_lo": arr(p["bb_lo"]),
        "supertrend": arr(p["st_line"]), "st_dir": [int(x) for x in p["st_dir"]],
        "vwap": arr(p["vwap"]),
        "rsi": arr(p["rsi"]), "macd": arr(p["macd"]), "macd_sig": arr(p["macd_sig"]), "macd_hist": arr(p["macd_hist"]),
        "stoch_k": arr(p["stoch_k"]), "stoch_d": arr(p["stoch_d"]),
        "vol_ma": arr(p["vol_ma"]),
    }
