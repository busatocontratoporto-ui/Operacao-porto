import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Filter,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  Truck,
  UserCheck,
  Wrench,
  Calendar,
  AlertTriangle,
  History,
  Save,
} from 'lucide-react';
import { toast } from 'sonner';
import busatoGlobo from '@/assets/busato-globo.png';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  type EquipamentoPorto,
  type EquipamentoStatusLog,
  type StatusOperacionalEquipamento,
  STATUS_OPERACIONAL_META,
  loadGestaoEquipamentos,
  saveGestaoEquipamentos,
  normalizePlateKey,
} from '@/lib/equipamentos-service';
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

type SituacaoProgramacaoDia =
  | 'PARADA_ABERTA_CCO'
  | 'SUBSTITUIDO_POR_RESERVA'
  | 'NAO_APRESENTOU_CCO'
  | 'AGUARDANDO_CONFIRMACAO_CCO'
  | 'FORA_PROGRAMACAO';

interface ExternalEquipamentoItem extends EquipamentoPorto {
  situacaoProgramacaoDia?: SituacaoProgramacaoDia;
  detalheProgramacaoDia?: string;
}

interface ExternalLinkInfo {
  id: string;
  titulo: string;
  responsavel_nome: string;
  tipo_escopo: string;
}

interface EquipCardDraft {
  statusNovo: StatusOperacionalEquipamento;
  localManutencao: 'BASE' | 'AREA' | 'OFICINA_EXTERNA' | '';
  previsaoData: string;
  osManutencao: string;
  motivo: string;
  planoAcao: string;
}

const LS_GESTOR_FROTA_KEY = 'busato_frota_gestor_nome_v1';

const STATUS_OPTIONS_ORDER: Array<{
  value: StatusOperacionalEquipamento;
  label: string;
  short: string;
}> = [
  { value: 'MANUTENCAO_CORRETIVA', label: 'Manut. Corretiva', short: 'Corretiva' },
  { value: 'AGUARDANDO_PECA', label: 'Aguardando Peça', short: 'Aguard. Peça' },
  { value: 'MANUTENCAO_PREVENTIVA', label: 'Manut. Preventiva', short: 'Preventiva' },
  { value: 'RESERVA', label: 'Reserva / Stand-by', short: 'Reserva' },
  { value: 'DISPONIVEL', label: 'Disponível / Liberado', short: 'Disponível' },
  { value: 'SINISTRO_BLOQUEADO', label: 'Sinistro / Bloqueado', short: 'Bloqueado' },
  { value: 'INATIVO', label: 'Inativo', short: 'Inativo' },
];

function formatDateBr(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function getTodayIsoSp(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback
  }
  return new Date().toISOString().slice(0, 10);
}

function buildDraftFromEquip(eq: ExternalEquipamentoItem): EquipCardDraft {
  const isIndisp = STATUS_OPERACIONAL_META[eq.statusAtual]?.isIndisponivel;
  const autoStatus: StatusOperacionalEquipamento =
    eq.situacaoProgramacaoDia === 'PARADA_ABERTA_CCO' && !isIndisp
      ? 'MANUTENCAO_CORRETIVA'
      : eq.statusAtual || 'RESERVA';

  return {
    statusNovo: autoStatus,
    localManutencao:
      eq.localAtual ||
      (STATUS_OPERACIONAL_META[autoStatus]?.isIndisponivel ? 'BASE' : ''),
    previsaoData: eq.previsaoDisponibilidadeData || '',
    osManutencao: eq.osManutencaoAtual || '',
    motivo: eq.ultimoMotivo || eq.detalheProgramacaoDia || '',
    planoAcao: eq.ultimoPlanoAcao || '',
  };
}

function renderProgramacaoBadge(sit?: SituacaoProgramacaoDia, detalhe?: string) {
  switch (sit) {
    case 'PARADA_ABERTA_CCO':
      return (
        <span
          title={detalhe || 'Equipamento com parada corretiva aberta agora no CCO'}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 border border-rose-500/30"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
          Parada Aberta no CCO
        </span>
      );
    case 'SUBSTITUIDO_POR_RESERVA':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-800 border border-amber-500/30">
          Substituído p/ Reserva Hoje
        </span>
      );
    case 'NAO_APRESENTOU_CCO':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-700 border border-rose-500/25">
          Não Apresentou Hoje
        </span>
      );
    case 'AGUARDANDO_CONFIRMACAO_CCO':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/10 text-sky-700 border border-sky-500/25">
          Escalado (Aguard. Confirmação CCO)
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-500/10 text-slate-600 border border-slate-500/20">
          Fora da Escala Rodando
        </span>
      );
  }
}

