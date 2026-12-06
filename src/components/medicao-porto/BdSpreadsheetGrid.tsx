import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Plus,
  Trash2,
  Copy,
  Maximize2,
  Minimize2,
  Columns,
  Calculator,
  ClipboardPaste,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { type ColaboradorOption } from '@/components/colaboradores/ColaboradorSearchSelect';
import {
  type MedicaoCycle,
  type QqpContractItem,
  type BdLancamentoInput,
  type BdLancamentoComputed,
  computeBdLancamento,
  formatIsoToBr,
  formatMinutesToHHMM,
  formatPct,
} from '@/lib/medicao-porto-service';

interface BdSpreadsheetGridProps {
  cycle: MedicaoCycle;
  catalog: QqpContractItem[];
  allLancamentos: BdLancamentoComputed[];
  filteredLancamentos: BdLancamentoComputed[];
  colaboradores: ColaboradorOption[];
  allPlates: string[];
  plateOperatorMap?: Record<string, string>;
  defaultDateIso: string;
  defaultQqp: string;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onUpsertSingle: (row: BdLancamentoInput, opts?: { silent?: boolean; append?: boolean }) => void;
  onBulkUpsert: (rows: BdLancamentoInput[]) => void;
  onDeleteRow: (id: string) => void;
}

type ColId =
  | 'os'
  | 'pde'
  | 'tipoQqp'
  | 'placaTag'
  | 'matricula'
  | 'data'
  | 'diaSemana'
  | 'horaInicial'
  | 'horaFinal'
  | 'horaExtra50'
  | 'horaExtra100'
  | 'intervalo'
  | 'manutencao'
  | 'desviosAtrasos'
  | 'subtotal'
  | 'diferencaGarantia'
  | 'totalHoras'
  | 'horimetroInicial'
  | 'horimetroFinal'
  | 'horimetroRealizado'
  | 'horimetroDisponivel'
  | 'ccVale'
  | 'localVale'
  | 'observacao'
  | 'aderencia'
  | 'horasExec';

interface SpreadsheetColDef {
  id: ColId;
  excelCol: string;
  label: string;
  width: number;
  align: 'left' | 'center' | 'right';
  editable: boolean;
  extra?: boolean;
  formulaHint?: (rowNum: number) => string;
  placeholder?: string;
  listId?: string;
}

const WEEKDAYS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function getWeekdayShort(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS_PT[dt.getUTCDay()] || '';
}

function normalizeUserDate(raw: string, cycle: MedicaoCycle, fallbackIso: string): string {
  const s = String(raw || '').trim();
  if (!s) return fallbackIso;

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // DD/MM/YYYY ou DD-MM-YYYY ou DD/MM/YY
  const mFull = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (mFull) {
    const dd = String(Number(mFull[1])).padStart(2, '0');
    const mm = String(Number(mFull[2])).padStart(2, '0');
    const yy = mFull[3].length === 2 ? `20${mFull[3]}` : mFull[3];
    return `${yy}-${mm}-${dd}`;
  }

  // Apenas DD/MM (assume o ano correspondente dentro do ciclo 21..20)
  const mShort = s.match(/^(\d{1,2})[/.-](\d{1,2})$/);
  if (mShort) {
    const dd = String(Number(mShort[1])).padStart(2, '0');
    const mm = String(Number(mShort[2])).padStart(2, '0');
    const candidate = cycle.dates.find((dt) => dt.endsWith(`-${mm}-${dd}`));
    if (candidate) return candidate;
    return `${cycle.year}-${mm}-${dd}`;
  }

  // Apenas o dia (ex: "25" ou "05") -> busca na lista de datas do ciclo
  if (/^\d{1,2}$/.test(s)) {
    const dd = String(Number(s)).padStart(2, '0');
    const candidate = cycle.dates.find((dt) => dt.endsWith(`-${dd}`));
    if (candidate) return candidate;
  }

  return fallbackIso;
}

