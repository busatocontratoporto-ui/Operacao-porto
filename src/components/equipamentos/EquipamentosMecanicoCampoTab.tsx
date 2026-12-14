import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Download,
  History,
  Link2,
  Loader2,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  Search,
  Trash2,
  Truck,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ColaboradorNameSelect,
  type ColaboradorOption,
} from '@/components/colaboradores/ColaboradorSearchSelect';
import type { RegistroOperacional } from '@/lib/busato-service';
import {
  STATUS_OPERACIONAL_META,
  normalizePlateKey,
  type EquipamentoPorto,
  type GestaoEquipamentosPayload,
} from '@/lib/equipamentos-service';
import {
  DIRECIONAMENTO_EQUIPAMENTO_META,
  PRIORIDADE_MECANICO_META,
  STATUS_ORDEM_MECANICO_META,
  deleteOrdemMecanicoCampo,
  diffMinutesIso,
  exportMecanicoCampoExcel,
  formatIsoDateTimeShortBr,
  formatMinutesHuman,
  generateNextCodigoOs,
  generateUuidV4,
  getTodayIsoSp,
  saveBatchSequenciaOrdens,
  saveOrdemMecanicoCampo,
  sortOrdensFilaAtiva,
  syncChegadaMecanicoComFrota,
  syncConclusaoMecanicoComFrotaECco,
  syncDespachoComFrota,
  type DirecionamentoEquipamento,
  type OrdemMecanicoCampo,
  type PrioridadeMecanico,
} from '@/lib/mecanico-campo-service';
import { broadcastLiveEquipmentAlert } from '@/lib/pwa-alert-engine';
import { LinksMecanicoCampoModal } from '@/components/equipamentos/LinksMecanicoCampoModal';

interface EquipamentosMecanicoCampoTabProps {
  equipamentos: EquipamentoPorto[];
  ccoRegistros: RegistroOperacional[];
  colaboradores: ColaboradorOption[];
  ordens: OrdemMecanicoCampo[];
  usingFallback: boolean;
  canWrite: boolean;
  currentPayload: GestaoEquipamentosPayload;
  onOrdensChange: (updater: (prev: OrdemMecanicoCampo[]) => OrdemMecanicoCampo[]) => void;
  onPayloadSynced: (nextPayload: GestaoEquipamentosPayload) => void;
}

interface DetectedDemandItem {
  key: string;
  equipamento: EquipamentoPorto;
  origem: 'CCO_PARADA_ABERTA' | 'FROTA_STATUS';
  prioridadeSugerida: PrioridadeMecanico;
  localTipo: 'AREA' | 'BASE' | 'OFICINA_EXTERNA';
  localDetalhe: string;
  defeito: string;
  ccoRegistroId?: number;
  ccoParadaId?: number;
  horaParada?: string;
}

