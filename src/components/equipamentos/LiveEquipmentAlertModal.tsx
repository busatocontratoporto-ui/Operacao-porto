import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Download,
  MapPin,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  isAlertSoundEnabled,
  playEquipmentAlertSound,
  requestAndroidNotificationPermission,
  setAlertSoundEnabled,
  type LiveEquipmentAlertEvent,
} from '@/lib/pwa-alert-engine';

interface LiveEquipmentAlertModalProps {
  alertEvent: LiveEquipmentAlertEvent | null;
  queueCount?: number;
  onDismiss: () => void;
}

export function LiveEquipmentAlertModal({
  alertEvent,
  queueCount = 0,
  onDismiss,
}: LiveEquipmentAlertModalProps) {
  if (!alertEvent) return null;

  const isRelease = alertEvent.kind === 'RELEASE_SUCCESS';
  const isDispatch = alertEvent.kind === 'DISPATCH_URGENT';
  const isDirection = alertEvent.kind === 'DIRECTION_WARNING';

  const headerStyle = isRelease
    ? 'bg-emerald-600 text-white'
    : isDispatch
    ? 'bg-rose-600 text-white'
    : isDirection
    ? 'bg-amber-500 text-slate-950'
    : 'bg-sky-600 text-white';

  const HeaderIcon = isRelease
    ? CheckCircle2
    : isDispatch
    ? BellRing
    : isDirection
    ? AlertTriangle
    : MapPin;

  return (
    <Dialog
      open={Boolean(alertEvent)}
      onOpenChange={(open) => {
        if (!open) onDismiss();
      }}
    >
      <DialogContent className="sm:max-w-md w-[calc(100%-1.5rem)] p-0 overflow-hidden rounded-3xl border-2 border-slate-300 shadow-2xl">
        <div className={`px-5 py-4 flex items-center justify-between gap-3 ${headerStyle}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-black/15 flex items-center justify-center shrink-0">
              <HeaderIcon className="w-6 h-6 animate-bounce" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-black uppercase tracking-wider opacity-90">
                {alertEvent.categoriaLabel} • {alertEvent.horario}
              </p>
              <DialogTitle className="text-base sm:text-lg font-black leading-tight text-current">
                {alertEvent.titulo}
              </DialogTitle>
            </div>
          </div>

          {queueCount > 1 && (
            <span className="px-2.5 py-1 rounded-full bg-black/20 text-xs font-black shrink-0">
              +{queueCount - 1}
            </span>
          )}
        </div>

        <DialogHeader className="sr-only">
          <DialogDescription>{alertEvent.titulo}</DialogDescription>
        </DialogHeader>

        <div className="p-5 space-y-4 bg-white text-slate-900">
          {/* Placa Gigante + Tipo */}
          <div className="rounded-2xl bg-slate-100 border border-slate-200 p-4 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <span className="inline-block px-3 py-1 rounded-xl bg-slate-900 text-white font-mono text-xl font-black tracking-wide">
                {alertEvent.placa}
              </span>
              <p className="text-sm font-extrabold text-slate-700 mt-1">
                {alertEvent.tipoEquipamento}
              </p>
            </div>

            <div className="text-right space-y-1">
              {alertEvent.sequencia && (
                <span className="inline-block px-3 py-1 rounded-xl bg-blue-600 text-white text-xs font-black">
                  {alertEvent.sequencia}º DA FILA
                </span>
              )}
              {alertEvent.prioridade && (
                <p className="text-xs font-extrabold uppercase text-rose-600">
                  Prioridade: {alertEvent.prioridade}
                </p>
              )}
              {alertEvent.direcionamentoLabel && (
                <span
                  className={`inline-block px-3 py-1 rounded-xl text-xs font-black border ${
                    isRelease
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'bg-amber-50 text-amber-900 border-amber-300'
                  }`}
                >
                  {alertEvent.direcionamentoLabel}
                </span>
              )}
            </div>
          </div>

          {/* Detalhes do Evento */}
          <div className="space-y-2 text-sm">
            {alertEvent.local && (
              <p className="text-slate-700 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
                <span>
                  <strong>Local:</strong> {alertEvent.local}
                </span>
              </p>
            )}

            {alertEvent.subtitulo && (
              <p className="text-slate-800">
                <strong>Demanda / Motivo:</strong> {alertEvent.subtitulo}
              </p>
            )}

            {alertEvent.detalheServico && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-slate-900">
                <p className="text-xs font-extrabold uppercase text-blue-700 flex items-center gap-1 mb-0.5">
                  <Wrench className="w-3.5 h-3.5" /> Serviço / Conserto Registrado
                </p>
                <p className="text-sm font-semibold">{alertEvent.detalheServico}</p>
              </div>
            )}

            {alertEvent.responsavel && (
              <p className="text-xs font-semibold text-slate-500">
                Responsável: <strong className="text-slate-800">{alertEvent.responsavel}</strong>
              </p>
            )}
          </div>

          {/* Botões Grandes de Confirmação */}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => playEquipmentAlertSound(alertEvent.kind, true)}
              className="h-13 px-3.5 rounded-2xl border-2 border-slate-200 bg-slate-50 text-slate-700 text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-95 shrink-0"
              title="Tocar alerta sonoro novamente"
            >
              <Volume2 className="w-4 h-4" />
              Som
            </button>

            <button
              type="button"
              onClick={onDismiss}
              className="flex-1 h-13 py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-base font-black tracking-wide active:scale-[0.98] transition-transform"
            >
              ENTENDIDO
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface AndroidAppAndAlertBarProps {
  isInstalled: boolean;
  canNativeInstall: boolean;
  onPromptInstall: () => Promise<'installed' | 'dismissed' | 'manual'>;
  wakeLockActive?: boolean;
  onToggleWakeLock?: () => Promise<boolean>;
  compact?: boolean;
}

export function AndroidAppAndAlertBar({
  isInstalled,
  canNativeInstall,
  onPromptInstall,
  wakeLockActive = false,
  onToggleWakeLock,
  compact = false,
}: AndroidAppAndAlertBarProps) {
  const [soundOn, setSoundOn] = useState<boolean>(() => isAlertSoundEnabled());
  const [installGuideOpen, setInstallGuideOpen] = useState<boolean>(false);

  const handleToggleSound = async () => {
    const next = !soundOn;
    setSoundOn(next);
    setAlertSoundEnabled(next);
    if (next) {
      playEquipmentAlertSound('RELEASE_SUCCESS', true);
      await requestAndroidNotificationPermission();
      toast.success('🔊 Alerta sonoro e pop-up ativados neste aparelho!');
    } else {
      toast.info('Alerta sonoro silenciado (os pop-ups na tela continuam ativos).');
    }
  };

  const handleTestAlert = async () => {
    if (!soundOn) {
      setSoundOn(true);
      setAlertSoundEnabled(true);
    }
    playEquipmentAlertSound('DISPATCH_URGENT', true);
    const granted = await requestAndroidNotificationPermission();
    toast.success(
      granted
        ? '🔊 Som, vibração e notificações Android prontos!'
        : '🔊 Som e vibração testados com sucesso!'
    );
  };

  const handleInstallClick = async () => {
    if (canNativeInstall) {
      const res = await onPromptInstall();
      if (res === 'installed') {
        toast.success('📲 Aplicativo instalado na tela inicial do seu Android!');
        return;
      }
      if (res === 'dismissed') return;
    }
    setInstallGuideOpen(true);
  };

  return (
    <>
      <div
        className={`rounded-2xl border border-slate-200 bg-white shadow-xs ${
          compact ? 'p-2.5' : 'p-3'
        } flex items-center justify-between gap-2 flex-wrap`}
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleToggleSound}
            className={`h-10 px-3 rounded-xl text-xs font-extrabold border flex items-center gap-1.5 active:scale-95 transition-all ${
              soundOn
                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {soundOn ? (
              <Volume2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500" />
            )}
            {soundOn ? 'Som: ATIVO' : 'Som: MUDO'}
          </button>

          <button
            type="button"
            onClick={handleTestAlert}
            className="h-10 px-3 rounded-xl text-xs font-extrabold border border-slate-200 bg-slate-50 text-slate-700 flex items-center gap-1.5 active:scale-95"
            title="Testar alerta sonoro e liberar áudio no navegador"
          >
            <Bell className="w-3.5 h-3.5 text-blue-600" />
            Testar Alerta
          </button>

          {onToggleWakeLock && (
            <button
              type="button"
              onClick={async () => {
                const active = await onToggleWakeLock();
                toast.info(
                  active
                    ? '☀️ Tela mantida acesa para monitorar alertas ao vivo.'
                    : 'Modo de economia de tela restaurado.'
                );
              }}
              className={`h-10 px-3 rounded-xl text-xs font-extrabold border flex items-center gap-1.5 active:scale-95 ${
                wakeLockActive
                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
              title="Manter a tela do celular acesa durante o turno"
            >
              <Sun className="w-3.5 h-3.5 text-amber-500" />
              {wakeLockActive ? 'Tela Acesa' : 'Manter Acesa'}
            </button>
          )}
        </div>

        {!isInstalled && (
          <button
            type="button"
            onClick={handleInstallClick}
            className="h-10 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs active:scale-95"
          >
            <Smartphone className="w-4 h-4" />
            Instalar App Android
          </button>
        )}
      </div>

      {/* Guia Rápido de Instalação no Android caso o Chrome exija menu manual */}
      <Dialog open={installGuideOpen} onOpenChange={setInstallGuideOpen}>
        <DialogContent className="sm:max-w-md w-[calc(100%-1.5rem)] rounded-3xl p-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-black">
              <Download className="w-5 h-5 text-blue-600" />
              Instalar como Aplicativo no Android
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              Este painel já possui tecnologia de Aplicativo Android (PWA). Instale em 3 toques
              para abrir em tela cheia direto do ícone no celular:
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2.5 text-sm text-slate-800 pt-1">
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 flex items-start gap-3">
              <span className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-black flex items-center justify-center shrink-0">
                1
              </span>
              <p>
                No navegador <strong>Chrome</strong> do Android, toque nos{' '}
                <strong>3 pontinhos (⋮)</strong> no canto superior direito.
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 flex items-start gap-3">
              <span className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-black flex items-center justify-center shrink-0">
                2
              </span>
              <p>
                Toque em <strong>"Instalar aplicativo"</strong> ou{' '}
                <strong>"Adicionar à tela inicial"</strong>.
              </p>
            </div>

            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 flex items-start gap-3 text-emerald-950">
              <span className="w-7 h-7 rounded-full bg-emerald-600 text-white text-xs font-black flex items-center justify-center shrink-0">
                3
              </span>
              <p>
                Confirme em <strong>Instalar</strong>. O ícone ficará salvo no celular abrindo
                direto neste link de trabalho com alertas sonoros!
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setInstallGuideOpen(false)}
            className="w-full h-12 rounded-2xl bg-slate-900 text-white text-sm font-black mt-2"
          >
            FECHAR
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}