function normalizeUserTime(raw: string, allowEmpty = true): string {
  const s = String(raw || '').trim();
  if (!s) return allowEmpty ? '' : '00:00';

  // "7" -> "07:00", "19" -> "19:00"
  if (/^\d{1,2}$/.test(s)) {
    const hh = Math.min(23, Math.max(0, Number(s)));
    return `${String(hh).padStart(2, '0')}:00`;
  }

  // "700" -> "07:00", "1730" -> "17:30", "120" -> "01:20"
  if (/^\d{3,4}$/.test(s)) {
    const padded = s.padStart(4, '0');
    const hh = Number(padded.slice(0, 2));
    const mm = Math.min(59, Number(padded.slice(2, 4)));
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  const m = s.match(/^(\d{1,3}):(\d{1,2})/);
  if (m) {
    const hh = Number(m[1]);
    const mm = Math.min(59, Number(m[2]));
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  return s;
}

function parsePtNumber(raw: string): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  // Suporta "1.757,50", "1757,5" ou "1757.50"
  let normalized = s.replace(/\s+/g, '');
  if (normalized.includes(',') && normalized.includes('.')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.');
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

function formatNumDisplay(n: number | null | undefined, decimals = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  return n.toFixed(decimals).replace('.', ',');
}

function toInputRow(c: BdLancamentoComputed): BdLancamentoInput {
  return {
    id: c.id,
    os: c.os || '',
    pde: c.pde || '',
    tipoQqp: c.tipoQqp || '',
    placaTag: c.placaTag || '',
    matricula: c.matricula || '',
    operadorNome: c.operadorNome || '',
    data: c.data,
    horaInicial: c.horaInicial || '07:00',
    horaFinal: c.horaFinal || '17:30',
    horaExtra50: c.horaExtra50 || '',
    horaExtra100: c.horaExtra100 || '',
    intervalo: c.intervalo || '',
    manutencao: c.manutencao || '',
    desviosAtrasos: c.desviosAtrasos || '',
    diferencaGarantia: c.diferencaGarantia || '',
    horimetroInicial: c.horimetroInicial ?? null,
    horimetroFinal: c.horimetroFinal ?? null,
    horimetroRealizadoManual: c.horimetroRealizadoManual ?? null,
    ccVale: c.ccVale || '',
    localVale: c.localVale || '',
    observacao: c.observacao || '',
    empresa: c.empresa || 'VALE',
  };
}

function makeBlankDraft(defaultDate: string, defaultQqp: string): BdLancamentoInput {
  return {
    id: '',
    os: '',
    pde: '',
    tipoQqp: defaultQqp,
    placaTag: '',
    matricula: '',
    operadorNome: '',
    data: defaultDate,
    horaInicial: '07:00',
    horaFinal: '17:30',
    horaExtra50: '',
    horaExtra100: '',
    intervalo: '',
    manutencao: '',
    desviosAtrasos: '',
    diferencaGarantia: '',
    horimetroInicial: null,
    horimetroFinal: null,
    horimetroRealizadoManual: null,
    ccVale: '',
    localVale: '',
    observacao: '',
    empresa: 'VALE',
  };
}

const ALL_COLUMNS: SpreadsheetColDef[] = [
  {
    id: 'os',
    excelCol: 'O',
    label: 'O.S + Compl.',
    width: 125,
    align: 'left',
    editable: true,
    placeholder: '2026S...',
  },
  {
    id: 'pde',
    excelCol: 'P',
    label: 'PDE',
    width: 76,
    align: 'center',
    editable: true,
    placeholder: '009156',
  },
  {
    id: 'tipoQqp',
    excelCol: 'Q',
    label: 'Tipo | QQP (Frota)',
    width: 285,
    align: 'left',
    editable: true,
    listId: 'bd-grid-qqp-list',
    placeholder: 'Selecione ou digite o QQP...',
  },
  {
    id: 'placaTag',
    excelCol: 'R',
    label: 'Placa / Tag',
    width: 98,
    align: 'center',
    editable: true,
    listId: 'bd-grid-plates-list',
    placeholder: 'TOR 0C66',
  },
  {
    id: 'matricula',
    excelCol: 'S',
    label: 'Matrícula / Op.',
    width: 112,
    align: 'center',
    editable: true,
    listId: 'bd-grid-colab-list',
    placeholder: '22425',
  },
  {
    id: 'data',
    excelCol: 'T',
    label: 'Data',
    width: 96,
    align: 'center',
    editable: true,
    placeholder: 'DD/MM/AAAA',
  },
  {
    id: 'diaSemana',
    excelCol: 'U',
    label: 'Dia',
    width: 50,
    align: 'center',
    editable: false,
    formulaHint: (r) => `=TEXTO(T${r}; "ddd")`,
  },
  {
    id: 'horaInicial',
    excelCol: 'V',
    label: 'Hora Ini.',
    width: 72,
    align: 'center',
    editable: true,
    placeholder: '07:00',
  },
  {
    id: 'horaFinal',
    excelCol: 'W',
    label: 'Hora Fim',
    width: 72,
    align: 'center',
    editable: true,
    placeholder: '17:30',
  },
  {
    id: 'horaExtra50',
    excelCol: 'X',
    label: 'H.E. 50%',
    width: 72,
    align: 'center',
    editable: true,
    extra: true,
    placeholder: '00:00',
  },
  {
    id: 'horaExtra100',
    excelCol: 'Y',
    label: 'H.E. 100%',
    width: 74,
    align: 'center',
    editable: true,
    extra: true,
    placeholder: '00:00',
  },
  {
    id: 'intervalo',
    excelCol: 'Z',
    label: 'Intervalo',
    width: 72,
    align: 'center',
    editable: true,
    extra: true,
    placeholder: '00:00',
  },
  {
    id: 'manutencao',
    excelCol: 'AA',
    label: 'Manut.',
    width: 74,
    align: 'center',
    editable: true,
    placeholder: '00:00',
  },
  {
    id: 'desviosAtrasos',
    excelCol: 'AB',
    label: 'Desvios/Atr.',
    width: 86,
    align: 'center',
    editable: true,
    placeholder: '00:00',
  },
  {
    id: 'subtotal',
    excelCol: 'AC',
    label: 'Subtotal',
    width: 72,
    align: 'right',
    editable: false,
    extra: true,
    formulaHint: (r) => `=SE(V${r}<W${r}; W${r}-(V${r}+Z${r}+AA${r}); (24:00-(V${r}+Z${r}+AA${r})+W${r}))`,
  },
  {
    id: 'diferencaGarantia',
    excelCol: 'AD',
    label: 'Dif. Gar.',
    width: 72,
    align: 'center',
    editable: true,
    extra: true,
    placeholder: '00:00',
  },
  {
    id: 'totalHoras',
    excelCol: 'AE',
    label: 'Total H',
    width: 74,
    align: 'right',
    editable: false,
    formulaHint: (r) => `=AC${r}+AD${r}+X${r}+Y${r}`,
  },
  {
    id: 'horimetroInicial',
    excelCol: 'AF',
    label: 'Horím. Ini.',
    width: 90,
    align: 'right',
    editable: true,
    placeholder: '0,00',
  },
  {
    id: 'horimetroFinal',
    excelCol: 'AG',
    label: 'Horím. Fim',
    width: 90,
    align: 'right',
    editable: true,
    placeholder: '0,00',
  },
  {
    id: 'horimetroRealizado',
    excelCol: 'AH',
    label: 'Horím. Real.',
    width: 92,
    align: 'right',
    editable: true,
    formulaHint: (r) => `=SE(AG${r}>=AF${r}; AG${r}-AF${r}; Manual)`,
    placeholder: 'Auto',
  },
  {
    id: 'horimetroDisponivel',
    excelCol: 'AI',
    label: 'Horím. Disp.',
    width: 86,
    align: 'right',
    editable: false,
    formulaHint: (r) => `=(AE${r}*24)-AH${r}`,
  },
  {
    id: 'ccVale',
    excelCol: 'AL',
    label: 'CC / PA Vale',
    width: 102,
    align: 'center',
    editable: true,
    placeholder: '0001540098',
  },
  {
    id: 'localVale',
    excelCol: 'AM',
    label: 'Local Vale',
    width: 132,
    align: 'left',
    editable: true,
    placeholder: 'ASPERSÃO',
  },
  {
    id: 'observacao',
    excelCol: 'AN',
    label: 'Observação',
    width: 165,
    align: 'left',
    editable: true,
    placeholder: 'Obs...',
  },
  {
    id: 'aderencia',
    excelCol: 'BZ',
    label: '% Exec.',
    width: 78,
    align: 'right',
    editable: false,
    formulaHint: (r) => `=1-(AB${r}/AE${r})`,
  },
  {
    id: 'horasExec',
    excelCol: 'CA',
    label: 'h/exec',
    width: 72,
    align: 'right',
    editable: false,
    formulaHint: (r) => `=AE${r}-AB${r}`,
  },
];

const PAGE_SIZE = 150;

export function BdSpreadsheetGrid({
  cycle,
  catalog,
  allLancamentos,
  filteredLancamentos,
  colaboradores,
  allPlates,
  plateOperatorMap = {},
  defaultDateIso,
  defaultQqp,
  canCreate,
  canEdit,
  canDelete,
  onUpsertSingle,
  onBulkUpsert,
  onDeleteRow,
}: BdSpreadsheetGridProps) {
  const [showExtraCols, setShowExtraCols] = useState(false);
  const [expandedHeight, setExpandedHeight] = useState(false);
  const [page, setPage] = useState(1);

  // Linha de rascunho no final da planilha (igual à linha "*" de nova entrada no Excel/Access)
  const [newRowDraft, setNewRowDraft] = useState<BdLancamentoInput>(() =>
    makeBlankDraft(defaultDateIso, defaultQqp)
  );

  // Sincroniza data/QQP padrão na linha vazia quando o filtro superior muda
  useEffect(() => {
    setNewRowDraft((prev) => ({
      ...prev,
      data: defaultDateIso,
      tipoQqp: prev.os || prev.placaTag ? prev.tipoQqp : defaultQqp,
    }));
  }, [defaultDateIso, defaultQqp]);

  useEffect(() => {
    setPage(1);
  }, [filteredLancamentos.length]);

  const columns = useMemo(
    () => ALL_COLUMNS.filter((c) => showExtraCols || !c.extra),
    [showExtraCols]
  );

  const totalPages = Math.max(1, Math.ceil(filteredLancamentos.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleRows = useMemo(
    () =>
      filteredLancamentos.slice(
        (currentPage - 1) * PAGE_SIZE,
        currentPage * PAGE_SIZE
      ),
    [filteredLancamentos, currentPage]
  );

  const computedDraft = useMemo(() => computeBdLancamento(newRowDraft), [newRowDraft]);

  // Mapa do último horímetro final e dados conhecidos por placa para auto-completar como no Excel
  const plateHistoryMap = useMemo(() => {
    const map = new Map<
      string,
      { lastHorimFim: number | null; tipoQqp: string; matricula: string; ccVale: string; localVale: string }
    >();
    for (const l of allLancamentos) {
      const p = (l.placaTag || '').trim().toUpperCase();
      if (!p) continue;
      const cur = map.get(p);
      const hFim = l.horimetroFinal ?? null;
      if (!cur) {
        map.set(p, {
          lastHorimFim: hFim,
          tipoQqp: l.tipoQqp,
          matricula: l.matricula,
          ccVale: l.ccVale || '',
          localVale: l.localVale || '',
        });
      } else if (hFim !== null && (cur.lastHorimFim === null || hFim > cur.lastHorimFim)) {
        cur.lastHorimFim = hFim;
      }
    }
    return map;
  }, [allLancamentos]);

  // Lookup rápido de QQP quando usuário digita ou cola nome parcial
  const resolveQqp = useCallback(
    (raw: string, fallback: string): string => {
      const clean = String(raw || '').trim();
      if (!clean) return fallback;
      const upper = clean.toUpperCase();
      const exact = catalog.find((c) => c.tipoQqp.toUpperCase() === upper);
      if (exact) return exact.tipoQqp;
      const withoutPrefix = catalog.find(
        (c) => c.tipoQqp.replace(/^BUSATO_/i, '').toUpperCase() === upper
      );
      if (withoutPrefix) return withoutPrefix.tipoQqp;
      const partial = catalog.find((c) => c.tipoQqp.toUpperCase().includes(upper));
      if (partial) return partial.tipoQqp;
      return clean;
    },
    [catalog]
  );

  // Seleção e edição estilo Excel
  // rowIdx: 0..visibleRows.length - 1 para linhas existentes, e visibleRows.length para a linha "+ Nova"
  const totalInteractiveRows = visibleRows.length + (canCreate ? 1 : 0);
  const [selectedCell, setSelectedCell] = useState<{ rowIdx: number; colIdx: number }>({
    rowIdx: 0,
    colIdx: 0,
  });
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState('');

  const gridContainerRef = useRef<HTMLDivElement>(null);
  const activeInputRef = useRef<HTMLInputElement>(null);
  const skipNextBlurRef = useRef<boolean>(false);

  useEffect(() => {
    if (isEditing && activeInputRef.current) {
      activeInputRef.current.focus();
    }
  }, [isEditing, selectedCell]);

  const getRowAt = useCallback(
    (rowIdx: number): { row: BdLancamentoComputed; isDraft: boolean } | null => {
      if (rowIdx >= 0 && rowIdx < visibleRows.length) {
        return { row: visibleRows[rowIdx], isDraft: false };
      }
      if (canCreate && rowIdx === visibleRows.length) {
        return { row: computedDraft, isDraft: true };
      }
      return null;
    },
    [visibleRows, canCreate, computedDraft]
  );

  const getRawCellString = useCallback(
    (row: BdLancamentoComputed, colId: ColId, isDraft = false): string => {
      switch (colId) {
        case 'os':
          return row.os || '';
        case 'pde':
          return row.pde || '';
        case 'tipoQqp':
          return row.tipoQqp || '';
        case 'placaTag':
          return row.placaTag || '';
        case 'matricula':
          return row.matricula || '';
        case 'data':
          return formatIsoToBr(row.data);
        case 'diaSemana':
          return getWeekdayShort(row.data);
        case 'horaInicial':
          return row.horaInicial || '';
        case 'horaFinal':
          return row.horaFinal || '';
        case 'horaExtra50':
          return row.horaExtra50 || '';
        case 'horaExtra100':
          return row.horaExtra100 || '';
        case 'intervalo':
          return row.intervalo || '';
        case 'manutencao':
          return row.manutencao || '';
        case 'desviosAtrasos':
          return row.desviosAtrasos || '';
        case 'subtotal':
          return isDraft && !row.os && !row.placaTag ? '' : formatMinutesToHHMM(row.subtotalMin);
        case 'diferencaGarantia':
          return row.diferencaGarantia || '';
        case 'totalHoras':
          return isDraft && !row.os && !row.placaTag ? '' : formatMinutesToHHMM(row.totalHorasMin);
        case 'horimetroInicial':
          return row.horimetroInicial !== null && row.horimetroInicial !== undefined
            ? formatNumDisplay(row.horimetroInicial, 2)
            : '';
        case 'horimetroFinal':
          return row.horimetroFinal !== null && row.horimetroFinal !== undefined
            ? formatNumDisplay(row.horimetroFinal, 2)
            : '';
        case 'horimetroRealizado':
          if (isDraft && row.horimetroInicial === null && row.horimetroFinal === null && row.horimetroRealizadoManual === null) {
            return '';
          }
          return formatNumDisplay(row.horimetroRealizado, 2);
        case 'horimetroDisponivel':
          return isDraft && !row.os && !row.placaTag
            ? ''
            : formatNumDisplay(row.horimetroDisponivel, 2);
        case 'ccVale':
          return row.ccVale || '';
        case 'localVale':
          return row.localVale || '';
        case 'observacao':
          return row.observacao || '';
        case 'aderencia':
          return isDraft && !row.os && !row.placaTag ? '' : formatPct(row.aderenciaLinhaRatio);
        case 'horasExec':
          return isDraft && !row.os && !row.placaTag
            ? ''
            : formatMinutesToHHMM(row.horasExecutadasMin);
      }
    },
    []
  );

  // Aplica alteração de uma célula em um objeto BdLancamentoInput (com inteligência de auto-preenchimento de placa/horímetro)
  const applyCellChangeToInput = useCallback(
    (base: BdLancamentoInput, colId: ColId, rawVal: string): BdLancamentoInput => {
      const next: BdLancamentoInput = { ...base };
      const val = String(rawVal ?? '').trim();

      switch (colId) {
        case 'os':
          next.os = val.toUpperCase();
          break;
        case 'pde':
          next.pde = val;
          break;
        case 'tipoQqp':
          next.tipoQqp = resolveQqp(val, base.tipoQqp || defaultQqp);
          break;
        case 'placaTag': {
          const plateUpper = val.toUpperCase();
          next.placaTag = plateUpper;
          const hist = plateHistoryMap.get(plateUpper) || plateHistoryMap.get(plateUpper.replace(/\s+/g, ''));
          const assignedOp =
            plateOperatorMap[plateUpper] || plateOperatorMap[plateUpper.replace(/\s+/g, '')];
          if (assignedOp && !next.matricula) {
            next.operadorNome = assignedOp;
            next.matricula = assignedOp;
          }
          if (hist) {
            if (!next.matricula && hist.matricula) next.matricula = hist.matricula;
            if (!next.ccVale && hist.ccVale) next.ccVale = hist.ccVale;
            if (!next.localVale && hist.localVale) next.localVale = hist.localVale;
            if (!base.id && hist.tipoQqp) next.tipoQqp = hist.tipoQqp;
            if (next.horimetroInicial === null || next.horimetroInicial === undefined) {
              if (hist.lastHorimFim !== null) next.horimetroInicial = hist.lastHorimFim;
            }
          }
          break;
        }
        case 'matricula':
          next.matricula = val;
          break;
        case 'data':
          next.data = normalizeUserDate(val, cycle, base.data || defaultDateIso);
          break;
        case 'horaInicial':
          next.horaInicial = normalizeUserTime(val, false) || '07:00';
          break;
        case 'horaFinal':
          next.horaFinal = normalizeUserTime(val, false) || '17:30';
          break;
        case 'horaExtra50':
          next.horaExtra50 = normalizeUserTime(val, true);
          break;
        case 'horaExtra100':
          next.horaExtra100 = normalizeUserTime(val, true);
          break;
        case 'intervalo':
          next.intervalo = normalizeUserTime(val, true);
          break;
        case 'manutencao':
          next.manutencao = normalizeUserTime(val, true);
          break;
        case 'desviosAtrasos':
          next.desviosAtrasos = normalizeUserTime(val, true);
          break;
        case 'diferencaGarantia':
          next.diferencaGarantia = normalizeUserTime(val, true);
          break;
        case 'horimetroInicial':
          next.horimetroInicial = parsePtNumber(val);
          break;
        case 'horimetroFinal':
          next.horimetroFinal = parsePtNumber(val);
          break;
        case 'horimetroRealizado': {
          const parsed = parsePtNumber(val);
          next.horimetroRealizadoManual = parsed;
          break;
        }
        case 'ccVale':
          next.ccVale = val;
          break;
        case 'localVale':
          next.localVale = val.toUpperCase();
          break;
        case 'observacao':
          next.observacao = val;
          break;
        default:
          break;
      }
      return next;
    },
    [cycle, defaultDateIso, defaultQqp, plateHistoryMap, plateOperatorMap, resolveQqp]
  );

  const commitCellEdit = useCallback(
    (rowIdx: number, colIdx: number, newVal: string) => {
      const col = columns[colIdx];
      if (!col || !col.editable) return;
      const target = getRowAt(rowIdx);
      if (!target) return;

      if (target.isDraft) {
        if (!canCreate) return;
        const updatedDraft = applyCellChangeToInput(newRowDraft, col.id, newVal);
        const hasMeaningfulData = Boolean(
          updatedDraft.os.trim() ||
            updatedDraft.pde.trim() ||
            updatedDraft.placaTag.trim() ||
            updatedDraft.matricula.trim() ||
            updatedDraft.desviosAtrasos?.trim() ||
            updatedDraft.manutencao?.trim() ||
            updatedDraft.horimetroInicial !== null ||
            updatedDraft.horimetroFinal !== null ||
            updatedDraft.horimetroRealizadoManual !== null ||
            updatedDraft.localVale?.trim() ||
            updatedDraft.observacao?.trim()
        );

        // Se preencheu equipamento válido + algum dado operacional, promove automaticamente a linha para o BD!
        if (hasMeaningfulData && updatedDraft.tipoQqp.trim() && updatedDraft.data) {
          const createdRow: BdLancamentoInput = {
            ...updatedDraft,
            id: `bd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          };
          onUpsertSingle(createdRow, { silent: true, append: true });
          setNewRowDraft(makeBlankDraft(updatedDraft.data, updatedDraft.tipoQqp));
        } else {
          setNewRowDraft(updatedDraft);
        }
      } else {
        if (!canEdit) return;
        const baseInput = toInputRow(target.row);
        const currentStr = getRawCellString(target.row, col.id, false);
        if (String(newVal).trim() === String(currentStr).trim()) return;
        const updated = applyCellChangeToInput(baseInput, col.id, newVal);
        onUpsertSingle(updated, { silent: true });
      }
    },
    [
      columns,
      getRowAt,
      canCreate,
      canEdit,
      newRowDraft,
      applyCellChangeToInput,
      onUpsertSingle,
      getRawCellString,
    ]
  );

  const startEditing = useCallback(
    (rowIdx: number, colIdx: number, initialChar?: string) => {
      const col = columns[colIdx];
      if (!col || !col.editable) return;
      const target = getRowAt(rowIdx);
      if (!target) return;
      if (target.isDraft && !canCreate) return;
      if (!target.isDraft && !canEdit) return;

      const currentVal = getRawCellString(target.row, col.id, target.isDraft);
      setSelectedCell({ rowIdx, colIdx });
      setEditValue(initialChar !== undefined ? initialChar : currentVal);
      setIsEditing(true);
    },
    [columns, getRowAt, canCreate, canEdit, getRawCellString]
  );

  const moveSelection = useCallback(
    (dRow: number, dCol: number, skipReadOnly = false) => {
      setSelectedCell((prev) => {
        let nextRow = Math.max(0, Math.min(totalInteractiveRows - 1, prev.rowIdx + dRow));
        let nextCol = prev.colIdx + dCol;

        if (skipReadOnly && dCol !== 0) {
          const step = dCol > 0 ? 1 : -1;
          while (nextCol >= 0 && nextCol < columns.length && !columns[nextCol].editable) {
            nextCol += step;
          }
          if (nextCol >= columns.length) {
            if (nextRow < totalInteractiveRows - 1) {
              nextRow += 1;
              nextCol = columns.findIndex((c) => c.editable);
            } else {
              nextCol = prev.colIdx;
            }
          } else if (nextCol < 0) {
            if (nextRow > 0) {
              nextRow -= 1;
              for (let i = columns.length - 1; i >= 0; i--) {
                if (columns[i].editable) {
                  nextCol = i;
                  break;
                }
              }
            } else {
              nextCol = prev.colIdx;
            }
          }
        } else {
          nextCol = Math.max(0, Math.min(columns.length - 1, nextCol));
        }

        return { rowIdx: nextRow, colIdx: nextCol };
      });
    },
    [totalInteractiveRows, columns]
  );

  // Navegação por teclado quando a grade está focada (modo navegação Excel)
  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isEditing) return;

    const col = columns[selectedCell.colIdx];
    const target = getRowAt(selectedCell.rowIdx);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(1, 0);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveSelection(-1, 0);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveSelection(0, 1);
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveSelection(0, -1);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      moveSelection(0, e.shiftKey ? -1 : 1, true);
      return;
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEditing(selectedCell.rowIdx, selectedCell.colIdx);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (col?.editable && target) {
        e.preventDefault();
        commitCellEdit(selectedCell.rowIdx, selectedCell.colIdx, '');
      }
      return;
    }

    // Copiar célula atual (Ctrl+C)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      if (col && target) {
        const txt = getRawCellString(target.row, col.id, target.isDraft);
        navigator.clipboard?.writeText(txt).catch(() => {});
      }
      return;
    }

    // Digitação direta estilo Excel (qualquer tecla imprimível abre edição substituindo conteúdo)
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      e.key.length === 1 &&
      col?.editable
    ) {
      e.preventDefault();
      startEditing(selectedCell.rowIdx, selectedCell.colIdx, e.key);
    }
  };

  // Colar bloco direto do Excel (Ctrl+V multi-linhas e multi-colunas!)
  const handlePasteFromExcel = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (isEditing) return; // Se estiver editando texto dentro do input, permite o paste normal de 1 célula (exceto se tiver múltiplas células/linhas)
    const clip = e.clipboardData?.getData('text/plain');
    if (!clip) return;

    const rawLines = clip
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n');
    // Remove última linha vazia típica do Ctrl+C do Excel
    if (rawLines.length > 1 && rawLines[rawLines.length - 1] === '') {
      rawLines.pop();
    }
    if (rawLines.length === 0) return;

    e.preventDefault();

    const startRow = selectedCell.rowIdx;
    const startCol = selectedCell.colIdx;
    const batchUpdates = new Map<string, BdLancamentoInput>();
    const newCreatedRows: BdLancamentoInput[] = [];

    rawLines.forEach((lineStr, rOffset) => {
      const cells = lineStr.split('\t');
      const targetRowIdx = startRow + rOffset;

      if (targetRowIdx < visibleRows.length) {
        if (!canEdit) return;
        const existing = visibleRows[targetRowIdx];
        let working = batchUpdates.get(existing.id) || toInputRow(existing);
        cells.forEach((cellVal, cOffset) => {
          const targetCol = columns[startCol + cOffset];
          if (targetCol && targetCol.editable) {
            working = applyCellChangeToInput(working, targetCol.id, cellVal);
          }
        });
        batchUpdates.set(existing.id, working);
      } else if (canCreate) {
        let working: BdLancamentoInput = {
          ...makeBlankDraft(defaultDateIso, defaultQqp),
          id: `bd-${Date.now()}-${rOffset}-${Math.random().toString(36).slice(2, 6)}`,
        };
        cells.forEach((cellVal, cOffset) => {
          const targetCol = columns[startCol + cOffset];
          if (targetCol && targetCol.editable) {
            working = applyCellChangeToInput(working, targetCol.id, cellVal);
          }
        });
        const hasAny =
          working.os.trim() ||
          working.pde.trim() ||
          working.placaTag.trim() ||
          working.horimetroInicial !== null ||
          working.horimetroFinal !== null ||
          working.desviosAtrasos?.trim();
        if (hasAny) {
          newCreatedRows.push(working);
        }
      }
    });

    const allToSave = [...Array.from(batchUpdates.values()), ...newCreatedRows];
    if (allToSave.length > 0) {
      onBulkUpsert(allToSave);
      toast.success(
        allToSave.length === 1
          ? 'Célula colada na planilha BD!'
          : `${allToSave.length} linhas coladas e calculadas na planilha BD!`
      );
    }
  };

  const handleDuplicateRow = (row: BdLancamentoComputed) => {
    if (!canCreate) return;
    const copy: BdLancamentoInput = {
      ...toInputRow(row),
      id: `bd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      os: '',
      pde: '',
      horimetroInicial: row.horimetroFinal ?? row.horimetroInicial ?? null,
      horimetroFinal: null,
      desviosAtrasos: '',
      manutencao: '',
    };
    onUpsertSingle(copy, { silent: false });
  };

  const handleQuickInsertRow = () => {
    if (!canCreate) return;
    const row: BdLancamentoInput = {
      ...makeBlankDraft(defaultDateIso, defaultQqp),
      id: `bd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    onUpsertSingle(row, { silent: true, append: false });
    setSelectedCell({ rowIdx: 0, colIdx: 0 });
    gridContainerRef.current?.focus();
  };

  // Informações da Barra de Fórmulas (fx) estilo Excel
  const activeCol = columns[selectedCell.colIdx] || columns[0];
  const activeRowInfo = getRowAt(selectedCell.rowIdx);
  const excelRowNumber = (currentPage - 1) * PAGE_SIZE + selectedCell.rowIdx + 3; // Linha 3 em diante como na planilha BD real
  const activeCellAddress = `${activeCol?.excelCol || 'O'}${excelRowNumber}`;
  const activeFormulaOrValue = useMemo(() => {
    if (!activeCol || !activeRowInfo) return '';
    if (isEditing) return editValue;
    const valStr = getRawCellString(activeRowInfo.row, activeCol.id, activeRowInfo.isDraft);
    if (activeCol.formulaHint && !activeCol.editable) {
      return `${activeCol.formulaHint(excelRowNumber)}   ➔   ${valStr || '—'}`;
    }
    return valStr;
  }, [activeCol, activeRowInfo, isEditing, editValue, getRawCellString, excelRowNumber]);

  // Totais na barra de status inferior (igual rodapé do Excel)
  const statusTotals = useMemo(() => {
    const totalHorasMin = filteredLancamentos.reduce((s, r) => s + r.totalHorasMin, 0);
    const totalPerdaMin = filteredLancamentos.reduce((s, r) => s + r.perdaTotalMin, 0);
    const somaHorim = filteredLancamentos.reduce((s, r) => s + r.horimetroRealizado, 0);
    const mediaExec =
      filteredLancamentos.length > 0
        ? filteredLancamentos.reduce((s, r) => s + r.aderenciaLinhaRatio, 0) /
          filteredLancamentos.length
        : 1;
    return { totalHorasMin, totalPerdaMin, somaHorim, mediaExec };
  }, [filteredLancamentos]);

  return (
    <div className="rounded-xl border border-slate-300 dark:border-border bg-card shadow-sm overflow-hidden select-none">
      {/* Datalists nativos ultrarrápidos p/ autocompletar células estilo validação de dados do Excel */}
      <datalist id="bd-grid-qqp-list">
        {catalog.map((c) => (
          <option key={c.tipoQqp} value={c.tipoQqp}>
            {c.frente} • {c.turno}
          </option>
        ))}
      </datalist>
      <datalist id="bd-grid-plates-list">
        {allPlates.map((p) => (
          <option key={p} value={p}>
            {plateOperatorMap[p] ? `Op: ${plateOperatorMap[p]}` : p}
          </option>
        ))}
      </datalist>
      <datalist id="bd-grid-colab-list">
        {colaboradores.map((c) => (
          <option key={c.id} value={c.matricula || c.nome}>
            {c.nome}
          </option>
        ))}
      </datalist>

      {/* Faixa Superior Estilo Excel (Toolbar + Barra de Fórmulas fx) */}
      <div className="bg-[#f3f6f9] dark:bg-muted/60 border-b border-slate-300 dark:border-border px-3 py-2 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#107c41] text-white text-[11px] font-bold tracking-wide shadow-sm">
              <Calculator className="w-3.5 h-3.5" />
              PLANILHA BD INTERATIVA
            </span>
            <span className="text-[11px] text-muted-foreground hidden md:inline">
              Navegue com <strong>Setas / Tab / Enter</strong> • Digite direto na célula • Cole blocos do Excel com <strong>Ctrl+V</strong>
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {canCreate && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleQuickInsertRow}
                className="h-7 px-2.5 text-[11px] gap-1 bg-background border-emerald-600/40 text-emerald-700 hover:bg-emerald-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Inserir Linha em Branco
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              variant={showExtraCols ? 'default' : 'outline'}
              onClick={() => setShowExtraCols((v) => !v)}
              className="h-7 px-2.5 text-[11px] gap-1"
              title="Exibir ou ocultar colunas secundárias (H.E. 50%, H.E. 100%, Intervalo, Subtotal, Dif. Garantia)"
            >
              <Columns className="w-3.5 h-3.5" />
              {showExtraCols ? 'Ocultar Colunas H.E.' : 'Mostrar H.E. / Intervalo'}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setExpandedHeight((v) => !v)}
              className="h-7 px-2 text-[11px] gap-1"
              title="Expandir altura da área de lançamento"
            >
              {expandedHeight ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" /> Compactar
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" /> Expandir Grade
                </>
              )}
            </Button>

            {totalPages > 1 && (
              <div className="flex items-center gap-1 ml-1 pl-2 border-l border-slate-300 text-[11px]">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2 py-0.5 rounded border bg-background disabled:opacity-40 font-semibold"
                >
                  ◀
                </button>
                <span className="font-mono px-1">
                  Pág. {currentPage}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2 py-0.5 rounded border bg-background disabled:opacity-40 font-semibold"
                >
                  ▶
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Barra de Endereço da Célula + Barra de Fórmulas (fx) */}
        <div className="flex items-center gap-1.5">
          <div
            className="h-7 w-16 shrink-0 rounded border border-slate-300 dark:border-border bg-background flex items-center justify-center font-mono text-xs font-bold text-slate-700 dark:text-foreground shadow-inner"
            title="Endereço da célula ativa (Coluna da aba BD + Linha)"
          >
            {activeCellAddress}
          </div>

          <div className="h-7 px-2 shrink-0 rounded border border-slate-300 dark:border-border bg-slate-100 dark:bg-muted flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-muted-foreground">
            <span className="italic font-serif font-bold text-[#107c41] text-sm leading-none">
              fx
            </span>
            <span className="truncate max-w-[140px]">{activeCol?.label}</span>
          </div>

          <input
            type="text"
            value={activeFormulaOrValue}
            readOnly={!activeCol?.editable || (!canEdit && !activeRowInfo?.isDraft)}
            onFocus={() => {
              if (activeCol?.editable && !isEditing) {
                startEditing(selectedCell.rowIdx, selectedCell.colIdx);
              }
            }}
            onChange={(e) => {
              if (activeCol?.editable) {
                if (!isEditing) setIsEditing(true);
                setEditValue(e.target.value);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && isEditing) {
                e.preventDefault();
                skipNextBlurRef.current = true;
                commitCellEdit(selectedCell.rowIdx, selectedCell.colIdx, editValue);
                setIsEditing(false);
                moveSelection(1, 0);
                gridContainerRef.current?.focus();
              } else if (e.key === 'Escape' && isEditing) {
                e.preventDefault();
                skipNextBlurRef.current = true;
                setIsEditing(false);
                gridContainerRef.current?.focus();
              }
            }}
            placeholder={
              activeCol?.editable
                ? `Digite o valor de ${activeCol.label} (${activeCellAddress}) ou clique direto na célula...`
                : 'Célula calculada automaticamente por fórmula'
            }
            className={`h-7 flex-1 rounded border border-slate-300 dark:border-border px-2.5 text-xs font-mono outline-none transition-colors ${
              activeCol?.editable
                ? 'bg-background text-foreground focus:border-[#107c41] focus:ring-1 focus:ring-[#107c41]'
                : 'bg-slate-100/80 dark:bg-muted/50 text-slate-600 dark:text-muted-foreground cursor-default'
            }`}
          />
        </div>
      </div>

      {/* Área de Células e Colunas (Grade Estilo Excel) */}
      <div
        ref={gridContainerRef}
        tabIndex={0}
        onKeyDown={handleGridKeyDown}
        onPaste={handlePasteFromExcel}
        className={`overflow-auto outline-none bg-white dark:bg-background ${
          expandedHeight ? 'max-h-[76vh]' : 'max-h-[56vh]'
        }`}
      >
        <table className="border-collapse text-[11.5px] w-max min-w-full">
          <thead className="sticky top-0 z-20">
            {/* Linha 1 do Cabeçalho: Letras Oficiais das Colunas no Excel (O, P, Q, R...) */}
            <tr className="bg-[#e2e8f0] dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px]">
              <th className="sticky left-0 z-30 w-12 min-w-[48px] bg-[#cbd5e1] dark:bg-slate-900 border-r border-b border-slate-300 dark:border-slate-700 py-0.5 text-center font-bold">
                #
              </th>
              {columns.map((col, cIdx) => {
                const isActiveCol = selectedCell.colIdx === cIdx;
                return (
                  <th
                    key={`letter-${col.id}`}
                    style={{ width: col.width, minWidth: col.width }}
                    className={`border-r border-b border-slate-300 dark:border-slate-700 py-0.5 text-center font-bold transition-colors ${
                      isActiveCol
                        ? 'bg-[#107c41]/20 text-[#0b5c30] dark:text-emerald-300'
                        : ''
                    }`}
                  >
                    {col.excelCol}
                  </th>
                );
              })}
              {(canCreate || canDelete) && (
                <th className="w-14 min-w-[56px] bg-[#e2e8f0] dark:bg-slate-800 border-b border-slate-300 dark:border-slate-700 py-0.5 text-center">
                  •
                </th>
              )}
            </tr>

            {/* Linha 2 do Cabeçalho: Nomes Operacionais das Colunas */}
            <tr className="bg-[#0f2744] text-white">
              <th className="sticky left-0 z-30 w-12 min-w-[48px] bg-[#0f2744] border-r border-b-2 border-[#1a8a7a] py-1.5 text-center text-[10px] font-bold">
                LIN
              </th>
              {columns.map((col) => (
                <th
                  key={`title-${col.id}`}
                  style={{ width: col.width, minWidth: col.width }}
                  className={`border-r border-slate-700 border-b-2 border-b-[#1a8a7a] px-2 py-1.5 font-semibold whitespace-nowrap ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                      ? 'text-center'
                      : 'text-left'
                  } ${!col.editable ? 'bg-[#16355c] text-sky-200' : ''}`}
                >
                  <span className="inline-flex items-center gap-1">
                    {col.label}
                    {!col.editable && (
                      <span className="text-[9px] italic font-serif text-emerald-300 opacity-90">
                        fx
                      </span>
                    )}
                  </span>
                </th>
              ))}
              {(canCreate || canDelete) && (
                <th className="w-14 min-w-[56px] bg-[#0f2744] border-b-2 border-b-[#1a8a7a] px-1 py-1.5 text-center text-[10px] font-semibold">
                  Ação
                </th>
              )}
            </tr>
          </thead>

          <tbody>
            {Array.from({ length: totalInteractiveRows }).map((_, rIdx) => {
              const info = getRowAt(rIdx);
              if (!info) return null;
              const { row, isDraft } = info;
              const rowExcelNum = (currentPage - 1) * PAGE_SIZE + rIdx + 3;
              const isActiveRow = selectedCell.rowIdx === rIdx;
              const hasLoss = !isDraft && row.perdaTotalMin > 0;

              return (
                <tr
                  key={isDraft ? 'draft-new-row' : row.id}
                  className={`group ${
                    isDraft
                      ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                      : hasLoss
                      ? 'bg-amber-50/45 dark:bg-amber-950/15'
                      : rIdx % 2 === 1
                      ? 'bg-slate-50/55 dark:bg-muted/15'
                      : 'bg-white dark:bg-background'
                  }`}
                >
                  {/* Coluna Fixa de Número da Linha Estilo Excel */}
                  <td
                    onClick={() => {
                      setSelectedCell({ rowIdx: rIdx, colIdx: 0 });
                      setIsEditing(false);
                      gridContainerRef.current?.focus();
                    }}
                    className={`sticky left-0 z-10 border-r border-b border-slate-300 dark:border-slate-700 text-center font-mono text-[10.5px] py-0 select-none cursor-pointer ${
                      isActiveRow
                        ? 'bg-[#107c41]/20 text-[#0b5c30] dark:text-emerald-300 font-bold'
                        : isDraft
                        ? 'bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-800 font-bold'
                        : 'bg-[#f1f5f9] dark:bg-slate-800 text-slate-500'
                    }`}
                    title={isDraft ? 'Linha rápida: basta digitar para adicionar ao BD' : `Linha ${rowExcelNum}`}
                  >
                    {isDraft ? '+' : rowExcelNum}
                  </td>

                  {/* Células das Colunas */}
                  {columns.map((col, cIdx) => {
                    const isSelected =
                      selectedCell.rowIdx === rIdx && selectedCell.colIdx === cIdx;
                    const cellEditing = isSelected && isEditing && col.editable;
                    const displayVal = getRawCellString(row, col.id, isDraft);

                    // Estilização semântica sutil das células igual à planilha modelo
                    let textClass = 'text-slate-900 dark:text-foreground';
                    let bgClass = '';

                    if (!col.editable) {
                      bgClass = 'bg-slate-100/75 dark:bg-slate-800/50';
                      textClass = 'text-slate-700 dark:text-slate-300 font-semibold';
                    }
                    if (col.id === 'horimetroRealizado' && !isDraft) {
                      textClass = 'text-emerald-700 dark:text-emerald-400 font-bold';
                    }
                    if (col.id === 'desviosAtrasos' && row.desviosMin > 0) {
                      textClass = 'text-amber-700 dark:text-amber-400 font-bold';
                      bgClass = 'bg-amber-100/60 dark:bg-amber-900/30';
                    }
                    if (col.id === 'manutencao' && row.manutencaoMin > 0) {
                      textClass = 'text-amber-700 dark:text-amber-400 font-bold';
                    }
                    if (col.id === 'aderencia' && !isDraft) {
                      textClass =
                        row.aderenciaLinhaRatio < 0.95
                          ? 'text-red-600 dark:text-red-400 font-bold'
                          : 'text-emerald-700 dark:text-emerald-400 font-bold';
                    }

                    const alignClass =
                      col.align === 'right'
                        ? 'text-right font-mono'
                        : col.align === 'center'
                        ? 'text-center font-mono'
                        : col.id === 'os'
                        ? 'text-left font-mono font-semibold'
                        : 'text-left';

                    return (
                      <td
                        key={col.id}
                        style={{ width: col.width, minWidth: col.width, maxWidth: col.width }}
                        onClick={() => {
                          if (!isSelected) {
                            if (isEditing) {
                              commitCellEdit(selectedCell.rowIdx, selectedCell.colIdx, editValue);
                              setIsEditing(false);
                            }
                            setSelectedCell({ rowIdx: rIdx, colIdx: cIdx });
                            gridContainerRef.current?.focus();
                          } else if (col.editable && !isEditing) {
                            // Segundo clique na célula já selecionada abre edição (igual planilha)
                            startEditing(rIdx, cIdx);
                          }
                        }}
                        onDoubleClick={() => {
                          if (col.editable) {
                            startEditing(rIdx, cIdx);
                          }
                        }}
                        className={`relative h-[27px] border-r border-b border-slate-200 dark:border-slate-800 p-0 align-middle ${bgClass} ${
                          isSelected
                            ? 'z-10 outline outline-2 -outline-offset-1 outline-[#107c41]'
                            : ''
                        }`}
                      >
                        {cellEditing ? (
                          <input
                            ref={activeInputRef}
                            type="text"
                            list={col.listId}
                            value={editValue}
                            placeholder={col.placeholder}
                            onChange={(e) => setEditValue(e.target.value)}
                            onBlur={() => {
                              if (skipNextBlurRef.current) {
                                skipNextBlurRef.current = false;
                                return;
                              }
                              commitCellEdit(rIdx, cIdx, editValue);
                              setIsEditing(false);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                e.stopPropagation();
                                skipNextBlurRef.current = true;
                                commitCellEdit(rIdx, cIdx, editValue);
                                setIsEditing(false);
                                moveSelection(e.shiftKey ? -1 : 1, 0);
                                gridContainerRef.current?.focus();
                              } else if (e.key === 'Tab') {
                                e.preventDefault();
                                e.stopPropagation();
                                skipNextBlurRef.current = true;
                                commitCellEdit(rIdx, cIdx, editValue);
                                setIsEditing(false);
                                moveSelection(0, e.shiftKey ? -1 : 1, true);
                                gridContainerRef.current?.focus();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                e.stopPropagation();
                                skipNextBlurRef.current = true;
                                setIsEditing(false);
                                gridContainerRef.current?.focus();
                              }
                            }}
                            className={`w-full h-full px-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-[11.5px] outline-none ${alignClass}`}
                          />
                        ) : (
                          <div
                            title={displayVal || col.placeholder || ''}
                            className={`w-full h-full px-1.5 flex items-center truncate cursor-cell ${
                              col.align === 'right'
                                ? 'justify-end'
                                : col.align === 'center'
                                ? 'justify-center'
                                : 'justify-start'
                            } ${alignClass} ${textClass}`}
                          >
                            {displayVal ? (
                              <span className="truncate">{displayVal}</span>
                            ) : isDraft && col.placeholder ? (
                              <span className="text-slate-400/70 dark:text-slate-500 text-[10.5px] font-normal truncate">
                                {col.placeholder}
                              </span>
                            ) : null}
                          </div>
                        )}

                        {/* Quadradinho de alça de preenchimento no canto inferior direito da célula ativa (identidade visual do Excel) */}
                        {isSelected && !cellEditing && (
                          <span className="pointer-events-none absolute -bottom-[3px] -right-[3px] w-[6px] h-[6px] bg-[#107c41] border border-white z-20" />
                        )}
                      </td>
                    );
                  })}

                  {/* Coluna de Ações Rápidas da Linha */}
                  {(canCreate || canDelete) && (
                    <td className="border-b border-slate-200 dark:border-slate-800 px-1 text-center whitespace-nowrap">
                      {!isDraft && (
                        <div className="inline-flex items-center gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                          {canCreate && (
                            <button
                              type="button"
                              onClick={() => handleDuplicateRow(row)}
                              className="p-1 rounded hover:bg-emerald-500/15 text-slate-500 hover:text-emerald-700"
                              title="Duplicar linha (puxando Horímetro Final como novo Horímetro Inicial)"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => onDeleteRow(row.id)}
                              className="p-1 rounded hover:bg-red-500/15 text-slate-500 hover:text-red-600"
                              title="Excluir linha"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Barra de Status Inferior Estilo Rodapé do Excel */}
      <div className="bg-[#0f2744] text-slate-200 px-3 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-3 border-t border-slate-700">
        <div className="flex items-center gap-2 text-emerald-300 font-medium">
          <ClipboardPaste className="w-3.5 h-3.5" />
          <span>
            Pronto • Ciclo {cycle.shortRangeLabel} • Alimentando automaticamente DF e Memória de Cálculo
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
          <span>
            CONTAGEM: <strong className="text-white">{filteredLancamentos.length}</strong>
          </span>
          <span>
            SOMA HORAS (AE):{' '}
            <strong className="text-sky-300">
              {formatMinutesToHHMM(statusTotals.totalHorasMin)}
            </strong>
          </span>
          <span>
            SOMA HORÍMETRO (AH):{' '}
            <strong className="text-emerald-300">
              {statusTotals.somaHorim.toFixed(2).replace('.', ',')} h
            </strong>
          </span>
          <span>
            SOMA DESVIOS (AB):{' '}
            <strong className="text-amber-300">
              {formatMinutesToHHMM(statusTotals.totalPerdaMin)}
            </strong>
          </span>
          <span>
            MÉDIA EXEC. (BZ):{' '}
            <strong className="text-white">{formatPct(statusTotals.mediaExec)}</strong>
          </span>
        </div>
      </div>
    </div>
  );
}
