import React, { useState, useMemo, useRef } from 'react';
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  Search,
  ArrowLeftRight,
  Trash2,
  CheckCheck,
  FileSpreadsheet,
  Download,
  ShieldAlert,
  HelpCircle,
  ChevronDown,
  ChevronRight,
  Clock,
  CalendarDays,
  Sparkles,
  Info,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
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
  type MedicaoCycle,
  type BdValeRow,
  type ValeEquipmentComparison,
  type OsReconciliationRow,
  type MobOsEvaluatedRow,
  type MobValeSummaryMetrics,
  type MobSemApontamentoMode,
  formatMinutesToHHMM,
  formatPct,
  formatIsoToBr,
  formatShortDayMonth,
} from '@/lib/medicao-porto-service';

interface BdValeTabProps {
  cycle: MedicaoCycle;
  bdVale: BdValeRow[];
  valeResult: {
    byEquipment: ValeEquipmentComparison[];
    byOs: OsReconciliationRow[];
    evaluatedMobRows: MobOsEvaluatedRow[];
    summary: MobValeSummaryMetrics;
    valeAderenciaMap: Record<string, number>;
  };
  modoSemApontamento: MobSemApontamentoMode;
  canEdit: boolean;
  onChangeModoSemApontamento: (modo: MobSemApontamentoMode) => void;
  onImportValeFile: (file: File) => void;
  onExportMobAuditExcel: () => void;
  onApplyValeAderenciaToMemoria: () => void;
  onClearVale: () => void;
}

type SubViewId =
  | 'EQUIPAMENTO'
  | 'AUDITORIA_MOB'
  | 'MATRIZ_DIARIA'
  | 'CONCILIACAO_OS'
  | 'BRUTO_VALE';

type EqQuickFilter =
  | 'HABITUAIS'
  | 'TODAS'
  | 'GLOSA_95'
  | 'COM_SEM_AG'
  | 'EXTRAS'
  | 'MFE'
  | 'TPM';

type AuditCategoryFilter =
  | 'ALL'
  | 'CONTESTAVEIS'
  | 'GLOSA_ZERO'
  | 'SEM_APONTAMENTO'
  | 'PARCIAL'
  | 'JANELA_EXEC_MAIOR'
  | 'EXTRAS';

