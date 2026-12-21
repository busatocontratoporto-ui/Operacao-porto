import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileSpreadsheet,
  FileText,
  Calculator,
  ArrowLeftRight,
  Gauge,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Upload,
  Download,
  CalendarRange,
  Loader2,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { usePermissions } from '@/hooks/usePermissions';
import { type ColaboradorOption } from '@/components/colaboradores/ColaboradorSearchSelect';
import {
  getCurrentPortoCycle,
  getCycleByKey,
  shiftCycleKey,
  listCycleOptions,
  loadCycleData,
  saveCycleData,
  buildEffectiveCatalog,
  computeBdLancamento,
  computeDfTable,
  computeValeComparison,
  computeMemoriaCalculo,
  parseMedicaoExcelBuffer,
  type MedicaoPortoCyclePayload,
  type BdLancamentoInput,
  type DfCycleParams,
  type QqpCycleOverride,
  type MemoriaItemComplementar,
  type MobSemApontamentoMode,
  type CcoReconciliationRef,
  type CcoLinhaSummaryRef,
} from '@/lib/medicao-porto-service';
import {
  exportMedicaoPortoExcelExecutive,
  exportMedicaoPortoPdfExecutive,
  exportMobValeAuditExcel,
  type MedicaoExportMode,
} from '@/lib/medicao-porto-reports';
import { LancamentosTab } from '@/components/medicao-porto/LancamentosTab';
import { DfTab } from '@/components/medicao-porto/DfTab';
import { BdValeTab } from '@/components/medicao-porto/BdValeTab';
import { MemoriaCalculoTab } from '@/components/medicao-porto/MemoriaCalculoTab';
import { loadGestaoEquipamentos } from '@/lib/equipamentos-service';
import {
  fetchRegistros,
  fetchCcoDfMensalCiclo,
  resolveLinhaAtendimentoForRecord,
} from '@/lib/busato-service';

const SUB_TABS = [
  {
    id: 'lancamentos',
    path: '/medicao-porto/lancamentos',
    label: 'Lançamentos (BD)',
    icon: FileSpreadsheet,
  },
  {
    id: 'df',
    path: '/medicao-porto/df',
    label: 'DF (Aderência)',
    icon: Gauge,
  },
  {
    id: 'bd-vale',
    path: '/medicao-porto/bd-vale',
    label: 'BD Vale (BD Real)',
    icon: ArrowLeftRight,
  },
  {
    id: 'memoria',
    path: '/medicao-porto/memoria',
    label: 'Memória de Cálculo',
    icon: Calculator,
  },
] as const;

type SubTabId = (typeof SUB_TABS)[number]['id'];

