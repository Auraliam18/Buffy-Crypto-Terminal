"""Price alert persistence + trigger checking."""
from __future__ import annotations

import json
import time
import uuid
from pathlib import Path
from typing import Any


class Alerts:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.items: list[dict[str, Any]] = []
        self._load()

    def _load(self) -> None:
        try:
            if self.path.exists():
                data = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(data, list):
                    self.items = data
        except Exception:
            self.items = []

    def _save(self) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.items, ensure_ascii=False, indent=1), encoding="utf-8")
            tmp.replace(self.path)
        except Exception:
            pass

    def list(self) -> list[dict[str, Any]]:
        return sorted(self.items, key=lambda a: a.get("created_at", 0), reverse=True)

    def add(self, symbol: str, direction: str, price: float, note: str = "") -> dict[str, Any]:
        symbol = symbol.upper().strip()
        if direction not in ("above", "below"):
            raise ValueError("جهت هشدار باید above یا below باشد")
        if not (price > 0):
            raise ValueError("قیمت باید بزرگ‌تر از صفر باشد")
        item = {
            "id": uuid.uuid4().hex[:10],
            "symbol": symbol,
            "direction": direction,
            "price": float(price),
            "note": (note or "").strip()[:120],
            "created_at": int(time.time() * 1000),
            "triggered_at": None,
            "triggered_price": None,
            "active": True,
        }
        self.items.append(item)
        self._save()
        return item

    def remove(self, alert_id: str) -> bool:
        before = len(self.items)
        self.items = [a for a in self.items if a.get("id") != alert_id]
        if len(self.items) != before:
            self._save()
            return True
        return False

    def clear_triggered(self) -> None:
        self.items = [a for a in self.items if a.get("active")]
        self._save()

    def check(self, tickers: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
        """Check all active alerts against latest prices. Returns triggered alerts."""
        fired: list[dict[str, Any]] = []
        now = int(time.time() * 1000)
        for a in self.items:
            if not a.get("active"):
                continue
            t = tickers.get(a["symbol"])
            if not t:
                continue
            p = t["p"]
            hit = (a["direction"] == "above" and p >= a["price"]) or (a["direction"] == "below" and p <= a["price"])
            if hit:
                a["active"] = False
                a["triggered_at"] = now
                a["triggered_price"] = p
                fired.append(a)
        if fired:
            self._save()
        return fired
