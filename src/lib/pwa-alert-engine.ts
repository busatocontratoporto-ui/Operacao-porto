import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export type AlertSoundKind =
  | 'DISPATCH_URGENT' // Novo equipamento direcionado p/ mecânico ou mudança p/ 1º/Urgente
  | 'RELEASE_SUCCESS' // Equipamento liberado (Operação / Reserva)
  | 'DIRECTION_WARNING' // Novo direcionamento (Recolher p/ Oficina / Aguardando Peça / Bloqueado)
  | 'ARRIVAL_INFO'; // Mecânico chegou no equipamento

export interface LiveEquipmentAlertEvent {
  id: string;
  senderId: string;
  kind: AlertSoundKind;
  categoriaLabel: string;
  titulo: string;
  placa: string;
  tipoEquipamento: string;
  subtitulo?: string;
  detalheServico?: string;
  direcionamentoLabel?: string;
  responsavel?: string;
  local?: string;
  prioridade?: string;
  sequencia?: number;
  horario: string;
}

export const LS_EXTERNAL_PWA_ROUTE_KEY = 'busato_pwa_external_route_v1';
const LS_SOUND_ENABLED_KEY = 'busato_live_alert_sound_v1';
const BROADCAST_CHANNEL_NAME = 'busato_frota_live_alerts_v1';

// Identificador único desta aba/aparelho para evitar duplicar alerta da própria ação local
export const CURRENT_TAB_SENDER_ID = `tab-${Date.now()}-${Math.random()
  .toString(36)
  .slice(2, 8)}`;

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockedListenersBound = false;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      try {
        sharedAudioCtx = new Ctx();
      } catch {
        sharedAudioCtx = null;
      }
    }
  }
  if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function ensureAudioAutoUnlockBound(): void {
  if (typeof window === 'undefined' || audioUnlockedListenersBound) return;
  audioUnlockedListenersBound = true;

  const unlock = () => {
    const ctx = getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

export function isAlertSoundEnabled(): boolean {
  try {
    const v = localStorage.getItem(LS_SOUND_ENABLED_KEY);
    return v === null ? true : v === 'true';
  } catch {
    return true;
  }
}

export function setAlertSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(LS_SOUND_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'triangle',
  peakGain = 0.28
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.02);
  gain.gain.setValueAtTime(peakGain, now + Math.max(0.03, duration - 0.04));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/**
 * Emite alerta sonoro industrial nítido (Web Audio API — funciona offline no Android sem depender de MP3 externo)
 * + vibração háptica em celulares Android.
 */
export function playEquipmentAlertSound(kind: AlertSoundKind, forcePlay = false): void {
  if (!forcePlay && !isAlertSoundEnabled()) return;

  // Vibração Android (quando suportado pelo aparelho)
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      if (kind === 'DISPATCH_URGENT') {
        navigator.vibrate([280, 110, 280, 110, 420]);
      } else if (kind === 'RELEASE_SUCCESS') {
        navigator.vibrate([180, 90, 260]);
      } else if (kind === 'DIRECTION_WARNING') {
        navigator.vibrate([250, 120, 250]);
      } else {
        navigator.vibrate([160, 80, 160]);
      }
    } catch {
      // ignore
    }
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    if (kind === 'DISPATCH_URGENT') {
      // Alerta duplo de chamado / novo direcionamento de atendimento (alto contraste sonoro)
      scheduleTone(ctx, 880, 0.0, 0.16, 'square', 0.22);
      scheduleTone(ctx, 1174.66, 0.18, 0.2, 'square', 0.24);
      scheduleTone(ctx, 880, 0.44, 0.16, 'square', 0.22);
      scheduleTone(ctx, 1318.51, 0.62, 0.28, 'square', 0.25);
    } else if (kind === 'RELEASE_SUCCESS') {
      // Acorde ascendente claro de Liberação de Equipamento (Dó -> Mi -> Sol -> Dó6)
      scheduleTone(ctx, 523.25, 0.0, 0.13, 'triangle', 0.3);
      scheduleTone(ctx, 659.25, 0.13, 0.13, 'triangle', 0.3);
      scheduleTone(ctx, 783.99, 0.26, 0.14, 'triangle', 0.32);
      scheduleTone(ctx, 1046.5, 0.41, 0.34, 'triangle', 0.34);
    } else if (kind === 'DIRECTION_WARNING') {
      // Alerta de redirecionamento (Recolher p/ Oficina / Aguardando Peça / Bloqueado)
      scheduleTone(ctx, 740, 0.0, 0.18, 'sawtooth', 0.2);
      scheduleTone(ctx, 554.37, 0.21, 0.22, 'sawtooth', 0.22);
      scheduleTone(ctx, 740, 0.5, 0.18, 'sawtooth', 0.2);
      scheduleTone(ctx, 554.37, 0.71, 0.26, 'sawtooth', 0.22);
    } else {
      // Chegada do mecânico no equipamento
      scheduleTone(ctx, 587.33, 0.0, 0.14, 'triangle', 0.28);
      scheduleTone(ctx, 880, 0.16, 0.24, 'triangle', 0.3);
    }
  } catch {
    // ignore
  }
}

export async function requestAndroidNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const res = await Notification.requestPermission();
    return res === 'granted';
  } catch {
    return false;
  }
}

