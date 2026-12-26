"""Market data providers: OKX (prices, candles, funding, OI, orderbook) + CoinGecko + Fear&Greed + news RSS."""
from __future__ import annotations

import asyncio
import html
import logging
import re
import time
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from typing import Any

import httpx

log = logging.getLogger("buffy.providers")

OKX = "https://www.okx.com"
CG = "https://api.coingecko.com/api/v3"
STABLES = {"USDC", "USDT", "DAI", "TUSD", "USDP", "FDUSD", "EURT", "PYUSD", "USDD", "USD1"}

NEWS_FEEDS = [
    ("CoinTelegraph", "https://cointelegraph.com/rss"),
    ("Decrypt", "https://decrypt.co/feed"),
    ("Bitcoin.com", "https://news.bitcoin.com/feed/"),
]

FNG_LABELS = {
    "Extreme Fear": "ترس شدید", "Fear": "ترس", "Neutral": "خنثی",
    "Greed": "طمع", "Extreme Greed": "طمع شدید",
}


def _num(v: Any, default: float = 0.0) -> float:
    try:
        x = float(v)
        return x if x == x else default
    except Exception:
        return default


def _clean(text: str) -> str:
    text = re.sub(r"<[^>]+>", "", html.unescape(text or ""))
    return re.sub(r"\s+", " ", text).strip()


