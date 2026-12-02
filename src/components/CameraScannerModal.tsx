import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, X, AlertCircle, RefreshCw } from 'lucide-react';

interface CameraScannerModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  onDetected: (decodedText: string) => void;
  onClose: () => void;
}

export default function CameraScannerModal({
  open,
  title = 'Scan QR / Barcode',
  subtitle = 'Arahkan kamera ke QR Code atau Barcode CODE128 pada layar HP pelanggan.',
  onDetected,
  onClose,
}: CameraScannerModalProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const containerId = `ngolab-qr-reader-${rawId}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const handledRef = useRef(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    handledRef.current = false;
    setError('');
    setStarting(true);

    const stopScanner = async () => {
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (!instance) return;
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // Ignore stop errors during unmount
      }
      try {
        instance.clear();
      } catch {
        // Ignore clear errors
      }
    };

    const startScanner = async () => {
      try {
        const instance = new Html5Qrcode(containerId, {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
          ],
          verbose: false,
        });
        scannerRef.current = instance;

        const config = { fps: 12, qrbox: { width: 250, height: 170 } };
        const onSuccess = (decodedText: string) => {
          if (!active || handledRef.current) return;
          const clean = String(decodedText || '').trim();
          if (!clean) return;
          handledRef.current = true;
          stopScanner().finally(() => {
            if (active) onDetected(clean);
          });
        };
        const onFailure = () => {
          // Abaikan frame tanpa kode
        };

        try {
          await instance.start({ facingMode: 'environment' }, config, onSuccess, onFailure);
        } catch {
          const cameras = await Html5Qrcode.getCameras();
          if (!cameras || cameras.length === 0) {
            throw new Error('Kamera tidak ditemukan pada perangkat ini.');
          }
          await instance.start(cameras[0].id, config, onSuccess, onFailure);
        }

        if (active) setStarting(false);
      } catch (err: any) {
        if (active) {
          setStarting(false);
          setError(err?.message || 'Gagal mengakses kamera. Pastikan izin kamera diaktifkan di browser.');
        }
      }
    };

    const timer = window.setTimeout(() => {
      if (active) startScanner();
    }, 80);

    return () => {
      active = false;
      window.clearTimeout(timer);
      stopScanner();
    };
  }, [open, containerId, onDetected]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <Camera size={17} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
              <p className="text-[11px] text-slate-500">Mendukung QR Code &amp; Barcode CODE128</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup kamera scanner"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">{subtitle}</p>

          <div className="relative rounded-xl overflow-hidden bg-slate-950 min-h-[260px] flex items-center justify-center border border-slate-200 dark:border-slate-800">
            <div id={containerId} className="w-full" />
            {starting && !error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-xs">
                <RefreshCw size={20} className="animate-spin text-primary" />
                <span>Mengaktifkan kamera...</span>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full h-10 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Tutup Scanner
          </button>
        </div>
      </div>
    </div>
  );
}
