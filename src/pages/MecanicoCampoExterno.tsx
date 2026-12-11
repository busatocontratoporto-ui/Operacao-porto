import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  History,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  Save,
  ShieldAlert,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import busatoGlobo from '@/assets/busato-globo.png';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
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

const DIRECIONAMENTO_LIST: DirecionamentoEquipamento[] = [
  'LIBERADO_OPERACAO',
  'LIBERADO_RESERVA',
  'OPERACAO_COM_RESTRICAO',
  'RECOLHER_OFICINA',
  'AGUARDANDO_PECA',
  'MANUTENCAO_EXTERNA',
  'BLOQUEADO_SINISTRO',
];

function buildDraftFromOrder(o: OrdemMecanicoCampo): OrderRepairDraft {
  return {
    diagnostico: o.diagnostico_mecanico || '',
    servicoExecutado: o.servico_executado || '',
    pecasUtilizadas: o.pecas_utilizadas || '',
    direcionamento: (o.direcionamento_equipamento as DirecionamentoEquipamento) || 'LIBERADO_OPERACAO',
    previsaoData: o.previsao_liberacao_data || '',
    osManutencao: o.os_manutencao || '',
  };
}

export default function MecanicoCampoExterno() {
  const { token } = useParams<{ token: string }>();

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
  const [filtroMecanicoFila, setFiltroMecanicoFila] = useState<string>('TODOS');

  const loadContext = useCallback(async () => {
    if (!token) {
      setValid(false);
      setInvalidReason('Token do Mecânico de Campo ausente.');
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // Caso haja ordens salvas anteriormente no documento fallback / cache local, sincroniza para a tabela oficial
      await ensureFallbackOrdensSyncedToTable();

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { data, error } = await db.rpc('get_external_mecanico_campo_context', {
        p_token: token,
      });

      if (error) {
        // Fallback autenticado caso a migration SQL ainda não tenha sido rodada no Supabase
        try {
          const [{ ordens, usingFallback }, fbLinksRes] = await Promise.all([
            loadOrdensMecanicoCampo(),
            db
              .from('busato_cadastros')
              .select('payload')
              .eq('id', FALLBACK_MECANICO_DOC_ID)
              .maybeSingle(),
          ]);

          const fbLinks: MecanicoCampoExternalLink[] = Array.isArray(fbLinksRes?.data?.payload?.links)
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
                titulo: 'Painel Mobile — Mecânico de Campo',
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

          if (!mecanicoNome && lMeta.mecanico_nome) {
            setMecanicoNome(lMeta.mecanico_nome);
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

      // Complementa com eventuais ordens do fallback/cache local caso o navegador esteja autenticado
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
          if (missingAtivas.length > 0) {
            ativas = [...ativas, ...missingAtivas];
          }

          const today = getTodayIsoSp();
          const codesConcl = new Set(concl.map((o) => o.codigo_os || o.id));
          const missingConcl = extra.ordens.filter(
            (o) =>
              o.status === 'CONCLUIDO' &&
              (o.data_referencia === today || (o.concluido_em || '').slice(0, 10) === today) &&
              !codesConcl.has(o.codigo_os || o.id)
          );
          if (missingConcl.length > 0) {
            concl = [...missingConcl, ...concl];
          }
        }
      } catch {
        // acesso externo anônimo segue apenas com o retorno da RPC
      }

      ativas = sortOrdensFilaAtiva(ativas);
      setOrdensAtivas(ativas);
      setConcluidasHoje(concl);

      if (!mecanicoNome) {
        if (lInfo?.mecanico_nome) {
          setMecanicoNome(lInfo.mecanico_nome);
        } else {
          const uniqueMecs = Array.from(
            new Set(ativas.map((o) => (o.mecanico_nome || '').trim()).filter(Boolean))
          );
          if (uniqueMecs.length === 1) {
            setMecanicoNome(uniqueMecs[0]);
          }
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
      setLoading(false);
    }
  }, [token, mecanicoNome]);

  useEffect(() => {
    loadContext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Atualização Realtime automática quando o gestor altera prioridade, sequência ou cria novo chamado
  useEffect(() => {
    if (!token || !valid) return;
    const channel = supabase
      .channel(`mecanico_ext_realtime_${token.slice(0, 8)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mecanico_campo_ordens' },
        () => {
          loadContext();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'busato_cadastros',
          filter: `id=eq.${FALLBACK_MECANICO_DOC_ID}`,
        },
        () => {
          loadContext();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [token, valid, loadContext]);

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
      [id]: { ...(prev[id] || { diagnostico: '', servicoExecutado: '', pecasUtilizadas: '', direcionamento: 'LIBERADO_OPERACAO', previsaoData: '', osManutencao: '' }), ...patch },
    }));
  };

  const executeAction = async (
    ordem: OrdemMecanicoCampo,
    acao: 'DESLOCAMENTO' | 'CHEGADA' | 'PROGRESSO' | 'CONCLUIR'
  ) => {
    const mec = mecanicoNome.trim() || ordem.mecanico_nome || linkInfo?.mecanico_nome || '';
    if (!mec) {
      toast.error('Informe seu nome no topo da tela antes de registrar o atendimento.');
      return;
    }

    const draft = drafts[ordem.id] || buildDraftFromOrder(ordem);

    if (acao === 'CONCLUIR') {
      if (!draft.servicoExecutado.trim()) {
        toast.error(`Informe o que você consertou / executou no equipamento ${ordem.placa}.`);
        return;
      }
      if (!draft.direcionamento) {
        toast.error(`Selecione o direcionamento para o equipamento ${ordem.placa}.`);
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

      if (usingAuthFallback) {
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
        if (acao === 'CHEGADA') {
          await syncChegadaMecanicoComFrota({ ordem: saved });
        } else if (acao === 'CONCLUIR') {
          await syncConclusaoMecanicoComFrotaECco({ ordem: saved });
        }

        if (acao === 'CONCLUIR') {
          setOrdensAtivas((prev) => prev.filter((x) => x.id !== saved.id));
          setConcluidasHoje((prev) => [saved, ...prev]);
          toast.success(`Atendimento de ${saved.placa} concluído e sincronizado com a Frota!`);
        } else {
          setOrdensAtivas((prev) =>
            sortOrdensFilaAtiva(prev.map((x) => (x.id === saved.id ? saved : x)))
          );
          toast.success(
            acao === 'CHEGADA'
              ? `Chegada no equipamento ${saved.placa} registrada!`
              : acao === 'DESLOCAMENTO'
              ? `Deslocamento para ${saved.placa} iniciado!`
              : 'Progresso salvo!'
          );
        }
        return;
      }

      // RPC SECURITY DEFINER (acesso mobile externo sem login)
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
        // Tenta fallback direto caso a ordem ainda estivesse apenas no documento auxiliar
        try {
          const nowIso = new Date().toISOString();
          let fbOrder: OrdemMecanicoCampo = { ...ordem, mecanico_nome: mec, updated_at: nowIso };
          if (acao === 'DESLOCAMENTO') {
            fbOrder = { ...fbOrder, status: 'EM_DESLOCAMENTO', deslocamento_inicio_em: ordem.deslocamento_inicio_em || nowIso };
          } else if (acao === 'CHEGADA') {
            fbOrder = { ...fbOrder, status: 'NO_EQUIPAMENTO', chegada_equipamento_em: ordem.chegada_equipamento_em || nowIso };
          } else if (acao === 'PROGRESSO') {
            fbOrder = {
              ...fbOrder,
              diagnostico_mecanico: draft.diagnostico.trim(),
              servico_executado: draft.servicoExecutado.trim(),
              pecas_utilizadas: draft.pecasUtilizadas.trim(),
              direcionamento_equipamento: draft.direcionamento,
              previsao_liberacao_data: draft.previsaoData,
              os_manutencao: draft.osManutencao.trim().toUpperCase(),
            };
          } else if (acao === 'CONCLUIR') {
            fbOrder = {
              ...fbOrder,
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

          const savedFb = await saveOrdemMecanicoCampo(fbOrder);
          if (acao === 'CHEGADA') await syncChegadaMecanicoComFrota({ ordem: savedFb });
          if (acao === 'CONCLUIR') await syncConclusaoMecanicoComFrotaECco({ ordem: savedFb });

          if (acao === 'CONCLUIR') {
            setOrdensAtivas((prev) => prev.filter((x) => x.id !== savedFb.id));
            setConcluidasHoje((prev) => [savedFb, ...prev]);
            toast.success(`Atendimento de ${savedFb.placa} concluído e integrado à Frota!`);
          } else {
            setOrdensAtivas((prev) =>
              sortOrdensFilaAtiva(prev.map((x) => (x.id === savedFb.id ? savedFb : x)))
            );
            toast.success('Atendimento atualizado!');
          }
          return;
        } catch {
          toast.error(data?.error || error?.message || 'Não foi possível registrar a ação.');
          return;
        }
      }

      const saved = data.ordem as OrdemMecanicoCampo;
      if (acao === 'CONCLUIR') {
        setOrdensAtivas((prev) => prev.filter((x) => x.id !== saved.id));
        setConcluidasHoje((prev) => [saved, ...prev]);
        toast.success(`Atendimento de ${saved.placa} concluído e integrado à Frota e CCO!`);
      } else {
        setOrdensAtivas((prev) =>
          sortOrdensFilaAtiva(prev.map((x) => (x.id === saved.id ? saved : x)))
        );
        toast.success(
          acao === 'CHEGADA'
            ? `Chegada registrada no equipamento ${saved.placa}!`
            : acao === 'DESLOCAMENTO'
            ? `Deslocamento para ${saved.placa} registrado!`
            : 'Apontamento salvo!'
        );
      }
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

  const proximaOrdem = useMemo(() => ordensVisiveis[0] || null, [ordensVisiveis]);

  if (loading && ordensAtivas.length === 0 && concluidasHoje.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
        <p className="text-sm font-medium text-slate-600">
          Carregando sua fila de atendimento...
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
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-14">
      {/* Topbar Mobile-First */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={busatoGlobo}
              alt="Busato"
              className="w-9 h-9 rounded-xl object-contain bg-slate-100 p-1 border border-slate-200 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {linkInfo?.titulo || 'Mecânico de Campo — Frota Porto'}
                </h1>
                <Badge
                  variant="outline"
                  className="text-[10px] border-blue-200 bg-blue-50 text-blue-700 font-bold"
                >
                  AO VIVO
                </Badge>
              </div>
              <p className="text-[11px] text-slate-500">
                {ordensAtivas.length} demanda(s) na fila • {concluidasHoje.length} concluída(s) hoje
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs shrink-0"
            onClick={loadContext}
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
        {/* Identificação do Mecânico + Filtro Rápido por Mecânico */}
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-2.5">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-blue-600" />
              Mecânico de Campo em Atendimento *
            </label>
            <Input
              value={mecanicoNome}
              onChange={(e) => handleMecanicoChange(e.target.value)}
              placeholder="Digite seu nome"
              className="h-9 text-xs font-semibold bg-slate-50/70"
            />
          </div>

          {mecanicosNaFila.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-100">
              <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">
                Fila por Mecânico:
              </span>
              <button
                type="button"
                onClick={() => setFiltroMecanicoFila('TODOS')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                  filtroMecanicoFila === 'TODOS'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Todos ({ordensAtivas.length})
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
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {m.nome} ({m.qtd})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Destaque da Próxima Máquina na Sequência */}
        {proximaOrdem && (
          <div
            className={`rounded-2xl p-3.5 border flex items-center justify-between gap-3 ${
              proximaOrdem.status === 'NO_EQUIPAMENTO'
                ? 'bg-emerald-600 text-white border-emerald-700'
                : 'bg-slate-900 text-white border-slate-800'
            }`}
          >
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider opacity-85">
                {proximaOrdem.status === 'NO_EQUIPAMENTO'
                  ? '🔧 EM ATENDIMENTO NO EQUIPAMENTO AGORA'
                  : `👉 ATENDER AGORA (${proximaOrdem.sequencia}º DA SEQUÊNCIA)`}
              </p>
              <p className="text-sm sm:text-base font-extrabold truncate mt-0.5">
                {proximaOrdem.placa} — {proximaOrdem.tipo_equipamento}
              </p>
              <p className="text-xs opacity-90 truncate">
                📍 {proximaOrdem.local_tipo}
                {proximaOrdem.local_detalhe ? ` • ${proximaOrdem.local_detalhe}` : ''} —{' '}
                {proximaOrdem.defeito_relatado}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-xl bg-white/15 text-xs font-extrabold shrink-0">
              {PRIORIDADE_MECANICO_META[proximaOrdem.prioridade]?.shortLabel}
            </span>
          </div>
        )}

        {/* Fila Ordenada de Equipamentos */}
        {ordensVisiveis.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <h2 className="text-base font-bold text-slate-900">
              Fila em dia! Nenhuma demanda pendente.
            </h2>
            <p className="text-xs text-slate-500">
              Assim que a Gestão de Frotas direcionar um novo equipamento, ele aparecerá aqui na
              sequência de atendimento.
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

              return (
                <div
                  key={ordem.id}
                  className={`bg-white rounded-2xl border shadow-xs overflow-hidden ${
                    isNoEquip
                      ? 'border-emerald-400 ring-2 ring-emerald-200'
                      : ordem.prioridade === 'URGENTE'
                      ? 'border-rose-300'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Cabeçalho do Chamado com Sequência e Prioridade */}
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2.5 py-1 rounded-xl text-xs font-extrabold ${
                          isNoEquip
                            ? 'bg-emerald-600 text-white'
                            : 'bg-blue-600 text-white'
                        }`}
                      >
                        {ordem.sequencia || idx + 1}º DA FILA
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-xs font-bold">
                        {ordem.placa}
                      </span>
                      {ordem.te_tag &&
                        normalizePlateKey(ordem.te_tag) !== normalizePlateKey(ordem.placa) && (
                          <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-mono text-[11px] font-semibold">
                            {ordem.te_tag}
                          </span>
                        )}
                      <span className="text-xs font-bold text-slate-800">
                        {ordem.tipo_equipamento}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${prioMeta.badgeClass}`}
                      >
                        {prioMeta.shortLabel}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {ordem.codigo_os}
                      </span>
                    </div>
                  </div>

                  {/* Detalhes da Demanda */}
                  <div className="p-4 space-y-3">
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1.5 text-xs">
                      <div className="flex items-center gap-1.5 text-slate-700 font-semibold">
                        <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>
                          Local: <strong>{ordem.local_tipo}</strong>
                          {ordem.local_detalhe ? ` — ${ordem.local_detalhe}` : ''} ({ordem.setor})
                        </span>
                      </div>
                      <div className="text-slate-900">
                        <span className="font-bold text-rose-700">Defeito Relatado: </span>
                        <span className="font-medium">{ordem.defeito_relatado}</span>
                      </div>
                      {ordem.orientacao_gestor && (
                        <div className="text-slate-600">
                          <span className="font-bold">Orientação: </span>
                          {ordem.orientacao_gestor}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-400 pt-0.5">
                        Direcionado por <strong>{ordem.direcionado_por_nome || 'Frota'}</strong> em{' '}
                        {formatIsoDateTimeShortBr(ordem.direcionado_em)}
                      </div>
                    </div>

                    {/* Etapa 1: Botões de Deslocamento e Chegada no Equipamento */}
                    {!isNoEquip ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {!isDesloc ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="h-10 text-xs font-semibold"
                            disabled={isBusy}
                            onClick={() => executeAction(ordem, 'DESLOCAMENTO')}
                          >
                            <Navigation className="w-4 h-4 mr-1.5 text-sky-600" />
                            Iniciar Deslocamento
                          </Button>
                        ) : (
                          <div className="h-10 rounded-xl bg-sky-50 border border-sky-200 px-3 flex items-center gap-2 text-xs font-semibold text-sky-800">
                            <Navigation className="w-4 h-4 text-sky-600 shrink-0" />
                            Em rota desde {formatIsoDateTimeShortBr(ordem.deslocamento_inicio_em)}
                          </div>
                        )}

                        <Button
                          type="button"
                          className="h-10 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                          disabled={isBusy}
                          onClick={() => executeAction(ordem, 'CHEGADA')}
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                          ) : (
                            <MapPin className="w-4 h-4 mr-1.5" />
                          )}
                          Cheguei no Equipamento
                        </Button>
                      </div>
                    ) : (
                      /* Etapa 2: Já está no equipamento -> Formulário O que Consertou + Direcionamento */
                      <div className="space-y-3 pt-1">
                        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-center justify-between text-xs text-emerald-800">
                          <span className="font-bold flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
                            No equipamento desde{' '}
                            {formatIsoDateTimeShortBr(ordem.chegada_equipamento_em)}
                          </span>
                          <span className="font-semibold">
                            <Clock className="w-3.5 h-3.5 inline mr-1" />
                            {formatMinutesHuman(reparoMin)}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold uppercase text-slate-600">
                            Diagnóstico / Causa Encontrada
                          </label>
                          <Input
                            value={draft.diagnostico}
                            onChange={(e) => updateDraft(ordem.id, { diagnostico: e.target.value })}
                            placeholder="O que causou a falha no equipamento?"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold uppercase text-slate-700">
                            🔧 O que você Consertou / Serviço Executado *
                          </label>
                          <Textarea
                            rows={2}
                            value={draft.servicoExecutado}
                            onChange={(e) =>
                              updateDraft(ordem.id, { servicoExecutado: e.target.value })
                            }
                            placeholder="Descreva o conserto ou intervenção realizada..."
                            className="text-xs"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold uppercase text-slate-600">
                            Peças / Materiais Aplicados (Opcional)
                          </label>
                          <Input
                            value={draft.pecasUtilizadas}
                            onChange={(e) =>
                              updateDraft(ordem.id, { pecasUtilizadas: e.target.value })
                            }
                            placeholder="Ex: Mangueira 1/2, filtro, retentor, óleo..."
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold uppercase text-slate-700">
                            🧭 Qual o Direcionamento para este Equipamento? *
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {DIRECIONAMENTO_LIST.map((dirKey) => {
                              const dMeta = DIRECIONAMENTO_EQUIPAMENTO_META[dirKey];
                              const active = draft.direcionamento === dirKey;
                              return (
                                <button
                                  key={dirKey}
                                  type="button"
                                  onClick={() =>
                                    updateDraft(ordem.id, { direcionamento: dirKey })
                                  }
                                  className={`text-left px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                                    active
                                      ? `ring-2 ring-offset-1 ${dMeta.badgeClass}`
                                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {dMeta.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {needsPrevisao && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold uppercase text-slate-500">
                                Previsão de Liberação
                              </label>
                              <Input
                                type="date"
                                value={draft.previsaoData}
                                onChange={(e) =>
                                  updateDraft(ordem.id, { previsaoData: e.target.value })
                                }
                                className="h-9 text-xs"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold uppercase text-slate-500">
                                Nº O.S. Oficina (Opcional)
                              </label>
                              <Input
                                value={draft.osManutencao}
                                onChange={(e) =>
                                  updateDraft(ordem.id, { osManutencao: e.target.value })
                                }
                                placeholder="Ex: OS-1510"
                                className="h-9 text-xs"
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-10 text-xs"
                            disabled={isBusy}
                            onClick={() => executeAction(ordem, 'PROGRESSO')}
                          >
                            <Save className="w-3.5 h-3.5 mr-1.5" />
                            Salvar Parcial
                          </Button>

                          <Button
                            type="button"
                            size="sm"
                            className="h-10 text-xs font-bold flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                            disabled={isBusy}
                            onClick={() => executeAction(ordem, 'CONCLUIR')}
                          >
                            {isBusy ? (
                              <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                            ) : (
                              <Wrench className="w-4 h-4 mr-1.5" />
                            )}
                            Concluir Atendimento &amp; Direcionar Máquina
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Atendimentos Concluídos no Dia */}
        {concluidasHoje.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-blue-600" />
              Atendimentos Concluídos Hoje ({concluidasHoje.length})
            </h3>
            <div className="divide-y divide-slate-100">
              {concluidasHoje.map((c) => {
                const dMeta = c.direcionamento_equipamento
                  ? DIRECIONAMENTO_EQUIPAMENTO_META[c.direcionamento_equipamento]
                  : null;
                return (
                  <div key={c.id} className="py-2.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">{c.placa}</span>
                        <span className="text-slate-500">{c.tipo_equipamento}</span>
                        {dMeta && (
                          <span
                            className={`px-2 py-0.2 rounded-full text-[10px] font-bold border ${dMeta.badgeClass}`}
                          >
                            {dMeta.shortLabel}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        Concluído às {formatIsoDateTimeShortBr(c.concluido_em).slice(-5)}
                      </span>
                    </div>
                    <p className="text-slate-600">
                      <strong>Conserto:</strong> {c.servico_executado}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
