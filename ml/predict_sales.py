"""Prediksi penjualan per produk dengan Ensemble Learning (Random Forest + XGBoost).

Masukan (JSON lewat stdin):
  {"as_of": "2026-12-28",            # hari terakhir yang datanya sudah lengkap
   "horizon": 7,
   "menus": [{"id", "outlet", "price"}],
   "sales": [{"menu_id", "date", "qty"}]}   # hanya transaksi lunas
Keluaran (JSON lewat stdout): status, metrik uji, dan prediksi tiap produk.

Semua fitur riwayat berjarak >= HORIZON hari dari hari yang diprediksi. Dengan begitu fitur untuk
7 hari ke depan selalu tersedia, dan akurasi pada data uji setara dengan pemakaian sebenarnya.
"""
import json
import sys
from collections import defaultdict
from datetime import date, timedelta

import numpy as np

MIN_SALES_DAYS = 28      # hari berjualan minimum sebelum model boleh dilatih
MIN_PRODUCT_DAYS = 14    # rentang riwayat minimum per produk (hari kalender)
MIN_PRODUCT_UNITS = 5
SEED = 42

FEATURES = ["hari", "akhir_pekan", "harga", "rata_2_minggu", "rata_4_minggu",
            "rata_hari_sama", "penjualan_terakhir_hari_sama", "tren", "umur_produk"]


def mean(values):
    return float(np.mean(values)) if len(values) else np.nan


def features(target, history, open_days, first_day, price, horizon):
    """Fitur satu produk pada tanggal target, hanya memakai data sampai target - horizon."""
    cutoff = target - timedelta(days=horizon)

    def window(days, offset=0):
        out = []
        for i in range(days):
            day = cutoff - timedelta(days=i + offset)
            if day >= first_day and day in open_days:
                out.append(history.get(day, 0))
        return out

    same = [history.get(target - timedelta(days=7 * k), 0) for k in range(1, 9)
            if target - timedelta(days=7 * k) <= cutoff
            and target - timedelta(days=7 * k) >= first_day
            and target - timedelta(days=7 * k) in open_days][:4]
    recent, before = mean(window(14)), mean(window(14, 14))
    return [target.weekday(), int(target.weekday() >= 5), price, recent, mean(window(28)),
            mean(same), same[0] if same else np.nan, recent - before,
            (target - first_day).days]


def train(x, y):
    from sklearn.ensemble import RandomForestRegressor
    from xgboost import XGBRegressor

    forest = RandomForestRegressor(n_estimators=300, max_depth=10, min_samples_leaf=3,
                                   random_state=SEED, n_jobs=2).fit(x, y)
    boost = XGBRegressor(n_estimators=250, max_depth=4, learning_rate=0.05, subsample=0.9,
                         colsample_bytree=0.9, min_child_weight=3, random_state=SEED,
                         n_jobs=2).fit(x, y)
    return forest, boost


def predict(models, x):
    forest, boost = (np.clip(m.predict(x), 0, None) for m in models)
    return forest, boost, (forest + boost) / 2


def score(actual, guess):
    err = np.asarray(guess, float) - np.asarray(actual, float)
    total = float(np.sum(actual))
    spread = float(np.sum((actual - np.mean(actual)) ** 2))
    return {"mae": round(float(np.mean(np.abs(err))), 3),
            "rmse": round(float(np.sqrt(np.mean(err ** 2))), 3),
            "wape": round(float(np.sum(np.abs(err)) / total * 100), 1) if total else None,
            "r2": round(1 - float(np.sum(err ** 2)) / spread, 3) if spread else None}


