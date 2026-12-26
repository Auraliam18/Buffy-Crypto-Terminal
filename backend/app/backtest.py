"""Walk-forward backtester using the same strategy engine as live signals."""
from __future__ import annotations

import math
from typing import Any

import numpy as np

from . import strategies as st

STRATEGY_LABELS = {"confluence": "کانفلوئنس (همه استراتژی‌ها)", **st.STRATEGY_NAMES}


def _target_levels(side: int, price: float, atr_v: float) -> dict[str, float] | None:
    if not math.isfinite(atr_v) or price <= 0:
        return None
    risk = max(1.5 * atr_v, price * 0.0035)
    risk = min(risk, price * 0.03)
    if side == 1:
        lv = {"entry": price, "sl": price - risk, "tp1": price + risk, "tp2": price + 1.8 * risk, "tp3": price + 3.0 * risk}
    else:
        lv = {"entry": price, "sl": price + risk, "tp1": price - risk, "tp2": price - 1.8 * risk, "tp3": price - 3.0 * risk}
    lv["r_unit"] = risk
    return lv


def _candidate(p: dict, i: int, strategy: str) -> dict[str, Any] | None:
    atr_v = float(p["atr"][i]) if math.isfinite(p["atr"][i]) else float("nan")
    price = float(p["c"][i])
    if strategy == "confluence":
        res = st.evaluate(p, i)
        if res["is_signal"] and res["side"] != 0:
            lv = _target_levels(res["side"], price, atr_v)
            if lv:
                return {"side": res["side"], "conf": res["confidence"], "levels": lv}
        return None
    fn = st.VOTERS.get(strategy)
    if not fn:
        return None
    side, strength, _ = fn(p, i)
    if side == 0 or strength < 0.6:
        return None
    lv = _target_levels(side, price, atr_v)
    if not lv:
        return None
    return {"side": side, "conf": int(strength * 100), "levels": lv}


async def run_backtest(
    provider, base: str, tf: str, strategy: str = "confluence", bars: int = 600,
    capital: float = 10000.0, risk_pct: float = 1.0, fee: float = 0.0005,
    target: str = "tp2", max_hold: int = 48,
) -> dict[str, Any]:
    target = target if target in ("tp1", "tp2", "tp3") else "tp2"
    bars = max(300, min(int(bars), 1000))
    candles = await provider.history(base, tf, bars)
    if len(candles) < 260:
        raise ValueError("تعداد کندل تاریخی کافی نیست")
    pack = st.build_pack(candles, tf)
    n = pack["n"]
    warm = min(st.WARMUP, n - 80) if n > 300 else 120
    warm = max(warm, 60)

    trades: list[dict[str, Any]] = []
    curve: list[dict[str, Any]] = [{"t": int(pack["t"][warm]), "v": round(capital, 2)}]
    equity = float(capital)
    peak = equity
    max_dd = 0.0
    open_trade: dict[str, Any] | None = None
    i = warm
    while i < n:
        if open_trade is None:
            cand = _candidate(pack, i, strategy)
            if cand and i < n - 2:
                t = cand["levels"]
                open_trade = {
                    "side": cand["side"], "entry_i": i, "entry": t["entry"], "sl": t["sl"],
                    "tp": t[target], "r_unit": t["r_unit"], "conf": cand["conf"],
                    "open_time": int(pack["t"][i]),
                }
            i += 1
            continue
        t = open_trade
        hi, lo = float(pack["h"][i]), float(pack["l"][i])
        long = t["side"] == 1
        hit_sl = lo <= t["sl"] if long else hi >= t["sl"]
        hit_tp = hi >= t["tp"] if long else lo <= t["tp"]
        exit_price = None
        reason = ""
        if hit_sl:
            exit_price, reason = t["sl"], "SL"
        elif hit_tp:
            exit_price, reason = t["tp"], "TP"
        elif i - t["entry_i"] >= max_hold:
            exit_price, reason = float(pack["c"][i]), "TIME"
        if exit_price is not None:
            move = (exit_price - t["entry"]) if long else (t["entry"] - exit_price)
            r_gross = move / t["r_unit"]
            fee_r = fee * 2.0 * t["entry"] / t["r_unit"]
            r_net = r_gross - fee_r
            pnl = equity * (risk_pct / 100.0) * r_net
            equity += pnl
            peak = max(peak, equity)
            dd = (peak - equity) / peak * 100.0 if peak > 0 else 0.0
            max_dd = max(max_dd, dd)
            trades.append({
                "n": len(trades) + 1,
                "side": "LONG" if long else "SHORT",
                "entry": st.round_price(t["entry"]),
                "exit": st.round_price(exit_price),
                "sl": st.round_price(t["sl"]),
                "tp": st.round_price(t["tp"]),
                "r": round(r_net, 3),
                "pnl": round(pnl, 2),
                "pnl_pct": round(r_net * risk_pct, 3),
                "reason": reason,
                "conf": t["conf"],
                "open_time": t["open_time"],
                "close_time": int(pack["t"][i]),
                "equity": round(equity, 2),
                "bars": i - t["entry_i"],
            })
            curve.append({"t": int(pack["t"][i]), "v": round(equity, 2)})
            open_trade = None
        i += 1

    rs = [t["r"] for t in trades]
    wins = [r for r in rs if r > 0]
    losses = [r for r in rs if r <= 0]
    gross_win = sum(t["pnl"] for t in trades if t["pnl"] > 0)
    gross_loss = abs(sum(t["pnl"] for t in trades if t["pnl"] <= 0))
    avg_r = float(np.mean(rs)) if rs else 0.0
    std_r = float(np.std(rs)) if len(rs) > 1 else 0.0
    c0 = float(pack["c"][warm])
    c1 = float(pack["c"][-1])
    return {
        "symbol": base, "tf": tf, "strategy": strategy, "strategyLabel": STRATEGY_LABELS.get(strategy, strategy),
        "bars": int(n - warm), "from": int(pack["t"][warm]), "to": int(pack["t"][-1]),
        "capital": capital, "riskPct": risk_pct, "fee": fee, "target": target,
        "stats": {
            "trades": len(trades),
            "wins": len(wins),
            "losses": len(losses),
            "winRate": round(len(wins) / len(rs) * 100.0, 1) if rs else None,
            "netPnl": round(equity - capital, 2),
            "netReturnPct": round((equity / capital - 1.0) * 100.0, 2),
            "maxDrawdownPct": round(max_dd, 2),
            "profitFactor": round(gross_win / gross_loss, 2) if gross_loss > 0 else None,
            "avgR": round(avg_r, 3),
            "sharpe": round(avg_r / std_r * math.sqrt(len(rs)), 2) if std_r > 0 else None,
            "finalEquity": round(equity, 2),
            "longs": sum(1 for t in trades if t["side"] == "LONG"),
            "shorts": sum(1 for t in trades if t["side"] == "SHORT"),
            "bestR": round(max(rs), 2) if rs else None,
            "worstR": round(min(rs), 2) if rs else None,
            "buyHoldPct": round((c1 / c0 - 1.0) * 100.0, 2) if c0 > 0 else None,
        },
        "equityCurve": curve[-400:],
        "trades": trades[-200:][::-1],
        "candles": [{"t": int(pack["t"][j]), "c": round(float(pack["c"][j]), 8)} for j in range(warm, n)][-400:],
    }
