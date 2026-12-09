import { useState, useEffect, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import {
  Palmtree, Plus, Trash2, Pencil, Upload, Download, Search,
  Sun, CheckCircle2, Calendar, Eye, RefreshCw, Loader2, FileText, Megaphone, Copy, Image as ImageIcon,
  ArrowUpDown, ArrowUp, ArrowDown
} from 'lucide-react';
import {
  renderAgendaFeriasPageCanvas,
  downloadAgendaFeriasPdf,
  downloadAgendaFeriasPng,
  type AgendaFeriasPostItem,
} from '@/lib/agenda-ferias-postagem';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FastInput } from '@/components/ui/fast-input';
import { FastTextarea } from '@/components/ui/fast-textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { readExcelRows, parseExcelDate, writeExcelFile } from '@/lib/excel';
import { calcularSituacaoFerias } from '@/lib/colaboradores-import';
import {
  decodeDpVacationMeta,
  findSeedForEmployeeName,
  parseDominioFeriasPdf,
  recordToDpMeta,
  syncDominioFeriasToSupabase,
  type DpVacationMeta,
} from '@/lib/ferias-dominio-service';
import { FERIAS_PORTO_SEED } from '@/lib/ferias-porto-seed';
import { usePermissions } from '@/hooks/usePermissions';
import { ColaboradorSearchSelect } from '@/components/colaboradores/ColaboradorSearchSelect';

interface VacationRecord {
  id: string;
  employee_id: string;
  days_count: number;
  scheduled_month: string;
  start_date: string | null;
  end_date: string | null;
  remaining_days: number | null;
  last_vacation_year1?: string | null;
  last_vacation_year2?: string | null;
  observation: string;
  employee_name?: string;
  turno?: string;
  letra?: string;
  cargo?: string;
  departamento?: string;
}

interface Func {
  id: string;
  nome: string;
  turno: string;
  letra: string;
  cargo: string;
  departamento: string;
  status_colaborador?: string | null;
  data_admissao?: string | null;
  ultima_ferias?: string | null;
}

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const AUTO_SYNC_STORAGE_KEY = 'busato_ferias_dp_synced_20261109_v1';

function formatDate(d: string | null | undefined) {
  if (!d) return '—';
  return new Date(d + 'T00:00:00').toLocaleDateString('pt-BR');
}

function hasScheduledVacation(v?: VacationRecord | null): boolean {
  return Boolean(v && (v.start_date || (v.scheduled_month && v.scheduled_month.trim() !== '')));
}

type VencSortKey = 'nome' | 'escala' | 'admissao' | 'aquisitivo' | 'limite' | 'ultima' | 'programacao';
type ProgSortKey = 'nome' | 'cargo' | 'mes' | 'dias' | 'inicio' | 'fim' | 'status';
type SortDir = 'asc' | 'desc';

function compareNullable(a: string | number | null | undefined, b: string | number | null | undefined, dir: SortDir): number {
  const aEmpty = a === null || a === undefined || a === '';
  const bEmpty = b === null || b === undefined || b === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1; // vazios sempre ficam por último
  if (bEmpty) return -1;

  let cmp = 0;
  if (typeof a === 'number' && typeof b === 'number') {
    cmp = a - b;
  } else {
    cmp = String(a).localeCompare(String(b), 'pt-BR', { sensitivity: 'base', numeric: true });
  }
  return dir === 'asc' ? cmp : -cmp;
}