export function BdValeTab({
  cycle,
  bdVale,
  valeResult,
  modoSemApontamento,
  canEdit,
  onChangeModoSemApontamento,
  onImportValeFile,
  onExportMobAuditExcel,
  onApplyValeAderenciaToMemoria,
  onClearVale,
}: BdValeTabProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [subView, setSubView] = useState<SubViewId>('EQUIPAMENTO');
  const [eqFilter, setEqFilter] = useState<EqQuickFilter>('HABITUAIS');
  const [auditFilter, setAuditFilter] = useState<AuditCategoryFilter>('ALL');
  const [search, setSearch] = useState('');
  const [statusOsFilter, setStatusOsFilter] = useState<string>('ALL');
  const [expandedEq, setExpandedEq] = useState<string | null>(null);
  const [showRulesGuide, setShowRulesGuide] = useState<boolean>(false);

  const { summary } = valeResult;

  const osCounts = useMemo(() => {
    let ok = 0;
    let div = 0;
    let semAg = 0;
    let soVale = 0;
    let soBusato = 0;
    let contest = 0;
    for (const r of valeResult.byOs) {
      if (r.contestavel) contest++;
      if (r.statusConciliacao === 'OK') ok++;
      else if (r.statusConciliacao === 'DIVERGENCIA_HORAS') div++;
      else if (r.statusConciliacao === 'SEM_APONTAMENTO_VALE') semAg++;
      else if (r.statusConciliacao === 'SO_VALE') soVale++;
      else if (r.statusConciliacao === 'SO_BUSATO') soBusato++;
    }
    return { ok, div, semAg, soVale, soBusato, contest };
  }, [valeResult.byOs]);

  const auditItems = useMemo(() => {
    return valeResult.evaluatedMobRows.filter(
      (x) =>
        x.classificacaoMob !== 'INTEGRAL_100' ||
        x.isExecMaiorQueProg ||
        x.temDivergenciaBaseProg ||
        x.contestavel ||
        x.modalidadeLinha === 'EXTRA_EVENTUAL' ||
        String(x.tipo || '').trim().toUpperCase() === 'EXTRA'
    );
  }, [valeResult.evaluatedMobRows]);

  const auditCounts = useMemo(() => {
    let contestaveis = 0;
    let glosaZero = 0;
    let semApont = 0;
    let parcial = 0;
    let janelaExec = 0;
    let extras = 0;

    for (const x of auditItems) {
      if (x.contestavel) contestaveis++;
      if (x.classificacaoMob === 'GLOSA_ZERO') glosaZero++;
      if (x.classificacaoMob === 'SEM_APONTAMENTO_VALE') semApont++;
      if (x.classificacaoMob === 'PARCIAL') parcial++;
      if (x.isExecMaiorQueProg || x.temDivergenciaBaseProg) janelaExec++;
      if (
        x.modalidadeLinha === 'EXTRA_EVENTUAL' ||
        String(x.tipo || '').trim().toUpperCase() === 'EXTRA'
      ) {
        extras++;
      }
    }

    return {
      total: auditItems.length,
      contestaveis,
      glosaZero,
      semApont,
      parcial,
      janelaExec,
      extras,
    };
  }, [auditItems]);

  const mobRowsByEqMap = useMemo(() => {
    const map = new Map<string, MobOsEvaluatedRow[]>();
    for (const r of valeResult.evaluatedMobRows) {
      const k = r.equipamento.trim().toUpperCase();
      const list = map.get(k) || [];
      list.push(r);
      map.set(k, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          (a.dataProg || '').localeCompare(b.dataProg || '') ||
          (a.horaInicioProg || '').localeCompare(b.horaInicioProg || '')
      );
    }
    return map;
  }, [valeResult.evaluatedMobRows]);

  const filteredByEq = useMemo(() => {
    const q = search.trim().toUpperCase();
    return valeResult.byEquipment.filter((r) => {
      if (eqFilter === 'HABITUAIS' && r.modalidade !== 'HABITUAL') return false;
      if (eqFilter === 'EXTRAS' && r.modalidade !== 'EXTRA_EVENTUAL') return false;
      if (eqFilter === 'GLOSA_95' && !r.abaixoMeta95Vale) return false;
      if (eqFilter === 'COM_SEM_AG' && r.osSemApontamentoCount === 0) return false;
      if (eqFilter === 'MFE' && r.frente !== 'MFE') return false;
      if (eqFilter === 'TPM' && r.frente !== 'TPM') return false;

      if (
        q &&
        !r.tipoQqp.toUpperCase().includes(q) &&
        !r.linhaNomeCurto.toUpperCase().includes(q) &&
        !r.grupo.toUpperCase().includes(q) &&
        !r.placasCcoResumo.toUpperCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [valeResult.byEquipment, eqFilter, search]);

  const filteredAudit = useMemo(() => {
    const q = search.trim().toUpperCase();
    return auditItems
      .filter((x) => {
        if (auditFilter === 'CONTESTAVEIS' && !x.contestavel) return false;
        if (auditFilter === 'GLOSA_ZERO' && x.classificacaoMob !== 'GLOSA_ZERO') return false;
        if (auditFilter === 'SEM_APONTAMENTO' && x.classificacaoMob !== 'SEM_APONTAMENTO_VALE') {
          return false;
        }
        if (auditFilter === 'PARCIAL' && x.classificacaoMob !== 'PARCIAL') return false;
        if (
          auditFilter === 'JANELA_EXEC_MAIOR' &&
          !x.isExecMaiorQueProg &&
          !x.temDivergenciaBaseProg
        ) {
          return false;
        }
        if (
          auditFilter === 'EXTRAS' &&
          x.modalidadeLinha !== 'EXTRA_EVENTUAL' &&
          String(x.tipo || '').trim().toUpperCase() !== 'EXTRA'
        ) {
          return false;
        }

        if (
          q &&
          !x.os.toUpperCase().includes(q) &&
          !x.equipamento.toUpperCase().includes(q) &&
          !x.dataProg.includes(q) &&
          !formatIsoToBr(x.dataProg).includes(q) &&
          !(x.ccoPlaca || '').toUpperCase().includes(q) &&
          !x.diagnosticoCurto.toUpperCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          Number(b.contestavel) - Number(a.contestavel) ||
          (a.dataProg || '').localeCompare(b.dataProg || '') ||
          a.equipamento.localeCompare(b.equipamento)
      );
  }, [auditItems, auditFilter, search]);

  const filteredByOs = useMemo(() => {
    const q = search.trim().toUpperCase();
    return valeResult.byOs.filter((r) => {
      if (statusOsFilter === 'CONTESTAVEIS') {
        if (!r.contestavel) return false;
      } else if (statusOsFilter !== 'ALL' && r.statusConciliacao !== statusOsFilter) {
        return false;
      }
      if (
        q &&
        !r.osDisplay.toUpperCase().includes(q) &&
        !r.equipamento.toUpperCase().includes(q) &&
        !r.placaBusato.toUpperCase().includes(q) &&
        !r.operadorBusato.toUpperCase().includes(q) &&
        !r.data.includes(q) &&
        !formatIsoToBr(r.data).includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [valeResult.byOs, search, statusOsFilter]);

  const filteredBruto = useMemo(() => {
    const q = search.trim().toUpperCase();
    if (!q) return valeResult.evaluatedMobRows;
    return valeResult.evaluatedMobRows.filter(
      (v) =>
        v.os.toUpperCase().includes(q) ||
        v.equipamento.toUpperCase().includes(q) ||
        v.aderenciaStatus.toUpperCase().includes(q) ||
        v.dataProg.includes(q) ||
        formatIsoToBr(v.dataProg).includes(q) ||
        v.tipo.toUpperCase().includes(q)
    );
  }, [valeResult.evaluatedMobRows, search]);

  const openAuditShortcut = (cat: AuditCategoryFilter) => {
    setAuditFilter(cat);
    setSubView('AUDITORIA_MOB');
  };

  const fonteInternaLabel =
    summary.fonteInternaPredominante === 'BD'
      ? 'Lançamentos BD'
      : summary.fonteInternaPredominante === 'CCO'
      ? 'CCO Ao Vivo'
      : 'Sem Lanç. BD';

  return (
    <div className="space-y-4">
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportValeFile(f);
          e.target.value = '';
        }}
      />

      {/* Aviso inteligente se a base salva no ciclo veio da versão anterior do importador (antes da leitura da seção PROGRAMAÇÃO U..Y) */}
      {summary.isLegacyValeParse && (
        <Card className="border-amber-500/50 bg-amber-500/10">
          <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 max-w-3xl">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  Reimportação recomendada para ativar a leitura das 34 colunas oficiais do MOB da Vale
                </p>
                <p className="text-xs text-amber-800/90 dark:text-amber-300/90">
                  Os {bdVale.length} registros salvos neste ciclo foram importados na versão anterior (que lia a coluna{' '}
                  <strong>Solicitação [I]</strong> em vez de <strong>Programação [X]</strong> quando havia O.S. fracionada).
                  Reimporte o arquivo do MOB da Vale para corrigir instantaneamente as horas programadas (311:00 / 625:30) e
                  separar as O.S. com <strong>Aderência em branco</strong> das <strong>Glosas 0,00%</strong>.
                </p>
              </div>
            </div>
            {canEdit && (
              <Button
                size="sm"
                className="bg-amber-600 hover:bg-amber-700 text-white text-xs gap-1.5 shrink-0"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="w-3.5 h-3.5" />
                Reimportar MOB da Vale (.xlsx)
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Placar Executivo MOB da Vale */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <Card className="border-emerald-500/25 bg-emerald-500/5">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Base MOB da Vale
              </p>
              <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-700">
                {summary.datasCobertasCount}/{cycle.totalDays} dias
              </Badge>
            </div>
            <p className="text-2xl font-bold mt-1 text-foreground">{bdVale.length}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {summary.spotRowsCount} Spot • {summary.extraRowsCount} Extra ({summary.habitualLinesCount} hab.
              {summary.extraLinesCount > 0 ? ` + ${summary.extraLinesCount} ext.` : ''})
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Aderência Vale × Busato
              </p>
              <Badge variant="outline" className="text-[10px]">
                {fonteInternaLabel}
              </Badge>
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span
                className={`text-xl font-bold ${
                  (summary.mediaAderenciaValeAtivaRatio ?? 1) >= 0.95
                    ? 'text-emerald-600'
                    : 'text-destructive'
                }`}
              >
                {summary.mediaAderenciaValeAtivaRatio !== null
                  ? formatPct(summary.mediaAderenciaValeAtivaRatio)
                  : '—'}
              </span>
              <span className="text-xs text-muted-foreground">vs</span>
              <span className="text-base font-bold text-primary">
                {formatPct(summary.mediaAderenciaInternaAtivaRatio)}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {summary.linhasNaMeta95AtivaCount} na meta (≥95%) •{' '}
              <span
                className={
                  summary.linhasAbaixo95AtivaCount > 0 ? 'text-destructive font-semibold' : ''
                }
              >
                {summary.linhasAbaixo95AtivaCount} &lt;95%
              </span>
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:border-amber-500/40 transition-colors"
          onClick={() => openAuditShortcut('PARCIAL')}
        >
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Perdas Confirmadas (c/ AG)
            </p>
            <p className="text-2xl font-bold mt-1 text-amber-600 font-mono">
              {formatMinutesToHHMM(summary.totalPerdaConfirmadaHabitualMin)}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {summary.osGlosaZeroCount} glosa(s) 0% • {summary.osParcialCount} parciais
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:border-purple-500/40 transition-colors"
          onClick={() => openAuditShortcut('SEM_APONTAMENTO')}
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Sem Fechamento (AG Branco)
              </p>
              <Badge
                variant="outline"
                className="text-[10px] border-purple-500/30 text-purple-700 bg-purple-500/5"
              >
                {modoSemApontamento === 'OFICIAL_AG' ? 'Ignoradas' : 'Como Perda'}
              </Badge>
            </div>
            <p className="text-2xl font-bold mt-1 text-purple-600">
              {summary.osSemApontamentoCount}{' '}
              <span className="text-xs font-mono font-semibold text-muted-foreground">
                ({formatMinutesToHHMM(summary.totalSemApontamentoHabitualMin)})
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Atend.=Não sem nota fiscal no MOB
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:border-primary/40 transition-colors"
          onClick={() =>
            openAuditShortcut(auditCounts.contestaveis > 0 ? 'CONTESTAVEIS' : 'ALL')
          }
        >
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Auditoria & Contestações
            </p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-bold text-primary">{auditCounts.contestaveis}</span>
              <span className="text-xs text-muted-foreground">contestáveis</span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {summary.osExecMaiorProgCount} Exec&gt;Prog • {summary.osFracionadasCount} O.S. frac.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Barra de Sub-Visões, Regra Sem AG, Busca e Ações */}
      <Card>
        <CardContent className="p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex flex-wrap rounded-lg border border-border p-0.5 bg-muted/40">
              <button
                type="button"
                onClick={() => setSubView('EQUIPAMENTO')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                  subView === 'EQUIPAMENTO'
                    ? 'bg-background shadow-sm text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Aderência por Linha ({valeResult.byEquipment.length})
              </button>
              <button
                type="button"
                onClick={() => setSubView('AUDITORIA_MOB')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 ${
                  subView === 'AUDITORIA_MOB'
                    ? 'bg-background shadow-sm text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Auditoria & Verificações
                {auditCounts.total > 0 && (
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-amber-500/15 text-amber-700">
                    {auditCounts.total}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSubView('MATRIZ_DIARIA')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                  subView === 'MATRIZ_DIARIA'
                    ? 'bg-background shadow-sm text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Cobertura Diária (21..20)
              </button>
              <button
                type="button"
                onClick={() => setSubView('CONCILIACAO_OS')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                  subView === 'CONCILIACAO_OS'
                    ? 'bg-background shadow-sm text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Conciliação O.S. × CCO/BD ({valeResult.byOs.length})
              </button>
              <button
                type="button"
                onClick={() => setSubView('BRUTO_VALE')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                  subView === 'BRUTO_VALE'
                    ? 'bg-background shadow-sm text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Espelho MOB ({bdVale.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs gap-1.5 text-muted-foreground hover:text-foreground"
                onClick={() => setShowRulesGuide((v) => !v)}
              >
                <HelpCircle className="w-3.5 h-3.5 text-primary" />
                Como o MOB Calcula
              </Button>

              {canEdit && (
                <Button
                  size="sm"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => fileRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importar MOB Vale
                </Button>
              )}

              {bdVale.length > 0 && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1.5"
                    onClick={onExportMobAuditExcel}
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600" />
                    Excel Auditoria MOB
                  </Button>

                  {canEdit && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10"
                        onClick={onApplyValeAderenciaToMemoria}
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        Aplicar na Memória
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 text-xs text-destructive hover:bg-destructive/10 px-2"
                        title="Limpar BD Vale deste ciclo"
                        onClick={onClearVale}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Segunda linha de controles: Busca + Seletor de Tratamento O.S. Sem AG + Filtros Contextuais */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-border/50">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar OS, linha QQP, placa, data..."
                  className="pl-8 h-8 text-xs"
                />
              </div>

              {subView === 'EQUIPAMENTO' && (
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ['HABITUAIS', `34 Habituais`],
                      ['TODAS', `Todas (${valeResult.byEquipment.length})`],
                      ['GLOSA_95', `Abaixo 95% (${summary.linhasAbaixo95AtivaCount})`],
                      ['COM_SEM_AG', `Com Sem AG`],
                      ['EXTRAS', `Extras (${summary.extraLinesCount})`],
                      ['MFE', 'MFE'],
                      ['TPM', 'TPM'],
                    ] as [EqQuickFilter, string][]
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEqFilter(id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all ${
                        eqFilter === id
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {subView === 'CONCILIACAO_OS' && (
                <Select value={statusOsFilter} onValueChange={setStatusOsFilter}>
                  <SelectTrigger className="h-8 w-56 text-xs">
                    <SelectValue placeholder="Filtrar conciliação" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todas as O.S. ({valeResult.byOs.length})</SelectItem>
                    <SelectItem value="CONTESTAVEIS">
                      Indício de Contestação ({osCounts.contest})
                    </SelectItem>
                    <SelectItem value="DIVERGENCIA_HORAS">
                      Com Divergência de Horas ({osCounts.div})
                    </SelectItem>
                    <SelectItem value="SEM_APONTAMENTO_VALE">
                      Sem Fechamento / AG Branco ({osCounts.semAg})
                    </SelectItem>
                    <SelectItem value="OK">Conciliadas OK ({osCounts.ok})</SelectItem>
                    <SelectItem value="SO_VALE">Sem Par no BD/CCO ({osCounts.soVale})</SelectItem>
                    <SelectItem value="SO_BUSATO">Só Busato ({osCounts.soBusato})</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </div>

            {bdVale.length > 0 && (
              <div className="flex items-center gap-1.5 bg-muted/40 border border-border rounded-lg p-0.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-2">
                  O.S. Sem AG:
                </span>
                <button
                  type="button"
                  onClick={() => onChangeModoSemApontamento('OFICIAL_AG')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-all ${
                    modoSemApontamento === 'OFICIAL_AG'
                      ? 'bg-background shadow-sm text-emerald-700'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  title="Calcula a aderência considerando apenas as O.S. com coluna Aderência (AG) preenchida pela Vale"
                >
                  Oficial Col. AG (
                  {summary.mediaAderenciaValeOficialRatio !== null
                    ? formatPct(summary.mediaAderenciaValeOficialRatio)
                    : '—'}
                  )
                </button>
                <button
                  type="button"
                  onClick={() => onChangeModoSemApontamento('RIGOROSO_PERDA')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-all ${
                    modoSemApontamento === 'RIGOROSO_PERDA'
                      ? 'bg-background shadow-sm text-purple-700'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  title="Simula o impacto caso as O.S. Não Atendidas com AG em branco sejam fechadas como 0% de aderência"
                >
                  Simular c/ Perda (
                  {summary.mediaAderenciaValeRigorosaRatio !== null
                    ? formatPct(summary.mediaAderenciaValeRigorosaRatio)
                    : '—'}
                  )
                </button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Guia Rápido Explicativo da Estrutura e Cálculo do MOB da Vale */}
      {showRulesGuide && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <p className="font-bold text-primary flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                Anatomia & Regras Matemáticas do Relatório MOB da Vale (34 Colunas)
              </p>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 text-[11px]"
                onClick={() => setShowRulesGuide(false)}
              >
                Fechar
              </Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px] leading-relaxed">
              <div className="bg-background/80 rounded-lg p-3 border border-border/60">
                <p className="font-bold text-foreground mb-1">
                  1. Solicitação [F..I] × Programação [U..Y]
                </p>
                <p className="text-muted-foreground">
                  Quando a Vale redireciona um equipamento no meio do turno em 2 ou 3 O.S., a seção{' '}
                  <strong>Solicitação (I)</strong> repete o turno cheio (10:30), enquanto{' '}
                  <strong>Programação (X)</strong> traz a fatia exata de cada O.S. Além disso, 1 vez por
                  semana a Vale já programa <strong>08:00–17:30 (09:30)</strong> descontando 4h/mês de
                  preventiva (fechando <strong>311:00</strong> em 12h e <strong>625:30</strong> em 24h no
                  ciclo de 30 dias).
                </p>
              </div>
              <div className="bg-background/80 rounded-lg p-3 border border-border/60">
                <p className="font-bold text-foreground mb-1">
                  2. Interseção de Janela & Execução [Z..AG]
                </p>
                <p className="text-muted-foreground">
                  A nota <strong>Aderência (AG)</strong> de cada O.S. mede apenas os minutos operados{' '}
                  <strong>dentro da janela programada [V..W]</strong> descontando paradas internas. Horas
                  rodadas fora de [V..W] (ex: <em>Exec &gt; Prog</em> ou mudança entre{' '}
                  <em>Baseline × Programação</em>) não compensam atrasos na janela e são sinalizadas na aba{' '}
                  <strong>Auditoria</strong>.
                </p>
              </div>
              <div className="bg-background/80 rounded-lg p-3 border border-border/60">
                <p className="font-bold text-foreground mb-1">
                  3. Glosa 0,00% × Aderência em Branco (Sem AG)
                </p>
                <p className="text-muted-foreground">
                  No MOB existem dois tipos de <em>Atendimento = Não</em>: (a) com{' '}
                  <strong>AG = 0,00%</strong> (glosa fechada pela fiscalização) e (b) com{' '}
                  <strong>AG em branco</strong> (O.S. não apontada/cancelada sem fechamento no MOB). Use o
                  seletor <strong>O.S. Sem AG</strong> acima para alternar entre a visão oficial da coluna AG
                  e a simulação de risco.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Estado Vazio */}
      {bdVale.length === 0 && subView !== 'CONCILIACAO_OS' ? (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Nenhum relatório MOB da Vale (BD Real) importado neste ciclo
              </h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto mt-1">
                Importe a planilha oficial do <strong>MOB da Vale</strong> para calcular aderência por
                linha contratual, franquia de 5% (meta 95%), decomposição de perdas, cobertura diária e
                conciliação automática com o CCO e Lançamentos BD em{' '}
                <strong>{cycle.shortRangeLabel}</strong>.
              </p>
            </div>
            {canEdit && (
              <Button size="sm" onClick={() => fileRef.current?.click()} className="gap-1.5">
                <Upload className="w-4 h-4" />
                Selecionar Planilha MOB da Vale (.xlsx)
              </Button>
            )}
          </CardContent>
        </Card>
      ) : subView === 'EQUIPAMENTO' ? (
        /* ── SUB-VISÃO 1: ADERÊNCIA CONSOLIDADA POR LINHA CONTRATUAL ── */
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-primary" />
                  Aderência Contratual & Franquia 5% por Linha de Atendimento (MOB da Vale × Busato)
                </CardTitle>
                <CardDescription className="text-xs">
                  Clique em qualquer equipamento para abrir todas as O.S., perdas e cruzamento com o CCO no ciclo{' '}
                  {cycle.shortRangeLabel}
                </CardDescription>
              </div>
              <div className="text-[11px] text-muted-foreground flex items-center gap-3">
                <span>
                  Prog. 34 Habituais:{' '}
                  <strong className="font-mono text-foreground">
                    {formatMinutesToHHMM(summary.totalProgHabitualMin)}h
                  </strong>
                </span>
                <span>
                  Exec. Reconhecida:{' '}
                  <strong className="font-mono text-emerald-700">
                    {formatMinutesToHHMM(summary.totalExecReconhecidaHabitualMin)}h
                  </strong>
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-muted/60 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                  <th className="text-left px-2.5 py-2.5 w-8">#</th>
                  <th className="text-left px-2.5 py-2.5 min-w-[260px]">Linha de Atendimento (QQP)</th>
                  <th className="text-center px-2 py-2.5">Dias / OS</th>
                  <th className="text-right px-2 py-2.5">Meta / Lim. 5%</th>
                  <th className="text-right px-2 py-2.5">Prog. MOB</th>
                  <th className="text-right px-2 py-2.5">Exec. Vale</th>
                  <th className="text-right px-2 py-2.5">Perda c/ AG</th>
                  <th className="text-right px-2 py-2.5">Sem AG</th>
                  <th className="text-right px-2 py-2.5">Saldo 95%</th>
                  <th className="text-right px-2.5 py-2.5">DF Vale %</th>
                  <th className="text-center px-2 py-2.5">Fator</th>
                  <th className="text-right px-2.5 py-2.5">DF Interna</th>
                  <th className="text-right px-2.5 py-2.5">Dif.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredByEq.map((r) => {
                  const isExpanded = expandedEq === r.tipoQqp;
                  const eqMobRows = mobRowsByEqMap.get(r.tipoQqp.trim().toUpperCase()) || [];
                  const absDelta = Math.abs(r.deltaAderenciaPctPoints);
                  const diffOficialVsRig =
                    r.aderenciaDfOficialRatio !== null &&
                    r.aderenciaDfRigorosaRatio !== null &&
                    Math.abs(r.aderenciaDfOficialRatio - r.aderenciaDfRigorosaRatio) > 0.0005;

                  return (
                    <React.Fragment key={r.tipoQqp}>
                      <tr
                        onClick={() => setExpandedEq(isExpanded ? null : r.tipoQqp)}
                        className={`cursor-pointer transition-colors ${
                          isExpanded
                            ? 'bg-primary/5'
                            : r.abaixoMeta95Vale
                            ? 'bg-destructive/[0.03] hover:bg-destructive/[0.07]'
                            : 'hover:bg-muted/30'
                        }`}
                      >
                        <td className="px-2.5 py-2 font-mono text-muted-foreground">
                          <div className="flex items-center gap-1">
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-primary shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                            )}
                            {r.ordem}
                          </div>
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-foreground">{r.linhaNomeCurto}</span>
                            <Badge
                              variant="outline"
                              className={`text-[9px] px-1.5 py-0 ${
                                r.frente === 'TPM'
                                  ? 'border-purple-500/30 text-purple-700'
                                  : 'border-sky-500/30 text-sky-700'
                              }`}
                            >
                              {r.frente} • {r.turno}
                            </Badge>
                            {r.modalidade === 'EXTRA_EVENTUAL' && (
                              <Badge className="bg-purple-500/15 text-purple-700 hover:bg-purple-500/20 border-0 text-[9px] px-1.5 py-0">
                                EXTRA MOB
                              </Badge>
                            )}
                          </div>
                          {r.placasCcoResumo && (
                            <p className="text-[10px] text-muted-foreground mt-0.5">
                              Placa(s) CCO: <span className="font-mono font-medium">{r.placasCcoResumo}</span>
                            </p>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center font-mono">
                          <span
                            className={
                              r.diasFaltantesVale.length > 0 ? 'text-amber-600 font-bold' : ''
                            }
                          >
                            {r.diasCobertosVale}/{r.diasEsperadosCiclo}d
                          </span>
                          <span className="text-[10px] text-muted-foreground block">
                            {r.osCountVale} OS
                            {r.diasPreventiva1hCount > 0 ? ` • ${r.diasPreventiva1hCount}p` : ''}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right font-mono">
                          <span>{formatMinutesToHHMM(r.metaContratualMin)}</span>
                          <span className="text-[10px] text-muted-foreground block">
                            5%: {formatMinutesToHHMM(r.limitePerda5PctMin)}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-medium">
                          {formatMinutesToHHMM(r.horasProgValeMin)}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-emerald-700 font-semibold">
                          {formatMinutesToHHMM(r.horasExecValeMin)}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">
                          {r.perdasConfirmadasValeMin > 0 ? (
                            <span className="text-destructive font-semibold">
                              {formatMinutesToHHMM(r.perdasConfirmadasValeMin)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">00:00</span>
                          )}
                          {r.osGlosaZeroCount > 0 && (
                            <span className="text-[9px] text-destructive block font-sans font-semibold">
                              {r.osGlosaZeroCount}× glosa 0%
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">
                          {r.horasSemApontamentoValeMin > 0 ? (
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-700 font-bold">
                              {formatMinutesToHHMM(r.horasSemApontamentoValeMin)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">
                          <span
                            className={`font-bold ${
                              r.saldoFranquia95ValeMin < 0
                                ? 'text-destructive'
                                : 'text-emerald-700'
                            }`}
                          >
                            {r.saldoFranquia95ValeMin >= 0 ? '+' : ''}
                            {formatMinutesToHHMM(r.saldoFranquia95ValeMin)}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono">
                          {r.aderenciaValeCalculadaRatio === null ? (
                            '—'
                          ) : (
                            <div>
                              <span
                                className={`px-1.5 py-0.5 rounded font-bold ${
                                  r.abaixoMeta95Vale
                                    ? 'bg-destructive/15 text-destructive'
                                    : 'bg-emerald-500/15 text-emerald-700'
                                }`}
                              >
                                {formatPct(r.aderenciaValeCalculadaRatio)}
                              </span>
                              {diffOficialVsRig && (
                                <span className="text-[9px] text-muted-foreground block mt-0.5">
                                  {modoSemApontamento === 'OFICIAL_AG'
                                    ? `c/ s/AG: ${formatPct(r.aderenciaDfRigorosaRatio!)}`
                                    : `col. AG: ${formatPct(r.aderenciaDfOficialRatio!)}`}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center font-mono font-bold">
                          <span
                            className={
                              r.qntAderenciaMedicaoVale < 1
                                ? 'text-destructive'
                                : 'text-emerald-700'
                            }
                          >
                            {r.qntAderenciaMedicaoVale.toFixed(3).replace('.', ',')}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono">
                          <div className="flex items-center justify-end gap-1">
                            {r.fonteInternaAtiva !== 'SEM_DADOS' && (
                              <span className="text-[9px] font-sans font-bold px-1 rounded bg-muted text-muted-foreground">
                                {r.fonteInternaAtiva}
                              </span>
                            )}
                            <span className="font-bold">
                              {formatPct(r.aderenciaInternaAtivaRatio)}
                            </span>
                          </div>
                          {r.perdasInternasAtivasMin > 0 && (
                            <span className="text-[10px] text-amber-600 block">
                              -{formatMinutesToHHMM(r.perdasInternasAtivasMin)}
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono">
                          {r.aderenciaValeCalculadaRatio === null ? (
                            '—'
                          ) : (
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold ${
                                absDelta <= 0.3
                                  ? 'bg-emerald-500/10 text-emerald-700'
                                  : 'bg-amber-500/15 text-amber-700'
                              }`}
                            >
                              {r.deltaAderenciaPctPoints > 0 ? '+' : ''}
                              {r.deltaAderenciaPctPoints.toFixed(2).replace('.', ',')}
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Drill-Down Inline das O.S. da Linha Selecionada */}
                      {isExpanded && (
                        <tr className="bg-muted/25">
                          <td colSpan={13} className="p-3">
                            <div className="rounded-lg border border-border bg-background p-3 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-bold text-foreground">
                                  Detalhamento das {eqMobRows.length} O.S. no MOB — {r.tipoQqp}
                                </p>
                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                                  <span>
                                    100% Integrais: <strong>{r.osIntegral100Count}</strong>
                                  </span>
                                  <span>
                                    Parciais: <strong className="text-amber-600">{r.osParcialCount}</strong>
                                  </span>
                                  <span>
                                    Glosas 0%: <strong className="text-destructive">{r.osGlosaZeroCount}</strong>
                                  </span>
                                  <span>
                                    Sem AG: <strong className="text-purple-600">{r.osSemApontamentoCount}</strong>
                                  </span>
                                  <span>
                                    Fracionadas: <strong>{r.osFracionadasCount}</strong>
                                  </span>
                                </div>
                              </div>
                              <div className="max-h-72 overflow-y-auto border rounded-md">
                                <table className="w-full text-[11px] border-collapse">
                                  <thead className="bg-muted/60 sticky top-0">
                                    <tr className="text-muted-foreground font-semibold">
                                      <th className="text-left px-2.5 py-1.5">OS</th>
                                      <th className="text-center px-2 py-1.5">Data</th>
                                      <th className="text-center px-2 py-1.5">Janela Prog.</th>
                                      <th className="text-right px-2 py-1.5">Dur. Prog.</th>
                                      <th className="text-center px-2 py-1.5">Janela Exec.</th>
                                      <th className="text-right px-2 py-1.5">Exec. Rec.</th>
                                      <th className="text-right px-2 py-1.5">Perda</th>
                                      <th className="text-right px-2 py-1.5">% AG</th>
                                      <th className="text-center px-2 py-1.5">Placa CCO</th>
                                      <th className="text-left px-2.5 py-1.5">Diagnóstico / Ocorrência</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border/50">
                                    {eqMobRows.map((ev) => (
                                      <tr
                                        key={ev.id}
                                        className={
                                          ev.classificacaoMob === 'GLOSA_ZERO'
                                            ? 'bg-destructive/10'
                                            : ev.classificacaoMob === 'SEM_APONTAMENTO_VALE'
                                            ? 'bg-purple-500/10'
                                            : ev.classificacaoMob === 'PARCIAL'
                                            ? 'bg-amber-500/10'
                                            : ''
                                        }
                                      >
                                        <td className="px-2.5 py-1.5 font-mono font-semibold">
                                          {ev.os}
                                          {ev.tipo.toUpperCase() === 'EXTRA' && (
                                            <span className="ml-1 text-[9px] text-purple-700 font-bold">
                                              EXT
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-2 py-1.5 text-center font-mono">
                                          {formatIsoToBr(ev.dataProg)}
                                        </td>
                                        <td className="px-2 py-1.5 text-center font-mono">
                                          {ev.horaInicioProg}–{ev.horaFimProg}
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono">
                                          {formatMinutesToHHMM(ev.duracaoProgMin)}
                                        </td>
                                        <td className="px-2 py-1.5 text-center font-mono">
                                          {ev.inicioExec ? `${ev.inicioExec}–${ev.fimExec}` : '—'}
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono font-semibold">
                                          {formatMinutesToHHMM(ev.execReconhecidaMin)}
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono text-destructive font-semibold">
                                          {ev.perdaConfirmadaMin > 0
                                            ? `-${formatMinutesToHHMM(ev.perdaConfirmadaMin)}`
                                            : ev.pendenteSemApontamentoMin > 0
                                            ? `S/AG (${formatMinutesToHHMM(ev.pendenteSemApontamentoMin)})`
                                            : '—'}
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono font-bold">
                                          {ev.hasAgPreenchido ? formatPct(ev.aderenciaRatio) : 'Sem AG'}
                                        </td>
                                        <td className="px-2 py-1.5 text-center font-mono">
                                          {ev.ccoPlaca || '—'}
                                        </td>
                                        <td className="px-2.5 py-1.5 text-muted-foreground">
                                          {ev.motivoContestacao ? (
                                            <span className="text-amber-700 font-medium">
                                              {ev.diagnosticoCurto} • {ev.motivoContestacao}
                                            </span>
                                          ) : (
                                            ev.diagnosticoCurto
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : subView === 'AUDITORIA_MOB' ? (
        /* ── SUB-VISÃO 2: CENTRAL DE AUDITORIA & VERIFICAÇÕES DO MOB DA VALE ── */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', `Todas Ocorrências (${auditCounts.total})`],
                ['CONTESTAVEIS', `Contestáveis c/ CCO/BD (${auditCounts.contestaveis})`],
                ['GLOSA_ZERO', `Glosas 0,00% (${auditCounts.glosaZero})`],
                ['SEM_APONTAMENTO', `Sem Fechamento / AG Branco (${auditCounts.semApont})`],
                ['PARCIAL', `Perdas Parciais (${auditCounts.parcial})`],
                ['JANELA_EXEC_MAIOR', `Janela Deslocada / Exec > Prog (${auditCounts.janelaExec})`],
                ['EXTRAS', `O.S. & Linhas Extras (${auditCounts.extras})`],
              ] as [AuditCategoryFilter, string][]
            ).map(([cat, label]) => (
              <button
                key={cat}
                type="button"
                onClick={() => setAuditFilter(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  auditFilter === cat
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600" />
                Auditoria Analítica de Perdas, Glosas, Sem-Apontamento e Distorções de Janela no MOB
              </CardTitle>
              <CardDescription className="text-xs">
                Decompõe cada minuto perdido em Atraso na Entrada, Parada Interna, Saída Antecipada ou Corte de Janela,
                confrontando automaticamente com a Operação ao Vivo do CCO
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-muted/60 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                    <th className="text-left px-3 py-2.5">Classificação</th>
                    <th className="text-left px-2 py-2.5">O.S.</th>
                    <th className="text-center px-2 py-2.5">Data</th>
                    <th className="text-left px-2.5 py-2.5 min-w-[230px]">Equipamento</th>
                    <th className="text-center px-2 py-2.5">Prog. (Dur.)</th>
                    <th className="text-center px-2 py-2.5">Exec. (Bruta → Rec.)</th>
                    <th className="text-right px-2 py-2.5">Perda / Pend.</th>
                    <th className="text-right px-2 py-2.5">% Vale</th>
                    <th className="text-left px-2.5 py-2.5 min-w-[190px]">Decomposição da Perda</th>
                    <th className="text-left px-2.5 py-2.5 min-w-[150px]">Espelho CCO</th>
                    <th className="text-left px-3 py-2.5 min-w-[240px]">Parecer / Contestação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredAudit.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-10 text-center text-muted-foreground">
                        Nenhuma ocorrência encontrada para o filtro selecionado.
                      </td>
                    </tr>
                  ) : (
                    filteredAudit.map((ev) => (
                      <tr
                        key={ev.id}
                        className={`hover:bg-muted/30 ${
                          ev.contestavel ? 'bg-amber-500/[0.05]' : ''
                        }`}
                      >
                        <td className="px-3 py-2 whitespace-nowrap">
                          {ev.classificacaoMob === 'GLOSA_ZERO' && (
                            <Badge className="bg-destructive/15 text-destructive hover:bg-destructive/20 border-0 text-[10px]">
                              Glosa 0,00%
                            </Badge>
                          )}
                          {ev.classificacaoMob === 'SEM_APONTAMENTO_VALE' && (
                            <Badge className="bg-purple-500/15 text-purple-700 hover:bg-purple-500/20 border-0 text-[10px]">
                              Sem AG (Branco)
                            </Badge>
                          )}
                          {ev.classificacaoMob === 'PARCIAL' && (
                            <Badge className="bg-amber-500/15 text-amber-700 hover:bg-amber-500/20 border-0 text-[10px]">
                              Perda Parcial
                            </Badge>
                          )}
                          {ev.classificacaoMob === 'INTEGRAL_100' && (
                            <Badge className="bg-sky-500/15 text-sky-700 hover:bg-sky-500/20 border-0 text-[10px]">
                              {ev.isExecMaiorQueProg ? 'Exec > Prog (100%)' : 'Extra 100%'}
                            </Badge>
                          )}
                          {ev.classificacaoMob === 'LIBERADA' && (
                            <Badge className="bg-blue-500/15 text-blue-700 border-0 text-[10px]">
                              Liberada
                            </Badge>
                          )}
                        </td>
                        <td className="px-2 py-2 font-mono font-semibold whitespace-nowrap">
                          {ev.os}
                          {ev.tipo.toUpperCase() === 'EXTRA' && (
                            <span className="ml-1 px-1 py-0.2 rounded bg-purple-500/15 text-purple-700 text-[9px] font-bold">
                              EXTRA
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center font-mono whitespace-nowrap">
                          {formatIsoToBr(ev.dataProg)}
                        </td>
                        <td className="px-2.5 py-2 font-medium">{ev.linhaNomeCurto}</td>
                        <td className="px-2 py-2 text-center font-mono whitespace-nowrap">
                          <span>
                            {ev.horaInicioProg}–{ev.horaFimProg}
                          </span>
                          <span className="text-[10px] text-muted-foreground block">
                            ({formatMinutesToHHMM(ev.duracaoProgMin)})
                          </span>
                        </td>
                        <td className="px-2 py-2 text-center font-mono whitespace-nowrap">
                          <span>{ev.inicioExec ? `${ev.inicioExec}–${ev.fimExec}` : '—'}</span>
                          <span className="text-[10px] text-muted-foreground block">
                            {formatMinutesToHHMM(ev.duracaoExecMin)} →{' '}
                            <strong className="text-foreground">
                              {formatMinutesToHHMM(ev.execReconhecidaMin)}
                            </strong>
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold whitespace-nowrap">
                          {ev.perdaConfirmadaMin > 0 ? (
                            <span className="text-destructive">
                              -{formatMinutesToHHMM(ev.perdaConfirmadaMin)}
                            </span>
                          ) : ev.pendenteSemApontamentoMin > 0 ? (
                            <span className="text-purple-700">
                              {formatMinutesToHHMM(ev.pendenteSemApontamentoMin)} s/AG
                            </span>
                          ) : (
                            <span className="text-emerald-700">00:00</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold whitespace-nowrap">
                          {ev.hasAgPreenchido ? (
                            formatPct(ev.aderenciaRatio)
                          ) : (
                            <span className="text-purple-700">Em Branco</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="flex flex-wrap gap-1">
                            {ev.atrasoInicioMin > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 text-[10px] font-mono">
                                Atraso +{formatMinutesToHHMM(ev.atrasoInicioMin)}
                              </span>
                            )}
                            {ev.paradaInternaMin > 1 && (
                              <span className="px-1.5 py-0.5 rounded bg-destructive/15 text-destructive text-[10px] font-mono">
                                Parada {formatMinutesToHHMM(ev.paradaInternaMin)}
                              </span>
                            )}
                            {ev.saidaAntecipadaMin > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-800 text-[10px] font-mono">
                                Saída -{formatMinutesToHHMM(ev.saidaAntecipadaMin)}
                              </span>
                            )}
                            {ev.excedenteForaJanelaMin > 1 && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-800 text-[10px] font-mono">
                                +{formatMinutesToHHMM(ev.excedenteForaJanelaMin)} fora janela
                              </span>
                            )}
                            {ev.temDivergenciaBaseProg && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-800 text-[10px]">
                                Base {ev.horaInicioBase}–{ev.horaFimBase} ≠ Prog
                              </span>
                            )}
                            {ev.atrasoInicioMin === 0 &&
                              ev.paradaInternaMin <= 1 &&
                              ev.saidaAntecipadaMin === 0 &&
                              ev.excedenteForaJanelaMin <= 1 &&
                              !ev.temDivergenciaBaseProg && (
                                <span className="text-muted-foreground text-[11px]">
                                  {ev.classificacaoMob === 'SEM_APONTAMENTO_VALE'
                                    ? 'Sem apontamento de execução'
                                    : ev.classificacaoMob === 'GLOSA_ZERO'
                                    ? 'Turno integral não atendido'
                                    : 'O.S. Extra / Eventual'}
                                </span>
                              )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2">
                          {ev.ccoPlaca ? (
                            <div>
                              <span className="font-mono font-bold text-foreground">
                                {ev.ccoPlaca}
                              </span>
                              <span className="text-[10px] text-muted-foreground block truncate max-w-[160px]">
                                {ev.ccoOperador || 'Operador CCO'} • Perda CCO:{' '}
                                {formatMinutesToHHMM(ev.ccoPerdaMin || 0)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-muted-foreground text-[11px]">Sem reg. CCO</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {ev.contestavel ? (
                            <div className="space-y-0.5">
                              <Badge className="bg-amber-500 text-white hover:bg-amber-600 border-0 text-[9px] px-1.5 py-0">
                                CONTESTÁVEL
                              </Badge>
                              <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300 leading-snug">
                                {ev.motivoContestacao}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">
                              {ev.diagnosticoCurto}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      ) : subView === 'MATRIZ_DIARIA' ? (
        /* ── SUB-VISÃO 3: MATRIZ DE COBERTURA DIÁRIA DO CICLO 21..20 NO MOB ── */
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-primary" />
                  Mapa Diário de Cobertura, Perdas, Preventivas 1h e O.S. Sem Fechamento ({cycle.shortRangeLabel})
                </CardTitle>
                <CardDescription className="text-xs">
                  Verifica se todas as 34 linhas habituais possuem programação nos {cycle.totalDays} dias do ciclo e
                  destaca dias com perda ou falta de fechamento fiscal (S/AG)
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold">
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700">
                  ✓ 100% Atendido
                </span>
                <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-700">
                  ✓P Dia c/ Prev. 1h (08:00)
                </span>
                <span className="px-2 py-0.5 rounded bg-destructive/15 text-destructive">
                  HH:MM Perda c/ AG
                </span>
                <span className="px-2 py-0.5 rounded bg-purple-500/15 text-purple-700">
                  S/AG Sem Fechamento Vale
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-[10px] border-collapse">
              <thead>
                <tr className="bg-muted/60 border-y border-border font-bold text-muted-foreground">
                  <th className="text-left px-2.5 py-2 sticky left-0 bg-muted/95 z-10 min-w-[215px]">
                    Linha Contratual
                  </th>
                  <th className="text-center px-1.5 py-2">Trn</th>
                  {cycle.dates.map((dt) => (
                    <th key={dt} className="text-center px-1 py-2 font-mono min-w-[38px]">
                      {formatShortDayMonth(dt)}
                    </th>
                  ))}
                  <th className="text-right px-2 py-2">DF Oficial</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {valeResult.byEquipment.map((eq) => (
                  <tr key={eq.tipoQqp} className="hover:bg-muted/30">
                    <td className="px-2.5 py-1.5 font-semibold sticky left-0 bg-card z-10 border-r border-border/50 truncate max-w-[225px]">
                      {eq.ordem}. {eq.linhaNomeCurto}
                      {eq.modalidade === 'EXTRA_EVENTUAL' && (
                        <span className="ml-1 text-[9px] text-purple-700 font-bold">(EXT)</span>
                      )}
                    </td>
                    <td className="px-1.5 py-1.5 text-center font-mono text-muted-foreground">
                      {eq.turno}
                    </td>
                    {cycle.dates.map((dt) => {
                      const prog = eq.progValePorDiaMin[dt] || 0;
                      const loss = eq.perdasValePorDiaMin[dt] || 0;
                      const semAg = eq.semApontamentoPorDiaMin[dt] || 0;
                      const isPrevDay =
                        eq.turno === '24h'
                          ? prog >= 1185 && prog <= 1210
                          : prog >= 560 && prog <= 580;

                      if (prog === 0) {
                        return (
                          <td
                            key={dt}
                            className={`px-1 py-1.5 text-center font-mono ${
                              eq.modalidade === 'HABITUAL'
                                ? 'bg-amber-500/15 text-amber-700 font-bold'
                                : 'text-muted-foreground/40'
                            }`}
                            title={
                              eq.modalidade === 'HABITUAL'
                                ? `${formatIsoToBr(dt)}: Nenhuma O.S. programada no MOB`
                                : `${formatIsoToBr(dt)}: Sem demanda eventual`
                            }
                          >
                            {eq.modalidade === 'HABITUAL' ? 'FAL' : '·'}
                          </td>
                        );
                      }

                      if (semAg > 0) {
                        return (
                          <td
                            key={dt}
                            className="px-1 py-1.5 text-center font-mono font-bold bg-purple-500/15 text-purple-700"
                            title={`${formatIsoToBr(dt)}: Atendimento=Não c/ Aderência em branco (${formatMinutesToHHMM(semAg)})`}
                          >
                            S/AG
                          </td>
                        );
                      }

                      if (loss > 0) {
                        return (
                          <td
                            key={dt}
                            className="px-1 py-1.5 text-center font-mono font-bold bg-destructive/15 text-destructive"
                            title={`${formatIsoToBr(dt)}: Perda confirmada de ${formatMinutesToHHMM(loss)} (Prog: ${formatMinutesToHHMM(prog)})`}
                          >
                            {formatMinutesToHHMM(loss)}
                          </td>
                        );
                      }

                      return (
                        <td
                          key={dt}
                          className={`px-1 py-1.5 text-center font-mono ${
                            isPrevDay
                              ? 'bg-sky-500/10 text-sky-700 font-semibold'
                              : 'text-emerald-600'
                          }`}
                          title={`${formatIsoToBr(dt)}: 100% atendido (${formatMinutesToHHMM(prog)} programadas${
                            isPrevDay ? ' — dia c/ desconto semanal de 1h preventiva' : ''
                          })`}
                        >
                          {isPrevDay ? '✓P' : '✓'}
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5 text-right font-mono font-bold">
                      {eq.aderenciaDfOficialRatio !== null ? (
                        <span
                          className={
                            eq.aderenciaDfOficialRatio < 0.95
                              ? 'text-destructive'
                              : 'text-emerald-700'
                          }
                        >
                          {formatPct(eq.aderenciaDfOficialRatio)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : subView === 'CONCILIACAO_OS' ? (
        /* ── SUB-VISÃO 4: CONCILIAÇÃO O.S. × O.S. (MOB VALE × CCO OPERACIONAL & BD) ── */
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold">
              Conciliação Linha a Linha por Ordem de Serviço (MOB da Vale × CCO Operacional & BD)
            </CardTitle>
            <CardDescription className="text-xs">
              Cruza cada O.S. do MOB com os Lançamentos BD e com a Operação ao Vivo do CCO (identificando placa,
              operador e indícios de contestação)
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-muted/60 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                  <th className="text-left px-3 py-2.5">Status</th>
                  <th className="text-left px-2 py-2.5">O.S.</th>
                  <th className="text-center px-2 py-2.5">Data / Janela</th>
                  <th className="text-left px-2.5 py-2.5 min-w-[220px]">Equipamento</th>
                  <th className="text-center px-2 py-2.5">Placa / Fonte</th>
                  <th className="text-right px-2 py-2.5">Exec. Busato</th>
                  <th className="text-right px-2 py-2.5">Prog. Vale</th>
                  <th className="text-right px-2 py-2.5">Exec. Vale</th>
                  <th className="text-right px-2 py-2.5">Dif. Horas</th>
                  <th className="text-center px-2 py-2.5">% Vale</th>
                  <th className="text-left px-3 py-2.5 min-w-[230px]">Diagnóstico / Contestação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredByOs.slice(0, 500).map((r) => (
                  <tr
                    key={r.key}
                    className={`hover:bg-muted/30 ${r.contestavel ? 'bg-amber-500/[0.04]' : ''}`}
                  >
                    <td className="px-3 py-2 whitespace-nowrap">
                      {r.statusConciliacao === 'OK' && (
                        <Badge className="bg-emerald-500/15 text-emerald-700 border-0 text-[10px]">
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          Conciliado
                        </Badge>
                      )}
                      {r.statusConciliacao === 'DIVERGENCIA_HORAS' && (
                        <Badge className="bg-amber-500/15 text-amber-700 border-0 text-[10px]">
                          <AlertTriangle className="w-3 h-3 mr-1" />
                          Divergência
                        </Badge>
                      )}
                      {r.statusConciliacao === 'SEM_APONTAMENTO_VALE' && (
                        <Badge className="bg-purple-500/15 text-purple-700 border-0 text-[10px]">
                          Sem AG Vale
                        </Badge>
                      )}
                      {r.statusConciliacao === 'SO_VALE' && (
                        <Badge className="bg-slate-500/15 text-slate-700 border-0 text-[10px]">
                          Só MOB Vale
                        </Badge>
                      )}
                      {r.statusConciliacao === 'SO_BUSATO' && (
                        <Badge className="bg-blue-500/15 text-blue-700 border-0 text-[10px]">
                          Só Busato
                        </Badge>
                      )}
                    </td>
                    <td className="px-2 py-2 font-mono font-semibold whitespace-nowrap">
                      {r.osDisplay}
                    </td>
                    <td className="px-2 py-2 text-center font-mono whitespace-nowrap">
                      <span>{formatIsoToBr(r.data)}</span>
                      <span className="text-[10px] text-muted-foreground block">
                        {r.horarioProgVale}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 truncate max-w-[260px]" title={r.equipamento}>
                      <span className="font-medium">{r.linhaNomeCurto}</span>
                      {r.operadorBusato && r.operadorBusato !== '-' && (
                        <span className="text-[10px] text-muted-foreground block truncate">
                          Op.: {r.operadorBusato}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-center font-mono whitespace-nowrap">
                      <span className="font-semibold">{r.placaBusato}</span>
                      {r.fonteInterna !== 'NENHUMA' && (
                        <span className="ml-1 text-[9px] font-sans font-bold px-1 rounded bg-muted text-muted-foreground">
                          {r.fonteInterna}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right font-mono">
                      {r.fonteInterna === 'NENHUMA'
                        ? '—'
                        : formatMinutesToHHMM(r.horasBusatoExecMin)}
                    </td>
                    <td className="px-2 py-2 text-right font-mono">
                      {formatMinutesToHHMM(r.horasValeProgMin)}
                    </td>
                    <td className="px-2 py-2 text-right font-mono font-medium">
                      {formatMinutesToHHMM(r.horasValeExecMin)}
                    </td>
                    <td
                      className={`px-2 py-2 text-right font-mono font-bold ${
                        r.fonteInterna === 'NENHUMA' || Math.abs(r.diffExecMin) <= 2
                          ? 'text-muted-foreground'
                          : 'text-destructive'
                      }`}
                    >
                      {r.fonteInterna === 'NENHUMA'
                        ? '—'
                        : `${r.diffExecMin > 0 ? '+' : ''}${formatMinutesToHHMM(r.diffExecMin)}`}
                    </td>
                    <td className="px-2 py-2 text-center font-mono font-bold whitespace-nowrap">
                      {r.aderenciaValeRatio !== null ? (
                        formatPct(r.aderenciaValeRatio)
                      ) : r.classificacaoMob === 'SEM_APONTAMENTO_VALE' ? (
                        <span className="text-purple-700 text-[10px]">Sem AG</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2 max-w-[290px]">
                      {r.contestavel ? (
                        <span className="text-amber-700 font-medium text-[11px]">
                          {r.motivoContestacao}
                        </span>
                      ) : (
                        <span className="text-muted-foreground text-[11px]">
                          {r.diagnosticoVale || r.justificativaVale || '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredByOs.length > 500 && (
              <p className="p-3 text-center text-xs text-muted-foreground border-t">
                Exibindo 500 de {filteredByOs.length} registros. Use a busca ou filtro de status para refinar.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        /* ── SUB-VISÃO 5: ESPELHO COMPLETO MOB DA VALE (34 COLUNAS) ── */
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold">
              Espelho Completo Importado — MOB da Vale (Solicitação × Baseline × Programação × Execução × Operação)
            </CardTitle>
            <CardDescription className="text-xs">
              Exibe lado a lado a duração de Solicitação [I], Baseline [L–N], Programação oficial [U–X], Execução [AA–AC]
              e nota da Operação [AG]
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-muted/60 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                  <th className="text-left px-3 py-2.5">OS</th>
                  <th className="text-center px-2 py-2.5">Tipo</th>
                  <th className="text-center px-2 py-2.5">Data Prog.</th>
                  <th className="text-right px-2 py-2.5" title="Coluna I — Duração Solicitação">
                    Solic. [I]
                  </th>
                  <th className="text-center px-2 py-2.5" title="Colunas V, W, X — Programação Oficial">
                    Programação [V–X]
                  </th>
                  <th className="text-left px-2.5 py-2.5 min-w-[240px]">Equipamento [Y]</th>
                  <th className="text-center px-2 py-2.5">Execução [AA–AC]</th>
                  <th className="text-right px-2 py-2.5">Exec. Rec.</th>
                  <th className="text-center px-2 py-2.5">Atend. [AD]</th>
                  <th className="text-right px-3 py-2.5">Aderência [AG]</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredBruto.slice(0, 500).map((v) => {
                  const solicDiff =
                    v.duracaoSolicMin !== undefined &&
                    Math.abs(v.duracaoSolicMin - v.duracaoProgMin) > 1;
                  return (
                    <tr key={v.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2 font-mono font-semibold">{v.os}</td>
                      <td className="px-2 py-2 text-center">
                        <Badge
                          variant="outline"
                          className={
                            v.tipo.toUpperCase() === 'EXTRA'
                              ? 'border-purple-500/40 text-purple-700 text-[10px]'
                              : 'text-[10px]'
                          }
                        >
                          {v.tipo}
                        </Badge>
                      </td>
                      <td className="px-2 py-2 text-center font-mono">
                        {formatIsoToBr(v.dataProg)}
                      </td>
                      <td
                        className={`px-2 py-2 text-right font-mono ${
                          solicDiff ? 'text-amber-600' : 'text-muted-foreground'
                        }`}
                        title={
                          solicDiff
                            ? 'O.S. fracionada no turno: Solicitação difere da Programação real'
                            : ''
                        }
                      >
                        {formatMinutesToHHMM(v.duracaoSolicMin ?? v.duracaoProgMin)}
                      </td>
                      <td className="px-2 py-2 text-center font-mono">
                        <span className="text-muted-foreground">
                          {v.horaInicioProg}–{v.horaFimProg}
                        </span>{' '}
                        <strong className="text-foreground">
                          ({formatMinutesToHHMM(v.duracaoProgMin)})
                        </strong>
                      </td>
                      <td className="px-2.5 py-2 font-medium">{v.linhaNomeCurto}</td>
                      <td className="px-2 py-2 text-center font-mono">
                        {v.inicioExec ? (
                          <>
                            <span className="text-muted-foreground">
                              {v.inicioExec}–{v.fimExec}
                            </span>{' '}
                            <span>({formatMinutesToHHMM(v.duracaoExecMin)})</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold text-emerald-700">
                        {formatMinutesToHHMM(v.execReconhecidaMin)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <Badge
                          variant="outline"
                          className={
                            v.classificacaoMob === 'SEM_APONTAMENTO_VALE'
                              ? 'border-purple-500/40 text-purple-700 text-[10px]'
                              : v.aderenciaStatus.toUpperCase() === 'NÃO'
                              ? 'border-destructive/40 text-destructive text-[10px]'
                              : v.aderenciaStatus.toUpperCase() === 'LIBERADA'
                              ? 'border-blue-500/40 text-blue-600 text-[10px]'
                              : 'border-emerald-500/40 text-emerald-700 text-[10px]'
                          }
                        >
                          {v.aderenciaStatus || 'Sim'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold">
                        {v.hasAgPreenchido ? (
                          <span
                            className={
                              v.aderenciaRatio < 0.95 ? 'text-destructive' : 'text-emerald-700'
                            }
                          >
                            {formatPct(v.aderenciaRatio)}
                          </span>
                        ) : (
                          <Badge className="bg-purple-500/15 text-purple-700 border-0 text-[10px]">
                            Sem AG
                          </Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredBruto.length > 500 && (
              <p className="p-3 text-center text-xs text-muted-foreground border-t">
                Exibindo 500 de {filteredBruto.length} linhas do MOB da Vale.
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
