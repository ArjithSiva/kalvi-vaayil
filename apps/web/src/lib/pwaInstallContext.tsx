import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import { isIosSafari, isStandaloneMode } from './pwaDetect.js';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaInstallContextValue {
  canInstall: boolean;
  isInstalled: boolean;
  isIos: boolean;
  installing: boolean;
  promptInstall: () => Promise<void>;
}

const PwaInstallContext = createContext<PwaInstallContextValue>({
  canInstall: false,
  isInstalled: false,
  isIos: false,
  installing: false,
  promptInstall: async () => undefined,
});

const IosInstallDialog = lazy(() =>
  import('../components/IosInstallDialog.js').then((m) => ({ default: m.IosInstallDialog })),
);

export function PwaInstallProvider({ children }: { children: ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isStandaloneMode());
  const [installing, setInstalling] = useState(false);
  const [iosDialogOpen, setIosDialogOpen] = useState(false);
  const [isIos] = useState<boolean>(() => isIosSafari());

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (!isStandaloneMode()) {
        setDeferredPrompt(e as BeforeInstallPromptEvent);
      }
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setIosDialogOpen(false);
    };
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
        setIosDialogOpen(false);
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    mq?.addEventListener?.('change', onDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      mq?.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (isInstalled) return;
    if (deferredPrompt) {
      setInstalling(true);
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
        }
        setDeferredPrompt(null);
      } finally {
        setInstalling(false);
      }
      return;
    }
    if (isIos) {
      setIosDialogOpen(true);
    }
  }, [deferredPrompt, isInstalled, isIos]);

  const canInstall = !isInstalled && (Boolean(deferredPrompt) || isIos);

  return (
    <PwaInstallContext.Provider
      value={{ canInstall, isInstalled, isIos, installing, promptInstall }}
    >
      {children}
      {iosDialogOpen && (
        <Suspense fallback={null}>
          <IosInstallDialog open={iosDialogOpen} onClose={() => setIosDialogOpen(false)} />
        </Suspense>
      )}
    </PwaInstallContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePwaInstall() {
  return useContext(PwaInstallContext);
}
