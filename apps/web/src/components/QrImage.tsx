import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrImageProps {
  value: string;
  size?: number;
  label: string;
}

/** Renders a QR code as an image. Always on a white tile so it scans in dark mode too. */
export function QrImage({ value, size = 220, label }: QrImageProps) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let live = true;
    void QRCode.toDataURL(value, { margin: 1, width: size * 2, errorCorrectionLevel: 'M' }).then(
      (url) => {
        if (live) setSrc(url);
      },
    );
    return () => {
      live = false;
    };
  }, [value, size]);

  return (
    <div
      style={{
        display: 'inline-block',
        background: '#fff',
        padding: 10,
        border: '1px solid var(--kv-line)',
      }}
    >
      {src ? (
        <img src={src} width={size} height={size} alt={label} style={{ display: 'block' }} />
      ) : (
        <div style={{ width: size, height: size }} aria-hidden="true" />
      )}
    </div>
  );
}
