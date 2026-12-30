# Prediksi penjualan (Random Forest + XGBoost)

`predict_sales.py` dipanggil oleh server Node (`src/lib/salesPrediction.ts`) dan tidak perlu dijalankan sendiri.

## Pemasangan

Butuh Python 3.10 atau lebih baru. Dari folder proyek:

```powershell
python -m venv ml/.venv
ml/.venv/Scripts/python -m pip install -r ml/requirements.txt
```

Di Linux gunakan `ml/.venv/bin/python`. Bila Python berada di lokasi lain, isi `PREDICTION_PYTHON` di `.env`.

## Cara kerja

1. Data: `order_items` dari pesanan lunas 365 hari terakhir. Pesanan batal dan simulasi (`SIM-`) tidak dipakai.
2. Fitur per produk per hari: hari, akhir pekan, harga, rata-rata penjualan 2 dan 4 minggu, rata-rata pada hari
   yang sama, penjualan terakhir pada hari yang sama, tren, dan umur produk. Semua fitur riwayat berjarak minimal
   7 hari dari hari yang diprediksi.
3. Uji: 20% hari terakhir disisihkan. MAE, RMSE, WAPE, dan R² dibandingkan dengan pembanding rata-rata 2 minggu.
4. Prediksi: rata-rata keluaran Random Forest dan XGBoost untuk 7 hari ke depan.
5. Produk potensial: 3 prediksi unit tertinggi per tenant dari menu yang tersedia.

Model baru dilatih setelah ada minimal **28 hari berjualan**. Di bawah itu aplikasi menampilkan bahwa data belum cukup.
Prediksi berjalan otomatis sekali sehari, tetapi produk hanya disiarkan setelah dikonfirmasi admin.
