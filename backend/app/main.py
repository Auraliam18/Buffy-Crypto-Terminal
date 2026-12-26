"""Buffy Crypto Terminal — FastAPI backend: live market data, signal engine, backtests, alerts, WebSocket."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Body, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import strategies as st
from .alerts import Alerts
from .backtest import STRATEGY_LABELS, run_backtest
from .hub import Hub
from .providers import STABLES, Provider
from .signals import SignalsManager

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("buffy.main")

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("BUFFY_DATA_DIR", str(ROOT / "backend" / "data")))
DIST_DIR = Path(os.environ.get("BUFFY_DIST_DIR", str(ROOT / "frontend" / "dist")))
TFS = ["1m", "5m", "15m", "1H", "4H", "1D", "1W"]


class State:
    def __init__(self) -> None:
        self.instruments: dict[str, dict[str, Any]] = {}
        self.tickers: dict[str, dict[str, Any]] = {}
        self.universe_list: list[str] = []
        self.tech: dict[str, dict[str, Any]] = {}
        self.funding: dict[str, dict[str, Any]] = {}
        self.overview: dict[str, Any] = {}
        self.top: list[dict[str, Any]] = []
        self.trending: list[dict[str, Any]] = []
        self.news: list[dict[str, Any]] = []
        self.started_at = int(time.time() * 1000)
        self.last_tick = 0
        self.last_scan = 0


provider = Provider()
hub = Hub()
state = State()
alerts = Alerts(DATA_DIR / "alerts.json")
sigs = SignalsManager(provider, state, hub, DATA_DIR)


def refresh_universe() -> None:
    rows = sorted(state.tickers.values(), key=lambda t: t["vol"], reverse=True)
    uni = [t["s"] for t in rows if t["s"] not in STABLES and t["vol"] >= 1_500_000]
    state.universe_list = uni[:56]


def _norm(symbol: str) -> str:
    return (symbol or "").upper().replace("/USDT", "").replace("-USDT-SWAP", "").replace("USDT-SWAP", "").strip()


# ------------------------------------------------------------------ loops
async def ticker_loop() -> None:
    ticks = 0
    while True:
        t0 = time.time()
        try:
            if not state.instruments:
                state.instruments = await provider.instruments()
            tks = await provider.tickers()
            state.tickers = tks
            state.last_tick = int(time.time() * 1000)
            ticks += 1
            if not state.universe_list or ticks % 25 == 0:
                refresh_universe()
            if ticks % 150 == 0:
                try:
                    state.instruments = await provider.instruments(force=True)
                except Exception:  # noqa: BLE001
                    pass
            for a in alerts.check(tks):
                await hub.broadcast({"type": "alert", "data": a})
            await sigs.tick(tks)
            payload = [[t["s"], t["p"], t["chg"], round(t["vol"]), t["hi"], t["lo"]] for t in tks.values()]
            await hub.broadcast({"type": "tickers", "ts": state.last_tick, "d": payload})
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.warning("ticker_loop: %s", e)
        await asyncio.sleep(max(0.2, 2.0 - (time.time() - t0)))


async def market_loop() -> None:
    while True:
        try:
            state.overview = await provider.overview()
        except Exception as e:  # noqa: BLE001
            log.warning("overview: %s", e)
        try:
            state.top = await provider.top()
        except Exception as e:  # noqa: BLE001
            log.warning("top: %s", e)
        try:
            state.trending = await provider.trending()
        except Exception as e:  # noqa: BLE001
            log.warning("trending: %s", e)
        await asyncio.sleep(80)


async def funding_loop() -> None:
    await asyncio.sleep(3)
    while True:
        try:
            bases = [t["s"] for t in sorted(state.tickers.values(), key=lambda x: x["vol"], reverse=True)[:26] if t["s"] not in STABLES]
            if bases:
                state.funding = await provider.funding(bases)
        except Exception as e:  # noqa: BLE001
            log.warning("funding: %s", e)
        await asyncio.sleep(75)


async def news_loop() -> None:
    await asyncio.sleep(2)
    while True:
        try:
            state.news = await provider.news()
        except Exception as e:  # noqa: BLE001
            log.warning("news: %s", e)
        await asyncio.sleep(240)


async def scanner_loop() -> None:
    await asyncio.sleep(1.5)
    seeded = False
    ptr = 0
    tfs = ["15m", "1H", "4H"]
    while True:
        try:
            uni = state.universe_list
            if not uni:
                await asyncio.sleep(1.0)
                continue
            if not seeded and len(uni) >= 8:
                seeded = True
                for base in uni[:14]:
                    await sigs.scan_once(base, "1H")
                    await asyncio.sleep(0.12)
            batch: list[tuple[str, str]] = []
            for _ in range(3):
                base = uni[ptr % len(uni)]
                tf = tfs[(ptr // len(uni)) % len(tfs)]
                ptr += 1
                batch.append((base, tf))
            await asyncio.gather(*[sigs.scan_once(b, t) for b, t in batch], return_exceptions=True)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.warning("scanner_loop: %s", e)
        await asyncio.sleep(2.4)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    tasks = [asyncio.create_task(fn(), name=fn.__name__) for fn in (ticker_loop, market_loop, funding_loop, news_loop, scanner_loop)]
    log.info("Buffy Crypto Terminal backend started (data dir: %s)", DATA_DIR)
    try:
        yield
    finally:
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        try:
            await provider.client.aclose()
        except Exception:  # noqa: BLE001
            pass


app = FastAPI(title="Buffy Crypto Terminal", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


# ---------------------------------------------------------------- API routes
@app.get("/api/health")
async def health():
    return {
        "ok": True, "name": "Buffy Crypto Terminal", "startedAt": state.started_at, "lastTick": state.last_tick,
        "tickers": len(state.tickers), "universe": len(state.universe_list), "wsClients": len(hub.clients),
        "signals": sigs.stats(), "lastScan": state.last_scan,
    }


@app.get("/api/market/overview")
async def market_overview():
    return {"overview": state.overview, "trending": state.trending}


@app.get("/api/market/top")
async def market_top(limit: int = Query(100, ge=1, le=100)):
    return {"items": state.top[:limit]}


@app.get("/api/market/trending")
async def market_trending():
    return {"items": state.trending}


@app.get("/api/market/news")
async def market_news():
    return {"items": state.news}


@app.get("/api/market/funding")
async def market_funding():
    items = list(state.funding.values())
    items.sort(key=lambda x: -(x.get("oiUsd") or 0))
    return {"items": items}


@app.get("/api/market/movers")
async def market_movers(limit: int = Query(8, ge=1, le=30)):
    rows = [t for t in state.tickers.values() if t["s"] not in STABLES and t["vol"] >= 3_000_000]
    rows.sort(key=lambda t: t["chg"], reverse=True)
    gainers = [{"symbol": t["s"], "price": t["p"], "chg": t["chg"], "vol": t["vol"]} for t in rows[:limit]]
    losers = [{"symbol": t["s"], "price": t["p"], "chg": t["chg"], "vol": t["vol"]} for t in rows[-limit:][::-1]]
    return {"gainers": gainers, "losers": losers}


@app.get("/api/screener")
async def screener(limit: int = Query(250, ge=10, le=600)):
    rows = sorted(state.tickers.values(), key=lambda t: t["vol"], reverse=True)
    items = []
    for t in rows[:limit]:
        tech = state.tech.get(t["s"]) or {}
        items.append({
            "s": t["s"], "instId": t["instId"], "p": t["p"], "chg": t["chg"], "hi": t["hi"], "lo": t["lo"], "vol": t["vol"],
            "rsi": tech.get("rsi"), "adx": tech.get("adx"), "trend": tech.get("trend"), "bias": tech.get("bias"),
            "score": tech.get("score"), "confidence": tech.get("confidence"),
            "fundingPct": (state.funding.get(t["s"]) or {}).get("fundingPct"),
            "oiUsd": (state.funding.get(t["s"]) or {}).get("oiUsd"),
        })
    return {"items": items, "ts": int(time.time() * 1000)}


@app.get("/api/candles")
async def candles(symbol: str, tf: str = "1H", limit: int = Query(300, ge=50, le=300)):
    base = _norm(symbol)
    if tf not in TFS:
        raise HTTPException(400, "تایم‌فریم نامعتبر است")
    try:
        rows = await provider.candles(base, tf, limit)
        if len(rows) < 30:
            raise ValueError("کندل کافی موجود نیست")
        pack = st.build_pack(rows, tf)
        series = st.indicator_series(pack)
        fund = state.funding.get(base) or {}
        return {
            "symbol": base, "tf": tf, "candles": rows, "ind": series,
            "fundingPct": fund.get("fundingPct"), "oiUsd": fund.get("oiUsd"),
            "ts": int(time.time() * 1000),
        }
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"خطا در دریافت داده: {e}") from e


@app.get("/api/analysis")
async def analysis(symbol: str, tf: str = "1H", force: bool = False):
    base = _norm(symbol)
    if tf not in TFS:
        raise HTTPException(400, "تایم‌فریم نامعتبر است")
    try:
        res = await sigs.analyze(base, tf, with_htf=True, force=force)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"خطا در تحلیل: {e}") from e
    res = dict(res)
    res["activeSignal"] = sigs.active_for(base, tf)
    return res


@app.get("/api/mtf")
async def mtf(symbol: str):
    base = _norm(symbol)
    out = []
    for tf in ("15m", "1H", "4H", "1D"):
        try:
            a = await sigs.analyze(base, tf, with_htf=False)
            snap = a.get("snapshot") or {}
            out.append({
                "tf": tf, "bias": a["bias"], "side": a["side"], "score": a["score"], "confidence": a["confidence"],
                "trend": a["trend"], "rsi": snap.get("rsi"), "adx": snap.get("adx"), "price": a["price"],
            })
        except Exception as e:  # noqa: BLE001
            out.append({"tf": tf, "error": str(e)})
    return {"symbol": base, "items": out}


@app.get("/api/orderbook")
async def orderbook(symbol: str, sz: int = Query(20, ge=5, le=50)):
    try:
        return await provider.orderbook(_norm(symbol), sz)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"خطا در دریافت عمق بازار: {e}") from e


@app.get("/api/signals")
async def signal_list(
    status: str | None = None, side: str | None = None, tf: str | None = None,
    symbol: str | None = None, limit: int = Query(120, ge=1, le=500),
):
    return {"items": sigs.list(status, side, tf, symbol, limit), "stats": sigs.stats()}


@app.post("/api/signals/scan")
async def signal_scan(payload: dict[str, Any] = Body(...)):
    base = _norm(str(payload.get("symbol") or ""))
    tf = str(payload.get("tf") or "1H")
    if not base:
        raise HTTPException(400, "نماد لازم است")
    if tf not in TFS:
        raise HTTPException(400, "تایم‌فریم نامعتبر است")
    try:
        res = await sigs.scan_once(base, tf, create=True, force=True)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    if not res:
        raise HTTPException(502, "اسکن نماد ناموفق بود")
    a = dict(res)
    a["activeSignal"] = sigs.active_for(base, tf)
    a["stats"] = sigs.stats()
    return a


@app.get("/api/backtest/strategies")
async def backtest_strategies():
    return {"items": [{"key": k, "label": v} for k, v in STRATEGY_LABELS.items()]}


@app.post("/api/backtest")
async def backtest(payload: dict[str, Any] = Body(...)):
    base = _norm(str(payload.get("symbol") or "BTC"))
    tf = str(payload.get("tf") or "1H")
    strategy = str(payload.get("strategy") or "confluence")
    if tf not in TFS:
        raise HTTPException(400, "تایم‌فریم نامعتبر است")
    if strategy not in STRATEGY_LABELS:
        raise HTTPException(400, "استراتژی نامعتبر است")
    try:
        bars = int(payload.get("bars") or 600)
        capital = float(payload.get("capital") or 10000)
        risk = float(payload.get("riskPct") or 1.0)
        fee = float(payload.get("fee") if payload.get("fee") is not None else 0.0005)
        target = str(payload.get("target") or "tp2")
        if capital <= 0 or not (0 < risk <= 20) or fee < 0:
            raise ValueError("پارامترها نامعتبر هستند")
        return await run_backtest(provider, base, tf, strategy, bars, capital, risk, fee, target)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"خطا در بک‌تست: {e}") from e


@app.get("/api/alerts")
async def alerts_list():
    return {"items": alerts.list()}


@app.post("/api/alerts")
async def alerts_add(payload: dict[str, Any] = Body(...)):
    try:
        item = alerts.add(str(payload.get("symbol") or ""), str(payload.get("direction") or ""), float(payload.get("price") or 0), str(payload.get("note") or ""))
    except (ValueError, TypeError) as e:
        raise HTTPException(400, str(e)) from e
    await hub.broadcast({"type": "alert_new", "data": item})
    return item


@app.delete("/api/alerts/{alert_id}")
async def alerts_delete(alert_id: str):
    if not alerts.remove(alert_id):
        raise HTTPException(404, "هشدار پیدا نشد")
    return {"ok": True}


@app.post("/api/alerts/clear")
async def alerts_clear():
    alerts.clear_triggered()
    return {"ok": True}


# ------------------------------------------------------------- WebSocket
@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await hub.connect(ws)
    try:
        hello = {"type": "hello", "ts": int(time.time() * 1000), "stats": sigs.stats(), "tfs": TFS}
        await ws.send_text(json.dumps(hello, separators=(",", ":"), ensure_ascii=False))
        if state.tickers:
            snap = [[t["s"], t["p"], t["chg"], round(t["vol"]), t["hi"], t["lo"]] for t in state.tickers.values()]
            await ws.send_text(json.dumps({"type": "tickers", "ts": state.last_tick, "d": snap}, separators=(",", ":")))
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001
        pass
    finally:
        hub.disconnect(ws)


# ------------------------------------------------------------ static SPA
if DIST_DIR.exists() and (DIST_DIR / "index.html").exists():
    assets = DIST_DIR / "assets"
    if assets.exists():
        app.mount("/assets", StaticFiles(directory=str(assets)), name="assets")

    @app.get("/{full_path:path}")
    async def spa(full_path: str):
        if full_path.startswith("api/") or full_path == "ws":
            raise HTTPException(404, "not found")
        target = (DIST_DIR / full_path).resolve()
        if full_path and target.is_file() and DIST_DIR.resolve() in target.parents:
            return FileResponse(target)
        return FileResponse(DIST_DIR / "index.html")
else:
    @app.get("/")
    async def root_placeholder():
        return JSONResponse({"name": "Buffy Crypto Terminal API", "docs": "/docs", "hint": "frontend/dist ساخته نشده است؛ در پوشه frontend دستور npm run build را اجرا کنید."})
