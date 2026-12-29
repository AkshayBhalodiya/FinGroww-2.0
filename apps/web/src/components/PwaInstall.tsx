'use client';

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaInstall() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }

    // iOS has no install prompt; the user adds the app from Safari's Share menu.
    const standalone = window.matchMedia('(display-mode: standalone)').matches;
    setIsIos(!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent));

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => setPromptEvent(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!promptEvent && !isIos) return null;

  async function onInstall() {
    if (!promptEvent) {
      setShowHelp((open) => !open);
      return;
    }
    await promptEvent.prompt();
    await promptEvent.userChoice;
    setPromptEvent(null);
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <button type="button" className="nav-item" style={{ background: 'transparent', width: '100%' }} onClick={onInstall}>
        <Download size={16} strokeWidth={1.5} />
        <span>Install app</span>
      </button>
      {showHelp && (
        <p style={{ margin: 0, padding: '0 12px', fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
          In Safari, tap Share, then &quot;Add to Home Screen&quot;.
        </p>
      )}
    </div>
  );
}
