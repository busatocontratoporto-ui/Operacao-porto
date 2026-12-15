import React, { useState, useMemo } from 'react';
import {
  Activity,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Search,
  History,
  BarChart3,
  UserCheck,
  CalendarClock,
  Users,
  ArrowRightLeft,
  LayoutDashboard,
  Download,
  FileText,
  X,
  MapPin,
  Link2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { ExpandableChart } from '@/components/ui/ExpandableChart';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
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
import {
  ColaboradorNameSelect,
  type ColaboradorOption,
  type ColaboradorRoleFilter,
} from '@/components/colaboradores/ColaboradorSearchSelect';
import {
  type EquipamentoPorto,
  type EquipamentoStatusLog,
  type FleetReliabilityDashboard,
  type StatusOperacionalEquipamento,
  type ResponsavelGrupo,
  STATUS_OPERACIONAL_META,
  TURNOS_OPERACAO,
  normalizePersonName,
} from '@/lib/equipamentos-service';

interface EquipamentosStatusTabProps {
  dashboard: FleetReliabilityDashboard;
  statusLogs: EquipamentoStatusLog[];
  colaboradores: ColaboradorOption[];
  canEdit: boolean;
  initialSearch?: string;
  onOpenAnaliseOperacional: () => void;
  onExportExcel?: () => void;
  onExportPdf?: () => void;
  onOpenExternalLinks?: () => void;
  onRegisterStatusUpdate: (params: {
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
  }) => void;
}

const GRUPO_TO_ROLE_FILTER: Record<ResponsavelGrupo, ColaboradorRoleFilter> = {
  Encarregado: 'encarregado',
  CCO: 'cco',
  Liderança: 'lideranca',
  TST: 'tst',
};

function formatDateBr(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function EquipamentosStatusTab({
  dashboard,
  statusLogs,
  colaboradores,
  canEdit,
  initialSearch = '',
  onOpenAnaliseOperacional,
  onExportExcel,
  onExportPdf,
  onOpenExternalLinks,
  onRegisterStatusUpdate,
}: EquipamentosStatusTabProps) {
  const [subView, setSubView] = useState<'PAINEL_DIARIO' | 'INDICADORES' | 'HISTORICO'>('PAINEL_DIARIO');
  const [search, setSearch] = useState(initialSearch);
  const [tipoFilter, setTipoFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [setorFilter, setSetorFilter] = useState('ALL');
  const [frotaFilter, setFrotaFilter] = useState<'ALL' | 'PROPRIA' | 'LOCADA'>('ALL');
  const [operadorFilter, setOperadorFilter] = useState<'ALL' | 'COM_OP' | 'SEM_OP' | 'DIVERGENTE'>('ALL');
  const [grupoRespFilter, setGrupoRespFilter] = useState('ALL');

  // Modal de atualização de status (somente por DATAS + Colaborador na máquina)
  const [targetEq, setTargetEq] = useState<EquipamentoPorto | null>(null);
  const [statusNovo, setStatusNovo] = useState<StatusOperacionalEquipamento>('DISPONIVEL');
  const [operadorNovoId, setOperadorNovoId] = useState('');
  const [operadorNovoNome, setOperadorNovoNome] = useState('');
  const [operadorNovoCargo, setOperadorNovoCargo] = useState('');
  const [dataAtualizacao, setDataAtualizacao] = useState(() => new Date().toISOString().slice(0, 10));
  const [turno, setTurno] = useState('Dia A');
  const [responsavelGrupo, setResponsavelGrupo] = useState<ResponsavelGrupo>('Encarregado');
  const [responsavelNome, setResponsavelNome] = useState('');
  const [responsavelCargo, setResponsavelCargo] = useState('');
  const [previsaoData, setPrevisaoData] = useState('');
  const [localManut, setLocalManut] = useState<'BASE' | 'AREA' | 'OFICINA_EXTERNA' | ''>('BASE');
  const [osManut, setOsManut] = useState('');
  const [motivo, setMotivo] = useState('');
  const [planoAcao, setPlanoAcao] = useState('');
  const [observacao, setObservacao] = useState('');

  // Modal de histórico individual de um equipamento
  const [historyEq, setHistoryEq] = useState<EquipamentoPorto | null>(null);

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
      if (tipoFilter !== 'ALL' && eq.tipoFamiliaCCO !== tipoFilter) return false;
      if (statusFilter === 'DISPONIVEIS' && !STATUS_OPERACIONAL_META[eq.statusAtual]?.isDisponivel) {
        return false;
      }
      if (statusFilter === 'INDISPONIVEIS' && !STATUS_OPERACIONAL_META[eq.statusAtual]?.isIndisponivel) {
        return false;
      }
      if (statusFilter === 'CORRETIVAS' && !STATUS_OPERACIONAL_META[eq.statusAtual]?.isCorretiva) {
        return false;
      }
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'DISPONIVEIS' &&
        statusFilter !== 'INDISPONIVEIS' &&
        statusFilter !== 'CORRETIVAS' &&
        eq.statusAtual !== statusFilter
      ) {
        return false;
      }
      if (setorFilter !== 'ALL' && (eq.setor || 'MFE') !== setorFilter) return false;
      if (frotaFilter !== 'ALL') {
        const isProp = eq.frota.toUpperCase().includes('PRÓP') || eq.frota.toUpperCase().includes('PROP');
        if (frotaFilter === 'PROPRIA' && !isProp) return false;
        if (frotaFilter === 'LOCADA' && isProp) return false;
      }
      if (grupoRespFilter !== 'ALL' && eq.ultimoResponsavelGrupo !== grupoRespFilter) return false;
      if (operadorFilter === 'COM_OP' && !eq.operadorAtualNome) return false;
      if (operadorFilter === 'SEM_OP' && Boolean(eq.operadorAtualNome)) return false;
      if (operadorFilter === 'DIVERGENTE' && r.statusConferenciaOperador !== 'DIVERGENCIA') {
        return false;
      }
      if (q) {
        const hay = `${eq.placa} ${eq.teTag} ${eq.tipoFamiliaCCO} ${eq.modelo} ${eq.operadorAtualNome || ''} ${eq.ultimoResponsavel || ''} ${eq.ultimoMotivo || ''} ${eq.osManutencaoAtual || ''}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const aInd = STATUS_OPERACIONAL_META[a.equipamento.statusAtual]?.isIndisponivel ? 0 : 1;
      const bInd = STATUS_OPERACIONAL_META[b.equipamento.statusAtual]?.isIndisponivel ? 0 : 1;
      if (aInd !== bInd) return aInd - bInd;
      return a.equipamento.placa.localeCompare(b.equipamento.placa);
    });
  }, [
    dashboard.rows,
    search,
    tipoFilter,
    statusFilter,
    setorFilter,
    frotaFilter,
    operadorFilter,
    grupoRespFilter,
  ]);

  const indicatorData = useMemo(() => {
    const scoped = dashboard.rows.filter((r) => {
      const eq = r.equipamento;
      if (setorFilter !== 'ALL' && (eq.setor || 'MFE') !== setorFilter) return false;
      if (frotaFilter !== 'ALL') {
        const isProp = eq.frota.toUpperCase().includes('PRÓP') || eq.frota.toUpperCase().includes('PROP');
        if (frotaFilter === 'PROPRIA' && !isProp) return false;
        if (frotaFilter === 'LOCADA' && isProp) return false;
      }
      return true;
    });

    const famMap = new Map<
      string,
      {
        familia: string;
        total: number;
        ativos: number;
        proprios: number;
        locados: number;
        corretivas: number;
        preventivas: number;
        disponiveis: number;
        indisponiveis: number;
        pctDisponivel: number;
      }
    >();

    const statusCounts: Record<StatusOperacionalEquipamento, number> = {
      DISPONIVEL: 0,
      RESERVA: 0,
      MANUTENCAO_CORRETIVA: 0,
      MANUTENCAO_PREVENTIVA: 0,
      AGUARDANDO_PECA: 0,
      SINISTRO_BLOQUEADO: 0,
      INATIVO: 0,
    };

    const localCounts = { BASE: 0, AREA: 0, OFICINA_EXTERNA: 0, NAO_INFORMADO: 0 };
    const stoppedList: EquipamentoPorto[] = [];
    let semPrevisaoCount = 0;

    scoped.forEach(({ equipamento: eq }) => {
      const fam = eq.tipoFamiliaCCO || 'Outro';
      const cur = famMap.get(fam) || {
        familia: fam,
        total: 0,
        ativos: 0,
        proprios: 0,
        locados: 0,
        corretivas: 0,
        preventivas: 0,
        disponiveis: 0,
        indisponiveis: 0,
        pctDisponivel: 0,
      };
      const meta = STATUS_OPERACIONAL_META[eq.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;
      const isProp = eq.frota.toUpperCase().includes('PRÓP') || eq.frota.toUpperCase().includes('PROP');

      cur.total += 1;
      if (eq.situacao === 'Ativo') cur.ativos += 1;
      if (isProp) cur.proprios += 1;
      else cur.locados += 1;
      if (meta.isCorretiva) cur.corretivas += 1;
      else if (eq.statusAtual === 'MANUTENCAO_PREVENTIVA') cur.preventivas += 1;
      if (meta.isDisponivel) cur.disponiveis += 1;
      if (meta.isIndisponivel) cur.indisponiveis += 1;
      famMap.set(fam, cur);

      if (statusCounts[eq.statusAtual] !== undefined) {
        statusCounts[eq.statusAtual] += 1;
      }

      if (meta.isIndisponivel) {
        stoppedList.push(eq);
        if (!eq.previsaoDisponibilidadeData) semPrevisaoCount += 1;
        if (eq.localAtual === 'BASE') localCounts.BASE += 1;
        else if (eq.localAtual === 'AREA') localCounts.AREA += 1;
        else if (eq.localAtual === 'OFICINA_EXTERNA') localCounts.OFICINA_EXTERNA += 1;
        else localCounts.NAO_INFORMADO += 1;
      }
    });

    const familyRows = Array.from(famMap.values())
      .map((f) => {
        const base = f.ativos > 0 ? f.ativos : f.total;
        return {
          ...f,
          pctDisponivel: base > 0 ? (f.disponiveis / base) * 100 : 0,
        };
      })
      .sort((a, b) => b.corretivas - a.corretivas || b.total - a.total);

    const totals = familyRows.reduce(
      (acc, f) => ({
        total: acc.total + f.total,
        ativos: acc.ativos + f.ativos,
        proprios: acc.proprios + f.proprios,
        locados: acc.locados + f.locados,
        corretivas: acc.corretivas + f.corretivas,
        preventivas: acc.preventivas + f.preventivas,
        disponiveis: acc.disponiveis + f.disponiveis,
        indisponiveis: acc.indisponiveis + f.indisponiveis,
      }),
      { total: 0, ativos: 0, proprios: 0, locados: 0, corretivas: 0, preventivas: 0, disponiveis: 0, indisponiveis: 0 }
    );

    const statusPieColors: Record<StatusOperacionalEquipamento, string> = {
      DISPONIVEL: '#10b981',
      RESERVA: '#06b6d4',
      MANUTENCAO_CORRETIVA: '#ef4444',
      MANUTENCAO_PREVENTIVA: '#3b82f6',
      AGUARDANDO_PECA: '#f59e0b',
      SINISTRO_BLOQUEADO: '#a855f7',
      INATIVO: '#94a3b8',
    };

    const statusPie = (Object.keys(statusCounts) as StatusOperacionalEquipamento[])
      .filter((k) => statusCounts[k] > 0)
      .map((k) => ({
        status: k,
        name: STATUS_OPERACIONAL_META[k].shortLabel,
        value: statusCounts[k],
        fill: statusPieColors[k],
      }));

    const chartByFamily = familyRows.map((f) => ({
      familia: f.familia.length > 18 ? `${f.familia.slice(0, 17)}…` : f.familia,
      familiaFull: f.familia,
      Disponíveis: f.disponiveis,
      Corretivas: f.corretivas,
      Preventivas: f.preventivas,
    }));

    stoppedList.sort((a, b) => {
      const aNoPrev = a.previsaoDisponibilidadeData ? 1 : 0;
      const bNoPrev = b.previsaoDisponibilidadeData ? 1 : 0;
      if (aNoPrev !== bNoPrev) return aNoPrev - bNoPrev;
      const aCor = STATUS_OPERACIONAL_META[a.statusAtual]?.isCorretiva ? 0 : 1;
      const bCor = STATUS_OPERACIONAL_META[b.statusAtual]?.isCorretiva ? 0 : 1;
      if (aCor !== bCor) return aCor - bCor;
      return a.placa.localeCompare(b.placa);
    });

    const baseTot = totals.ativos > 0 ? totals.ativos : totals.total;
    const pctDisponivelGeral = baseTot > 0 ? (totals.disponiveis / baseTot) * 100 : 0;

    return {
      familyRows,
      totals,
      pctDisponivelGeral,
      statusPie,
      chartByFamily,
      localCounts,
      stoppedList,
      semPrevisaoCount,
    };
  }, [dashboard.rows, setorFilter, frotaFilter]);

  const hasActiveFilters =
    tipoFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    setorFilter !== 'ALL' ||
    frotaFilter !== 'ALL' ||
    operadorFilter !== 'ALL' ||
    grupoRespFilter !== 'ALL' ||
    search.trim() !== '';

  const clearAllFilters = () => {
    setSearch('');
    setTipoFilter('ALL');
    setStatusFilter('ALL');
    setSetorFilter('ALL');
    setFrotaFilter('ALL');
    setOperadorFilter('ALL');
    setGrupoRespFilter('ALL');
  };

  const drillToStatusList = (nextTipo?: string, nextStatus?: string) => {
    if (nextTipo !== undefined) setTipoFilter(nextTipo);
    if (nextStatus !== undefined) setStatusFilter(nextStatus);
    setSubView('PAINEL_DIARIO');
  };

  const openUpdateModal = (eq: EquipamentoPorto) => {
    setTargetEq(eq);
    setStatusNovo(eq.statusAtual || 'DISPONIVEL');
    setOperadorNovoId(eq.operadorAtualId || '');
    setOperadorNovoNome(eq.operadorAtualNome || '');
    setOperadorNovoCargo(eq.operadorAtualCargo || '');
    setDataAtualizacao(new Date().toISOString().slice(0, 10));
    setTurno(eq.ultimoTurnoAtualizacao || 'Dia A');
    setResponsavelGrupo(eq.ultimoResponsavelGrupo || 'Encarregado');
    setResponsavelNome(eq.ultimoResponsavel || '');
    setResponsavelCargo(eq.ultimoResponsavelCargo || '');
    setPrevisaoData(eq.previsaoDisponibilidadeData || '');
    setLocalManut((eq.localAtual as 'BASE' | 'AREA' | 'OFICINA_EXTERNA' | '') || 'BASE');
    setOsManut(eq.osManutencaoAtual || '');
    setMotivo(eq.ultimoMotivo || '');
    setPlanoAcao(eq.ultimoPlanoAcao || '');
    setObservacao('');
  };

  const handleSubmitUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetEq) return;
    if (!responsavelNome.trim()) return;

    onRegisterStatusUpdate({
      equipamento: targetEq,
      statusNovo,
      operadorNovoId: operadorNovoId.trim(),
      operadorNovoNome: operadorNovoNome.trim(),
      operadorNovoCargo: operadorNovoCargo.trim(),
      dataAtualizacao,
      turno,
      responsavelNome: responsavelNome.trim(),
      responsavelCargo: responsavelCargo.trim(),
      responsavelGrupo,
      previsaoDisponibilidadeData: STATUS_OPERACIONAL_META[statusNovo]?.isIndisponivel
        ? previsaoData
        : '',
      localManutencao: STATUS_OPERACIONAL_META[statusNovo]?.isIndisponivel ? localManut : '',
      osManutencao: osManut.trim().toUpperCase(),
      motivo: motivo.trim(),
      planoAcao: planoAcao.trim(),
      observacao: observacao.trim(),
    });
    setTargetEq(null);
  };

  const isStatusIndisp = STATUS_OPERACIONAL_META[statusNovo]?.isIndisponivel;
  const operadorTrocou =
    Boolean(targetEq?.operadorAtualNome) &&
    Boolean(operadorNovoNome.trim()) &&
    normalizePersonName(targetEq?.operadorAtualNome) !== normalizePersonName(operadorNovoNome);

  const { kpis } = dashboard;

  return (
    <div className="space-y-4">
      {/* Barra superior com navegação entre Lista Diária, Painel Interativo e Diário */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-card border border-border rounded-xl p-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            size="sm"
            variant={subView === 'PAINEL_DIARIO' ? 'default' : 'ghost'}
            className="h-8 text-xs gap-1.5"
            onClick={() => setSubView('PAINEL_DIARIO')}
          >
            <Activity className="w-3.5 h-3.5" />
            Status Diário &amp; Operador
          </Button>
          <Button
            size="sm"
            variant={subView === 'INDICADORES' ? 'default' : 'ghost'}
            className="h-8 text-xs gap-1.5"
            onClick={() => setSubView('INDICADORES')}
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            Painel Interativo &amp; Indicadores
          </Button>
          <Button
            size="sm"
            variant={subView === 'HISTORICO' ? 'default' : 'ghost'}
            className="h-8 text-xs gap-1.5"
            onClick={() => setSubView('HISTORICO')}
          >
            <History className="w-3.5 h-3.5" />
            Diário de Atualizações ({statusLogs.length})
          </Button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {canEdit && onOpenExternalLinks && (
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/5"
              onClick={onOpenExternalLinks}
            >
              <Link2 className="w-3.5 h-3.5" />
              Link Status Frota
            </Button>
          )}
          {onExportExcel && (
            <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={onExportExcel}>
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              Excel Frota
            </Button>
          )}
          {onExportPdf && (
            <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={onExportPdf}>
              <FileText className="w-3.5 h-3.5 text-rose-600" />
              PDF Frota
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/5"
            onClick={onOpenAnaliseOperacional}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Análise Operacional (CCO × Medição &amp; DF)
          </Button>
        </div>
      </div>

      {/* KPIs Operacionais Diários (clicáveis para filtrar) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <Card
          role="button"
          tabIndex={0}
          onClick={() => {
            setStatusFilter((prev) => (prev === 'DISPONIVEIS' ? 'ALL' : 'DISPONIVEIS'));
            if (subView === 'HISTORICO') setSubView('PAINEL_DIARIO');
          }}
          className={`border-emerald-500/30 bg-emerald-500/5 cursor-pointer transition-all hover:shadow-sm ${
            statusFilter === 'DISPONIVEIS' ? 'ring-2 ring-emerald-600' : ''
          }`}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase text-emerald-700">Disponíveis</p>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-extrabold text-emerald-700 mt-1">
              {kpis.disponiveisAgora}
              <span className="text-xs font-medium text-muted-foreground ml-1">
                / {kpis.totalAtivos}
              </span>
            </p>
            <p className="text-[11px] text-emerald-700/80">
              {kpis.disponibilidadeInstantaneaPct.toFixed(1).replace('.', ',')}% da frota ativa • clique p/ filtrar
            </p>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => {
            setStatusFilter((prev) => (prev === 'INDISPONIVEIS' ? 'ALL' : 'INDISPONIVEIS'));
            if (subView === 'HISTORICO') setSubView('PAINEL_DIARIO');
          }}
          className={`cursor-pointer transition-all hover:shadow-sm ${
            kpis.emManutencaoAgora > 0 ? 'border-destructive/40 bg-destructive/5' : ''
          } ${statusFilter === 'INDISPONIVEIS' || statusFilter === 'CORRETIVAS' ? 'ring-2 ring-destructive' : ''}`}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase text-muted-foreground">Em Manutenção</p>
              <Wrench className="w-4 h-4 text-destructive" />
            </div>
            <p className="text-2xl font-extrabold text-destructive mt-1">
              {kpis.emManutencaoAgora}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {kpis.comPrevisaoLiberacao} com data prevista • clique p/ filtrar
            </p>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => {
            setOperadorFilter((prev) => (prev === 'COM_OP' ? 'ALL' : 'COM_OP'));
            if (subView === 'HISTORICO') setSubView('PAINEL_DIARIO');
          }}
          className={`border-blue-500/30 bg-blue-500/5 cursor-pointer transition-all hover:shadow-sm ${
            operadorFilter === 'COM_OP' ? 'ring-2 ring-blue-600' : ''
          }`}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase text-blue-700">Com Colaborador</p>
              <Users className="w-4 h-4 text-blue-600" />
            </div>
            <p className="text-2xl font-extrabold text-blue-700 mt-1">
              {kpis.equipamentosComOperador}
              <span className="text-xs font-medium text-muted-foreground ml-1">
                / {kpis.totalAtivos}
              </span>
            </p>
            <p className="text-[11px] text-blue-700/80">Integrado ao CCO, Medição e SSMA</p>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => {
            setOperadorFilter((prev) => (prev === 'DIVERGENTE' ? 'ALL' : 'DIVERGENTE'));
            if (subView === 'HISTORICO') setSubView('PAINEL_DIARIO');
          }}
          className={`cursor-pointer transition-all hover:shadow-sm ${
            kpis.divergenciasOperadorCount > 0 ? 'border-amber-500/40 bg-amber-500/5' : ''
          } ${operadorFilter === 'DIVERGENTE' ? 'ring-2 ring-amber-600' : ''}`}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase text-muted-foreground">
                Diverg. Operador
              </p>
              <ArrowRightLeft className="w-4 h-4 text-amber-600" />
            </div>
            <p
              className={`text-2xl font-extrabold mt-1 ${
                kpis.divergenciasOperadorCount > 0 ? 'text-amber-700' : 'text-emerald-600'
              }`}
            >
              {kpis.divergenciasOperadorCount}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {kpis.trocasOperadorPeriodo} troca(s) no período
            </p>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => setSubView('INDICADORES')}
          className={`cursor-pointer transition-all hover:shadow-sm ${
            subView === 'INDICADORES' ? 'ring-2 ring-primary' : ''
          }`}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase text-muted-foreground">Atualiz. Hoje</p>
              <UserCheck className="w-4 h-4 text-primary" />
            </div>
            <p className="text-2xl font-extrabold text-foreground mt-1">
              {kpis.atualizacoesHoje}
            </p>
            <p className="text-[11px] text-primary font-medium">
              Ver indicadores da frota →
            </p>
          </CardContent>
        </Card>
      </div>

      {hasActiveFilters && subView !== 'HISTORICO' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-primary/5 border border-primary/20 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-primary mr-1">Filtros ativos:</span>
            {tipoFilter !== 'ALL' && <Badge variant="secondary">Família: {tipoFilter}</Badge>}
            {statusFilter !== 'ALL' && <Badge variant="secondary">Status: {statusFilter}</Badge>}
            {setorFilter !== 'ALL' && <Badge variant="secondary">Setor: {setorFilter}</Badge>}
            {frotaFilter !== 'ALL' && <Badge variant="secondary">Frota: {frotaFilter}</Badge>}
            {operadorFilter !== 'ALL' && <Badge variant="secondary">Operador: {operadorFilter}</Badge>}
            {grupoRespFilter !== 'ALL' && <Badge variant="secondary">Grupo: {grupoRespFilter}</Badge>}
          </div>
          <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={clearAllFilters}>
            <X className="w-3.5 h-3.5" /> Limpar filtros
          </Button>
        </div>
      )}

      {/* Filtros operacionais */}
      {subView === 'PAINEL_DIARIO' && (
        <Card>
          <CardContent className="p-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar placa, TE+TAG, colaborador na máquina, responsável, OS..."
                className="pl-9 h-9 text-xs"
              />
            </div>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[165px] h-9 text-xs">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todos os Status</SelectItem>
                <SelectItem value="DISPONIVEIS">Somente Disponíveis</SelectItem>
                <SelectItem value="INDISPONIVEIS">Somente Indisponíveis</SelectItem>
                <SelectItem value="CORRETIVAS">Somente Corretivas</SelectItem>
                <SelectItem value="MANUTENCAO_CORRETIVA">Manutenção Corretiva</SelectItem>
                <SelectItem value="MANUTENCAO_PREVENTIVA">Preventiva</SelectItem>
                <SelectItem value="AGUARDANDO_PECA">Aguardando Peça</SelectItem>
                <SelectItem value="SINISTRO_BLOQUEADO">Bloqueado / SSMA</SelectItem>
                <SelectItem value="RESERVA">Reserva</SelectItem>
              </SelectContent>
            </Select>

            <Select value={tipoFilter} onValueChange={setTipoFilter}>
              <SelectTrigger className="w-[175px] h-9 text-xs">
                <SelectValue placeholder="Tipo de Equip." />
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

            <Select
              value={operadorFilter}
              onValueChange={(v) => setOperadorFilter(v as typeof operadorFilter)}
            >
              <SelectTrigger className="w-[175px] h-9 text-xs">
                <SelectValue placeholder="Colaborador" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todos Operadores</SelectItem>
                <SelectItem value="COM_OP">Com Colaborador</SelectItem>
                <SelectItem value="SEM_OP">Sem Colaborador</SelectItem>
                <SelectItem value="DIVERGENTE">Divergente (CCO/Med.)</SelectItem>
              </SelectContent>
            </Select>

            <Select value={grupoRespFilter} onValueChange={setGrupoRespFilter}>
              <SelectTrigger className="w-[155px] h-9 text-xs">
                <SelectValue placeholder="Resp. Atualiz." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todos Grupos</SelectItem>
                <SelectItem value="Encarregado">Encarregado</SelectItem>
                <SelectItem value="CCO">CCO</SelectItem>
                <SelectItem value="Liderança">Liderança</SelectItem>
                <SelectItem value="TST">TST</SelectItem>
              </SelectContent>
            </Select>
          </CardContent>
        </Card>
      )}

      {/* SUB-VISÃO 1: PAINEL DIÁRIO POR DATA & COLABORADOR */}
      {subView === 'PAINEL_DIARIO' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center justify-between flex-wrap gap-2">
              <span>
                Atualização Diária de Status e Colaborador Alocado ({filteredRows.length} equipamentos)
              </span>
              <span className="text-[11px] font-normal text-muted-foreground">
                Ao atribuir ou trocar o colaborador aqui, a placa já sincroniza com CCO, Medição Porto e SSMA
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-muted/70 border-y border-border text-[11px] font-bold text-muted-foreground uppercase">
                  <th className="text-left px-3 py-2.5">Placa / TE+TAG</th>
                  <th className="text-left px-2.5 py-2.5">Equipamento</th>
                  <th className="text-center px-2.5 py-2.5">Status Atual</th>
                  <th className="text-left px-2.5 py-2.5">Colaborador com o Equipamento</th>
                  <th className="text-left px-2.5 py-2.5">Atualização (Data / Resp.)</th>
                  <th className="text-center px-2.5 py-2.5">Previsão Liberação</th>
                  <th className="text-left px-2.5 py-2.5">Motivo / OS / Plano de Ação</th>
                  <th className="text-center px-3 py-2.5">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredRows.map((row) => {
                  const eq = row.equipamento;
                  const meta =
                    STATUS_OPERACIONAL_META[eq.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;

                  return (
                    <tr
                      key={eq.id}
                      className={`hover:bg-muted/35 transition-colors ${
                        meta.isIndisponivel ? 'bg-destructive/5' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-mono font-bold text-foreground">{eq.placa}</div>
                        <div className="text-[10px] text-muted-foreground font-mono">
                          {eq.teTag || eq.tag || '—'} • {eq.setor || 'MFE'}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5">
                        <div className="font-semibold text-foreground">{eq.tipoFamiliaCCO}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {eq.modelo} • {eq.turnoHabitual || '12h'}
                        </div>
                        {row.linhasAtendidasCCO.length > 0 ? (
                          <div
                            className="text-[10px] font-semibold text-primary mt-0.5 truncate max-w-[230px]"
                            title={`Linhas atendidas no CCO: ${row.linhasAtendidasCCO.join(' | ')}`}
                          >
                            📍 Atende: {row.linhasAtendidasCCO[0]}
                            {row.linhasAtendidasCCO.length > 1
                              ? ` (+${row.linhasAtendidasCCO.length - 1})`
                              : ''}
                          </div>
                        ) : row.linhaTitularContrato ? (
                          <div
                            className="text-[10px] text-muted-foreground mt-0.5 truncate max-w-[230px]"
                            title={`Placa titular contratual da linha ${row.linhaTitularContrato}`}
                          >
                            📌 Titular: {row.linhaTitularContrato}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${meta.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.shortLabel}
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5">
                        {eq.operadorAtualNome ? (
                          <div className="space-y-0.5">
                            <p className="font-semibold text-foreground leading-tight">
                              {eq.operadorAtualNome}
                            </p>
                            {eq.operadorAtualCargo && (
                              <p className="text-[10px] text-muted-foreground">
                                {eq.operadorAtualCargo}
                              </p>
                            )}
                            {row.statusConferenciaOperador === 'DIVERGENCIA' && (
                              <button
                                type="button"
                                onClick={onOpenAnaliseOperacional}
                                title={row.detalheConferenciaOperador}
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-500/15 px-1.5 py-0.5 rounded hover:bg-amber-500/25"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                Divergente CCO/Med.
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <span className="text-muted-foreground italic text-[11px]">
                              Não atribuído
                            </span>
                            {row.ultimoOperadorCCO && (
                              <p className="text-[10px] text-blue-600">
                                CCO recente: {row.ultimoOperadorCCO}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5">
                        {eq.ultimaAtualizacaoData ? (
                          <>
                            <div className="font-mono text-[11px] font-semibold">
                              {formatDateBr(eq.ultimaAtualizacaoData)}
                              {eq.ultimoTurnoAtualizacao ? ` • ${eq.ultimoTurnoAtualizacao}` : ''}
                            </div>
                            <div className="text-[10px] text-muted-foreground truncate max-w-[180px]">
                              {eq.ultimoResponsavel || '—'}
                              {eq.ultimoResponsavelGrupo && (
                                <Badge variant="outline" className="ml-1 text-[9px] py-0 px-1">
                                  {eq.ultimoResponsavelGrupo}
                                </Badge>
                              )}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted-foreground text-[11px]">Sem atualização</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                        {meta.isIndisponivel ? (
                          eq.previsaoDisponibilidadeData ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-amber-700 bg-amber-500/10 px-2 py-0.5 rounded">
                              <CalendarClock className="w-3 h-3" />
                              {formatDateBr(eq.previsaoDisponibilidadeData)}
                            </span>
                          ) : (
                            <span className="text-[10px] text-destructive font-semibold">
                              Sem data prevista
                            </span>
                          )
                        ) : (
                          <span className="text-[11px] text-emerald-700 font-medium">
                            Operando
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 max-w-[230px]">
                        {eq.osManutencaoAtual || eq.ultimoMotivo || eq.ultimoPlanoAcao ? (
                          <div className="space-y-0.5 text-[11px]">
                            {(eq.osManutencaoAtual || eq.ultimoMotivo) && (
                              <p className="font-medium text-foreground truncate" title={eq.ultimoMotivo}>
                                {eq.osManutencaoAtual ? `OS ${eq.osManutencaoAtual} — ` : ''}
                                {eq.ultimoMotivo || ''}
                              </p>
                            )}
                            {eq.ultimoPlanoAcao && (
                              <p
                                className="text-[10px] text-muted-foreground truncate"
                                title={eq.ultimoPlanoAcao}
                              >
                                Ação: {eq.ultimoPlanoAcao}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canEdit && (
                            <Button
                              size="sm"
                              variant={meta.isIndisponivel ? 'default' : 'outline'}
                              className="h-7 px-2.5 text-[11px]"
                              onClick={() => openUpdateModal(eq)}
                            >
                              {meta.isIndisponivel ? 'Liberar / Atualizar' : 'Atualizar Status'}
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            title="Ver histórico do equipamento"
                            onClick={() => setHistoryEq(eq)}
                          >
                            <History className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* SUB-VISÃO 2: PAINEL INTERATIVO & INDICADORES DA FROTA */}
      {subView === 'INDICADORES' && (
        <div className="space-y-4">
          {/* Barra de Filtros Rápidos do Painel Interativo */}
          <Card>
            <CardContent className="p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase text-muted-foreground mr-1">Setor:</span>
                {(['ALL', 'MFE', 'TPM', 'EXTRA'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSetorFilter(s)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                      setorFilter === s
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {s === 'ALL' ? 'Todos' : s}
                  </button>
                ))}

                <span className="text-[11px] font-bold uppercase text-muted-foreground ml-3 mr-1">Frota:</span>
                {(
                  [
                    { key: 'ALL', label: 'Todas' },
                    { key: 'PROPRIA', label: 'Própria' },
                    { key: 'LOCADA', label: 'Locada' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setFrotaFilter(f.key)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                      frotaFilter === f.key
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-background border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <span className="text-[11px] text-muted-foreground">
                Clique em qualquer indicador, status ou família abaixo para filtrar a lista de equipamentos
              </span>
            </CardContent>
          </Card>

          {/* Indicadores Resumidos do Escopo */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <Card
              role="button"
              tabIndex={0}
              onClick={() => drillToStatusList('ALL', 'ALL')}
              className="cursor-pointer hover:border-primary/40 transition-all"
            >
              <CardContent className="p-3.5">
                <p className="text-[11px] font-bold uppercase text-muted-foreground">Frota no Filtro</p>
                <p className="text-2xl font-black mt-1">{indicatorData.totals.total}</p>
                <p className="text-[11px] text-muted-foreground">
                  {indicatorData.totals.proprios} próp. • {indicatorData.totals.locados} loc.
                </p>
              </CardContent>
            </Card>

            <Card
              role="button"
              tabIndex={0}
              onClick={() => drillToStatusList('ALL', 'DISPONIVEIS')}
              className="border-emerald-500/30 bg-emerald-500/5 cursor-pointer hover:border-emerald-500/60 transition-all"
            >
              <CardContent className="p-3.5">
                <p className="text-[11px] font-bold uppercase text-emerald-700">Disponíveis</p>
                <p className="text-2xl font-black text-emerald-700 mt-1">
                  {indicatorData.totals.disponiveis}
                  <span className="text-xs font-semibold ml-1.5">
                    ({indicatorData.pctDisponivelGeral.toFixed(1).replace('.', ',')}%)
                  </span>
                </p>
                <p className="text-[11px] text-emerald-700/80">Clique para listar disponíveis →</p>
              </CardContent>
            </Card>

            <Card
              role="button"
              tabIndex={0}
              onClick={() => drillToStatusList('ALL', 'CORRETIVAS')}
              className="border-destructive/30 bg-destructive/5 cursor-pointer hover:border-destructive/60 transition-all"
            >
              <CardContent className="p-3.5">
                <p className="text-[11px] font-bold uppercase text-destructive">Corretivas</p>
                <p className="text-2xl font-black text-destructive mt-1">{indicatorData.totals.corretivas}</p>
                <p className="text-[11px] text-destructive/80">Clique para listar corretivas →</p>
              </CardContent>
            </Card>

            <Card
              role="button"
              tabIndex={0}
              onClick={() => drillToStatusList('ALL', 'MANUTENCAO_PREVENTIVA')}
              className="border-blue-500/30 bg-blue-500/5 cursor-pointer hover:border-blue-500/60 transition-all"
            >
              <CardContent className="p-3.5">
                <p className="text-[11px] font-bold uppercase text-blue-700">Preventivas</p>
                <p className="text-2xl font-black text-blue-700 mt-1">{indicatorData.totals.preventivas}</p>
                <p className="text-[11px] text-blue-700/80">Clique para listar preventivas →</p>
              </CardContent>
            </Card>

            <Card
              role="button"
              tabIndex={0}
              onClick={() => drillToStatusList('ALL', 'INDISPONIVEIS')}
              className="border-amber-500/30 bg-amber-500/5 cursor-pointer hover:border-amber-500/60 transition-all"
            >
              <CardContent className="p-3.5">
                <p className="text-[11px] font-bold uppercase text-amber-700">Sem Previsão</p>
                <p className="text-2xl font-black text-amber-700 mt-1">{indicatorData.semPrevisaoCount}</p>
                <p className="text-[11px] text-amber-700/80">Parados sem data de retorno →</p>
              </CardContent>
            </Card>
          </div>

          {/* Gráficos Interativos */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card className="lg:col-span-2">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold">
                  Disponíveis × Corretivas × Preventivas por Família
                </CardTitle>
                <CardDescription className="text-xs">
                  Distribuição operacional instantânea da frota — clique no ícone de zoom para ampliar
                </CardDescription>
              </CardHeader>
              <CardContent className="h-[290px]">
                {indicatorData.chartByFamily.length > 0 ? (
                  <ExpandableChart title="Disponíveis × Corretivas × Preventivas por Família">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={indicatorData.chartByFamily} margin={{ top: 8, right: 12, left: -12, bottom: 24 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis
                          dataKey="familia"
                          tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                          interval={0}
                          angle={-15}
                          textAnchor="end"
                        />
                        <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                        <Bar dataKey="Disponíveis" stackId="frota" fill="#10b981" />
                        <Bar dataKey="Corretivas" stackId="frota" fill="#ef4444" />
                        <Bar dataKey="Preventivas" stackId="frota" fill="#3b82f6" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ExpandableChart>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                    Nenhum equipamento no filtro selecionado.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold">Distribuição por Status</CardTitle>
                <CardDescription className="text-xs">
                  Clique em uma tag abaixo para abrir a lista filtrada
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="h-[190px]">
                  {indicatorData.statusPie.length > 0 ? (
                    <ExpandableChart title="Distribuição por Status Operacional">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={indicatorData.statusPie}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius="48%"
                            outerRadius="82%"
                            paddingAngle={2}
                          >
                            {indicatorData.statusPie.map((entry) => (
                              <Cell key={entry.status} fill={entry.fill} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </ExpandableChart>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                      Sem dados
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {indicatorData.statusPie.map((entry) => (
                    <button
                      key={entry.status}
                      type="button"
                      onClick={() => drillToStatusList('ALL', entry.status)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border bg-muted/30 hover:bg-muted text-[11px] font-semibold transition-colors"
                    >
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.fill }} />
                      <span>{entry.name}:</span>
                      <span className="font-mono font-bold">{entry.value}</span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Quadro Executivo Interativo por Família */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-bold">
                    Quadro Executivo Interativo por Família de Equipamento
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Mesma estrutura consolidada do relatório oficial — clique em um número ou família para filtrar as placas
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-muted/70 border-y border-border text-[11px] font-bold text-muted-foreground uppercase">
                    <th className="text-left px-3 py-2.5">Família de Equipamento</th>
                    <th className="text-center px-2.5 py-2.5">Qtd Total</th>
                    <th className="text-center px-2.5 py-2.5">Ativos</th>
                    <th className="text-center px-2.5 py-2.5">Próprios</th>
                    <th className="text-center px-2.5 py-2.5">Locados</th>
                    <th className="text-center px-2.5 py-2.5">Corretivas</th>
                    <th className="text-center px-2.5 py-2.5">Preventivas</th>
                    <th className="text-center px-2.5 py-2.5">Disponíveis</th>
                    <th className="text-left px-3 py-2.5 min-w-[150px]">% Disponível</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {indicatorData.familyRows.map((row) => (
                    <tr key={row.familia} className="hover:bg-muted/30 transition-colors">
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => drillToStatusList(row.familia, 'ALL')}
                          className="font-bold text-left text-foreground hover:text-primary hover:underline"
                        >
                          {row.familia}
                        </button>
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono font-bold">{row.total}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono">{row.ativos}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono text-blue-700">{row.proprios}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono">{row.locados}</td>
                      <td className="px-2.5 py-2.5 text-center">
                        {row.corretivas > 0 ? (
                          <button
                            type="button"
                            onClick={() => drillToStatusList(row.familia, 'CORRETIVAS')}
                            className="inline-flex min-w-[26px] justify-center px-2 py-0.5 rounded-full bg-destructive/15 text-destructive font-mono font-bold hover:bg-destructive/25"
                            title="Clique para ver equipamentos em corretiva desta família"
                          >
                            {row.corretivas}
                          </button>
                        ) : (
                          <span className="text-muted-foreground/40 font-mono">0</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 text-center">
                        {row.preventivas > 0 ? (
                          <button
                            type="button"
                            onClick={() => drillToStatusList(row.familia, 'MANUTENCAO_PREVENTIVA')}
                            className="inline-flex min-w-[26px] justify-center px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-700 font-mono font-bold hover:bg-blue-500/25"
                            title="Clique para ver equipamentos em preventiva desta família"
                          >
                            {row.preventivas}
                          </button>
                        ) : (
                          <span className="text-muted-foreground/40 font-mono">0</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => drillToStatusList(row.familia, 'DISPONIVEIS')}
                          className="inline-flex min-w-[26px] justify-center px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 font-mono font-bold hover:bg-emerald-500/25"
                          title="Clique para ver equipamentos disponíveis desta família"
                        >
                          {row.disponiveis}
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                row.pctDisponivel >= 85
                                  ? 'bg-emerald-500'
                                  : row.pctDisponivel >= 70
                                  ? 'bg-amber-500'
                                  : 'bg-destructive'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, row.pctDisponivel))}%` }}
                            />
                          </div>
                          <span
                            className={`font-mono font-bold w-12 text-right ${
                              row.pctDisponivel >= 85
                                ? 'text-emerald-700'
                                : row.pctDisponivel >= 70
                                ? 'text-amber-700'
                                : 'text-destructive'
                            }`}
                          >
                            {row.pctDisponivel.toFixed(1).replace('.', ',')}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {indicatorData.familyRows.length > 0 && (
                    <tr className="bg-primary/5 border-t-2 border-primary/20 font-bold">
                      <td className="px-3 py-2.5 text-primary">TOTAL GERAL DA FROTA</td>
                      <td className="px-2.5 py-2.5 text-center font-mono">{indicatorData.totals.total}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono">{indicatorData.totals.ativos}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono text-blue-700">{indicatorData.totals.proprios}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono">{indicatorData.totals.locados}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono text-destructive">{indicatorData.totals.corretivas}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono text-blue-700">{indicatorData.totals.preventivas}</td>
                      <td className="px-2.5 py-2.5 text-center font-mono text-emerald-700">{indicatorData.totals.disponiveis}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-primary pr-3">
                        {indicatorData.pctDisponivelGeral.toFixed(1).replace('.', ',')}%
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Acompanhamento de Manutenções Abertas & Local */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-primary" /> Local das Manutenções
                </CardTitle>
                <CardDescription className="text-xs">
                  Onde estão os {indicatorData.stoppedList.length} equipamentos parados agora
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-1">
                {[
                  { label: 'Base / Oficina Interna', count: indicatorData.localCounts.BASE, cls: 'bg-blue-500' },
                  { label: 'Área Operacional', count: indicatorData.localCounts.AREA, cls: 'bg-amber-500' },
                  { label: 'Oficina Externa', count: indicatorData.localCounts.OFICINA_EXTERNA, cls: 'bg-purple-500' },
                  { label: 'Não informado', count: indicatorData.localCounts.NAO_INFORMADO, cls: 'bg-slate-400' },
                ].map((loc) => {
                  const pct =
                    indicatorData.stoppedList.length > 0
                      ? (loc.count / indicatorData.stoppedList.length) * 100
                      : 0;
                  return (
                    <div key={loc.label} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-foreground">{loc.label}</span>
                        <span className="font-mono font-bold">
                          {loc.count} ({pct.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="h-2 bg-muted rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${loc.cls}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <CardTitle className="text-sm font-bold flex items-center gap-1.5">
                      <Wrench className="w-4 h-4 text-destructive" />
                      Equipamentos Parados em Manutenção ({indicatorData.stoppedList.length})
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Equipamentos sem previsão de liberação aparecem no topo
                    </CardDescription>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => drillToStatusList('ALL', 'INDISPONIVEIS')}
                  >
                    Ver todos na lista →
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto max-h-[290px] overflow-y-auto">
                {indicatorData.stoppedList.length === 0 ? (
                  <p className="py-10 text-center text-xs text-muted-foreground">
                    Nenhum equipamento parado em manutenção neste filtro.
                  </p>
                ) : (
                  <table className="w-full text-xs border-collapse">
                    <thead className="sticky top-0 bg-muted/95">
                      <tr className="border-y border-border text-[10px] font-bold text-muted-foreground uppercase">
                        <th className="text-left px-3 py-2">Placa / Família</th>
                        <th className="text-center px-2 py-2">Status</th>
                        <th className="text-left px-2 py-2">Motivo / OS</th>
                        <th className="text-center px-2 py-2">Previsão</th>
                        {canEdit && <th className="text-right px-3 py-2">Ação</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {indicatorData.stoppedList.map((eq) => {
                        const meta = STATUS_OPERACIONAL_META[eq.statusAtual] || STATUS_OPERACIONAL_META.MANUTENCAO_CORRETIVA;
                        return (
                          <tr key={eq.id} className="hover:bg-muted/30">
                            <td className="px-3 py-2">
                              <div className="font-mono font-bold text-foreground">{eq.placa}</div>
                              <div className="text-[10px] text-muted-foreground">{eq.tipoFamiliaCCO}</div>
                            </td>
                            <td className="px-2 py-2 text-center whitespace-nowrap">
                              <span className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.badgeClass}`}>
                                {meta.shortLabel}
                              </span>
                            </td>
                            <td className="px-2 py-2 max-w-[220px]">
                              <div className="truncate">{eq.ultimoMotivo || '—'}</div>
                              {eq.osManutencaoAtual && (
                                <span className="text-[10px] font-mono text-primary">OS: {eq.osManutencaoAtual}</span>
                              )}
                            </td>
                            <td className="px-2 py-2 text-center whitespace-nowrap font-mono">
                              {eq.previsaoDisponibilidadeData ? (
                                <span className="text-amber-700 font-semibold">
                                  {formatDateBr(eq.previsaoDisponibilidadeData)}
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold text-destructive">Sem prev.</span>
                              )}
                            </td>
                            {canEdit && (
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-2 text-[10px]"
                                  onClick={() => openUpdateModal(eq)}
                                >
                                  Atualizar
                                </Button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* SUB-VISÃO 3: DIÁRIO DE ATUALIZAÇÕES & TROCAS DE OPERADOR */}
      {subView === 'HISTORICO' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold">
              Diário de Atualizações de Status e Trocas de Colaborador
            </CardTitle>
            <CardDescription className="text-xs">
              Histórico completo por data com rastreabilidade de quem atualizou e qual colaborador assumiu a placa
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-muted/70 border-y border-border text-[11px] font-bold text-muted-foreground uppercase">
                  <th className="text-left px-3 py-2.5">Data / Turno</th>
                  <th className="text-left px-2.5 py-2.5">Placa / Equip.</th>
                  <th className="text-center px-2.5 py-2.5">Mudança de Status</th>
                  <th className="text-left px-2.5 py-2.5">Colaborador na Máquina</th>
                  <th className="text-left px-2.5 py-2.5">Responsável Atualiz.</th>
                  <th className="text-center px-2.5 py-2.5">Prev. Liberação</th>
                  <th className="text-left px-3 py-2.5">Motivo / OS / Plano de Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {statusLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-muted-foreground">
                      Nenhuma atualização registrada ainda. Clique em &quot;Atualizar Status&quot; em qualquer equipamento.
                    </td>
                  </tr>
                ) : (
                  statusLogs.slice(0, 200).map((l) => {
                    const mOld = STATUS_OPERACIONAL_META[l.statusAnterior];
                    const mNew = STATUS_OPERACIONAL_META[l.statusNovo];
                    const changedOp =
                      l.operadorAnteriorNome &&
                      l.operadorNovoNome &&
                      normalizePersonName(l.operadorAnteriorNome) !==
                        normalizePersonName(l.operadorNovoNome);

                    return (
                      <tr key={l.id} className="hover:bg-muted/30">
                        <td className="px-3 py-2 whitespace-nowrap font-mono">
                          <div className="font-semibold">{formatDateBr(l.dataAtualizacao)}</div>
                          <div className="text-[10px] text-muted-foreground">{l.turno}</div>
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          <div className="font-mono font-bold">{l.placa}</div>
                          <div className="text-[10px] text-muted-foreground">{l.tipoFamiliaCCO}</div>
                        </td>
                        <td className="px-2.5 py-2 text-center whitespace-nowrap">
                          <span className="text-[10px] text-muted-foreground">
                            {mOld?.shortLabel || l.statusAnterior}
                          </span>
                          <span className="mx-1.5 text-muted-foreground">→</span>
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold ${mNew?.badgeClass}`}
                          >
                            {mNew?.shortLabel || l.statusNovo}
                          </span>
                        </td>
                        <td className="px-2.5 py-2">
                          {changedOp ? (
                            <div className="text-[11px]">
                              <span className="line-through text-muted-foreground">
                                {l.operadorAnteriorNome}
                              </span>
                              <span className="mx-1 text-amber-600 font-bold">→</span>
                              <span className="font-bold text-amber-700">
                                {l.operadorNovoNome}
                              </span>
                            </div>
                          ) : l.operadorNovoNome ? (
                            <span className="font-medium text-foreground">{l.operadorNovoNome}</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="font-semibold">{l.responsavelNome}</div>
                          <div className="text-[10px] text-muted-foreground">
                            {l.responsavelGrupo}
                            {l.responsavelCargo ? ` • ${l.responsavelCargo}` : ''}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-center font-mono">
                          {l.previsaoDisponibilidadeData
                            ? formatDateBr(l.previsaoDisponibilidadeData)
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground max-w-[260px]">
                          {[
                            l.osManutencao && `OS ${l.osManutencao}`,
                            l.localManutencao,
                            l.motivo,
                            l.planoAcao && `Ação: ${l.planoAcao}`,
                          ]
                            .filter(Boolean)
                            .join(' • ') || '—'}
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

      {/* Modal de Atualização Diária (por Data + Colaborador na Máquina) */}
      <Dialog open={Boolean(targetEq)} onOpenChange={(o) => !o && setTargetEq(null)}>
        <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">
              Atualizar Status &amp; Colaborador — {targetEq?.placa} ({targetEq?.teTag})
            </DialogTitle>
            <DialogDescription className="text-xs">
              {targetEq?.tipoFamiliaCCO} • {targetEq?.modelo} • Atualização diária por data sincronizada com CCO, Medição Porto e SSMA
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitUpdate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-bold">Novo Status Operacional *</Label>
                <Select
                  value={statusNovo}
                  onValueChange={(v) => setStatusNovo(v as StatusOperacionalEquipamento)}
                >
                  <SelectTrigger className="h-9 text-xs mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(STATUS_OPERACIONAL_META).map(([k, m]) => (
                      <SelectItem key={k} value={k}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-bold">Data da Atualização *</Label>
                <Input
                  type="date"
                  value={dataAtualizacao}
                  onChange={(e) => setDataAtualizacao(e.target.value)}
                  className="h-9 text-xs mt-1"
                  required
                />
              </div>
              <div>
                <Label className="text-xs font-bold">Turno</Label>
                <Select value={turno} onValueChange={setTurno}>
                  <SelectTrigger className="h-9 text-xs mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TURNOS_OPERACAO.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Colaborador alocado na máquina (integrado em todo o sistema) */}
            <div className="p-3 rounded-lg border border-blue-500/30 bg-blue-500/5 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Label className="text-xs font-bold text-blue-700 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  Colaborador com este Equipamento (Operador / Motorista)
                </Label>
                {targetEq?.operadorAtualNome && (
                  <span className="text-[10px] text-muted-foreground">
                    Atual: <strong className="text-foreground">{targetEq.operadorAtualNome}</strong>
                  </span>
                )}
              </div>
              <ColaboradorNameSelect
                colaboradores={colaboradores}
                value={operadorNovoNome}
                roleFilter="operacional"
                allowClear
                allowCustom
                placeholder="Escolher colaborador cadastrado que está operando esta placa..."
                onValueChange={(nome, colab) => {
                  setOperadorNovoNome(nome);
                  setOperadorNovoId(colab?.id || '');
                  setOperadorNovoCargo(colab?.cargo || '');
                }}
              />
              {operadorTrocou && (
                <div className="flex items-center gap-2 text-[11px] font-semibold text-amber-800 bg-amber-500/15 border border-amber-500/30 rounded px-2.5 py-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Troca de operador na placa {targetEq?.placa}:{' '}
                    <strong>{targetEq?.operadorAtualNome}</strong> →{' '}
                    <strong>{operadorNovoNome}</strong> (será sincronizada com CCO/Medição e registrada na Análise Operacional)
                  </span>
                </div>
              )}
            </div>

            {/* Responsável pela atualização (Encarregado, CCO, Liderança, TST) */}
            <div className="p-3 rounded-lg border border-border bg-muted/30 space-y-2.5">
              <p className="text-xs font-bold text-foreground">
                Responsável pela Atualização (Quadro de Colaboradores) *
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-[11px]">Função / Equipe *</Label>
                  <Select
                    value={responsavelGrupo}
                    onValueChange={(v) => {
                      setResponsavelGrupo(v as ResponsavelGrupo);
                      setResponsavelNome('');
                      setResponsavelCargo('');
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Encarregado">Encarregado</SelectItem>
                      <SelectItem value="CCO">CCO</SelectItem>
                      <SelectItem value="Liderança">Liderança</SelectItem>
                      <SelectItem value="TST">TST</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-[11px]">Colaborador ({responsavelGrupo}) *</Label>
                  <div className="mt-1">
                    <ColaboradorNameSelect
                      colaboradores={colaboradores}
                      value={responsavelNome}
                      roleFilter={GRUPO_TO_ROLE_FILTER[responsavelGrupo]}
                      allowCustom
                      placeholder={`Selecione um ${responsavelGrupo} cadastrado...`}
                      onValueChange={(nome, colab) => {
                        setResponsavelNome(nome);
                        setResponsavelCargo(colab?.cargo || '');
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {isStatusIndisp && (
              <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/5 space-y-3">
                <p className="text-xs font-bold text-amber-800">
                  Previsão de Disponibilidade &amp; Controle de Manutenção (por Data)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label className="text-[11px]">Data Prevista Liberação</Label>
                    <Input
                      type="date"
                      value={previsaoData}
                      onChange={(e) => setPrevisaoData(e.target.value)}
                      className="h-9 text-xs mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">Local</Label>
                    <Select
                      value={localManut || 'BASE'}
                      onValueChange={(v) => setLocalManut(v as 'BASE' | 'AREA' | 'OFICINA_EXTERNA')}
                    >
                      <SelectTrigger className="h-9 text-xs mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="BASE">Oficina / Base</SelectItem>
                        <SelectItem value="AREA">Na Área / Frente</SelectItem>
                        <SelectItem value="OFICINA_EXTERNA">Oficina Externa</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-[11px]">Nº O.S. Manutenção</Label>
                    <Input
                      value={osManut}
                      onChange={(e) => setOsManut(e.target.value.toUpperCase())}
                      placeholder="Ex: OS-2026-445"
                      className="h-9 text-xs mt-1 font-mono"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Motivo / Ocorrência</Label>
                <Input
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Ex: Vazamento mangueira hidráulica / Troca de pneu / Liberado"
                  className="h-9 text-xs mt-1"
                />
              </div>
              <div>
                <Label className="text-xs">Plano de Ação / Próximo Passo</Label>
                <Input
                  value={planoAcao}
                  onChange={(e) => setPlanoAcao(e.target.value)}
                  placeholder="Ex: Aguardando peça / Mecânico atuando na base"
                  className="h-9 text-xs mt-1"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs">Observações Complementares</Label>
              <Textarea
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                rows={2}
                placeholder="Detalhes adicionais para acompanhamento operacional..."
                className="text-xs mt-1"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setTargetEq(null)}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={!responsavelNome.trim()}>
                Salvar Atualização Diária
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Histórico Individual do Equipamento */}
      <Dialog open={Boolean(historyEq)} onOpenChange={(o) => !o && setHistoryEq(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">
              Histórico Diário — {historyEq?.placa} ({historyEq?.teTag})
            </DialogTitle>
            <DialogDescription className="text-xs">
              Atualizações de status por data e trocas de colaborador nesta placa
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {statusLogs
              .filter((l) => l.equipamentoId === historyEq?.id)
              .map((l) => {
                const m = STATUS_OPERACIONAL_META[l.statusNovo];
                return (
                  <div
                    key={l.id}
                    className="p-3 rounded-lg border border-border bg-muted/20 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${m?.badgeClass}`}
                        >
                          {m?.label}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {formatDateBr(l.dataAtualizacao)} • {l.turno}
                        </span>
                      </div>
                      {l.operadorNovoNome && (
                        <p className="text-blue-700 font-semibold">
                          Colaborador na máquina:{' '}
                          {l.operadorAnteriorNome &&
                          normalizePersonName(l.operadorAnteriorNome) !==
                            normalizePersonName(l.operadorNovoNome)
                            ? `${l.operadorAnteriorNome} → ${l.operadorNovoNome}`
                            : l.operadorNovoNome}
                        </p>
                      )}
                      <p className="text-muted-foreground">
                        Atualizado por <strong className="text-foreground">{l.responsavelNome}</strong> (
                        {l.responsavelGrupo})
                      </p>
                      {(l.motivo || l.planoAcao) && (
                        <p className="text-muted-foreground">
                          {[l.osManutencao && `OS ${l.osManutencao}`, l.motivo, l.planoAcao]
                            .filter(Boolean)
                            .join(' • ')}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0 font-mono text-[11px]">
                      {l.previsaoDisponibilidadeData && (
                        <p className="text-amber-700 font-semibold">
                          Prev: {formatDateBr(l.previsaoDisponibilidadeData)}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            {statusLogs.filter((l) => l.equipamentoId === historyEq?.id).length === 0 && (
              <p className="py-8 text-center text-xs text-muted-foreground">
                Nenhuma atualização manual registrada ainda para este equipamento.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
