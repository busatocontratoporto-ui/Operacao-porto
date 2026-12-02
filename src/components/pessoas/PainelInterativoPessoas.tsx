import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  Clock,
  Stethoscope,
  Palmtree,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  Download,
  Plus,
  Search,
  X,
  Eye,
  Flame,
  ShieldCheck,
  ShieldAlert,
  CalendarDays,
  Link2,
  ArrowUpDown,
  TrendingUp,
  UserCheck,
  Briefcase,
  Loader2,
  ExternalLink,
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
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import PeriodFilter, { getPortoPeriod, type PeriodRange } from '@/components/filters/PeriodFilter';
import { ExpandableChart } from '@/components/ui/ExpandableChart';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FastInput } from '@/components/ui/fast-input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ColaboradorSearchSelect } from '@/components/colaboradores/ColaboradorSearchSelect';
import { supabase } from '@/integrations/supabase/client';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/contexts/AuthContext';
import { writeExcelFile } from '@/lib/excel';
import { saveAttendanceRecord, calcReturnDateIso } from '@/lib/daily-attendance';
import { logAudit } from '@/lib/audit';
import { toast } from 'sonner';

interface FuncRow {
  id: string;
  nome: string;
  cargo: string;
  departamento: string;
  turno: string;
  letra: string;
  foto_url?: string | null;
  frente_atendimento?: string | null;
  polivalencia?: string | null;
  status_colaborador?: string | null;
  data_admissao?: string | null;
}

interface AttendanceItem {
  id: string;
  employee_id: string;
  date: string;
  status: string;
  dias_afastamento?: number | null;
  cid?: string | null;
  crm?: string | null;
  observation?: string | null;
  launched_by_name?: string | null;
  external_link_id?: string | null;
  created_at?: string;
}

interface WarningItem {
  id: string;
  employee_id: string;
  date: string;
  reason: string;
  applied: boolean;
  observation?: string | null;
}

interface VacationItem {
  id: string;
  employee_id: string;
  start_date: string | null;
  end_date: string | null;
  days_count: number | null;
  scheduled_month: string | null;
}

const TURNO_META: Record<string, { label: string; short: string; badge: string }> = {
  dia_a: { label: 'Dia — Letra A', short: 'Dia A', badge: 'bg-amber-500/15 text-amber-700 border-amber-500/30' },
  dia_b: { label: 'Dia — Letra B', short: 'Dia B', badge: 'bg-orange-500/15 text-orange-700 border-orange-500/30' },
  noite_a: { label: 'Noite — Letra A', short: 'Noite A', badge: 'bg-indigo-500/15 text-indigo-700 border-indigo-500/30' },
  noite_b: { label: 'Noite — Letra B', short: 'Noite B', badge: 'bg-purple-500/15 text-purple-700 border-purple-500/30' },
  adm: { label: 'Administrativo (ADM)', short: 'ADM', badge: 'bg-teal-500/15 text-teal-700 border-teal-500/30' },
};

const STATUS_META: Record<
  string,
  { label: string; short: string; color: string; badge: string }
> = {
  falta_injustificada: {
    label: 'Falta Injustificada',
    short: 'Falta Inj.',
    color: '#ef4444',
    badge: 'bg-destructive/15 text-destructive border-destructive/30',
  },
  atestado: {
    label: 'Atestado Médico',
    short: 'Atestado',
    color: '#0ea5e9',
    badge: 'bg-sky-500/15 text-sky-700 border-sky-500/30',
  },
  afastamento: {
    label: 'Afastamento INSS',
    short: 'Afastamento',
    color: '#0284c7',
    badge: 'bg-blue-600/15 text-blue-700 border-blue-600/30',
  },
  extra: {
    label: 'Hora Extra',
    short: 'Hora Extra',
    color: '#8b5cf6',
    badge: 'bg-purple-500/15 text-purple-700 border-purple-500/30',
  },
  banco_horas: {
    label: 'Banco de Horas',
    short: 'Banco H.',
    color: '#3b82f6',
    badge: 'bg-blue-500/15 text-blue-700 border-blue-500/30',
  },
  ajuste_ponto: {
    label: 'Ajuste de Ponto',
    short: 'Ajuste Ponto',
    color: '#f59e0b',
    badge: 'bg-amber-500/15 text-amber-700 border-amber-500/30',
  },
  abono: {
    label: 'Abono',
    short: 'Abono',
    color: '#10b981',
    badge: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30',
  },
  falta_justificada: {
    label: 'Falta Justif. (Legado)',
    short: 'Justif. Leg.',
    color: '#64748b',
    badge: 'bg-slate-500/15 text-slate-700 border-slate-500/30',
  },
};

const QUICK_LAUNCH_OPTIONS = [
  { value: 'falta_injustificada', label: 'Falta Injustificada' },
  { value: 'atestado', label: 'Atestado Médico' },
  { value: 'extra', label: 'Hora Extra' },
  { value: 'banco_horas', label: 'Banco de Horas' },
  { value: 'abono', label: 'Abono' },
  { value: 'ajuste_ponto', label: 'Ajuste de Ponto' },
];

function normalizeStatus(raw: string): string {
  if (raw === 'falta') return 'falta_injustificada';
  if (raw === 'presente' || raw === 'presenca') return 'extra';
  return raw;
}