export default function MedicaoPorto() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { canCreate, canEdit, canDelete } = usePermissions();

  const fullWorkbookInputRef = useRef<HTMLInputElement>(null);

  const [cycleKey, setCycleKey] = useState<string>(() => getCurrentPortoCycle().key);
  const cycle = useMemo(() => getCycleByKey(cycleKey), [cycleKey]);
  const cycleOptions = useMemo(() => listCycleOptions(cycleKey), [cycleKey]);

  const [payload, setPayload] = useState<MedicaoPortoCyclePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  const [colaboradores, setColaboradores] = useState<ColaboradorOption[]>([]);
  const [registeredPlates, setRegisteredPlates] = useState<string[]>([]);
  const [plateOperatorMap, setPlateOperatorMap] = useState<Record<string, string>>({});
  const [ccoRecords, setCcoRecords] = useState<CcoReconciliationRef[]>([]);
  const [ccoByQqp, setCcoByQqp] = useState<Record<string, CcoLinhaSummaryRef>>({});

  const activeTab: SubTabId = useMemo(() => {
    const found = SUB_TABS.find((t) => t.id === tab);
    return found ? found.id : 'lancamentos';
  }, [tab]);

  // Carrega colaboradores e placas cadastradas no sistema para vincular aos lançamentos
  useEffect(() => {
    let mounted = true;
    async function loadSystemLookups() {
      try {
        const [{ data: funcs }, { data: ccoCad }, frotaGestao] = await Promise.all([
          supabase
            .from('funcionarios')
            .select('id, nome, cargo, turno, letra, cpf, frente_atendimento')
            .order('nome'),
          (
            supabase as unknown as {
              from: (t: string) => {
                select: (c: string) => {
                  eq: (k: string, v: string) => {
                    maybeSingle: () => Promise<{
                      data: { payload?: { equipamentos?: { placa?: string }[] } } | null;
                    }>;
                  };
                };
              };
            }
          )
            .from('busato_cadastros')
            .select('payload')
            .eq('id', 'default')
            .maybeSingle(),
          loadGestaoEquipamentos(),
        ]);

        if (!mounted) return;
        if (funcs) {
          setColaboradores(funcs as ColaboradorOption[]);
        }
        const platesSet = new Set<string>();
        const eqs = ccoCad?.payload?.equipamentos;
        if (Array.isArray(eqs)) {
          eqs.forEach((e) => {
            const p = String(e.placa || '').trim().toUpperCase();
            if (p && p !== 'A DEFINIR') platesSet.add(p);
          });
        }
        const opMap: Record<string, string> = {};
        if (frotaGestao?.equipamentos) {
          frotaGestao.equipamentos.forEach((e) => {
            if (e.placa) {
              const p = e.placa.trim().toUpperCase();
              platesSet.add(p);
              if (e.operadorAtualNome) opMap[p] = e.operadorAtualNome;
            }
            if (e.teTag) {
              const t = e.teTag.trim().toUpperCase();
              platesSet.add(t);
              if (e.operadorAtualNome) opMap[t] = e.operadorAtualNome;
            }
          });
        }
        setRegisteredPlates(Array.from(platesSet).sort());
        setPlateOperatorMap(opMap);
      } catch {
        // silencioso se offline
      }
    }
    loadSystemLookups();
    return () => {
      mounted = false;
    };
  }, []);

  // Carrega dados do ciclo 21..20 selecionado + espelho do CCO Operacional do ciclo p/ conciliação automática com MOB Vale
  useEffect(() => {
    let active = true;
    setLoading(true);
    loadCycleData(cycleKey)
      .then((data) => {
        if (active) {
          setPayload(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    Promise.all([
      fetchRegistros({
        dataInicio: cycle.startIso,
        dataFim: cycle.endIso,
        limit: '5000',
      }).catch(() => ({ total: 0, registros: [] })),
      fetchCcoDfMensalCiclo(cycleKey).catch(() => null),
    ]).then(([regRes, ccoDf]) => {
      if (!active) return;
      const validRegs = (regRes.registros || []).filter((r) => r.statusCodigo !== 'CANCELADA');
      const mappedRegs: CcoReconciliationRef[] = validRegs.map((r) => {
        const resolved = resolveLinhaAtendimentoForRecord(r);
        const minProg = Math.round((r.horasProgramadas || 10.5) * 60);
        const minPerd = Math.min(minProg, Math.max(0, Number(r.minutosCorretiva) || 0));
        const minAtend = Math.max(0, minProg - minPerd);
        const placaEfetiva =
          r.placaReserva && String(r.placaReserva).trim() !== ''
            ? String(r.placaReserva).trim().toUpperCase()
            : String(r.placaPrincipal || 'S/PLACA').trim().toUpperCase();
        const isNoite = String(r.horarioProgramadoApresentacao || '07:00') >= '18:00';

        let resumo = 'Operando normal';
        if (r.statusApresentacao === 'NAO_APRESENTOU') {
          resumo = r.motivoAtrasoApresentacao || 'Não se apresentou';
        } else if ((r.corretivas || []).length > 0) {
          resumo = r.corretivas.map((c) => `${c.motivo} (${c.duracaoMin}m)`).join('; ');
        } else if (r.statusApresentacao === 'ATRASADO') {
          resumo = `Atraso +${r.atrasoMinutos || 0}m`;
        }

        return {
          id: r.id,
          data: r.data,
          ordemServico: r.ordemServico || '',
          tagContrato: resolved.tagContrato || '',
          linhaNome: resolved.linhaNome,
          placaAtendendo: placaEfetiva,
          placaTitular: r.placaPrincipal || '',
          placaReserva: r.placaReserva,
          operador: r.operador || '',
          frenteServico: r.frenteServico || '',
          horarioInicio: r.horarioProgramadoApresentacao || (isNoite ? '19:00' : '07:00'),
          isNoite,
          horasProgramadasMin: minProg,
          perdaMin: minPerd,
          horasAtendidasMin: minAtend,
          statusApresentacao: r.statusApresentacao,
          resumoOcorrencia: resumo,
        };
      });

      const summaryMap: Record<string, CcoLinhaSummaryRef> = {};
      if (ccoDf?.rows) {
        for (const row of ccoDf.rows) {
          const key = row.tipoQqp.trim().toUpperCase();
          summaryMap[key] = {
            tipoQqp: row.tipoQqp,
            turnosCount: row.turnosApontadosCco,
            perdasCcoMin: row.jaPerdiCcoMin,
            aderenciaCcoRatio: row.aderenciaCcoRatio,
            placasResumo: (row.placasRodaramCco || []).map((p) => p.placa).slice(0, 3).join(', '),
          };
        }
      }

      setCcoRecords(mappedRegs);
      setCcoByQqp(summaryMap);
    });

    return () => {
      active = false;
    };
  }, [cycleKey, cycle.startIso, cycle.endIso]);

  const persistUpdate = useCallback(
    async (updater: (prev: MedicaoPortoCyclePayload) => MedicaoPortoCyclePayload) => {
      setPayload((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        setSaving(true);
        saveCycleData(next).finally(() => setSaving(false));
        return next;
      });
    },
    []
  );

  // Cálculos reativos encadeados: BD -> DF -> BD Vale -> Memória de Cálculo
  const computedLancamentos = useMemo(
    () => (payload?.lancamentos || []).map(computeBdLancamento),
    [payload?.lancamentos]
  );

  const effectiveCatalog = useMemo(() => {
    const extraNames = computedLancamentos.map((l) => l.tipoQqp);
    return buildEffectiveCatalog(payload?.qqpOverrides || {}, extraNames);
  }, [payload?.qqpOverrides, computedLancamentos]);

  const dfResult = useMemo(
    () =>
      computeDfTable(
        cycle,
        effectiveCatalog,
        computedLancamentos,
        payload?.dfParams || {
          horasTurnoMin: 630,
          preventivaMfeMin: 240,
          preventivaTpmMin: 240,
          fonteAderenciaMemoria: 'BUSATO',
          modoSemApontamentoVale: 'OFICIAL_AG',
        }
      ),
    [cycle, effectiveCatalog, computedLancamentos, payload?.dfParams]
  );

  const modoSemApontamentoVale: MobSemApontamentoMode =
    payload?.dfParams?.modoSemApontamentoVale || 'OFICIAL_AG';

  const valeResult = useMemo(
    () =>
      computeValeComparison(
        effectiveCatalog,
        computedLancamentos,
        payload?.bdVale || [],
        dfResult.rows,
        {
          cycle,
          modoSemApontamento: modoSemApontamentoVale,
          ccoRecords,
          ccoByQqp,
        }
      ),
    [
      effectiveCatalog,
      computedLancamentos,
      payload?.bdVale,
      dfResult.rows,
      cycle,
      modoSemApontamentoVale,
      ccoRecords,
      ccoByQqp,
    ]
  );

  const memoria = useMemo(
    () =>
      computeMemoriaCalculo(
        effectiveCatalog,
        dfResult.rows,
        valeResult.valeAderenciaMap,
        payload?.qqpOverrides || {},
        payload?.dfParams || {
          horasTurnoMin: 630,
          preventivaMfeMin: 240,
          preventivaTpmMin: 240,
          fonteAderenciaMemoria: 'BUSATO',
        },
        payload?.itensComplementares || []
      ),
    [
      effectiveCatalog,
      dfResult.rows,
      valeResult.valeAderenciaMap,
      payload?.qqpOverrides,
      payload?.dfParams,
      payload?.itensComplementares,
    ]
  );

  // Handlers de Lançamentos (BD)
  const handleUpsertLancamento = (
    row: BdLancamentoInput,
    opts?: { silent?: boolean; append?: boolean }
  ) => {
    persistUpdate((prev) => {
      const idx = prev.lancamentos.findIndex((x) => x.id === row.id);
      const nextList = [...prev.lancamentos];
      if (idx >= 0) nextList[idx] = row;
      else if (opts?.append) nextList.push(row);
      else nextList.unshift(row);
      return { ...prev, lancamentos: nextList };
    });
    if (!opts?.silent) {
      toast.success('Lançamento salvo na aba BD.');
    }
  };

  const handleBulkUpsertLancamentos = (rows: BdLancamentoInput[]) => {
    if (rows.length === 0) return;
    persistUpdate((prev) => {
      const nextList = [...prev.lancamentos];
      const indexMap = new Map<string, number>();
      nextList.forEach((item, idx) => indexMap.set(item.id, idx));

      for (const r of rows) {
        const existingIdx = indexMap.get(r.id);
        if (existingIdx !== undefined) {
          nextList[existingIdx] = r;
        } else {
          indexMap.set(r.id, nextList.length);
          nextList.push(r);
        }
      }
      return { ...prev, lancamentos: nextList };
    });
  };

  const handleGenerateDayBatch = (dateIso: string) => {
    if (!payload) return;
    const existingKeys = new Set(
      payload.lancamentos
        .filter((l) => l.data === dateIso)
        .map((l) => `${l.tipoQqp}|${l.horaInicial}`)
    );

    const lastPlateByQqp = new Map<string, string>();
    for (const l of payload.lancamentos) {
      if (l.tipoQqp && l.placaTag && !lastPlateByQqp.has(l.tipoQqp)) {
        lastPlateByQqp.set(l.tipoQqp, l.placaTag);
      }
    }

    const generated: BdLancamentoInput[] = [];
    for (const item of effectiveCatalog.slice(0, 34)) {
      const keyDia = `${item.tipoQqp}|07:00`;
      if (!existingKeys.has(keyDia)) {
        generated.push({
          id: `bd-${dateIso}-d-${item.ordem}-${Math.random().toString(36).slice(2, 6)}`,
          os: '',
          pde: '',
          tipoQqp: item.tipoQqp,
          placaTag: lastPlateByQqp.get(item.tipoQqp) || '',
          matricula: '',
          data: dateIso,
          horaInicial: '07:00',
          horaFinal: '17:30',
          empresa: 'VALE',
        });
      }
      if (item.turno === '24h' || item.regimeDf === '24h') {
        const keyNoite = `${item.tipoQqp}|19:00`;
        if (!existingKeys.has(keyNoite)) {
          generated.push({
            id: `bd-${dateIso}-n-${item.ordem}-${Math.random().toString(36).slice(2, 6)}`,
            os: '',
            pde: '',
            tipoQqp: item.tipoQqp,
            placaTag: lastPlateByQqp.get(item.tipoQqp) || '',
            matricula: '',
            data: dateIso,
            horaInicial: '19:00',
            horaFinal: '05:30',
            empresa: 'VALE',
          });
        }
      }
    }

    if (generated.length === 0) {
      toast.info('Todas as linhas padrão desta data já foram geradas.');
      return;
    }

    persistUpdate((prev) => ({
      ...prev,
      lancamentos: [...generated, ...prev.lancamentos],
    }));
    toast.success(`${generated.length} linhas de atendimento geradas para o dia.`);
  };

  const handleDeleteLancamento = (id: string) => {
    persistUpdate((prev) => ({
      ...prev,
      lancamentos: prev.lancamentos.filter((l) => l.id !== id),
    }));
    toast.success('Linha removida.');
  };

  const handleClearLancamentos = () => {
    if (!window.confirm(`Deseja limpar todos os lançamentos (BD) do ciclo ${cycle.fullLabel}?`)) {
      return;
    }
    persistUpdate((prev) => ({ ...prev, lancamentos: [] }));
    toast.success('Lançamentos do ciclo limpos.');
  };

  // Handlers Importação Excel
  const handleImportExcel = async (file: File, mode: 'FULL' | 'ONLY_BD' | 'ONLY_VALE') => {
    const toastId = toast.loading('Processando planilha Excel...');
    try {
      const buf = await file.arrayBuffer();
      const res = parseMedicaoExcelBuffer(buf, cycle, mode);

      const totalImported =
        res.importedBdCount + res.importedValeCount + res.importedMemoriaOverrides;
      if (totalImported === 0) {
        toast.warning(
          mode === 'ONLY_VALE'
            ? 'Nenhum registro do relatório BD Vale foi encontrado nesta planilha (esta planilha contém lançamentos BD Busato — use "Importar Planilha Modelo" ou "Importar Excel BD").'
            : 'Nenhuma linha compatível encontrada na planilha selecionada. Verifique as abas BD / BD REAL / Memorial de Cálculo.',
          { id: toastId, duration: 7000 }
        );
        return;
      }

      const buildSummaryMsg = (cycleLabel?: string) => {
        const prefix = cycleLabel ? `Planilha importada em ${cycleLabel}: ` : 'Importação concluída: ';
        if (mode === 'ONLY_BD') {
          return `${prefix}${res.importedBdCount} lançamentos importados na aba BD!`;
        }
        if (mode === 'ONLY_VALE') {
          return `${prefix}${res.importedValeCount} registros da Vale importados em BD Vale!`;
        }
        const parts: string[] = [];
        if (res.importedBdCount > 0) parts.push(`${res.importedBdCount} lançamentos BD`);
        if (res.importedValeCount > 0) parts.push(`${res.importedValeCount} registros BD Vale`);
        if (res.importedMemoriaOverrides > 0) {
          parts.push(`${res.importedMemoriaOverrides} equipamentos na Memória`);
        }
        return `${prefix}${parts.join(' • ')}!`;
      };

      const mergeQqpOverrides = (
        base: MedicaoPortoCyclePayload['qqpOverrides'],
        incoming: MedicaoPortoCyclePayload['qqpOverrides']
      ) => {
        const next = { ...base };
        for (const [k, v] of Object.entries(incoming)) {
          next[k] = { ...(next[k] || {}), ...v };
        }
        return next;
      };

      if (res.detectedCycleKey && res.detectedCycleKey !== cycleKey) {
        const targetCycleObj = getCycleByKey(res.detectedCycleKey);
        const targetExisting = await loadCycleData(res.detectedCycleKey);
        const merged: MedicaoPortoCyclePayload = {
          ...targetExisting,
          cycleKey: res.detectedCycleKey,
          lancamentos:
            mode !== 'ONLY_VALE' && res.lancamentos.length > 0
              ? res.lancamentos
              : targetExisting.lancamentos,
          bdVale:
            mode !== 'ONLY_BD' && res.bdVale.length > 0 ? res.bdVale : targetExisting.bdVale,
          qqpOverrides:
            mode === 'FULL'
              ? mergeQqpOverrides(targetExisting.qqpOverrides, res.qqpOverrides)
              : targetExisting.qqpOverrides,
          itensComplementares:
            mode === 'FULL' && res.itensComplementares.length > 0
              ? res.itensComplementares
              : targetExisting.itensComplementares,
        };
        await saveCycleData(merged);
        setCycleKey(res.detectedCycleKey);
        setPayload(merged);
        toast.success(buildSummaryMsg(targetCycleObj.label), { id: toastId });
        return;
      }

      persistUpdate((prev) => ({
        ...prev,
        lancamentos:
          mode === 'ONLY_VALE'
            ? prev.lancamentos
            : res.lancamentos.length > 0
            ? res.lancamentos
            : prev.lancamentos,
        bdVale:
          mode === 'ONLY_BD'
            ? prev.bdVale
            : res.bdVale.length > 0
            ? res.bdVale
            : prev.bdVale,
        qqpOverrides:
          mode === 'FULL'
            ? mergeQqpOverrides(prev.qqpOverrides, res.qqpOverrides)
            : prev.qqpOverrides,
        itensComplementares:
          mode === 'FULL' && res.itensComplementares.length > 0
            ? res.itensComplementares
            : prev.itensComplementares,
      }));

      toast.success(buildSummaryMsg(), { id: toastId });
    } catch (err) {
      console.error(err);
      toast.error('Falha ao ler o arquivo Excel. Verifique o formato da planilha.', {
        id: toastId,
      });
    }
  };

  // Handlers DF & Memória
  const handleUpdateDfParams = (patch: Partial<DfCycleParams>) => {
    persistUpdate((prev) => ({
      ...prev,
      dfParams: { ...prev.dfParams, ...patch },
    }));
  };

  const handleUpdateRegimeDf = (tipoQqp: string, regimeDf: '12h' | '24h') => {
    persistUpdate((prev) => ({
      ...prev,
      qqpOverrides: {
        ...prev.qqpOverrides,
        [tipoQqp]: { ...(prev.qqpOverrides[tipoQqp] || {}), regimeDf },
      },
    }));
  };

  const handleSaveEquipmentOverride = (tipoQqp: string, override: QqpCycleOverride) => {
    persistUpdate((prev) => ({
      ...prev,
      qqpOverrides: {
        ...prev.qqpOverrides,
        [tipoQqp]: { ...(prev.qqpOverrides[tipoQqp] || {}), ...override },
      },
    }));
    toast.success('Parâmetros da linha atualizados na Memória de Cálculo.');
  };

  const handleApplyValeAderencia = () => {
    persistUpdate((prev) => {
      const nextOv = { ...prev.qqpOverrides };
      for (const [qqp, ratio] of Object.entries(valeResult.valeAderenciaMap)) {
        nextOv[qqp] = { ...(nextOv[qqp] || {}), aderenciaValeManualRatio: ratio };
      }
      return { ...prev, qqpOverrides: nextOv };
    });
    toast.success('Aderência calculada do BD Vale sincronizada na coluna VALE % da Memória!');
  };

  const handleUpsertComplementar = (item: MemoriaItemComplementar) => {
    persistUpdate((prev) => {
      const idx = prev.itensComplementares.findIndex((c) => c.id === item.id);
      const next = [...prev.itensComplementares];
      if (idx >= 0) next[idx] = item;
      else next.push(item);
      return { ...prev, itensComplementares: next };
    });
    toast.success('Item complementar atualizado.');
  };

  const handleDeleteComplementar = (id: string) => {
    persistUpdate((prev) => ({
      ...prev,
      itensComplementares: prev.itensComplementares.filter((c) => c.id !== id),
    }));
    toast.success('Item removido.');
  };

  const canWrite = canCreate('medicao_porto') || canEdit('medicao_porto');
  const [exportingReport, setExportingReport] = useState(false);

  const handleExportExcelReport = (mode: MedicaoExportMode) => {
    try {
      exportMedicaoPortoExcelExecutive(
        cycle,
        computedLancamentos,
        dfResult,
        valeResult,
        payload?.bdVale || [],
        memoria,
        mode
      );
      toast.success(
        mode === 'COMPLETO'
          ? `Pasta Executiva de Fechamento (${cycle.monthLabel}) gerada com sucesso!`
          : `Planilha Operacional Habitual (${cycle.monthLabel}) gerada sem valores R$!`
      );
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao gerar planilha de fechamento.');
    }
  };

  const handleExportPdfReport = async (mode: MedicaoExportMode) => {
    setExportingReport(true);
    const toastId = toast.loading(
      mode === 'COMPLETO'
        ? 'Gerando Relatório Executivo em PDF (A4 Paisagem)...'
        : 'Gerando Boletim Operacional Habitual em PDF...'
    );
    try {
      await exportMedicaoPortoPdfExecutive(
        cycle,
        computedLancamentos,
        dfResult,
        memoria,
        mode
      );
      toast.success(
        mode === 'COMPLETO'
          ? `Relatório Executivo PDF (${cycle.monthLabel}) baixado com sucesso!`
          : `Boletim Operacional PDF (${cycle.monthLabel}) baixado com sucesso!`,
        { id: toastId }
      );
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao gerar PDF de fechamento.', { id: toastId });
    } finally {
      setExportingReport(false);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-background -m-4 md:-m-6">
      <input
        ref={fullWorkbookInputRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportExcel(f, 'FULL');
          e.target.value = '';
        }}
      />

      {/* Cabeçalho Fixo Medição Porto + Seletor de Ciclo Fixo 21..20 */}
      <div className="border-b border-border bg-card/90 backdrop-blur-sm sticky top-0 z-20">
        <div className="px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                <Calculator className="w-4 h-4 text-primary" />
              </div>
              <h1 className="text-xl font-bold text-foreground tracking-tight">Medição Porto</h1>
              <Badge
                variant="outline"
                className="text-[10px] px-2 py-0.5 text-primary border-primary/30 bg-primary/5"
              >
                CICLO FIXO 21 A 20
              </Badge>
              {saving ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Salvando...
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600">
                  <CheckCircle2 className="w-3 h-3" />
                  Sincronizado
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 ml-10">
              Fechamento contratual unificado: Lançamentos Diários (BD), Aderência (DF), Conciliação BD Vale e Memória de Cálculo
            </p>
          </div>

          {/* Seletor de Ciclo Fixo 21/M-1 a 20/M + Ações Globais */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 bg-muted/50 border border-border rounded-lg p-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                title="Ciclo anterior (21 a 20)"
                onClick={() => setCycleKey((k) => shiftCycleKey(k, -1))}
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>

              <Select value={cycleKey} onValueChange={setCycleKey}>
                <SelectTrigger className="h-7 border-0 bg-transparent shadow-none text-xs font-semibold min-w-[245px] focus:ring-0">
                  <div className="flex items-center gap-1.5">
                    <CalendarRange className="w-3.5 h-3.5 text-primary shrink-0" />
                    <SelectValue />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  {cycleOptions.map((c) => (
                    <SelectItem key={c.key} value={c.key} className="text-xs">
                      {c.fullLabel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                title="Próximo ciclo (21 a 20)"
                onClick={() => setCycleKey((k) => shiftCycleKey(k, 1))}
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>

            {canWrite && (
              <Button
                variant="outline"
                size="sm"
                className="h-9 text-xs gap-1.5"
                onClick={() => fullWorkbookInputRef.current?.click()}
              >
                <Upload className="w-3.5 h-3.5" />
                Importar Planilha Modelo (.xlsx)
              </Button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  disabled={exportingReport}
                  className="h-9 text-xs gap-1.5 shadow-sm"
                >
                  {exportingReport ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  Exportar Fechamento
                  <ChevronDown className="w-3.5 h-3.5 opacity-80" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72 p-1.5">
                <DropdownMenuLabel className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-2 py-1.5">
                  Fechamento Executivo (Com Valores R$)
                </DropdownMenuLabel>
                <DropdownMenuItem
                  className="cursor-pointer gap-2.5 py-2"
                  onClick={() => handleExportExcelReport('COMPLETO')}
                >
                  <div className="w-7 h-7 rounded-md bg-emerald-500/10 text-emerald-700 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-semibold text-foreground">
                      Pasta Executiva Multi-Abas (.xlsx)
                    </span>
                    <span className="text-[10px] text-muted-foreground leading-tight">
                      Resumo Executivo, Memorial R$, DF, BD e Vale
                    </span>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer gap-2.5 py-2"
                  onClick={() => handleExportPdfReport('COMPLETO')}
                >
                  <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-semibold text-foreground">
                      Relatório Executivo de Fechamento (.pdf)
                    </span>
                    <span className="text-[10px] text-muted-foreground leading-tight">
                      A4 Paisagem com Placar R$, Grupos e 34 Linhas
                    </span>
                  </div>
                </DropdownMenuItem>

                <DropdownMenuSeparator className="my-1" />

                <DropdownMenuLabel className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-2 py-1.5 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                  Boletim Operacional Habitual (Sem R$)
                </DropdownMenuLabel>
                <DropdownMenuItem
                  className="cursor-pointer gap-2.5 py-2"
                  onClick={() => handleExportExcelReport('OPERACIONAL')}
                >
                  <div className="w-7 h-7 rounded-md bg-teal-500/10 text-teal-700 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-semibold text-foreground">
                      Planilha Habitual Operacional (.xlsx)
                    </span>
                    <span className="text-[10px] text-muted-foreground leading-tight">
                      Aderência, Horas, Horímetro e BD (oculta preços)
                    </span>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer gap-2.5 py-2"
                  onClick={() => handleExportPdfReport('OPERACIONAL')}
                >
                  <div className="w-7 h-7 rounded-md bg-sky-500/10 text-sky-700 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-semibold text-foreground">
                      Boletim Operacional em PDF (.pdf)
                    </span>
                    <span className="text-[10px] text-muted-foreground leading-tight">
                      Pronto p/ compartilhar c/ operação e fiscalização
                    </span>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Barra das 4 Subabas */}
        <div className="px-6 flex gap-0 overflow-x-auto border-t border-border/50">
          {SUB_TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => navigate(t.path)}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-all ${
                  isActive
                    ? 'border-primary text-primary bg-primary/5'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
                {t.id === 'lancamentos' && computedLancamentos.length > 0 && (
                  <span className="text-[10px] font-mono bg-muted px-1.5 py-0.2 rounded-full">
                    {computedLancamentos.length}
                  </span>
                )}
                {t.id === 'bd-vale' && (payload?.bdVale.length || 0) > 0 && (
                  <span className="text-[10px] font-mono bg-emerald-500/15 text-emerald-700 px-1.5 py-0.2 rounded-full">
                    {payload?.bdVale.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Conteúdo da Subaba Ativa */}
      <div className="flex-1 p-4 md:p-6 overflow-auto">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <span className="text-xs">Carregando ciclo {cycle.fullLabel}...</span>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={`${cycleKey}-${activeTab}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.14 }}
            >
              {activeTab === 'lancamentos' && (
                <LancamentosTab
                  cycle={cycle}
                  catalog={effectiveCatalog}
                  lancamentos={computedLancamentos}
                  colaboradores={colaboradores}
                  registeredPlates={registeredPlates}
                  plateOperatorMap={plateOperatorMap}
                  canCreate={canWrite}
                  canEdit={canWrite}
                  canDelete={canDelete('medicao_porto') || canWrite}
                  onUpsertLancamento={handleUpsertLancamento}
                  onBulkUpsertLancamentos={handleBulkUpsertLancamentos}
                  onGenerateDayBatch={handleGenerateDayBatch}
                  onDeleteLancamento={handleDeleteLancamento}
                  onClearLancamentos={handleClearLancamentos}
                  onImportBdFile={(f) => handleImportExcel(f, 'ONLY_BD')}
                />
              )}

              {activeTab === 'df' && payload && (
                <DfTab
                  cycle={cycle}
                  dfResult={dfResult}
                  dfParams={payload.dfParams}
                  canEdit={canWrite}
                  onUpdateParams={handleUpdateDfParams}
                  onUpdateRegimeDf={handleUpdateRegimeDf}
                />
              )}

              {activeTab === 'bd-vale' && payload && (
                <BdValeTab
                  cycle={cycle}
                  bdVale={payload.bdVale}
                  valeResult={valeResult}
                  modoSemApontamento={modoSemApontamentoVale}
                  canEdit={canWrite}
                  onChangeModoSemApontamento={(modo) =>
                    handleUpdateDfParams({ modoSemApontamentoVale: modo })
                  }
                  onImportValeFile={(f) => handleImportExcel(f, 'ONLY_VALE')}
                  onExportMobAuditExcel={() => {
                    exportMobValeAuditExcel(cycle, valeResult);
                    toast.success(`Auditoria MOB da Vale (${cycle.label}) exportada em Excel!`);
                  }}
                  onApplyValeAderenciaToMemoria={handleApplyValeAderencia}
                  onClearVale={() => {
                    if (window.confirm('Limpar os registros importados do BD Vale neste ciclo?')) {
                      persistUpdate((prev) => ({ ...prev, bdVale: [] }));
                      toast.success('BD Vale limpo.');
                    }
                  }}
                />
              )}

              {activeTab === 'memoria' && payload && (
                <MemoriaCalculoTab
                  cycle={cycle}
                  memoria={memoria}
                  dfParams={payload.dfParams}
                  canEdit={canWrite}
                  onChangeFonteAderencia={(fonte) =>
                    handleUpdateDfParams({ fonteAderenciaMemoria: fonte })
                  }
                  onSaveEquipmentOverride={handleSaveEquipmentOverride}
                  onUpsertComplementar={handleUpsertComplementar}
                  onDeleteComplementar={handleDeleteComplementar}
                />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}
