import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  Loader2,
  MapPin,
  Navigation,
  Package,
  ParkingSquare,
  Pencil,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import busatoGlobo from '@/assets/busato-globo.png';
import { supabase } from '@/integrations/supabase/client';
import { normalizePlateKey } from '@/lib/equipamentos-service';
import {
  DIRECIONAMENTO_EQUIPAMENTO_META,
  FALLBACK_MECANICO_DOC_ID,
  PRIORIDADE_MECANICO_META,
  STATUS_ORDEM_MECANICO_META,
  diffMinutesIso,
  ensureFallbackOrdensSyncedToTable,
  formatIsoDateTimeShortBr,
  formatMinutesHuman,
  getTodayIsoSp,
  loadOrdensMecanicoCampo,
  saveOrdemMecanicoCampo,
  sortOrdensFilaAtiva,
  syncChegadaMecanicoComFrota,
  syncConclusaoMecanicoComFrotaECco,
  type DirecionamentoEquipamento,
  type MecanicoCampoExternalLink,
  type OrdemMecanicoCampo,
} from '@/lib/mecanico-campo-service';
import {
  broadcastLiveEquipmentAlert,
  playEquipmentAlertSound,
  showAndroidSystemNotification,
  subscribeLiveEquipmentAlerts,
  useAndroidFieldAppConfig,
  type LiveEquipmentAlertEvent,
} from '@/lib/pwa-alert-engine';
import {
  AndroidAppAndAlertBar,
  LiveEquipmentAlertModal,
} from '@/components/equipamentos/LiveEquipmentAlertModal';

interface ExternalMecanicoLinkInfo {
  id: string;
  titulo: string;
  mecanico_nome: string;
}

interface OrderRepairDraft {
  diagnostico: string;
  servicoExecutado: string;
  pecasUtilizadas: string;
  direcionamento: DirecionamentoEquipamento | '';
  previsaoData: string;
  osManutencao: string;
}

const LS_MECANICO_NOME_KEY = 'busato_mecanico_campo_nome_v1';

// Atalhos de 1 toque para o mecânico preencher rápido no celular sem precisar digitar tudo
const QUICK_REPAIR_CHIPS: Array<{ label: string; text: string }> = [
  { label: '🔧 Mangueira / Hidráulico', text: 'Reparo / troca de mangueira e conexão hidráulica' },
  { label: '🛞 Pneu / Borracharia', text: 'Atendimento de borracharia / reparo ou troca de pneu' },
  { label: '⚡ Elétrica / Partida', text: 'Reparo elétrico / bateria / sistema de partida' },
  { label: '🛢️ Óleo / Vazamento', text: 'Sanado vazamento e completado nível de óleo/fluido' },
  { label: '🔩 Reaperto / Ajuste', text: 'Reaperto mecânico e regulagem em campo' },
  { label: '🌡️ Motor / Arrefecimento', text: 'Intervenção no motor / sistema de arrefecimento' },
  { label: '🚿 Bomba / Implemento', text: 'Reparo na bomba / implemento operacional' },
  { label: '🔍 Inspeção / Diagnóstico', text: 'Inspeção técnica e diagnóstico realizado em campo' },
];

const QUICK_PARTS_CHIPS: string[] = [
  'Mangueira Hidráulica',
  'O-ring / Vedação',
  'Óleo Hidráulico',
  'Óleo Motor',
  'Pneu / Câmara',
  'Filtro',
  'Fusível / Relé',
  'Correia',
];

const PRIMARY_DESTINATIONS: Array<{
  key: DirecionamentoEquipamento;
  title: string;
  subtitle: string;
  activeClass: string;
  iconBgClass: string;
  submitLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: 'LIBERADO_OPERACAO',
    title: 'LIBERADO P/ OPERAR',
    subtitle: 'Consertado! Volta a rodar agora na frente',
    activeClass: 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/40',
    iconBgClass: 'bg-emerald-600 text-white',
    submitLabel: 'FINALIZAR E LIBERAR P/ OPERAR',
    Icon: CheckCircle2,
  },
  {
    key: 'LIBERADO_RESERVA',
    title: 'LIBERADO P/ RESERVA',
    subtitle: 'Pronto e disponível em stand-by no pátio',
    activeClass: 'border-cyan-600 bg-cyan-50 text-cyan-950 ring-2 ring-cyan-500/40',
    iconBgClass: 'bg-cyan-600 text-white',
    submitLabel: 'FINALIZAR E DEIXAR EM RESERVA',
    Icon: ParkingSquare,
  },
  {
    key: 'RECOLHER_OFICINA',
    title: 'RECOLHER P/ OFICINA',
    subtitle: 'Não reparável em campo • Levar p/ Base',
    activeClass: 'border-rose-600 bg-rose-50 text-rose-950 ring-2 ring-rose-500/40',
    iconBgClass: 'bg-rose-600 text-white',
    submitLabel: 'FINALIZAR • RECOLHER P/ OFICINA',
    Icon: Building2,
  },
  {
    key: 'AGUARDANDO_PECA',
    title: 'AGUARDANDO PEÇA',
    subtitle: 'Diagnóstico feito • Parado aguardando peça',
    activeClass: 'border-amber-600 bg-amber-50 text-amber-950 ring-2 ring-amber-500/40',
    iconBgClass: 'bg-amber-500 text-white',
    submitLabel: 'FINALIZAR • AGUARDANDO PEÇA',
    Icon: Package,
  },
];

const EXTRA_DESTINATIONS: Array<{
  key: DirecionamentoEquipamento;
  title: string;
  subtitle: string;
  submitLabel: string;
}> = [
  {
    key: 'OPERACAO_COM_RESTRICAO',
    title: '⚠️ Liberado c/ Restrição',
    subtitle: 'Roda agora, mas agendar parada na oficina',
    submitLabel: 'FINALIZAR • LIBERADO C/ RESTRIÇÃO',
  },
  {
    key: 'MANUTENCAO_EXTERNA',
    title: '🏭 Oficina Externa / Terceiro',
    subtitle: 'Encaminhar para reparo externo especializado',
    submitLabel: 'FINALIZAR • OFICINA EXTERNA',
  },
  {
    key: 'BLOQUEADO_SINISTRO',
    title: '⛔ Manter Bloqueado / SSMA',
    subtitle: 'Equipamento bloqueado por segurança / sinistro',
    submitLabel: 'FINALIZAR • MANTER BLOQUEADO',
  },
];

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function buildDraftFromOrder(o: OrdemMecanicoCampo): OrderRepairDraft {
  return {
    diagnostico: o.diagnostico_mecanico || '',
    servicoExecutado: o.servico_executado || '',
    pecasUtilizadas: o.pecas_utilizadas || '',
    direcionamento:
      (o.direcionamento_equipamento as DirecionamentoEquipamento) || 'LIBERADO_OPERACAO',
    previsaoData: o.previsao_liberacao_data || '',
    osManutencao: o.os_manutencao || '',
  };
}