export function showAndroidSystemNotification(evt: LiveEquipmentAlertEvent): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const bodyLines = [
    `${evt.placa} (${evt.tipoEquipamento})`,
    evt.direcionamentoLabel ? `Destino: ${evt.direcionamentoLabel}` : '',
    evt.detalheServico || evt.subtitulo || '',
    evt.local ? `Local: ${evt.local}` : '',
  ]
    .filter(Boolean)
    .join(' • ');

  const options: NotificationOptions = {
    body: bodyLines,
    icon: '/logo.png',
    badge: '/logo.png',
    tag: `frota-alert-${evt.id}`,
    renotify: true,
  } as NotificationOptions;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => reg.showNotification(evt.titulo, options))
      .catch(() => {
        try {
          new Notification(evt.titulo, options);
        } catch {
          // ignore
        }
      });
  } else {
    try {
      new Notification(evt.titulo, options);
    } catch {
      // ignore
    }
  }
}

/**
 * Envia evento em tempo real via Supabase Broadcast (< 200ms) para todos os celulares e computadores
 * que estiverem com o link aberto (mesmo sem login administrativo / role anon).
 */
export async function broadcastLiveEquipmentAlert(
  partial: Omit<LiveEquipmentAlertEvent, 'id' | 'senderId' | 'horario'>
): Promise<void> {
  const horario = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());

  const fullEvent: LiveEquipmentAlertEvent = {
    ...partial,
    id: `alrt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    senderId: CURRENT_TAB_SENDER_ID,
    horario,
  };

  try {
    const ch = supabase.channel(`${BROADCAST_CHANNEL_NAME}_pub_${Date.now()}`);
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        ch.send({
          type: 'broadcast',
          event: 'equipment_live_alert',
          payload: fullEvent,
        }).finally(() => {
          setTimeout(() => {
            supabase.removeChannel(ch);
          }, 800);
        });
      }
    });
  } catch {
    // ignore
  }
}

export function subscribeLiveEquipmentAlerts(
  onAlert: (evt: LiveEquipmentAlertEvent) => void
): () => void {
  const channel = supabase
    .channel(BROADCAST_CHANNEL_NAME)
    .on('broadcast', { event: 'equipment_live_alert' }, (msg) => {
      const payload = msg?.payload as LiveEquipmentAlertEvent | undefined;
      if (!payload || !payload.placa) return;
      if (payload.senderId === CURRENT_TAB_SENDER_ID) return;
      onAlert(payload);
    })
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

// ============================================================================
// Suporte a Instalação como Aplicativo Android (PWA Standalone + Wake Lock)
// ============================================================================

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function isRunningAsInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
  );
}

export function saveExternalPwaStartRoute(pathnameAndSearch: string): void {
  try {
    if (pathnameAndSearch && pathnameAndSearch !== '/') {
      localStorage.setItem(LS_EXTERNAL_PWA_ROUTE_KEY, pathnameAndSearch);
    }
  } catch {
    // ignore
  }
}

export function useAndroidFieldAppConfig(params: {
  appName: string;
  shortName: string;
  routePath: string;
  themeColor?: string;
}) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isRunningAsInstalledApp());
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wakeLockRef = useRef<any>(null);

  useEffect(() => {
    ensureAudioAutoUnlockBound();
    saveExternalPwaStartRoute(params.routePath);

    // Atualiza título e manifesto dinâmico para que o ícone instalado no Android abra direto neste link!
    const prevTitle = document.title;
    document.title = params.appName;

    let blobUrl = '';
    try {
      const dynamicManifest = {
        name: params.appName,
        short_name: params.shortName,
        description: `${params.appName} — Operação Porto ao Vivo`,
        start_url: `${window.location.origin}${params.routePath}`,
        scope: `${window.location.origin}/`,
        display: 'standalone',
        orientation: 'portrait-primary',
        background_color: '#f1f5f9',
        theme_color: params.themeColor || '#0f172a',
        icons: [
          { src: `${window.location.origin}/logo.png`, sizes: '192x192', type: 'image/png' },
          { src: `${window.location.origin}/logo.png`, sizes: '512x512', type: 'image/png' },
          {
            src: `${window.location.origin}/logo.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      };
      const blob = new Blob([JSON.stringify(dynamicManifest)], {
        type: 'application/manifest+json',
      });
      blobUrl = URL.createObjectURL(blob);
      let manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
      if (!manifestLink) {
        manifestLink = document.createElement('link');
        manifestLink.rel = 'manifest';
        document.head.appendChild(manifestLink);
      }
      manifestLink.href = blobUrl;
    } catch {
      // ignore
    }

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      document.title = prevTitle;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [params.appName, params.shortName, params.routePath, params.themeColor]);

  const promptNativeInstall = useCallback(async (): Promise<'installed' | 'dismissed' | 'manual'> => {
    if (!deferredPrompt) return 'manual';
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        return 'installed';
      }
      return 'dismissed';
    } catch {
      return 'manual';
    }
  }, [deferredPrompt]);

  const toggleWakeLock = useCallback(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nav = navigator as any;
    if (!nav?.wakeLock) return false;

    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return false;
    }

    try {
      const sentinel = await nav.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener?.('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  return {
    isInstalled,
    canNativeInstall: Boolean(deferredPrompt),
    promptNativeInstall,
    wakeLockActive,
    toggleWakeLock,
  };
}
