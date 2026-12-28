import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Truck,
  Activity,
  BarChart3,
  Loader2,
  CheckCircle2,
  Wrench,
  Link2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { usePermissions } from '@/hooks/usePermissions';
import { getPortoPeriod, type PeriodRange } from '@/components/filters/PeriodFilter';
import { type ColaboradorOption } from '@/components/colaboradores/ColaboradorSearchSelect';
import type { RegistroOperacional } from '@/lib/busato-service';
import { getCycleByKey } from '@/lib/medicao-porto-service';
import {
  loadGestaoEquipamentos,
  saveGestaoEquipamentos,
  syncEquipamentosToCCO,
  parseRelequipFrotaPortoBuffer,
  fetchCcoRegistrosPeriod,
  fetchMedicaoPortoPeriodData,
  computeFleetReliability,
  STATUS_OPERACIONAL_META,
  type GestaoEquipamentosPayload,
  type MedicaoPortoPeriodData,
  type EquipamentoPorto,
  type EquipamentoStatusLog,
  type StatusOperacionalEquipamento,
  type ResponsavelGrupo,
} from '@/lib/equipamentos-service';
import {
  exportFrotaPortoExcelExecutive,
  exportFrotaPortoPdfExecutive,
  exportAnaliseOperacionalExcelExecutive,
  exportAnaliseOperacionalPdfExecutive,
} from '@/lib/equipamentos-reports';
import { EquipamentosCadastroTab } from '@/components/equipamentos/EquipamentosCadastroTab';
import { EquipamentosStatusTab } from '@/components/equipamentos/EquipamentosStatusTab';
import { EquipamentosAnaliseTab } from '@/components/equipamentos/EquipamentosAnaliseTab';
import { EquipamentosMecanicoCampoTab } from '@/components/equipamentos/EquipamentosMecanicoCampoTab';
import { LinksStatusEquipamentosModal } from '@/components/equipamentos/LinksStatusEquipamentosModal';
import {
  STATUS_ORDEM_MECANICO_META,
  loadOrdensMecanicoCampo,
  type OrdemMecanicoCampo,
} from '@/lib/mecanico-campo-service';
import {
  broadcastLiveEquipmentAlert,
  ensureAudioAutoUnlockBound,
  isAlertSoundEnabled,
  playEquipmentAlertSound,
  requestAndroidNotificationPermission,
  setAlertSoundEnabled,
  showAndroidSystemNotification,
  subscribeLiveEquipmentAlerts,
  type LiveEquipmentAlertEvent,
} from '@/lib/pwa-alert-engine';
import { LiveEquipmentAlertModal } from '@/components/equipamentos/LiveEquipmentAlertModal';

const SUB_TABS = [
  {
    id: 'cadastro',
    path: '/equipamentos/cadastro',
    label: 'Equipamentos',
    icon: Truck,
  },
  {
    id: 'status',
    path: '/equipamentos/status',
    label: 'Status',
    icon: Activity,
  },
  {
    id: 'mecanico-campo',
    path: '/equipamentos/mecanico-campo',
    label: 'Mecânico de Campo',
    icon: Wrench,
  },
  {
    id: 'analise',
    path: '/equipamentos/analise',
    label: 'Análise Operacional',
    icon: BarChart3,
  },
] as const;

type SubTabId = (typeof SUB_TABS)[number]['id'];

