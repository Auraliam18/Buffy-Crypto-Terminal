"""Live signal engine: on-demand analysis, background scanner, TP/SL tracker, stats."""
from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from pathlib import Path
from typing import Any

from . import strategies as st
from .hub import Hub

log = logging.getLogger("buffy.signals")


def _now_ms() -> int:
    return int(time.time() * 1000)


class SignalsManager:
    def __init__(self, provider, state, hub: Hub, data_dir: Path) -> None:
        self.p = provider
        self.state = state
        self.hub = hub
        self.path = Path(data_dir) / "signals.json"
        self.signals: list[dict[str, Any]] = []
        self._load()

    # ------------------------------------------------------------ persistence
    def _load(self) -> None:
        try:
            if self.path.exists():
                data = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(data, list):
                    self.signals = data[:500]
        except Exception as e:  # noqa: BLE001
            log.warning("load signals: %s", e)
            self.signals = []

    def _save(self) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.signals[:500], ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            tmp.replace(self.path)
        except Exception as e:  # noqa: BLE001
            log.warning("save signals: %s", e)

    # --------------------------------------------------------------- analysis
    async def analyze(self, base: str, tf: str, with_htf: bool = True, force: bool = False) -> dict[str, Any]:
        if tf not in st.TF_SECONDS:
            raise ValueError("تایم‌فریم نامعتبر است")
        candles = await self.p.candles(base, tf, 300, force=force)
        if len(candles) < 60:
            raise ValueError("داده کافی برای تحلیل نیست")
        pack = st.build_pack(candles, tf)
        i = pack["n"] - 1
        res = st.evaluate(pack, i)
        res["htf"] = None
        htf_tf = st.HTF_MAP.get(tf)
        if with_htf and htf_tf:
            try:
                hc = await self.p.candles(base, htf_tf, 260)
                if len(hc) >= 60:
                    hp = st.build_pack(hc, htf_tf)
                    hb = st.htf_bias(hp)
                    res["htf"] = {"tf": htf_tf, **hb}
                    if res["side"] != 0 and hb["side"] != 0:
                        if hb["side"] == res["side"]:
                            res["confidence"] = min(97, res["confidence"] + 4)
                        else:
                            res["confidence"] = max(30, res["confidence"] - 11)
                            if res["dominance"] < 0.4:
                                res["is_signal"] = False
            except Exception as e:  # noqa: BLE001
                log.debug("htf %s %s: %s", base, tf, e)
        res["bias"] = ("LONG" if res["side"] == 1 else "SHORT") if (res["is_signal"] and res["side"] != 0) else "NEUTRAL"
        inst = self.state.instruments.get(base) or {}
        res["symbol"] = base
        res["instId"] = inst.get("instId", f"{base}-USDT-SWAP")
        res["tf"] = tf
        res["updated_at"] = _now_ms()
        res["method"] = "کانفلوئنس ۹ استراتژی + فیلتر تایم‌فریم بالاتر"
        if tf == "1H":
            snap = res.get("snapshot") or {}
            self.state.tech[base] = {
                "tf": "1H", "rsi": snap.get("rsi"), "adx": snap.get("adx"),
                "trend": res["trend"], "bias": res["bias"], "score": res["score"],
                "confidence": res["confidence"], "updated_at": res["updated_at"],
            }
        return res

    # ----------------------------------------------------------- signal record
    def _make_signal(self, a: dict[str, Any]) -> dict[str, Any]:
        lv = a["levels"]
        now = _now_ms()
        side_name = "LONG" if a["side"] == 1 else "SHORT"
        same = sorted([v for v in a["votes"] if v["side"] == a["side"] and v["impact"] > 0], key=lambda v: -v["impact"])
        opposite = sorted([v for v in a["votes"] if v["side"] == -a["side"] and v["impact"] >= 0.25], key=lambda v: -v["impact"])
        htf = a.get("htf")
        if htf and htf.get("side") == a["side"]:
            same = same + [{"key": "htf", "name": f"تایم‌فریم بالاتر ({htf['tf']})", "impact": 0.5, "text": f"روند تایم‌فریم {htf['tf']} هم‌جهت و {htf['label']} است"}]
        elif htf and htf.get("side") == -a["side"]:
            opposite = opposite + [{"key": "htf", "name": f"تایم‌فریم بالاتر ({htf['tf']})", "impact": 0.4, "text": f"روند تایم‌فریم {htf['tf']} مخالف و {htf['label']} است"}]
        risk = abs(lv["entry"] - lv["sl"])
        return {
            "id": uuid.uuid4().hex[:12],
            "symbol": a["symbol"], "instId": a["instId"], "side": side_name, "tf": a["tf"],
            "confidence": a["confidence"], "score": a["score"], "dominance": a.get("dominance"),
            "entry": lv["entry"], "sl": lv["sl"], "tp1": lv["tp1"], "tp2": lv["tp2"], "tp3": lv["tp3"],
            "riskPct": round(risk / lv["entry"] * 100.0, 3) if lv["entry"] else 0.0,
            "atr": round(lv["atr"], 8) if lv.get("atr") else None,
            "reasons": [{"key": v["key"], "name": v["name"], "text": v["text"], "strength": v.get("strength"), "impact": v.get("impact")} for v in same[:6]],
            "conflicts": [{"key": v["key"], "name": v["name"], "text": v["text"], "impact": v.get("impact")} for v in opposite[:3]],
            "htf": htf, "trend": a.get("trend"), "snapshot": a.get("snapshot"),
            "created_at": now, "bar": a.get("bar"), "status": "ACTIVE", "outcome": None,
            "stage": 0, "tp1_hit": False, "tp2_hit": False, "tp3_hit": False,
            "closed_at": None, "final_r": None, "pnl_pct": None, "exit_price": None,
            "expires_at": now + 24 * st.TF_SECONDS.get(a["tf"], 3600) * 1000,
            "last_price": lv["entry"], "updated_at": now,
        }

    def _close(self, s: dict[str, Any], price: float, outcome: str, r: float | None = None, reason: str | None = None) -> None:
        long = s["side"] == "LONG"
        s["status"] = "CLOSED"
        s["outcome"] = outcome
        s["closed_at"] = _now_ms()
        s["exit_price"] = st.round_price(price)
        s["updated_at"] = s["closed_at"]
        if reason:
            s["closeReason"] = reason
        if r is not None:
            s["final_r"] = r
            s["pnl_pct"] = round(r * float(s.get("riskPct") or 0.0), 3)
        else:
            raw = ((price - s["entry"]) / s["entry"] * 100.0) * (1 if long else -1)
            s["pnl_pct"] = round(raw, 3)
            risk_pct = float(s.get("riskPct") or 0.0)
            s["final_r"] = round(raw / risk_pct, 2) if risk_pct > 0 else None

    async def maybe_emit(self, a: dict[str, Any]) -> dict[str, Any] | None:
        if not a.get("is_signal") or not a.get("levels"):
            return None
        if int(a.get("confidence") or 0) < 66:
            return None
        base, tf = a["symbol"], a["tf"]
        side_name = "LONG" if a["side"] == 1 else "SHORT"
        now = _now_ms()
        cooldown = 6 * st.TF_SECONDS.get(tf, 3600) * 1000
        if any(s["symbol"] == base and s["tf"] == tf and s["side"] == side_name and now - s.get("created_at", 0) < cooldown for s in self.signals):
            return None
        active = [s for s in self.signals if s["status"] == "ACTIVE" and s["symbol"] == base and s["tf"] == tf]
        if any(s["side"] == side_name for s in active):
            return None
        # opposite direction flips the open setup
        flipped = False
        for s in active:
            if s["side"] != side_name:
                price = a["price"]
                self._close(s, price, "REVERSED", r=None, reason="سیگنال مخالف صادر شد")
                flipped = True
                await self.hub.broadcast({"type": "signal_update", "data": s})
        sig = self._make_signal(a)
        self.signals.insert(0, sig)
        if len(self.signals) > 500:
            self.signals = self.signals[:500]
        self._save()
        await self.hub.broadcast({"type": "signal_new", "data": sig})
        log.info("NEW SIGNAL %s %s %s conf=%s entry=%s", base, tf, side_name, sig["confidence"], sig["entry"])
        return sig

    async def scan_once(self, base: str, tf: str, create: bool = True, force: bool = False) -> dict[str, Any] | None:
        try:
            a = await self.analyze(base, tf, with_htf=True, force=force)
        except Exception as e:  # noqa: BLE001
            log.debug("scan %s %s: %s", base, tf, e)
            return None
        a = dict(a)
        if create and a.get("is_signal"):
            emitted = await self.maybe_emit(a)
            if emitted:
                a["createdSignal"] = emitted
        self.state.last_scan = _now_ms()
        return a

    # ---------------------------------------------------------------- tracking
    async def tick(self, tickers: dict[str, dict[str, Any]]) -> None:
        updates: list[dict[str, Any]] = []
        now = _now_ms()
        for s in self.signals:
            if s.get("status") != "ACTIVE":
                continue
            t = tickers.get(s["symbol"])
            if not t:
                continue
            price = float(t["p"])
            if price <= 0:
                continue
            s["last_price"] = price
            long = s["side"] == "LONG"

            def reached(level: float) -> bool:
                return price >= level if long else price <= level

            def broke(level: float) -> bool:
                return price <= level if long else price >= level

            if now >= s["expires_at"] and s["stage"] == 0:
                self._close(s, price, "EXPIRED", r=None)
                updates.append(s)
                continue
            if broke(s["sl"]):
                if s["stage"] >= 2:
                    self._close(s, s["sl"], "TP2", r=1.8, reason="حد ضرر متحرک پس از TP2")
                elif s["stage"] >= 1:
                    self._close(s, s["sl"], "TP1", r=1.0, reason="بازگشت قیمت پس از TP1")
                else:
                    self._close(s, s["sl"], "SL", r=-1.0, reason="برخورد به حد ضرر")
                updates.append(s)
                continue
            changed = False
            if s["stage"] < 1 and reached(s["tp1"]):
                s["tp1_hit"] = True
                s["stage"] = 1
                changed = True
            if s["stage"] < 2 and reached(s["tp2"]):
                s["tp1_hit"] = True
                s["tp2_hit"] = True
                s["stage"] = 2
                changed = True
            if s["stage"] < 3 and reached(s["tp3"]):
                s["tp1_hit"] = s["tp2_hit"] = s["tp3_hit"] = True
                s["stage"] = 3
                self._close(s, s["tp3"], "TP3", r=3.0, reason="رسیدن به هدف سوم")
                updates.append(s)
                continue
            if changed:
                s["updated_at"] = now
                updates.append(s)
        if updates:
            self._save()
            for s in updates:
                await self.hub.broadcast({"type": "signal_update", "data": s})

    # ------------------------------------------------------------------- views
    def list(self, status: str | None = None, side: str | None = None, tf: str | None = None, symbol: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        items = sorted(self.signals, key=lambda s: s.get("created_at", 0), reverse=True)
        if status in ("ACTIVE", "CLOSED"):
            items = [s for s in items if s.get("status") == status]
        if side in ("LONG", "SHORT"):
            items = [s for s in items if s.get("side") == side]
        if tf:
            items = [s for s in items if s.get("tf") == tf]
        if symbol:
            items = [s for s in items if s.get("symbol") == symbol.upper()]
        return items[:limit]

    def active_for(self, symbol: str, tf: str) -> dict[str, Any] | None:
        for s in self.signals:
            if s.get("status") == "ACTIVE" and s.get("symbol") == symbol and s.get("tf") == tf:
                return s
        return None

    def stats(self) -> dict[str, Any]:
        sig = self.signals
        closed = [s for s in sig if s.get("status") == "CLOSED"]
        wins = [s for s in closed if s.get("outcome") in ("TP1", "TP2", "TP3")]
        losses = [s for s in closed if s.get("outcome") == "SL"]
        active = [s for s in sig if s.get("status") == "ACTIVE"]
        day0 = (int(time.time()) // 86400) * 86400 * 1000
        today = [s for s in sig if s.get("created_at", 0) >= day0]
        total_r = round(sum(float(s.get("final_r") or 0.0) for s in closed), 2)
        by_tf: dict[str, dict[str, int]] = {}
        for s in sig:
            tf = s.get("tf") or "?"
            d = by_tf.setdefault(tf, {"total": 0, "active": 0, "wins": 0, "losses": 0})
            d["total"] += 1
            if s.get("status") == "ACTIVE":
                d["active"] += 1
            elif s.get("outcome") in ("TP1", "TP2", "TP3"):
                d["wins"] += 1
            elif s.get("outcome") == "SL":
                d["losses"] += 1
        confs = [float(s.get("confidence") or 0) for s in sig]
        return {
            "total": len(sig), "active": len(active), "closed": len(closed),
            "wins": len(wins), "losses": len(losses),
            "winRate": round(len(wins) / (len(wins) + len(losses)) * 100.0, 1) if (wins or losses) else None,
            "totalR": total_r, "today": len(today),
            "avgConfidence": round(sum(confs) / len(confs), 1) if confs else None,
            "byTf": by_tf, "ts": _now_ms(),
        }