def run(data):
    horizon = int(data.get("horizon", 7))
    if not 1 <= horizon <= 7:
        raise ValueError("horizon harus 1 sampai 7 hari")
    as_of = date.fromisoformat(data["as_of"])
    menus = {str(m["id"]): m for m in data["menus"]}
    history = defaultdict(lambda: defaultdict(float))
    open_days = set()
    for row in data["sales"]:
        day = date.fromisoformat(row["date"])
        if day > as_of:
            continue
        open_days.add(day)  # kantin buka bila ada transaksi apa pun, termasuk menu yang sudah dihapus
        if str(row["menu_id"]) in menus:
            history[str(row["menu_id"])][day] += float(row["qty"])

    base = {"hari_penjualan": len(open_days), "minimum_hari": MIN_SALES_DAYS,
            "data_dari": min(open_days).isoformat() if open_days else None,
            "data_sampai": max(open_days).isoformat() if open_days else None}
    if len(open_days) < MIN_SALES_DAYS:
        return {**base, "status": "data_kurang"}

    usable, skipped = [], []
    for menu_id in menus:
        sold = history.get(menu_id, {})
        first = min(sold) if sold else None
        if first is None or (as_of - first).days + 1 < MIN_PRODUCT_DAYS or sum(sold.values()) < MIN_PRODUCT_UNITS:
            skipped.append(menu_id)
        else:
            usable.append((menu_id, first))

    rows = []
    for menu_id, first in usable:
        for day in sorted(open_days):
            if day < first + timedelta(days=horizon):
                continue
            x = features(day, history[menu_id], open_days, first, float(menus[menu_id]["price"]), horizon)
            rows.append((day, x, history[menu_id].get(day, 0)))
    train_days = sorted({r[0] for r in rows})
    if len(train_days) < 14:
        return {**base, "status": "data_kurang"}

    # Data uji = 20% hari terakhir (minimal 5 hari). Data latih selalu lebih lama dari data uji.
    split = train_days[-max(5, round(len(train_days) * 0.2))]
    past = [r for r in rows if r[0] < split]
    test = [r for r in rows if r[0] >= split]
    models = train(np.array([r[1] for r in past], float), np.array([r[2] for r in past], float))
    x_test = np.array([r[1] for r in test], float)
    actual = np.array([r[2] for r in test], float)
    forest, boost, ensemble = predict(models, x_test)
    recent = x_test[:, FEATURES.index("rata_2_minggu")]
    baseline = np.where(np.isnan(recent), np.mean([r[2] for r in past]), recent)
    metrics = {"random_forest": score(actual, forest), "xgboost": score(actual, boost),
               "ensemble": score(actual, ensemble), "pembanding_rata_rata": score(actual, baseline),
               "baris_latih": len(past), "baris_uji": len(test), "uji_dari": split.isoformat(),
               "uji_sampai": train_days[-1].isoformat()}
    metrics["lebih_baik_dari_rata_rata"] = metrics["ensemble"]["mae"] < metrics["pembanding_rata_rata"]["mae"]

    # Model akhir dilatih ulang dengan seluruh data, lalu memprediksi hari buka berikutnya.
    models = train(np.array([r[1] for r in rows], float), np.array([r[2] for r in rows], float))
    lately = {d.weekday() for d in open_days if d > as_of - timedelta(days=56)}
    days = [as_of + timedelta(days=i) for i in range(1, horizon + 1)]
    days = [d for d in days if d.weekday() in lately]
    products = []
    for menu_id, first in usable:
        price = float(menus[menu_id]["price"])
        if days:
            x = np.array([features(d, history[menu_id], open_days, first, price, horizon) for d in days], float)
            f, b, e = predict(models, x)
        else:
            f = b = e = np.zeros(0)
        last_week = sum(q for d, q in history[menu_id].items() if d > as_of - timedelta(days=7))
        products.append({"menu_id": menu_id, "prediksi_unit": round(float(e.sum()), 1),
                         "random_forest": round(float(f.sum()), 1), "xgboost": round(float(b.sum()), 1),
                         "prediksi_pendapatan": round(float(e.sum()) * price),
                         "unit_7_hari_terakhir": last_week,
                         "harian": [{"tanggal": d.isoformat(), "unit": round(float(v), 1)}
                                    for d, v in zip(days, e)]})
    products.sort(key=lambda p: (-p["prediksi_unit"], p["menu_id"]))
    return {**base, "status": "selesai", "horizon": horizon, "metrik": metrics,
            "produk": products, "produk_dilewati": skipped,
            "prediksi_dari": days[0].isoformat() if days else None,
            "prediksi_sampai": days[-1].isoformat() if days else None}


if __name__ == "__main__":
    json.dump(run(json.load(sys.stdin)), sys.stdout)
