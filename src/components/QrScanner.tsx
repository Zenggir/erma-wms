'use client';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

/** Сканер QR/штрихкодов камерой телефона (html5-qrcode) */
export default function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);
  const id = useRef(`qr-${Math.random().toString(36).slice(2)}`);
  const cb = useRef(onResult);
  cb.current = onResult;

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let scanner: any;
    let stopped = false;
    (async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (stopped) return;
        scanner = new Html5Qrcode(id.current);
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          (text: string) => {
            if (done.current) return;
            done.current = true;
            scanner.stop().catch(() => undefined).finally(() => cb.current(text));
          },
          () => undefined,
        );
      } catch (e) {
        setError('Не удалось открыть камеру. Разрешите доступ к камере в настройках браузера (нужен HTTPS).');
        console.error(e);
      }
    })();
    return () => {
      stopped = true;
      if (scanner?.isScanning) scanner.stop().catch(() => undefined);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black">
      <div className="flex items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <p className="font-medium">Наведите камеру на QR-код</p>
        <button onClick={onClose} aria-label="Закрыть"><X className="h-6 w-6" /></button>
      </div>
      <div className="flex flex-1 items-center justify-center">
        <div id={id.current} className="w-full max-w-md" />
      </div>
      {error && <p className="p-4 text-center text-sm text-rose-300">{error}</p>}
    </div>
  );
}