export default function MecanicoCampoExterno() {
  const { token } = useParams<{ token: string }>();
  const location = useLocation();

  const androidApp = useAndroidFieldAppConfig({
    appName: 'Mecânico de Campo — Frota Porto',
    shortName: 'Mecânico Frota',
    routePath: `${location.pathname}${location.search}`,
    themeColor: '#0f172a',
  });

  const [alertQueue, setAlertQueue] = useState<LiveEquipmentAlertEvent[]>([]);
  const hasInitSnapshotRef = useRef<boolean>(false);
  const prevSnapshotRef = useRef<
    Map<
      string,
      {
        status: string;
        prioridade: string;
        sequencia: number;
        direcionamento: string;
      }
    >
  >(new Map());
  const recentAlertDedupeRef = useRef<Map<string, number>>(new Map());

  const enqueueLiveAlert = useCallback((evt: LiveEquipmentAlertEvent, dedupeKey?: string) => {
    const now = Date.now();
    if (dedupeKey) {
      const prevTs = recentAlertDedupeRef.current.get(dedupeKey) || 0;
      if (now - prevTs < 25000) return;
      recentAlertDedupeRef.current.set(dedupeKey, now);
    }
    playEquipmentAlertSound(evt.kind);
    showAndroidSystemNotification(evt);
    setAlertQueue((prev) => [...prev, evt]);
  }, []);

  const markLocalActionKey = useCallback((dedupeKey: string) => {
    recentAlertDedupeRef.current.set(dedupeKey, Date.now());
  }, []);

  const [loading, setLoading] = useState(true);
  const [valid, setValid] = useState(true);
  const [invalidReason, setInvalidReason] = useState('');
  const [usingAuthFallback, setUsingAuthFallback] = useState(false);
  const [usingFallbackTable, setUsingFallbackTable] = useState(false);

  const [linkInfo, setLinkInfo] = useState<ExternalMecanicoLinkInfo | null>(null);
  const [ordensAtivas, setOrdensAtivas] = useState<OrdemMecanicoCampo[]>([]);
  const [concluidasHoje, setConcluidasHoje] = useState<OrdemMecanicoCampo[]>([]);
  const [drafts, setDrafts] = useState<Record<string, OrderRepairDraft>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const [mecanicoNome, setMecanicoNome] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_MECANICO_NOME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [editingName, setEditingName] = useState<boolean>(false);
  const [filtroMecanicoFila, setFiltroMecanicoFila] = useState<string>('TODOS');
  const [mobileTab, setMobileTab] = useState<'FILA' | 'CONCLUIDOS'>('FILA');

  // Controle de expansão dos cards secundários e campos opcionais para manter a tela limpa
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [showOptionalByOrder, setShowOptionalByOrder] = useState<Record<string, boolean>>({});
  const [showExtraDestByOrder, setShowExtraDestByOrder] = useState<Record<string, boolean>>({});

  const processSnapshotAlerts = useCallback(
    (ativas: OrdemMecanicoCampo[], concluidas: OrdemMecanicoCampo[]) => {
      const nextMap = new Map<
        string,
        { status: string; prioridade: string; sequencia: number; direcionamento: string }
      >();

      const allCurrent = [...ativas, ...concluidas];
      for (const o of allCurrent) {
        const key = o.codigo_os || o.id;
        nextMap.set(key, {
          status: o.status,
          prioridade: o.prioridade,
          sequencia: o.sequencia || 1,
          direcionamento: o.direcionamento_equipamento || '',
        });
      }

      if (!hasInitSnapshotRef.current) {
        hasInitSnapshotRef.current = true;
        prevSnapshotRef.current = nextMap;
        return;
      }

      const prevMap = prevSnapshotRef.current;
      const hora = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date());

      for (const o of ativas) {
        const key = o.codigo_os || o.id;
        const prev = prevMap.get(key);
        if (!prev) {
          enqueueLiveAlert(
            {
              id: `snap-new-${key}-${Date.now()}`,
              senderId: 'snapshot',
              kind: 'DISPATCH_URGENT',
              categoriaLabel: 'NOVO EQUIPAMENTO NA FILA',
              titulo: `${o.placa} direcionado para atendimento!`,
              placa: o.placa,
              tipoEquipamento: o.tipo_equipamento,
              subtitulo: o.defeito_relatado,
              local: `${o.local_tipo}${o.local_detalhe ? ` — ${o.local_detalhe}` : ''}`,
              prioridade: PRIORIDADE_MECANICO_META[o.prioridade]?.shortLabel || o.prioridade,
              sequencia: o.sequencia,
              responsavel: o.direcionado_por_nome || 'Gestão de Frotas',
              horario: hora,
            },
            `${key}:NEW`
          );
        } else if (
          prev.prioridade !== o.prioridade ||
          (prev.sequencia !== (o.sequencia || 1) && (o.sequencia || 1) === 1)
        ) {
          enqueueLiveAlert(
            {
              id: `snap-seq-${key}-${Date.now()}`,
              senderId: 'snapshot',
              kind: 'DISPATCH_URGENT',
              categoriaLabel: 'ATUALIZAÇÃO DE FILA / PRIORIDADE',
              titulo: `${o.placa} atualizado para ${o.sequencia}º da fila!`,
              placa: o.placa,
              tipoEquipamento: o.tipo_equipamento,
              subtitulo: o.defeito_relatado,
              local: `${o.local_tipo}${o.local_detalhe ? ` — ${o.local_detalhe}` : ''}`,
              prioridade: PRIORIDADE_MECANICO_META[o.prioridade]?.shortLabel || o.prioridade,
              sequencia: o.sequencia,
              responsavel: o.direcionado_por_nome || 'Gestão de Frotas',
              horario: hora,
            },
            `${key}:PRIO:${o.prioridade}:${o.sequencia}`
          );
        } else if (prev.status !== 'NO_EQUIPAMENTO' && o.status === 'NO_EQUIPAMENTO') {
          enqueueLiveAlert(
            {
              id: `snap-arr-${key}-${Date.now()}`,
              senderId: 'snapshot',
              kind: 'ARRIVAL_INFO',
              categoriaLabel: 'ATENDIMENTO INICIADO',
              titulo: `Mecânico chegou no equipamento ${o.placa}`,
              placa: o.placa,
              tipoEquipamento: o.tipo_equipamento,
              local: `${o.local_tipo}${o.local_detalhe ? ` — ${o.local_detalhe}` : ''}`,
              responsavel: o.mecanico_nome,
              horario: hora,
            },
            `${key}:CHEGADA`
          );
        }
      }

      for (const c of concluidas) {
        const key = c.codigo_os || c.id;
        const prev = prevMap.get(key);
        if (prev && prev.status !== 'CONCLUIDO') {
          const isRel =
            c.direcionamento_equipamento === 'LIBERADO_OPERACAO' ||
            c.direcionamento_equipamento === 'LIBERADO_RESERVA' ||
            c.direcionamento_equipamento === 'OPERACAO_COM_RESTRICAO';
          const dMeta = c.direcionamento_equipamento
            ? DIRECIONAMENTO_EQUIPAMENTO_META[c.direcionamento_equipamento]
            : null;
          enqueueLiveAlert(
            {
              id: `snap-done-${key}-${Date.now()}`,
              senderId: 'snapshot',
              kind: isRel ? 'RELEASE_SUCCESS' : 'DIRECTION_WARNING',
              categoriaLabel: isRel ? 'EQUIPAMENTO LIBERADO' : 'NOVO DIRECIONAMENTO',
              titulo: isRel
                ? `${c.placa} liberado pelo Mecânico!`
                : `${c.placa}: ${dMeta?.shortLabel || 'Novo direcionamento'}`,
              placa: c.placa,
              tipoEquipamento: c.tipo_equipamento,
              detalheServico: c.servico_executado,
              direcionamentoLabel: dMeta?.label || '',
              responsavel: c.mecanico_nome,
              horario: hora,
            },
            `${key}:CONCLUIR:${c.direcionamento_equipamento}`
          );
        }
      }

      prevSnapshotRef.current = nextMap;
    },
    [enqueueLiveAlert]
  );

  const loadContext = useCallback(
    async (silent = false) => {
      if (!token) {
        setValid(false);
        setInvalidReason('Token do Mecânico de Campo ausente.');
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);
      try {
      await ensureFallbackOrdensSyncedToTable();

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { data, error } = await db.rpc('get_external_mecanico_campo_context', {
        p_token: token,
      });

      if (error) {
        try {
          const [{ ordens, usingFallback }, fbLinksRes] = await Promise.all([
            loadOrdensMecanicoCampo(),
            db
              .from('busato_cadastros')
              .select('payload')
              .eq('id', FALLBACK_MECANICO_DOC_ID)
              .maybeSingle(),
          ]);

          const fbLinks: MecanicoCampoExternalLink[] = Array.isArray(
            fbLinksRes?.data?.payload?.links
          )
            ? fbLinksRes.data.payload.links
            : [];
          const matchedLink = fbLinks.find((l) => l.token === token);
          if (matchedLink && !matchedLink.ativo) {
            setValid(false);
            setInvalidReason('Este link do Mecânico de Campo foi desativado.');
            return;
          }

          const lMeta: ExternalMecanicoLinkInfo = matchedLink
            ? {
                id: matchedLink.id,
                titulo: matchedLink.titulo,
                mecanico_nome: matchedLink.mecanico_nome || '',
              }
            : {
                id: 'direct',
                titulo: 'Mecânico de Campo',
                mecanico_nome: '',
              };

          const today = getTodayIsoSp();
          const ativas = sortOrdensFilaAtiva(
            ordens.filter(
              (o) =>
                STATUS_ORDEM_MECANICO_META[o.status]?.isActive &&
                (!lMeta.mecanico_nome ||
                  !o.mecanico_nome ||
                  o.mecanico_nome.trim().toUpperCase() === lMeta.mecanico_nome.trim().toUpperCase())
            )
          );
          const concl = ordens
            .filter(
              (o) =>
                o.status === 'CONCLUIDO' &&
                (o.data_referencia === today || (o.concluido_em || '').slice(0, 10) === today) &&
                (!lMeta.mecanico_nome ||
                  o.mecanico_nome.trim().toUpperCase() === lMeta.mecanico_nome.trim().toUpperCase())
            )
            .slice(0, 25);

          setUsingAuthFallback(true);
          setUsingFallbackTable(usingFallback);
          setValid(true);
          setLinkInfo(lMeta);
          setOrdensAtivas(ativas);
          setConcluidasHoje(concl);
          processSnapshotAlerts(ativas, concl);

          if (!mecanicoNome) {
            if (lMeta.mecanico_nome) {
              setMecanicoNome(lMeta.mecanico_nome);
            } else {
              const uniqueMecs = Array.from(
                new Set(ativas.map((o) => (o.mecanico_nome || '').trim()).filter(Boolean))
              );
              if (uniqueMecs.length === 1) setMecanicoNome(uniqueMecs[0]);
            }
          }

          setDrafts((prev) => {
            const next: Record<string, OrderRepairDraft> = {};
            ativas.forEach((o) => {
              next[o.id] = prev[o.id] || buildDraftFromOrder(o);
            });
            return next;
          });
          return;
        } catch {
          // sem sessão autenticada e sem migration aplicada
        }

        setValid(false);
        setInvalidReason(
          'Para acesso externo sem login no celular do Mecânico de Campo, execute a migração SQL (20261211103000_mecanico_campo_ordens.sql) no SQL Editor do Supabase.'
        );
        return;
      }

      if (!data?.valid) {
        setValid(false);
        setInvalidReason(data?.reason || 'Link inválido ou desativado.');
        return;
      }

      setUsingAuthFallback(false);
      setValid(true);
      const lInfo: ExternalMecanicoLinkInfo = data.link;
      setLinkInfo(lInfo);

      let ativas: OrdemMecanicoCampo[] = Array.isArray(data.ordens_ativas)
        ? data.ordens_ativas
        : [];
      let concl: OrdemMecanicoCampo[] = Array.isArray(data.concluidas_hoje)
        ? data.concluidas_hoje
        : [];

      try {
        const extra = await loadOrdensMecanicoCampo();
        if (extra.ordens.length > 0) {
          const codesAtivas = new Set(ativas.map((o) => o.codigo_os || o.id));
          const missingAtivas = extra.ordens.filter(
            (o) =>
              STATUS_ORDEM_MECANICO_META[o.status]?.isActive &&
              !codesAtivas.has(o.codigo_os || o.id) &&
              (!lInfo?.mecanico_nome ||
                !o.mecanico_nome ||
                o.mecanico_nome.trim().toUpperCase() === lInfo.mecanico_nome.trim().toUpperCase())
          );
          if (missingAtivas.length > 0) ativas = [...ativas, ...missingAtivas];

          const today = getTodayIsoSp();
          const codesConcl = new Set(concl.map((o) => o.codigo_os || o.id));
          const missingConcl = extra.ordens.filter(
            (o) =>
              o.status === 'CONCLUIDO' &&
              (o.data_referencia === today || (o.concluido_em || '').slice(0, 10) === today) &&
              !codesConcl.has(o.codigo_os || o.id)
          );
          if (missingConcl.length > 0) concl = [...missingConcl, ...concl];
        }
      } catch {
        // acesso anônimo segue apenas com a RPC
      }

      ativas = sortOrdensFilaAtiva(ativas);
      setOrdensAtivas(ativas);
      setConcluidasHoje(concl);
      processSnapshotAlerts(ativas, concl);

      if (!mecanicoNome) {
        if (lInfo?.mecanico_nome) {
          setMecanicoNome(lInfo.mecanico_nome);
        } else {
          const uniqueMecs = Array.from(
            new Set(ativas.map((o) => (o.mecanico_nome || '').trim()).filter(Boolean))
          );
          if (uniqueMecs.length === 1) setMecanicoNome(uniqueMecs[0]);
        }
      }

      setDrafts((prev) => {
        const next: Record<string, OrderRepairDraft> = {};
        ativas.forEach((o) => {
          next[o.id] = prev[o.id] || buildDraftFromOrder(o);
        });
        return next;
      });
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token, mecanicoNome, processSnapshotAlerts]
  );

  useEffect(() => {
    loadContext(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Escuta Broadcast instantâneo (< 200ms), Realtime DB e Polling silencioso (12s) para nunca perder alerta no Android
  useEffect(() => {
    if (!token || !valid) return;

    const unsubBroadcast = subscribeLiveEquipmentAlerts((evt) => {
      const dedupeKey = evt.direcionamentoLabel
        ? `${evt.placa}:BROADCAST:${evt.direcionamentoLabel}:${evt.horario}`
        : `${evt.placa}:BROADCAST:${evt.kind}:${evt.horario}`;
      enqueueLiveAlert(evt, dedupeKey);
      loadContext(true);
    });

    const channel = supabase
      .channel(`mecanico_ext_realtime_${token.slice(0, 8)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mecanico_campo_ordens' },
        () => loadContext(true)
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'busato_cadastros',
          filter: `id=eq.${FALLBACK_MECANICO_DOC_ID}`,
        },
        () => loadContext(true)
      )
      .subscribe();

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadContext(true);
      }
    }, 12000);

    return () => {
      unsubBroadcast();
      window.clearInterval(pollTimer);
      supabase.removeChannel(channel);
    };
  }, [token, valid, loadContext, enqueueLiveAlert]);

  const handleMecanicoChange = (val: string) => {
    setMecanicoNome(val);
    try {
      localStorage.setItem(LS_MECANICO_NOME_KEY, val);
    } catch {
      // ignore
    }
  };

  const updateDraft = (id: string, patch: Partial<OrderRepairDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: {
        ...(prev[id] || {
          diagnostico: '',
          servicoExecutado: '',
          pecasUtilizadas: '',
          direcionamento: 'LIBERADO_OPERACAO',
          previsaoData: '',
          osManutencao: '',
        }),
        ...patch,
      },
    }));
  };

  const handleQuickRepairChip = (orderId: string, chipText: string) => {
    const cur = drafts[orderId]?.servicoExecutado?.trim() || '';
    if (!cur) {
      updateDraft(orderId, { servicoExecutado: chipText });
      return;
    }
    if (cur.toUpperCase().includes(chipText.toUpperCase())) return;
    updateDraft(orderId, { servicoExecutado: `${cur}; ${chipText}` });
  };

  const handleQuickPartChip = (orderId: string, partName: string) => {
    const cur = drafts[orderId]?.pecasUtilizadas?.trim() || '';
    if (!cur) {
      updateDraft(orderId, { pecasUtilizadas: partName });
      return;
    }
    if (cur.toUpperCase().includes(partName.toUpperCase())) return;
    updateDraft(orderId, { pecasUtilizadas: `${cur}, ${partName}` });
  };

  const executeAction = async (
    ordem: OrdemMecanicoCampo,
    acao: 'DESLOCAMENTO' | 'CHEGADA' | 'PROGRESSO' | 'CONCLUIR'
  ) => {
    const mec = mecanicoNome.trim() || ordem.mecanico_nome || linkInfo?.mecanico_nome || '';
    if (!mec) {
      setEditingName(true);
      toast.error('Digite ou toque no seu nome no topo antes de iniciar.');
      return;
    }

    const draft = drafts[ordem.id] || buildDraftFromOrder(ordem);

    if (acao === 'CONCLUIR') {
      if (!draft.servicoExecutado.trim()) {
        toast.error(
          `Toque em uma opção rápida ou descreva o que foi feito na máquina ${ordem.placa}.`
        );
        return;
      }
      if (!draft.direcionamento) {
        toast.error(`Escolha o destino da máquina ${ordem.placa}.`);
        return;
      }
    }

    setBusyId(ordem.id);
    try {
      try {
        localStorage.setItem(LS_MECANICO_NOME_KEY, mec);
      } catch {
        // ignore
      }

      const applyLocalSuccess = (saved: OrdemMecanicoCampo) => {
        const oKey = saved.codigo_os || saved.id;
        if (acao === 'CONCLUIR') {
          const isRel =
            saved.direcionamento_equipamento === 'LIBERADO_OPERACAO' ||
            saved.direcionamento_equipamento === 'LIBERADO_RESERVA' ||
            saved.direcionamento_equipamento === 'OPERACAO_COM_RESTRICAO';
          const dMeta = saved.direcionamento_equipamento
            ? DIRECIONAMENTO_EQUIPAMENTO_META[saved.direcionamento_equipamento]
            : null;

          markLocalActionKey(`${oKey}:CONCLUIR:${saved.direcionamento_equipamento}`);
          playEquipmentAlertSound(isRel ? 'RELEASE_SUCCESS' : 'DIRECTION_WARNING');

          broadcastLiveEquipmentAlert({
            kind: isRel ? 'RELEASE_SUCCESS' : 'DIRECTION_WARNING',
            categoriaLabel: isRel ? 'EQUIPAMENTO LIBERADO' : 'NOVO DIRECIONAMENTO',
            titulo: isRel
              ? `${saved.placa} liberado pelo Mecânico!`
              : `${saved.placa}: ${dMeta?.shortLabel || 'Novo direcionamento'}`,
            placa: saved.placa,
            tipoEquipamento: saved.tipo_equipamento,
            detalheServico: saved.servico_executado,
            direcionamentoLabel: dMeta?.label || '',
            local: `${saved.local_tipo}${saved.local_detalhe ? ` — ${saved.local_detalhe}` : ''}`,
            responsavel: mec,
          });

          setOrdensAtivas((prev) => prev.filter((x) => x.id !== saved.id));
          setConcluidasHoje((prev) => [saved, ...prev]);
          setExpandedOrderId(null);
          toast.success(`✅ ${saved.placa} finalizado e atualizado na Frota!`);
        } else {
          if (acao === 'CHEGADA') {
            markLocalActionKey(`${oKey}:CHEGADA`);
            playEquipmentAlertSound('ARRIVAL_INFO');
            broadcastLiveEquipmentAlert({
              kind: 'ARRIVAL_INFO',
              categoriaLabel: 'MECÂNICO NO EQUIPAMENTO',
              titulo: `Mecânico chegou no equipamento ${saved.placa}`,
              placa: saved.placa,
              tipoEquipamento: saved.tipo_equipamento,
              subtitulo: saved.defeito_relatado,
              local: `${saved.local_tipo}${saved.local_detalhe ? ` — ${saved.local_detalhe}` : ''}`,
              responsavel: mec,
            });
          }

          setOrdensAtivas((prev) =>
            sortOrdensFilaAtiva(prev.map((x) => (x.id === saved.id ? saved : x)))
          );
          if (acao === 'CHEGADA') setExpandedOrderId(saved.id);
          toast.success(
            acao === 'CHEGADA'
              ? `📍 Chegada registrada em ${saved.placa}!`
              : acao === 'DESLOCAMENTO'
              ? `🚗 Em deslocamento para ${saved.placa}!`
              : '💾 Rascunho salvo!'
          );
        }
      };

      const runDirectSave = async () => {
        const nowIso = new Date().toISOString();
        let updated: OrdemMecanicoCampo = { ...ordem, mecanico_nome: mec, updated_at: nowIso };
        if (acao === 'DESLOCAMENTO') {
          updated = {
            ...updated,
            status: 'EM_DESLOCAMENTO',
            deslocamento_inicio_em: ordem.deslocamento_inicio_em || nowIso,
          };
        } else if (acao === 'CHEGADA') {
          updated = {
            ...updated,
            status: 'NO_EQUIPAMENTO',
            chegada_equipamento_em: ordem.chegada_equipamento_em || nowIso,
          };
        } else if (acao === 'PROGRESSO') {
          updated = {
            ...updated,
            diagnostico_mecanico: draft.diagnostico.trim(),
            servico_executado: draft.servicoExecutado.trim(),
            pecas_utilizadas: draft.pecasUtilizadas.trim(),
            direcionamento_equipamento: draft.direcionamento,
            previsao_liberacao_data: draft.previsaoData,
            os_manutencao: draft.osManutencao.trim().toUpperCase(),
          };
        } else if (acao === 'CONCLUIR') {
          updated = {
            ...updated,
            status: 'CONCLUIDO',
            chegada_equipamento_em: ordem.chegada_equipamento_em || nowIso,
            concluido_em: nowIso,
            diagnostico_mecanico: draft.diagnostico.trim(),
            servico_executado: draft.servicoExecutado.trim(),
            pecas_utilizadas: draft.pecasUtilizadas.trim(),
            direcionamento_equipamento: draft.direcionamento,
            previsao_liberacao_data: draft.previsaoData,
            os_manutencao: draft.osManutencao.trim().toUpperCase(),
          };
        }

        const saved = await saveOrdemMecanicoCampo(updated, usingFallbackTable);
        if (acao === 'CHEGADA') await syncChegadaMecanicoComFrota({ ordem: saved });
        if (acao === 'CONCLUIR') await syncConclusaoMecanicoComFrotaECco({ ordem: saved });
        applyLocalSuccess(saved);
      };

      if (usingAuthFallback) {
        await runDirectSave();
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { data, error } = await db.rpc('submit_external_mecanico_campo_action', {
        p_token: token,
        p_ordem_id: ordem.id,
        p_acao: acao,
        p_mecanico_nome: mec,
        p_diagnostico: draft.diagnostico.trim(),
        p_servico_executado: draft.servicoExecutado.trim(),
        p_pecas_utilizadas: draft.pecasUtilizadas.trim(),
        p_direcionamento: draft.direcionamento || '',
        p_previsao_data: draft.previsaoData || '',
        p_os_manutencao: draft.osManutencao.trim().toUpperCase(),
      });

      if (error || !data?.ok) {
        try {
          await runDirectSave();
          return;
        } catch {
          toast.error(data?.error || error?.message || 'Não foi possível registrar a ação.');
          return;
        }
      }

      applyLocalSuccess(data.ordem as OrdemMecanicoCampo);
    } finally {
      setBusyId(null);
    }
  };

  const mecanicosNaFila = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of ordensAtivas) {
      const m = (o.mecanico_nome || '').trim();
      if (m) map.set(m, (map.get(m) || 0) + 1);
    }
    return Array.from(map.entries()).map(([nome, qtd]) => ({ nome, qtd }));
  }, [ordensAtivas]);

  const ordensVisiveis = useMemo(() => {
    if (filtroMecanicoFila === 'TODOS') return ordensAtivas;
    return ordensAtivas.filter(
      (o) =>
        !o.mecanico_nome ||
        o.mecanico_nome.trim().toUpperCase() === filtroMecanicoFila.trim().toUpperCase()
    );
  }, [ordensAtivas, filtroMecanicoFila]);

  const todayIso = useMemo(() => getTodayIsoSp(), []);

  if (loading && ordensAtivas.length === 0 && concluidasHoje.length === 0) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
        <p className="text-base font-bold text-slate-700">Carregando atendimentos...</p>
      </div>
    );
  }

  if (!valid) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-sm p-6 text-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">Link Indisponível</h1>
          <p className="text-sm text-slate-600 leading-relaxed">{invalidReason}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-16 select-none">
      {/* Cabeçalho Mobile Limpo com Botão Grande de Atualizar */}
      <header className="bg-slate-900 text-white sticky top-0 z-30 shadow-md">
        <div className="max-w-xl mx-auto px-3.5 py-3 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={busatoGlobo}
              alt="Busato"
              className="w-10 h-10 rounded-xl object-contain bg-white p-1 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-base font-extrabold truncate">Mecânico de Campo</h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  AO VIVO
                </span>
              </div>
              <p className="text-xs text-slate-300 truncate">
                {mecanicoNome ? `👨‍🔧 ${mecanicoNome}` : linkInfo?.titulo || 'Frota Porto'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => loadContext(false)}
            disabled={loading}
            className="h-11 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 active:scale-95 border border-white/15 text-xs font-bold flex items-center gap-1.5 shrink-0 transition-transform"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-3.5 pt-3.5 space-y-3.5">
        {/* Barra App Android + Alerta Sonoro & Tela Acesa */}
        <AndroidAppAndAlertBar
          isInstalled={androidApp.isInstalled}
          canNativeInstall={androidApp.canNativeInstall}
          onPromptInstall={androidApp.promptNativeInstall}
          wakeLockActive={androidApp.wakeLockActive}
          onToggleWakeLock={androidApp.toggleWakeLock}
        />

        {/* Identificação Compacta e Toque Rápido de Mecânico */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-3 shadow-xs space-y-2.5">
          {!mecanicoNome || editingName ? (
            <div className="space-y-2">
              <label className="text-xs font-extrabold uppercase tracking-wide text-slate-600 flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-blue-600" />
                Qual seu nome?
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={mecanicoNome}
                  onChange={(e) => handleMecanicoChange(e.target.value)}
                  placeholder="Digite seu nome..."
                  className="flex-1 h-12 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {mecanicoNome.trim() && (
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="h-12 px-4 rounded-xl bg-blue-600 text-white text-sm font-extrabold active:scale-95"
                  >
                    OK
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Em Atendimento</p>
                  <p className="text-sm font-extrabold text-slate-900 truncate">{mecanicoNome}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingName(true)}
                className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-600 flex items-center gap-1 active:scale-95"
              >
                <Pencil className="w-3.5 h-3.5" />
                Trocar
              </button>
            </div>
          )}

          {mecanicosNaFila.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pt-1 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setFiltroMecanicoFila('TODOS')}
                className={`h-10 px-3.5 rounded-xl text-xs font-extrabold border whitespace-nowrap transition-all active:scale-95 ${
                  filtroMecanicoFila === 'TODOS'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                Toda Fila ({ordensAtivas.length})
              </button>
              {mecanicosNaFila.map((m) => {
                const active =
                  filtroMecanicoFila.trim().toUpperCase() === m.nome.trim().toUpperCase();
                return (
                  <button
                    key={m.nome}
                    type="button"
                    onClick={() => {
                      setFiltroMecanicoFila(m.nome);
                      handleMecanicoChange(m.nome);
                      setEditingName(false);
                    }}
                    className={`h-10 px-3.5 rounded-xl text-xs font-extrabold border whitespace-nowrap transition-all active:scale-95 ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {m.nome} ({m.qtd})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Abas Grandes p/ Polegar: Fila vs Concluídos Hoje */}
        <div className="grid grid-cols-2 gap-2 bg-slate-200/80 p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => setMobileTab('FILA')}
            className={`h-11 rounded-xl text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all ${
              mobileTab === 'FILA'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            <Wrench className="w-4 h-4 text-blue-600" />
            Para Atender ({ordensVisiveis.length})
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('CONCLUIDOS')}
            className={`h-11 rounded-xl text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all ${
              mobileTab === 'CONCLUIDOS'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            Feitos Hoje ({concluidasHoje.length})
          </button>
        </div>

        {mobileTab === 'CONCLUIDOS' ? (
          concluidasHoje.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-2">
              <History className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-base font-extrabold text-slate-800">
                Nenhum atendimento finalizado hoje
              </p>
              <p className="text-sm text-slate-500">
                Os equipamentos que você concluir aparecerão aqui.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {concluidasHoje.map((c) => {
                const dMeta = c.direcionamento_equipamento
                  ? DIRECIONAMENTO_EQUIPAMENTO_META[c.direcionamento_equipamento]
                  : null;
                return (
                  <div
                    key={c.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-sm font-black">
                          {c.placa}
                        </span>
                        <span className="text-sm font-bold text-slate-700">
                          {c.tipo_equipamento}
                        </span>
                      </div>
                      <span className="text-xs font-bold text-slate-400">
                        {formatIsoDateTimeShortBr(c.concluido_em).slice(-5)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-800">
                      <strong>Feito:</strong> {c.servico_executado}
                    </p>
                    {dMeta && (
                      <span
                        className={`inline-block px-3 py-1 rounded-xl text-xs font-extrabold border ${dMeta.badgeClass}`}
                      >
                        {dMeta.label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : ordensVisiveis.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-2.5 shadow-xs">
            <CheckCircle2 className="w-14 h-14 text-emerald-500 mx-auto" />
            <h2 className="text-lg font-extrabold text-slate-900">
              Tudo em dia! Sem chamados na fila.
            </h2>
            <p className="text-sm text-slate-500 leading-relaxed">
              Quando a Gestão de Frotas direcionar um equipamento, ele aparecerá aqui na ordem de
              atendimento.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {ordensVisiveis.map((ordem, idx) => {
              const prioMeta =
                PRIORIDADE_MECANICO_META[ordem.prioridade] || PRIORIDADE_MECANICO_META.NORMAL;
              const isNoEquip = ordem.status === 'NO_EQUIPAMENTO';
              const isDesloc = ordem.status === 'EM_DESLOCAMENTO';
              const isBusy = busyId === ordem.id;
              const isPrimaryCard = idx === 0 || isNoEquip || expandedOrderId === ordem.id;

              const draft = drafts[ordem.id] || buildDraftFromOrder(ordem);
              const selectedDirMeta = draft.direcionamento
                ? DIRECIONAMENTO_EQUIPAMENTO_META[draft.direcionamento]
                : null;
              const needsPrevisao =
                selectedDirMeta &&
                selectedDirMeta.statusFrota !== 'DISPONIVEL' &&
                selectedDirMeta.statusFrota !== 'RESERVA';
              const reparoMin = ordem.chegada_equipamento_em
                ? diffMinutesIso(ordem.chegada_equipamento_em, null)
                : null;

              const showOptional =
                showOptionalByOrder[ordem.id] ||
                Boolean(draft.pecasUtilizadas) ||
                Boolean(draft.diagnostico);

              const isExtraSelected = EXTRA_DESTINATIONS.some(
                (e) => e.key === draft.direcionamento
              );
              const showExtraDest = showExtraDestByOrder[ordem.id] || isExtraSelected;

              const submitBtnText =
                PRIMARY_DESTINATIONS.find((d) => d.key === draft.direcionamento)?.submitLabel ||
                EXTRA_DESTINATIONS.find((d) => d.key === draft.direcionamento)?.submitLabel ||
                'FINALIZAR ATENDIMENTO';

              return (
                <div
                  key={ordem.id}
                  className={`bg-white rounded-3xl border-2 shadow-sm overflow-hidden transition-all ${
                    isNoEquip
                      ? 'border-emerald-500 ring-2 ring-emerald-200'
                      : idx === 0
                      ? 'border-blue-600'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Faixa de Topo se for o #1 da vez ou Em Reparo */}
                  {(isNoEquip || idx === 0) && (
                    <div
                      className={`px-4 py-2 text-xs font-black uppercase tracking-wider flex items-center justify-between ${
                        isNoEquip ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white'
                      }`}
                    >
                      <span>
                        {isNoEquip
                          ? '🔧 EM CONSERTO AGORA'
                          : `👉 ATENDER AGORA (${ordem.sequencia || 1}º DA FILA)`}
                      </span>
                      <span>{ordem.codigo_os}</span>
                    </div>
                  )}

                  {/* Identificação Grande da Máquina */}
                  <div
                    role={!isPrimaryCard ? 'button' : undefined}
                    onClick={() => {
                      if (!isPrimaryCard) setExpandedOrderId(ordem.id);
                    }}
                    className="p-4 flex items-center justify-between gap-3 bg-slate-50/70 border-b border-slate-100"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-12 h-12 rounded-2xl flex flex-col items-center justify-center font-black shrink-0 ${
                          isNoEquip
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-slate-900 text-white'
                        }`}
                      >
                        <span className="text-base leading-none">{ordem.sequencia || idx + 1}º</span>
                        <span className="text-[9px] font-bold opacity-75">FILA</span>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xl font-black tracking-tight text-slate-900 font-mono">
                            {ordem.placa}
                          </span>
                          {ordem.te_tag &&
                            normalizePlateKey(ordem.te_tag) !== normalizePlateKey(ordem.placa) && (
                              <span className="px-2 py-0.5 rounded-lg bg-slate-200 text-slate-800 font-mono text-xs font-bold">
                                {ordem.te_tag}
                              </span>
                            )}
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold border ${prioMeta.badgeClass}`}
                          >
                            {prioMeta.shortLabel}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-600 truncate">
                          {ordem.tipo_equipamento} • Setor {ordem.setor}
                        </p>
                      </div>
                    </div>

                    {!isPrimaryCard && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedOrderId(ordem.id);
                        }}
                        className="h-10 px-3 rounded-xl bg-slate-200/80 text-slate-800 text-xs font-extrabold shrink-0"
                      >
                        Abrir
                      </button>
                    )}
                  </div>

                  {/* Resumo Direto: ONDE ESTÁ + QUAL O PROBLEMA */}
                  <div className="p-4 space-y-3.5">
                    <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0 mt-0.5">
                          <MapPin className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] font-extrabold uppercase text-slate-400">
                            Onde está o equipamento
                          </p>
                          <p className="text-base font-extrabold text-slate-900 leading-snug">
                            {ordem.local_tipo}
                            {ordem.local_detalhe ? ` — ${ordem.local_detalhe}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-2.5 pt-2 border-t border-slate-200/70">
                        <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 mt-0.5">
                          <AlertTriangle className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] font-extrabold uppercase text-rose-600">
                            Problema / Demanda
                          </p>
                          <p className="text-base font-bold text-slate-900 leading-snug">
                            {ordem.defeito_relatado}
                          </p>
                        </div>
                      </div>

                      {ordem.orientacao_gestor && (
                        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-950">
                          <strong>Orientação:</strong> {ordem.orientacao_gestor}
                        </div>
                      )}
                    </div>

                    {/* Se for um card secundário da fila (2º, 3º...), recolhe botões pesados até tocar em Abrir */}
                    {!isPrimaryCard ? (
                      <button
                        type="button"
                        onClick={() => setExpandedOrderId(ordem.id)}
                        className="w-full h-12 rounded-2xl border-2 border-slate-200 bg-slate-50 text-sm font-extrabold text-slate-700 flex items-center justify-center gap-2 active:scale-[0.99]"
                      >
                        <ChevronDown className="w-4 h-4" />
                        Atender este Equipamento
                      </button>
                    ) : !isNoEquip ? (
                      /* ETAPA 1: BOTÕES GRANDES DE CHEGADA E DESLOCAMENTO */
                      <div className="space-y-2.5 pt-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => executeAction(ordem, 'CHEGADA')}
                          className="w-full h-16 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white shadow-md px-4 flex items-center justify-center gap-3 transition-all disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="w-6 h-6 animate-spin" />
                          ) : (
                            <MapPin className="w-6 h-6 shrink-0" />
                          )}
                          <div className="text-left">
                            <p className="text-base font-black leading-tight">
                              CHEGUEI NO EQUIPAMENTO
                            </p>
                            <p className="text-xs font-medium text-emerald-100">
                              Toque aqui ao encostar na máquina
                            </p>
                          </div>
                        </button>

                        {!isDesloc ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => executeAction(ordem, 'DESLOCAMENTO')}
                            className="w-full h-12 rounded-2xl border-2 border-sky-200 bg-sky-50 hover:bg-sky-100 active:scale-[0.98] text-sky-900 text-sm font-extrabold flex items-center justify-center gap-2 transition-all disabled:opacity-60"
                          >
                            <Navigation className="w-4 h-4 text-sky-600" />
                            ESTOU INDO P/ O EQUIPAMENTO
                          </button>
                        ) : (
                          <div className="h-12 rounded-2xl bg-sky-50 border border-sky-200 px-4 flex items-center justify-center gap-2 text-sm font-extrabold text-sky-800">
                            <Navigation className="w-4 h-4 text-sky-600 shrink-0" />
                            Em deslocamento desde{' '}
                            {formatIsoDateTimeShortBr(ordem.deslocamento_inicio_em).slice(-5)}
                          </div>
                        )}
                      </div>
                    ) : (
                      /* ETAPA 2: JÁ ESTÁ NA MÁQUINA — PREENCHIMENTO RÁPIDO EM 2 PASSOS */
                      <div className="space-y-4 pt-1">
                        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between text-sm text-emerald-900">
                          <span className="font-extrabold flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 animate-pulse" />
                            Chegou às{' '}
                            {formatIsoDateTimeShortBr(ordem.chegada_equipamento_em).slice(-5)}
                          </span>
                          <span className="font-black bg-white px-2.5 py-0.5 rounded-lg border border-emerald-200 text-xs">
                            <Clock className="w-3.5 h-3.5 inline mr-1" />
                            {formatMinutesHuman(reparoMin)}
                          </span>
                        </div>

                        {/* PASSO 1: O QUE FOI CONSERTADO (BOTÕES RÁPIDOS + TEXTO GRANDE) */}
                        <div className="space-y-2">
                          <label className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-black inline-flex items-center justify-center">
                              1
                            </span>
                            O que você fez / consertou? *
                          </label>

                          <p className="text-xs text-slate-500 flex items-center gap-1">
                            <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                            Toque para preencher rápido ou escreva abaixo:
                          </p>

                          <div className="grid grid-cols-2 gap-1.5">
                            {QUICK_REPAIR_CHIPS.map((chip) => {
                              const isAdded = draft.servicoExecutado
                                .toUpperCase()
                                .includes(chip.text.toUpperCase());
                              return (
                                <button
                                  key={chip.label}
                                  type="button"
                                  onClick={() => handleQuickRepairChip(ordem.id, chip.text)}
                                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-extrabold text-left transition-all active:scale-[0.98] ${
                                    isAdded
                                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {chip.label}
                                </button>
                              );
                            })}
                          </div>

                          <textarea
                            rows={2}
                            value={draft.servicoExecutado}
                            onChange={(e) =>
                              updateDraft(ordem.id, { servicoExecutado: e.target.value })
                            }
                            placeholder="Descreva ou complemente o que foi consertado..."
                            className="w-full rounded-2xl border-2 border-slate-300 bg-white p-3.5 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                          />

                          {/* Campos opcionais recolhidos por padrão para não poluir */}
                          <button
                            type="button"
                            onClick={() =>
                              setShowOptionalByOrder((p) => ({
                                ...p,
                                [ordem.id]: !showOptional,
                              }))
                            }
                            className="w-full h-10 rounded-xl bg-slate-100 text-xs font-extrabold text-slate-700 flex items-center justify-center gap-1.5"
                          >
                            {showOptional ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                            {showOptional
                              ? 'Ocultar Peças e Causa (Opcional)'
                              : '+ Informar Peças Trocadas ou Causa (Opcional)'}
                          </button>

                          {showOptional && (
                            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-3">
                              <div className="space-y-1.5">
                                <label className="text-xs font-extrabold uppercase text-slate-600">
                                  Peças / Materiais Utilizados
                                </label>
                                <div className="flex flex-wrap gap-1.5">
                                  {QUICK_PARTS_CHIPS.map((pt) => (
                                    <button
                                      key={pt}
                                      type="button"
                                      onClick={() => handleQuickPartChip(ordem.id, pt)}
                                      className="h-8 px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700 active:scale-95"
                                    >
                                      + {pt}
                                    </button>
                                  ))}
                                </div>
                                <input
                                  type="text"
                                  value={draft.pecasUtilizadas}
                                  onChange={(e) =>
                                    updateDraft(ordem.id, { pecasUtilizadas: e.target.value })
                                  }
                                  placeholder="Ex: 1x Mangueira 1/2, 5L Óleo..."
                                  className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900"
                                />
                              </div>

                              <div className="space-y-1">
                                <label className="text-xs font-extrabold uppercase text-slate-600">
                                  Causa do Defeito (Opcional)
                                </label>
                                <input
                                  type="text"
                                  value={draft.diagnostico}
                                  onChange={(e) =>
                                    updateDraft(ordem.id, { diagnostico: e.target.value })
                                  }
                                  placeholder="O que causou a quebra?"
                                  className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900"
                                />
                              </div>
                            </div>
                          )}
                        </div>

                        {/* PASSO 2: DIRECIONAMENTO DA MÁQUINA (4 CARTÕES GRANDES E CLAROS) */}
                        <div className="space-y-2">
                          <label className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-black inline-flex items-center justify-center">
                              2
                            </span>
                            Como ficou o equipamento? *
                          </label>

                          <div className="grid grid-cols-1 gap-2">
                            {PRIMARY_DESTINATIONS.map((dest) => {
                              const active = draft.direcionamento === dest.key;
                              const DestIcon = dest.Icon;
                              return (
                                <button
                                  key={dest.key}
                                  type="button"
                                  onClick={() =>
                                    updateDraft(ordem.id, { direcionamento: dest.key })
                                  }
                                  className={`w-full min-h-[64px] p-3 rounded-2xl border-2 flex items-center gap-3 text-left transition-all active:scale-[0.99] ${
                                    active
                                      ? dest.activeClass
                                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                                  }`}
                                >
                                  <div
                                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                                      active
                                        ? dest.iconBgClass
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    <DestIcon className="w-6 h-6" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-black leading-tight">
                                      {dest.title}
                                    </p>
                                    <p className="text-xs opacity-80 mt-0.5 leading-snug">
                                      {dest.subtitle}
                                    </p>
                                  </div>
                                  <div
                                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                      active
                                        ? 'border-current bg-current/15'
                                        : 'border-slate-300'
                                    }`}
                                  >
                                    {active && (
                                      <div className="w-2.5 h-2.5 rounded-full bg-current" />
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          {/* Opções Extras de Direcionamento */}
                          <button
                            type="button"
                            onClick={() =>
                              setShowExtraDestByOrder((p) => ({
                                ...p,
                                [ordem.id]: !showExtraDest,
                              }))
                            }
                            className="w-full h-9 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center justify-center gap-1"
                          >
                            {showExtraDest ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                            Outras opções (Restrição / Oficina Externa / Bloqueio)
                          </button>

                          {showExtraDest && (
                            <div className="space-y-1.5 pt-0.5">
                              {EXTRA_DESTINATIONS.map((ext) => {
                                const active = draft.direcionamento === ext.key;
                                return (
                                  <button
                                    key={ext.key}
                                    type="button"
                                    onClick={() =>
                                      updateDraft(ordem.id, { direcionamento: ext.key })
                                    }
                                    className={`w-full p-3 rounded-2xl border-2 text-left transition-all ${
                                      active
                                        ? 'border-blue-600 bg-blue-50 text-blue-950'
                                        : 'border-slate-200 bg-slate-50 text-slate-700'
                                    }`}
                                  >
                                    <p className="text-sm font-extrabold">{ext.title}</p>
                                    <p className="text-xs opacity-75">{ext.subtitle}</p>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Previsão Simplificada com Botões de 1 Toque quando ficar parada */}
                        {needsPrevisao && (
                          <div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-3.5 space-y-2.5">
                            <label className="text-xs font-extrabold uppercase text-amber-900 block">
                              Previsão de Liberação (Opcional)
                            </label>
                            <div className="grid grid-cols-4 gap-1.5">
                              {[
                                { label: 'Hoje', val: todayIso },
                                { label: 'Amanhã', val: addDaysIso(todayIso, 1) },
                                { label: '+2 Dias', val: addDaysIso(todayIso, 2) },
                                { label: 'Limpar', val: '' },
                              ].map((q) => (
                                <button
                                  key={q.label}
                                  type="button"
                                  onClick={() =>
                                    updateDraft(ordem.id, { previsaoData: q.val })
                                  }
                                  className={`h-10 rounded-xl text-xs font-extrabold border ${
                                    draft.previsaoData === q.val && q.val !== ''
                                      ? 'bg-amber-600 text-white border-amber-600'
                                      : 'bg-white text-amber-950 border-amber-200'
                                  }`}
                                >
                                  {q.label}
                                </button>
                              ))}
                            </div>
                            <input
                              type="date"
                              value={draft.previsaoData}
                              onChange={(e) =>
                                updateDraft(ordem.id, { previsaoData: e.target.value })
                              }
                              className="w-full h-11 rounded-xl border border-amber-300 bg-white px-3 text-base font-semibold text-slate-900"
                            />
                          </div>
                        )}

                        {/* BOTÃO FINAL GIGANTE PARA CONCLUIR */}
                        <div className="space-y-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => executeAction(ordem, 'CONCLUIR')}
                            className="w-full h-16 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white shadow-lg px-4 flex items-center justify-center gap-2.5 text-base font-black tracking-wide transition-all disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="w-6 h-6 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-6 h-6 shrink-0" />
                            )}
                            <span>{submitBtnText}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => executeAction(ordem, 'PROGRESSO')}
                            className="w-full h-11 rounded-xl border border-slate-300 bg-slate-50 text-slate-700 text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-[0.99]"
                          >
                            <Save className="w-4 h-4" />
                            Salvar Rascunho e Continuar Depois
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Pop-Up Sonoro Automático a cada Liberação ou Novo Direcionamento */}
      <LiveEquipmentAlertModal
        alertEvent={alertQueue[0] || null}
        queueCount={alertQueue.length}
        onDismiss={() => setAlertQueue((prev) => prev.slice(1))}
      />
    </div>
  );
}
