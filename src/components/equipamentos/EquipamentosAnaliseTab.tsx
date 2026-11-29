import React, { useState, useMemo } from 'react';
import {
  BarChart3,
  AlertTriangle,
  Search,
  Download,
  FileText,
  Users,
  ArrowLeftRight,
  CheckCircle2,
  ShieldAlert,
  Wrench,
  Clock,
  Briefcase,
  Activity,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import PeriodFilter, { type PeriodRange } from '@/components/filters/PeriodFilter';
import {
  type EquipamentoReliabilityRow,
  type EquipamentoFalhaDetalhe,
  type FleetReliabilityDashboard,
  type OperadorAnaliseRow,
} from '@/lib/equipamentos-service';

interface EquipamentosAnaliseTabProps {
  period: PeriodRange;
  onChangePeriod: (r: PeriodRange) => void;
  dashboard: FleetReliabilityDashboard;
  medicaoCycleLabel?: string;
  onExportAnaliseExcel: () => void;
  onExportAnalisePdf: () => void;
}

function formatDateBr(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function fmtPct(v: number | null, dec = 1): string {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return `${v.toFixed(dec).replace('.', ',')}%`;
}

function fmtH(v: number, dec = 1): string {
  return `${(v || 0).toFixed(dec).replace('.', ',')}h`;
}

export function EquipamentosAnaliseTab({
  period,
  onChangePeriod,
  dashboard,
  medicaoCycleLabel,
  onExportAnaliseExcel,
  onExportAnalisePdf,
}: EquipamentosAnaliseTabProps) {
  const [subView, setSubView] = useState<'LADO_A_LADO' | 'OPERADORES' | 'GERENCIAL' | 'FALHAS'>(
    'LADO_A_LADO'
  );
  const [search, setSearch] = useState('');
  const [tipoFilter, setTipoFilter] = useState('ALL');
  const [setorFilter, setSetorFilter] = useState('ALL');
  const [origemDadosFilter, setOrigemDadosFilter] = useState<
    'ALL' | 'COM_MOVIMENTO' | 'AMBOS' | 'COM_FALHAS' | 'DIVERGENCIA_OP'
  >('COM_MOVIMENTO');
  const [sortBy, setSortBy] = useState<
    'DF_CCO_ASC' | 'DF_MED_ASC' | 'FALHAS_DESC' | 'LINHAS_DESC' | 'PLACA'
  >('FALHAS_DESC');

  // Modal de falhas apontadas (por placa ou por operador)
  const [falhasModalTitle, setFalhasModalTitle] = useState('');
  const [falhasModalSubtitle, setFalhasModalSubtitle] = useState('');
  const [falhasModalSummary, setFalhasModalSummary] = useState<{
    totalFalhas: number;
    horasParadas: number;
    dfCco: number | null;
    dfMed: number | null;
    mttr: number;
    mtbf: number;
  } | null>(null);
  const [falhasModalList, setFalhasModalList] = useState<EquipamentoFalhaDetalhe[]>([]);
  const [falhasModalOpen, setFalhasModalOpen] = useState(false);

  const openPlateFalhasModal = (row: EquipamentoReliabilityRow) => {
    setFalhasModalTitle(
      `Falhas Apontadas — ${row.equipamento.placa} (${row.equipamento.teTag || row.equipamento.tipoFamiliaCCO})`
    );
    setFalhasModalSubtitle(
      `${row.equipamento.tipoFamiliaCCO} • ${row.equipamento.modelo} • Período ${formatDateBr(period.start)} a ${formatDateBr(period.end)}`
    );
    setFalhasModalSummary({
      totalFalhas: row.qtdFalhas,
      horasParadas: row.horasParadaCorretiva,
      dfCco: row.dfPctCCO,
      dfMed: row.dfAtendimentoMedicaoPct,
      mttr: row.mttrHoras,
      mtbf: row.mtbfHoras,
    });
    setFalhasModalList(row.falhasDetalhadas);
    setFalhasModalOpen(true);
  };

  const openOperadorFalhasModal = (op: OperadorAnaliseRow) => {
    setFalhasModalTitle(`Falhas nos Turnos de ${op.operadorNome}`);
    setFalhasModalSubtitle(
      `Placas operadas: ${op.todasPlacas.join(', ') || '—'} • Período ${formatDateBr(period.start)} a ${formatDateBr(period.end)}`
    );
    setFalhasModalSummary({
      totalFalhas: op.qtdFalhasCCO,
      horasParadas: op.horasParadaCCO,
      dfCco: op.dfPctCCO,
      dfMed: op.dfPctMedicao,
      mttr: op.qtdFalhasCCO > 0 ? Number((op.horasParadaCCO / op.qtdFalhasCCO).toFixed(2)) : 0,
      mtbf:
        op.qtdFalhasCCO > 0
          ? Number((Math.max(0, op.horasProgCCO - op.horasParadaCCO) / op.qtdFalhasCCO).toFixed(1))
          : op.horasProgCCO,
    });
    setFalhasModalList(op.falhasDetalhadas);
    setFalhasModalOpen(true);
  };

  const tiposList = useMemo(
    () =>
      Array.from(
        new Set(dashboard.rows.map((r) => r.equipamento.tipoFamiliaCCO).filter(Boolean))
      ).sort(),
    [dashboard.rows]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toUpperCase();
    const list = dashboard.rows.filter((r) => {
      const eq = r.equipamento;
      if (eq.situacao === 'Inativo' || eq.statusAtual === 'INATIVO') return false;
      if (tipoFilter !== 'ALL' && eq.tipoFamiliaCCO !== tipoFilter) return false;
      if (setorFilter !== 'ALL' && (eq.setor || 'MFE') !== setorFilter) return false;

      if (
        origemDadosFilter === 'COM_MOVIMENTO' &&
        !r.hasCcoData &&
        !r.hasMedicaoData &&
        !r.operadorStatusDiario
      ) {
        return false;
      }
      if (origemDadosFilter === 'AMBOS' && (!r.hasCcoData || !r.hasMedicaoData)) return false;
      if (origemDadosFilter === 'COM_FALHAS' && r.qtdFalhas === 0 && r.horasPerdaMedicao === 0) {
        return false;
      }
      if (
        origemDadosFilter === 'DIVERGENCIA_OP' &&
        r.statusConferenciaOperador !== 'DIVERGENCIA' &&
        r.trocasOperadorNoPeriodo === 0
      ) {
        return false;
      }

      if (q) {
        const hay = `${eq.placa} ${eq.teTag} ${eq.tipoFamiliaCCO} ${eq.modelo} ${r.operadorStatusDiario} ${r.operadoresCCO.join(' ')} ${r.operadoresMedicao.join(' ')} ${r.qqpContratos.join(' ')}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'FALHAS_DESC') {
        return (
          b.qtdFalhas - a.qtdFalhas ||
          b.horasParadaCorretiva - a.horasParadaCorretiva ||
          b.linhasAtendimentoMedicao - a.linhasAtendimentoMedicao
        );
      }
      if (sortBy === 'DF_CCO_ASC') {
        const va = a.dfPctCCO ?? 999;
        const vb = b.dfPctCCO ?? 999;
        return va - vb || b.qtdFalhas - a.qtdFalhas;
      }
      if (sortBy === 'DF_MED_ASC') {
        const va = a.dfAtendimentoMedicaoPct ?? 999;
        const vb = b.dfAtendimentoMedicaoPct ?? 999;
        return va - vb || b.linhasAtendimentoMedicao - a.linhasAtendimentoMedicao;
      }
      if (sortBy === 'LINHAS_DESC') {
        return b.linhasAtendimentoMedicao - a.linhasAtendimentoMedicao || b.turnosOperadosCCO - a.turnosOperadosCCO;
      }
      return a.equipamento.placa.localeCompare(b.equipamento.placa);
    });
  }, [dashboard.rows, search, tipoFilter, setorFilter, origemDadosFilter, sortBy]);

  const filteredOperadores = useMemo(() => {
    const q = search.trim().toUpperCase();
    return dashboard.byOperador.filter((op) => {
      if (!q) return true;
      const hay = `${op.operadorNome} ${op.todasPlacas.join(' ')}`.toUpperCase();
      return hay.includes(q);
    });
  }, [dashboard.byOperador, search]);

  const filteredFalhas = useMemo(() => {
    const q = search.trim().toUpperCase();
    return dashboard.allFalhas.filter((f) => {
      if (tipoFilter !== 'ALL' && f.tipoFamiliaCCO !== tipoFilter) return false;
      if (setorFilter !== 'ALL' && (f.setor || 'MFE') !== setorFilter) return false;
      if (q) {
        const hay = `${f.placa} ${f.teTag} ${f.tipoFamiliaCCO} ${f.servicoDefeito} ${f.tipoManutencao} ${f.operadorResponsavel} ${f.ordemServico} ${f.localDetalhe} ${f.solucaoAcao}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dashboard.allFalhas, tipoFilter, setorFilter, search]);

  const chartByTipoData = useMemo(
    () =>
      dashboard.byTipo
        .filter((g) => g.turnosCCO > 0 || g.linhasMedicao > 0)
        .map((g) => ({
          chave: g.chave,
          dfCco: g.dfCcoPct ?? 0,
          dfMedicao: g.dfMedicaoPct ?? 0,
          mttrHoras: g.mttrHoras,
          mtbfHoras: g.mtbfHoras,
        })),
    [dashboard.byTipo]
  );

  const { kpis } = dashboard;

  return (
    <div className="space-y-4">
      {/* Barra superior: Período + Visões + Relatórios Executivos de DF Gestão de Frotas */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-card border border-border rounded-xl p-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            size="sm"
            variant={subView === 'LADO_A_LADO' ? 'default' : 'ghost'}
            className="h-8 text-xs gap-1.5"
            onClick={() => setSubView('LADO_A_LADO')}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Lado a Lado: CCO × Medição
          </Button>
          <Button
            size="sm"
            variant={subView === 'OPERADORES' ? 'default' : 'ghost'}
            className="h-8 text-xs gap-1.5"
            onClick={() => setSubView('OPERADORES')}
          >
            <Users className="w-3.5 h-3.5" />
            Operadores &amp; Falhas Operacionais
            {kpis.divergenciasOperadorCount > 0 && (
              <Badge
                variant="outline"
                className="ml-0.5 text-[10px] py-0 px-1.5 border-amber-500/50 bg-amber-500/15 text-amber-800"
              >
                {kpis.divergenciasOperadorCount}
              </Badge>
            )}
          </Button>
          <Button
            size="sm"
            variant={subView === 'GERENCIAL' ? 'default' : 'ghost'}
            className="h-8 text-xs gap-1.5"
            onClick={() => setSubView('GERENCIAL')}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            DF por Tipo, Turno &amp; Contratos
          </Button>
          <Button
            size="sm"
            variant={subView === 'FALHAS' ? 'default' : 'ghost'}
            className="h-8 text-xs gap-1.5"
            onClick={() => setSubView('FALHAS')}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-destructive" />
            Falhas Apontadas ({dashboard.allFalhas.length})
          </Button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <PeriodFilter value={period} onChange={onChangePeriod} />
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs gap-1.5 border-emerald-600/40 text-emerald-700 hover:bg-emerald-50"
            onClick={onExportAnaliseExcel}
          >
            <Download className="w-3.5 h-3.5" />
            Excel DF Frota
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs gap-1.5 border-blue-700/40 text-blue-800 hover:bg-blue-50"
            onClick={onExportAnalisePdf}
          >
            <FileText className="w-3.5 h-3.5" />
            PDF DF Frota
          </Button>
        </div>
      </div>

      {/* KPIs LADO A LADO: PILAR CCO | PILAR MEDIÇÃO | FALHAS/MTTR/MTBF | OPERADORES */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Pilar 1: Operação CCO */}
        <Card className="border-blue-600/35 bg-blue-500/5">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-extrabold uppercase text-blue-800 tracking-wide">
                Pilar 1 • Operação CCO
              </p>
              <Activity className="w-4 h-4 text-blue-600" />
            </div>
            <p
              className={`text-2xl font-extrabold mt-1 ${
                kpis.dfMediaCcoPct !== null && kpis.dfMediaCcoPct < 95
                  ? 'text-destructive'
                  : 'text-blue-800'
              }`}
            >
              {fmtPct(kpis.dfMediaCcoPct, 2)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {kpis.totalTurnosCCO} turnos CCO • {fmtH(kpis.totalHorasCorretivaPeriodo)} parada
            </p>
          </CardContent>
        </Card>

        {/* Pilar 2: Medição Porto (Demanda de Atendimento) */}
        <Card className="border-emerald-600/35 bg-emerald-500/5">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-extrabold uppercase text-emerald-800 tracking-wide">
                Pilar 2 • Medição Porto
              </p>
              <Briefcase className="w-4 h-4 text-emerald-600" />
            </div>
            <p
              className={`text-2xl font-extrabold mt-1 ${
                kpis.dfMediaMedicaoPct !== null && kpis.dfMediaMedicaoPct < 95
                  ? 'text-destructive'
                  : 'text-emerald-700'
              }`}
            >
              {fmtPct(kpis.dfMediaMedicaoPct, 2)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {kpis.totalLinhasMedicao} linhas • {fmtH(kpis.totalHorasExecutadasMedicao)} /{' '}
              {fmtH(kpis.totalHorasDemandaMedicao)}
            </p>
          </CardContent>
        </Card>

        {/* Confiabilidade CCO: Falhas, MTTR & MTBF */}
        <Card
          className="cursor-pointer hover:border-destructive/50 transition-colors"
          onClick={() => setSubView('FALHAS')}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-extrabold uppercase text-muted-foreground tracking-wide">
                Falhas CCO • MTTR / MTBF
              </p>
              <Wrench className="w-4 h-4 text-destructive" />
            </div>
            <p className="text-2xl font-extrabold text-destructive mt-1">
              {kpis.totalFalhasPeriodo}
              <span className="text-xs font-semibold text-muted-foreground ml-1.5">falhas</span>
            </p>
            <p className="text-[11px] text-muted-foreground">
              MTTR <strong className="text-amber-700">{fmtH(kpis.mttrMedioHoras, 2)}</strong> • MTBF{' '}
              <strong className="text-blue-700">{fmtH(kpis.mtbfMedioHoras, 1)}</strong>
            </p>
          </CardContent>
        </Card>

        {/* Conferência de Operadores & Falhas Operacionais */}
        <Card
          className={`cursor-pointer transition-colors ${
            kpis.divergenciasOperadorCount > 0 || kpis.alertasFalhaOperacionalCount > 0
              ? 'border-amber-500/45 bg-amber-500/5 hover:border-amber-600'
              : 'hover:border-primary/40'
          }`}
          onClick={() => setSubView('OPERADORES')}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-extrabold uppercase text-amber-800 tracking-wide">
                Auditoria Operadores
              </p>
              <ShieldAlert className="w-4 h-4 text-amber-600" />
            </div>
            <p
              className={`text-2xl font-extrabold mt-1 ${
                kpis.divergenciasOperadorCount > 0 ? 'text-amber-700' : 'text-emerald-600'
              }`}
            >
              {kpis.divergenciasOperadorCount}
              <span className="text-xs font-semibold text-muted-foreground ml-1.5">diverg.</span>
            </p>
            <p className="text-[11px] text-muted-foreground">
              {kpis.alertasFalhaOperacionalCount} alerta(s) c/ falha • {kpis.trocasOperadorPeriodo}{' '}
              troca(s)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filtros comuns */}
      {(subView === 'LADO_A_LADO' || subView === 'OPERADORES' || subView === 'FALHAS') && (
        <Card>
          <CardContent className="p-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  subView === 'OPERADORES'
                    ? 'Buscar colaborador ou placa...'
                    : 'Buscar placa, TE+TAG, tipo, operador, contrato QQP, defeito...'
                }
                className="pl-9 h-9 text-xs"
              />
            </div>

            {subView !== 'OPERADORES' && (
              <>
                <Select value={tipoFilter} onValueChange={setTipoFilter}>
                  <SelectTrigger className="w-[175px] h-9 text-xs">
                    <SelectValue placeholder="Tipo Equip." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos os Tipos</SelectItem>
                    {tiposList.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={setorFilter} onValueChange={setSetorFilter}>
                  <SelectTrigger className="w-[115px] h-9 text-xs">
                    <SelectValue placeholder="Setor" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos Set.</SelectItem>
                    <SelectItem value="MFE">MFE</SelectItem>
                    <SelectItem value="TPM">TPM</SelectItem>
                    <SelectItem value="EXTRA">EXTRA</SelectItem>
                  </SelectContent>
                </Select>
              </>
            )}

            {subView === 'LADO_A_LADO' && (
              <>
                <Select
                  value={origemDadosFilter}
                  onValueChange={(v) => setOrigemDadosFilter(v as typeof origemDadosFilter)}
                >
                  <SelectTrigger className="w-[195px] h-9 text-xs">
                    <SelectValue placeholder="Exibição" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="COM_MOVIMENTO">Com Apontamento / Operador</SelectItem>
                    <SelectItem value="ALL">Toda a Frota Ativa</SelectItem>
                    <SelectItem value="AMBOS">Somente com CCO + Medição</SelectItem>
                    <SelectItem value="COM_FALHAS">Com Falhas ou Perdas</SelectItem>
                    <SelectItem value="DIVERGENCIA_OP">Divergência / Troca Operador</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
                  <SelectTrigger className="w-[175px] h-9 text-xs">
                    <SelectValue placeholder="Ordenar por" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FALHAS_DESC">Mais Falhas CCO</SelectItem>
                    <SelectItem value="DF_CCO_ASC">Menor DF % CCO</SelectItem>
                    <SelectItem value="DF_MED_ASC">Menor DF % Medição</SelectItem>
                    <SelectItem value="LINHAS_DESC">Maior Demanda Medição</SelectItem>
                    <SelectItem value="PLACA">Placa (A-Z)</SelectItem>
                  </SelectContent>
                </Select>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* VISÃO 1: COMPARATIVO LADO A LADO — OPERAÇÃO CCO × MEDIÇÃO PORTO        */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {subView === 'LADO_A_LADO' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center justify-between flex-wrap gap-2">
              <span>
                Comparativo Lado a Lado por Placa — Operação CCO × Medição Porto ({filteredRows.length} placas)
              </span>
              <span className="text-[11px] font-normal text-muted-foreground">
                Esquerda (azul): paradas e falhas do CCO • Direita (verde): demanda e aderência de atendimento da Medição
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                {/* Cabeçalho Agrupado Lado a Lado */}
                <tr className="border-y border-border text-[10px] font-extrabold uppercase tracking-wider">
                  <th
                    colSpan={2}
                    className="text-left px-3 py-1.5 bg-slate-100/90 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-r border-border"
                  >
                    Equipamento (Frota Porto)
                  </th>
                  <th
                    colSpan={6}
                    className="text-center px-2 py-1.5 bg-blue-600/15 text-blue-900 dark:text-blue-200 border-r border-border"
                  >
                    OPERAÇÃO CCO — Paradas, Falhas &amp; Confiabilidade por Placa
                  </th>
                  <th
                    colSpan={5}
                    className="text-center px-2 py-1.5 bg-emerald-600/15 text-emerald-900 dark:text-emerald-200 border-r border-border"
                  >
                    MEDIÇÃO PORTO — Demanda &amp; Atendimento por Placa
                  </th>
                  <th
                    colSpan={1}
                    className="text-center px-2 py-1.5 bg-amber-500/15 text-amber-900 dark:text-amber-200"
                  >
                    Operador (3 Fontes)
                  </th>
                </tr>
                <tr className="bg-muted/70 border-b border-border text-[10px] font-bold text-muted-foreground uppercase">
                  <th className="text-left px-3 py-2">Placa / TE+TAG</th>
                  <th className="text-left px-2 py-2 border-r border-border">Tipo / Setor</th>
                  {/* CCO */}
                  <th className="text-center px-2 py-2 bg-blue-500/5">Turnos</th>
                  <th className="text-right px-2 py-2 bg-blue-500/5">H. Parada</th>
                  <th className="text-center px-2 py-2 bg-blue-500/5">Falhas</th>
                  <th className="text-right px-2 py-2 bg-blue-500/5">DF % CCO</th>
                  <th className="text-right px-2 py-2 bg-blue-500/5">MTTR</th>
                  <th className="text-right px-2 py-2 bg-blue-500/5 border-r border-border">MTBF</th>
                  {/* Medição */}
                  <th className="text-center px-2 py-2 bg-emerald-500/5">Linhas</th>
                  <th className="text-right px-2 py-2 bg-emerald-500/5">Demanda</th>
                  <th className="text-right px-2 py-2 bg-emerald-500/5">Atendido</th>
                  <th className="text-right px-2 py-2 bg-emerald-500/5">Perdas</th>
                  <th className="text-right px-2 py-2 bg-emerald-500/5 border-r border-border">
                    DF % Med.
                  </th>
                  {/* Conferência Operador */}
                  <th className="text-left px-2.5 py-2 bg-amber-500/5">Conferência Nomes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="py-10 text-center text-muted-foreground">
                      Nenhum equipamento encontrado para os filtros selecionados. Altere o filtro para &quot;Toda a Frota Ativa&quot; ou ajuste o período.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => {
                    const eq = row.equipamento;
                    return (
                      <tr
                        key={eq.id}
                        className={`hover:bg-muted/35 transition-colors ${
                          row.alertaFalhaOperacional ? 'bg-amber-500/5' : ''
                        }`}
                      >
                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className="font-mono font-bold text-foreground">{eq.placa}</div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            {eq.teTag || eq.tag || '—'}
                          </div>
                        </td>
                        <td className="px-2 py-2 border-r border-border/60">
                          <div className="font-semibold text-foreground leading-tight">
                            {eq.tipoFamiliaCCO}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {eq.setor || 'MFE'} • {eq.modelo}
                          </div>
                        </td>

                        {/* PILAR 1: CCO */}
                        <td className="px-2 py-2 text-center font-mono bg-blue-500/[0.02]">
                          {row.turnosOperadosCCO > 0 ? row.turnosOperadosCCO : '—'}
                        </td>
                        <td className="px-2 py-2 text-right font-mono bg-blue-500/[0.02]">
                          {row.horasParadaCorretiva > 0 ? (
                            <span className="text-destructive font-semibold">
                              {fmtH(row.horasParadaCorretiva, 1)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">0,0h</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center bg-blue-500/[0.02]">
                          {row.qtdFalhas > 0 ? (
                            <button
                              type="button"
                              onClick={() => openPlateFalhasModal(row)}
                              title="Clique para visualizar todas as falhas apontadas desta placa"
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-destructive/15 text-destructive hover:bg-destructive hover:text-white transition-colors cursor-pointer font-mono font-bold text-xs"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              {row.qtdFalhas}
                            </button>
                          ) : (
                            <span className="text-muted-foreground font-mono">0</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right bg-blue-500/[0.02]">
                          {row.dfPctCCO !== null ? (
                            <span
                              className={`font-mono font-bold px-1.5 py-0.5 rounded ${
                                row.dfPctCCO < 95
                                  ? 'bg-destructive/15 text-destructive'
                                  : 'bg-blue-500/15 text-blue-800'
                              }`}
                            >
                              {fmtPct(row.dfPctCCO, 1)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-amber-700 bg-blue-500/[0.02]">
                          {row.mttrHoras > 0 ? fmtH(row.mttrHoras, 2) : '—'}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-blue-700 bg-blue-500/[0.02] border-r border-border/60">
                          {row.hasCcoData ? fmtH(row.mtbfHoras, 1) : '—'}
                        </td>

                        {/* PILAR 2: MEDIÇÃO PORTO */}
                        <td className="px-2 py-2 text-center font-mono bg-emerald-500/[0.02]">
                          {row.linhasAtendimentoMedicao > 0 ? (
                            <div>
                              <span className="font-bold text-foreground">
                                {row.linhasAtendimentoMedicao}
                              </span>
                              <span className="block text-[9px] text-muted-foreground">
                                {row.diasAtendidosMedicao}d
                              </span>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono bg-emerald-500/[0.02]">
                          {row.hasMedicaoData ? fmtH(row.horasDemandaMedicao, 1) : '—'}
                        </td>
                        <td className="px-2 py-2 text-right font-mono bg-emerald-500/[0.02]">
                          {row.hasMedicaoData ? fmtH(row.horasExecutadasMedicao, 1) : '—'}
                        </td>
                        <td className="px-2 py-2 text-right font-mono bg-emerald-500/[0.02]">
                          {row.horasPerdaMedicao > 0 ? (
                            <span className="text-destructive font-semibold">
                              {fmtH(row.horasPerdaMedicao, 1)}
                            </span>
                          ) : row.hasMedicaoData ? (
                            <span className="text-muted-foreground">0,0h</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right bg-emerald-500/[0.02] border-r border-border/60">
                          {row.dfAtendimentoMedicaoPct !== null ? (
                            <span
                              className={`font-mono font-bold px-1.5 py-0.5 rounded ${
                                row.dfAtendimentoMedicaoPct < 95
                                  ? 'bg-destructive/15 text-destructive'
                                  : 'bg-emerald-500/15 text-emerald-700'
                              }`}
                            >
                              {fmtPct(row.dfAtendimentoMedicaoPct, 1)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>

                        {/* CONFERÊNCIA OPERADOR */}
                        <td className="px-2.5 py-2 bg-amber-500/[0.02] max-w-[200px]">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1 flex-wrap">
                              {row.statusConferenciaOperador === 'DIVERGENCIA' && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] py-0 px-1.5 border-destructive/40 bg-destructive/10 text-destructive font-bold"
                                >
                                  DIVERGENTE
                                </Badge>
                              )}
                              {row.statusConferenciaOperador === 'TROCA_REGISTRADA' && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] py-0 px-1.5 border-amber-500/40 bg-amber-500/10 text-amber-800 font-bold"
                                >
                                  TROCA ({row.trocasOperadorNoPeriodo})
                                </Badge>
                              )}
                              {row.statusConferenciaOperador === 'CONFORME' && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] py-0 px-1.5 border-emerald-500/40 bg-emerald-500/10 text-emerald-700 font-bold"
                                >
                                  CONFORME
                                </Badge>
                              )}
                              {row.alertaFalhaOperacional && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] py-0 px-1 border-amber-600/50 bg-amber-500/20 text-amber-900 font-bold"
                                >
                                  Falha Op.
                                </Badge>
                              )}
                            </div>
                            <p
                              className="text-[10px] text-muted-foreground truncate"
                              title={row.detalheConferenciaOperador}
                            >
                              {row.operadorStatusDiario ||
                                row.operadoresCCO[0] ||
                                row.operadoresMedicao[0] ||
                                'Sem operador'}
                            </p>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* VISÃO 2: CONFERÊNCIA DE OPERADORES (3 FONTES) & FALHAS OPERACIONAIS    */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {subView === 'OPERADORES' && (
        <div className="space-y-4">
          {/* Tabela 2A: Cruzamento Placa x 3 Fontes (Status Diário | CCO | Medição) */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-amber-600" />
                Conferência de Nomes por Placa (Atualização Diária × CCO × Medição)
              </CardTitle>
              <CardDescription className="text-xs">
                Identifica divergências ou trocas de operador entre as fontes do sistema e cruza com as falhas apontadas para detectar falhas operacionais
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-muted/70 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                    <th className="text-left px-3 py-2.5">Placa / Tipo</th>
                    <th className="text-left px-2.5 py-2.5 bg-blue-500/5">Status Diário (Alocado)</th>
                    <th className="text-left px-2.5 py-2.5 bg-indigo-500/5">Apontamento CCO</th>
                    <th className="text-left px-2.5 py-2.5 bg-emerald-500/5">Medição Porto (BD)</th>
                    <th className="text-center px-2.5 py-2.5">Conferência</th>
                    <th className="text-center px-2.5 py-2.5">Falhas CCO</th>
                    <th className="text-left px-3 py-2.5">Diagnóstico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {dashboard.rows
                    .filter((r) => {
                      if (
                        r.equipamento.situacao === 'Inativo' ||
                        r.equipamento.statusAtual === 'INATIVO'
                      ) {
                        return false;
                      }
                      const hasAny =
                        Boolean(r.operadorStatusDiario) ||
                        r.operadoresCCO.length > 0 ||
                        r.operadoresMedicao.length > 0;
                      if (!hasAny) return false;
                      const q = search.trim().toUpperCase();
                      if (!q) return true;
                      return `${r.equipamento.placa} ${r.equipamento.tipoFamiliaCCO} ${r.operadorStatusDiario} ${r.operadoresCCO.join(' ')} ${r.operadoresMedicao.join(' ')}`
                        .toUpperCase()
                        .includes(q);
                    })
                    .sort((a, b) => {
                      const rank = (s: string) =>
                        s === 'DIVERGENCIA' ? 0 : s === 'TROCA_REGISTRADA' ? 1 : 2;
                      return (
                        rank(a.statusConferenciaOperador) - rank(b.statusConferenciaOperador) ||
                        b.qtdFalhas - a.qtdFalhas
                      );
                    })
                    .map((r) => (
                      <tr
                        key={r.equipamento.id}
                        className={`hover:bg-muted/35 ${
                          r.statusConferenciaOperador === 'DIVERGENCIA' ? 'bg-destructive/5' : ''
                        }`}
                      >
                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className="font-mono font-bold">{r.equipamento.placa}</div>
                          <div className="text-[10px] text-muted-foreground">
                            {r.equipamento.tipoFamiliaCCO}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 bg-blue-500/[0.02]">
                          {r.operadorStatusDiario ? (
                            <span className="font-semibold text-foreground">
                              {r.operadorStatusDiario}
                            </span>
                          ) : (
                            <span className="text-muted-foreground italic">Não definido</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 bg-indigo-500/[0.02]">
                          {r.operadoresCCO.length > 0 ? (
                            <span className="font-medium text-foreground">
                              {r.operadoresCCO.join(', ')}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 bg-emerald-500/[0.02]">
                          {r.operadoresMedicao.length > 0 ? (
                            <span className="font-medium text-foreground">
                              {r.operadoresMedicao.join(', ')}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-center whitespace-nowrap">
                          {r.statusConferenciaOperador === 'DIVERGENCIA' ? (
                            <Badge
                              variant="outline"
                              className="border-destructive/40 bg-destructive/15 text-destructive text-[10px] font-bold"
                            >
                              DIVERGÊNCIA
                            </Badge>
                          ) : r.statusConferenciaOperador === 'TROCA_REGISTRADA' ? (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/15 text-amber-800 text-[10px] font-bold"
                            >
                              TROCA ({r.trocasOperadorNoPeriodo})
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 text-[10px] font-bold"
                            >
                              <CheckCircle2 className="w-3 h-3 mr-1" />
                              CONFORME
                            </Badge>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-center">
                          {r.qtdFalhas > 0 ? (
                            <button
                              type="button"
                              onClick={() => openPlateFalhasModal(r)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-destructive/15 text-destructive hover:bg-destructive hover:text-white font-mono font-bold text-xs cursor-pointer"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              {r.qtdFalhas}
                            </button>
                          ) : (
                            <span className="text-muted-foreground font-mono">0</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-muted-foreground max-w-[280px]">
                          {r.detalheConferenciaOperador}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Tabela 2B: Desempenho & Falhas Operacionais por Colaborador */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" />
                Ranking por Colaborador / Operador — Falhas &amp; Placas Operadas ({filteredOperadores.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Agrupa turnos CCO, linhas da Medição e falhas apontadas por colaborador para apoiar ações de treinamento e redução de falhas operacionais
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-muted/70 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                    <th className="text-left px-3 py-2.5">Colaborador / Operador</th>
                    <th className="text-left px-2.5 py-2.5">Placas Operadas</th>
                    <th className="text-center px-2 py-2.5">Turnos CCO</th>
                    <th className="text-center px-2 py-2.5">Falhas CCO</th>
                    <th className="text-right px-2 py-2.5">H. Parada CCO</th>
                    <th className="text-right px-2 py-2.5">DF % CCO</th>
                    <th className="text-center px-2 py-2.5">Linhas Med.</th>
                    <th className="text-right px-2 py-2.5">Perdas Med.</th>
                    <th className="text-right px-2 py-2.5">DF % Med.</th>
                    <th className="text-center px-3 py-2.5">Diverg.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredOperadores.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-muted-foreground">
                        Nenhum colaborador vinculado no período selecionado. Atribua colaboradores na aba Status, no CCO ou na Medição Porto.
                      </td>
                    </tr>
                  ) : (
                    filteredOperadores.map((op) => (
                      <tr key={op.operadorNome} className="hover:bg-muted/35">
                        <td className="px-3 py-2 font-bold text-foreground">{op.operadorNome}</td>
                        <td className="px-2.5 py-2">
                          <div className="flex flex-wrap gap-1">
                            {op.todasPlacas.slice(0, 6).map((p) => (
                              <Badge key={p} variant="secondary" className="font-mono text-[10px] py-0">
                                {p}
                              </Badge>
                            ))}
                            {op.todasPlacas.length > 6 && (
                              <span className="text-[10px] text-muted-foreground">
                                +{op.todasPlacas.length - 6}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-center font-mono">
                          {op.turnosCCO || '—'}
                        </td>
                        <td className="px-2 py-2 text-center">
                          {op.qtdFalhasCCO > 0 ? (
                            <button
                              type="button"
                              onClick={() => openOperadorFalhasModal(op)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-destructive/15 text-destructive hover:bg-destructive hover:text-white font-mono font-bold text-xs cursor-pointer"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              {op.qtdFalhasCCO}
                            </button>
                          ) : (
                            <span className="text-muted-foreground font-mono">0</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-destructive">
                          {op.horasParadaCCO > 0 ? fmtH(op.horasParadaCCO, 1) : '0,0h'}
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold">
                          <span
                            className={
                              op.dfPctCCO !== null && op.dfPctCCO < 95
                                ? 'text-destructive'
                                : 'text-blue-700'
                            }
                          >
                            {fmtPct(op.dfPctCCO, 1)}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-center font-mono">
                          {op.linhasMedicao || '—'}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">
                          {op.horasPerdaMedicao > 0 ? (
                            <span className="text-destructive">{fmtH(op.horasPerdaMedicao, 1)}</span>
                          ) : (
                            '0,0h'
                          )}
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold">
                          <span
                            className={
                              op.dfPctMedicao !== null && op.dfPctMedicao < 95
                                ? 'text-destructive'
                                : 'text-emerald-700'
                            }
                          >
                            {fmtPct(op.dfPctMedicao, 1)}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          {op.divergenciasDetectadas > 0 ? (
                            <Badge
                              variant="outline"
                              className="border-amber-500/50 bg-amber-500/15 text-amber-800 text-[10px] font-bold"
                            >
                              {op.divergenciasDetectadas}
                            </Badge>
                          ) : (
                            <span className="text-emerald-600 font-bold text-[11px]">OK</span>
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
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* VISÃO 3: GRÁFICOS & VISÃO GERENCIAL (TIPO, TURNO, SETOR & CONTRATOS)   */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {subView === 'GERENCIAL' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold">
                  DF % Lado a Lado por Tipo: Operação CCO × Medição Porto
                </CardTitle>
                <CardDescription className="text-xs">
                  Linha tracejada vermelha indica a meta contratual de 95%
                </CardDescription>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartByTipoData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 38 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis
                      dataKey="chave"
                      tick={{ fontSize: 10 }}
                      angle={-25}
                      textAnchor="end"
                      interval={0}
                    />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} unit="%" />
                    <Tooltip
                      formatter={(val: number, name: string) => [
                        `${Number(val).toFixed(2)}%`,
                        name,
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <ReferenceLine y={95} stroke="#ef4444" strokeDasharray="4 4" />
                    <Bar dataKey="dfCco" name="DF % CCO" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar
                      dataKey="dfMedicao"
                      name="DF % Medição"
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold">
                  MTTR (Reparo) × MTBF (Entre Falhas) — Operação CCO
                </CardTitle>
                <CardDescription className="text-xs">
                  Menor MTTR e maior MTBF indicam maior confiabilidade operacional da família
                </CardDescription>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartByTipoData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 38 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis
                      dataKey="chave"
                      tick={{ fontSize: 10 }}
                      angle={-25}
                      textAnchor="end"
                      interval={0}
                    />
                    <YAxis tick={{ fontSize: 10 }} unit="h" />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="mtbfHoras" name="MTBF (h)" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="mttrHoras" name="MTTR (h)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          {/* Resumo por Tipo & por Setor/Turno */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold">
                  Resumo por Tipo de Equipamento (CCO × Medição)
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-muted/70 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                      <th className="text-left px-3 py-2">Tipo</th>
                      <th className="text-center px-2 py-2">Frota</th>
                      <th className="text-right px-2 py-2 bg-blue-500/5">DF CCO</th>
                      <th className="text-center px-2 py-2 bg-blue-500/5">Falhas</th>
                      <th className="text-right px-2 py-2 bg-blue-500/5">MTTR</th>
                      <th className="text-center px-2 py-2 bg-emerald-500/5">Linhas Med.</th>
                      <th className="text-right px-3 py-2 bg-emerald-500/5">DF Med.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {dashboard.byTipo.map((g) => (
                      <tr key={g.chave} className="hover:bg-muted/30">
                        <td className="px-3 py-2 font-semibold">{g.chave}</td>
                        <td className="px-2 py-2 text-center font-mono">{g.qtdEquipamentos}</td>
                        <td className="px-2 py-2 text-right font-mono font-bold bg-blue-500/[0.02]">
                          <span
                            className={
                              g.dfCcoPct !== null && g.dfCcoPct < 95
                                ? 'text-destructive'
                                : 'text-blue-700'
                            }
                          >
                            {fmtPct(g.dfCcoPct, 1)}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-center font-mono text-destructive bg-blue-500/[0.02]">
                          {g.qtdFalhas}
                        </td>
                        <td className="px-2 py-2 text-right font-mono bg-blue-500/[0.02]">
                          {g.mttrHoras > 0 ? fmtH(g.mttrHoras, 2) : '—'}
                        </td>
                        <td className="px-2 py-2 text-center font-mono bg-emerald-500/[0.02]">
                          {g.linhasMedicao || '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold bg-emerald-500/[0.02]">
                          <span
                            className={
                              g.dfMedicaoPct !== null && g.dfMedicaoPct < 95
                                ? 'text-destructive'
                                : 'text-emerald-700'
                            }
                          >
                            {fmtPct(g.dfMedicaoPct, 1)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold">
                  Resumo por Setor &amp; Turno (CCO × Medição)
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-muted/70 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                      <th className="text-left px-3 py-2">Setor / Turno</th>
                      <th className="text-center px-2 py-2">Frota</th>
                      <th className="text-right px-2 py-2 bg-blue-500/5">DF CCO</th>
                      <th className="text-center px-2 py-2 bg-blue-500/5">Falhas</th>
                      <th className="text-center px-2 py-2 bg-emerald-500/5">Linhas Med.</th>
                      <th className="text-right px-3 py-2 bg-emerald-500/5">DF Med.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {[
                      ...dashboard.bySetor.map((g) => ({ ...g, label: `Setor: ${g.chave}` })),
                      ...dashboard.byTurno.map((g) => ({ ...g, label: `Turno: ${g.chave}` })),
                    ].map((g) => (
                      <tr key={g.label} className="hover:bg-muted/30">
                        <td className="px-3 py-2 font-semibold">{g.label}</td>
                        <td className="px-2 py-2 text-center font-mono">{g.qtdEquipamentos}</td>
                        <td className="px-2 py-2 text-right font-mono font-bold bg-blue-500/[0.02]">
                          <span
                            className={
                              g.dfCcoPct !== null && g.dfCcoPct < 95
                                ? 'text-destructive'
                                : 'text-blue-700'
                            }
                          >
                            {fmtPct(g.dfCcoPct, 1)}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-center font-mono text-destructive bg-blue-500/[0.02]">
                          {g.qtdFalhas}
                        </td>
                        <td className="px-2 py-2 text-center font-mono bg-emerald-500/[0.02]">
                          {g.linhasMedicao || '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold bg-emerald-500/[0.02]">
                          <span
                            className={
                              g.dfMedicaoPct !== null && g.dfMedicaoPct < 95
                                ? 'text-destructive'
                                : 'text-emerald-700'
                            }
                          >
                            {fmtPct(g.dfMedicaoPct, 1)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>

          {/* Linhas Contratuais QQP (Medição Porto × CCO) */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-primary" />
                Análise por Linha Contratual (QQP Medição Porto × CCO)
              </CardTitle>
              <CardDescription className="text-xs">
                Cruza a aderência operacional das linhas contratuais da Medição Porto com as placas alocadas e falhas do CCO
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-muted/70 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                    <th className="text-left px-3 py-2">Linha Contratual (QQP)</th>
                    <th className="text-center px-2 py-2">Frente / Turno</th>
                    <th className="text-left px-2 py-2">Placas Alocadas</th>
                    <th className="text-center px-2 py-2">Linhas Med.</th>
                    <th className="text-right px-2 py-2">H. Meta</th>
                    <th className="text-right px-2 py-2">H. Trabalhadas</th>
                    <th className="text-right px-2 py-2">DF Contrato</th>
                    <th className="text-right px-2 py-2">DF CCO Placas</th>
                    <th className="text-center px-3 py-2">Falhas CCO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {dashboard.byContratoQqp.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-muted-foreground">
                        Importe ou lance os dados na aba Medição Porto para visualizar a análise por linha contratual QQP.
                      </td>
                    </tr>
                  ) : (
                    dashboard.byContratoQqp
                      .filter((c) => c.linhasMedicao > 0 || c.horasTrabalhadasMedicao > 0)
                      .map((c) => (
                        <tr key={c.tipoQqp} className="hover:bg-muted/30">
                          <td className="px-3 py-2 font-semibold text-foreground max-w-[270px] truncate" title={c.tipoQqp}>
                            {c.tipoQqp}
                          </td>
                          <td className="px-2 py-2 text-center font-mono whitespace-nowrap">
                            {c.frente} • {c.turno}
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex flex-wrap gap-1">
                              {c.placasAlocadas.length > 0 ? (
                                c.placasAlocadas.map((p) => (
                                  <Badge key={p} variant="secondary" className="font-mono text-[10px] py-0">
                                    {p}
                                  </Badge>
                                ))
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-center font-mono">{c.linhasMedicao}</td>
                          <td className="px-2 py-2 text-right font-mono text-muted-foreground">
                            {fmtH(c.horasMetaContrato, 1)}
                          </td>
                          <td className="px-2 py-2 text-right font-mono font-semibold">
                            {fmtH(c.horasTrabalhadasMedicao, 1)}
                          </td>
                          <td className="px-2 py-2 text-right font-mono font-bold">
                            <span
                              className={
                                c.dfContratoMedicaoPct < 95 ? 'text-destructive' : 'text-emerald-700'
                              }
                            >
                              {fmtPct(c.dfContratoMedicaoPct, 2)}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right font-mono font-bold">
                            <span
                              className={
                                c.dfCcoPct !== null && c.dfCcoPct < 95
                                  ? 'text-destructive'
                                  : 'text-blue-700'
                              }
                            >
                              {fmtPct(c.dfCcoPct, 1)}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-center font-mono text-destructive font-bold">
                            {c.falhasCCO}
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* VISÃO 4: TODAS AS FALHAS APONTADAS NO PERÍODO                          */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {subView === 'FALHAS' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-destructive" />
              Falhas Apontadas no Período ({filteredFalhas.length} ocorrências)
            </CardTitle>
            <CardDescription className="text-xs">
              Detalhamento completo das paradas corretivas e atrasos/indisponibilidades registradas no CCO
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-muted/70 border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                  <th className="text-center px-3 py-2.5">Data</th>
                  <th className="text-left px-2.5 py-2.5">Placa / Equipamento</th>
                  <th className="text-center px-2 py-2.5">Origem</th>
                  <th className="text-center px-2 py-2.5">Horário</th>
                  <th className="text-right px-2 py-2.5">Duração</th>
                  <th className="text-left px-2.5 py-2.5">Falha / Defeito / Serviço</th>
                  <th className="text-center px-2 py-2.5">Local</th>
                  <th className="text-left px-2.5 py-2.5">Operador</th>
                  <th className="text-left px-3 py-2.5">Solução / Plano de Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredFalhas.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-muted-foreground">
                      Nenhuma falha apontada encontrada para os filtros e período selecionados.
                    </td>
                  </tr>
                ) : (
                  filteredFalhas.map((f) => (
                    <tr
                      key={f.id}
                      className={`hover:bg-muted/35 ${f.emAberto ? 'bg-destructive/5' : ''}`}
                    >
                      <td className="px-3 py-2 text-center font-mono whitespace-nowrap">
                        <div>{formatDateBr(f.data)}</div>
                        <div className="text-[10px] text-muted-foreground">{f.turno}</div>
                      </td>
                      <td className="px-2.5 py-2">
                        <div className="font-mono font-bold text-foreground">{f.placa}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {f.tipoFamiliaCCO} • {f.setor}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-center">
                        <Badge
                          variant="outline"
                          className={
                            f.origem === 'CCO_CORRETIVA'
                              ? 'border-destructive/40 text-destructive bg-destructive/5 text-[10px]'
                              : 'border-amber-500/40 text-amber-700 bg-amber-500/5 text-[10px]'
                          }
                        >
                          {f.origem === 'CCO_CORRETIVA' ? 'CCO Corretiva' : 'CCO Atraso/Falta'}
                        </Badge>
                      </td>
                      <td className="px-2 py-2 text-center font-mono whitespace-nowrap">
                        {f.horaInicio} →{' '}
                        <span className={f.emAberto ? 'text-destructive font-bold' : ''}>
                          {f.horaFim}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-bold text-destructive whitespace-nowrap">
                        {f.duracaoHoras.toFixed(2).replace('.', ',')}h
                      </td>
                      <td className="px-2.5 py-2">
                        <p className="font-semibold text-foreground">{f.servicoDefeito}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {[f.tipoManutencao, f.ordemServico && `OS ${f.ordemServico}`]
                            .filter(Boolean)
                            .join(' • ')}
                        </p>
                      </td>
                      <td className="px-2 py-2 text-center">
                        <span className="text-[11px] font-medium">
                          {f.localTipo || f.localDetalhe || '—'}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-[11px] font-medium text-foreground">
                        {f.operadorResponsavel || '—'}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-muted-foreground max-w-[240px]">
                        {f.solucaoAcao || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Modal Detalhado de Falhas Apontadas (Placa ou Operador) */}
      <Dialog open={falhasModalOpen} onOpenChange={setFalhasModalOpen}>
        <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-destructive" />
              {falhasModalTitle}
            </DialogTitle>
            <DialogDescription className="text-xs">{falhasModalSubtitle}</DialogDescription>
          </DialogHeader>

          {falhasModalSummary && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div className="p-2.5 rounded-lg bg-destructive/10 border border-destructive/20">
                  <p className="text-[10px] font-bold uppercase text-destructive">Falhas</p>
                  <p className="text-lg font-extrabold text-destructive">
                    {falhasModalSummary.totalFalhas}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/50 border border-border">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">H. Paradas</p>
                  <p className="text-lg font-extrabold text-foreground">
                    {fmtH(falhasModalSummary.horasParadas, 1)}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20">
                  <p className="text-[10px] font-bold uppercase text-blue-800">DF CCO</p>
                  <p className="text-lg font-extrabold text-blue-800">
                    {fmtPct(falhasModalSummary.dfCco, 1)}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                  <p className="text-[10px] font-bold uppercase text-emerald-800">DF Medição</p>
                  <p className="text-lg font-extrabold text-emerald-700">
                    {fmtPct(falhasModalSummary.dfMed, 1)}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/50 border border-border">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">MTTR</p>
                  <p className="text-lg font-extrabold text-amber-700">
                    {fmtH(falhasModalSummary.mttr, 2)}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/50 border border-border">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">MTBF</p>
                  <p className="text-lg font-extrabold text-blue-700">
                    {fmtH(falhasModalSummary.mtbf, 1)}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {falhasModalList.map((f, idx) => (
                  <div
                    key={f.id}
                    className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                      f.emAberto
                        ? 'border-destructive/40 bg-destructive/5'
                        : 'border-border bg-muted/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-muted-foreground">#{idx + 1}</span>
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          {f.placa}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={
                            f.origem === 'CCO_CORRETIVA'
                              ? 'border-destructive/40 text-destructive bg-destructive/10 text-[10px]'
                              : 'border-amber-500/40 text-amber-700 bg-amber-500/10 text-[10px]'
                          }
                        >
                          {f.origem === 'CCO_CORRETIVA'
                            ? 'CCO — Corretiva'
                            : 'CCO — Atraso / Falta'}
                        </Badge>
                        <span className="font-mono font-semibold text-foreground">
                          {formatDateBr(f.data)} • {f.horaInicio} → {f.horaFim}
                        </span>
                        <span className="text-muted-foreground">({f.turno} • {f.setor})</span>
                      </div>
                      <span className="font-mono font-extrabold text-destructive bg-destructive/10 px-2 py-0.5 rounded">
                        {f.duracaoHoras.toFixed(2).replace('.', ',')}h ({f.duracaoMin} min)
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-muted-foreground">
                          Defeito / Serviço / Motivo:
                        </span>
                        <p className="font-bold text-foreground">{f.servicoDefeito}</p>
                        {f.tipoManutencao && (
                          <p className="text-[11px] text-muted-foreground">
                            Tipo: {f.tipoManutencao}
                            {f.ordemServico ? ` • OS: ${f.ordemServico}` : ''}
                          </p>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-muted-foreground">
                          Local &amp; Operador:
                        </span>
                        <p className="font-medium text-foreground">
                          {[f.localTipo, f.localDetalhe].filter(Boolean).join(' — ') || '—'}
                        </p>
                        <p className="text-[11px] font-semibold text-blue-700">
                          Operador: {f.operadorResponsavel || '—'}
                        </p>
                      </div>
                    </div>

                    {f.solucaoAcao && (
                      <div className="pt-1 border-t border-border/60">
                        <span className="text-[10px] font-bold uppercase text-emerald-700">
                          Solução / Plano de Ação:
                        </span>{' '}
                        <span className="text-foreground">{f.solucaoAcao}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
