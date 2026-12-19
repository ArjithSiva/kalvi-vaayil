import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>;
}
type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

interface TokenEntryProps {
  /** Called with the scanned or pasted token. Resolve with a message to show, or throw to show an error. */
  onSubmit: (token: string) => Promise<string | void>;
  placeholder: string;
  submitLabel: string;
  hint?: string;
}

/** Accepts a QR token by camera (where the browser supports BarcodeDetector) or by pasting it. */
export function TokenEntry({ onSubmit, placeholder, submitLabel, hint }: TokenEntryProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const handledRef = useRef(false);

  const submit = useCallback(
    async (token: string) => {
      const clean = token.trim();
      if (!clean || busy) return;
      setBusy(true);
      try {
        const text = await onSubmit(clean);
        setMessage({ text: text ?? t('common.success'), error: false });
        setValue('');
      } catch (err) {
        setMessage({ text: err instanceof Error ? err.message : t('common.error'), error: true });
      } finally {
        setBusy(false);
      }
    },
    [busy, onSubmit, t],
  );

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const startCamera = async () => {
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
      .BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setMessage({ text: t('attendance.cameraUnsupported'), error: true });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      handledRef.current = false;
      setCameraOn(true);
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      const detector = new Detector({ formats: ['qr_code'] });
      timerRef.current = window.setInterval(() => {
        if (!videoRef.current || handledRef.current) return;
        void detector
          .detect(videoRef.current)
          .then((codes) => {
            const code = codes[0]?.rawValue;
            if (code && !handledRef.current) {
              handledRef.current = true;
              stopCamera();
              void submit(code);
            }
          })
          .catch(() => undefined);
      }, 400);
    } catch {
      stopCamera();
      setMessage({ text: t('attendance.cameraDenied'), error: true });
    }
  };

  const onFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(value);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
      {hint && (
        <p className="kv-muted" style={{ margin: 0 }}>
          {hint}
        </p>
      )}
      <div>
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          onClick={() => (cameraOn ? stopCamera() : void startCamera())}
        >
          {cameraOn ? t('attendance.stopCamera') : t('attendance.startCamera')}
        </button>
      </div>
      {cameraOn && (
        <video
          ref={videoRef}
          muted
          playsInline
          style={{ width: '100%', maxWidth: 360, background: '#000' }}
        />
      )}
      <form onSubmit={onFormSubmit} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <input
          className="kv-input"
          style={{ flex: '1 1 220px' }}
          placeholder={placeholder}
          aria-label={placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
        />
        <button type="submit" className="kv-btn kv-btn-primary" disabled={busy || !value.trim()}>
          {submitLabel}
        </button>
      </form>
      {message && (
        <p
          className={message.error ? 'kv-tag kv-tag-mark' : 'kv-tag'}
          role="status"
          style={{ margin: 0 }}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