function formatDateBr(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function enumerateDates(startIso: string, endIso: string, maxDays = 42): string[] {
  const start = new Date(`${startIso}T00:00:00`);
  const end = new Date(`${endIso}T00:00:00`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return [];
  const all: string[] = [];
  const cur = new Date(start);
  let guard = 0;
  while (cur <= end && guard < 400) {
    all.push(
      `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`
    );
    cur.setDate(cur.getDate() + 1);
    guard++;
  }
  return all.length > maxDays ? all.slice(all.length - maxDays) : all;
}

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function PainelInterativoPessoas() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { canCreate, canView } = usePermissions();
  const canSeeMedicalSensitive = isAdmin || canView('atestados');
  const canLaunchPonto = canCreate('ponto');

  const [period, setPeriod] = useState<PeriodRange>(getPortoPeriod(0));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [funcionarios, setFuncionarios] = useState<FuncRow[]>([]);
  const [attendance, setAttendance] = useState<AttendanceItem[]>([]);
  const [warnings, setWarnings] = useState<WarningItem[]>([]);
  const [vacations, setVacations] = useState<VacationItem[]>([]);

  // Interactive Cross-Filters
  const [search, setSearch] = useState('');
  const [turnoFilter, setTurnoFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [radarFilter, setRadarFilter] = useState<
    'ALL' | 'RISCO_HE' | 'REINCIDENCIA_FALTA' | 'ATESTADO_HOJE' | 'EXTERNO' | 'ADVERTENCIAS'
  >('ALL');
  const [sortBy, setSortBy] = useState<'SCORE_ASC' | 'OCORRENCIAS_DESC' | 'EXTRAS_DESC' | 'FALTAS_DESC' | 'NOME_ASC'>(
    'OCORRENCIAS_DESC'
  );

  // Colaborador Raio-X 360° Modal
  const [raioXEmpId, setRaioXEmpId] = useState<string | null>(null);

  // Quick Launch Modal
  const [launchOpen, setLaunchOpen] = useState(false);
  const [savingLaunch, setSavingLaunch] = useState(false);
  const [launchForm, setLaunchForm] = useState({
    employee_id: '',
    date: new Date().toISOString().slice(0, 10),
    status: 'extra',
    dias_afastamento: '1',
    cid: '',
    crm: '',
    observation: '',
  });

  const loadAll = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);

      const todayIso = new Date().toISOString().slice(0, 10);
      // Fetch extra 30d window before start so active multi-day medical leaves today are always caught
      const medicalLookback = addDaysIso(todayIso, -45);
      const queryStart = period.start < medicalLookback ? period.start : medicalLookback;

      const [fRes, attRes, warnRes, vacRes] = await Promise.all([
        supabase
          .from('funcionarios')
          .select(
            'id, nome, cargo, departamento, turno, letra, foto_url, frente_atendimento, polivalencia, status_colaborador, data_admissao'
          )
          .order('nome'),
        supabase
          .from('daily_attendance')
          .select('*')
          .gte('date', queryStart)
          .lte('date', period.end > todayIso ? period.end : todayIso)
          .not('status', 'eq', 'ferias')
          .order('date', { ascending: false }),
        supabase
          .from('employee_warnings')
          .select('id, employee_id, date, reason, applied, observation')
          .gte('date', period.start)
          .lte('date', period.end)
          .order('date', { ascending: false }),
        supabase
          .from('vacation_control')
          .select('id, employee_id, start_date, end_date, days_count, scheduled_month'),
      ]);

      const activeFuncs = ((fRes.data || []) as FuncRow[]).filter(
        (f) => (f.status_colaborador || 'ATIVO').toUpperCase() !== 'DESLIGADO'
      );
      const activeIds = new Set(activeFuncs.map((f) => f.id));

      setFuncionarios(activeFuncs);
      setAttendance(
        ((attRes.data || []) as AttendanceItem[])
          .filter((a) => activeIds.has(a.employee_id))
          .map((a) => ({ ...a, status: normalizeStatus(a.status) }))
      );
      setWarnings(((warnRes.data || []) as WarningItem[]).filter((w) => activeIds.has(w.employee_id)));
      setVacations(((vacRes.data || []) as VacationItem[]).filter((v) => activeIds.has(v.employee_id)));

      setLoading(false);
      setRefreshing(false);
    },
    [period]
  );

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Live Readiness Today (Vacations + Active Medical Certificates Today)
  const readinessToday = useMemo(() => {
    const emFeriasMap = new Map<string, VacationItem>();
    vacations.forEach((v) => {
      if (v.start_date && v.end_date && todayIso >= v.start_date && todayIso <= v.end_date) {
        emFeriasMap.set(v.employee_id, v);
      }
    });

    const emAtestadoHojeMap = new Map<string, { record: AttendanceItem; returnDate: string }>();
    attendance.forEach((a) => {
      if (a.status !== 'atestado' && a.status !== 'afastamento') return;
      const dias = Math.max(1, Number(a.dias_afastamento || 1));
      const lastOffDay = addDaysIso(a.date, dias - 1);
      if (todayIso >= a.date && todayIso <= lastOffDay) {
        emAtestadoHojeMap.set(a.employee_id, {
          record: a,
          returnDate: calcReturnDateIso(a.date, dias),
        });
      }
    });

    const afastadosCadastro = funcionarios.filter(
      (f) => (f.status_colaborador || '').toUpperCase() === 'AFASTADO'
    ).length;

    const indisponiveisIds = new Set<string>([
      ...Array.from(emFeriasMap.keys()),
      ...Array.from(emAtestadoHojeMap.keys()),
    ]);
    funcionarios.forEach((f) => {
      if ((f.status_colaborador || '').toUpperCase() === 'AFASTADO') indisponiveisIds.add(f.id);
    });

    const totalAtivos = funcionarios.length;
    const disponiveisHoje = Math.max(0, totalAtivos - indisponiveisIds.size);
    const pctProntidao = totalAtivos > 0 ? (disponiveisHoje / totalAtivos) * 100 : 100;

    return {
      totalAtivos,
      disponiveisHoje,
      pctProntidao,
      emFeriasMap,
      emAtestadoHojeMap,
      afastadosCadastro,
    };
  }, [funcionarios, vacations, attendance, todayIso]);

  // Period-scoped attendance
  const periodAttendance = useMemo(
    () => attendance.filter((a) => a.date >= period.start && a.date <= period.end),
    [attendance, period]
  );

  const funcMap = useMemo(
    () => Object.fromEntries(funcionarios.map((f) => [f.id, f])),
    [funcionarios]
  );

  // Per-Collaborator 360° Intelligence Matrix (unfiltered by status/day so collaborator scores remain accurate, filtered by shift/search)
  const collaboratorMatrix = useMemo(() => {
    const attByEmp = new Map<string, AttendanceItem[]>();
    periodAttendance.forEach((a) => {
      const list = attByEmp.get(a.employee_id) || [];
      list.push(a);
      attByEmp.set(a.employee_id, list);
    });

    const warnByEmp = new Map<string, WarningItem[]>();
    warnings.forEach((w) => {
      const list = warnByEmp.get(w.employee_id) || [];
      list.push(w);
      warnByEmp.set(w.employee_id, list);
    });

    return funcionarios.map((f) => {
      const empAtt = attByEmp.get(f.id) || [];
      const empWarn = warnByEmp.get(f.id) || [];

      const faltasInj = empAtt.filter((a) => a.status === 'falta_injustificada').length;
      const atestadosList = empAtt.filter((a) => a.status === 'atestado' || a.status === 'afastamento');
      const atestados = atestadosList.length;
      const diasAtestado = atestadosList.reduce((s, a) => s + Math.max(1, Number(a.dias_afastamento || 1)), 0);
      const extras = empAtt.filter((a) => a.status === 'extra').length;
      const bancoHoras = empAtt.filter((a) => a.status === 'banco_horas').length;
      const ajustes = empAtt.filter((a) => a.status === 'ajuste_ponto').length;
      const abonos = empAtt.filter((a) => a.status === 'abono' || a.status === 'falta_justificada').length;
      const externos = empAtt.filter((a) => Boolean(a.launched_by_name)).length;
      const advCount = empWarn.length;

      // Objective Attendance Reliability Score (0 - 100)
      const rawScore = 100 - faltasInj * 20 - advCount * 25 - atestados * 6 - Math.max(0, diasAtestado - 2) * 2;
      const score = Math.max(0, Math.min(100, rawScore));

      const feriasHoje = readinessToday.emFeriasMap.get(f.id);
      const atestadoHoje = readinessToday.emAtestadoHojeMap.get(f.id);

      const riscoHe = extras >= 2;
      const bloqueadoHe = extras >= 3;
      const reincidenciaFalta = faltasInj >= 2 || (faltasInj >= 1 && advCount >= 1);

      const totalMovimentos = empAtt.length + advCount;

      return {
        func: f,
        records: empAtt,
        warnings: empWarn,
        faltasInj,
        atestados,
        diasAtestado,
        extras,
        bancoHoras,
        ajustes,
        abonos,
        externos,
        advCount,
        totalMovimentos,
        score,
        feriasHoje,
        atestadoHoje,
        riscoHe,
        bloqueadoHe,
        reincidenciaFalta,
      };
    });
  }, [funcionarios, periodAttendance, warnings, readinessToday]);

  // Radar Predictive Counts (respecting shift & search)
  const radarInsights = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = collaboratorMatrix.filter((row) => {
      if (turnoFilter !== 'ALL' && (row.func.turno || 'adm') !== turnoFilter) return false;
      if (q) {
        const hay = `${row.func.nome} ${row.func.cargo} ${row.func.frente_atendimento || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const riscoHeList = base.filter((r) => r.riscoHe).sort((a, b) => b.extras - a.extras);
    const reincidenciaList = base
      .filter((r) => r.reincidenciaFalta)
      .sort((a, b) => b.faltasInj + b.advCount - (a.faltasInj + a.advCount));
    const atestadoHojeList = base.filter((r) => Boolean(r.atestadoHoje));

    const externalLauncherMap = new Map<string, number>();
    let totalExternos = 0;
    base.forEach((r) => {
      r.records.forEach((rec) => {
        if (rec.launched_by_name) {
          totalExternos += 1;
          externalLauncherMap.set(
            rec.launched_by_name,
            (externalLauncherMap.get(rec.launched_by_name) || 0) + 1
          );
        }
      });
    });
    const topLaunchers = Array.from(externalLauncherMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);

    return {
      riscoHeList,
      bloqueadosHeCount: riscoHeList.filter((r) => r.bloqueadoHe).length,
      reincidenciaList,
      atestadoHojeList,
      totalExternos,
      topLaunchers,
    };
  }, [collaboratorMatrix, turnoFilter, search]);

  // Filtered Attendance Feed (applying all interactive filters)
  const filteredAttendance = useMemo(() => {
    const q = search.trim().toLowerCase();
    const allowedByRadar =
      radarFilter === 'RISCO_HE'
        ? new Set(collaboratorMatrix.filter((c) => c.riscoHe).map((c) => c.func.id))
        : radarFilter === 'REINCIDENCIA_FALTA'
        ? new Set(collaboratorMatrix.filter((c) => c.reincidenciaFalta).map((c) => c.func.id))
        : radarFilter === 'ATESTADO_HOJE'
        ? new Set(collaboratorMatrix.filter((c) => Boolean(c.atestadoHoje)).map((c) => c.func.id))
        : radarFilter === 'ADVERTENCIAS'
        ? new Set(collaboratorMatrix.filter((c) => c.advCount > 0).map((c) => c.func.id))
        : null;

    return periodAttendance.filter((a) => {
      const f = funcMap[a.employee_id];
      if (!f) return false;
      if (turnoFilter !== 'ALL' && (f.turno || 'adm') !== turnoFilter) return false;
      if (selectedDay && a.date !== selectedDay) return false;
      if (statusFilter === 'ATESTADOS_TODOS') {
        if (a.status !== 'atestado' && a.status !== 'afastamento') return false;
      } else if (statusFilter === 'AJUSTES_ABONOS') {
        if (!['ajuste_ponto', 'abono', 'falta_justificada'].includes(a.status)) return false;
      } else if (statusFilter !== 'ALL' && a.status !== statusFilter) {
        return false;
      }
      if (radarFilter === 'EXTERNO' && !a.launched_by_name) return false;
      if (allowedByRadar && !allowedByRadar.has(a.employee_id)) return false;
      if (q) {
        const hay = `${f.nome} ${f.cargo} ${f.frente_atendimento || ''} ${a.observation || ''} ${a.launched_by_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [periodAttendance, funcMap, turnoFilter, selectedDay, statusFilter, radarFilter, collaboratorMatrix, search]);

  const filteredWarnings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return warnings.filter((w) => {
      const f = funcMap[w.employee_id];
      if (!f) return false;
      if (turnoFilter !== 'ALL' && (f.turno || 'adm') !== turnoFilter) return false;
      if (selectedDay && w.date !== selectedDay) return false;
      if (q) {
        const hay = `${f.nome} ${f.cargo} ${w.reason} ${w.observation || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [warnings, funcMap, turnoFilter, selectedDay, search]);

  // Filtered Collaborator Ranking
  const filteredCollaborators = useMemo(() => {
    const q = search.trim().toLowerCase();
    const empWithFilteredAtt = new Set(filteredAttendance.map((a) => a.employee_id));

    const list = collaboratorMatrix.filter((row) => {
      if (turnoFilter !== 'ALL' && (row.func.turno || 'adm') !== turnoFilter) return false;
      if (radarFilter === 'RISCO_HE' && !row.riscoHe) return false;
      if (radarFilter === 'REINCIDENCIA_FALTA' && !row.reincidenciaFalta) return false;
      if (radarFilter === 'ATESTADO_HOJE' && !row.atestadoHoje) return false;
      if (radarFilter === 'EXTERNO' && row.externos === 0) return false;
      if (radarFilter === 'ADVERTENCIAS' && row.advCount === 0) return false;
      if ((statusFilter !== 'ALL' || selectedDay) && !empWithFilteredAtt.has(row.func.id)) {
        return false;
      }
      if (q) {
        const hay = `${row.func.nome} ${row.func.cargo} ${row.func.frente_atendimento || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'SCORE_ASC') return a.score - b.score || b.totalMovimentos - a.totalMovimentos;
      if (sortBy === 'EXTRAS_DESC') return b.extras - a.extras || a.func.nome.localeCompare(b.func.nome);
      if (sortBy === 'FALTAS_DESC') return b.faltasInj - a.faltasInj || b.advCount - a.advCount;
      if (sortBy === 'NOME_ASC') return a.func.nome.localeCompare(b.func.nome);
      return b.totalMovimentos - a.totalMovimentos || a.score - b.score;
    });
  }, [collaboratorMatrix, filteredAttendance, turnoFilter, radarFilter, statusFilter, selectedDay, search, sortBy]);

  // KPI Metrics (scoped by shift, search & selectedDay so clicking status cards toggles cleanly)
  const kpiCounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const baseAtt = periodAttendance.filter((a) => {
      const f = funcMap[a.employee_id];
      if (!f) return false;
      if (turnoFilter !== 'ALL' && (f.turno || 'adm') !== turnoFilter) return false;
      if (selectedDay && a.date !== selectedDay) return false;
      if (q) {
        const hay = `${f.nome} ${f.cargo} ${f.frente_atendimento || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const faltasInj = baseAtt.filter((a) => a.status === 'falta_injustificada').length;
    const atestadosRows = baseAtt.filter((a) => a.status === 'atestado' || a.status === 'afastamento');
    const atestados = atestadosRows.length;
    const diasPerdidosAtestado = atestadosRows.reduce(
      (s, a) => s + Math.max(1, Number(a.dias_afastamento || 1)),
      0
    );
    const extras = baseAtt.filter((a) => a.status === 'extra').length;
    const bancoHoras = baseAtt.filter((a) => a.status === 'banco_horas').length;
    const ajustesAbonos = baseAtt.filter((a) =>
      ['ajuste_ponto', 'abono', 'falta_justificada'].includes(a.status)
    ).length;
    const ajustesOnly = baseAtt.filter((a) => a.status === 'ajuste_ponto').length;
    const abonosOnly = baseAtt.filter((a) => a.status === 'abono').length;

    return {
      totalApontamentos: baseAtt.length,
      faltasInj,
      atestados,
      diasPerdidosAtestado,
      extras,
      bancoHoras,
      ajustesAbonos,
      ajustesOnly,
      abonosOnly,
      advertencias: filteredWarnings.length,
    };
  }, [periodAttendance, funcMap, turnoFilter, selectedDay, search, filteredWarnings.length]);

  // Calendar Heatmap Data (every day in period up to 42 days)
  const calendarHeatmap = useMemo(() => {
    const dates = enumerateDates(period.start, period.end, 42);
    const byDay = new Map<
      string,
      { total: number; faltas: number; atestados: number; extras: number; banco: number; ajustes: number }
    >();
    dates.forEach((d) =>
      byDay.set(d, { total: 0, faltas: 0, atestados: 0, extras: 0, banco: 0, ajustes: 0 })
    );

    periodAttendance.forEach((a) => {
      const f = funcMap[a.employee_id];
      if (!f) return;
      if (turnoFilter !== 'ALL' && (f.turno || 'adm') !== turnoFilter) return;
      if (statusFilter === 'ATESTADOS_TODOS' && a.status !== 'atestado' && a.status !== 'afastamento') return;
      if (statusFilter === 'AJUSTES_ABONOS' && !['ajuste_ponto', 'abono', 'falta_justificada'].includes(a.status)) return;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'ATESTADOS_TODOS' &&
        statusFilter !== 'AJUSTES_ABONOS' &&
        a.status !== statusFilter
      ) {
        return;
      }
      const bucket = byDay.get(a.date);
      if (!bucket) return;
      bucket.total += 1;
      if (a.status === 'falta_injustificada') bucket.faltas += 1;
      else if (a.status === 'atestado' || a.status === 'afastamento') bucket.atestados += 1;
      else if (a.status === 'extra') bucket.extras += 1;
      else if (a.status === 'banco_horas') bucket.banco += 1;
      else bucket.ajustes += 1;
    });

    return dates.map((iso) => {
      const dt = new Date(`${iso}T00:00:00`);
      const counts = byDay.get(iso)!;
      return {
        iso,
        shortDate: `${iso.slice(8, 10)}/${iso.slice(5, 7)}`,
        weekday: WEEKDAY_SHORT[dt.getDay()],
        isWeekend: dt.getDay() === 0 || dt.getDay() === 6,
        ...counts,
      };
    });
  }, [period, periodAttendance, funcMap, turnoFilter, statusFilter]);

  // Shift / Escala Comparison Cards
  const shiftCards = useMemo(() => {
    const keys = ['dia_a', 'dia_b', 'noite_a', 'noite_b', 'adm'];
    return keys.map((k) => {
      const members = collaboratorMatrix.filter((m) => (m.func.turno || 'adm') === k);
      const headcount = members.length;
      const avgScore =
        headcount > 0 ? Math.round(members.reduce((s, m) => s + m.score, 0) / headcount) : 100;
      const faltas = members.reduce((s, m) => s + m.faltasInj, 0);
      const atestados = members.reduce((s, m) => s + m.atestados, 0);
      const extras = members.reduce((s, m) => s + m.extras, 0);
      const banco = members.reduce((s, m) => s + m.bancoHoras, 0);
      const ajustes = members.reduce((s, m) => s + m.ajustes + m.abonos, 0);
      return {
        key: k,
        meta: TURNO_META[k],
        headcount,
        avgScore,
        faltas,
        atestados,
        extras,
        banco,
        ajustes,
      };
    });
  }, [collaboratorMatrix]);

  // Charts: Daily Stacked, Type Donut, Top Cargos
  const chartsData = useMemo(() => {
    const byDateMap = new Map<
      string,
      {
        date: string;
        iso: string;
        'Faltas Inj.': number;
        Atestados: number;
        'Horas Extras': number;
        'Banco Horas': number;
        'Ajustes / Abonos': number;
      }
    >();

    const typeCounts: Record<string, number> = {};
    const cargoMap = new Map<string, { cargo: string; Extras: number; Ausências: number; Outros: number; total: number }>();

    filteredAttendance.forEach((a) => {
      const f = funcMap[a.employee_id];
      const short = `${a.date.slice(8, 10)}/${a.date.slice(5, 7)}`;
      const curD = byDateMap.get(a.date) || {
        date: short,
        iso: a.date,
        'Faltas Inj.': 0,
        Atestados: 0,
        'Horas Extras': 0,
        'Banco Horas': 0,
        'Ajustes / Abonos': 0,
      };
      if (a.status === 'falta_injustificada') curD['Faltas Inj.'] += 1;
      else if (a.status === 'atestado' || a.status === 'afastamento') curD.Atestados += 1;
      else if (a.status === 'extra') curD['Horas Extras'] += 1;
      else if (a.status === 'banco_horas') curD['Banco Horas'] += 1;
      else curD['Ajustes / Abonos'] += 1;
      byDateMap.set(a.date, curD);

      typeCounts[a.status] = (typeCounts[a.status] || 0) + 1;

      const cargoKey = (f?.cargo || 'Não informado').trim();
      const curC = cargoMap.get(cargoKey) || { cargo: cargoKey, Extras: 0, Ausências: 0, Outros: 0, total: 0 };
      if (a.status === 'extra') curC.Extras += 1;
      else if (a.status === 'falta_injustificada' || a.status === 'atestado' || a.status === 'afastamento') {
        curC.Ausências += 1;
      } else {
        curC.Outros += 1;
      }
      curC.total += 1;
      cargoMap.set(cargoKey, curC);
    });

    const dailyTimeline = Array.from(byDateMap.values())
      .sort((a, b) => a.iso.localeCompare(b.iso))
      .slice(-20);

    const statusPie = Object.entries(typeCounts)
      .map(([status, value]) => ({
        status,
        name: STATUS_META[status]?.label || status,
        short: STATUS_META[status]?.short || status,
        value,
        fill: STATUS_META[status]?.color || '#64748b',
      }))
      .sort((a, b) => b.value - a.value);

    const topCargos = Array.from(cargoMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 7)
      .map((c) => ({
        ...c,
        cargoShort: c.cargo.length > 22 ? `${c.cargo.slice(0, 21)}…` : c.cargo,
      }));

    return { dailyTimeline, statusPie, topCargos };
  }, [filteredAttendance, funcMap]);

  const selectedCollaborator360 = useMemo(
    () => collaboratorMatrix.find((c) => c.func.id === raioXEmpId) || null,
    [collaboratorMatrix, raioXEmpId]
  );

  const hasActiveFilters =
    turnoFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    selectedDay !== null ||
    radarFilter !== 'ALL' ||
    search.trim() !== '';

  function clearFilters() {
    setSearch('');
    setTurnoFilter('ALL');
    setStatusFilter('ALL');
    setSelectedDay(null);
    setRadarFilter('ALL');
  }

  async function handleExportExcel() {
    if (filteredAttendance.length === 0) {
      toast.info('Nenhum apontamento no filtro atual para exportar.');
      return;
    }
    const rows = filteredAttendance.map((a) => {
      const f = funcMap[a.employee_id];
      const dias = a.status === 'atestado' || a.status === 'afastamento' ? Math.max(1, Number(a.dias_afastamento || 1)) : '';
      const retorno =
        a.status === 'atestado' || a.status === 'afastamento'
          ? formatDateBr(calcReturnDateIso(a.date, Number(a.dias_afastamento || 1)))
          : '';
      return {
        Data: formatDateBr(a.date),
        Colaborador: f?.nome || '—',
        Cargo: f?.cargo || '—',
        Escala: TURNO_META[f?.turno || '']?.short || f?.turno || '—',
        Letra: f?.letra || '—',
        Tipo_Apontamento: STATUS_META[a.status]?.label || a.status,
        Dias_Afastamento: dias,
        Previsao_Retorno: retorno,
        ...(canSeeMedicalSensitive ? { CID: a.cid || '', CRM: a.crm || '' } : {}),
        Observacao: a.observation || '',
        Origem: a.launched_by_name ? `Link Externo (${a.launched_by_name})` : 'Painel Interno',
      };
    });
    await writeExcelFile(rows, 'Apontamentos Pessoas', `Painel_Pessoas_Apontamentos_${period.start}_a_${period.end}.xlsx`);
    toast.success('Planilha exportada com sucesso!');
  }

  function openQuickLaunch(preselectedEmployeeId = '') {
    setLaunchForm({
      employee_id: preselectedEmployeeId,
      date: selectedDay || new Date().toISOString().slice(0, 10),
      status: 'extra',
      dias_afastamento: '1',
      cid: '',
      crm: '',
      observation: '',
    });
    setLaunchOpen(true);
  }

  async function handleSaveQuickLaunch() {
    if (!launchForm.employee_id || !launchForm.date) {
      toast.error('Selecione o colaborador e a data.');
      return;
    }
    setSavingLaunch(true);

    if (launchForm.status === 'extra') {
      const { count } = await supabase
        .from('daily_attendance')
        .select('*', { count: 'exact', head: true })
        .eq('employee_id', launchForm.employee_id)
        .eq('status', 'extra')
        .gte('date', period.start)
        .lte('date', period.end);

      if ((count || 0) >= 3) {
        setSavingLaunch(false);
        const empName = funcMap[launchForm.employee_id]?.nome || 'Colaborador';
        toast.error(`Limite atingido: ${empName} já possui 3 horas extras neste ciclo.`);
        return;
      }
    }

    const statusToSave = launchForm.status === 'falta_injustificada' ? 'falta' : launchForm.status;
    const { error, usedSchemaFallback } = await saveAttendanceRecord({
      employee_id: launchForm.employee_id,
      date: launchForm.date,
      status: statusToSave,
      observation: launchForm.observation.trim(),
      dias_afastamento:
        launchForm.status === 'atestado'
          ? Math.max(1, parseInt(launchForm.dias_afastamento || '1', 10) || 1)
          : null,
      cid: launchForm.status === 'atestado' ? launchForm.cid : null,
      crm: launchForm.status === 'atestado' ? launchForm.crm : null,
      mode: 'upsert',
    });

    setSavingLaunch(false);
    if (error) {
      toast.error(`Erro ao salvar apontamento: ${error.message}`);
      return;
    }

    await logAudit({
      action: launchForm.status === 'atestado' ? 'atestado_created' : 'ponto_created',
      table_name: 'daily_attendance',
      details: { employee_id: launchForm.employee_id, date: launchForm.date, origem: 'painel_pessoas' },
    });

    if (usedSchemaFallback) {
      toast.warning('Salvo na observação! Execute a migration SQL no Supabase para habilitar colunas dedicadas.');
    } else {
      toast.success('Apontamento registrado e sincronizado em todas as abas!');
    }
    setLaunchOpen(false);
    loadAll(true);
  }

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
        <span className="text-xs font-medium">Consolidando inteligência de pessoas, escalas, férias e apontamentos...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho Executivo & Barra de Comando */}
      <div className="rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/[0.07] via-background to-sky-500/[0.05] p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-bold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" /> People Analytics &amp; Inteligência Operacional
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground">
              Central Interativa de Pessoas &amp; Apontamentos
            </h2>
            <p className="text-xs text-muted-foreground">
              Visão 360° em tempo real unificando Ponto, Horas Extras, Banco de Horas, Atestados, Ajustes, Férias e Advertências por Escala
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9 text-xs gap-1.5"
              onClick={() => loadAll(true)}
              disabled={refreshing}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
            <Button variant="outline" size="sm" className="h-9 text-xs gap-1.5" onClick={handleExportExcel}>
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              Exportar Excel
            </Button>
            {canLaunchPonto && (
              <Button size="sm" className="h-9 text-xs gap-1.5 font-semibold" onClick={() => openQuickLaunch()}>
                <Plus className="w-3.5 h-3.5" />
                Lançar Apontamento
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2 border-t border-border/60">
          <PeriodFilter value={period} onChange={(next) => { setPeriod(next); setSelectedDay(null); }} />

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[230px] flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar colaborador, cargo, frente..."
                className="pl-8 h-9 text-xs bg-background"
              />
            </div>
            <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => navigate('/ponto')}>
              Ir p/ Ponto →
            </Button>
            <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => navigate('/atestados')}>
              Ir p/ Atestados →
            </Button>
            <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => navigate('/ferias')}>
              Ir p/ Férias →
            </Button>
          </div>
        </div>
      </div>

      {/* Chips de Cross-Filter Ativos */}
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-primary/5 border border-primary/25 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-primary mr-1">Filtros interativos ativos:</span>
            {turnoFilter !== 'ALL' && (
              <Badge variant="secondary" className="gap-1 cursor-pointer" onClick={() => setTurnoFilter('ALL')}>
                Escala: {TURNO_META[turnoFilter]?.short || turnoFilter} <X className="w-3 h-3" />
              </Badge>
            )}
            {statusFilter !== 'ALL' && (
              <Badge variant="secondary" className="gap-1 cursor-pointer" onClick={() => setStatusFilter('ALL')}>
                Tipo: {STATUS_META[statusFilter]?.label || statusFilter} <X className="w-3 h-3" />
              </Badge>
            )}
            {selectedDay && (
              <Badge variant="secondary" className="gap-1 cursor-pointer" onClick={() => setSelectedDay(null)}>
                Dia: {formatDateBr(selectedDay)} <X className="w-3 h-3" />
              </Badge>
            )}
            {radarFilter !== 'ALL' && (
              <Badge variant="secondary" className="gap-1 cursor-pointer" onClick={() => setRadarFilter('ALL')}>
                Alerta: {radarFilter} <X className="w-3 h-3" />
              </Badge>
            )}
            {search.trim() && (
              <Badge variant="secondary" className="gap-1 cursor-pointer" onClick={() => setSearch('')}>
                Busca: &ldquo;{search.trim()}&rdquo; <X className="w-3 h-3" />
              </Badge>
            )}
          </div>
          <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 text-primary" onClick={clearFilters}>
            <X className="w-3.5 h-3.5" /> Limpar todos
          </Button>
        </div>
      )}

      {/* BLOCO 1: Pulso de Prontidão Hoje + 6 KPIs Interativos do Ciclo */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Card Prontidão do Efetivo Hoje */}
        <Card className="lg:col-span-4 border-emerald-500/30 bg-gradient-to-br from-emerald-500/[0.07] to-background">
          <CardContent className="p-4 flex flex-col justify-between h-full space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" /> Prontidão do Efetivo Hoje
                </p>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-3xl font-black text-emerald-700">{readinessToday.disponiveisHoje}</span>
                  <span className="text-xs text-muted-foreground font-semibold">
                    / {readinessToday.totalAtivos} aptos ({readinessToday.pctProntidao.toFixed(1).replace('.', ',')}%)
                  </span>
                </div>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-800 font-bold">
                Hoje {formatDateBr(todayIso).slice(0, 5)}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="h-2.5 w-full bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, readinessToday.pctProntidao))}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => navigate('/ferias')}
                  className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                >
                  <Palmtree className="w-3.5 h-3.5" /> {readinessToday.emFeriasMap.size} em férias hoje
                </button>
                <button
                  type="button"
                  onClick={() => setRadarFilter((p) => (p === 'ATESTADO_HOJE' ? 'ALL' : 'ATESTADO_HOJE'))}
                  className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
                >
                  <Stethoscope className="w-3.5 h-3.5" /> {readinessToday.emAtestadoHojeMap.size} de atestado hoje
                </button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 6 KPIs Clicáveis de Apontamentos no Ciclo */}
        <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Card
            role="button"
            tabIndex={0}
            onClick={() => setStatusFilter((p) => (p === 'falta_injustificada' ? 'ALL' : 'falta_injustificada'))}
            className={`cursor-pointer transition-all hover:shadow-sm border-destructive/25 ${
              statusFilter === 'falta_injustificada' ? 'ring-2 ring-destructive bg-destructive/5' : ''
            }`}
          >
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-destructive">Faltas Injustif.</p>
              <p className="text-2xl font-black text-destructive mt-1">{kpiCounts.faltasInj}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">Clique p/ filtrar faltas</p>
            </CardContent>
          </Card>

          <Card
            role="button"
            tabIndex={0}
            onClick={() => setStatusFilter((p) => (p === 'ATESTADOS_TODOS' ? 'ALL' : 'ATESTADOS_TODOS'))}
            className={`cursor-pointer transition-all hover:shadow-sm border-sky-500/25 ${
              statusFilter === 'ATESTADOS_TODOS' || statusFilter === 'atestado' ? 'ring-2 ring-sky-600 bg-sky-500/5' : ''
            }`}
          >
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-sky-700">Atestados Médicos</p>
              <p className="text-2xl font-black text-sky-700 mt-1">
                {kpiCounts.atestados}
                <span className="text-xs font-semibold text-muted-foreground ml-1.5">
                  ({kpiCounts.diasPerdidosAtestado}d)
                </span>
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">Sincronizado c/ Atestados</p>
            </CardContent>
          </Card>

          <Card
            role="button"
            tabIndex={0}
            onClick={() => setStatusFilter((p) => (p === 'extra' ? 'ALL' : 'extra'))}
            className={`cursor-pointer transition-all hover:shadow-sm border-purple-500/25 ${
              statusFilter === 'extra' ? 'ring-2 ring-purple-600 bg-purple-500/5' : ''
            }`}
          >
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-purple-700">Horas Extras</p>
              <p className="text-2xl font-black text-purple-700 mt-1">
                {kpiCounts.extras}
                {radarInsights.bloqueadosHeCount > 0 && (
                  <span className="text-[11px] font-bold text-destructive ml-1.5">
                    ({radarInsights.bloqueadosHeCount} bloq.)
                  </span>
                )}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">Teto: 3 extras / ciclo</p>
            </CardContent>
          </Card>

          <Card
            role="button"
            tabIndex={0}
            onClick={() => setStatusFilter((p) => (p === 'banco_horas' ? 'ALL' : 'banco_horas'))}
            className={`cursor-pointer transition-all hover:shadow-sm border-blue-500/25 ${
              statusFilter === 'banco_horas' ? 'ring-2 ring-blue-600 bg-blue-500/5' : ''
            }`}
          >
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">Banco de Horas</p>
              <p className="text-2xl font-black text-blue-700 mt-1">{kpiCounts.bancoHoras}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">Compensações / saldo</p>
            </CardContent>
          </Card>

          <Card
            role="button"
            tabIndex={0}
            onClick={() => setStatusFilter((p) => (p === 'AJUSTES_ABONOS' ? 'ALL' : 'AJUSTES_ABONOS'))}
            className={`cursor-pointer transition-all hover:shadow-sm border-amber-500/25 ${
              statusFilter === 'AJUSTES_ABONOS' || statusFilter === 'ajuste_ponto' || statusFilter === 'abono'
                ? 'ring-2 ring-amber-600 bg-amber-500/5'
                : ''
            }`}
          >
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Ajustes &amp; Abonos</p>
              <p className="text-2xl font-black text-amber-700 mt-1">{kpiCounts.ajustesAbonos}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {kpiCounts.ajustesOnly} ajuste(s) • {kpiCounts.abonosOnly} abono(s)
              </p>
            </CardContent>
          </Card>

          <Card
            role="button"
            tabIndex={0}
            onClick={() => setRadarFilter((p) => (p === 'ADVERTENCIAS' ? 'ALL' : 'ADVERTENCIAS'))}
            className={`cursor-pointer transition-all hover:shadow-sm border-rose-500/25 ${
              radarFilter === 'ADVERTENCIAS' ? 'ring-2 ring-rose-600 bg-rose-500/5' : ''
            }`}
          >
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Advertências</p>
              <p className="text-2xl font-black text-rose-700 mt-1">{kpiCounts.advertencias}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">Registros disciplinares</p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* BLOCO 2: Radar Preditivo & Insights Inteligentes */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <Card
          role="button"
          tabIndex={0}
          onClick={() => setRadarFilter((p) => (p === 'RISCO_HE' ? 'ALL' : 'RISCO_HE'))}
          className={`cursor-pointer transition-all hover:border-purple-500/50 ${
            radarFilter === 'RISCO_HE' ? 'ring-2 ring-purple-600 bg-purple-500/5' : ''
          }`}
        >
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-purple-700 flex items-center gap-1">
                <Flame className="w-3.5 h-3.5" /> Radar Limite Hora Extra
              </span>
              <Badge variant="secondary" className="font-mono text-[10px]">
                {radarInsights.riscoHeList.length} colab.
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              <strong className="text-destructive">{radarInsights.bloqueadosHeCount}</strong> em 3/3 (bloqueados) e{' '}
              <strong className="text-amber-700">
                {Math.max(0, radarInsights.riscoHeList.length - radarInsights.bloqueadosHeCount)}
              </strong>{' '}
              em 2/3 (alerta).
            </p>
            {radarInsights.riscoHeList.length > 0 && (
              <div className="text-[11px] font-medium text-foreground truncate pt-0.5">
                {radarInsights.riscoHeList
                  .slice(0, 2)
                  .map((r) => `${r.func.nome.split(' ')[0]} (${r.extras}/3)`)
                  .join(', ')}
                {radarInsights.riscoHeList.length > 2 ? '…' : ''}
              </div>
            )}
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => setRadarFilter((p) => (p === 'REINCIDENCIA_FALTA' ? 'ALL' : 'REINCIDENCIA_FALTA'))}
          className={`cursor-pointer transition-all hover:border-destructive/50 ${
            radarFilter === 'REINCIDENCIA_FALTA' ? 'ring-2 ring-destructive bg-destructive/5' : ''
          }`}
        >
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-destructive flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" /> Atenção / Reincidência
              </span>
              <Badge variant="secondary" className="font-mono text-[10px]">
                {radarInsights.reincidenciaList.length} colab.
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Colaboradores com ≥2 faltas injustificadas ou falta somada a advertência no ciclo.
            </p>
            {radarInsights.reincidenciaList.length > 0 && (
              <div className="text-[11px] font-medium text-foreground truncate pt-0.5">
                {radarInsights.reincidenciaList
                  .slice(0, 2)
                  .map((r) => `${r.func.nome.split(' ')[0]} (${r.faltasInj}F)`)
                  .join(', ')}
                {radarInsights.reincidenciaList.length > 2 ? '…' : ''}
              </div>
            )}
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => setRadarFilter((p) => (p === 'ATESTADO_HOJE' ? 'ALL' : 'ATESTADO_HOJE'))}
          className={`cursor-pointer transition-all hover:border-sky-500/50 ${
            radarFilter === 'ATESTADO_HOJE' ? 'ring-2 ring-sky-600 bg-sky-500/5' : ''
          }`}
        >
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-sky-700 flex items-center gap-1">
                <Stethoscope className="w-3.5 h-3.5" /> Atestados Vigentes Hoje
              </span>
              <Badge variant="secondary" className="font-mono text-[10px]">
                {radarInsights.atestadoHojeList.length} ativo(s)
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Acompanhamento automático de vigência e data prevista de retorno ao turno.
            </p>
            {radarInsights.atestadoHojeList.length > 0 && (
              <div className="text-[11px] font-medium text-sky-800 truncate pt-0.5">
                {radarInsights.atestadoHojeList
                  .slice(0, 2)
                  .map(
                    (r) =>
                      `${r.func.nome.split(' ')[0]} (Ret: ${formatDateBr(r.atestadoHoje?.returnDate).slice(0, 5)})`
                  )
                  .join(', ')}
              </div>
            )}
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => setRadarFilter((p) => (p === 'EXTERNO' ? 'ALL' : 'EXTERNO'))}
          className={`cursor-pointer transition-all hover:border-primary/50 ${
            radarFilter === 'EXTERNO' ? 'ring-2 ring-primary bg-primary/5' : ''
          }`}
        >
          <CardContent className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase text-primary flex items-center gap-1">
                <Link2 className="w-3.5 h-3.5" /> Lançamentos de Campo
              </span>
              <Badge variant="secondary" className="font-mono text-[10px]">
                {radarInsights.totalExternos} via Link
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Apontamentos enviados diretamente pelos líderes/encarregados via Link Externo.
            </p>
            {radarInsights.topLaunchers.length > 0 && (
              <div className="text-[11px] font-medium text-foreground truncate pt-0.5">
                Top: {radarInsights.topLaunchers.map(([n, c]) => `${n.split(' ')[0]} (${c})`).join(' • ')}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* BLOCO 3: Raio-X Comparativo das Escalas / Turnos */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" />
                Raio-X Comparativo por Escala / Turno Operacional
              </CardTitle>
              <CardDescription className="text-xs">
                Clique em qualquer escala para filtrar todo o painel para aquela equipe
              </CardDescription>
            </div>
            {turnoFilter !== 'ALL' && (
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setTurnoFilter('ALL')}>
                Mostrar todas as escalas
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {shiftCards.map((s) => {
            const active = turnoFilter === s.key;
            return (
              <div
                key={s.key}
                role="button"
                tabIndex={0}
                onClick={() => setTurnoFilter((prev) => (prev === s.key ? 'ALL' : s.key))}
                className={`p-3.5 rounded-xl border cursor-pointer transition-all space-y-2.5 ${
                  active
                    ? 'border-primary ring-2 ring-primary/40 bg-primary/5'
                    : 'border-border/70 bg-muted/20 hover:bg-muted/40'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${s.meta.badge}`}>
                    {s.meta.short}
                  </span>
                  <span className="text-[11px] font-mono text-muted-foreground">{s.headcount} colab.</span>
                </div>

                <div>
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-muted-foreground text-[11px]">Índice Assiduidade</span>
                    <strong
                      className={`font-mono ${
                        s.avgScore >= 92
                          ? 'text-emerald-700'
                          : s.avgScore >= 80
                          ? 'text-amber-700'
                          : 'text-destructive'
                      }`}
                    >
                      {s.avgScore}%
                    </strong>
                  </div>
                  <div className="h-1.5 bg-muted rounded-full overflow-hidden mt-1">
                    <div
                      className={`h-full rounded-full ${
                        s.avgScore >= 92 ? 'bg-emerald-500' : s.avgScore >= 80 ? 'bg-amber-500' : 'bg-destructive'
                      }`}
                      style={{ width: `${s.avgScore}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-5 gap-1 pt-1 border-t border-border/50 text-center text-[10px]">
                  <div title="Faltas Injustificadas">
                    <span className="block font-mono font-bold text-destructive">{s.faltas}</span>
                    <span className="text-muted-foreground">Falt</span>
                  </div>
                  <div title="Atestados Médicos">
                    <span className="block font-mono font-bold text-sky-700">{s.atestados}</span>
                    <span className="text-muted-foreground">Ates</span>
                  </div>
                  <div title="Horas Extras">
                    <span className="block font-mono font-bold text-purple-700">{s.extras}</span>
                    <span className="text-muted-foreground">HE</span>
                  </div>
                  <div title="Banco de Horas">
                    <span className="block font-mono font-bold text-blue-700">{s.banco}</span>
                    <span className="text-muted-foreground">BH</span>
                  </div>
                  <div title="Ajustes de Ponto & Abonos">
                    <span className="block font-mono font-bold text-amber-700">{s.ajustes}</span>
                    <span className="text-muted-foreground">Ajus</span>
                  </div>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* BLOCO 4: Mapa de Calor Calendário Tático do Ciclo */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-primary" />
                Mapa de Calor Diário de Apontamentos ({period.label})
              </CardTitle>
              <CardDescription className="text-xs">
                Clique em qualquer dia do ciclo para inspecionar quem teve apontamentos naquela data exata
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-destructive" /> Falta
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-sky-500" /> Atestado
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-purple-500" /> Extra
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-blue-500" /> Banco H.
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500" /> Ajuste/Abono
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-4 sm:grid-cols-7 md:grid-cols-10 lg:grid-cols-11 gap-1.5">
            {calendarHeatmap.map((d) => {
              const isSelected = selectedDay === d.iso;
              const isToday = d.iso === todayIso;
              const heatCls =
                d.total === 0
                  ? 'bg-muted/25 border-border/50 text-muted-foreground hover:bg-muted/50'
                  : d.faltas > 0
                  ? 'bg-destructive/10 border-destructive/30 text-foreground hover:bg-destructive/15'
                  : d.total >= 5
                  ? 'bg-purple-500/15 border-purple-500/35 text-foreground hover:bg-purple-500/20'
                  : 'bg-primary/10 border-primary/25 text-foreground hover:bg-primary/15';

              return (
                <button
                  key={d.iso}
                  type="button"
                  onClick={() => setSelectedDay((prev) => (prev === d.iso ? null : d.iso))}
                  title={`${formatDateBr(d.iso)} (${d.weekday}): ${d.total} apontamento(s)`}
                  className={`p-2 rounded-lg border text-left transition-all flex flex-col justify-between min-h-[62px] ${heatCls} ${
                    isSelected ? 'ring-2 ring-primary scale-[1.02] shadow-sm' : ''
                  }`}
                >
                  <div className="flex items-center justify-between w-full gap-1">
                    <span className={`font-mono text-[10px] font-bold ${isToday ? 'text-primary underline' : ''}`}>
                      {d.shortDate}
                    </span>
                    <span className="text-[9px] opacity-70">{d.weekday}</span>
                  </div>

                  <div className="flex items-end justify-between w-full mt-1.5">
                    <div className="flex items-center gap-0.5 flex-wrap">
                      {d.faltas > 0 && <span className="w-1.5 h-1.5 rounded-full bg-destructive" />}
                      {d.atestados > 0 && <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />}
                      {d.extras > 0 && <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />}
                      {d.banco > 0 && <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />}
                      {d.ajustes > 0 && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                    </div>
                    <span className={`font-mono text-xs font-black ${d.total === 0 ? 'opacity-30' : ''}`}>
                      {d.total}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* BLOCO 5: Gráficos Analíticos Interativos */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-primary" />
              Evolução Diária de Apontamentos por Categoria
            </CardTitle>
            <CardDescription className="text-xs">
              Volume empilhado dos dias com movimentação no filtro atual — clique no zoom para tela cheia
            </CardDescription>
          </CardHeader>
          <CardContent className="h-[270px]">
            {chartsData.dailyTimeline.length > 0 ? (
              <ExpandableChart title="Evolução Diária de Apontamentos — Gestão de Pessoas">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartsData.dailyTimeline}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} />
                    <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="Faltas Inj." stackId="p" fill="#ef4444" />
                    <Bar dataKey="Atestados" stackId="p" fill="#0ea5e9" />
                    <Bar dataKey="Horas Extras" stackId="p" fill="#8b5cf6" />
                    <Bar dataKey="Banco Horas" stackId="p" fill="#3b82f6" />
                    <Bar dataKey="Ajustes / Abonos" stackId="p" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ExpandableChart>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                Nenhum apontamento para os filtros selecionados.
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold">Mix por Tipo de Apontamento</CardTitle>
            <CardDescription className="text-xs">Clique em qualquer etiqueta para filtrar</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="h-[180px]">
              {chartsData.statusPie.length > 0 ? (
                <ExpandableChart title="Distribuição por Tipo de Apontamento">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={chartsData.statusPie}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius="48%"
                        outerRadius="82%"
                        paddingAngle={2}
                      >
                        {chartsData.statusPie.map((entry) => (
                          <Cell key={entry.status} fill={entry.fill} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </ExpandableChart>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">Sem dados</div>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {chartsData.statusPie.map((entry) => (
                <button
                  key={entry.status}
                  type="button"
                  onClick={() => setStatusFilter((prev) => (prev === entry.status ? 'ALL' : entry.status))}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-all ${
                    statusFilter === entry.status
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-muted/30 hover:bg-muted text-foreground'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.fill }} />
                  <span>{entry.short}:</span>
                  <span className="font-mono font-bold">{entry.value}</span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Concentração por Cargo / Função Operacional */}
      {chartsData.topCargos.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-primary" />
              Concentração de Extras × Ausências por Cargo / Função Operacional
            </CardTitle>
            <CardDescription className="text-xs">
              Identifica rapidamente quais funções demandam mais horas extras ou sofrem maior impacto de ausências
            </CardDescription>
          </CardHeader>
          <CardContent className="h-[230px]">
            <ExpandableChart title="Apontamentos por Cargo / Função">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartsData.topCargos} layout="vertical" margin={{ left: 16, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} />
                  <YAxis
                    type="category"
                    dataKey="cargoShort"
                    width={150}
                    tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                  />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Extras" stackId="c" fill="#8b5cf6" />
                  <Bar dataKey="Ausências" stackId="c" fill="#ef4444" />
                  <Bar dataKey="Outros" stackId="c" fill="#3b82f6" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ExpandableChart>
          </CardContent>
        </Card>
      )}

      {/* BLOCO 6: Matriz 360° de Colaboradores & Feed Ao Vivo */}
      <Tabs defaultValue="matriz" className="w-full">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <TabsList className="bg-card border border-border p-1 h-auto">
            <TabsTrigger value="matriz" className="text-xs sm:text-sm px-4 py-2">
              Matriz &amp; Score 360° por Colaborador ({filteredCollaborators.length})
            </TabsTrigger>
            <TabsTrigger value="feed" className="text-xs sm:text-sm px-4 py-2">
              Feed Detalhado de Apontamentos ({filteredAttendance.length})
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-2">
            <ArrowUpDown className="w-3.5 h-3.5 text-muted-foreground" />
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
              <SelectTrigger className="w-[210px] h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="OCORRENCIAS_DESC">Maior Volume de Apontamentos</SelectItem>
                <SelectItem value="SCORE_ASC">Menor Score Assiduidade (Críticos)</SelectItem>
                <SelectItem value="EXTRAS_DESC">Mais Horas Extras no Ciclo</SelectItem>
                <SelectItem value="FALTAS_DESC">Mais Faltas / Advertências</SelectItem>
                <SelectItem value="NOME_ASC">Ordem Alfabética (A–Z)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <TabsContent value="matriz" className="mt-0">
          <Card>
            <CardContent className="p-0 overflow-x-auto max-h-[540px] overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-muted/95 z-10">
                  <tr className="border-b border-border text-[10px] font-bold uppercase text-muted-foreground">
                    <th className="text-left px-4 py-2.5">Colaborador</th>
                    <th className="text-center px-2.5 py-2.5">Escala</th>
                    <th className="text-center px-2.5 py-2.5">Situação Hoje</th>
                    <th className="text-center px-2.5 py-2.5">Faltas</th>
                    <th className="text-center px-2.5 py-2.5">Atestados</th>
                    <th className="text-center px-2.5 py-2.5">Horas Extras</th>
                    <th className="text-center px-2.5 py-2.5">Banco H.</th>
                    <th className="text-center px-2.5 py-2.5">Ajuste/Abono</th>
                    <th className="text-center px-2.5 py-2.5">Adv.</th>
                    <th className="text-left px-3 py-2.5 min-w-[130px]">Score Ciclo</th>
                    <th className="text-right px-4 py-2.5">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {filteredCollaborators.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-12 text-center text-muted-foreground">
                        Nenhum colaborador encontrado para os filtros ativos.
                      </td>
                    </tr>
                  ) : (
                    filteredCollaborators.map((row) => {
                      const f = row.func;
                      const tMeta = TURNO_META[f.turno || ''];
                      return (
                        <tr
                          key={f.id}
                          onClick={() => setRaioXEmpId(f.id)}
                          className="hover:bg-muted/35 cursor-pointer transition-colors"
                        >
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2.5">
                              {f.foto_url ? (
                                <img
                                  src={f.foto_url}
                                  alt={f.nome}
                                  className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center shrink-0">
                                  {f.nome.charAt(0)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-bold text-foreground truncate max-w-[220px]">{f.nome}</p>
                                <p className="text-[11px] text-muted-foreground truncate max-w-[220px]">
                                  {f.cargo}
                                  {f.frente_atendimento ? ` • ${f.frente_atendimento}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                            {tMeta ? (
                              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${tMeta.badge}`}>
                                {tMeta.short}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                            {row.atestadoHoje ? (
                              <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 text-[10px] font-bold">
                                Atestado (Ret {formatDateBr(row.atestadoHoje.returnDate).slice(0, 5)})
                              </span>
                            ) : row.feriasHoje ? (
                              <span className="px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-700 text-[10px] font-bold">
                                Em Férias
                              </span>
                            ) : row.bloqueadoHe ? (
                              <span className="px-2 py-0.5 rounded-full bg-destructive/15 text-destructive text-[10px] font-bold">
                                Limite HE 3/3
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 text-[10px] font-semibold">
                                Operacional
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-mono">
                            {row.faltasInj > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-destructive/15 text-destructive font-bold">
                                {row.faltasInj}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/40">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-mono">
                            {row.atestados > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 font-bold">
                                {row.atestados} ({row.diasAtestado}d)
                              </span>
                            ) : (
                              <span className="text-muted-foreground/40">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-mono">
                            {row.extras > 0 ? (
                              <span
                                className={`px-2 py-0.5 rounded-full font-bold ${
                                  row.bloqueadoHe
                                    ? 'bg-destructive/15 text-destructive'
                                    : row.extras === 2
                                    ? 'bg-amber-500/15 text-amber-800'
                                    : 'bg-purple-500/15 text-purple-700'
                                }`}
                              >
                                {row.extras}/3
                              </span>
                            ) : (
                              <span className="text-muted-foreground/40">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-mono">
                            {row.bancoHoras > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-700 font-bold">
                                {row.bancoHoras}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/40">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-mono">
                            {row.ajustes + row.abonos > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 font-bold">
                                {row.ajustes + row.abonos}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/40">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-mono">
                            {row.advCount > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 font-bold">
                                {row.advCount}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/40">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    row.score >= 90
                                      ? 'bg-emerald-500'
                                      : row.score >= 75
                                      ? 'bg-amber-500'
                                      : 'bg-destructive'
                                  }`}
                                  style={{ width: `${row.score}%` }}
                                />
                              </div>
                              <span className="font-mono font-bold w-8 text-right">{row.score}</span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs gap-1"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRaioXEmpId(f.id);
                              }}
                            >
                              <Activity className="w-3.5 h-3.5 text-primary" /> Raio-X
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="feed" className="mt-0">
          <Card>
            <CardContent className="p-0 overflow-x-auto max-h-[540px] overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-muted/95 z-10">
                  <tr className="border-b border-border text-[10px] font-bold uppercase text-muted-foreground">
                    <th className="text-left px-4 py-2.5">Data</th>
                    <th className="text-left px-3 py-2.5">Colaborador</th>
                    <th className="text-center px-2.5 py-2.5">Escala</th>
                    <th className="text-center px-2.5 py-2.5">Tipo de Apontamento</th>
                    <th className="text-left px-3 py-2.5">Detalhes / Observação</th>
                    <th className="text-left px-3 py-2.5">Origem</th>
                    <th className="text-right px-4 py-2.5">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {filteredAttendance.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-muted-foreground">
                        Nenhum apontamento registrado neste recorte.
                      </td>
                    </tr>
                  ) : (
                    filteredAttendance.map((a) => {
                      const f = funcMap[a.employee_id];
                      const sMeta = STATUS_META[a.status];
                      const tMeta = TURNO_META[f?.turno || ''];
                      const isMed = a.status === 'atestado' || a.status === 'afastamento';
                      return (
                        <tr key={a.id} className="hover:bg-muted/30">
                          <td className="px-4 py-2.5 font-mono whitespace-nowrap font-semibold">
                            {formatDateBr(a.date)}
                          </td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => setRaioXEmpId(a.employee_id)}
                              className="font-bold text-foreground hover:text-primary hover:underline text-left"
                            >
                              {f?.nome || 'Colaborador'}
                            </button>
                            <div className="text-[10px] text-muted-foreground">{f?.cargo}</div>
                          </td>
                          <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                            {tMeta ? (
                              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${tMeta.badge}`}>
                                {tMeta.short}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                            <span
                              className={`inline-flex px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${
                                sMeta?.badge || 'bg-muted text-foreground'
                              }`}
                            >
                              {sMeta?.label || a.status}
                              {isMed && a.dias_afastamento ? ` (${a.dias_afastamento}d)` : ''}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 max-w-[300px]">
                            <div className="truncate">{a.observation || '—'}</div>
                            {isMed && (
                              <div className="text-[10px] text-sky-700 font-medium mt-0.5">
                                Retorno: {formatDateBr(calcReturnDateIso(a.date, Number(a.dias_afastamento || 1)))}
                                {canSeeMedicalSensitive && a.cid ? ` • CID ${a.cid}` : ''}
                                {canSeeMedicalSensitive && a.crm ? ` • CRM ${a.crm}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {a.launched_by_name ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary">
                                <Link2 className="w-3 h-3" /> {a.launched_by_name}
                              </span>
                            ) : (
                              <span className="text-[10px] text-muted-foreground">Painel Interno</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => navigate(`/funcionario/${a.employee_id}`)}
                            >
                              <Eye className="w-3.5 h-3.5 mr-1" /> Perfil
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* MODAL 1: RAIO-X 360° DO COLABORADOR */}
      <Dialog open={Boolean(selectedCollaborator360)} onOpenChange={(o) => !o && setRaioXEmpId(null)}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          {selectedCollaborator360 && (() => {
            const c = selectedCollaborator360;
            const f = c.func;
            const tMeta = TURNO_META[f.turno || ''];
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-3">
                    {f.foto_url ? (
                      <img
                        src={f.foto_url}
                        alt={f.nome}
                        className="w-11 h-11 rounded-full object-cover border border-border"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-primary/10 text-primary font-black text-lg flex items-center justify-center">
                        {f.nome.charAt(0)}
                      </div>
                    )}
                    <div>
                      <div className="text-base font-extrabold">{f.nome}</div>
                      <div className="text-xs font-normal text-muted-foreground flex items-center gap-2 flex-wrap mt-0.5">
                        <span>{f.cargo}</span>
                        {tMeta && (
                          <span className={`px-2 py-0.2 rounded-full border text-[10px] font-bold ${tMeta.badge}`}>
                            {tMeta.label}
                          </span>
                        )}
                        {f.frente_atendimento && <span>• {f.frente_atendimento}</span>}
                      </div>
                    </div>
                  </DialogTitle>
                  <DialogDescription className="text-xs">
                    Resumo consolidado de apontamentos no período {period.label}
                  </DialogDescription>
                </DialogHeader>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2">
                  <div className="p-2.5 rounded-xl bg-muted/40 border border-border text-center">
                    <span className="text-[10px] uppercase text-muted-foreground block">Score</span>
                    <strong className="text-base font-black text-primary">{c.score}</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-destructive/5 border border-destructive/20 text-center">
                    <span className="text-[10px] uppercase text-destructive block">Faltas</span>
                    <strong className="text-base font-black text-destructive">{c.faltasInj}</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-sky-500/5 border border-sky-500/20 text-center">
                    <span className="text-[10px] uppercase text-sky-700 block">Atestados</span>
                    <strong className="text-base font-black text-sky-700">
                      {c.atestados} ({c.diasAtestado}d)
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-purple-500/5 border border-purple-500/20 text-center">
                    <span className="text-[10px] uppercase text-purple-700 block">Extras</span>
                    <strong className="text-base font-black text-purple-700">{c.extras}/3</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-blue-500/5 border border-blue-500/20 text-center">
                    <span className="text-[10px] uppercase text-blue-700 block">Banco H.</span>
                    <strong className="text-base font-black text-blue-700">{c.bancoHoras}</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-amber-500/5 border border-amber-500/20 text-center">
                    <span className="text-[10px] uppercase text-amber-700 block">Ajuste/Ab.</span>
                    <strong className="text-base font-black text-amber-700">{c.ajustes + c.abonos}</strong>
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Linha do Tempo no Período ({c.records.length + c.warnings.length})
                  </h4>
                  {c.records.length === 0 && c.warnings.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-6 text-center bg-muted/20 rounded-xl">
                      Nenhuma ocorrência ou apontamento neste ciclo — 100% assíduo.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                      {c.records.map((r) => {
                        const sMeta = STATUS_META[r.status];
                        const isMed = r.status === 'atestado' || r.status === 'afastamento';
                        return (
                          <div
                            key={r.id}
                            className="p-2.5 rounded-xl border border-border/70 bg-muted/20 flex items-start justify-between gap-2 text-xs"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-bold">{formatDateBr(r.date)}</span>
                                <span
                                  className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                                    sMeta?.badge || 'bg-muted'
                                  }`}
                                >
                                  {sMeta?.label || r.status}
                                  {isMed && r.dias_afastamento ? ` (${r.dias_afastamento}d)` : ''}
                                </span>
                                {r.launched_by_name && (
                                  <span className="text-[10px] text-primary font-semibold">
                                    • Externo: {r.launched_by_name}
                                  </span>
                                )}
                              </div>
                              {r.observation && <p className="text-muted-foreground">{r.observation}</p>}
                              {isMed && (
                                <p className="text-[11px] text-sky-700 font-medium">
                                  Retorno previsto:{' '}
                                  {formatDateBr(calcReturnDateIso(r.date, Number(r.dias_afastamento || 1)))}
                                  {canSeeMedicalSensitive && r.cid ? ` • CID ${r.cid}` : ''}
                                  {canSeeMedicalSensitive && r.crm ? ` • CRM ${r.crm}` : ''}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {c.warnings.map((w) => (
                        <div
                          key={w.id}
                          className="p-2.5 rounded-xl border border-destructive/30 bg-destructive/5 text-xs space-y-0.5"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-destructive">{formatDateBr(w.date)}</span>
                            <Badge variant="destructive" className="text-[10px]">
                              Advertência: {w.reason}
                            </Badge>
                          </div>
                          {w.observation && <p className="text-muted-foreground">{w.observation}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
                  {canLaunchPonto ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs gap-1.5"
                      onClick={() => {
                        const empId = f.id;
                        setRaioXEmpId(null);
                        openQuickLaunch(empId);
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" /> Lançar Apontamento
                    </Button>
                  ) : (
                    <div />
                  )}
                  <Button
                    size="sm"
                    className="text-xs gap-1.5"
                    onClick={() => {
                      setRaioXEmpId(null);
                      navigate(`/funcionario/${f.id}`);
                    }}
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Abrir Prontuário Completo
                  </Button>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* MODAL 2: LANÇAMENTO RÁPIDO DE APONTAMENTO */}
      <Dialog open={launchOpen} onOpenChange={setLaunchOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Lançamento Rápido de Apontamento</DialogTitle>
            <DialogDescription className="text-xs">
              Sincronizado instantaneamente com Ponto, Atestados e Perfil do Colaborador.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5 pt-2">
            <div className="space-y-1">
              <Label className="text-xs">Colaborador *</Label>
              <ColaboradorSearchSelect
                colaboradores={funcionarios}
                value={launchForm.employee_id}
                onValueChange={(v) => setLaunchForm((p) => ({ ...p, employee_id: v }))}
                placeholder="Pesquisar colaborador por nome, função ou letra..."
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Data *</Label>
                <Input
                  type="date"
                  value={launchForm.date}
                  onChange={(e) => setLaunchForm((p) => ({ ...p, date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Tipo de Apontamento *</Label>
                <Select
                  value={launchForm.status}
                  onValueChange={(v) => setLaunchForm((p) => ({ ...p, status: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUICK_LAUNCH_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {launchForm.status === 'atestado' && (
              <>
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <Label className="text-xs">Nº de Dias *</Label>
                    <Input
                      type="number"
                      min={1}
                      value={launchForm.dias_afastamento}
                      onChange={(e) => setLaunchForm((p) => ({ ...p, dias_afastamento: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">CID</Label>
                    <FastInput
                      value={launchForm.cid}
                      onValueChange={(v) => setLaunchForm((p) => ({ ...p, cid: v }))}
                      placeholder="Ex: M54.5"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">CRM</Label>
                    <FastInput
                      value={launchForm.crm}
                      onValueChange={(v) => setLaunchForm((p) => ({ ...p, crm: v }))}
                      placeholder="Ex: 12345-ES"
                    />
                  </div>
                </div>
                {launchForm.date && parseInt(launchForm.dias_afastamento || '1', 10) > 0 && (
                  <div className="bg-blue-500/10 border border-blue-500/25 rounded-lg p-2.5 text-xs text-blue-700 flex items-center justify-between">
                    <span className="font-semibold uppercase tracking-wider">Previsão de Retorno:</span>
                    <strong>
                      {formatDateBr(
                        calcReturnDateIso(launchForm.date, parseInt(launchForm.dias_afastamento || '1', 10) || 1)
                      )}
                    </strong>
                  </div>
                )}
              </>
            )}

            <div className="space-y-1">
              <Label className="text-xs">
                {launchForm.status === 'atestado' ? 'Observação / Clínica' : 'Observação / Motivo'}
              </Label>
              <FastInput
                value={launchForm.observation}
                onValueChange={(v) => setLaunchForm((p) => ({ ...p, observation: v }))}
                placeholder={
                  launchForm.status === 'atestado'
                    ? 'Hospital/clínica, restrições de retorno, etc.'
                    : 'Ex: Dobrou turno na Pipa / Ajuste de marcação...'
                }
              />
            </div>

            <Button className="w-full" onClick={handleSaveQuickLaunch} disabled={savingLaunch}>
              {savingLaunch && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Salvar Apontamento
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