export default function AtualizacaoStatusEquipamentosExterno() {
  const { token } = useParams<{ token: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const androidApp = useAndroidFieldAppConfig({
    appName: 'Status Frota — Gestão de Equipamentos',
    shortName: 'Status Frota',
    routePath: `${location.pathname}${location.search}`,
    themeColor: '#1e3a8a',
  });

  const [alertQueue, setAlertQueue] = useState<LiveEquipmentAlertEvent[]>([]);
  const recentDedupeRef = useRef<Map<string, number>>(new Map());

  const initialDateParam = searchParams.get('data') || '';
  const initialTipoParam = searchParams.get('tipo') || 'TODOS';

  const [loading, setLoading] = useState(true);
  const [valid, setValid] = useState(true);
  const [invalidReason, setInvalidReason] = useState('');
  const [usingAuthFallback, setUsingAuthFallback] = useState(false);

  const [linkInfo, setLinkInfo] = useState<ExternalLinkInfo | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(initialDateParam || getTodayIsoSp());
  const [datasDisponiveis, setDatasDisponiveis] = useState<string[]>([]);
  const [totalFrota, setTotalFrota] = useState<number>(0);
  const [ocultosConfirmadosOperando, setOcultosConfirmadosOperando] = useState<number>(0);
  const [equipamentos, setEquipamentos] = useState<ExternalEquipamentoItem[]>([]);
  const [logsDia, setLogsDia] = useState<EquipamentoStatusLog[]>([]);

  const [responsavelNome, setResponsavelNome] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_GESTOR_FROTA_KEY) || '';
    } catch {
      return '';
    }
  });

  const [tipoSelecionado, setTipoSelecionado] = useState<string>(initialTipoParam || 'TODOS');
  const [busca, setBusca] = useState<string>('');
  const [abaFiltro, setAbaFiltro] = useState<
    'TODOS' | 'PENDENTES_HOJE' | 'MANUTENCAO' | 'RESERVA_DISP' | 'ATUALIZADOS_HOJE'
  >('TODOS');

  const [drafts, setDrafts] = useState<Record<number, EquipCardDraft>>({});
  const [savingId, setSavingId] = useState<number | null>(null);

  const loadContext = useCallback(
    async (dateOverride?: string) => {
      if (!token) {
        setValid(false);
        setInvalidReason('Token de atualização de equipamentos ausente.');
        setLoading(false);
        return;
      }

      setLoading(true);
      const targetDt =
        dateOverride !== undefined
          ? dateOverride || getTodayIsoSp()
          : selectedDate || getTodayIsoSp();

      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = supabase as any;
        const { data, error } = await db.rpc('get_external_equipamentos_status_context', {
          p_token: token,
          p_date: targetDt,
        });

        if (error) {
          // Fallback autenticado caso a migration SQL ainda não tenha sido rodada no Supabase SQL Editor
          try {
            const [gestaoPayload, regRes, progRes, fbLinksRes] = await Promise.all([
              loadGestaoEquipamentos(),
              db.from('busato_registros').select('payload').eq('data', targetDt),
              db.from('busato_programacao').select('payload').eq('data', targetDt),
              db
                .from('busato_cadastros')
                .select('payload')
                .eq('id', 'equipamentos_external_links_v1')
                .maybeSingle(),
            ]);

            if (Array.isArray(gestaoPayload?.equipamentos) && gestaoPayload.equipamentos.length > 0) {
              const fbLinks: Array<{
                id: string;
                token: string;
                titulo: string;
                responsavel_nome: string;
                tipo_escopo: string;
                ativo: boolean;
              }> = Array.isArray(fbLinksRes?.data?.payload?.links)
                ? fbLinksRes.data.payload.links
                : [];

              const matchedFbLink = fbLinks.find((l) => l.token === token);
              if (matchedFbLink && !matchedFbLink.ativo) {
                setValid(false);
                setInvalidReason('Este link foi desativado pela gestão.');
                return;
              }

              const linkMeta: ExternalLinkInfo = matchedFbLink
                ? {
                    id: matchedFbLink.id,
                    titulo: matchedFbLink.titulo,
                    responsavel_nome: matchedFbLink.responsavel_nome || '',
                    tipo_escopo: matchedFbLink.tipo_escopo || 'TODOS',
                  }
                : {
                    id: 'direct',
                    titulo: 'Atualização de Status — Frota Porto',
                    responsavel_nome: '',
                    tipo_escopo: 'TODOS',
                  };

              // Computa placas confirmadas rodando na programação exatamente como na RPC
              const regs = Array.isArray(regRes?.data)
                ? regRes.data.map((r: { payload: Record<string, unknown> }) => r.payload).filter(Boolean)
                : [];
              const progs = Array.isArray(progRes?.data)
                ? progRes.data.map((p: { payload: Record<string, unknown> }) => p.payload).filter(Boolean)
                : [];

              const confirmedRunningKeys = new Set<string>();
              const openStopMap = new Map<string, string>();
              const swappedOutKeys = new Set<string>();
              const naoApresentouKeys = new Set<string>();
              const aguardandoKeys = new Set<string>();

              for (const p of progs) {
                const rawP = String(
                  p.placaReserva && !['NULL', 'A DEFINIR', 'S/PLACA'].includes(String(p.placaReserva).toUpperCase().trim())
                    ? p.placaReserva
                    : p.placa || ''
                );
                const kp = normalizePlateKey(rawP);
                if (kp && !['ADEFINIR', 'SPLACA'].includes(kp)) {
                  aguardandoKeys.add(kp);
                }
              }

              for (const r of regs) {
                const statusCod = String(r.statusCodigo || '');
                if (statusCod === 'CANCELADA') continue;

                const statusApres = String(r.statusApresentacao || 'AGUARDANDO');
                const reservaRaw = String(r.placaReserva || '').trim();
                const usaReserva =
                  (Boolean(r.houveTrocaEquipamento) || reservaRaw !== '') &&
                  !['', 'NULL', 'A DEFINIR', 'S/PLACA'].includes(reservaRaw.toUpperCase());

                const keyPrincipal = normalizePlateKey(String(r.placaPrincipal || ''));
                const keyReserva = normalizePlateKey(reservaRaw);
                const effectiveKey = usaReserva ? keyReserva : keyPrincipal;

                if (usaReserva && keyPrincipal) {
                  swappedOutKeys.add(keyPrincipal);
                }

                const corretivasArr = Array.isArray(r.corretivas)
                  ? (r.corretivas as Array<Record<string, unknown>>)
                  : [];
                const openCorr = corretivasArr.find((c) => Boolean(c.emAberto));
                const paradaAberta = Boolean(r.temParadaAberta) || Boolean(openCorr);

                if (!effectiveKey || ['ADEFINIR', 'SPLACA'].includes(effectiveKey)) continue;

                if (paradaAberta) {
                  openStopMap.set(
                    effectiveKey,
                    String(openCorr?.servico || openCorr?.motivo || 'Parada corretiva em aberto no CCO')
                  );
                } else if (statusApres === 'NAO_APRESENTOU') {
                  naoApresentouKeys.add(effectiveKey);
                } else if (
                  (statusApres === 'NO_HORARIO' || statusApres === 'ATRASADO') &&
                  !['NAO_APRESENTOU', 'INDISPONIVEL', 'CANCELADA', 'AGUARDANDO_APRESENTACAO'].includes(
                    statusCod
                  )
                ) {
                  confirmedRunningKeys.add(effectiveKey);
                } else {
                  aguardandoKeys.add(effectiveKey);
                }
              }

              let hiddenCount = 0;
              const pendingEquips: ExternalEquipamentoItem[] = [];

              for (const eq of gestaoPayload.equipamentos) {
                const keys = [
                  normalizePlateKey(eq.placa),
                  normalizePlateKey(eq.placaOriginal),
                  normalizePlateKey(eq.teTag),
                ].filter(Boolean);

                const isConfirmedRunning = keys.some((k) => confirmedRunningKeys.has(k));
                if (isConfirmedRunning) {
                  hiddenCount++;
                  continue;
                }

                if (
                  linkMeta.tipo_escopo !== 'TODOS' &&
                  (eq.tipoFamiliaCCO || '').toUpperCase() !== linkMeta.tipo_escopo.toUpperCase()
                ) {
                  continue;
                }

                const openMotivo = keys.map((k) => openStopMap.get(k)).find(Boolean);
                let situacaoProgramacaoDia: SituacaoProgramacaoDia = 'FORA_PROGRAMACAO';
                if (openMotivo) situacaoProgramacaoDia = 'PARADA_ABERTA_CCO';
                else if (keys.some((k) => swappedOutKeys.has(k)))
                  situacaoProgramacaoDia = 'SUBSTITUIDO_POR_RESERVA';
                else if (keys.some((k) => naoApresentouKeys.has(k)))
                  situacaoProgramacaoDia = 'NAO_APRESENTOU_CCO';
                else if (keys.some((k) => aguardandoKeys.has(k)))
                  situacaoProgramacaoDia = 'AGUARDANDO_CONFIRMACAO_CCO';

                pendingEquips.push({
                  ...eq,
                  situacaoProgramacaoDia,
                  detalheProgramacaoDia: openMotivo || '',
                });
              }

              setUsingAuthFallback(true);
              setValid(true);
              setLinkInfo(linkMeta);
              setSelectedDate(targetDt);
              setDatasDisponiveis([targetDt]);
              setTotalFrota(gestaoPayload.equipamentos.length);
              setOcultosConfirmadosOperando(hiddenCount);
              setEquipamentos(pendingEquips);
              setLogsDia(
                (gestaoPayload.statusLogs || [])
                  .filter((l) => l.dataAtualizacao === targetDt)
                  .slice(0, 40)
              );

              if (!responsavelNome && linkMeta.responsavel_nome) {
                setResponsavelNome(linkMeta.responsavel_nome);
              }

              const nextDrafts: Record<number, EquipCardDraft> = {};
              pendingEquips.forEach((eq) => {
                nextDrafts[eq.id] = buildDraftFromEquip(eq);
              });
              setDrafts(nextDrafts);
              return;
            }
          } catch {
            // fallback falhou (usuário não logado e migration ainda não aplicada)
          }

          setValid(false);
          setInvalidReason(
            'Para acesso externo sem login no celular do Gestor de Frotas, execute a migração SQL (20261210153000_equipamentos_external_status_links.sql) no SQL Editor do Supabase.'
          );
          return;
        }

        if (!data?.valid) {
          setValid(false);
          setInvalidReason(data?.reason || 'Link inválido, expirado ou desativado.');
          return;
        }

        setUsingAuthFallback(false);
        setValid(true);
        const lInfo: ExternalLinkInfo = data.link;
        setLinkInfo(lInfo);
        setSelectedDate(data.data || targetDt);
        setDatasDisponiveis(Array.isArray(data.datas_disponiveis) ? data.datas_disponiveis : [targetDt]);
        setTotalFrota(Number(data.total_frota) || 0);
        setOcultosConfirmadosOperando(Number(data.ocultos_confirmados_operando) || 0);

        const eqList: ExternalEquipamentoItem[] = Array.isArray(data.equipamentos)
          ? data.equipamentos
          : [];
        setEquipamentos(eqList);
        setLogsDia(Array.isArray(data.logs_dia) ? data.logs_dia : []);

        if (!responsavelNome && lInfo?.responsavel_nome) {
          setResponsavelNome(lInfo.responsavel_nome);
        }

        if (lInfo?.tipo_escopo && lInfo.tipo_escopo !== 'TODOS') {
          setTipoSelecionado(lInfo.tipo_escopo);
        }

        const nextDrafts: Record<number, EquipCardDraft> = {};
        eqList.forEach((eq) => {
          nextDrafts[eq.id] = buildDraftFromEquip(eq);
        });
        setDrafts(nextDrafts);
      } finally {
        setLoading(false);
      }
    },
    [token, selectedDate, responsavelNome]
  );

  useEffect(() => {
    loadContext(initialDateParam || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Recebe alertas sonoros + pop-up ao vivo sempre que um equipamento for liberado ou redirecionado
  useEffect(() => {
    if (!token || !valid) return;
    const unsub = subscribeLiveEquipmentAlerts((evt) => {
      const k = `${evt.placa}:${evt.kind}:${evt.direcionamentoLabel || ''}:${evt.horario}`;
      const prev = recentDedupeRef.current.get(k) || 0;
      if (Date.now() - prev < 25000) return;
      recentDedupeRef.current.set(k, Date.now());

      playEquipmentAlertSound(evt.kind);
      showAndroidSystemNotification(evt);
      setAlertQueue((q) => [...q, evt]);
      loadContext(selectedDate);
    });

    return () => {
      unsub();
    };
  }, [token, valid, selectedDate, loadContext]);

  const handleDateChange = (newDate: string) => {
    if (!newDate) return;
    setSelectedDate(newDate);
    const next = new URLSearchParams(searchParams);
    next.set('data', newDate);
    setSearchParams(next, { replace: true });
    loadContext(newDate);
  };

  const handleTipoChange = (novoTipo: string) => {
    setTipoSelecionado(novoTipo);
    const next = new URLSearchParams(searchParams);
    if (novoTipo === 'TODOS') next.delete('tipo');
    else next.set('tipo', novoTipo);
    setSearchParams(next, { replace: true });
  };

  const handleResponsavelChange = (val: string) => {
    setResponsavelNome(val);
    try {
      localStorage.setItem(LS_GESTOR_FROTA_KEY, val);
    } catch {
      // ignore
    }
  };

  const updateDraft = (eqId: number, patch: Partial<EquipCardDraft>) => {
    setDrafts((prev) => {
      const current = prev[eqId];
      if (!current) return prev;
      const merged = { ...current, ...patch };
      if (patch.statusNovo) {
        const isIndisp = STATUS_OPERACIONAL_META[patch.statusNovo]?.isIndisponivel;
        if (isIndisp && !merged.localManutencao) {
          merged.localManutencao = 'BASE';
        }
      }
      return {
        ...prev,
        [eqId]: merged,
      };
    });
  };

  // Agrupamento de Tipos de Equipamento disponíveis entre os não confirmados rodando
  const tiposResumo = useMemo(() => {
    const map = new Map<string, { tipo: string; total: number; manut: number; atualizadosHoje: number }>();
    for (const eq of equipamentos) {
      const t = eq.tipoFamiliaCCO || 'Outro';
      const cur = map.get(t) || { tipo: t, total: 0, manut: 0, atualizadosHoje: 0 };
      cur.total += 1;
      if (STATUS_OPERACIONAL_META[eq.statusAtual]?.isIndisponivel) cur.manut += 1;
      if (eq.ultimaAtualizacaoData === selectedDate) cur.atualizadosHoje += 1;
      map.set(t, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total || a.tipo.localeCompare(b.tipo));
  }, [equipamentos, selectedDate]);

  // Se o tipo selecionado não existir mais após trocar data, volta para TODOS
  useEffect(() => {
    if (
      tipoSelecionado !== 'TODOS' &&
      tiposResumo.length > 0 &&
      !tiposResumo.some((t) => t.tipo === tipoSelecionado)
    ) {
      setTipoSelecionado('TODOS');
    }
  }, [tipoSelecionado, tiposResumo]);

  // Contadores filtrados pelo Tipo de Equipamento selecionado
  const resumoTipoAtual = useMemo(() => {
    const base =
      tipoSelecionado === 'TODOS'
        ? equipamentos
        : equipamentos.filter((e) => (e.tipoFamiliaCCO || 'Outro') === tipoSelecionado);

    const atualizadosHoje = base.filter((e) => e.ultimaAtualizacaoData === selectedDate).length;
    const pendentesHoje = base.length - atualizadosHoje;
    const emManutencao = base.filter((e) => STATUS_OPERACIONAL_META[e.statusAtual]?.isIndisponivel).length;
    const reservaDisp = base.filter((e) => STATUS_OPERACIONAL_META[e.statusAtual]?.isDisponivel).length;

    return {
      total: base.length,
      atualizadosHoje,
      pendentesHoje,
      emManutencao,
      reservaDisp,
    };
  }, [equipamentos, tipoSelecionado, selectedDate]);

  // Lista filtrada final para atualização
  const equipamentosFiltrados = useMemo(() => {
    const q = busca.trim().toUpperCase();
    return equipamentos.filter((eq) => {
      if (tipoSelecionado !== 'TODOS' && (eq.tipoFamiliaCCO || 'Outro') !== tipoSelecionado) {
        return false;
      }
      if (abaFiltro === 'PENDENTES_HOJE' && eq.ultimaAtualizacaoData === selectedDate) {
        return false;
      }
      if (abaFiltro === 'ATUALIZADOS_HOJE' && eq.ultimaAtualizacaoData !== selectedDate) {
        return false;
      }
      if (abaFiltro === 'MANUTENCAO' && !STATUS_OPERACIONAL_META[eq.statusAtual]?.isIndisponivel) {
        return false;
      }
      if (abaFiltro === 'RESERVA_DISP' && !STATUS_OPERACIONAL_META[eq.statusAtual]?.isDisponivel) {
        return false;
      }
      if (q) {
        const hay = `${eq.placa} ${eq.teTag} ${eq.tag} ${eq.tipoFamiliaCCO} ${eq.modelo} ${eq.descricao} ${eq.ultimoMotivo || ''} ${eq.osManutencaoAtual || ''}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [equipamentos, tipoSelecionado, abaFiltro, busca, selectedDate]);

  const handleSaveEquipamento = async (eq: ExternalEquipamentoItem) => {
    const draft = drafts[eq.id];
    if (!draft) return;

    const gestor = responsavelNome.trim() || linkInfo?.responsavel_nome || '';
    if (!gestor) {
      toast.error('Informe seu nome no campo "Responsável / Gestor de Frotas" no topo da página.');
      return;
    }

    const isIndisp = STATUS_OPERACIONAL_META[draft.statusNovo]?.isIndisponivel;
    if (isIndisp && !draft.motivo.trim()) {
      toast.error(`Informe o motivo/defeito do equipamento ${eq.placa}.`);
      return;
    }

    setSavingId(eq.id);
    try {
      try {
        localStorage.setItem(LS_GESTOR_FROTA_KEY, gestor);
      } catch {
        // ignore
      }

      if (usingAuthFallback) {
        // Atualização direta autenticada caso a migration SQL ainda não tenha sido aplicada
        const currentPayload = await loadGestaoEquipamentos();
        const isDisp = STATUS_OPERACIONAL_META[draft.statusNovo].isDisponivel;
        const horaCurta = new Date().toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        });
        const nowIso = new Date().toISOString();

        const newLog: EquipamentoStatusLog = {
          id: `st-ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          equipamentoId: eq.id,
          placa: eq.placa,
          teTag: eq.teTag,
          tipoFamiliaCCO: eq.tipoFamiliaCCO,
          statusAnterior: eq.statusAtual,
          statusNovo: draft.statusNovo,
          operadorAnteriorNome: eq.operadorAtualNome || undefined,
          operadorNovoId: eq.operadorAtualId || undefined,
          operadorNovoNome: eq.operadorAtualNome || undefined,
          operadorNovoCargo: eq.operadorAtualCargo || undefined,
          dataAtualizacao: selectedDate,
          horaAtualizacao: horaCurta,
          turno: eq.turnoHabitual || '12h',
          setor: eq.setor || 'MFE',
          responsavelNome: gestor,
          responsavelCargo: 'Gestor de Frotas (Link Externo)',
          responsavelGrupo: 'Liderança',
          previsaoDisponibilidadeData: isDisp ? undefined : draft.previsaoData || undefined,
          liberacaoData: isDisp ? selectedDate : undefined,
          localManutencao: draft.localManutencao,
          osManutencao: isDisp ? undefined : draft.osManutencao.trim() || undefined,
          motivo: draft.motivo.trim() || undefined,
          planoAcao: draft.planoAcao.trim() || undefined,
          createdAt: nowIso,
        };

        let updatedItem: ExternalEquipamentoItem | null = null;
        const nextEquips = currentPayload.equipamentos.map((item) => {
          if (item.id !== eq.id) return item;
          const nextEq: EquipamentoPorto = {
            ...item,
            statusAtual: draft.statusNovo,
            situacao: draft.statusNovo === 'INATIVO' ? 'Inativo' : 'Ativo',
            ultimaAtualizacaoData: selectedDate,
            ultimaAtualizacaoHora: horaCurta,
            ultimoResponsavel: gestor,
            ultimoResponsavelCargo: 'Gestor de Frotas',
            ultimoResponsavelGrupo: 'Liderança',
            previsaoDisponibilidadeData: isDisp ? '' : draft.previsaoData,
            disponivelDesdeData: isDisp ? selectedDate : item.disponivelDesdeData,
            disponivelDesdeHora: isDisp ? horaCurta : item.disponivelDesdeHora,
            localAtual: draft.localManutencao,
            osManutencaoAtual: isDisp ? '' : draft.osManutencao.trim(),
            ultimoMotivo: isDisp && !draft.motivo.trim() ? '' : draft.motivo.trim(),
            ultimoPlanoAcao: draft.planoAcao.trim(),
            updatedAt: nowIso,
          };
          updatedItem = {
            ...nextEq,
            situacaoProgramacaoDia: eq.situacaoProgramacaoDia,
            detalheProgramacaoDia: eq.detalheProgramacaoDia,
          };
          return nextEq;
        });

        await saveGestaoEquipamentos(
          {
            ...currentPayload,
            equipamentos: nextEquips,
            statusLogs: [newLog, ...(currentPayload.statusLogs || [])],
            updatedAt: nowIso,
          },
          true
        );

        if (updatedItem) {
          const finalEq = updatedItem;
          setEquipamentos((prev) => prev.map((x) => (x.id === eq.id ? finalEq : x)));
          setDrafts((prev) => ({ ...prev, [eq.id]: buildDraftFromEquip(finalEq) }));
        }
        setLogsDia((prev) => [newLog, ...prev]);
        const isRelFb = STATUS_OPERACIONAL_META[draft.statusNovo]?.isDisponivel;
        playEquipmentAlertSound(isRelFb ? 'RELEASE_SUCCESS' : 'DIRECTION_WARNING');
        broadcastLiveEquipmentAlert({
          kind: isRelFb ? 'RELEASE_SUCCESS' : 'DIRECTION_WARNING',
          categoriaLabel: isRelFb ? 'EQUIPAMENTO LIBERADO' : 'NOVO STATUS DA FROTA',
          titulo: isRelFb
            ? `${eq.placa} liberado (${STATUS_OPERACIONAL_META[draft.statusNovo].shortLabel})!`
            : `${eq.placa} atualizado p/ ${STATUS_OPERACIONAL_META[draft.statusNovo].shortLabel}`,
          placa: eq.placa,
          tipoEquipamento: eq.tipoFamiliaCCO,
          subtitulo: draft.motivo.trim() || undefined,
          detalheServico: draft.planoAcao.trim() || undefined,
          direcionamentoLabel: STATUS_OPERACIONAL_META[draft.statusNovo].label,
          local: draft.localManutencao || undefined,
          responsavel: gestor,
        });
        toast.success(
          `${eq.placa} atualizado para ${STATUS_OPERACIONAL_META[draft.statusNovo].shortLabel}!`
        );
        return;
      }

      // Via RPC SECURITY DEFINER (acesso externo sem necessidade de login)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { data, error } = await db.rpc('submit_external_equipamento_status', {
        p_token: token,
        p_equipamento_id: eq.id,
        p_status_novo: draft.statusNovo,
        p_data_atualizacao: selectedDate,
        p_local_manutencao: draft.localManutencao || '',
        p_previsao_data: draft.previsaoData || '',
        p_os_manutencao: draft.osManutencao.trim(),
        p_motivo: draft.motivo.trim(),
        p_plano_acao: draft.planoAcao.trim(),
        p_observacao: draft.planoAcao.trim(),
        p_responsavel_nome: gestor,
      });

      if (error || !data?.ok) {
        toast.error(data?.error || error?.message || 'Não foi possível salvar o status.');
        return;
      }

      const savedEq: ExternalEquipamentoItem = {
        ...(data.equipamento as EquipamentoPorto),
        situacaoProgramacaoDia: eq.situacaoProgramacaoDia,
        detalheProgramacaoDia: eq.detalheProgramacaoDia,
      };
      setEquipamentos((prev) => prev.map((x) => (x.id === eq.id ? savedEq : x)));
      setDrafts((prev) => ({ ...prev, [eq.id]: buildDraftFromEquip(savedEq) }));
      if (data.log) {
        setLogsDia((prev) => [data.log as EquipamentoStatusLog, ...prev]);
      }

      const isRelRpc = STATUS_OPERACIONAL_META[draft.statusNovo]?.isDisponivel;
      playEquipmentAlertSound(isRelRpc ? 'RELEASE_SUCCESS' : 'DIRECTION_WARNING');
      broadcastLiveEquipmentAlert({
        kind: isRelRpc ? 'RELEASE_SUCCESS' : 'DIRECTION_WARNING',
        categoriaLabel: isRelRpc ? 'EQUIPAMENTO LIBERADO' : 'NOVO STATUS DA FROTA',
        titulo: isRelRpc
          ? `${eq.placa} liberado (${STATUS_OPERACIONAL_META[draft.statusNovo].shortLabel})!`
          : `${eq.placa} atualizado p/ ${STATUS_OPERACIONAL_META[draft.statusNovo].shortLabel}`,
        placa: eq.placa,
        tipoEquipamento: eq.tipoFamiliaCCO,
        subtitulo: draft.motivo.trim() || undefined,
        detalheServico: draft.planoAcao.trim() || undefined,
        direcionamentoLabel: STATUS_OPERACIONAL_META[draft.statusNovo].label,
        local: draft.localManutencao || undefined,
        responsavel: gestor,
      });

      toast.success(
        `${eq.placa} atualizado para ${STATUS_OPERACIONAL_META[draft.statusNovo].shortLabel}!`
      );
    } finally {
      setSavingId(null);
    }
  };

  if (loading && equipamentos.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
        <p className="text-sm font-medium text-slate-600">
          Verificando programação do dia e status da frota...
        </p>
      </div>
    );
  }

  if (!valid) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">Link Indisponível</h1>
          <p className="text-xs text-slate-600 leading-relaxed">{invalidReason}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50/90 text-slate-900 pb-14">
      {/* Topbar Corporativa Clean */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={busatoGlobo}
              alt="Busato"
              className="w-9 h-9 rounded-xl object-contain bg-slate-100 p-1 border border-slate-200 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {linkInfo?.titulo || 'Atualização de Status de Equipamentos'}
                </h1>
                <Badge
                  variant="outline"
                  className="text-[10px] border-blue-200 bg-blue-50 text-blue-700 font-semibold"
                >
                  GESTÃO DE FROTAS
                </Badge>
              </div>
              <p className="text-[11px] text-slate-500">
                Exibindo apenas equipamentos <strong>não confirmados rodando</strong> na programação de{' '}
                <strong>{formatDateBr(selectedDate)}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 bg-slate-100 rounded-lg px-2.5 py-1 border border-slate-200">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => handleDateChange(e.target.value)}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
              />
            </div>

            {datasDisponiveis.length > 1 && (
              <Select value={selectedDate} onValueChange={handleDateChange}>
                <SelectTrigger className="h-8 w-32 text-xs bg-white">
                  <SelectValue placeholder="Datas CCO" />
                </SelectTrigger>
                <SelectContent>
                  {datasDisponiveis.map((dt) => (
                    <SelectItem key={dt} value={dt} className="text-xs">
                      {formatDateBr(dt)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => loadContext(selectedDate)}
              disabled={loading}
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 pt-4 space-y-4">
        <AndroidAppAndAlertBar
          isInstalled={androidApp.isInstalled}
          canNativeInstall={androidApp.canNativeInstall}
          onPromptInstall={androidApp.promptNativeInstall}
          wakeLockActive={androidApp.wakeLockActive}
          onToggleWakeLock={androidApp.toggleWakeLock}
        />

        {/* Identificação do Gestor de Frotas + Resumo da Programação */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-5 space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                Responsável pela Atualização (Gestor de Frotas) *
              </label>
              <Input
                value={responsavelNome}
                onChange={(e) => handleResponsavelChange(e.target.value)}
                placeholder="Digite seu nome (Ex: Gestor de Frotas / Manutenção)"
                className="h-9 text-xs font-medium bg-slate-50/70"
              />
            </div>

            <div className="md:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-slate-500">Para Conferir</p>
                <p className="text-lg font-bold text-slate-900">{equipamentos.length}</p>
                <p className="text-[10px] text-slate-500">de {totalFrota} na frota</p>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-emerald-700">Rodando no CCO</p>
                <p className="text-lg font-bold text-emerald-700">{ocultosConfirmadosOperando}</p>
                <p className="text-[10px] text-emerald-700/80">ocultos (confirmados)</p>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-amber-800">Pendentes Hoje</p>
                <p className="text-lg font-bold text-amber-700">{resumoTipoAtual.pendentesHoje}</p>
                <p className="text-[10px] text-amber-800/80">sem baixa hoje</p>
              </div>

              <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-blue-700">Atualizados Hoje</p>
                <p className="text-lg font-bold text-blue-700">{resumoTipoAtual.atualizadosHoje}</p>
                <p className="text-[10px] text-blue-700/80">em {formatDateBr(selectedDate)}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Seletor de Tipo de Equipamento (Destaque principal solicitado pelo usuário) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-blue-600" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                1. Selecione o Tipo de Equipamento para Filtrar e Atualizar
              </h2>
            </div>

            {linkInfo?.tipo_escopo && linkInfo.tipo_escopo !== 'TODOS' ? (
              <Badge variant="secondary" className="text-[11px]">
                Escopo fixo do link: {linkInfo.tipo_escopo}
              </Badge>
            ) : (
              <div className="w-full sm:w-64">
                <Select value={tipoSelecionado} onValueChange={handleTipoChange}>
                  <SelectTrigger className="h-8 text-xs font-semibold">
                    <SelectValue placeholder="Selecionar Tipo de Equipamento" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TODOS" className="text-xs font-semibold">
                      Todos os Tipos ({equipamentos.length})
                    </SelectItem>
                    {tiposResumo.map((item) => (
                      <SelectItem key={item.tipo} value={item.tipo} className="text-xs">
                        {item.tipo} ({item.total})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {/* Botões visuais por Tipo de Equipamento */}
          {(!linkInfo?.tipo_escopo || linkInfo.tipo_escopo === 'TODOS') && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleTipoChange('TODOS')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                  tipoSelecionado === 'TODOS'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Truck className="w-3.5 h-3.5" />
                Todos os Tipos
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    tipoSelecionado === 'TODOS'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {equipamentos.length}
                </span>
              </button>

              {tiposResumo.map((item) => {
                const active = tipoSelecionado === item.tipo;
                const allDone = item.total > 0 && item.atualizadosHoje === item.total;
                return (
                  <button
                    key={item.tipo}
                    type="button"
                    onClick={() => handleTipoChange(item.tipo)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : allDone
                        ? 'bg-emerald-50/70 text-emerald-800 border-emerald-200 hover:bg-emerald-100/70'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{item.tipo}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200/80 text-slate-700'
                      }`}
                    >
                      {item.total}
                    </span>
                    {item.manut > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                          active
                            ? 'bg-amber-300 text-slate-900'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                        title={`${item.manut} indisponível(is) / manutenção`}
                      >
                        {item.manut} manut.
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Busca + Subfiltros Rápidos */}
          <div className="pt-2 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="relative w-full md:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar placa, TAG, modelo, defeito..."
                className="pl-8 h-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'TODOS', label: `Todos (${resumoTipoAtual.total})` },
                  { id: 'PENDENTES_HOJE', label: `Pendentes Hoje (${resumoTipoAtual.pendentesHoje})` },
                  { id: 'MANUTENCAO', label: `Em Manutenção (${resumoTipoAtual.emManutencao})` },
                  { id: 'RESERVA_DISP', label: `Reserva / Disp. (${resumoTipoAtual.reservaDisp})` },
                  { id: 'ATUALIZADOS_HOJE', label: `Atualizados Hoje (${resumoTipoAtual.atualizadosHoje})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAbaFiltro(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                    abaFiltro === tab.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Lista de Cards de Equipamentos para Atualização */}
        {equipamentosFiltrados.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
            <p className="text-sm font-bold text-slate-800">
              Nenhum equipamento pendente para os filtros selecionados
            </p>
            <p className="text-xs text-slate-500">
              {ocultosConfirmadosOperando > 0
                ? `${ocultosConfirmadosOperando} equipamento(s) já confirmados operando hoje no CCO estão ocultos automaticamente.`
                : 'Altere o filtro de Tipo de Equipamento ou a busca acima para visualizar outros itens.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {equipamentosFiltrados.map((eq) => {
              const draft = drafts[eq.id] || buildDraftFromEquip(eq);
              const metaAtual = STATUS_OPERACIONAL_META[eq.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;
              const metaDraft = STATUS_OPERACIONAL_META[draft.statusNovo] || STATUS_OPERACIONAL_META.DISPONIVEL;
              const isDraftIndisp = metaDraft.isIndisponivel;
              const atualizadoHoje = eq.ultimaAtualizacaoData === selectedDate;
              const isSaving = savingId === eq.id;

              const hasChanges =
                draft.statusNovo !== eq.statusAtual ||
                (draft.localManutencao || '') !== (eq.localAtual || '') ||
                (draft.previsaoData || '') !== (eq.previsaoDisponibilidadeData || '') ||
                draft.osManutencao.trim() !== (eq.osManutencaoAtual || '').trim() ||
                draft.motivo.trim() !== (eq.ultimoMotivo || '').trim() ||
                draft.planoAcao.trim() !== (eq.ultimoPlanoAcao || '').trim();

              return (
                <div
                  key={eq.id}
                  className={`bg-white rounded-2xl border shadow-xs transition-all overflow-hidden ${
                    eq.situacaoProgramacaoDia === 'PARADA_ABERTA_CCO'
                      ? 'border-rose-300 ring-1 ring-rose-200'
                      : atualizadoHoje && !hasChanges
                      ? 'border-emerald-200'
                      : hasChanges
                      ? 'border-blue-300 ring-1 ring-blue-100'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Cabeçalho do Equipamento */}
                  <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-xs font-bold tracking-wide">
                        {eq.placa}
                      </span>
                      {eq.teTag && normalizePlateKey(eq.teTag) !== normalizePlateKey(eq.placa) && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-700 font-mono text-[11px] font-semibold">
                          {eq.teTag}
                        </span>
                      )}
                      <span className="text-xs sm:text-sm font-bold text-slate-900">
                        {eq.tipoFamiliaCCO}
                      </span>
                      {eq.modelo && (
                        <span className="text-xs text-slate-500 font-medium">• {eq.modelo}</span>
                      )}
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                        {eq.setor || 'MFE'}
                      </Badge>
                      <span className="text-[10px] text-slate-400 font-medium">{eq.frota}</span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {renderProgramacaoBadge(eq.situacaoProgramacaoDia, eq.detalheProgramacaoDia)}
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${metaAtual.badgeClass}`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: metaAtual.color }}
                        />
                        Atual: {metaAtual.shortLabel}
                      </span>
                      {atualizadoHoje && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" />
                          Atualizado hoje{eq.ultimaAtualizacaoHora ? ` às ${eq.ultimaAtualizacaoHora}` : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Corpo: Seleção rápida de Status + Campos Condicionais */}
                  <div className="p-4 space-y-3">
                    {eq.situacaoProgramacaoDia === 'PARADA_ABERTA_CCO' && eq.detalheProgramacaoDia && (
                      <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 flex items-center gap-2 text-xs text-rose-800">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>
                          <strong>Apontamento ao vivo do CCO:</strong> {eq.detalheProgramacaoDia}
                        </span>
                      </div>
                    )}

                    {/* Chips de Status Operacional */}
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Status Atual do Equipamento
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {STATUS_OPTIONS_ORDER.map((opt) => {
                          const selected = draft.statusNovo === opt.value;
                          const optMeta = STATUS_OPERACIONAL_META[opt.value];
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => updateDraft(eq.id, { statusNovo: opt.value })}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                                selected
                                  ? 'ring-2 ring-offset-1 shadow-xs ' + optMeta.badgeClass
                                  : 'bg-slate-50/80 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                              style={
                                selected
                                  ? { borderColor: optMeta.color }
                                  : undefined
                              }
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: optMeta.color }}
                              />
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Campos Condicionais para Manutenção / Indisponibilidade */}
                    {isDraftIndisp ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 pt-1">
                        <div className="lg:col-span-3 space-y-1">
                          <label className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                            <MapPin className="w-3 h-3" /> Local da Manutenção
                          </label>
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                { v: 'BASE', l: 'Base' },
                                { v: 'AREA', l: 'Área' },
                                { v: 'OFICINA_EXTERNA', l: 'Externa' },
                              ] as const
                            ).map((loc) => (
                              <button
                                key={loc.v}
                                type="button"
                                onClick={() => updateDraft(eq.id, { localManutencao: loc.v })}
                                className={`h-8 rounded-lg text-[11px] font-semibold border transition-colors ${
                                  draft.localManutencao === loc.v
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {loc.l}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="lg:col-span-4 space-y-1">
                          <label className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                            <Wrench className="w-3 h-3" /> Motivo / Defeito *
                          </label>
                          <Input
                            value={draft.motivo}
                            onChange={(e) => updateDraft(eq.id, { motivo: e.target.value })}
                            placeholder="Ex: Vazamento hidráulico, motor, pneu..."
                            className="h-8 text-xs"
                          />
                        </div>

                        <div className="lg:col-span-2 space-y-1">
                          <label className="text-[10px] font-bold uppercase text-slate-500">
                            Nº O.S. Oficina
                          </label>
                          <Input
                            value={draft.osManutencao}
                            onChange={(e) => updateDraft(eq.id, { osManutencao: e.target.value })}
                            placeholder="Ex: OS-1042"
                            className="h-8 text-xs"
                          />
                        </div>

                        <div className="lg:col-span-3 space-y-1">
                          <label className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                            <Clock className="w-3 h-3" /> Previsão Liberação
                          </label>
                          <Input
                            type="date"
                            value={draft.previsaoData}
                            onChange={(e) => updateDraft(eq.id, { previsaoData: e.target.value })}
                            className="h-8 text-xs"
                          />
                        </div>

                        <div className="sm:col-span-2 lg:col-span-12 space-y-1">
                          <label className="text-[10px] font-bold uppercase text-slate-500">
                            Plano de Ação / Observação da Frota
                          </label>
                          <Input
                            value={draft.planoAcao}
                            onChange={(e) => updateDraft(eq.id, { planoAcao: e.target.value })}
                            placeholder="Ex: Aguardando chegada do reparo às 14h / Mecânico atuando na base..."
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="pt-1 space-y-1">
                        <label className="text-[10px] font-bold uppercase text-slate-500">
                          Observação / Condição Operacional (Opcional)
                        </label>
                        <Input
                          value={draft.planoAcao}
                          onChange={(e) => updateDraft(eq.id, { planoAcao: e.target.value })}
                          placeholder="Ex: Equipamento liberado e pronto no pátio para reserva imediata..."
                          className="h-8 text-xs"
                        />
                      </div>
                    )}

                    {/* Rodapé do Card: Última Atualização + Botão Salvar */}
                    <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="text-[11px] text-slate-500">
                        {eq.ultimaAtualizacaoData ? (
                          <span>
                            Última atualização: <strong>{formatDateBr(eq.ultimaAtualizacaoData)}</strong>
                            {eq.ultimaAtualizacaoHora ? ` às ${eq.ultimaAtualizacaoHora}` : ''}
                            {eq.ultimoResponsavel ? ` por ${eq.ultimoResponsavel}` : ''}
                          </span>
                        ) : (
                          <span>Sem atualização anterior registrada</span>
                        )}
                      </div>

                      <Button
                        size="sm"
                        onClick={() => handleSaveEquipamento(eq)}
                        disabled={isSaving}
                        variant={hasChanges || !atualizadoHoje ? 'default' : 'outline'}
                        className="h-8 text-xs font-semibold shrink-0"
                      >
                        {isSaving ? (
                          <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5 mr-1.5" />
                        )}
                        {hasChanges
                          ? 'Salvar Atualização'
                          : atualizadoHoje
                          ? 'Atualizar Novamente'
                          : 'Confirmar Status Hoje'}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Resumo das Atualizações Realizadas no Dia */}
        {logsDia.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-blue-600" />
              Atualizações Registradas em {formatDateBr(selectedDate)} ({logsDia.length})
            </h3>
            <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {logsDia.map((lg) => {
                const m = STATUS_OPERACIONAL_META[lg.statusNovo] || STATUS_OPERACIONAL_META.DISPONIVEL;
                return (
                  <div
                    key={lg.id}
                    className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-slate-900">{lg.placa}</span>
                      <span className="text-slate-500">{lg.tipoFamiliaCCO}</span>
                      <span className={`px-2 py-0.2 rounded-full text-[10px] font-bold border ${m.badgeClass}`}>
                        {m.shortLabel}
                      </span>
                      {lg.motivo && <span className="text-slate-600">— {lg.motivo}</span>}
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {lg.horaAtualizacao ? `${lg.horaAtualizacao} • ` : ''}
                      {lg.responsavelNome}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      <LiveEquipmentAlertModal
        alertEvent={alertQueue[0] || null}
        queueCount={alertQueue.length}
        onDismiss={() => setAlertQueue((prev) => prev.slice(1))}
      />
    </div>
  );
}