class Provider:
    def __init__(self) -> None:
        self.client = httpx.AsyncClient(
            timeout=httpx.Timeout(12.0, connect=6.0),
            headers={"User-Agent": "Mozilla/5.0 (compatible; BuffyTerminal/1.0)", "Accept": "application/json, text/xml, */*"},
            limits=httpx.Limits(max_connections=24, max_keepalive_connections=12),
        )
        self._instruments: dict[str, dict[str, Any]] = {}
        self._inst_ts = 0.0
        self._candles: dict[tuple[str, str], tuple[float, list[dict[str, Any]]]] = {}
        self._history: dict[tuple[str, str, int], tuple[float, list[dict[str, Any]]]] = {}
        self._cg_cache: dict[str, tuple[float, Any]] = {}

    # ------------------------------------------------------------------ OKX
    async def _okx(self, path: str, params: dict[str, Any] | None = None) -> list[Any]:
        last_err: Exception | None = None
        for attempt in range(2):
            try:
                r = await self.client.get(OKX + path, params=params)
                j = r.json()
                if j.get("code") == "0":
                    return j.get("data") or []
                raise RuntimeError(f"okx {path} code={j.get('code')} {j.get('msg')}")
            except Exception as e:  # noqa: BLE001
                last_err = e
                if attempt == 0:
                    await asyncio.sleep(0.35)
        raise RuntimeError(f"OKX request failed: {path}: {last_err}")

    async def instruments(self, force: bool = False) -> dict[str, dict[str, Any]]:
        if not force and self._instruments and time.time() - self._inst_ts < 6 * 3600:
            return self._instruments
        data = await self._okx("/api/v5/public/instruments", {"instType": "SWAP"})
        out: dict[str, dict[str, Any]] = {}
        for it in data:
            iid = it.get("instId", "")
            if not iid.endswith("-USDT-SWAP"):
                continue
            base = iid.split("-")[0]
            out[base] = {
                "base": base, "instId": iid, "ctVal": _num(it.get("ctVal"), 0.0) or 1.0,
                "tickSz": it.get("tickSz"), "lotSz": it.get("lotSz"),
            }
        if out:
            self._instruments = out
            self._inst_ts = time.time()
        return self._instruments

    async def tickers(self) -> dict[str, dict[str, Any]]:
        data = await self._okx("/api/v5/market/tickers", {"instType": "SWAP"})
        out: dict[str, dict[str, Any]] = {}
        for t in data:
            iid = t.get("instId", "")
            if not iid.endswith("-USDT-SWAP"):
                continue
            base = iid.split("-")[0]
            last = _num(t.get("last"))
            if last <= 0:
                continue
            op = _num(t.get("open24h"))
            hi = _num(t.get("high24h"))
            lo = _num(t.get("low24h"))
            vol_ccy = _num(t.get("volCcy24h"))
            vol_ct = _num(t.get("vol24h"))
            ct = self._instruments.get(base, {}).get("ctVal", 1.0) or 1.0
            vol_usd = last * vol_ccy if vol_ccy > 0 else vol_ct * ct * last
            chg = (last - op) / op * 100.0 if op > 0 else 0.0
            out[base] = {
                "s": base, "instId": iid, "p": last, "chg": round(chg, 3),
                "hi": hi, "lo": lo, "vol": vol_usd, "ts": int(_num(t.get("ts"))),
            }
        return out

    async def _ensure_inst(self, base: str) -> dict[str, Any]:
        if base not in self._instruments:
            try:
                await self.instruments()
            except Exception as e:  # noqa: BLE001
                log.warning("instruments: %s", e)
        inst = self._instruments.get(base)
        if not inst:
            raise ValueError(f"نماد {base} در OKX یافت نشد")
        return inst

    @staticmethod
    def _parse_rows(data: list[Any]) -> list[dict[str, Any]]:
        rows = []
        for r in data:
            try:
                if len(r) < 8:
                    continue
                rows.append({
                    "t": int(int(r[0]) // 1000), "o": float(r[1]), "h": float(r[2]),
                    "l": float(r[3]), "c": float(r[4]), "v": float(r[6]),
                })
            except Exception:
                continue
        rows.sort(key=lambda x: x["t"])
        return rows

    async def candles(self, base: str, tf: str, limit: int = 300, force: bool = False) -> list[dict[str, Any]]:
        inst = await self._ensure_inst(base)
        key = (base, tf)
        now = time.time()
        ttl = 20 if tf in ("1m", "3m", "5m") else 45 if tf in ("15m", "30m") else 90 if tf in ("1H", "2H") else 240 if tf in ("4H", "6H", "12H") else 900
        hit = self._candles.get(key)
        if hit and not force and now - hit[0] < ttl and len(hit[1]) >= limit:
            return hit[1][-limit:]
        data = await self._okx("/api/v5/market/candles", {"instId": inst["instId"], "bar": tf, "limit": str(min(300, max(limit, 100)))})
        rows = self._parse_rows(data)
        if rows:
            self._candles[key] = (now, rows)
        elif hit:
            return hit[1][-limit:]
        return rows[-limit:]

    async def history(self, base: str, tf: str, bars: int = 600) -> list[dict[str, Any]]:
        inst = await self._ensure_inst(base)
        key = (base, tf, bars)
        now = time.time()
        hit = self._history.get(key)
        if hit and now - hit[0] < 240:
            return hit[1]
        rows: list[dict[str, Any]] = []
        after: int | None = None
        pages = 0
        while len(rows) < bars and pages < 12:
            params: dict[str, Any] = {"instId": inst["instId"], "bar": tf, "limit": "100"}
            if after:
                params["after"] = str(after)
            data = await self._okx("/api/v5/market/history-candles", params)
            parsed = self._parse_rows(data)
            if not parsed:
                break
            rows.extend(parsed)
            oldest = min(p["t"] for p in parsed)
            if after == oldest * 1000 or len(parsed) < 10:
                break
            after = oldest * 1000
            pages += 1
        seen: dict[int, dict[str, Any]] = {}
        for r in rows:
            seen[r["t"]] = r
        merged = sorted(seen.values(), key=lambda x: x["t"])
        if merged:
            self._history[key] = (now, merged)
        return merged

    async def funding(self, bases: list[str]) -> dict[str, dict[str, Any]]:
        sem = asyncio.Semaphore(6)

        async def one(base: str):
            inst = self._instruments.get(base)
            if not inst:
                return
            async with sem:
                try:
                    fr, oi = await asyncio.gather(
                        self._okx("/api/v5/public/funding-rate", {"instId": inst["instId"]}),
                        self._okx("/api/v5/public/open-interest", {"instType": "SWAP", "instId": inst["instId"]}),
                        return_exceptions=True,
                    )
                except Exception:
                    return
            row: dict[str, Any] = {"symbol": base, "instId": inst["instId"]}
            if isinstance(fr, list) and fr:
                f = fr[0]
                rate = _num(f.get("fundingRate"))
                row["fundingRate"] = rate
                row["fundingPct"] = round(rate * 100.0, 4)
                row["nextFundingTime"] = int(_num(f.get("nextFundingTime")))
            if isinstance(oi, list) and oi:
                o = oi[0]
                row["oiUsd"] = _num(o.get("oiUsd"))
                row["oiCcy"] = _num(o.get("oiCcy"))
            if "fundingPct" in row or "oiUsd" in row:
                out[base] = row

        out: dict[str, dict[str, Any]] = {}
        await asyncio.gather(*[one(b) for b in bases])
        return out

    async def orderbook(self, base: str, sz: int = 20) -> dict[str, Any]:
        inst = await self._ensure_inst(base)
        data = await self._okx("/api/v5/market/books", {"instId": inst["instId"], "sz": str(sz)})
        d = data[0] if data else {}
        ct = inst.get("ctVal", 1.0) or 1.0

        def conv(rows: list[Any]) -> list[dict[str, float]]:
            out = []
            cum = 0.0
            for r in rows:
                try:
                    px, contracts = float(r[0]), float(r[1])
                except Exception:
                    continue
                qty = contracts * ct
                usd = qty * px
                cum += usd
                out.append({"p": px, "q": qty, "usd": usd, "cum": cum})
            return out

        bids = conv(d.get("bids") or [])
        asks = conv(d.get("asks") or [])
        if bids and asks:
            mid = (bids[0]["p"] + asks[0]["p"]) / 2.0
            spread_pct = (asks[0]["p"] - bids[0]["p"]) / mid * 100.0
        else:
            spread_pct = None
        return {"symbol": base, "instId": inst["instId"], "bids": bids, "asks": asks, "spreadPct": spread_pct, "ts": int(time.time() * 1000)}

    # ------------------------------------------------------------- CoinGecko
    async def _cg(self, path: str, params: dict[str, Any] | None = None, ttl: float = 90.0) -> Any:
        key = path + "|" + repr(sorted((params or {}).items()))
        now = time.time()
        hit = self._cg_cache.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
        try:
            r = await self.client.get(CG + path, params=params)
            if r.status_code != 200:
                raise RuntimeError(f"coingecko {path} -> {r.status_code}")
            data = r.json()
            self._cg_cache[key] = (now, data)
            return data
        except Exception as e:  # noqa: BLE001
            if hit:
                log.warning("coingecko stale cache %s: %s", path, e)
                return hit[1]
            raise

    async def top(self) -> list[dict[str, Any]]:
        raw = await self._cg(
            "/coins/markets",
            {"vs_currency": "usd", "order": "market_cap_desc", "per_page": 100, "page": 1, "price_change_percentage": "1h,24h,7d,30d"},
            ttl=90,
        )
        out = []
        for c in raw or []:
            out.append({
                "id": c.get("id"), "sym": (c.get("symbol") or "").upper(), "name": c.get("name"),
                "price": c.get("current_price"), "mcap": c.get("market_cap"), "rank": c.get("market_cap_rank"),
                "vol": c.get("total_volume"),
                "chg1h": c.get("price_change_percentage_1h_in_currency"),
                "chg24h": c.get("price_change_percentage_24h_in_currency", c.get("price_change_percentage_24h")),
                "chg7d": c.get("price_change_percentage_7d_in_currency"),
                "chg30d": c.get("price_change_percentage_30d_in_currency"),
                "athChg": c.get("ath_change_percentage"),
            })
        return out

    async def fng(self) -> dict[str, Any]:
        r = await self.client.get("https://api.alternative.me/fng/", params={"limit": 35})
        data = (r.json() or {}).get("data") or []
        hist = []
        for d in reversed(data):
            hist.append({"v": int(_num(d.get("value"))), "t": int(_num(d.get("timestamp"))), "label": FNG_LABELS.get(d.get("value_classification"), d.get("value_classification"))})
        cur = hist[-1] if hist else {"v": 50, "label": "خنثی", "t": int(time.time())}
        return {"value": cur["v"], "label": cur["label"], "history": hist[-30:]}

    async def overview(self) -> dict[str, Any]:
        g = await self._cg("/global", ttl=120)
        d = (g or {}).get("data") or {}
        try:
            fng = await self.fng()
        except Exception as e:  # noqa: BLE001
            log.warning("fng: %s", e)
            fng = {"value": 50, "label": "نامشخص", "history": []}
        top = await self.top()
        up = sum(1 for c in top if (c.get("chg24h") or 0) > 0)
        down = sum(1 for c in top if (c.get("chg24h") or 0) < 0)
        changes = [c["chg24h"] for c in top if c.get("chg24h") is not None]
        return {
            "ts": int(time.time() * 1000),
            "mcap": (d.get("total_market_cap") or {}).get("usd"),
            "mcapChange": d.get("market_cap_change_percentage_24h_usd"),
            "volume": (d.get("total_volume") or {}).get("usd"),
            "btcDom": (d.get("market_cap_percentage") or {}).get("btc"),
            "ethDom": (d.get("market_cap_percentage") or {}).get("eth"),
            "coins": d.get("active_cryptocurrencies"),
            "fng": fng,
            "breadth": {"up": up, "down": down, "pctUp": round(up / max(1, up + down) * 100.0, 1)},
            "avgChange": round(sum(changes) / len(changes), 2) if changes else None,
        }

    async def trending(self) -> list[dict[str, Any]]:
        raw = await self._cg("/search/trending", ttl=180)
        out = []
        for c in (raw or {}).get("coins") or []:
            it = c.get("item") or {}
            data = it.get("data") or {}
            pc = data.get("price_change_percentage_24h") or {}
            out.append({
                "id": it.get("id"), "name": it.get("name"), "sym": (it.get("symbol") or "").upper(),
                "rank": it.get("market_cap_rank"), "price": data.get("price"),
                "chg24h": pc.get("usd") if isinstance(pc, dict) else None,
            })
        return out[:15]

    # ------------------------------------------------------------------ News
    @staticmethod
    def _parse_rss(text: str, source: str, limit: int = 15) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        try:
            root = ET.fromstring(text)
        except Exception:
            return out
        for el in root.iter():
            if not el.tag.endswith("item") and not el.tag.endswith("entry"):
                continue
            title = link = pub = ""
            for ch in el:
                tag = ch.tag.split("}")[-1]
                if tag == "title":
                    title = _clean(ch.text or "")
                elif tag == "link":
                    link = (ch.text or "").strip() or ch.attrib.get("href", "").strip()
                elif tag in ("pubDate", "published", "updated"):
                    pub = (ch.text or "").strip()
            if not title or not link:
                continue
            ts = 0
            try:
                ts = int(parsedate_to_datetime(pub).timestamp())
            except Exception:
                try:
                    from datetime import datetime
                    ts = int(datetime.fromisoformat(pub.replace("Z", "+00:00")).timestamp())
                except Exception:
                    ts = 0
            out.append({"title": title[:220], "link": link, "source": source, "ts": ts})
            if len(out) >= limit:
                break
        return out

    async def news(self) -> list[dict[str, Any]]:
        async def one(name: str, url: str):
            try:
                r = await self.client.get(url, headers={"Accept": "application/rss+xml, application/xml, text/xml, */*"})
                if r.status_code == 200:
                    return self._parse_rss(r.text, name)
            except Exception as e:  # noqa: BLE001
                log.warning("news %s: %s", name, e)
            return []

        chunks = await asyncio.gather(*[one(n, u) for n, u in NEWS_FEEDS])
        items = [x for ch in chunks for x in ch]
        items = [x for x in items if x["ts"] > 0]
        items.sort(key=lambda x: x["ts"], reverse=True)
        seen = set()
        out = []
        for it in items:
            k = it["title"].lower()
            if k in seen:
                continue
            seen.add(k)
            out.append(it)
            if len(out) >= 24:
                break
        return out