export default function GestaoEquipamentos() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { canCreate, canEdit, canDelete } = usePermissions();

  const activeTab: SubTabId = useMemo(() => {
    if (tab === 'status') return 'status';
    if (tab === 'mecanico-campo') return 'mecanico-campo';
    if (tab === 'analise') return 'analise';
    return 'cadastro';
  }, [tab]);

  const [period, setPeriod] = useState<PeriodRange>(() => getPortoPeriod(0));
  const [payload, setPayload] = useState<GestaoEquipamentosPayload | null>(null);
  const [ccoRegistros, setCcoRegistros] = useState<RegistroOperacional[]>([]);
  const [medicaoData, setMedicaoData] = useState<MedicaoPortoPeriodData | null>(null);
  const [colaboradores, setColaboradores] = useState<ColaboradorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingCco, setSyncingCco] = useState(false);
  const [statusSearchPreset, setStatusSearchPreset] = useState('');
  const [linksModalOpen, setLinksModalOpen] = useState(false);
  const [ordensMecanico, setOrdensMecanico] = useState<OrdemMecanicoCampo[]>([]);
  const [usingMecanicoFallback, setUsingMecanicoFallback] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isAlertSoundEnabled());
  const [liveAlertQueue, setLiveAlertQueue] = useState<LiveEquipmentAlertEvent[]>([]);
  const payloadRef = useRef<GestaoEquipamentosPayload | null>(null);
  const lastLocalSaveMsRef = useRef<number>(0);

  useEffect(() => {
    ensureAudioAutoUnlockBound();
    const unsub = subscribeLiveEquipmentAlerts((evt) => {
      playEquipmentAlertSound(evt.kind);
      showAndroidSystemNotification(evt);
      setLiveAlertQueue((prev) => [...prev, evt]);
      loadOrdensMecanicoCampo()
        .then((res) => {
          setOrdensMecanico(res.ordens);
          setUsingMecanicoFallback(res.usingFallback);
        })
        .catch(() => {});
    });
    return () => {
      unsub();
    };
  }, []);

  useEffect(() => {
    payloadRef.current = payload;
  }, [payload]);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    Promise.all([
      loadGestaoEquipamentos(),
      supabase
        .from('funcionarios')
        .select('id, nome, cargo, turno, letra, cpf, frente_atendimento')
        .order('nome'),
      loadOrdensMecanicoCampo(),
    ])
      .then(([eqData, funcRes, mecRes]) => {
        if (!mounted) return;
        setPayload(eqData);
        if (funcRes.data) setColaboradores(funcRes.data as ColaboradorOption[]);
        setOrdensMecanico(mecRes.ordens);
        setUsingMecanicoFallback(mecRes.usingFallback);
        setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Escuta atualizações ao vivo enviadas pelo Gestor de Frotas via Link Externo
  useEffect(() => {
    const channel = supabase
      .channel('gestao_equipamentos_external_sync')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'busato_cadastros',
          filter: 'id=eq.gestao_equipamentos_v1',
        },
        (evt) => {
          // Ignora eco imediato de gravação feita nesta própria aba
          if (Date.now() - lastLocalSaveMsRef.current < 2500) return;

          const nextRow = evt.new as { payload?: Partial<GestaoEquipamentosPayload> } | undefined;
          const p = nextRow?.payload;
          if (p && Array.isArray(p.equipamentos) && p.equipamentos.length > 0) {
            if (p.updatedAt && p.updatedAt === payloadRef.current?.updatedAt) return;
            const normalized: GestaoEquipamentosPayload = {
              equipamentos: p.equipamentos,
              statusLogs: Array.isArray(p.statusLogs) ? p.statusLogs : [],
              updatedAt: p.updatedAt || new Date().toISOString(),
            };
            payloadRef.current = normalized;
            setPayload(normalized);
            try {
              localStorage.setItem('busato_gestao_equipamentos_v1', JSON.stringify(normalized));
            } catch {
              // ignore
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Escuta atualizações ao vivo das ordens do Mecânico de Campo e paradas do CCO
  useEffect(() => {
    const mecChannel = supabase
      .channel('gestao_equipamentos_mecanico_sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mecanico_campo_ordens' },
        () => {
          loadOrdensMecanicoCampo()
            .then((res) => {
              setOrdensMecanico(res.ordens);
              setUsingMecanicoFallback(res.usingFallback);
            })
            .catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'busato_cadastros',
          filter: 'id=eq.mecanico_campo_v1',
        },
        () => {
          loadOrdensMecanicoCampo()
            .then((res) => {
              setOrdensMecanico(res.ordens);
              setUsingMecanicoFallback(res.usingFallback);
            })
            .catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'busato_registros' },
        () => {
          fetchCcoRegistrosPeriod(period.start, period.end)
            .then((regs) => setCcoRegistros(regs))
            .catch(() => {});
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(mecChannel);
    };
  }, [period.start, period.end]);

  // Carrega dados reais do CCO e da Medição Porto no período selecionado
  useEffect(() => {
    let active = true;
    Promise.all([
      fetchCcoRegistrosPeriod(period.start, period.end),
      fetchMedicaoPortoPeriodData(period.start, period.end),
    ]).then(([regs, med]) => {
      if (!active) return;
      setCcoRegistros(regs);
      setMedicaoData(med);
    });
    return () => {
      active = false;
    };
  }, [period.start, period.end]);

  const persistUpdate = useCallback(
    (
      updater: (prev: GestaoEquipamentosPayload) => GestaoEquipamentosPayload,
      syncCco = true
    ) => {
      setPayload((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        lastLocalSaveMsRef.current = Date.now();
        setSaving(true);
        saveGestaoEquipamentos(next, syncCco).finally(() => {
          lastLocalSaveMsRef.current = Date.now();
          setSaving(false);
        });
        return next;
      });
    },
    []
  );

  const dashboard = useMemo(
    () =>
      computeFleetReliability(
        payload?.equipamentos || [],
        payload?.statusLogs || [],
        ccoRegistros,
        period.start,
        period.end,
        medicaoData
      ),
    [
      payload?.equipamentos,
      payload?.statusLogs,
      ccoRegistros,
      period.start,
      period.end,
      medicaoData,
    ]
  );

  const medicaoCycleLabel = useMemo(() => {
    if (!medicaoData?.primaryCycleKey) return '';
    return getCycleByKey(medicaoData.primaryCycleKey).label;
  }, [medicaoData?.primaryCycleKey]);

  const handleSaveEquipamento = (item: EquipamentoPorto, isNew: boolean) => {
    persistUpdate((prev) => {
      const nextList = isNew
        ? [...prev.equipamentos, { ...item, updatedAt: new Date().toISOString() }]
        : prev.equipamentos.map((e) =>
          e.id === item.id ? { ...item, updatedAt: new Date().toISOString() } : e
        );
      return { ...prev, equipamentos: nextList };
    }, true);
    toast.success(
      isNew
        ? `Equipamento ${item.placa} cadastrado e sincronizado com o CCO!`
        : `Equipamento ${item.placa} atualizado e sincronizado com o CCO!`
    );
  };

  const handleDeleteEquipamento = (id: number, placa: string) => {
    if (!window.confirm(`Deseja excluir o equipamento ${placa} do cadastro Frota Porto?`)) return;
    persistUpdate(
      (prev) => ({
        ...prev,
        equipamentos: prev.equipamentos.filter((e) => e.id !== id),
      }),
      true
    );
    toast.success(`Equipamento ${placa} removido.`);
  };

  const handleImportRelequip = async (file: File) => {
    if (!payload) return;
    const tid = toast.loading('Lendo aba FROTA PORTO da planilha RELEQUIP...');
    try {
      const buf = await file.arrayBuffer();
      const { imported, added, updated } = parseRelequipFrotaPortoBuffer(
        buf,
        payload.equipamentos
      );
      persistUpdate((prev) => ({ ...prev, equipamentos: imported }), true);
      toast.success(
        `Aba FROTA PORTO importada e sincronizada com o CCO: ${added} novos, ${updated} atualizados (Total: ${imported.length}).`,
        { id: tid }
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Erro ao ler a aba FROTA PORTO da planilha.',
        { id: tid }
      );
    }
  };

  const handleSyncCcoNow = async () => {
    if (!payload) return;
    setSyncingCco(true);
    const total = await syncEquipamentosToCCO(payload.equipamentos);
    setSyncingCco(false);
    toast.success(`Cadastro sincronizado com o CCO (${total} placas disponíveis no CCO/SSMA/Medição).`);
  };

  const handleRegisterStatusUpdate = (params: {
    equipamento: EquipamentoPorto;
    statusNovo: StatusOperacionalEquipamento;
    operadorNovoId: string;
    operadorNovoNome: string;
    operadorNovoCargo: string;
    dataAtualizacao: string;
    turno: string;
    responsavelNome: string;
    responsavelCargo: string;
    responsavelGrupo: ResponsavelGrupo;
    previsaoDisponibilidadeData: string;
    localManutencao: 'BASE' | 'AREA' | 'OFICINA_EXTERNA' | '';
    osManutencao: string;
    motivo: string;
    planoAcao: string;
    observacao: string;
  }) => {
    const isNowAvailable = STATUS_OPERACIONAL_META[params.statusNovo].isDisponivel;
    const logEntry: EquipamentoStatusLog = {
      id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      equipamentoId: params.equipamento.id,
      placa: params.equipamento.placa,
      teTag: params.equipamento.teTag,
      tipoFamiliaCCO: params.equipamento.tipoFamiliaCCO,
      statusAnterior: params.equipamento.statusAtual,
      statusNovo: params.statusNovo,
      operadorAnteriorNome: params.equipamento.operadorAtualNome || undefined,
      operadorNovoId: params.operadorNovoId || undefined,
      operadorNovoNome: params.operadorNovoNome || undefined,
      operadorNovoCargo: params.operadorNovoCargo || undefined,
      dataAtualizacao: params.dataAtualizacao,
      turno: params.turno,
      setor: params.equipamento.setor || 'MFE',
      responsavelNome: params.responsavelNome,
      responsavelCargo: params.responsavelCargo,
      responsavelGrupo: params.responsavelGrupo,
      previsaoDisponibilidadeData: params.previsaoDisponibilidadeData || undefined,
      liberacaoData: isNowAvailable ? params.dataAtualizacao : undefined,
      localManutencao: params.localManutencao,
      osManutencao: params.osManutencao || undefined,
      motivo: params.motivo || undefined,
      planoAcao: params.planoAcao || undefined,
      observacao: params.observacao || undefined,
      createdAt: new Date().toISOString(),
    };

    persistUpdate((prev) => {
      const nextEquips = prev.equipamentos.map((e) => {
        if (e.id !== params.equipamento.id) return e;
        return {
          ...e,
          statusAtual: params.statusNovo,
          situacao: params.statusNovo === 'INATIVO' ? ('Inativo' as const) : ('Ativo' as const),
          operadorAtualId: params.operadorNovoId,
          operadorAtualNome: params.operadorNovoNome,
          operadorAtualCargo: params.operadorNovoCargo,
          ultimaAtualizacaoData: params.dataAtualizacao,
          ultimoResponsavel: params.responsavelNome,
          ultimoResponsavelCargo: params.responsavelCargo,
          ultimoResponsavelGrupo: params.responsavelGrupo,
          ultimoTurnoAtualizacao: params.turno,
          previsaoDisponibilidadeData: isNowAvailable ? '' : params.previsaoDisponibilidadeData,
          disponivelDesdeData: isNowAvailable ? params.dataAtualizacao : e.disponivelDesdeData,
          localAtual: params.localManutencao,
          osManutencaoAtual: isNowAvailable ? '' : params.osManutencao,
          ultimoMotivo: params.motivo,
          ultimoPlanoAcao: params.planoAcao,
          updatedAt: new Date().toISOString(),
        };
      });

      return {
        ...prev,
        equipamentos: nextEquips,
        statusLogs: [logEntry, ...prev.statusLogs],
      };
    }, true);

    toast.success(
      `Status de ${params.equipamento.placa} atualizado (${STATUS_OPERACIONAL_META[params.statusNovo].shortLabel})${params.operadorNovoNome ? ` • Operador: ${params.operadorNovoNome}` : ''
      } — sincronizado com CCO, Medição e SSMA!`
    );

    broadcastLiveEquipmentAlert({
      kind: isNowAvailable ? 'RELEASE_SUCCESS' : 'DIRECTION_WARNING',
      categoriaLabel: isNowAvailable ? 'EQUIPAMENTO LIBERADO' : 'ATUALIZAÇÃO DE STATUS DA FROTA',
      titulo: isNowAvailable
        ? `${params.equipamento.placa} liberado (${STATUS_OPERACIONAL_META[params.statusNovo].shortLabel})!`
        : `${params.equipamento.placa}: ${STATUS_OPERACIONAL_META[params.statusNovo].shortLabel}`,
      placa: params.equipamento.placa,
      tipoEquipamento: params.equipamento.tipoFamiliaCCO,
      subtitulo: params.motivo || undefined,
      detalheServico: params.planoAcao || params.observacao || undefined,
      direcionamentoLabel: STATUS_OPERACIONAL_META[params.statusNovo].label,
      local: params.localManutencao || undefined,
      responsavel: params.responsavelNome,
    });
  };

  const canWrite = canCreate('gestao_equipamentos') || canEdit('gestao_equipamentos');

  const mecanicoBadges = useMemo(() => {
    const ativas = ordensMecanico.filter((o) => STATUS_ORDEM_MECANICO_META[o.status]?.isActive);
    const noEquip = ativas.filter((o) => o.status === 'NO_EQUIPAMENTO').length;
    return { totalAtivas: ativas.length, noEquip };
  }, [ordensMecanico]);

  const handlePayloadSyncedFromMecanico = useCallback((nextPayload: GestaoEquipamentosPayload) => {
    lastLocalSaveMsRef.current = Date.now();
    payloadRef.current = nextPayload;
    setPayload(nextPayload);
  }, []);

  const tiposDisponiveis = useMemo(() => {
    const s = new Set<string>();
    (payload?.equipamentos || []).forEach((e) => {
      if (e.tipoFamiliaCCO) s.add(e.tipoFamiliaCCO);
    });
    return Array.from(s).sort();
  }, [payload?.equipamentos]);

  const handleEnsureCloudSync = useCallback(async () => {
    const current = payloadRef.current;
    if (!current) return;
    // Só grava na nuvem caso o documento gestao_equipamentos_v1 ainda não exista no banco
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data } = await db
      .from('busato_cadastros')
      .select('id')
      .eq('id', 'gestao_equipamentos_v1')
      .maybeSingle();
    if (!data) {
      lastLocalSaveMsRef.current = Date.now();
      await saveGestaoEquipamentos(current, false);
    }
  }, []);

  return (
    <div className="flex flex-col min-h-screen bg-background -m-4 md:-m-6">
      {/* Header Fixo */}
      <div className="border-b border-border bg-card/90 backdrop-blur-sm sticky top-0 z-20">
        <div className="px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                <Wrench className="w-4 h-4 text-primary" />
              </div>
              <h1 className="text-xl font-bold text-foreground tracking-tight">
                Gestão Equipamentos
              </h1>
              <Badge
                variant="outline"
                className="text-[10px] px-2 py-0.5 text-primary border-primary/30 bg-primary/5"
              >
                FROTA PORTO • CCO × MEDIÇÃO × OPERADORES
              </Badge>
              {saving ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Salvando e sincronizando...
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600">
                  <CheckCircle2 className="w-3 h-3" />
                  Sincronizado
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 ml-10">
              Cadastro Frota Porto, controle diário por data com colaborador alocado na placa e Análise Operacional comparando CCO × Medição × Contratos
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              className={`h-8 text-xs gap-1.5 ${
                soundEnabled
                  ? 'border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10'
                  : 'text-muted-foreground'
              }`}
              onClick={async () => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                setAlertSoundEnabled(next);
                if (next) {
                  playEquipmentAlertSound('RELEASE_SUCCESS', true);
                  await requestAndroidNotificationPermission();
                  toast.success('🔊 Alertas sonoros e pop-up ao vivo ativados!');
                } else {
                  toast.info('Alerta sonoro silenciado.');
                }
              }}
              title="Ativar/desativar alerta sonoro ao vivo nas liberações e direcionamentos"
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              {soundEnabled ? 'Alerta Sonoro: ON' : 'Alerta Sonoro: OFF'}
            </Button>

            {canWrite && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/5"
                onClick={() => setLinksModalOpen(true)}
              >
                <Link2 className="w-3.5 h-3.5" />
                Link Externo (Status Frota)
              </Button>
            )}
          </div>
        </div>

        {/* Barra das 3 Subabas */}
        <div className="px-6 flex gap-0 overflow-x-auto border-t border-border/50">
          {SUB_TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => navigate(t.path)}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-all ${isActive
                  ? 'border-primary text-primary bg-primary/5'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                  }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
                {t.id === 'cadastro' && payload && (
                  <span className="text-[10px] font-mono bg-muted px-1.5 py-0.2 rounded-full">
                    {payload.equipamentos.length}
                  </span>
                )}
                {t.id === 'status' && dashboard.kpis.emManutencaoAgora > 0 && (
                  <span className="text-[10px] font-mono bg-destructive/15 text-destructive px-1.5 py-0.2 rounded-full">
                    {dashboard.kpis.emManutencaoAgora} manut.
                  </span>
                )}
                {t.id === 'mecanico-campo' && mecanicoBadges.totalAtivas > 0 && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                      mecanicoBadges.noEquip > 0
                        ? 'bg-emerald-500/15 text-emerald-700'
                        : 'bg-amber-500/15 text-amber-800'
                    }`}
                  >
                    {mecanicoBadges.noEquip > 0
                      ? `${mecanicoBadges.noEquip} em reparo`
                      : `${mecanicoBadges.totalAtivas} fila`}
                  </span>
                )}
                {t.id === 'analise' && dashboard.kpis.divergenciasOperadorCount > 0 && (
                  <span className="text-[10px] font-mono bg-amber-500/15 text-amber-800 px-1.5 py-0.2 rounded-full">
                    {dashboard.kpis.divergenciasOperadorCount} diverg.
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Conteúdo */}
      <div className="flex-1 p-4 md:p-6 overflow-auto">
        {loading || !payload ? (
          <div className="py-20 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <span className="text-xs">Carregando Frota Porto, CCO e Medição Porto...</span>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.14 }}
            >
              {activeTab === 'cadastro' && (
                <EquipamentosCadastroTab
                  equipamentos={payload.equipamentos}
                  ccoRegistros={ccoRegistros}
                  canCreate={canWrite}
                  canEdit={canWrite}
                  canDelete={canDelete('gestao_equipamentos') || canWrite}
                  syncingCco={syncingCco}
                  onSaveEquipamento={handleSaveEquipamento}
                  onDeleteEquipamento={handleDeleteEquipamento}
                  onImportRelequipFile={handleImportRelequip}
                  onSyncCcoNow={handleSyncCcoNow}
                  onExportExcel={() => exportFrotaPortoExcelExecutive(payload.equipamentos)}
                  onExportPdf={() => exportFrotaPortoPdfExecutive(payload.equipamentos)}
                  onOpenExternalLinks={canWrite ? () => setLinksModalOpen(true) : undefined}
                  onGoToStatusWithPlate={(placa) => {
                    setStatusSearchPreset(placa);
                    navigate('/equipamentos/status');
                  }}
                />
              )}

              {activeTab === 'status' && (
                <EquipamentosStatusTab
                  key={statusSearchPreset || 'default-status'}
                  dashboard={dashboard}
                  statusLogs={payload.statusLogs}
                  colaboradores={colaboradores}
                  canEdit={canWrite}
                  initialSearch={statusSearchPreset}
                  onOpenAnaliseOperacional={() => navigate('/equipamentos/analise')}
                  onExportExcel={() => exportFrotaPortoExcelExecutive(payload.equipamentos)}
                  onExportPdf={() => exportFrotaPortoPdfExecutive(payload.equipamentos)}
                  onOpenExternalLinks={canWrite ? () => setLinksModalOpen(true) : undefined}
                  onRegisterStatusUpdate={handleRegisterStatusUpdate}
                />
              )}

              {activeTab === 'mecanico-campo' && (
                <EquipamentosMecanicoCampoTab
                  equipamentos={payload.equipamentos}
                  ccoRegistros={ccoRegistros}
                  colaboradores={colaboradores}
                  ordens={ordensMecanico}
                  usingFallback={usingMecanicoFallback}
                  canWrite={canWrite}
                  currentPayload={payload}
                  onOrdensChange={setOrdensMecanico}
                  onPayloadSynced={handlePayloadSyncedFromMecanico}
                />
              )}

              {activeTab === 'analise' && (
                <EquipamentosAnaliseTab
                  period={period}
                  onChangePeriod={setPeriod}
                  dashboard={dashboard}
                  medicaoCycleLabel={medicaoCycleLabel}
                  onExportAnaliseExcel={() =>
                    exportAnaliseOperacionalExcelExecutive(dashboard, period.label)
                  }
                  onExportAnalisePdf={() =>
                    exportAnaliseOperacionalPdfExecutive(dashboard, period.label)
                  }
                />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      <LinksStatusEquipamentosModal
        open={linksModalOpen}
        onOpenChange={setLinksModalOpen}
        tiposDisponiveis={tiposDisponiveis}
        colaboradores={colaboradores}
        onEnsureCloudSync={handleEnsureCloudSync}
      />

      <LiveEquipmentAlertModal
        alertEvent={liveAlertQueue[0] || null}
        queueCount={liveAlertQueue.length}
        onDismiss={() => setLiveAlertQueue((prev) => prev.slice(1))}
      />
    </div>
  );
}
