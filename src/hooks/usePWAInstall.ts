import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Module-level singleton capture so late-mounted components (e.g. menu items) still receive beforeinstallprompt
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedInstalled = false;
const listeners = new Set<() => void>();
let initialized = false;

function notifyListeners() {
  for (const fn of listeners) fn();
}

function initSingletonListeners() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  sharedInstalled =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    sharedInstalled = true;
    sharedDeferredPrompt = null;
    notifyListeners();
  });
}

if (typeof window !== 'undefined') {
  initSingletonListeners();
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => sharedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => sharedInstalled);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    initSingletonListeners();
    const ua = window.navigator.userAgent;
    setIsIOS(/iPad|iPhone|iPod/.test(ua) && !(window as unknown as { MSStream?: unknown }).MSStream);

    const sync = () => {
      setDeferredPrompt(sharedDeferredPrompt);
      setIsInstalled(sharedInstalled);
    };
    sync();
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    const promptEvt = sharedDeferredPrompt || deferredPrompt;
    if (!promptEvt) return false;
    await promptEvt.prompt();
    const { outcome } = await promptEvt.userChoice;
    sharedDeferredPrompt = null;
    notifyListeners();
    return outcome === 'accepted';
  }, [deferredPrompt]);

  return {
    canInstallNative: !!deferredPrompt && !isInstalled,
    canShowIOSGuide: isIOS && !isInstalled && !deferredPrompt,
    isInstalled,
    promptInstall,
  };
}