export function EquipamentosMecanicoCampoTab({
  equipamentos,
  ccoRegistros,
  colaboradores,
  ordens,
  usingFallback,
  canWrite,
  currentPayload,
  onOrdensChange,
  onPayloadSynced,
}: EquipamentosMecanicoCampoTabProps) {
  const { user } = useAuth();
  const defaultDispatcherName =
    (user?.user_metadata?.full_name as string) ||
    user?.email?.split('@')[0]?.toUpperCase() ||
    '';

  const [subView, setSubView] = useState<'FILA_ATIVA' | 'HISTORICO'>('FILA_ATIVA');
  const [search, setSearch] = useState('');
  const [mecanicoFilter, setMecanicoFilter] = useState('ALL');
  const [prioridadeFilter, setPrioridadeFilter] = useState('ALL');
  const [showAllRadar, setShowAllRadar] = useState(false);
  const [linksModalOpen, setLinksModalOpen] = useState(false);

  // Modal Criar / Editar Direcionamento p/ Mecânico
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [editingOrdem, setEditingOrdem] = useState<OrdemMecanicoCampo | null>(null);
  const [equipFilterModal, setEquipFilterModal] = useState('');
  const [formEquipId, setFormEquipId] = useState<string>('');
  const [formPrioridade, setFormPrioridade] = useState<PrioridadeMecanico>('URGENTE');
  const [formSequencia, setFormSequencia] = useState<string>('1');
  const [formMecanicoNome, setFormMecanicoNome] = useState<string>('');
  const [formDirecionadoPor, setFormDirecionadoPor] = useState<string>(defaultDispatcherName);
  const [formLocalTipo, setFormLocalTipo] = useState<'AREA' | 'BASE' | 'OFICINA_EXTERNA'>('AREA');
  const [formLocalDetalhe, setFormLocalDetalhe] = useState<string>('');
  const [formDefeito, setFormDefeito] = useState<string>('');
  const [formOrientacao, setFormOrientacao] = useState<string>('');
  const [formOsManut, setFormOsManut] = useState<string>('');
  const [formMarcarCorretivaFrota, setFormMarcarCorretivaFrota] = useState<boolean>(true);
  const [formCcoRegId, setFormCcoRegId] = useState<number | null>(null);
  const [formCcoParadaId, setFormCcoParadaId] = useState<number | null>(null);
  const [formOrigem, setFormOrigem] = useState<string>('FROTA_STATUS');
  const [savingDispatch, setSavingDispatch] = useState(false);

  // Modal Concluir Atendimento (O que consertou + Direcionamento)
  const [concluirTarget, setConcluirTarget] = useState<OrdemMecanicoCampo | null>(null);
  const [concMecanico, setConcMecanico] = useState('');
  const [concDiagnostico, setConcDiagnostico] = useState('');
  const [concServico, setConcServico] = useState('');
  const [concPecas, setConcPecas] = useState('');
  const [concDirecionamento, setConcDirecionamento] =
    useState<DirecionamentoEquipamento>('LIBERADO_OPERACAO');
  const [concPrevisaoData, setConcPrevisaoData] = useState('');
  const [concOsManut, setConcOsManut] = useState('');
  const [savingConclusao, setSavingConclusao] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const ordensAtivas = useMemo(
    () =>
      sortOrdensFilaAtiva(
        ordens.filter((o) => STATUS_ORDEM_MECANICO_META[o.status]?.isActive)
      ),
    [ordens]
  );

  const ordensHistorico = useMemo(
    () =>
      [...ordens]
        .filter((o) => !STATUS_ORDEM_MECANICO_META[o.status]?.isActive)
        .sort((a, b) =>
          String(b.concluido_em || b.updated_at || '').localeCompare(
            String(a.concluido_em || a.updated_at || '')
          )
        ),
    [ordens]
  );

  const mecanicosDistintos = useMemo(() => {
    const s = new Set<string>();
    ordens.forEach((o) => {
      if (o.mecanico_nome?.trim()) s.add(o.mecanico_nome.trim());
    });
    return Array.from(s).sort();
  }, [ordens]);

  // KPIs Operacionais do Mecânico de Campo
  const kpis = useMemo(() => {
    const today = getTodayIsoSp();
    const naFila = ordensAtivas.filter((o) => o.status !== 'NO_EQUIPAMENTO').length;
    const urgentesAtivos = ordensAtivas.filter((o) => o.prioridade === 'URGENTE').length;
    const noEquipamentoList = ordensAtivas.filter((o) => o.status === 'NO_EQUIPAMENTO');

    const concluidas = ordens.filter((o) => o.status === 'CONCLUIDO');
    const concluidasHoje = concluidas.filter(
      (o) => o.data_referencia === today || (o.concluido_em || '').slice(0, 10) === today
    );
    const liberadasCount = concluidas.filter(
      (o) =>
        o.direcionamento_equipamento === 'LIBERADO_OPERACAO' ||
        o.direcionamento_equipamento === 'LIBERADO_RESERVA' ||
        o.direcionamento_equipamento === 'OPERACAO_COM_RESTRICAO'
    ).length;

    const temposChegada: number[] = [];
    const temposReparo: number[] = [];
    for (const o of ordens) {
      if (o.chegada_equipamento_em) {
        const dEsp = diffMinutesIso(o.direcionado_em, o.chegada_equipamento_em);
        if (dEsp !== null && dEsp <= 1440) temposChegada.push(dEsp);
      }
      if (o.chegada_equipamento_em && o.concluido_em) {
        const dRep = diffMinutesIso(o.chegada_equipamento_em, o.concluido_em);
        if (dRep !== null && dRep <= 1440) temposReparo.push(dRep);
      }
    }

    const mediaChegadaMin =
      temposChegada.length > 0
        ? Math.round(temposChegada.reduce((a, b) => a + b, 0) / temposChegada.length)
        : null;
    const mediaReparoMin =
      temposReparo.length > 0
        ? Math.round(temposReparo.reduce((a, b) => a + b, 0) / temposReparo.length)
        : null;

    return {
      totalAtivas: ordensAtivas.length,
      naFila,
      urgentesAtivos,
      noEquipamentoList,
      concluidasTotal: concluidas.length,
      concluidasHojeCount: concluidasHoje.length,
      liberadasCount,
      retidasCount: Math.max(0, concluidas.length - liberadasCount),
      mediaChegadaMin,
      mediaReparoMin,
    };
  }, [ordens, ordensAtivas]);

  // Radar: Detecta automaticamente paradas abertas no CCO e equipamentos indisponíveis na Frota sem chamado ativo
  const radarDemandas = useMemo<DetectedDemandItem[]>(() => {
    const activeEquipIds = new Set(ordensAtivas.map((o) => o.equipamento_id));
    const activePlateKeys = new Set(
      ordensAtivas.flatMap((o) => [normalizePlateKey(o.placa), normalizePlateKey(o.te_tag)]).filter(Boolean)
    );

    const equipByNormKey = new Map<string, EquipamentoPorto>();
    for (const eq of equipamentos) {
      for (const k of [
        normalizePlateKey(eq.placa),
        normalizePlateKey(eq.placaOriginal),
        normalizePlateKey(eq.teTag),
      ]) {
        if (k) equipByNormKey.set(k, eq);
      }
    }

    const items: DetectedDemandItem[] = [];
    const addedEquipIds = new Set<number>();

    // 1) Paradas em aberto no CCO (mais recentes primeiro)
    const latestCcoDate = ccoRegistros.reduce((m, r) => (r.data > m ? r.data : m), '');
    const todayIso = getTodayIsoSp();
    const targetCcoDates = new Set([todayIso, latestCcoDate].filter(Boolean));

    for (const r of ccoRegistros) {
      if (!targetCcoDates.has(r.data)) continue;
      const openCorr = (r.corretivas || []).find((c) => c.emAberto);
      if (!r.temParadaAberta && !openCorr) continue;

      const activePlate =
        r.houveTrocaEquipamento && r.placaReserva ? r.placaReserva : r.placaPrincipal;
      const normP = normalizePlateKey(activePlate);
      if (!normP || activePlateKeys.has(normP)) continue;

      const matchedEq = equipByNormKey.get(normP);
      if (!matchedEq || activeEquipIds.has(matchedEq.id) || addedEquipIds.has(matchedEq.id)) {
        continue;
      }

      addedEquipIds.add(matchedEq.id);
      const locTipo: 'AREA' | 'BASE' =
        openCorr?.localTipo === 'BASE' ? 'BASE' : 'AREA';

      items.push({
        key: `cco-${r.id}-${matchedEq.id}`,
        equipamento: matchedEq,
        origem: 'CCO_PARADA_ABERTA',
        prioridadeSugerida: 'URGENTE',
        localTipo: locTipo,
        localDetalhe: openCorr?.localParada || r.frenteServico || 'Frente Operacional',
        defeito: openCorr?.servico || openCorr?.motivo || 'Parada corretiva aberta no CCO',
        ccoRegistroId: r.id,
        ccoParadaId: openCorr?.paradaId,
        horaParada: openCorr?.inicio || '07:00',
      });
    }

    // 2) Equipamentos em Manutenção na Gestão de Frotas ainda não despachados
    for (const eq of equipamentos) {
      if (activeEquipIds.has(eq.id) || addedEquipIds.has(eq.id)) continue;
      if (!STATUS_OPERACIONAL_META[eq.statusAtual]?.isIndisponivel) continue;

      addedEquipIds.add(eq.id);
      const locTipo =
        eq.localAtual === 'BASE' || eq.localAtual === 'AREA' || eq.localAtual === 'OFICINA_EXTERNA'
          ? eq.localAtual
          : 'BASE';

      items.push({
        key: `frota-${eq.id}`,
        equipamento: eq,
        origem: 'FROTA_STATUS',
        prioridadeSugerida: eq.statusAtual === 'MANUTENCAO_CORRETIVA' ? 'ALTA' : 'NORMAL',
        localTipo: locTipo,
        localDetalhe:
          locTipo === 'BASE'
            ? 'Base / Oficina Porto'
            : locTipo === 'OFICINA_EXTERNA'
            ? 'Oficina Externa'
            : 'Área Operacional',
        defeito:
          eq.ultimoMotivo ||
          STATUS_OPERACIONAL_META[eq.statusAtual]?.label ||
          'Manutenção pendente',
      });
    }

    return items;
  }, [equipamentos, ccoRegistros, ordensAtivas]);

  const listaExibida = useMemo(() => {
    const source = subView === 'FILA_ATIVA' ? ordensAtivas : ordensHistorico;
    const q = search.trim().toUpperCase();
    return source.filter((o) => {
      if (mecanicoFilter !== 'ALL' && (o.mecanico_nome || '').trim() !== mecanicoFilter) {
        return false;
      }
      if (prioridadeFilter !== 'ALL' && o.prioridade !== prioridadeFilter) {
        return false;
      }
      if (q) {
        const hay = `${o.codigo_os} ${o.placa} ${o.te_tag} ${o.tipo_equipamento} ${o.mecanico_nome} ${o.direcionado_por_nome} ${o.local_detalhe} ${o.defeito_relatado} ${o.servico_executado} ${o.diagnostico_mecanico}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [subView, ordensAtivas, ordensHistorico, search, mecanicoFilter, prioridadeFilter]);

  const equipamentosFiltradosModal = useMemo(() => {
    const q = equipFilterModal.trim().toUpperCase();
    if (!q) return equipamentos;
    return equipamentos.filter((e) =>
      `${e.placa} ${e.teTag} ${e.tipoFamiliaCCO} ${e.modelo}`.toUpperCase().includes(q)
    );
  }, [equipamentos, equipFilterModal]);

  const getNextSequenceForMechanic = (mecNome?: string, prio?: PrioridadeMecanico) => {
    if (prio === 'URGENTE') return 1;
    const scoped = ordensAtivas.filter(
      (o) =>
        !mecNome?.trim() ||
        !o.mecanico_nome?.trim() ||
        o.mecanico_nome.trim().toUpperCase() === mecNome.trim().toUpperCase()
    );
    const maxSeq = scoped.reduce((m, o) => Math.max(m, Number(o.sequencia) || 0), 0);
    return maxSeq + 1;
  };

  const openNewDispatch = (preset?: DetectedDemandItem) => {
    setEditingOrdem(null);
    setEquipFilterModal('');
    const lastMec = ordensAtivas[0]?.mecanico_nome || mecanicosDistintos[0] || '';
    const prio = preset?.prioridadeSugerida || 'ALTA';
    const nextSeq = getNextSequenceForMechanic(lastMec, prio);

    setFormEquipId(preset ? String(preset.equipamento.id) : '');
    setFormPrioridade(prio);
    setFormSequencia(String(nextSeq));
    setFormMecanicoNome(lastMec);
    setFormDirecionadoPor((prev) => prev || defaultDispatcherName);
    setFormLocalTipo(preset?.localTipo || 'AREA');
    setFormLocalDetalhe(preset?.localDetalhe || '');
    setFormDefeito(preset?.defeito || '');
    setFormOrientacao('');
    setFormOsManut(preset?.equipamento.osManutencaoAtual || '');
    setFormMarcarCorretivaFrota(true);
    setFormCcoRegId(preset?.ccoRegistroId ?? null);
    setFormCcoParadaId(preset?.ccoParadaId ?? null);
    setFormOrigem(preset?.origem || 'MANUAL');
    setDispatchOpen(true);
  };

  const openEditOrdem = (o: OrdemMecanicoCampo) => {
    setEditingOrdem(o);
    setEquipFilterModal('');
    setFormEquipId(String(o.equipamento_id));
    setFormPrioridade(o.prioridade);
    setFormSequencia(String(o.sequencia || 1));
    setFormMecanicoNome(o.mecanico_nome || '');
    setFormDirecionadoPor(o.direcionado_por_nome || defaultDispatcherName);
    setFormLocalTipo(o.local_tipo || 'AREA');
    setFormLocalDetalhe(o.local_detalhe || '');
    setFormDefeito(o.defeito_relatado || '');
    setFormOrientacao(o.orientacao_gestor || '');
    setFormOsManut(o.os_manutencao || '');
    setFormMarcarCorretivaFrota(false);
    setFormCcoRegId(o.cco_registro_id ?? null);
    setFormCcoParadaId(o.cco_parada_id ?? null);
    setFormOrigem(o.origem || 'MANUAL');
    setDispatchOpen(true);
  };

  const handleSaveDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const eq = equipamentos.find((x) => String(x.id) === formEquipId);
    if (!eq) {
      toast.error('Selecione o equipamento que será atendido.');
      return;
    }
    if (!formDefeito.trim()) {
      toast.error('Informe o defeito ou demanda relatada.');
      return;
    }
    if (!formMecanicoNome.trim()) {
      toast.error('Informe ou selecione o Mecânico de Campo responsável.');
      return;
    }

    setSavingDispatch(true);
    try {
      const desiredSeq = Math.max(1, parseInt(formSequencia, 10) || 1);
      const nowIso = new Date().toISOString();

      const targetOrder: OrdemMecanicoCampo = editingOrdem
        ? {
            ...editingOrdem,
            equipamento_id: eq.id,
            placa: eq.placa,
            te_tag: eq.teTag || '',
            tipo_equipamento: eq.tipoFamiliaCCO || '',
            modelo: eq.modelo || '',
            setor: eq.setor || 'MFE',
            prioridade: formPrioridade,
            sequencia: desiredSeq,
            local_tipo: formLocalTipo,
            local_detalhe: formLocalDetalhe.trim(),
            defeito_relatado: formDefeito.trim(),
            orientacao_gestor: formOrientacao.trim(),
            mecanico_nome: formMecanicoNome.trim(),
            direcionado_por_nome: formDirecionadoPor.trim() || 'Gestão de Frotas',
            os_manutencao: formOsManut.trim().toUpperCase(),
            updated_at: nowIso,
          }
        : {
            id: generateUuidV4(),
            codigo_os: generateNextCodigoOs(ordens),
            data_referencia: getTodayIsoSp(),
            equipamento_id: eq.id,
            placa: eq.placa,
            te_tag: eq.teTag || '',
            tipo_equipamento: eq.tipoFamiliaCCO || '',
            modelo: eq.modelo || '',
            setor: eq.setor || 'MFE',
            prioridade: formPrioridade,
            sequencia: desiredSeq,
            status: 'NA_FILA',
            local_tipo: formLocalTipo,
            local_detalhe: formLocalDetalhe.trim(),
            defeito_relatado: formDefeito.trim(),
            orientacao_gestor: formOrientacao.trim(),
            mecanico_id: '',
            mecanico_nome: formMecanicoNome.trim(),
            direcionado_por_nome: formDirecionadoPor.trim() || 'Gestão de Frotas',
            direcionado_em: nowIso,
            deslocamento_inicio_em: null,
            chegada_equipamento_em: null,
            concluido_em: null,
            diagnostico_mecanico: '',
            servico_executado: '',
            pecas_utilizadas: '',
            direcionamento_equipamento: '',
            previsao_liberacao_data: '',
            os_manutencao: formOsManut.trim().toUpperCase(),
            cco_registro_id: formCcoRegId,
            cco_parada_id: formCcoParadaId,
            origem: formOrigem,
            created_at: nowIso,
            updated_at: nowIso,
          };

      const saved = await saveOrdemMecanicoCampo(targetOrder, usingFallback);

      // Reordena automaticamente os demais da fila do mesmo mecânico se inseriu em posição já ocupada (ex: 1º da fila)
      const activeSameMechanic = ordensAtivas
        .filter(
          (o) =>
            o.id !== saved.id &&
            o.mecanico_nome.trim().toUpperCase() === saved.mecanico_nome.trim().toUpperCase()
        )
        .sort((a, b) => (a.sequencia || 999) - (b.sequencia || 999));

      const reindexedList: OrdemMecanicoCampo[] = [];
      let inserted = false;
      let counter = 1;

      for (const item of activeSameMechanic) {
        if (!inserted && counter === desiredSeq) {
          reindexedList.push({ ...saved, sequencia: counter++ });
          inserted = true;
        }
        reindexedList.push({ ...item, sequencia: counter++ });
      }
      if (!inserted) {
        reindexedList.push({ ...saved, sequencia: counter });
      }

      const seqUpdates = reindexedList
        .filter((item) => {
          if (item.id === saved.id) return item.sequencia !== saved.sequencia;
          const orig = activeSameMechanic.find((x) => x.id === item.id);
          return orig && orig.sequencia !== item.sequencia;
        })
        .map((item) => ({ id: item.id, sequencia: item.sequencia }));

      if (seqUpdates.length > 0) {
        await saveBatchSequenciaOrdens(seqUpdates, usingFallback);
      }

      const seqById = new Map(reindexedList.map((r) => [r.id, r.sequencia]));
      const finalSaved = { ...saved, sequencia: seqById.get(saved.id) || saved.sequencia };

      onOrdensChange((prev) => {
        const exists = prev.some((x) => x.id === finalSaved.id);
        const base = exists
          ? prev.map((x) => (x.id === finalSaved.id ? finalSaved : x))
          : [finalSaved, ...prev];
        return base.map((x) => (seqById.has(x.id) ? { ...x, sequencia: seqById.get(x.id)! } : x));
      });

      // Sincroniza com Gestão Equipamentos (Status & Plano de Ação)
      const nextPayload = await syncDespachoComFrota({
        ordem: finalSaved,
        marcarEmCorretiva: !editingOrdem && formMarcarCorretivaFrota,
        currentPayload,
      });
      onPayloadSynced(nextPayload);

      broadcastLiveEquipmentAlert({
        kind: 'DISPATCH_URGENT',
        categoriaLabel: editingOrdem ? 'ATUALIZAÇÃO DE ATENDIMENTO' : 'NOVO EQUIPAMENTO DIRECIONADO',
        titulo: editingOrdem
          ? `Atendimento ${finalSaved.placa} atualizado (${finalSaved.sequencia}º da fila)`
          : `${finalSaved.placa} direcionado p/ ${finalSaved.mecanico_nome} (${finalSaved.sequencia}º da fila)`,
        placa: finalSaved.placa,
        tipoEquipamento: finalSaved.tipo_equipamento,
        subtitulo: finalSaved.defeito_relatado,
        local: `${finalSaved.local_tipo}${finalSaved.local_detalhe ? ` — ${finalSaved.local_detalhe}` : ''}`,
        prioridade: PRIORIDADE_MECANICO_META[finalSaved.prioridade]?.shortLabel || finalSaved.prioridade,
        sequencia: finalSaved.sequencia,
        responsavel: finalSaved.direcionado_por_nome || 'Gestão de Frotas',
      });

      setDispatchOpen(false);
      toast.success(
        editingOrdem
          ? `Demanda ${finalSaved.codigo_os} (${finalSaved.placa}) atualizada!`
          : `${finalSaved.placa} direcionado para ${finalSaved.mecanico_nome} (${finalSaved.sequencia}º da sequência)!`
      );
    } finally {
      setSavingDispatch(false);
    }
  };

  const handleMoveSequence = async (ordem: OrdemMecanicoCampo, direction: 'UP' | 'DOWN') => {
    const queue = ordensAtivas.filter(
      (o) =>
        mecanicoFilter === 'ALL'
          ? o.mecanico_nome.trim().toUpperCase() === ordem.mecanico_nome.trim().toUpperCase()
          : true
    );
    const idx = queue.findIndex((x) => x.id === ordem.id);
    if (idx < 0) return;
    const swapIdx = direction === 'UP' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= queue.length) return;

    const reordered = [...queue];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);

    const updates = reordered.map((item, i) => ({
      id: item.id,
      sequencia: i + 1,
    }));

    const mapSeq = new Map(updates.map((u) => [u.id, u.sequencia]));
    onOrdensChange((prev) =>
      prev.map((x) => (mapSeq.has(x.id) ? { ...x, sequencia: mapSeq.get(x.id)! } : x))
    );

    await saveBatchSequenciaOrdens(updates, usingFallback);
    const novaPos = mapSeq.get(ordem.id) || ordem.sequencia;
    broadcastLiveEquipmentAlert({
      kind: 'DISPATCH_URGENT',
      categoriaLabel: 'SEQUÊNCIA DA FILA ALTERADA',
      titulo: `${ordem.placa} passou para ${novaPos}º na fila de atendimento!`,
      placa: ordem.placa,
      tipoEquipamento: ordem.tipo_equipamento,
      subtitulo: ordem.defeito_relatado,
      local: `${ordem.local_tipo}${ordem.local_detalhe ? ` — ${ordem.local_detalhe}` : ''}`,
      prioridade: PRIORIDADE_MECANICO_META[ordem.prioridade]?.shortLabel || ordem.prioridade,
      sequencia: novaPos,
      responsavel: defaultDispatcherName || 'Gestão de Frotas',
    });
    toast.success(
      `Sequência atualizada: ${ordem.placa} agora é ${novaPos}º na fila de ${
        ordem.mecanico_nome || 'campo'
      }.`
    );
  };

  const handleChangePriorityInline = async (
    ordem: OrdemMecanicoCampo,
    novaPrio: PrioridadeMecanico
  ) => {
    if (ordem.prioridade === novaPrio) return;
    onOrdensChange((prev) =>
      prev.map((x) => (x.id === ordem.id ? { ...x, prioridade: novaPrio } : x))
    );
    await saveBatchSequenciaOrdens(
      [{ id: ordem.id, sequencia: ordem.sequencia, prioridade: novaPrio }],
      usingFallback
    );
    broadcastLiveEquipmentAlert({
      kind: 'DISPATCH_URGENT',
      categoriaLabel: 'PRIORIDADE ATUALIZADA',
      titulo: `Prioridade de ${ordem.placa} alterada p/ ${PRIORIDADE_MECANICO_META[novaPrio].shortLabel}`,
      placa: ordem.placa,
      tipoEquipamento: ordem.tipo_equipamento,
      subtitulo: ordem.defeito_relatado,
      local: `${ordem.local_tipo}${ordem.local_detalhe ? ` — ${ordem.local_detalhe}` : ''}`,
      prioridade: PRIORIDADE_MECANICO_META[novaPrio].shortLabel,
      sequencia: ordem.sequencia,
      responsavel: defaultDispatcherName || 'Gestão de Frotas',
    });
    toast.success(
      `Prioridade de ${ordem.placa} alterada para ${PRIORIDADE_MECANICO_META[novaPrio].shortLabel}.`
    );
  };

  const handleRegistrarChegada = async (ordem: OrdemMecanicoCampo) => {
    setBusyOrderId(ordem.id);
    try {
      const nowIso = new Date().toISOString();
      const updated: OrdemMecanicoCampo = {
        ...ordem,
        status: 'NO_EQUIPAMENTO',
        chegada_equipamento_em: ordem.chegada_equipamento_em || nowIso,
        updated_at: nowIso,
      };
      const saved = await saveOrdemMecanicoCampo(updated, usingFallback);
      onOrdensChange((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));

      const nextPayload = await syncChegadaMecanicoComFrota({
        ordem: saved,
        currentPayload,
      });
      onPayloadSynced(nextPayload);

      broadcastLiveEquipmentAlert({
        kind: 'ARRIVAL_INFO',
        categoriaLabel: 'MECÂNICO NO EQUIPAMENTO',
        titulo: `Mecânico chegou no equipamento ${saved.placa}`,
        placa: saved.placa,
        tipoEquipamento: saved.tipo_equipamento,
        subtitulo: saved.defeito_relatado,
        local: `${saved.local_tipo}${saved.local_detalhe ? ` — ${saved.local_detalhe}` : ''}`,
        responsavel: saved.mecanico_nome,
      });

      toast.success(`Chegada registrada no equipamento ${ordem.placa}!`);
    } finally {
      setBusyOrderId(null);
    }
  };

  const openConcluirModal = (ordem: OrdemMecanicoCampo) => {
    setConcluirTarget(ordem);
    setConcMecanico(ordem.mecanico_nome || '');
    setConcDiagnostico(ordem.diagnostico_mecanico || '');
    setConcServico(ordem.servico_executado || '');
    setConcPecas(ordem.pecas_utilizadas || '');
    setConcDirecionamento(
      (ordem.direcionamento_equipamento as DirecionamentoEquipamento) || 'LIBERADO_OPERACAO'
    );
    setConcPrevisaoData(ordem.previsao_liberacao_data || '');
    setConcOsManut(ordem.os_manutencao || '');
  };

  const handleConcluirSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!concluirTarget) return;
    if (!concServico.trim()) {
      toast.error('Informe o que foi consertado / serviço executado no equipamento.');
      return;
    }

    setSavingConclusao(true);
    try {
      const nowIso = new Date().toISOString();
      const updated: OrdemMecanicoCampo = {
        ...concluirTarget,
        status: 'CONCLUIDO',
        mecanico_nome: concMecanico.trim() || concluirTarget.mecanico_nome || 'Mecânico de Campo',
        chegada_equipamento_em: concluirTarget.chegada_equipamento_em || nowIso,
        concluido_em: nowIso,
        diagnostico_mecanico: concDiagnostico.trim(),
        servico_executado: concServico.trim(),
        pecas_utilizadas: concPecas.trim(),
        direcionamento_equipamento: concDirecionamento,
        previsao_liberacao_data: concPrevisaoData,
        os_manutencao: concOsManut.trim().toUpperCase(),
        updated_at: nowIso,
      };

      const saved = await saveOrdemMecanicoCampo(updated, usingFallback);
      onOrdensChange((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));

      const { nextPayload, ccoAtualizado } = await syncConclusaoMecanicoComFrotaECco({
        ordem: saved,
        currentPayload,
      });
      onPayloadSynced(nextPayload);

      const dirLabel = DIRECIONAMENTO_EQUIPAMENTO_META[concDirecionamento].shortLabel;
      const isRel =
        concDirecionamento === 'LIBERADO_OPERACAO' ||
        concDirecionamento === 'LIBERADO_RESERVA' ||
        concDirecionamento === 'OPERACAO_COM_RESTRICAO';

      broadcastLiveEquipmentAlert({
        kind: isRel ? 'RELEASE_SUCCESS' : 'DIRECTION_WARNING',
        categoriaLabel: isRel ? 'EQUIPAMENTO LIBERADO' : 'NOVO DIRECIONAMENTO',
        titulo: isRel
          ? `${saved.placa} liberado (${dirLabel})!`
          : `${saved.placa}: ${dirLabel}`,
        placa: saved.placa,
        tipoEquipamento: saved.tipo_equipamento,
        detalheServico: saved.servico_executado,
        direcionamentoLabel: DIRECIONAMENTO_EQUIPAMENTO_META[concDirecionamento].label,
        local: `${saved.local_tipo}${saved.local_detalhe ? ` — ${saved.local_detalhe}` : ''}`,
        responsavel: saved.mecanico_nome,
      });

      setConcluirTarget(null);
      toast.success(
        `Atendimento de ${saved.placa} concluído (${dirLabel}) — Gestão de Frotas${
          ccoAtualizado ? ' e Parada CCO' : ''
        } atualizados!`
      );
    } finally {
      setSavingConclusao(false);
    }
  };

  const handleDeleteOrCancel = async (ordem: OrdemMecanicoCampo) => {
    if (
      !window.confirm(
        `Deseja remover a demanda ${ordem.codigo_os} (${ordem.placa}) da fila do mecânico?`
      )
    ) {
      return;
    }
    await deleteOrdemMecanicoCampo(ordem.id, usingFallback);
    onOrdensChange((prev) => prev.filter((x) => x.id !== ordem.id));
    toast.success(`Demanda ${ordem.codigo_os} removida.`);
  };

  const radarPreview = showAllRadar ? radarDemandas : radarDemandas.slice(0, 6);
  const concDirMeta = DIRECIONAMENTO_EQUIPAMENTO_META[concDirecionamento];
  const concIsIndisponivel =
    concDirMeta.statusFrota !== 'DISPONIVEL' && concDirMeta.statusFrota !== 'RESERVA';

  return (
    <div className="space-y-4">
      {/* KPIs Executivos Limpos */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-amber-500/25 bg-amber-500/5">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Fila de Atendimento
              </p>
              <Clock className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-extrabold text-amber-800 mt-1">{kpis.totalAtivas}</p>
            <p className="text-[11px] text-amber-800/80 mt-0.5">
              {kpis.urgentesAtivos > 0
                ? `${kpis.urgentesAtivos} urgente(s) • ${kpis.naFila} aguardando chegada`
                : `${kpis.naFila} aguardando chegada`}
            </p>
          </CardContent>
        </Card>

        <Card
          className={
            kpis.noEquipamentoList.length > 0
              ? 'border-emerald-500/35 bg-emerald-500/5 ring-1 ring-emerald-500/20'
              : ''
          }
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                No Equipamento Agora
              </p>
              <Wrench className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-extrabold text-emerald-700 mt-1">
              {kpis.noEquipamentoList.length}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
              {kpis.noEquipamentoList.length > 0
                ? kpis.noEquipamentoList
                    .map(
                      (o) =>
                        `${o.placa} (chegou ${formatIsoDateTimeShortBr(
                          o.chegada_equipamento_em
                        ).slice(-5)})`
                    )
                    .join(' • ')
                : 'Nenhum mecânico posicionado em máquina'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Concluídos &amp; Direcionados
              </p>
              <CheckCircle2 className="w-4 h-4 text-primary" />
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-foreground">
                {kpis.concluidasTotal}
              </span>
              <span className="text-xs text-muted-foreground">
                ({kpis.concluidasHojeCount} hoje)
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {kpis.liberadasCount} liberado(s) • {kpis.retidasCount} oficina/peça
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Tempo Médio Resposta / Reparo
              </p>
              <Navigation className="w-4 h-4 text-blue-600" />
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-lg font-extrabold text-blue-700">
                {formatMinutesHuman(kpis.mediaChegadaMin)}
              </span>
              <span className="text-xs text-muted-foreground">/</span>
              <span className="text-lg font-extrabold text-foreground">
                {formatMinutesHuman(kpis.mediaReparoMin)}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Até chegada na máquina • Tempo de conserto
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Radar Integrado: Demandas da Frota e Paradas Abertas do CCO ainda sem chamado */}
      {canWrite && radarDemandas.length > 0 && (
        <Card className="border-primary/25 bg-primary/[0.03]">
          <CardContent className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="text-xs font-bold text-foreground">
                  Demandas Detectadas na Frota &amp; CCO sem Mecânico Acionado ({radarDemandas.length})
                </span>
                <span className="text-[11px] text-muted-foreground hidden sm:inline">
                  Clique em um equipamento para definir prioridade, sequência e enviar ao mecânico
                </span>
              </div>

              {radarDemandas.length > 6 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setShowAllRadar((v) => !v)}
                >
                  {showAllRadar ? 'Mostrar menos' : `Ver todos (${radarDemandas.length})`}
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {radarPreview.map((item) => {
                const isCco = item.origem === 'CCO_PARADA_ABERTA';
                return (
                  <div
                    key={item.key}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 bg-card ${
                      isCco ? 'border-rose-300 bg-rose-50/40' : 'border-border'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs font-bold text-foreground">
                          {item.equipamento.placa}
                        </span>
                        <span className="text-[11px] text-muted-foreground truncate">
                          {item.equipamento.tipoFamiliaCCO}
                        </span>
                        {isCco ? (
                          <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-rose-500/15 text-rose-700 border border-rose-500/30">
                            Parada CCO {item.horaParada}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.2 rounded-full text-[9px] font-semibold bg-amber-500/15 text-amber-800">
                            {STATUS_OPERACIONAL_META[item.equipamento.statusAtual]?.shortLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate" title={item.defeito}>
                        📍 {item.localDetalhe} • {item.defeito}
                      </p>
                    </div>

                    <Button
                      size="sm"
                      variant={isCco ? 'default' : 'outline'}
                      className="h-7 px-2.5 text-[11px] shrink-0"
                      onClick={() => openNewDispatch(item)}
                    >
                      <Plus className="w-3 h-3 mr-1" /> Direcionar
                    </Button>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Barra de Filtros, Subvisões e Ações */}
      <Card>
        <CardContent className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-border p-0.5 bg-muted/40">
              <button
                type="button"
                onClick={() => setSubView('FILA_ATIVA')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  subView === 'FILA_ATIVA'
                    ? 'bg-background text-primary shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Fila &amp; Atendimento ao Vivo ({ordensAtivas.length})
              </button>
              <button
                type="button"
                onClick={() => setSubView('HISTORICO')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  subView === 'HISTORICO'
                    ? 'bg-background text-primary shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Concluídos ({ordensHistorico.length})
              </button>
            </div>

            <div className="relative w-full sm:w-60">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Placa, mecânico, conserto..."
                className="pl-8 h-8 text-xs"
              />
            </div>

            <Select value={mecanicoFilter} onValueChange={setMecanicoFilter}>
              <SelectTrigger className="h-8 w-44 text-xs">
                <SelectValue placeholder="Mecânico" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs">
                  Todos Mecânicos ({mecanicosDistintos.length})
                </SelectItem>
                {mecanicosDistintos.map((m) => (
                  <SelectItem key={m} value={m} className="text-xs">
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={prioridadeFilter} onValueChange={setPrioridadeFilter}>
              <SelectTrigger className="h-8 w-36 text-xs">
                <SelectValue placeholder="Prioridade" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs">
                  Todas Prioridades
                </SelectItem>
                <SelectItem value="URGENTE" className="text-xs">
                  Urgente
                </SelectItem>
                <SelectItem value="ALTA" className="text-xs">
                  Alta
                </SelectItem>
                <SelectItem value="NORMAL" className="text-xs">
                  Normal
                </SelectItem>
                <SelectItem value="BAIXA" className="text-xs">
                  Baixa
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canWrite && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/5"
                onClick={() => setLinksModalOpen(true)}
              >
                <Link2 className="w-3.5 h-3.5" />
                Link &amp; Fila WhatsApp do Mecânico
              </Button>
            )}

            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5"
              onClick={() => exportMecanicoCampoExcel(listaExibida)}
              disabled={listaExibida.length === 0}
            >
              <Download className="w-3.5 h-3.5" />
              Excel
            </Button>

            {canWrite && (
              <Button size="sm" className="h-8 text-xs gap-1.5" onClick={() => openNewDispatch()}>
                <Plus className="w-3.5 h-3.5" />
                Direcionar Equipamento
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Lista Ordenada de Atendimentos */}
      {listaExibida.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center space-y-2">
            <Truck className="w-9 h-9 text-muted-foreground/40 mx-auto" />
            <p className="text-sm font-semibold text-foreground">
              {subView === 'FILA_ATIVA'
                ? 'Nenhuma demanda ativa na fila do Mecânico de Campo'
                : 'Nenhum atendimento concluído encontrado para os filtros selecionados'}
            </p>
            <p className="text-xs text-muted-foreground">
              {subView === 'FILA_ATIVA'
                ? 'Clique em "Direcionar Equipamento" ou selecione uma demanda detectada acima para definir prioridade e sequência.'
                : 'Os atendimentos finalizados pelo mecânico aparecerão aqui com o histórico completo do conserto.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {listaExibida.map((ordem, index) => {
            const prioMeta =
              PRIORIDADE_MECANICO_META[ordem.prioridade] || PRIORIDADE_MECANICO_META.NORMAL;
            const stMeta =
              STATUS_ORDEM_MECANICO_META[ordem.status] || STATUS_ORDEM_MECANICO_META.NA_FILA;
            const dirMeta = ordem.direcionamento_equipamento
              ? DIRECIONAMENTO_EQUIPAMENTO_META[ordem.direcionamento_equipamento]
              : null;

            const isNoEquip = ordem.status === 'NO_EQUIPAMENTO';
            const isConcluido = ordem.status === 'CONCLUIDO';
            const tempoEsperaMin = ordem.chegada_equipamento_em
              ? diffMinutesIso(ordem.direcionado_em, ordem.chegada_equipamento_em)
              : diffMinutesIso(ordem.direcionado_em, null);
            const tempoReparoMin = ordem.chegada_equipamento_em
              ? diffMinutesIso(ordem.chegada_equipamento_em, ordem.concluido_em || null)
              : null;

            return (
              <Card
                key={ordem.id}
                className={`transition-all ${
                  isNoEquip
                    ? 'border-emerald-500/45 ring-1 ring-emerald-500/20'
                    : ordem.prioridade === 'URGENTE' && !isConcluido
                    ? 'border-rose-400/45'
                    : ''
                }`}
              >
                <CardContent className="p-4">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
                    {/* Coluna 1: Sequência e Prioridade */}
                    <div className="lg:col-span-2 flex lg:flex-col items-center lg:items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <div
                          className={`px-3 py-1.5 rounded-xl font-extrabold text-sm border flex items-center gap-1 ${
                            isNoEquip
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-primary/10 text-primary border-primary/25'
                          }`}
                          title="Ordem na sequência de atendimento do mecânico"
                        >
                          {ordem.sequencia || index + 1}º
                          <span className="text-[10px] font-semibold opacity-80">SEQ.</span>
                        </div>

                        {canWrite && subView === 'FILA_ATIVA' && (
                          <div className="flex flex-col gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleMoveSequence(ordem, 'UP')}
                              className="p-1 rounded border border-border hover:bg-muted text-muted-foreground hover:text-foreground"
                              title="Subir na sequência de atendimento"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveSequence(ordem, 'DOWN')}
                              className="p-1 rounded border border-border hover:bg-muted text-muted-foreground hover:text-foreground"
                              title="Descer na sequência de atendimento"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      {canWrite && subView === 'FILA_ATIVA' ? (
                        <Select
                          value={ordem.prioridade}
                          onValueChange={(v) =>
                            handleChangePriorityInline(ordem, v as PrioridadeMecanico)
                          }
                        >
                          <SelectTrigger
                            className={`h-7 w-32 text-[11px] font-bold border ${prioMeta.badgeClass}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="URGENTE" className="text-xs font-bold text-rose-700">
                              Urgente
                            </SelectItem>
                            <SelectItem value="ALTA" className="text-xs font-bold text-amber-800">
                              Alta
                            </SelectItem>
                            <SelectItem value="NORMAL" className="text-xs font-semibold text-blue-700">
                              Normal
                            </SelectItem>
                            <SelectItem value="BAIXA" className="text-xs text-slate-600">
                              Baixa
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${prioMeta.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${prioMeta.dotClass}`} />
                          {prioMeta.shortLabel}
                        </span>
                      )}
                    </div>

                    {/* Coluna 2: Equipamento, Local, Defeito e Responsáveis */}
                    <div className="lg:col-span-5 space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-white font-mono text-xs font-bold">
                          {ordem.placa}
                        </span>
                        {ordem.te_tag &&
                          normalizePlateKey(ordem.te_tag) !== normalizePlateKey(ordem.placa) && (
                            <span className="px-2 py-0.5 rounded bg-muted font-mono text-[11px] font-semibold">
                              {ordem.te_tag}
                            </span>
                          )}
                        <span className="text-xs font-bold text-foreground">
                          {ordem.tipo_equipamento}
                        </span>
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                          {ordem.setor}
                        </Badge>
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {ordem.codigo_os}
                        </span>
                        {ordem.cco_registro_id && (
                          <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-700 border border-rose-500/25">
                            Integrado CCO
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-foreground">
                        <span className="font-semibold text-muted-foreground">Defeito / Demanda: </span>
                        <span className="font-medium">{ordem.defeito_relatado}</span>
                      </div>

                      {ordem.orientacao_gestor && (
                        <div className="text-[11px] text-muted-foreground">
                          <span className="font-semibold">Orientação: </span>
                          {ordem.orientacao_gestor}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground pt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-primary" />
                          <strong>{ordem.local_tipo}</strong>
                          {ordem.local_detalhe ? ` • ${ordem.local_detalhe}` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <UserCheck className="w-3 h-3 text-emerald-600" />
                          Mecânico: <strong className="text-foreground">{ordem.mecanico_nome || 'A definir'}</strong>
                        </span>
                        {ordem.direcionado_por_nome && (
                          <span>
                            Direcionado por: <strong>{ordem.direcionado_por_nome}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Coluna 3: Linha do Tempo (Chegada) + O que Consertou + Direcionamento */}
                    <div className="lg:col-span-5 flex flex-col justify-between gap-2.5">
                      <div className="rounded-xl bg-muted/35 border border-border/70 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${stMeta.badgeClass}`}
                          >
                            {isNoEquip && (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                            )}
                            {stMeta.label}
                          </span>

                          <span className="text-[10px] text-muted-foreground">
                            Acionado: <strong>{formatIsoDateTimeShortBr(ordem.direcionado_em)}</strong>
                          </span>
                        </div>

                        {/* Chegada no Equipamento */}
                        <div className="text-[11px] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          {ordem.chegada_equipamento_em ? (
                            <>
                              <span className="text-emerald-700 font-semibold">
                                📍 Chegou no equipamento:{' '}
                                <strong>{formatIsoDateTimeShortBr(ordem.chegada_equipamento_em)}</strong>
                              </span>
                              <span className="text-muted-foreground">
                                ({isConcluido ? 'Reparo:' : 'Em reparo:'}{' '}
                                <strong>{formatMinutesHuman(tempoReparoMin)}</strong>)
                              </span>
                            </>
                          ) : ordem.status === 'EM_DESLOCAMENTO' ? (
                            <span className="text-sky-700 font-semibold">
                              🚗 Em deslocamento desde{' '}
                              {formatIsoDateTimeShortBr(ordem.deslocamento_inicio_em)} (aguardando{' '}
                              {formatMinutesHuman(tempoEsperaMin)})
                            </span>
                          ) : (
                            <span className="text-amber-700 font-medium">
                              ⏳ Aguardando chegada no equipamento (há{' '}
                              {formatMinutesHuman(tempoEsperaMin)})
                            </span>
                          )}
                        </div>

                        {/* O que consertou & Direcionamento */}
                        {(ordem.servico_executado || ordem.diagnostico_mecanico || dirMeta) && (
                          <div className="pt-1.5 border-t border-border/60 space-y-1 text-xs">
                            {ordem.diagnostico_mecanico && (
                              <p className="text-[11px] text-muted-foreground">
                                <strong>Diagnóstico:</strong> {ordem.diagnostico_mecanico}
                              </p>
                            )}
                            {ordem.servico_executado && (
                              <p className="text-xs text-foreground">
                                <strong className="text-primary">🔧 O que consertou:</strong>{' '}
                                {ordem.servico_executado}
                              </p>
                            )}
                            {ordem.pecas_utilizadas && (
                              <p className="text-[11px] text-muted-foreground">
                                <strong>Peças:</strong> {ordem.pecas_utilizadas}
                              </p>
                            )}
                            {dirMeta && (
                              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                <span className="text-[10px] font-bold uppercase text-muted-foreground">
                                  Direcionamento:
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${dirMeta.badgeClass}`}
                                >
                                  {dirMeta.label}
                                </span>
                                {ordem.concluido_em && (
                                  <span className="text-[10px] text-muted-foreground">
                                    às {formatIsoDateTimeShortBr(ordem.concluido_em)}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Botões de Ação */}
                      {canWrite && (
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {!isConcluido && !ordem.chegada_equipamento_em && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5 text-xs border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10"
                              disabled={busyOrderId === ordem.id}
                              onClick={() => handleRegistrarChegada(ordem)}
                            >
                              {busyOrderId === ordem.id ? (
                                <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                              ) : (
                                <MapPin className="w-3 h-3 mr-1" />
                              )}
                              Marcar Chegada
                            </Button>
                          )}

                          {!isConcluido && (
                            <Button
                              size="sm"
                              variant={isNoEquip ? 'default' : 'outline'}
                              className="h-7 px-2.5 text-xs"
                              onClick={() => openConcluirModal(ordem)}
                            >
                              <CheckCircle2 className="w-3 h-3 mr-1" />
                              Registrar Conserto &amp; Direcionar
                            </Button>
                          )}

                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() => openEditOrdem(ordem)}
                            title="Editar prioridade, sequência ou dados"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>

                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-destructive"
                            onClick={() => handleDeleteOrCancel(ordem)}
                            title="Remover demanda"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal: Direcionar Equipamento para Mecânico de Campo */}
      <Dialog open={dispatchOpen} onOpenChange={setDispatchOpen}>
        <DialogContent className="sm:max-w-xl w-[calc(100%-2rem)] max-h-[90vh] overflow-y-auto p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Wrench className="w-4 h-4 text-primary" />
              {editingOrdem
                ? `Editar Atendimento ${editingOrdem.codigo_os}`
                : 'Direcionar Equipamento para Mecânico de Campo'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Defina o equipamento, o mecânico responsável, a <strong>prioridade</strong> e a{' '}
              <strong>sequência de atendimento</strong>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveDispatch} className="space-y-3 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs">Equipamento da Frota Porto *</Label>
              <Input
                value={equipFilterModal}
                onChange={(e) => setEquipFilterModal(e.target.value)}
                placeholder="Filtrar placa, TAG ou tipo..."
                className="h-8 text-xs mb-1"
              />
              <Select value={formEquipId} onValueChange={setFormEquipId}>
                <SelectTrigger className="h-9 text-xs font-medium">
                  <SelectValue placeholder="Selecione a placa / equipamento" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {equipamentosFiltradosModal.map((eq) => (
                    <SelectItem key={eq.id} value={String(eq.id)} className="text-xs">
                      {eq.placa}
                      {eq.teTag && normalizePlateKey(eq.teTag) !== normalizePlateKey(eq.placa)
                        ? ` (${eq.teTag})`
                        : ''}{' '}
                      — {eq.tipoFamiliaCCO} •{' '}
                      {STATUS_OPERACIONAL_META[eq.statusAtual]?.shortLabel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-xs">Prioridade do Atendimento *</Label>
                <Select
                  value={formPrioridade}
                  onValueChange={(v) => {
                    const p = v as PrioridadeMecanico;
                    setFormPrioridade(p);
                    if (!editingOrdem) {
                      setFormSequencia(String(getNextSequenceForMechanic(formMecanicoNome, p)));
                    }
                  }}
                >
                  <SelectTrigger className="h-9 text-xs font-semibold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="URGENTE" className="text-xs font-bold text-rose-700">
                      🔴 Urgente (Máquina Parada na Frente)
                    </SelectItem>
                    <SelectItem value="ALTA" className="text-xs font-bold text-amber-800">
                      🟠 Alta (Impacto no Atendimento)
                    </SelectItem>
                    <SelectItem value="NORMAL" className="text-xs font-semibold text-blue-700">
                      🔵 Normal (Programada / Pátio)
                    </SelectItem>
                    <SelectItem value="BAIXA" className="text-xs text-slate-600">
                      ⚪ Baixa (Verificação / Apoio)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Sequência de Atendimento (1º, 2º, 3º...) *</Label>
                <Input
                  type="number"
                  min={1}
                  max={99}
                  value={formSequencia}
                  onChange={(e) => setFormSequencia(e.target.value)}
                  className="h-9 text-xs font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-xs">Mecânico de Campo Responsável *</Label>
                <ColaboradorNameSelect
                  colaboradores={colaboradores}
                  value={formMecanicoNome}
                  onValueChange={setFormMecanicoNome}
                  placeholder="Selecionar ou digitar mecânico"
                  allowClear
                  allowCustom
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Quem está Direcionando *</Label>
                <ColaboradorNameSelect
                  colaboradores={colaboradores}
                  value={formDirecionadoPor}
                  onValueChange={setFormDirecionadoPor}
                  placeholder="Gestor / Líder / CCO"
                  allowClear
                  allowCustom
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <Label className="text-xs">Onde está a Máquina</Label>
                <Select
                  value={formLocalTipo}
                  onValueChange={(v) =>
                    setFormLocalTipo(v as 'AREA' | 'BASE' | 'OFICINA_EXTERNA')
                  }
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AREA" className="text-xs">
                      Área / Frente Campo
                    </SelectItem>
                    <SelectItem value="BASE" className="text-xs">
                      Base / Oficina
                    </SelectItem>
                    <SelectItem value="OFICINA_EXTERNA" className="text-xs">
                      Oficina Externa
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">Frente / Ponto Exato</Label>
                <Input
                  value={formLocalDetalhe}
                  onChange={(e) => setFormLocalDetalhe(e.target.value)}
                  placeholder="Ex: Píer 01, Rota AMT, Pátio TPM, Oficina..."
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Defeito / Problema Relatado *</Label>
              <Input
                value={formDefeito}
                onChange={(e) => setFormDefeito(e.target.value)}
                placeholder="Ex: Rompimento de mangueira hidráulica da lança, falha de partida..."
                className="h-9 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">Orientação ao Mecânico (Opcional)</Label>
                <Input
                  value={formOrientacao}
                  onChange={(e) => setFormOrientacao(e.target.value)}
                  placeholder="Ex: Levar kit vedação e óleo HLP 68"
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Nº O.S. (Opcional)</Label>
                <Input
                  value={formOsManut}
                  onChange={(e) => setFormOsManut(e.target.value)}
                  placeholder="Ex: OS-1510"
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {!editingOrdem && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer pt-1">
                <Checkbox
                  checked={formMarcarCorretivaFrota}
                  onCheckedChange={(v) => setFormMarcarCorretivaFrota(Boolean(v))}
                />
                Atualizar status do equipamento para <strong>Em Manutenção Corretiva</strong> na
                Gestão de Frotas imediatamente
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDispatchOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={savingDispatch}>
                {savingDispatch && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                {editingOrdem ? 'Salvar Alterações' : 'Direcionar para Fila do Mecânico'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Registrar Conserto & Direcionamento do Equipamento */}
      <Dialog
        open={Boolean(concluirTarget)}
        onOpenChange={(v) => {
          if (!v) setConcluirTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-xl w-[calc(100%-2rem)] max-h-[90vh] overflow-y-auto p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Conserto Realizado &amp; Direcionamento — {concluirTarget?.placa}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Ao concluir, o status em <strong>Gestão Equipamentos</strong> e eventuais paradas
              abertas no <strong>CCO</strong> são atualizados automaticamente.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConcluirSubmit} className="space-y-3 pt-1">
            <div className="space-y-1">
              <Label className="text-xs">Mecânico Responsável pelo Atendimento</Label>
              <Input
                value={concMecanico}
                onChange={(e) => setConcMecanico(e.target.value)}
                placeholder="Nome do mecânico"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Diagnóstico / Causa Identificada</Label>
              <Input
                value={concDiagnostico}
                onChange={(e) => setConcDiagnostico(e.target.value)}
                placeholder="Ex: Conexão hidráulica do cilindro de elevação trincada"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">O que Consertou / Serviço Executado *</Label>
              <Textarea
                rows={2}
                value={concServico}
                onChange={(e) => setConcServico(e.target.value)}
                placeholder="Descreva o que foi reparado ou realizado no equipamento..."
                className="text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Peças / Materiais Utilizados (Opcional)</Label>
              <Input
                value={concPecas}
                onChange={(e) => setConcPecas(e.target.value)}
                placeholder="Ex: 1x Mangueira R2AT 1/2, 2x Anéis O-ring, 5L Óleo Hidráulico"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Direcionamento para o Equipamento *</Label>
              <Select
                value={concDirecionamento}
                onValueChange={(v) => setConcDirecionamento(v as DirecionamentoEquipamento)}
              >
                <SelectTrigger className="h-9 text-xs font-semibold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    Object.keys(DIRECIONAMENTO_EQUIPAMENTO_META) as DirecionamentoEquipamento[]
                  ).map((k) => (
                    <SelectItem key={k} value={k} className="text-xs">
                      {DIRECIONAMENTO_EQUIPAMENTO_META[k].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground bg-muted/40 rounded-lg px-2.5 py-1.5 border border-border/60">
                ⚡ <strong>Integração automática:</strong> {concDirMeta.descricao}
              </p>
            </div>

            {concIsIndisponivel && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-xs">Previsão de Liberação</Label>
                  <Input
                    type="date"
                    value={concPrevisaoData}
                    onChange={(e) => setConcPrevisaoData(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Nº O.S. Oficina</Label>
                  <Input
                    value={concOsManut}
                    onChange={(e) => setConcOsManut(e.target.value)}
                    placeholder="Ex: OS-1510"
                    className="h-9 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConcluirTarget(null)}
              >
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={savingConclusao}>
                {savingConclusao && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                Concluir Atendimento &amp; Sincronizar
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <LinksMecanicoCampoModal
        open={linksModalOpen}
        onOpenChange={setLinksModalOpen}
        colaboradores={colaboradores}
        ordensAtivas={ordensAtivas}
      />
    </div>
  );
}