function SortableTh({
  label,
  active,
  dir,
  align = 'left',
  onClick,
  className = '',
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  align?: 'left' | 'center' | 'right';
  onClick: () => void;
  className?: string;
}) {
  const justify = align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-start';
  return (
    <th className={`px-3 py-2.5 font-bold uppercase select-none ${className}`}>
      <button
        type="button"
        onClick={onClick}
        title={`Ordenar por ${label} (${active && dir === 'asc' ? 'decrescente' : 'crescente'})`}
        className={`group inline-flex items-center gap-1 w-full ${justify} hover:text-foreground transition-colors ${
          active ? 'text-primary' : 'text-muted-foreground'
        }`}
      >
        <span>{label}</span>
        {active ? (
          dir === 'asc' ? (
            <ArrowUp className="w-3.5 h-3.5 shrink-0 text-primary" />
          ) : (
            <ArrowDown className="w-3.5 h-3.5 shrink-0 text-primary" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 shrink-0 opacity-45 group-hover:opacity-100 transition-opacity" />
        )}
      </button>
    </th>
  );
}

export default function Ferias() {
  const navigate = useNavigate();
  const { canCreate, canEdit, canDelete } = usePermissions();

  const [funcionarios, setFuncionarios] = useState<Func[]>([]);
  const [vacations, setVacations] = useState<VacationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingDp, setSyncingDp] = useState(false);

  const [feriasFilter, setFeriasFilter] = useState<'TODOS' | 'VENCIDA' | 'VENCENDO' | 'EM_DIA' | 'SEM_DATA'>('TODOS');
  const [monthFilter, setMonthFilter] = useState<string>('todos');
  const [search, setSearch] = useState('');
  const [savingDatesId, setSavingDatesId] = useState<string | null>(null);
  const [vencSort, setVencSort] = useState<{ key: VencSortKey; dir: SortDir }>({ key: 'limite', dir: 'asc' });
  const [progSort, setProgSort] = useState<{ key: ProgSortKey; dir: SortDir }>({ key: 'inicio', dir: 'asc' });

  const [vacDialogOpen, setVacDialogOpen] = useState(false);
  const [editVacDialogOpen, setEditVacDialogOpen] = useState(false);
  const [bulletinDialogOpen, setBulletinDialogOpen] = useState(false);
  const [bulletinMonth, setBulletinMonth] = useState<string>(() => {
    const nextIdx = (new Date().getMonth() + 1) % 12;
    return MESES[nextIdx];
  });
  const [bulletinYear, setBulletinYear] = useState<string>(() => {
    const now = new Date();
    return String(now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear());
  });
  const [customPostItems, setCustomPostItems] = useState<AgendaFeriasPostItem[]>([]);
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const feriasFileRef = useRef<HTMLInputElement>(null);
  const didCheckAutoSyncRef = useRef(false);

  const [vacForm, setVacForm] = useState({
    employee_id: '',
    days_count: '30',
    scheduled_month: '',
    start_date: '',
    end_date: '',
    observation: '',
  });

  const [editVacForm, setEditVacForm] = useState({
    id: '',
    employee_id: '',
    days_count: '30',
    scheduled_month: '',
    start_date: '',
    end_date: '',
    observation: '',
  });

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchData(); }, []);

  async function fetchData() {
    setLoading(true);
    const [fRes, vacRes] = await Promise.all([
      supabase
        .from('funcionarios')
        .select('id, nome, turno, letra, cargo, departamento, status_colaborador, data_admissao, ultima_ferias')
        .order('nome'),
      supabase.from('vacation_control').select('*').order('start_date', { ascending: true }),
    ]);

    const funcs = ((fRes.data || []) as Func[]).filter(
      (f) => (f.status_colaborador || 'ATIVO').toUpperCase() !== 'DESLIGADO'
    );
    setFuncionarios(funcs);

    const empIds = new Set(funcs.map((f) => f.id));
    const mapById = Object.fromEntries(funcs.map((f) => [f.id, f]));

    const loadedVacs: VacationRecord[] = (vacRes.data || [])
      .filter((v) => empIds.has(v.employee_id))
      .map((v) => ({
        ...v,
        observation: v.observation || '',
        scheduled_month: v.scheduled_month || '',
        days_count: v.days_count || 30,
        employee_name: mapById[v.employee_id]?.nome || 'Colaborador',
        turno: mapById[v.employee_id]?.turno,
        letra: mapById[v.employee_id]?.letra,
        cargo: mapById[v.employee_id]?.cargo,
        departamento: mapById[v.employee_id]?.departamento,
      }));

    setVacations(loadedVacs);
    setLoading(false);

    // Auto-sincroniza na primeira visita caso a base oficial DP Porto ainda não esteja gravada no banco
    if (!didCheckAutoSyncRef.current && (canCreate('ferias') || canEdit('ferias'))) {
      didCheckAutoSyncRef.current = true;
      const syncedMetaCount = loadedVacs.filter((v) => Boolean(decodeDpVacationMeta(v.last_vacation_year2))).length;
      const alreadySyncedFlag = localStorage.getItem(AUTO_SYNC_STORAGE_KEY) === '1';
      if (syncedMetaCount < 90 && !alreadySyncedFlag) {
        handleSyncOfficialDpSeed(true);
      }
    }
  }

  async function handleSyncOfficialDpSeed(silentStart = false) {
    if (!canCreate('ferias') && !canEdit('ferias')) {
      toast.error('Sem permissão para sincronizar dados de férias.');
      return;
    }
    setSyncingDp(true);
    if (!silentStart) {
      toast.info('Sincronizando os 108 colaboradores do relatório oficial de Férias DP...');
    }
    try {
      const res = await syncDominioFeriasToSupabase(FERIAS_PORTO_SEED, { createMissing: true });
      localStorage.setItem(AUTO_SYNC_STORAGE_KEY, '1');
      toast.success(
        `Base DP Porto sincronizada: ${res.syncedVacations} controles de férias, ${res.updatedEmployees} admissões atualizadas${
          res.createdEmployees > 0 ? ` e ${res.createdEmployees} novo(s) colaborador(es)` : ''
        }!`
      );
      await fetchData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao sincronizar base DP.';
      toast.error('Erro na sincronização DP: ' + msg);
    } finally {
      setSyncingDp(false);
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);

  const vencimentoRows = useMemo(() => {
    return funcionarios.map((f) => {
      const vac = vacations.find((v) => v.employee_id === f.id);
      const dbMeta = decodeDpVacationMeta(vac?.last_vacation_year2);
      const seedRec = !dbMeta ? findSeedForEmployeeName(f.nome) : null;
      const dpMeta: DpVacationMeta | null = dbMeta || (seedRec ? recordToDpMeta(seedRec) : null);

      const effectiveAdmissao = f.data_admissao || seedRec?.dataAdmissao || null;
      const effectiveUltima =
        f.ultima_ferias ||
        (vac?.end_date && vac.end_date <= todayIso ? vac.end_date : null);

      const sit = calcularSituacaoFerias(effectiveAdmissao, effectiveUltima, dpMeta, {
        startDate: vac?.start_date,
        endDate: vac?.end_date,
      });
      const isScheduled = hasScheduledVacation(vac);
      return { func: f, vac, dpMeta, effectiveAdmissao, effectiveUltima, sit, isScheduled };
    });
  }, [funcionarios, vacations, todayIso]);

  const vencidasCount = vencimentoRows.filter((r) => r.sit.situacao === 'VENCIDA').length;
  const vencendoCount = vencimentoRows.filter((r) => r.sit.situacao === 'VENCENDO').length;
  const emDiaCount = vencimentoRows.filter((r) => r.sit.situacao === 'EM_DIA').length;
  const semDataCount = vencimentoRows.filter((r) => r.sit.situacao === 'SEM_DATA').length;

  const scheduledVacationsOnly = useMemo(
    () => vacations.filter((v) => hasScheduledVacation(v)),
    [vacations]
  );

  const emFeriasHoje = useMemo(() => {
    return scheduledVacationsOnly.filter(
      (v) => v.start_date && v.end_date && todayIso >= v.start_date && todayIso <= v.end_date
    );
  }, [scheduledVacationsOnly, todayIso]);

  const proximasSaidas = useMemo(() => {
    return scheduledVacationsOnly
      .filter((v) => (v.start_date && v.start_date > todayIso) || (!v.start_date && v.scheduled_month))
      .sort((a, b) => (a.start_date || '9999').localeCompare(b.start_date || '9999'));
  }, [scheduledVacationsOnly, todayIso]);

  function toggleVencSort(key: VencSortKey) {
    setVencSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: 'asc' }
    );
  }

  function toggleProgSort(key: ProgSortKey) {
    setProgSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: 'asc' }
    );
  }

  const filteredVencimentos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vencimentoRows
      .filter((r) => {
        if (feriasFilter !== 'TODOS' && r.sit.situacao !== feriasFilter) return false;
        if (q) {
          return (
            r.func.nome.toLowerCase().includes(q) ||
            r.func.cargo.toLowerCase().includes(q) ||
            (r.func.departamento || '').toLowerCase().includes(q) ||
            String(r.sit.codigoDp || '').includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const { key, dir } = vencSort;
        let cmp = 0;
        if (key === 'nome') {
          cmp = compareNullable(a.func.nome, b.func.nome, dir);
        } else if (key === 'escala') {
          const escA = a.func.letra ? `Letra ${a.func.letra} ${a.func.turno || ''}` : a.func.turno || '';
          const escB = b.func.letra ? `Letra ${b.func.letra} ${b.func.turno || ''}` : b.func.turno || '';
          cmp = compareNullable(escA, escB, dir);
        } else if (key === 'admissao') {
          cmp = compareNullable(a.effectiveAdmissao, b.effectiveAdmissao, dir);
        } else if (key === 'aquisitivo') {
          cmp = compareNullable(a.sit.inicioAquisitivo, b.sit.inicioAquisitivo, dir);
        } else if (key === 'limite') {
          cmp = compareNullable(
            a.sit.limiteGozo || a.sit.proximoVencimento,
            b.sit.limiteGozo || b.sit.proximoVencimento,
            dir
          );
        } else if (key === 'ultima') {
          cmp = compareNullable(a.func.ultima_ferias, b.func.ultima_ferias, dir);
        } else if (key === 'programacao') {
          const progA = a.isScheduled && a.vac ? a.vac.start_date || a.vac.scheduled_month || '' : '';
          const progB = b.isScheduled && b.vac ? b.vac.start_date || b.vac.scheduled_month || '' : '';
          cmp = compareNullable(progA, progB, dir);
        }
        if (cmp !== 0) return cmp;
        return a.func.nome.localeCompare(b.func.nome, 'pt-BR');
      });
  }, [vencimentoRows, feriasFilter, search, vencSort]);

  const filteredVacations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scheduledVacationsOnly
      .filter((v) => {
        if (monthFilter !== 'todos' && (v.scheduled_month || '').toLowerCase() !== monthFilter.toLowerCase()) return false;
        if (q) {
          return (
            (v.employee_name || '').toLowerCase().includes(q) ||
            (v.cargo || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const { key, dir } = progSort;
        let cmp = 0;
        if (key === 'nome') {
          cmp = compareNullable(a.employee_name, b.employee_name, dir);
        } else if (key === 'cargo') {
          cmp = compareNullable(`${a.cargo || ''} ${a.letra || ''}`.trim(), `${b.cargo || ''} ${b.letra || ''}`.trim(), dir);
        } else if (key === 'mes') {
          const mA = MESES.findIndex((m) => m.toLowerCase() === (a.scheduled_month || '').toLowerCase());
          const mB = MESES.findIndex((m) => m.toLowerCase() === (b.scheduled_month || '').toLowerCase());
          cmp = compareNullable(mA >= 0 ? mA : null, mB >= 0 ? mB : null, dir);
        } else if (key === 'dias') {
          cmp = compareNullable(a.days_count, b.days_count, dir);
        } else if (key === 'inicio') {
          cmp = compareNullable(a.start_date, b.start_date, dir);
        } else if (key === 'fim') {
          cmp = compareNullable(a.end_date, b.end_date, dir);
        } else if (key === 'status') {
          const getSt = (v: VacationRecord) =>
            v.start_date && v.end_date && todayIso >= v.start_date && todayIso <= v.end_date
              ? 0
              : v.end_date && v.end_date < todayIso
                ? 2
                : 1;
          cmp = compareNullable(getSt(a), getSt(b), dir);
        }
        if (cmp !== 0) return cmp;
        return (a.employee_name || '').localeCompare(b.employee_name || '', 'pt-BR');
      });
  }, [scheduledVacationsOnly, monthFilter, search, progSort, todayIso]);

  async function handleUpdateEmpDates(empId: string, field: 'data_admissao' | 'ultima_ferias', value: string) {
    if (!canEdit('ferias') && !canEdit('colaboradores')) {
      toast.error('Sem permissão para alterar datas cadastrais.');
      return;
    }
    setSavingDatesId(empId);
    const { error } = await supabase.from('funcionarios').update({ [field]: value || null }).eq('id', empId);
    setSavingDatesId(null);
    if (error) {
      toast.error('Erro ao salvar data: ' + error.message);
      return;
    }
    setFuncionarios((prev) => prev.map((f) => (f.id === empId ? { ...f, [field]: value || null } : f)));
    toast.success(field === 'data_admissao' ? 'Data de admissão salva!' : 'Última data de férias salva!');
  }

  function handleStartDateAutoEnd(startStr: string, daysStr: string) {
    if (!startStr) return '';
    const days = Math.max(1, parseInt(daysStr) || 30);
    const dt = new Date(startStr + 'T00:00:00');
    dt.setDate(dt.getDate() + days - 1);
    return dt.toISOString().slice(0, 10);
  }

  async function handleCreateVacation() {
    if (!vacForm.employee_id) {
      toast.error('Selecione o colaborador.');
      return;
    }
    const existingVac = vacations.find((v) => v.employee_id === vacForm.employee_id);
    const daysCountNum = Math.max(1, Math.min(30, parseInt(vacForm.days_count) || 30));
    const { error } = await supabase.from('vacation_control').upsert(
      {
        employee_id: vacForm.employee_id,
        days_count: daysCountNum,
        scheduled_month: vacForm.scheduled_month,
        start_date: vacForm.start_date || null,
        end_date: vacForm.end_date || null,
        observation: vacForm.observation,
        last_vacation_year1: existingVac?.last_vacation_year1 ?? '',
        last_vacation_year2: existingVac?.last_vacation_year2 ?? '',
        remaining_days: Math.max(0, 30 - daysCountNum),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'employee_id' }
    );
    if (error) {
      toast.error('Erro ao programar férias: ' + error.message);
      return;
    }
    if (vacForm.end_date && vacForm.end_date <= todayIso) {
      await supabase.from('funcionarios').update({ ultima_ferias: vacForm.end_date }).eq('id', vacForm.employee_id);
    }
    setVacDialogOpen(false);
    setVacForm({ employee_id: '', days_count: '30', scheduled_month: '', start_date: '', end_date: '', observation: '' });
    toast.success('Programação de férias registrada!');
    fetchData();
  }

  function openEditVacation(v: VacationRecord) {
    setEditVacForm({
      id: v.id,
      employee_id: v.employee_id,
      days_count: String(v.days_count || 30),
      scheduled_month: v.scheduled_month || '',
      start_date: v.start_date || '',
      end_date: v.end_date || '',
      observation: v.observation || '',
    });
    setEditVacDialogOpen(true);
  }

  async function handleEditVacation() {
    if (!editVacForm.id) return;
    const daysCountNum = Math.max(1, Math.min(30, parseInt(editVacForm.days_count) || 30));
    const { error } = await supabase
      .from('vacation_control')
      .update({
        days_count: daysCountNum,
        scheduled_month: editVacForm.scheduled_month,
        start_date: editVacForm.start_date || null,
        end_date: editVacForm.end_date || null,
        observation: editVacForm.observation,
        remaining_days: Math.max(0, 30 - daysCountNum),
        updated_at: new Date().toISOString(),
      })
      .eq('id', editVacForm.id);
    if (error) {
      toast.error('Erro ao atualizar férias: ' + error.message);
      return;
    }
    if (editVacForm.end_date && editVacForm.end_date <= todayIso && editVacForm.employee_id) {
      await supabase.from('funcionarios').update({ ultima_ferias: editVacForm.end_date }).eq('id', editVacForm.employee_id);
    }
    setEditVacDialogOpen(false);
    toast.success('Férias atualizadas!');
    fetchData();
  }

  async function deleteVacation(v: VacationRecord) {
    if (!canDelete('ferias')) {
      toast.error('Sem permissão para excluir programação de férias.');
      return;
    }
    // Se possui metadados do DP, limpa apenas o agendamento preservando o histórico aquisitivo DP
    if (v.last_vacation_year2) {
      const { error } = await supabase
        .from('vacation_control')
        .update({
          scheduled_month: '',
          start_date: null,
          end_date: null,
          observation: '',
          updated_at: new Date().toISOString(),
        })
        .eq('id', v.id);
      if (error) toast.error('Erro ao limpar programação: ' + error.message);
      else {
        toast.success('Programação de férias removida.');
        fetchData();
      }
      return;
    }

    const { error } = await supabase.from('vacation_control').delete().eq('id', v.id);
    if (error) toast.error('Erro ao remover: ' + error.message);
    else {
      toast.success('Programação removida.');
      fetchData();
    }
  }

  async function handleImportFerias(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSyncingDp(true);
    try {
      const data = await file.arrayBuffer();

      // 1. Se for PDF (Relatório "PROGRAMAÇÃO DE FÉRIAS" Domínio Sistemas)
      if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
        const pdfRecords = await parseDominioFeriasPdf(data);
        if (pdfRecords.length === 0) {
          toast.error('Nenhum registro de férias reconhecido neste PDF. Utilize o relatório "Programação de Férias" do sistema Domínio.');
          setSyncingDp(false);
          if (feriasFileRef.current) feriasFileRef.current.value = '';
          return;
        }
        const res = await syncDominioFeriasToSupabase(pdfRecords, { createMissing: true });
        localStorage.setItem(AUTO_SYNC_STORAGE_KEY, '1');
        toast.success(
          `PDF importado com sucesso: ${res.syncedVacations} colaboradores sincronizados (${res.updatedEmployees} admissões atualizadas)!`
        );
        await fetchData();
        setSyncingDp(false);
        if (feriasFileRef.current) feriasFileRef.current.value = '';
        return;
      }

      // 2. Se for planilha Excel / CSV
      const rows = await readExcelRows(data);
      const nameToId = Object.fromEntries(funcionarios.map((f) => [f.nome.toLowerCase().trim(), f.id]));
      const existingByEmp = Object.fromEntries(vacations.map((v) => [v.employee_id, v]));
      let imported = 0;

      for (const row of rows) {
        const nome = String(row['Nome'] || row['nome'] || row['Colaborador'] || row['colaborador'] || '').toLowerCase().trim();
        const empId = nameToId[nome];
        if (!empId) continue;
        const startDate = parseExcelDate(row['Início'] || row['inicio'] || row['Início Férias'] || row['Start']) || '';
        const endDate = parseExcelDate(row['Fim'] || row['fim'] || row['Fim Férias'] || row['End']) || '';
        const admDate = parseExcelDate(row['Admissão'] || row['Data Admissão'] || row['data_admissao']);
        const ultDate = parseExcelDate(row['Última Férias'] || row['Ultima Ferias'] || row['ultima_ferias']);

        if (admDate || ultDate) {
          const patch: Record<string, unknown> = {};
          if (admDate) patch.data_admissao = admDate;
          if (ultDate) patch.ultima_ferias = ultDate;
          await supabase.from('funcionarios').update(patch).eq('id', empId);
        }

        const prevVac = existingByEmp[empId];
        await supabase.from('vacation_control').upsert(
          {
            employee_id: empId,
            days_count: parseInt(String(row['Dias'] || row['dias'] || prevVac?.days_count || '30')) || 30,
            scheduled_month: String(row['Mês'] || row['Mês Programado'] || row['mes'] || prevVac?.scheduled_month || ''),
            start_date: startDate || prevVac?.start_date || null,
            end_date: endDate || prevVac?.end_date || null,
            last_vacation_year1: prevVac?.last_vacation_year1 || '',
            last_vacation_year2: prevVac?.last_vacation_year2 || '',
            observation: String(row['Observação'] || row['observacao'] || prevVac?.observation || ''),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'employee_id' }
        );
        imported++;
      }
      toast.success(`${imported} registro(s) de férias importado(s) da planilha!`);
      await fetchData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar arquivo.';
      toast.error('Erro ao importar arquivo de férias: ' + msg);
    } finally {
      setSyncingDp(false);
      if (feriasFileRef.current) feriasFileRef.current.value = '';
    }
  }

  async function handleExportExcel() {
    if (filteredVencimentos.length === 0) {
      toast.warning('Nenhum colaborador encontrado no filtro atual para exportar.');
      return;
    }
    try {
      const rows = filteredVencimentos.map(({ func: f, vac, effectiveAdmissao, sit, isScheduled }) => ({
        'Cód. DP': sit.codigoDp || '',
        Colaborador: f.nome,
        Cargo: f.cargo,
        Contrato: f.departamento,
        Turno: `${f.letra || ''} ${f.turno || ''}`.trim(),
        'Data Admissão': formatDate(effectiveAdmissao),
        'Início Aquisitivo': formatDate(sit.inicioAquisitivo),
        'Fim Aquisitivo': formatDate(sit.fimAquisitivo),
        'Fer. Venc.': sit.feriasVencidasCount,
        'Fer. Prop.': sit.feriasProporcionais || '',
        'Dias Direito': sit.diasDireito ?? '',
        'Limite p/ Gozo (CLT)': formatDate(sit.limiteGozo || sit.proximoVencimento),
        'Dias Afastamento': sit.diasAfastamento || 0,
        Situação:
          sit.situacao === 'VENCIDA'
            ? 'CRÍTICO / RISCO DOBRA (<= 60d)'
            : sit.situacao === 'VENCENDO'
              ? 'PERÍODO VENCIDO (CONCESSIVO ABERTO)'
              : sit.situacao === 'EM_DIA'
                ? 'EM PERÍODO AQUISITIVO'
                : 'SEM DATA',
        'Última Férias': formatDate(f.ultima_ferias),
        'Mês Programado': isScheduled ? vac?.scheduled_month || '' : '',
        'Início Férias': isScheduled ? formatDate(vac?.start_date) : '—',
        'Fim Férias': isScheduled ? formatDate(vac?.end_date) : '—',
        'Dias Programados': isScheduled ? vac?.days_count || '' : '',
      }));
      await writeExcelFile(rows, `Controle_Ferias_Porto_${todayIso}.xlsx`, 'Gestao_Ferias_DP');
      toast.success(`Planilha exportada com ${rows.length} colaboradores!`);
    } catch (err: any) {
      toast.error('Erro ao exportar Excel: ' + (err?.message || 'falha inesperada'));
    }
  }

  const bulletinRows = useMemo(() => {
    const normStr = (s: string) =>
      s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const targetMonthNorm = normStr(bulletinMonth);
    const mIndex = MESES.findIndex((m) => normStr(m) === targetMonthNorm);
    const yr = parseInt(bulletinYear, 10) || new Date().getFullYear();
    const monthStart = mIndex >= 0 ? `${yr}-${String(mIndex + 1).padStart(2, '0')}-01` : '';
    const lastDay = mIndex >= 0 ? new Date(yr, mIndex + 1, 0).getDate() : 31;
    const monthEnd = mIndex >= 0 ? `${yr}-${String(mIndex + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}` : '';

    return scheduledVacationsOnly
      .filter((v) => {
        if (v.start_date && monthStart && monthEnd) {
          const end = v.end_date || v.start_date;
          // Inclui quem inicia no mês ou está em gozo durante o mês selecionado
          if (v.start_date <= monthEnd && end >= monthStart) return true;
        }
        const schedNorm = normStr(v.scheduled_month || '');
        if (schedNorm && targetMonthNorm) {
          return schedNorm === targetMonthNorm || schedNorm.includes(targetMonthNorm);
        }
        return false;
      })
      .sort((a, b) => (a.start_date || '9999').localeCompare(b.start_date || '9999'))
      .map((v) => {
        let retornoIso: string | null = null;
        if (v.end_date) {
          const dt = new Date(v.end_date + 'T00:00:00');
          dt.setDate(dt.getDate() + 1);
          retornoIso = dt.toISOString().slice(0, 10);
        }
        return { ...v, retornoIso };
      });
  }, [scheduledVacationsOnly, bulletinMonth, bulletinYear]);

  // Sincroniza itens editáveis do cartaz sempre que mudar o mês/ano ou abrir o modal
  useEffect(() => {
    if (!bulletinDialogOpen) return;
    const autoItems: AgendaFeriasPostItem[] = bulletinRows.map((v) => ({
      id: v.id,
      nome: (v.employee_name || 'COLABORADOR').toUpperCase(),
      periodo: v.start_date && v.end_date
        ? `${formatDate(v.start_date)} a ${formatDate(v.end_date)}`
        : v.start_date
          ? `${formatDate(v.start_date)}`
          : `${v.scheduled_month || bulletinMonth}/${bulletinYear}`,
    }));
    setCustomPostItems(autoItems);
  }, [bulletinDialogOpen, bulletinRows, bulletinMonth, bulletinYear]);

  // Atualiza miniatura em tempo real usando exatamente o modelo oficial "AGENDA DE FÉRIAS"
  useEffect(() => {
    if (!bulletinDialogOpen) return;
    let cancelled = false;
    renderAgendaFeriasPageCanvas(customPostItems.slice(0, 12))
      .then((canvas) => {
        if (!cancelled) setPreviewDataUrl(canvas.toDataURL('image/png'));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bulletinDialogOpen, customPostItems]);

  async function handleGenerateBulletinPdf() {
    try {
      await downloadAgendaFeriasPdf(
        customPostItems,
        `Agenda_de_Ferias_${bulletinMonth}_${bulletinYear}`
      );
      toast.success(`PDF "Agenda de Férias" (${bulletinMonth}/${bulletinYear}) gerado com sucesso!`);
    } catch {
      toast.error('Erro ao gerar o PDF da Agenda de Férias.');
    }
  }

  async function handleGenerateBulletinPng() {
    try {
      await downloadAgendaFeriasPng(
        customPostItems,
        `Agenda_de_Ferias_${bulletinMonth}_${bulletinYear}`
      );
      toast.success(`Imagem PNG para Postagem (${bulletinMonth}/${bulletinYear}) baixada com sucesso!`);
    } catch {
      toast.error('Erro ao gerar a imagem de postagem.');
    }
  }

  async function handleCopyBulletinWhatsApp() {
    const lines = [
      `🌴 *AGENDA DE FÉRIAS — ${bulletinMonth.toUpperCase()}/${bulletinYear}*`,
      `*Busato Transportes e Locações • Operação Porto*`,
      ``,
    ];

    if (customPostItems.length === 0) {
      lines.push(`👤 *[NOME DO COLABORADOR]* — [DD/MM/AAAA a DD/MM/AAAA]`);
    } else {
      for (const item of customPostItems) {
        lines.push(`👤 *${item.nome}*`);
        lines.push(`📅 ${item.periodo}`);
        lines.push(``);
      }
    }

    lines.push(`*Boas Férias!* 👏🚛`);

    await navigator.clipboard.writeText(lines.join('\n'));
    toast.success('Texto da Agenda de Férias copiado para o WhatsApp!');
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Palmtree className="w-6 h-6 text-teal-600" /> Gestão de Férias, Admissão & Limite Concessivo
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Controle integrado ao relatório oficial do DP (Domínio): Admissão, Período Aquisitivo, Avos, Limite p/ Gozo (CLT) e Programação
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setBulletinDialogOpen(true)}
            className="border-primary/40 text-primary hover:bg-primary/10"
          >
            <Megaphone className="w-3.5 h-3.5 mr-1.5" /> Informativo do Mês
          </Button>

          <Button variant="outline" size="sm" onClick={handleExportExcel}>
            <Download className="w-3.5 h-3.5 mr-1.5" /> Exportar Excel
          </Button>

          {(canCreate('ferias') || canEdit('ferias')) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleSyncOfficialDpSeed(false)}
              disabled={syncingDp}
              className="border-teal-500/40 text-teal-700 dark:text-teal-400 hover:bg-teal-500/10"
              title="Sincroniza os 108 colaboradores do relatório Programação de Férias - Porto.pdf"
            >
              {syncingDp ? (
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              )}
              Sincronizar Base DP (108)
            </Button>
          )}

          {canCreate('ferias') && (
            <>
              <input
                ref={feriasFileRef}
                type="file"
                accept=".pdf,.xlsx,.xls,.csv"
                className="hidden"
                onChange={handleImportFerias}
              />
              <Button variant="outline" size="sm" onClick={() => feriasFileRef.current?.click()} disabled={syncingDp}>
                <Upload className="w-3.5 h-3.5 mr-1.5" /> Importar PDF / Excel
              </Button>
              <Button size="sm" onClick={() => setVacDialogOpen(true)}>
                <Plus className="w-4 h-4 mr-1.5" /> Programar Férias
              </Button>
            </>
          )}
        </div>
      </motion.div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <button
          type="button"
          onClick={() => setFeriasFilter(feriasFilter === 'VENCIDA' ? 'TODOS' : 'VENCIDA')}
          className="kpi-card danger text-left hover:ring-2 hover:ring-destructive/40 transition-all"
        >
          <p className="text-2xl font-bold text-destructive">{vencidasCount}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider opacity-75 mt-1">
            Risco Dobra (Limite ≤ 60d)
          </p>
        </button>
        <button
          type="button"
          onClick={() => setFeriasFilter(feriasFilter === 'VENCENDO' ? 'TODOS' : 'VENCENDO')}
          className="kpi-card warning text-left hover:ring-2 hover:ring-warning/40 transition-all"
        >
          <p className="text-2xl font-bold text-amber-600">{vencendoCount}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider opacity-75 mt-1">
            1 Férias Vencida (A Agendar)
          </p>
        </button>
        <div className="kpi-card success">
          <p className="text-2xl font-bold text-teal-600">{emFeriasHoje.length}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider opacity-75 mt-1">Em Férias Hoje</p>
        </div>
        <div className="kpi-card">
          <p className="text-2xl font-bold text-primary">{proximasSaidas.length}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider opacity-75 mt-1">Saídas Programadas</p>
        </div>
        <button
          type="button"
          onClick={() => setFeriasFilter(feriasFilter === 'EM_DIA' ? 'TODOS' : 'EM_DIA')}
          className="kpi-card success text-left hover:ring-2 hover:ring-emerald-500/40 transition-all"
        >
          <p className="text-2xl font-bold text-emerald-600">{emDiaCount}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider opacity-75 mt-1">
            Em Aquisitivo ({semDataCount} s/ data)
          </p>
        </button>
      </div>

      {/* Search bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Buscar por nome, matrícula DP ou cargo..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-xs"
          />
        </div>
        <div className="flex flex-wrap gap-1.5 w-full sm:w-auto">
          {([
            { id: 'TODOS', label: `Todos (${vencimentoRows.length})` },
            { id: 'VENCIDA', label: `🔴 Limite ≤ 60d (${vencidasCount})` },
            { id: 'VENCENDO', label: `🟠 Férias Vencidas (${vencendoCount})` },
            { id: 'EM_DIA', label: `🟢 Em Aquisitivo (${emDiaCount})` },
            ...(semDataCount > 0 ? [{ id: 'SEM_DATA' as const, label: `⚪ Sem data (${semDataCount})` }] : []),
          ]).map((b) => (
            <Button
              key={b.id}
              size="sm"
              variant={feriasFilter === b.id ? 'default' : 'outline'}
              className="h-8 text-xs"
              onClick={() => setFeriasFilter(b.id)}
            >
              {b.label}
            </Button>
          ))}
        </div>
      </div>

      <Tabs defaultValue="vencimentos" className="w-full">
        <TabsList className="bg-card border border-border p-1 h-auto flex-wrap mb-4">
          <TabsTrigger value="vencimentos" className="text-xs sm:text-sm px-4 py-2">
            Controle Aquisitivo & Limite DP ({filteredVencimentos.length})
          </TabsTrigger>
          <TabsTrigger value="ativas" className="text-xs sm:text-sm px-4 py-2">
            Em Férias Hoje & Próximas ({emFeriasHoje.length + proximasSaidas.length})
          </TabsTrigger>
          <TabsTrigger value="programacao" className="text-xs sm:text-sm px-4 py-2">
            Programação Agendada ({filteredVacations.length})
          </TabsTrigger>
        </TabsList>

        {/* ABA 1: GESTÃO DE VENCIMENTOS */}
        <TabsContent value="vencimentos">
          <div className="corporate-section p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-primary" /> Espelho Oficial DP — Admissão, Período Aquisitivo & Limite p/ Gozo
                </h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Ordenado automaticamente pela urgência do <strong>Limite p/ Gozo (CLT)</strong>. Você também pode importar novos PDFs emitidos pelo Domínio Sistemas.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-lg bg-muted/60 text-muted-foreground">
                <FileText className="w-3.5 h-3.5 text-teal-600" /> Depto 5 — Porto ES
              </span>
            </div>

            {loading ? (
              <p className="text-center py-10 text-sm text-muted-foreground">Carregando colaboradores...</p>
            ) : (
              <div className="overflow-x-auto max-h-[580px] overflow-y-auto border border-border/60 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/95 backdrop-blur-sm z-10 border-b border-border">
                    <tr>
                      <SortableTh label="Colaborador" active={vencSort.key === 'nome'} dir={vencSort.dir} onClick={() => toggleVencSort('nome')} />
                      <SortableTh label="Escala" active={vencSort.key === 'escala'} dir={vencSort.dir} onClick={() => toggleVencSort('escala')} />
                      <SortableTh label="Data Admissão" active={vencSort.key === 'admissao'} dir={vencSort.dir} onClick={() => toggleVencSort('admissao')} />
                      <SortableTh label="Período Aquisitivo / Direito" active={vencSort.key === 'aquisitivo'} dir={vencSort.dir} onClick={() => toggleVencSort('aquisitivo')} />
                      <SortableTh label="Limite p/ Gozo (CLT)" active={vencSort.key === 'limite'} dir={vencSort.dir} onClick={() => toggleVencSort('limite')} />
                      <SortableTh label="Última Férias" active={vencSort.key === 'ultima'} dir={vencSort.dir} onClick={() => toggleVencSort('ultima')} />
                      <SortableTh label="Programação" active={vencSort.key === 'programacao'} dir={vencSort.dir} onClick={() => toggleVencSort('programacao')} />
                      <th className="text-right px-3 py-2.5 font-bold uppercase text-muted-foreground">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredVencimentos.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center py-10 text-muted-foreground">
                          Nenhum colaborador encontrado para este filtro.
                        </td>
                      </tr>
                    ) : (
                      filteredVencimentos.map(({ func: f, vac, effectiveAdmissao, sit, isScheduled }) => {
                        const isBusy = savingDatesId === f.id;
                        const rowHighlight =
                          sit.situacao === 'VENCIDA'
                            ? 'bg-destructive/5 hover:bg-destructive/10'
                            : 'hover:bg-muted/20';

                        return (
                          <tr key={f.id} className={rowHighlight}>
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-1.5">
                                {sit.codigoDp && (
                                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                    #{sit.codigoDp}
                                  </span>
                                )}
                                <button
                                  onClick={() => navigate(`/funcionario/${f.id}`)}
                                  className="font-semibold text-foreground hover:text-primary hover:underline text-left"
                                >
                                  {f.nome}
                                </button>
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[11px] text-muted-foreground">{f.cargo}</span>
                                {sit.diasAfastamento > 0 && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-orange-500/15 text-orange-700">
                                    Afast. DP: {sit.diasAfastamento}d
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                              <div className="font-medium">{f.letra ? `Letra ${f.letra}` : f.turno || '—'}</div>
                              <div className="text-[10px]">{f.turno || '—'}</div>
                            </td>

                            <td className="px-3 py-2">
                              <Input
                                type="date"
                                value={effectiveAdmissao || ''}
                                disabled={isBusy}
                                onChange={(e) => handleUpdateEmpDates(f.id, 'data_admissao', e.target.value)}
                                className="h-8 text-xs w-[134px]"
                              />
                            </td>

                            <td className="px-3 py-2 whitespace-nowrap">
                              {sit.inicioAquisitivo && sit.fimAquisitivo ? (
                                <div>
                                  <div className="font-semibold text-foreground">
                                    {formatDate(sit.inicioAquisitivo)} → {formatDate(sit.fimAquisitivo)}
                                  </div>
                                  <div className="text-[10px] text-muted-foreground mt-0.5 flex items-center gap-1.5">
                                    {sit.feriasVencidasCount >= 1 ? (
                                      <span className="font-semibold text-amber-700 dark:text-amber-400">
                                        {sit.feriasVencidasCount} Venc. ({sit.feriasVencidasCount * 30}d)
                                      </span>
                                    ) : (
                                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                        Em aquisição
                                      </span>
                                    )}
                                    {sit.feriasProporcionais && (
                                      <span>• Próx.: {sit.feriasProporcionais}</span>
                                    )}
                                    {sit.diasDireito !== null && sit.feriasVencidasCount === 0 && (
                                      <span>({String(sit.diasDireito).replace('.', ',')}d)</span>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>

                            <td className="px-3 py-2 whitespace-nowrap">
                              {sit.programadaNoPrazo && isScheduled && vac?.start_date ? (
                                <div>
                                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-teal-500/15 text-teal-700 dark:text-teal-400">
                                    ✅ Programada ({formatDate(vac.start_date)})
                                  </span>
                                  <div className="text-[10px] text-muted-foreground mt-0.5">
                                    Limite: {formatDate(sit.limiteGozo || sit.proximoVencimento)}
                                  </div>
                                </div>
                              ) : sit.situacao === 'VENCIDA' ? (
                                <div>
                                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-destructive/15 text-destructive">
                                    {(sit.diasParaLimiteGozo ?? 0) < 0
                                      ? `🔴 DOBRA / EXPIRADO (${Math.abs(sit.diasParaLimiteGozo || 0)}d)`
                                      : `🔴 LIMITE EM ${sit.diasParaLimiteGozo}d`}
                                  </span>
                                  <div className="text-[11px] font-bold text-destructive mt-0.5">
                                    Limite: {formatDate(sit.limiteGozo || sit.proximoVencimento)}
                                  </div>
                                </div>
                              ) : sit.situacao === 'VENCENDO' ? (
                                <div>
                                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400">
                                    🟠 Agendar (Limite em {sit.diasParaLimiteGozo}d)
                                  </span>
                                  <div className="text-[10px] text-muted-foreground mt-0.5">
                                    Limite: <strong>{formatDate(sit.limiteGozo || sit.proximoVencimento)}</strong>
                                  </div>
                                </div>
                              ) : sit.situacao === 'EM_DIA' ? (
                                <div>
                                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                                    🟢 Aquisitivo ({sit.diasParaVencer}d p/ fechar)
                                  </span>
                                  <div className="text-[10px] text-muted-foreground mt-0.5">
                                    Limite: {formatDate(sit.limiteGozo || sit.proximoVencimento)}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                                  ⚪ Informar datas
                                </span>
                              )}
                            </td>

                            <td className="px-3 py-2">
                              <Input
                                type="date"
                                value={f.ultima_ferias || ''}
                                disabled={isBusy}
                                onChange={(e) => handleUpdateEmpDates(f.id, 'ultima_ferias', e.target.value)}
                                className="h-8 text-xs w-[134px]"
                              />
                            </td>

                            <td className="px-3 py-2 whitespace-nowrap">
                              {isScheduled && vac ? (
                                <div>
                                  <div className="font-semibold text-foreground">
                                    {vac.start_date
                                      ? `${formatDate(vac.start_date)} → ${formatDate(vac.end_date)}`
                                      : vac.scheduled_month || 'Programada'}
                                  </div>
                                  <div className="text-[10px] text-muted-foreground">{vac.days_count} dias</div>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">Não programada</span>
                              )}
                            </td>

                            <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                              {isScheduled && vac ? (
                                <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => openEditVacation(vac)}>
                                  <Pencil className="w-3 h-3 mr-1" /> Editar
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-[11px]"
                                  onClick={() => {
                                    setVacForm({
                                      employee_id: f.id,
                                      days_count: '30',
                                      scheduled_month: '',
                                      start_date: '',
                                      end_date: '',
                                      observation: '',
                                    });
                                    setVacDialogOpen(true);
                                  }}
                                >
                                  <Plus className="w-3 h-3 mr-1" /> Programar
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 text-[11px]"
                                onClick={() => navigate(`/funcionario/${f.id}?tab=ferias`)}
                                title="Abrir perfil de férias do colaborador"
                              >
                                <Eye className="w-3 h-3" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>

        {/* ABA 2: EM FÉRIAS HOJE & PRÓXIMAS SAÍDAS */}
        <TabsContent value="ativas" className="space-y-6">
          <div className="corporate-section p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-4 flex items-center gap-2">
              <Sun className="w-4 h-4 text-teal-600" /> Colaboradores em Férias Neste Momento ({emFeriasHoje.length})
            </h3>
            {emFeriasHoje.length === 0 ? (
              <p className="text-center py-8 text-sm text-muted-foreground">Nenhum colaborador em gozo de férias na data de hoje.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {emFeriasHoje.map((v) => {
                  const diasRestantes = v.end_date
                    ? Math.max(0, Math.ceil((new Date(v.end_date + 'T00:00:00').getTime() - new Date(todayIso + 'T00:00:00').getTime()) / 86400000))
                    : 0;
                  return (
                    <div key={v.id} className="rounded-xl p-4 border border-teal-500/40 bg-teal-500/5 space-y-2">
                      <div className="flex items-center justify-between">
                        <button onClick={() => navigate(`/funcionario/${v.employee_id}?tab=ferias`)} className="font-bold text-sm hover:text-primary text-left truncate">
                          {v.employee_name}
                        </button>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-teal-500/15 text-teal-700">
                          EM FÉRIAS ({diasRestantes}d restantes)
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">{v.cargo} {v.letra ? `• Letra ${v.letra}` : ''}</p>
                      <div className="text-xs flex justify-between pt-1 border-t border-border/50">
                        <span>Saída: <strong>{formatDate(v.start_date)}</strong></span>
                        <span>Fim: <strong>{formatDate(v.end_date)}</strong></span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="corporate-section p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-4 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-primary" /> Próximas Férias Programadas ({proximasSaidas.length})
            </h3>
            {proximasSaidas.length === 0 ? (
              <p className="text-center py-8 text-sm text-muted-foreground">Nenhuma saída futura agendada.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {proximasSaidas.map((v) => (
                  <div key={v.id} className="rounded-xl p-4 border border-border bg-card space-y-2">
                    <div className="flex items-center justify-between">
                      <button onClick={() => navigate(`/funcionario/${v.employee_id}?tab=ferias`)} className="font-bold text-sm hover:text-primary text-left truncate">
                        {v.employee_name}
                      </button>
                      <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => openEditVacation(v)}>
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">{v.cargo} • {v.days_count} dias</p>
                    <div className="text-xs text-muted-foreground pt-1 border-t border-border/50 flex justify-between">
                      <span>{v.start_date ? `${formatDate(v.start_date)} → ${formatDate(v.end_date)}` : `Mês: ${v.scheduled_month}`}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>

        {/* ABA 3: PROGRAMAÇÃO COMPLETA */}
        <TabsContent value="programacao">
          <div className="corporate-section p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Quadro de Férias Programadas & Realizadas ({filteredVacations.length})
              </h3>
              <Select value={monthFilter} onValueChange={setMonthFilter}>
                <SelectTrigger className="w-48 h-8 text-xs"><SelectValue placeholder="Filtrar mês" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os Meses</SelectItem>
                  {MESES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {filteredVacations.length === 0 ? (
              <p className="text-center py-8 text-sm text-muted-foreground">Nenhum registro de férias agendado ainda. Utilize "+ Programar" na primeira aba.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/30">
                      <SortableTh label="Colaborador" active={progSort.key === 'nome'} dir={progSort.dir} onClick={() => toggleProgSort('nome')} className="text-[10px] px-4" />
                      <SortableTh label="Cargo / Turno" active={progSort.key === 'cargo'} dir={progSort.dir} onClick={() => toggleProgSort('cargo')} className="text-[10px] px-4" />
                      <SortableTh label="Mês Prog." active={progSort.key === 'mes'} dir={progSort.dir} onClick={() => toggleProgSort('mes')} className="text-[10px] px-4" />
                      <SortableTh label="Dias" align="center" active={progSort.key === 'dias'} dir={progSort.dir} onClick={() => toggleProgSort('dias')} className="text-[10px] px-4" />
                      <SortableTh label="Início" active={progSort.key === 'inicio'} dir={progSort.dir} onClick={() => toggleProgSort('inicio')} className="text-[10px] px-4" />
                      <SortableTh label="Fim" active={progSort.key === 'fim'} dir={progSort.dir} onClick={() => toggleProgSort('fim')} className="text-[10px] px-4" />
                      <SortableTh label="Status" active={progSort.key === 'status'} dir={progSort.dir} onClick={() => toggleProgSort('status')} className="text-[10px] px-4" />
                      <th className="text-right px-4 py-2.5 text-[10px] uppercase font-semibold text-muted-foreground">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVacations.map((v) => {
                      const isOnVac = v.start_date && v.end_date && todayIso >= v.start_date && todayIso <= v.end_date;
                      const isConcluida = v.end_date && v.end_date < todayIso;
                      return (
                        <tr key={v.id} className="border-b border-border/50 hover:bg-muted/20">
                          <td className="px-4 py-2.5 font-semibold text-xs">
                            <button onClick={() => navigate(`/funcionario/${v.employee_id}?tab=ferias`)} className="hover:text-primary hover:underline text-left">
                              {v.employee_name}
                            </button>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">{v.cargo} {v.letra ? `• ${v.letra}` : ''}</td>
                          <td className="px-4 py-2.5 text-xs">{v.scheduled_month || '—'}</td>
                          <td className="px-4 py-2.5 text-center text-xs font-semibold">{v.days_count}</td>
                          <td className="px-4 py-2.5 text-xs">{formatDate(v.start_date)}</td>
                          <td className="px-4 py-2.5 text-xs">{formatDate(v.end_date)}</td>
                          <td className="px-4 py-2.5">
                            {isOnVac ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-teal-500/15 text-teal-700">EM FÉRIAS</span>
                            ) : isConcluida ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-500/15 text-emerald-700">CONCLUÍDA</span>
                            ) : (
                              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/15 text-amber-700">PROGRAMADA</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right space-x-1">
                            {canEdit('ferias') && (
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditVacation(v)}>
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            {canDelete('ferias') && (
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => deleteVacation(v)}>
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Dialog: Programar Férias */}
      <Dialog open={vacDialogOpen} onOpenChange={setVacDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Programar / Registrar Férias</DialogTitle>
            <DialogDescription>Defina o período ou mês previsto para férias do colaborador.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label>Colaborador *</Label>
              <ColaboradorSearchSelect
                colaboradores={funcionarios}
                value={vacForm.employee_id}
                onValueChange={(v) => setVacForm({ ...vacForm, employee_id: v })}
                placeholder="Pesquisar colaborador por nome, função ou letra..."
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Qtd. Dias</Label>
                <Input
                  type="number"
                  value={vacForm.days_count}
                  onChange={(e) => {
                    const days = e.target.value;
                    setVacForm((prev) => ({
                      ...prev,
                      days_count: days,
                      end_date: prev.start_date ? handleStartDateAutoEnd(prev.start_date, days) : prev.end_date,
                    }));
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Mês Programado</Label>
                <Select value={vacForm.scheduled_month || 'none'} onValueChange={(v) => setVacForm({ ...vacForm, scheduled_month: v === 'none' ? '' : v })}>
                  <SelectTrigger><SelectValue placeholder="Selecione o mês" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Definir depois</SelectItem>
                    {MESES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Data de Início</Label>
                <Input
                  type="date"
                  value={vacForm.start_date}
                  onChange={(e) => {
                    const st = e.target.value;
                    setVacForm((prev) => ({
                      ...prev,
                      start_date: st,
                      end_date: st ? handleStartDateAutoEnd(st, prev.days_count) : prev.end_date,
                    }));
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Data de Término</Label>
                <Input type="date" value={vacForm.end_date} onChange={(e) => setVacForm({ ...vacForm, end_date: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Observação</Label>
              <FastTextarea value={vacForm.observation} onValueChange={(v) => setVacForm((p) => ({ ...p, observation: v }))} rows={2} placeholder="Ex: 20 dias gozo + 10 abono pecuniário, cobertura definida..." />
            </div>
            <Button className="w-full" onClick={handleCreateVacation}>Salvar Programação de Férias</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Editar Férias */}
      <Dialog open={editVacDialogOpen} onOpenChange={setEditVacDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Férias</DialogTitle>
            <DialogDescription>Atualize os dias, datas ou observações das férias.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Qtd. Dias</Label>
                <Input type="number" value={editVacForm.days_count} onChange={(e) => setEditVacForm({ ...editVacForm, days_count: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Mês Programado</Label>
                <FastInput value={editVacForm.scheduled_month} onValueChange={(v) => setEditVacForm((p) => ({ ...p, scheduled_month: v }))} placeholder="Ex: Novembro" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Data de Início</Label>
                <Input type="date" value={editVacForm.start_date} onChange={(e) => setEditVacForm({ ...editVacForm, start_date: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Data de Término</Label>
                <Input type="date" value={editVacForm.end_date} onChange={(e) => setEditVacForm({ ...editVacForm, end_date: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Observação</Label>
              <FastTextarea value={editVacForm.observation} onValueChange={(v) => setEditVacForm((p) => ({ ...p, observation: v }))} rows={2} />
            </div>
            <Button className="w-full" onClick={handleEditVacation}>Salvar Alterações</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Agenda de Férias (Modelo Oficial de Postagem Busato) */}
      <Dialog open={bulletinDialogOpen} onOpenChange={setBulletinDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-primary" /> Agenda de Férias — Modelo Oficial de Postagem
            </DialogTitle>
            <DialogDescription>
              Gera automaticamente o cartaz oficial <strong>"AGENDA DE FÉRIAS"</strong> da Busato (em PDF A4 para mural ou Imagem PNG pronta para postar no WhatsApp) com os colaboradores programados no mês.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
            {/* Coluna Esquerda: Seleção do mês e edição rápida da lista */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Mês de Referência</Label>
                  <Select value={bulletinMonth} onValueChange={setBulletinMonth}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {MESES.map((m) => (
                        <SelectItem key={m} value={m}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Ano</Label>
                  <Input
                    type="number"
                    value={bulletinYear}
                    onChange={(e) => setBulletinYear(e.target.value)}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Funcionários no Informativo ({customPostItems.length})
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Carrega automaticamente todos que possuem férias programadas em {bulletinMonth}/{bulletinYear}.
                    </p>
                  </div>
                </div>

                <div className="flex gap-2 items-center">
                  <div className="flex-1">
                    <ColaboradorSearchSelect
                      colaboradores={funcionarios}
                      value=""
                      onValueChange={(empId) => {
                        const emp = funcionarios.find((f) => f.id === empId);
                        if (!emp) return;
                        const vac = vacations.find((v) => v.employee_id === empId);
                        const mNum = String(MESES.indexOf(bulletinMonth) + 1).padStart(2, '0');
                        const periodo =
                          vac?.start_date && vac?.end_date
                            ? `${formatDate(vac.start_date)} a ${formatDate(vac.end_date)}`
                            : `01/${mNum}/${bulletinYear} a 30/${mNum}/${bulletinYear}`;
                        setCustomPostItems((prev) => [
                          ...prev,
                          {
                            id: `${emp.id}-${Date.now()}`,
                            nome: emp.nome.toUpperCase(),
                            periodo,
                          },
                        ]);
                      }}
                      placeholder="+ Incluir outro colaborador da lista no cartaz..."
                    />
                  </div>
                </div>

                {customPostItems.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">
                    Nenhum colaborador programado para {bulletinMonth}/{bulletinYear}. Agende férias na tela principal ou clique em <strong>"+ Adicionar Linha"</strong> para preencher manualmente.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[290px] overflow-y-auto pr-1">
                    {customPostItems.map((item, idx) => (
                      <div key={item.id} className="grid grid-cols-12 gap-2 items-center bg-background p-2 rounded-lg border border-border/60">
                        <div className="col-span-6">
                          <Input
                            value={item.nome}
                            onChange={(e) => {
                              const val = e.target.value.toUpperCase();
                              setCustomPostItems((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, nome: val } : it))
                              );
                            }}
                            placeholder="FUNCIONÁRIO"
                            className="h-8 text-xs font-semibold"
                          />
                        </div>
                        <div className="col-span-5">
                          <Input
                            value={item.periodo}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCustomPostItems((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, periodo: val } : it))
                              );
                            }}
                            placeholder="03/11/2026 a 02/12/2026"
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="col-span-1 flex justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive"
                            onClick={() =>
                              setCustomPostItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <Button size="sm" onClick={handleGenerateBulletinPng} className="w-full text-xs">
                  <ImageIcon className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Baixar PNG
                </Button>
                <Button size="sm" variant="secondary" onClick={handleGenerateBulletinPdf} className="w-full text-xs font-semibold">
                  <Download className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Baixar PDF (A4)
                </Button>
                <Button size="sm" variant="outline" onClick={handleCopyBulletinWhatsApp} className="w-full text-xs">
                  <Copy className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Copiar Texto
                </Button>
              </div>
            </div>

            {/* Coluna Direita: Pré-visualização fiel ao Modelo de Postagem.docx */}
            <div className="lg:col-span-5 flex flex-col items-center justify-center bg-muted/40 rounded-xl p-3 border border-border">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                Pré-visualização Oficial (Modelo Busato)
              </p>
              {previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt="Prévia Agenda de Férias"
                  className="w-full max-w-[290px] rounded-lg shadow-md border border-border bg-white"
                />
              ) : (
                <div className="h-[380px] flex items-center justify-center text-xs text-muted-foreground">
                  Gerando pré-visualização...
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
