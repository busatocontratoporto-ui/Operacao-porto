import * as XLSX from 'xlsx-js-style';
import { supabase } from '@/integrations/supabase/client';
import { FROTA_PORTO_SEED, type FrotaPortoSeedItem } from '@/lib/frota-porto-seed';
import {
  resolveLinhaAtendimentoForRecord,
  CONTRACTUAL_SERVICE_LINES,
  type RegistroOperacional,
} from '@/lib/busato-service';
import {
  getCycleKeyForDate,
  getCycleByKey,
  shiftCycleKey,
  loadCycleData,
  buildEffectiveCatalog,
  computeBdLancamento,
  computeDfTable,
  computeValeComparison,
  computeMemoriaCalculo,
  type BdLancamentoComputed,
  type BdValeRow,
  type MemoriaEquipmentRow,
  type DfEquipmentRow,
} from '@/lib/medicao-porto-service';

export type StatusOperacionalEquipamento =
  | 'DISPONIVEL'
  | 'RESERVA'
  | 'MANUTENCAO_CORRETIVA'
  | 'MANUTENCAO_PREVENTIVA'
  | 'AGUARDANDO_PECA'
  | 'SINISTRO_BLOQUEADO'
  | 'INATIVO';

export type ResponsavelGrupo = 'Encarregado' | 'CCO' | 'Liderança' | 'TST';

export interface EquipamentoPorto extends FrotaPortoSeedItem {
  statusAtual: StatusOperacionalEquipamento;
  operadorAtualId?: string;
  operadorAtualNome?: string;
  operadorAtualCargo?: string;
  ultimaAtualizacaoData?: string; // YYYY-MM-DD
  ultimaAtualizacaoHora?: string; // HH:MM (opcional/legado)
  ultimoResponsavel?: string;
  ultimoResponsavelCargo?: string;
  ultimoResponsavelGrupo?: ResponsavelGrupo;
  ultimoTurnoAtualizacao?: string;
  previsaoDisponibilidadeData?: string; // YYYY-MM-DD
  previsaoDisponibilidadeHora?: string; // HH:MM (opcional/legado)
  disponivelDesdeData?: string;
  disponivelDesdeHora?: string;
  localAtual?: string; // BASE | AREA | OFICINA_EXTERNA
  osManutencaoAtual?: string;
  ultimoMotivo?: string;
  ultimoPlanoAcao?: string;
  updatedAt?: string;
}

export interface EquipamentoStatusLog {
  id: string;
  equipamentoId: number;
  placa: string;
  teTag: string;
  tipoFamiliaCCO: string;
  statusAnterior: StatusOperacionalEquipamento;
  statusNovo: StatusOperacionalEquipamento;
  operadorAnteriorNome?: string;
  operadorNovoId?: string;
  operadorNovoNome?: string;
  operadorNovoCargo?: string;
  dataAtualizacao: string; // YYYY-MM-DD
  horaAtualizacao?: string; // HH:MM (opcional/legado)
  turno: string; // Dia A | Dia B | Noite A | Noite B | ADM
  setor: string;
  responsavelNome: string;
  responsavelCargo?: string;
  responsavelGrupo: ResponsavelGrupo;
  previsaoDisponibilidadeData?: string;
  previsaoDisponibilidadeHora?: string;
  liberacaoData?: string;
  liberacaoHora?: string;
  horasIndisponivel?: number; // horas registradas de parada/reparo (opcional/legado)
  localManutencao?: 'BASE' | 'AREA' | 'OFICINA_EXTERNA' | '';
  osManutencao?: string;
  motivo?: string;
  planoAcao?: string;
  observacao?: string;
  createdAt: string;
}

export interface GestaoEquipamentosPayload {
  equipamentos: EquipamentoPorto[];
  statusLogs: EquipamentoStatusLog[];
  updatedAt: string;
}

export const STATUS_OPERACIONAL_META: Record<
  StatusOperacionalEquipamento,
  {
    label: string;
    shortLabel: string;
    isDisponivel: boolean;
    isIndisponivel: boolean;
    isCorretiva: boolean;
    badgeClass: string;
    dotClass: string;
  }
> = {
  DISPONIVEL: {
    label: 'Disponível / Operando',
    shortLabel: 'Disponível',
    isDisponivel: true,
    isIndisponivel: false,
    isCorretiva: false,
    badgeClass: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30',
    dotClass: 'bg-emerald-500',
  },
  RESERVA: {
    label: 'Disponível (Reserva / Stand-by)',
    shortLabel: 'Reserva',
    isDisponivel: true,
    isIndisponivel: false,
    isCorretiva: false,
    badgeClass: 'bg-cyan-500/15 text-cyan-700 border-cyan-500/30',
    dotClass: 'bg-cyan-500',
  },
  MANUTENCAO_CORRETIVA: {
    label: 'Em Manutenção Corretiva',
    shortLabel: 'Corretiva',
    isDisponivel: false,
    isIndisponivel: true,
    isCorretiva: true,
    badgeClass: 'bg-destructive/15 text-destructive border-destructive/30',
    dotClass: 'bg-destructive',
  },
  MANUTENCAO_PREVENTIVA: {
    label: 'Em Manutenção Preventiva',
    shortLabel: 'Preventiva',
    isDisponivel: false,
    isIndisponivel: true,
    isCorretiva: false,
    badgeClass: 'bg-blue-500/15 text-blue-700 border-blue-500/30',
    dotClass: 'bg-blue-500',
  },
  AGUARDANDO_PECA: {
    label: 'Aguardando Peça / Terceiro',
    shortLabel: 'Aguard. Peça',
    isDisponivel: false,
    isIndisponivel: true,
    isCorretiva: true,
    badgeClass: 'bg-amber-500/15 text-amber-700 border-amber-500/30',
    dotClass: 'bg-amber-500',
  },
  SINISTRO_BLOQUEADO: {
    label: 'Bloqueado / SSMA / Sinistro',
    shortLabel: 'Bloqueado',
    isDisponivel: false,
    isIndisponivel: true,
    isCorretiva: true,
    badgeClass: 'bg-purple-500/15 text-purple-700 border-purple-500/30',
    dotClass: 'bg-purple-500',
  },
  INATIVO: {
    label: 'Inativo / Desmobilizado',
    shortLabel: 'Inativo',
    isDisponivel: false,
    isIndisponivel: false,
    isCorretiva: false,
    badgeClass: 'bg-slate-500/15 text-slate-600 border-slate-500/30',
    dotClass: 'bg-slate-400',
  },
};

export const FAMILIAS_EQUIPAMENTO_CCO = [
  'Caminhão Pipa',
  'Mini Carregadeira',
  'Retroescavadeira',
  'Caminhão Caçamba',
  'Caminhão Brook',
  'Mini Escavadeira',
  'Pá Carregadeira',
  'Escavadeira Hidráulica',
  'Veículo Leve',
  'Trator de Pneu',
  'Outro',
];

export const TURNOS_OPERACAO = ['Dia A', 'Dia B', 'Noite A', 'Noite B', 'ADM'];

const DOC_ID = 'gestao_equipamentos_v1';
const LS_KEY = 'gestao_equipamentos_porto_v1';

export function normalizePlateKey(plate: string | null | undefined): string {
  return String(plate || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function mapFamiliaCCO(desc: string, impl: string, te: string): string {
  const s = `${desc} ${impl} ${te}`.toUpperCase();
  if (s.includes('PIPA')) return 'Caminhão Pipa';
  if (s.includes('MINI CARREGADEIRA') || te.toUpperCase() === 'MC') return 'Mini Carregadeira';
  if (s.includes('MINI ESCAVADEIRA') || te.toUpperCase() === 'MEH') return 'Mini Escavadeira';
  if (s.includes('ESCAVADEIRA')) return 'Escavadeira Hidráulica';
  if (s.includes('RETRO')) return 'Retroescavadeira';
  if (s.includes('PÁ CARREGADEIRA') || s.includes('PA CARREGADEIRA')) return 'Pá Carregadeira';
  if (s.includes('BROOK') || te.toUpperCase() === 'CBK') return 'Caminhão Brook';
  if (
    s.includes('BASCULANTE') ||
    s.includes('CAÇAMBA') ||
    s.includes('TRAÇADO') ||
    s.includes('TRUCK') ||
    s.includes('TOCO')
  ) {
    return 'Caminhão Caçamba';
  }
  if (s.includes('LEVE') || te.toUpperCase() === 'ADM') return 'Veículo Leve';
  return desc || impl || 'Outro';
}

function createInitialPayload(): GestaoEquipamentosPayload {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const equipamentos: EquipamentoPorto[] = FROTA_PORTO_SEED.map((item) => ({
    ...item,
    statusAtual: item.situacao === 'Inativo' ? 'INATIVO' : 'DISPONIVEL',
    disponivelDesdeData: today,
    disponivelDesdeHora: '07:00',
    updatedAt: nowIso,
  }));
  return {
    equipamentos,
    statusLogs: [],
    updatedAt: nowIso,
  };
}

// ============================================================================
// PERSISTÊNCIA EM NUVEM + SINCRONIZAÇÃO AUTOMÁTICA COM CCO (busato_cadastros)
// ============================================================================

interface SupabaseLooseClient {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: string) => {
        maybeSingle: () => Promise<{ data: { payload?: unknown } | null; error: unknown }>;
      };
      gte?: (col: string, val: string) => {
        lte: (col2: string, val2: string) => Promise<{ data: { payload?: RegistroOperacional }[] | null; error: unknown }>;
      };
    };
    upsert: (row: Record<string, unknown>) => Promise<{ error: unknown }>;
  };
}

export async function loadGestaoEquipamentos(): Promise<GestaoEquipamentosPayload> {
  const db = supabase as unknown as SupabaseLooseClient;

  try {
    const { data, error } = await db
      .from('busato_cadastros')
      .select('payload')
      .eq('id', DOC_ID)
      .maybeSingle();

    if (!error && data?.payload) {
      const parsed = data.payload as Partial<GestaoEquipamentosPayload>;
      if (Array.isArray(parsed.equipamentos) && parsed.equipamentos.length > 0) {
        const normalized: GestaoEquipamentosPayload = {
          equipamentos: parsed.equipamentos,
          statusLogs: Array.isArray(parsed.statusLogs) ? parsed.statusLogs : [],
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
        try {
          localStorage.setItem(LS_KEY, JSON.stringify(normalized));
        } catch {
          // ignore
        }
        return normalized;
      }
    }
  } catch {
    // fallback local
  }

  try {
    const localRaw = localStorage.getItem(LS_KEY);
    if (localRaw) {
      const parsed = JSON.parse(localRaw) as Partial<GestaoEquipamentosPayload>;
      if (Array.isArray(parsed.equipamentos) && parsed.equipamentos.length > 0) {
        return {
          equipamentos: parsed.equipamentos,
          statusLogs: Array.isArray(parsed.statusLogs) ? parsed.statusLogs : [],
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
    }
  } catch {
    // ignore
  }

  // Primeira carga: inicializa automaticamente com a aba FROTA PORTO da planilha RELEQUIP e sincroniza CCO!
  const initial = createInitialPayload();
  await saveGestaoEquipamentos(initial, true);
  return initial;
}

/**
 * Salva Gestão de Equipamentos e sincroniza automaticamente a lista de placas/equipamentos
 * dentro do cadastro oficial do CCO (`busato_cadastros` id = 'default') para uso imediato
 * no CCO, Medição Porto e SSMA Eventos.
 */
export async function saveGestaoEquipamentos(
  payload: GestaoEquipamentosPayload,
  syncWithCco = true
): Promise<void> {
  const updated: GestaoEquipamentosPayload = {
    ...payload,
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(LS_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }

  const db = supabase as unknown as SupabaseLooseClient;
  try {
    await db.from('busato_cadastros').upsert({
      id: DOC_ID,
      payload: updated,
      updated_at: updated.updatedAt,
    });
  } catch (err) {
    console.warn('[GestaoEquipamentos] Salvo localmente (nuvem indisponível):', err);
  }

  if (syncWithCco) {
    await syncEquipamentosToCCO(updated.equipamentos);
  }
}

export async function syncEquipamentosToCCO(equipamentos: EquipamentoPorto[]): Promise<number> {
  const db = supabase as unknown as SupabaseLooseClient;
  try {
    const { data } = await db
      .from('busato_cadastros')
      .select('payload')
      .eq('id', 'default')
      .maybeSingle();

    const currentCco = (data?.payload as Record<string, unknown>) || {
      operadores: [],
      equipamentos: [],
      locais: [],
      servicos: [],
      justificativas: [],
    };

    const existingList = Array.isArray(currentCco.equipamentos)
      ? (currentCco.equipamentos as Record<string, unknown>[])
      : [];

    const byNormPlate = new Map<string, Record<string, unknown>>();
    for (const ex of existingList) {
      const k = normalizePlateKey(String(ex.placa || ''));
      if (k) byNormPlate.set(k, ex);
    }

    let maxId = existingList.reduce((m, e) => Math.max(m, Number(e.id) || 0), 0);

    for (const eq of equipamentos) {
      const displayPlaca = (eq.placa || eq.teTag || '').trim().toUpperCase();
      const normKey = normalizePlateKey(displayPlaca);
      if (!normKey) continue;

      const ccoStatus =
        eq.situacao === 'Inativo' || eq.statusAtual === 'INATIVO' ? 'INATIVO' : 'ATIVO';
      const nomeCompleto = [eq.descricao || eq.tipoImplemento, eq.modelo, eq.teTag ? `(${eq.teTag})` : '']
        .filter(Boolean)
        .join(' — ');

      const existing = byNormPlate.get(normKey);
      const mergedItem = {
        ...(existing || {}),
        id: existing ? Number(existing.id) : ++maxId,
        placa: displayPlaca,
        tag: eq.tag || '',
        teTag: eq.teTag || '',
        tipoEquipamento: eq.tipoFamiliaCCO || 'Outro',
        equipamentoNome: nomeCompleto || displayPlaca,
        modelo: eq.modelo || '',
        fabricante: eq.fabricante || '',
        setor: eq.setor || 'MFE',
        turnoHabitual: eq.turnoHabitual || '12h',
        regimeHoras: eq.regimeHoras || 10.5,
        status: ccoStatus,
        statusOperacional: eq.statusAtual || 'DISPONIVEL',
        operadorAtualId: eq.operadorAtualId || '',
        operadorAtualNome: eq.operadorAtualNome || '',
        operadorAtualCargo: eq.operadorAtualCargo || '',
        origemGestaoEquipamentos: true,
      };
      byNormPlate.set(normKey, mergedItem);
    }

    const mergedEquipamentos = Array.from(byNormPlate.values()).sort((a, b) =>
      String(a.placa || '').localeCompare(String(b.placa || ''))
    );

    const nextCcoPayload = {
      ...currentCco,
      equipamentos: mergedEquipamentos,
    };

    try {
      localStorage.setItem('busato_cco_cadastros_v2', JSON.stringify(nextCcoPayload));
    } catch {
      // ignore
    }

    await db.from('busato_cadastros').upsert({
      id: 'default',
      payload: nextCcoPayload,
      updated_at: new Date().toISOString(),
    });

    return mergedEquipamentos.length;
  } catch (err) {
    console.warn('[GestaoEquipamentos] Erro ao sincronizar com CCO:', err);
    return 0;
  }
}

// ============================================================================
// IMPORTADOR EXCLUSIVO DA ABA "FROTA PORTO" DA PLANILHA RELEQUIP
// ============================================================================

export function parseRelequipFrotaPortoBuffer(
  buffer: ArrayBuffer,
  existing: EquipamentoPorto[]
): { imported: EquipamentoPorto[]; added: number; updated: number } {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false, cellNF: true });
  const sheetName = wb.SheetNames.find(
    (s) => s.trim().toLowerCase() === 'frota porto' || s.trim().toLowerCase().includes('frota porto')
  );
  if (!sheetName) {
    throw new Error(
      `A aba "FROTA PORTO" não foi encontrada na planilha. Abas encontradas: ${wb.SheetNames.join(', ')}`
    );
  }

  const ws = wb.Sheets[sheetName];
  const get = (r: number, c: number) => {
    const cell = ws[XLSX.utils.encode_cell({ r, c })];
    return cell ? String(cell.w ?? cell.v ?? '').trim() : '';
  };

  // Detecta se existe deslocamento de 1 coluna na aba FROTA PORTO (como em RELEQUIP_2026 novo.xlsx:
  // R1 D="Placa", mas dados da placa real estão na col C e TAG na col D, TE+TAG na col E)
  const r2c2 = get(1, 2);
  const r2c3 = get(1, 3);
  const r2c4 = get(1, 4);
  const isShiftedLayout =
    (r2c4.includes('-') && /^\d+$/.test(r2c3)) ||
    (get(0, 3).toUpperCase() === 'PLACA' && /^[A-Z]{3}\d[A-Z0-9]\d{2}$/i.test(r2c2));

  const colOffset = isShiftedLayout ? 0 : 1; // 0 = C é Placa; 1 = D é Placa

  const existingByPlate = new Map<string, EquipamentoPorto>();
  const existingByTeTag = new Map<string, EquipamentoPorto>();
  let maxId = 0;

  for (const eq of existing) {
    maxId = Math.max(maxId, eq.id || 0);
    const kp = normalizePlateKey(eq.placa);
    const kt = normalizePlateKey(eq.teTag);
    if (kp) existingByPlate.set(kp, eq);
    if (kt) existingByTeTag.set(kt, eq);
  }

  const nextMap = new Map<number, EquipamentoPorto>();
  existing.forEach((eq) => nextMap.set(eq.id, eq));

  let added = 0;
  let updated = 0;
  const nowIso = new Date().toISOString();

  for (let r = 1; r <= 500; r++) {
    const placaRaw = get(r, 2 + colOffset);
    const tag = get(r, 3 + colOffset);
    const teTag = get(r, 4 + colOffset);

    if (!placaRaw && !tag && !teTag) continue;

    const placa =
      !placaRaw || placaRaw.toUpperCase() === 'N/A' || placaRaw === '0'
        ? teTag.toUpperCase()
        : placaRaw.toUpperCase();

    if (!placa) continue;

    const frota = get(r, 5 + colOffset) || 'Próprio';
    const situacaoRaw = get(r, 6 + colOffset) || 'Ativo';
    const situacao: 'Ativo' | 'Inativo' = situacaoRaw.toLowerCase().includes('inativ')
      ? 'Inativo'
      : 'Ativo';
    const tipoImplemento = get(r, 7 + colOffset);
    const te = get(r, 8 + colOffset);
    const modelo = get(r, 9 + colOffset);
    const descricao = get(r, 10 + colOffset);
    const capacidade = get(r, 11 + colOffset);
    const pesoOperacional = get(r, 12 + colOffset);
    const fabricante = get(r, 13 + colOffset);
    const notaFiscal = get(r, 14 + colOffset);
    const chassi = get(r, 15 + colOffset);
    const renavam = get(r, 16 + colOffset);
    const anoFab = get(r, 17 + colOffset);
    const anoMod = get(r, 18 + colOffset);
    const combustivel = get(r, 19 + colOffset);
    const dataCompra = get(r, 20 + colOffset);
    const garantiaFabrica = get(r, 21 + colOffset);
    const comprador = get(r, 22 + colOffset);
    const compradoDe = get(r, 23 + colOffset);
    const cor = get(r, 24 + colOffset);
    const estado = get(r, 25 + colOffset);

    const match =
      existingByPlate.get(normalizePlateKey(placa)) ||
      existingByTeTag.get(normalizePlateKey(teTag));

    if (match) {
      nextMap.set(match.id, {
        ...match,
        placa,
        placaOriginal: placaRaw,
        tag,
        teTag,
        frota,
        situacao,
        tipoImplemento: tipoImplemento || match.tipoImplemento,
        te: te || match.te,
        modelo: modelo || match.modelo,
        descricao: descricao || match.descricao,
        tipoFamiliaCCO: mapFamiliaCCO(descricao || match.descricao, tipoImplemento, te),
        capacidade: capacidade || match.capacidade,
        pesoOperacional: pesoOperacional || match.pesoOperacional,
        fabricante: fabricante || match.fabricante,
        notaFiscal: notaFiscal || match.notaFiscal,
        chassi: chassi || match.chassi,
        renavam: renavam || match.renavam,
        anoFab: anoFab || match.anoFab,
        anoMod: anoMod || match.anoMod,
        combustivel: combustivel || match.combustivel,
        dataCompra: dataCompra || match.dataCompra,
        garantiaFabrica: garantiaFabrica || match.garantiaFabrica,
        comprador: comprador || match.comprador,
        compradoDe: compradoDe || match.compradoDe,
        cor: cor || match.cor,
        estado: estado || match.estado,
        updatedAt: nowIso,
      });
      updated++;
    } else {
      const novo: EquipamentoPorto = {
        id: ++maxId,
        placa,
        placaOriginal: placaRaw,
        tag,
        teTag,
        frota,
        situacao,
        tipoImplemento,
        te,
        modelo,
        descricao,
        tipoFamiliaCCO: mapFamiliaCCO(descricao, tipoImplemento, te),
        capacidade,
        pesoOperacional,
        fabricante,
        notaFiscal,
        chassi,
        renavam,
        anoFab,
        anoMod,
        combustivel,
        dataCompra,
        garantiaFabrica,
        comprador,
        compradoDe,
        cor,
        estado,
        setor: te.toUpperCase() === 'ADM' ? 'APOIO' : 'MFE',
        turnoHabitual: te.toUpperCase() === 'ADM' ? 'ADM' : '12h',
        regimeHoras: 10.5,
        observacao: '',
        statusAtual: situacao === 'Inativo' ? 'INATIVO' : 'DISPONIVEL',
        disponivelDesdeData: nowIso.slice(0, 10),
        disponivelDesdeHora: '07:00',
        updatedAt: nowIso,
      };
      nextMap.set(novo.id, novo);
      added++;
    }
  }

  return {
    imported: Array.from(nextMap.values()).sort((a, b) => a.id - b.id),
    added,
    updated,
  };
}

// ============================================================================
// MOTOR DE CONFIABILIDADE: DF %, MTTR & MTBF INTEGRADO COM CCO + STATUS DIÁRIO
// ============================================================================

export async function fetchCcoRegistrosPeriod(
  startIso: string,
  endIso: string
): Promise<RegistroOperacional[]> {
  try {
    const db = supabase as unknown as {
      from: (t: string) => {
        select: (cols: string) => {
          gte: (c: string, v: string) => {
            lte: (c2: string, v2: string) => Promise<{ data: { payload?: RegistroOperacional }[] | null; error: unknown }>;
          };
        };
      };
    };
    const { data, error } = await db
      .from('busato_registros')
      .select('payload')
      .gte('data', startIso)
      .lte('data', endIso);

    if (!error && Array.isArray(data)) {
      return data
        .map((row) => row.payload)
        .filter((r): r is RegistroOperacional => Boolean(r && r.placaPrincipal));
    }
  } catch {
    // fallback silencioso
  }
  return [];
}

export interface MedicaoPortoPeriodData {
  cycleKeys: string[];
  primaryCycleKey: string;
  lancamentos: BdLancamentoComputed[];
  bdVale: BdValeRow[];
  dfRows: DfEquipmentRow[];
  memoriaRows: MemoriaEquipmentRow[];
  valorEsperadoContratos: number;
  valorFechamentoContratos: number;
  aderenciaMediaContratosPct: number;
}

export async function fetchMedicaoPortoPeriodData(
  startIso: string,
  endIso: string
): Promise<MedicaoPortoPeriodData> {
  const startCycle = getCycleKeyForDate(startIso);
  const endCycle = getCycleKeyForDate(endIso);
  const cycleKeys: string[] = [startCycle];
  let cursor = startCycle;
  let guard = 0;
  while (cursor !== endCycle && guard < 12) {
    cursor = shiftCycleKey(cursor, 1);
    if (!cycleKeys.includes(cursor)) cycleKeys.push(cursor);
    guard++;
  }

  const payloads = await Promise.all(
    cycleKeys.map((ck) => loadCycleData(ck).catch(() => null))
  );

  const lancamentos: BdLancamentoComputed[] = [];
  const bdVale: BdValeRow[] = [];

  for (const p of payloads) {
    if (!p) continue;
    for (const raw of p.lancamentos || []) {
      if (raw.data && raw.data >= startIso && raw.data <= endIso) {
        lancamentos.push(computeBdLancamento(raw));
      }
    }
    for (const v of p.bdVale || []) {
      const dt = v.dataProg || v.dataExec;
      if (dt && dt >= startIso && dt <= endIso) {
        bdVale.push(v);
      }
    }
  }

  const primaryPayload = payloads[payloads.length - 1] || payloads[0];
  let dfRows: DfEquipmentRow[] = [];
  let memoriaRows: MemoriaEquipmentRow[] = [];
  let valorEsperadoContratos = 0;
  let valorFechamentoContratos = 0;
  let aderenciaMediaContratosPct = 100;

  if (primaryPayload) {
    try {
      const primaryCycle = getCycleByKey(primaryPayload.cycleKey);
      const catalog = buildEffectiveCatalog(primaryPayload.qqpOverrides || {});
      const computedAll = (primaryPayload.lancamentos || []).map(computeBdLancamento);
      const dfRes = computeDfTable(
        primaryCycle,
        catalog,
        computedAll,
        primaryPayload.dfParams
      );
      const valeComp = computeValeComparison(
        catalog,
        computedAll,
        primaryPayload.bdVale || [],
        dfRes.rows
      );
      const memRes = computeMemoriaCalculo(
        catalog,
        dfRes.rows,
        valeComp.valeAderenciaMap,
        primaryPayload.qqpOverrides || {},
        primaryPayload.dfParams,
        primaryPayload.itensComplementares || []
      );
      dfRows = dfRes.rows;
      memoriaRows = memRes.rows;
      valorEsperadoContratos = memRes.totalEsperadoFrota;
      valorFechamentoContratos = memRes.totalFechamentoFrota;
      aderenciaMediaContratosPct = Number(
        ((memRes.aderenciaMediaConsideradaRatio || 0) * 100).toFixed(2)
      );
    } catch {
      // mantém vazio se sem dados
    }
  }

  return {
    cycleKeys,
    primaryCycleKey: endCycle,
    lancamentos,
    bdVale,
    dfRows,
    memoriaRows,
    valorEsperadoContratos,
    valorFechamentoContratos,
    aderenciaMediaContratosPct,
  };
}

export function normalizePersonName(name: string | null | undefined): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function personNamesMatch(a: string, b: string): boolean {
  const na = normalizePersonName(a);
  const nb = normalizePersonName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  // Se um deles for apenas matrícula numérica, não podemos afirmar divergência textual sem tabela de matrícula
  if (/^\d+$/.test(na) || /^\d+$/.test(nb)) return false;
  const ta = na.split(' ').filter((t) => t.length > 1 && !['DA', 'DE', 'DO', 'DOS', 'DAS'].includes(t));
  const tb = nb.split(' ').filter((t) => t.length > 1 && !['DA', 'DE', 'DO', 'DOS', 'DAS'].includes(t));
  if (ta.length === 0 || tb.length === 0) return false;
  // Primeiro + último nome coincidem
  if (ta[0] === tb[0] && ta[ta.length - 1] === tb[tb.length - 1]) return true;
  // Todos os tokens do menor estão contidos no maior (ex: "JOAO SILVA" vs "JOAO CARLOS SILVA")
  const [shorter, longer] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (shorter.length >= 2 && shorter.every((t) => longer.includes(t))) return true;
  // Caso um seja apenas 1 primeiro nome curto (ex: "CARLOS" no CCO vs "CARLOS EDUARDO SILVA")
  if (shorter.length === 1 && shorter[0].length >= 4 && longer[0] === shorter[0]) return true;
  return false;
}

export type StatusConferenciaOperador =
  | 'CONFORME'
  | 'DIVERGENCIA'
  | 'TROCA_REGISTRADA'
  | 'SEM_OPERADOR';

export interface EquipamentoFalhaDetalhe {
  id: string;
  equipamentoId: number;
  placa: string;
  teTag: string;
  tipoFamiliaCCO: string;
  modelo: string;
  origem: 'CCO_CORRETIVA' | 'CCO_ATRASO' | 'STATUS_DIARIO';
  data: string; // YYYY-MM-DD
  turno: string;
  setor: string;
  horaInicio: string;
  horaFim: string;
  emAberto: boolean;
  duracaoMin: number;
  duracaoHoras: number;
  servicoDefeito: string;
  tipoManutencao: string;
  localTipo: string; // BASE | AREA | OFICINA_EXTERNA
  localDetalhe: string;
  operadorResponsavel: string;
  ordemServico: string;
  solucaoAcao: string;
}

export interface EquipamentoReliabilityRow {
  equipamento: EquipamentoPorto;
  // Pilar 1: Operação CCO (Paradas & Falhas por Placa)
  turnosOperadosCCO: number;
  hasCcoData: boolean;
  horasProgramadas: number; // CCO horas programadas
  horasParadaCorretiva: number; // CCO horas parada corretiva
  horasParadaPreventiva: number;
  horasDisponiveis: number; // CCO horas disponíveis
  dfPct: number; // DF principal (CCO se houver, senão Medição, senão 100)
  dfPctCCO: number | null;
  qtdFalhas: number;
  falhasDetalhadas: EquipamentoFalhaDetalhe[];
  mttrHoras: number; // Tempo Médio Para Reparo (h) - CCO
  mtbfHoras: number; // Tempo Médio Entre Falhas (h) - CCO
  paradaAbertaAgora: boolean;
  horasParadoAtual: number;
  ultimoOperadorCCO: string;
  operadoresCCO: string[];
  linhasAtendidasCCO: string[];
  linhaTitularContrato: string;
  // Pilar 2: Medição Porto (Demanda & Atendimento por Placa)
  hasMedicaoData: boolean;
  linhasAtendimentoMedicao: number;
  diasAtendidosMedicao: number;
  horasDemandaMedicao: number;
  horasExecutadasMedicao: number;
  horasPerdaMedicao: number;
  horasManutMedicao: number;
  horasDesviosMedicao: number;
  horimetroRealizadoMedicao: number;
  dfAtendimentoMedicaoPct: number | null;
  qqpContratos: string[];
  operadoresMedicao: string[];
  // Comparativo CCO x Medição
  diffDfCcoVsMedicao: number | null;
  // Conferência de Operadores (Atualização Diária x CCO x Medição)
  operadorStatusDiario: string;
  trocasOperadorNoPeriodo: number;
  statusConferenciaOperador: StatusConferenciaOperador;
  detalheConferenciaOperador: string;
  alertaFalhaOperacional: boolean;
  logsNoPeriodo: number;
}

export interface ReliabilityGroupSummary {
  chave: string;
  qtdEquipamentos: number;
  disponiveisAgora: number;
  indisponiveisAgora: number;
  // CCO
  turnosCCO: number;
  horasProgramadas: number;
  horasCorretiva: number;
  horasDisponiveis: number;
  qtdFalhas: number;
  dfPct: number;
  dfCcoPct: number | null;
  mttrHoras: number;
  mtbfHoras: number;
  // Medição
  linhasMedicao: number;
  horasDemandaMedicao: number;
  horasExecutadasMedicao: number;
  horasPerdaMedicao: number;
  dfMedicaoPct: number | null;
}

export interface OperadorAnaliseRow {
  operadorNome: string;
  placasStatusDiario: string[];
  placasCCO: string[];
  placasMedicao: string[];
  todasPlacas: string[];
  turnosCCO: number;
  horasProgCCO: number;
  horasParadaCCO: number;
  qtdFalhasCCO: number;
  dfPctCCO: number | null;
  linhasMedicao: number;
  horasDemandaMedicao: number;
  horasPerdaMedicao: number;
  dfPctMedicao: number | null;
  divergenciasDetectadas: number;
  falhasDetalhadas: EquipamentoFalhaDetalhe[];
}

export interface ContratoQqpAnaliseRow {
  tipoQqp: string;
  grupo: string;
  frente: string;
  turno: string;
  placasAlocadas: string[];
  linhasMedicao: number;
  horasMetaContrato: number;
  horasTrabalhadasMedicao: number;
  dfContratoMedicaoPct: number;
  aderenciaValePct: number | null;
  valorEsperado: number;
  valorFechamento: number;
  descontoVariacao: number;
  turnosCCO: number;
  falhasCCO: number;
  horasParadaCCO: number;
  dfCcoPct: number | null;
}

export interface FleetReliabilityDashboard {
  rows: EquipamentoReliabilityRow[];
  allFalhas: EquipamentoFalhaDetalhe[];
  byTipo: ReliabilityGroupSummary[];
  byTurno: ReliabilityGroupSummary[];
  bySetor: ReliabilityGroupSummary[];
  byOperador: OperadorAnaliseRow[];
  byContratoQqp: ContratoQqpAnaliseRow[];
  kpis: {
    totalAtivos: number;
    disponiveisAgora: number;
    emManutencaoAgora: number;
    disponibilidadeInstantaneaPct: number;
    // CCO
    dfMediaFrotaPct: number;
    dfMediaCcoPct: number | null;
    totalTurnosCCO: number;
    mttrMedioHoras: number;
    mtbfMedioHoras: number;
    totalFalhasPeriodo: number;
    totalHorasCorretivaPeriodo: number;
    // Medição & Contratos
    dfMediaMedicaoPct: number | null;
    totalLinhasMedicao: number;
    totalHorasDemandaMedicao: number;
    totalHorasExecutadasMedicao: number;
    totalHorasPerdaMedicao: number;
    valorEsperadoContratos: number;
    valorFechamentoContratos: number;
    aderenciaMediaContratosPct: number;
    // Operadores & Governança
    equipamentosComOperador: number;
    divergenciasOperadorCount: number;
    trocasOperadorPeriodo: number;
    alertasFalhaOperacionalCount: number;
    atualizacoesHoje: number;
    comPrevisaoLiberacao: number;
  };
}

function diffDaysInclusive(startIso: string, endIso: string): number {
  const s = new Date(`${startIso}T00:00:00Z`).getTime();
  const e = new Date(`${endIso}T00:00:00Z`).getTime();
  if (isNaN(s) || isNaN(e) || e < s) return 1;
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

function computeHoursSince(dateIso?: string, timeHHMM?: string): number {
  if (!dateIso) return 0;
  const hhmm = timeHHMM && /^\d{2}:\d{2}/.test(timeHHMM) ? timeHHMM.slice(0, 5) : '07:00';
  const dt = new Date(`${dateIso}T${hhmm}:00`);
  if (isNaN(dt.getTime())) return 0;
  const diffMs = Date.now() - dt.getTime();
  return diffMs > 0 ? Number((diffMs / 3600000).toFixed(2)) : 0;
}

export function computeFleetReliability(
  equipamentos: EquipamentoPorto[],
  statusLogs: EquipamentoStatusLog[],
  ccoRegistros: RegistroOperacional[],
  startIso: string,
  endIso: string,
  medicaoData?: MedicaoPortoPeriodData | null
): FleetReliabilityDashboard {
  const todayIso = new Date().toISOString().slice(0, 10);

  // Indexa registros do CCO apenas pela placa EFETIVA que realizou o atendimento (evita duplicar turno em titular + reserva)
  // e também indexa diretamente por TAG Contratual (QQP) para vincular 100% cada Linha de Atendimento (ex: CAMINHÃO BASCULANTE 6M³ - MFE_01)
  const ccoByPlate = new Map<string, RegistroOperacional[]>();
  const ccoByQqp = new Map<string, RegistroOperacional[]>();

  for (const reg of ccoRegistros) {
    if (reg.statusCodigo === 'CANCELADA') continue;
    const resTrim = String(reg.placaReserva || '').trim().toUpperCase();
    const usaRes =
      (Boolean(reg.houveTrocaEquipamento) || Boolean(resTrim)) &&
      !['', 'NULL', 'A DEFINIR', 'S/PLACA'].includes(resTrim);
    const effectivePlate = usaRes ? resTrim : reg.placaPrincipal;
    const effKey = normalizePlateKey(effectivePlate);
    if (effKey && !['ADEFINIR', 'SPLACA'].includes(effKey)) {
      const arr = ccoByPlate.get(effKey) || [];
      arr.push(reg);
      ccoByPlate.set(effKey, arr);
    }

    const resolvedLine = resolveLinhaAtendimentoForRecord(reg);
    if (resolvedLine.tagContrato) {
      const qKey = resolvedLine.tagContrato.trim().toUpperCase();
      const qList = ccoByQqp.get(qKey) || [];
      qList.push(reg);
      ccoByQqp.set(qKey, qList);
    }
  }

  const titularLineByPlate = new Map<string, string>();
  for (const spec of CONTRACTUAL_SERVICE_LINES) {
    const tk = normalizePlateKey(spec.placaTitular);
    if (tk && !titularLineByPlate.has(tk)) {
      titularLineByPlate.set(tk, spec.linhaNome);
    }
  }

  // Indexa lançamentos da Medição Porto por placa/tag normalizada
  const medicaoLancamentos = medicaoData?.lancamentos || [];
  const medicaoByPlate = new Map<string, BdLancamentoComputed[]>();
  const medicaoByQqp = new Map<string, BdLancamentoComputed[]>();
  for (const l of medicaoLancamentos) {
    const pk = normalizePlateKey(l.placaTag);
    if (pk) {
      const arr = medicaoByPlate.get(pk) || [];
      arr.push(l);
      medicaoByPlate.set(pk, arr);
    }
    if (l.tipoQqp) {
      const qk = l.tipoQqp.trim().toUpperCase();
      const qArr = medicaoByQqp.get(qk) || [];
      qArr.push(l);
      medicaoByQqp.set(qk, qArr);
    }
  }

  // Indexa logs de status dentro do período por equipamentoId
  const logsInPeriod = statusLogs.filter(
    (l) => l.dataAtualizacao >= startIso && l.dataAtualizacao <= endIso
  );
  const logsByEqId = new Map<number, EquipamentoStatusLog[]>();
  for (const l of logsInPeriod) {
    const arr = logsByEqId.get(l.equipamentoId) || [];
    arr.push(l);
    logsByEqId.set(l.equipamentoId, arr);
  }

  const rows: EquipamentoReliabilityRow[] = equipamentos.map((eq) => {
    const pKey = normalizePlateKey(eq.placa);
    const tKey = normalizePlateKey(eq.teTag);
    const tagKey = normalizePlateKey(eq.tag);

    // Match CCO (Placa ou TE+TAG)
    const ccoList =
      ccoByPlate.get(pKey) ||
      (tKey && tKey !== pKey ? ccoByPlate.get(tKey) : undefined) ||
      [];

    // Match Medição Porto (Placa, TE+TAG ou TAG)
    const medSeenIds = new Set<string>();
    const medList: BdLancamentoComputed[] = [];
    for (const key of [pKey, tKey, tagKey]) {
      if (!key) continue;
      for (const item of medicaoByPlate.get(key) || []) {
        if (!medSeenIds.has(item.id)) {
          medSeenIds.add(item.id);
          medList.push(item);
        }
      }
    }

    const eqLogs = logsByEqId.get(eq.id) || [];

    // ── PILAR 1: OPERAÇÃO CCO (PARADAS & FALHAS RELACIONADAS À PLACA) ─────────
    let ccoProg = 0;
    let ccoCorr = 0;
    let ccoFalhas = 0;
    let ultimoOperadorCCO = '';
    let ccoParadaAberta = false;
    const operadoresCCOMap = new Map<string, string>();
    const linhasAtendidasSet = new Set<string>();
    const falhasDetalhadas: EquipamentoFalhaDetalhe[] = [];

    for (const r of ccoList) {
      const rl = resolveLinhaAtendimentoForRecord(r);
      if (rl.linhaNome) linhasAtendidasSet.add(rl.linhaNome);
      ccoProg += Number(r.horasProgramadas) || 10.5;
      const hc = Number(r.horasCorretiva) || 0;
      ccoCorr += hc;
      const rCorretivas = Array.isArray(r.corretivas) ? r.corretivas : [];
      if (rCorretivas.length > 0) {
        rCorretivas.forEach((c, cIdx) => {
          const dMin = Number(c.duracaoMin) || 0;
          falhasDetalhadas.push({
            id: `cco-${r.id}-${c.paradaId || cIdx}`,
            equipamentoId: eq.id,
            placa: eq.placa,
            teTag: eq.teTag,
            tipoFamiliaCCO: eq.tipoFamiliaCCO,
            modelo: eq.modelo,
            origem: 'CCO_CORRETIVA',
            data: r.data,
            turno: r.letra ? `Letra ${r.letra}` : eq.turnoHabitual || '12h',
            setor: r.setor || eq.setor || 'MFE',
            horaInicio: c.inicio || '—',
            horaFim: c.emAberto ? 'EM ABERTO' : c.fim || '—',
            emAberto: Boolean(c.emAberto),
            duracaoMin: dMin,
            duracaoHoras: Number((dMin / 60).toFixed(2)),
            servicoDefeito: c.servico || c.motivo || 'Manutenção Corretiva',
            tipoManutencao: c.tipoManutencao || c.tipoParada || 'CORRETIVA',
            localTipo: c.localTipo || '',
            localDetalhe: c.localParada || r.frenteServico || '',
            operadorResponsavel: r.operador || r.responsavel || '',
            ordemServico: r.ordemServico || '',
            solucaoAcao: c.solucao || '',
          });
        });
        ccoFalhas += rCorretivas.length;
      } else if (hc > 0) {
        falhasDetalhadas.push({
          id: `cco-atr-${r.id}`,
          equipamentoId: eq.id,
          placa: eq.placa,
          teTag: eq.teTag,
          tipoFamiliaCCO: eq.tipoFamiliaCCO,
          modelo: eq.modelo,
          origem: 'CCO_ATRASO',
          data: r.data,
          turno: r.letra ? `Letra ${r.letra}` : eq.turnoHabitual || '12h',
          setor: r.setor || eq.setor || 'MFE',
          horaInicio: r.horarioProgramadoApresentacao || '07:00',
          horaFim: r.horarioApresentacao || '—',
          emAberto: false,
          duracaoMin: Math.round(hc * 60),
          duracaoHoras: Number(hc.toFixed(2)),
          servicoDefeito:
            r.motivoAtrasoApresentacao ||
            (r.statusApresentacao === 'NAO_APRESENTOU'
              ? 'Não Apresentou na Frente'
              : 'Atraso / Indisponibilidade no Início do Turno'),
          tipoManutencao:
            r.statusApresentacao === 'NAO_APRESENTOU' ? 'INDISPONÍVEL' : 'ATRASO INÍCIO',
          localTipo: 'AREA',
          localDetalhe: r.frenteServico || '',
          operadorResponsavel: r.operador || r.responsavel || '',
          ordemServico: r.ordemServico || '',
          solucaoAcao: r.justificativaApresentacao || r.observacoesBrutas || '',
        });
        ccoFalhas += 1;
      }
      if (r.temParadaAberta) ccoParadaAberta = true;
      const opRaw = String(r.operador || '').trim();
      if (opRaw && opRaw !== '-' && opRaw.toUpperCase() !== 'A DEFINIR') {
        ultimoOperadorCCO = opRaw;
        const norm = normalizePersonName(opRaw);
        if (norm && !operadoresCCOMap.has(norm)) {
          operadoresCCOMap.set(norm, opRaw);
        }
      }
    }

    falhasDetalhadas.sort(
      (a, b) =>
        (b.data || '').localeCompare(a.data || '') ||
        (b.horaInicio || '').localeCompare(a.horaInicio || '')
    );

    const hasCcoData = ccoList.length > 0;
    const horasProgramadas = Number(ccoProg.toFixed(2));
    const horasParadaCorretiva = Number(ccoCorr.toFixed(2));
    const horasDisponiveis = Number(
      Math.max(0, horasProgramadas - horasParadaCorretiva).toFixed(2)
    );
    const dfPctCCO: number | null =
      horasProgramadas > 0
        ? Number(((horasDisponiveis / horasProgramadas) * 100).toFixed(2))
        : null;
    const qtdFalhas = ccoFalhas;
    const mttrHoras =
      qtdFalhas > 0 ? Number((horasParadaCorretiva / qtdFalhas).toFixed(2)) : 0;
    const mtbfHoras =
      qtdFalhas > 0
        ? Number((horasDisponiveis / qtdFalhas).toFixed(2))
        : Number(horasDisponiveis.toFixed(2));

    // ── PILAR 2: MEDIÇÃO PORTO (DEMANDA DE ATENDIMENTO RELACIONADA À PLACA) ──
    const hasMedicaoData = medList.length > 0;
    const medDates = new Set<string>();
    const qqpSet = new Set<string>();
    const operadoresMedMap = new Map<string, string>();
    let medDemandaMin = 0;
    let medExecMin = 0;
    let medManutMin = 0;
    let medDesviosMin = 0;
    let medHorimetro = 0;

    for (const m of medList) {
      if (m.data) medDates.add(m.data);
      if (m.tipoQqp) qqpSet.add(m.tipoQqp);
      // Demanda total do turno = totalHorasMin + manutencaoMin (pois subtotalMin já abate AA)
      const demandaLinhaMin = m.totalHorasMin + m.manutencaoMin;
      medDemandaMin += demandaLinhaMin;
      medExecMin += m.horasExecutadasMin;
      medManutMin += m.manutencaoMin;
      medDesviosMin += m.desviosMin;
      medHorimetro += Number(m.horimetroRealizado) || 0;

      const opMedRaw = String(m.operadorNome || m.matricula || '').trim();
      if (opMedRaw && opMedRaw !== '-') {
        const norm = normalizePersonName(opMedRaw);
        if (norm && !operadoresMedMap.has(norm)) {
          operadoresMedMap.set(norm, opMedRaw);
        }
      }
    }

    const horasDemandaMedicao = Number((medDemandaMin / 60).toFixed(2));
    const horasExecutadasMedicao = Number((medExecMin / 60).toFixed(2));
    const horasManutMedicao = Number((medManutMin / 60).toFixed(2));
    const horasDesviosMedicao = Number((medDesviosMin / 60).toFixed(2));
    const horasPerdaMedicao = Number(((medManutMin + medDesviosMin) / 60).toFixed(2));
    const dfAtendimentoMedicaoPct: number | null =
      medDemandaMin > 0
        ? Number(
            (Math.max(0, Math.min(1, medExecMin / medDemandaMin)) * 100).toFixed(2)
          )
        : null;

    const dfPct =
      dfPctCCO !== null
        ? dfPctCCO
        : dfAtendimentoMedicaoPct !== null
        ? dfAtendimentoMedicaoPct
        : 100;

    const diffDfCcoVsMedicao =
      dfPctCCO !== null && dfAtendimentoMedicaoPct !== null
        ? Number((dfAtendimentoMedicaoPct - dfPctCCO).toFixed(2))
        : null;

    // ── CONFERÊNCIA DE OPERADORES (STATUS DIÁRIO × CCO × MEDIÇÃO) ────────────
    const operadorStatusDiario = String(eq.operadorAtualNome || '').trim();
    const operadoresCCO = Array.from(operadoresCCOMap.values());
    const operadoresMedicao = Array.from(operadoresMedMap.values());

    const trocasOperadorNoPeriodo = eqLogs.filter(
      (l) =>
        l.operadorNovoNome &&
        l.operadorAnteriorNome &&
        !personNamesMatch(l.operadorNovoNome, l.operadorAnteriorNome)
    ).length;

    // Compara fontes ativas (ignorando apenas matrículas puramente numéricas quando comparadas com nome completo)
    const namedMedOps = operadoresMedicao.filter((o) => !/^\d+$/.test(normalizePersonName(o)));

    let statusConferenciaOperador: StatusConferenciaOperador = 'SEM_OPERADOR';
    const divergenciasMsgs: string[] = [];

    const hasAnyOp =
      Boolean(operadorStatusDiario) || operadoresCCO.length > 0 || operadoresMedicao.length > 0;

    if (hasAnyOp) {
      // 1) Status Diário vs CCO
      if (operadorStatusDiario && operadoresCCO.length > 0) {
        const anyMatch = operadoresCCO.some((o) => personNamesMatch(operadorStatusDiario, o));
        if (!anyMatch) {
          divergenciasMsgs.push(
            `Status (${operadorStatusDiario}) ≠ CCO (${operadoresCCO.join(', ')})`
          );
        }
      }
      // 2) Status Diário vs Medição (quando Medição tem nome)
      if (operadorStatusDiario && namedMedOps.length > 0) {
        const anyMatch = namedMedOps.some((o) => personNamesMatch(operadorStatusDiario, o));
        if (!anyMatch) {
          divergenciasMsgs.push(
            `Status (${operadorStatusDiario}) ≠ Medição (${namedMedOps.join(', ')})`
          );
        }
      }
      // 3) CCO vs Medição (quando ambos têm nome)
      if (operadoresCCO.length > 0 && namedMedOps.length > 0) {
        const anyOverlap = operadoresCCO.some((oc) =>
          namedMedOps.some((om) => personNamesMatch(oc, om))
        );
        if (!anyOverlap) {
          divergenciasMsgs.push(
            `CCO (${operadoresCCO.join(', ')}) ≠ Medição (${namedMedOps.join(', ')})`
          );
        }
      }

      if (divergenciasMsgs.length > 0) {
        statusConferenciaOperador = 'DIVERGENCIA';
      } else if (trocasOperadorNoPeriodo > 0) {
        statusConferenciaOperador = 'TROCA_REGISTRADA';
      } else {
        statusConferenciaOperador = 'CONFORME';
      }
    }

    const detalheConferenciaOperador =
      divergenciasMsgs.length > 0
        ? divergenciasMsgs.join(' • ')
        : statusConferenciaOperador === 'TROCA_REGISTRADA'
        ? `${trocasOperadorNoPeriodo} troca(s) de colaborador registrada(s) no período`
        : statusConferenciaOperador === 'CONFORME'
        ? 'Nomes alinhados entre as fontes registradas'
        : 'Sem colaborador vinculado nas fontes do período';

    const alertaFalhaOperacional =
      (statusConferenciaOperador === 'DIVERGENCIA' || trocasOperadorNoPeriodo > 0) &&
      (qtdFalhas > 0 || horasPerdaMedicao > 0);

    const metaAtual = STATUS_OPERACIONAL_META[eq.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;
    const paradaAbertaAgora = metaAtual.isIndisponivel || ccoParadaAberta;
    const horasParadoAtual = metaAtual.isIndisponivel
      ? computeHoursSince(eq.ultimaAtualizacaoData, eq.ultimaAtualizacaoHora)
      : 0;

    return {
      equipamento: eq,
      turnosOperadosCCO: ccoList.length,
      hasCcoData,
      horasProgramadas,
      horasParadaCorretiva,
      horasParadaPreventiva: 0,
      horasDisponiveis,
      dfPct,
      dfPctCCO,
      qtdFalhas,
      falhasDetalhadas,
      mttrHoras,
      mtbfHoras,
      paradaAbertaAgora,
      horasParadoAtual,
      ultimoOperadorCCO,
      operadoresCCO,
      linhasAtendidasCCO: Array.from(linhasAtendidasSet),
      linhaTitularContrato:
        titularLineByPlate.get(pKey) || (tKey ? titularLineByPlate.get(tKey) : '') || '',
      hasMedicaoData,
      linhasAtendimentoMedicao: medList.length,
      diasAtendidosMedicao: medDates.size,
      horasDemandaMedicao,
      horasExecutadasMedicao,
      horasPerdaMedicao,
      horasManutMedicao,
      horasDesviosMedicao,
      horimetroRealizadoMedicao: Number(medHorimetro.toFixed(2)),
      dfAtendimentoMedicaoPct,
      qqpContratos: Array.from(qqpSet),
      operadoresMedicao,
      diffDfCcoVsMedicao,
      operadorStatusDiario,
      trocasOperadorNoPeriodo,
      statusConferenciaOperador,
      detalheConferenciaOperador,
      alertaFalhaOperacional,
      logsNoPeriodo: eqLogs.length,
    };
  });

  // ── AGRUPAMENTOS POR TIPO, TURNO E SETOR (CCO + MEDIÇÃO LADO A LADO) ──────
  const aggregateBy = (
    keyExtractor: (r: EquipamentoReliabilityRow) => string
  ): ReliabilityGroupSummary[] => {
    const map = new Map<string, EquipamentoReliabilityRow[]>();
    for (const r of rows) {
      if (r.equipamento.situacao === 'Inativo' || r.equipamento.statusAtual === 'INATIVO') continue;
      const k = keyExtractor(r) || 'Outro';
      const arr = map.get(k) || [];
      arr.push(r);
      map.set(k, arr);
    }

    return Array.from(map.entries())
      .map(([chave, list]) => {
        const turnosCCO = list.reduce((s, x) => s + x.turnosOperadosCCO, 0);
        const hp = list.reduce((s, x) => s + x.horasProgramadas, 0);
        const hc = list.reduce((s, x) => s + x.horasParadaCorretiva, 0);
        const hd = list.reduce((s, x) => s + x.horasDisponiveis, 0);
        const nf = list.reduce((s, x) => s + x.qtdFalhas, 0);

        const linhasMedicao = list.reduce((s, x) => s + x.linhasAtendimentoMedicao, 0);
        const hDemMed = list.reduce((s, x) => s + x.horasDemandaMedicao, 0);
        const hExecMed = list.reduce((s, x) => s + x.horasExecutadasMedicao, 0);
        const hPerdaMed = list.reduce((s, x) => s + x.horasPerdaMedicao, 0);

        const dfCcoPct = hp > 0 ? Number(((hd / hp) * 100).toFixed(2)) : null;
        const dfMedicaoPct =
          hDemMed > 0 ? Number(((hExecMed / hDemMed) * 100).toFixed(2)) : null;

        const dispAgora = list.filter(
          (x) => STATUS_OPERACIONAL_META[x.equipamento.statusAtual]?.isDisponivel
        ).length;
        const indispAgora = list.filter(
          (x) => STATUS_OPERACIONAL_META[x.equipamento.statusAtual]?.isIndisponivel
        ).length;

        return {
          chave,
          qtdEquipamentos: list.length,
          disponiveisAgora: dispAgora,
          indisponiveisAgora: indispAgora,
          turnosCCO,
          horasProgramadas: Number(hp.toFixed(1)),
          horasCorretiva: Number(hc.toFixed(1)),
          horasDisponiveis: Number(hd.toFixed(1)),
          qtdFalhas: nf,
          dfPct: dfCcoPct !== null ? dfCcoPct : dfMedicaoPct !== null ? dfMedicaoPct : 100,
          dfCcoPct,
          mttrHoras: nf > 0 ? Number((hc / nf).toFixed(2)) : 0,
          mtbfHoras: nf > 0 ? Number((hd / nf).toFixed(1)) : Number(hd.toFixed(1)),
          linhasMedicao,
          horasDemandaMedicao: Number(hDemMed.toFixed(1)),
          horasExecutadasMedicao: Number(hExecMed.toFixed(1)),
          horasPerdaMedicao: Number(hPerdaMed.toFixed(1)),
          dfMedicaoPct,
        };
      })
      .sort((a, b) => a.dfPct - b.dfPct || b.qtdEquipamentos - a.qtdEquipamentos);
  };

  // ── ANÁLISE POR OPERADOR (FALHAS OPERACIONAIS & CONFERÊNCIA DE NOMES) ─────
  const opAcc = new Map<
    string,
    {
      displayName: string;
      placasStatus: Set<string>;
      placasCCO: Set<string>;
      placasMed: Set<string>;
      turnosCCO: number;
      hpCCO: number;
      hcCCO: number;
      falhasCCO: number;
      linhasMed: number;
      hDemMed: number;
      hExecMed: number;
      hPerdaMed: number;
      divergencias: number;
      falhasDetalhadas: EquipamentoFalhaDetalhe[];
    }
  >();

  const getOrCreateOp = (rawName: string) => {
    const norm = normalizePersonName(rawName);
    if (!norm) return null;
    let cur = opAcc.get(norm);
    if (!cur) {
      cur = {
        displayName: rawName.trim().toUpperCase(),
        placasStatus: new Set(),
        placasCCO: new Set(),
        placasMed: new Set(),
        turnosCCO: 0,
        hpCCO: 0,
        hcCCO: 0,
        falhasCCO: 0,
        linhasMed: 0,
        hDemMed: 0,
        hExecMed: 0,
        hPerdaMed: 0,
        divergencias: 0,
        falhasDetalhadas: [],
      };
      opAcc.set(norm, cur);
    }
    return cur;
  };

  // 1) Status Diário -> operador alocado na placa
  for (const row of rows) {
    if (row.operadorStatusDiario) {
      const acc = getOrCreateOp(row.operadorStatusDiario);
      if (acc) {
        acc.placasStatus.add(row.equipamento.placa);
        if (row.statusConferenciaOperador === 'DIVERGENCIA') acc.divergencias += 1;
      }
    }
  }

  // 2) CCO registros -> operador no turno + falhas daquele turno
  const allFalhasFlat = rows.flatMap((r) => r.falhasDetalhadas);
  for (const reg of ccoRegistros) {
    const opRaw = String(reg.operador || '').trim();
    if (!opRaw || opRaw === '-' || opRaw.toUpperCase() === 'A DEFINIR') continue;
    const acc = getOrCreateOp(opRaw);
    if (!acc) continue;
    if (reg.placaPrincipal) acc.placasCCO.add(reg.placaPrincipal.trim().toUpperCase());
    acc.turnosCCO += 1;
    acc.hpCCO += Number(reg.horasProgramadas) || 10.5;
    acc.hcCCO += Number(reg.horasCorretiva) || 0;
    const rCorr = Array.isArray(reg.corretivas) ? reg.corretivas : [];
    acc.falhasCCO += rCorr.length > 0 ? rCorr.length : Number(reg.horasCorretiva) > 0 ? 1 : 0;
  }

  // Associa falhas detalhadas ao operador responsável
  for (const f of allFalhasFlat) {
    if (!f.operadorResponsavel) continue;
    const acc = getOrCreateOp(f.operadorResponsavel);
    if (acc) acc.falhasDetalhadas.push(f);
  }

  // 3) Medição lançamentos -> operador/matrícula
  for (const l of medicaoLancamentos) {
    const opRaw = String(l.operadorNome || l.matricula || '').trim();
    if (!opRaw || opRaw === '-') continue;
    const acc = getOrCreateOp(opRaw);
    if (!acc) continue;
    if (l.placaTag) acc.placasMed.add(l.placaTag.trim().toUpperCase());
    acc.linhasMed += 1;
    acc.hDemMed += (l.totalHorasMin + l.manutencaoMin) / 60;
    acc.hExecMed += l.horasExecutadasMin / 60;
    acc.hPerdaMed += (l.manutencaoMin + l.desviosMin) / 60;
  }

  const byOperador: OperadorAnaliseRow[] = Array.from(opAcc.values())
    .map((o) => {
      const todasPlacas = Array.from(
        new Set([...o.placasStatus, ...o.placasCCO, ...o.placasMed])
      ).sort();
      const hdCCO = Math.max(0, o.hpCCO - o.hcCCO);
      return {
        operadorNome: o.displayName,
        placasStatusDiario: Array.from(o.placasStatus).sort(),
        placasCCO: Array.from(o.placasCCO).sort(),
        placasMedicao: Array.from(o.placasMed).sort(),
        todasPlacas,
        turnosCCO: o.turnosCCO,
        horasProgCCO: Number(o.hpCCO.toFixed(1)),
        horasParadaCCO: Number(o.hcCCO.toFixed(2)),
        qtdFalhasCCO: o.falhasCCO,
        dfPctCCO: o.hpCCO > 0 ? Number(((hdCCO / o.hpCCO) * 100).toFixed(2)) : null,
        linhasMedicao: o.linhasMed,
        horasDemandaMedicao: Number(o.hDemMed.toFixed(1)),
        horasPerdaMedicao: Number(o.hPerdaMed.toFixed(2)),
        dfPctMedicao:
          o.hDemMed > 0 ? Number(((o.hExecMed / o.hDemMed) * 100).toFixed(2)) : null,
        divergenciasDetectadas: o.divergencias,
        falhasDetalhadas: o.falhasDetalhadas,
      };
    })
    .sort(
      (a, b) =>
        b.qtdFalhasCCO - a.qtdFalhasCCO ||
        b.divergenciasDetectadas - a.divergenciasDetectadas ||
        b.turnosCCO + b.linhasMedicao - (a.turnosCCO + a.linhasMedicao)
    );

  // ── ANÁLISE POR CONTRATO QQP (MEDIÇÃO × CCO) ──────────────────────────────
  const rowByNormPlate = new Map<string, EquipamentoReliabilityRow>();
  for (const r of rows) {
    const pk = normalizePlateKey(r.equipamento.placa);
    if (pk) rowByNormPlate.set(pk, r);
    const tk = normalizePlateKey(r.equipamento.teTag);
    if (tk) rowByNormPlate.set(tk, r);
  }

  const byContratoQqp: ContratoQqpAnaliseRow[] = (medicaoData?.memoriaRows || []).map((m) => {
    const qk = m.tipoQqp.trim().toUpperCase();
    const lList = medicaoByQqp.get(qk) || [];
    const ccoLineRegs = ccoByQqp.get(qk) || [];
    const placasSet = new Set<string>();

    for (const l of lList) {
      const pClean = String(l.placaTag || '').trim().toUpperCase();
      if (pClean) placasSet.add(pClean);
    }

    let falhasCCO = 0;
    let hpCCO = 0;
    let hcCCO = 0;
    for (const cr of ccoLineRegs) {
      const pRes = String(cr.placaReserva || '').trim().toUpperCase();
      const pEff =
        pRes && !['NULL', 'A DEFINIR', 'S/PLACA'].includes(pRes)
          ? pRes
          : String(cr.placaPrincipal || '').trim().toUpperCase();
      if (pEff && !['A DEFINIR', 'S/PLACA'].includes(pEff)) {
        placasSet.add(pEff);
      }
      hpCCO += Number(cr.horasProgramadas) || 10.5;
      hcCCO += Number(cr.horasCorretiva) || 0;
      falhasCCO += Array.isArray(cr.corretivas) ? cr.corretivas.length : 0;
    }

    const turnosCCO = ccoLineRegs.length;
    const dfCcoPct =
      hpCCO > 0 ? Number((Math.max(0, (hpCCO - hcCCO) / hpCCO) * 100).toFixed(2)) : null;

    return {
      tipoQqp: m.tipoQqp,
      grupo: m.grupo,
      frente: m.frente,
      turno: m.turno,
      placasAlocadas: Array.from(placasSet).sort(),
      linhasMedicao: lList.length,
      horasMetaContrato: Number((m.metaHorasMin / 60).toFixed(1)),
      horasTrabalhadasMedicao: Number((m.horasTrabalhadasMin / 60).toFixed(1)),
      dfContratoMedicaoPct: Number(((m.aderenciaBusatoRatio || 0) * 100).toFixed(2)),
      aderenciaValePct:
        m.aderenciaValeRatio !== null && m.aderenciaValeRatio !== undefined
          ? Number((m.aderenciaValeRatio * 100).toFixed(2))
          : null,
      valorEsperado: m.valorEsperado,
      valorFechamento: m.valorFechamento,
      descontoVariacao: m.descontosVariacao,
      turnosCCO,
      falhasCCO,
      horasParadaCCO: Number(hcCCO.toFixed(2)),
      dfCcoPct,
    };
  });

  const ativos = rows.filter(
    (r) => r.equipamento.situacao === 'Ativo' && r.equipamento.statusAtual !== 'INATIVO'
  );
  const disponiveisAgora = ativos.filter(
    (r) => STATUS_OPERACIONAL_META[r.equipamento.statusAtual]?.isDisponivel
  ).length;
  const emManutencaoAgora = ativos.filter(
    (r) => STATUS_OPERACIONAL_META[r.equipamento.statusAtual]?.isIndisponivel
  ).length;

  const totalTurnosCCO = ativos.reduce((s, r) => s + r.turnosOperadosCCO, 0);
  const totalHp = ativos.reduce((s, r) => s + r.horasProgramadas, 0);
  const totalHc = ativos.reduce((s, r) => s + r.horasParadaCorretiva, 0);
  const totalHd = ativos.reduce((s, r) => s + r.horasDisponiveis, 0);
  const totalFalhas = ativos.reduce((s, r) => s + r.qtdFalhas, 0);
  const dfMediaCcoPct = totalHp > 0 ? Number(((totalHd / totalHp) * 100).toFixed(2)) : null;

  const totalLinhasMedicao = ativos.reduce((s, r) => s + r.linhasAtendimentoMedicao, 0);
  const totalHorasDemandaMedicao = ativos.reduce((s, r) => s + r.horasDemandaMedicao, 0);
  const totalHorasExecutadasMedicao = ativos.reduce((s, r) => s + r.horasExecutadasMedicao, 0);
  const totalHorasPerdaMedicao = ativos.reduce((s, r) => s + r.horasPerdaMedicao, 0);
  const dfMediaMedicaoPct =
    totalHorasDemandaMedicao > 0
      ? Number(((totalHorasExecutadasMedicao / totalHorasDemandaMedicao) * 100).toFixed(2))
      : null;

  const equipamentosComOperador = ativos.filter((r) => Boolean(r.operadorStatusDiario)).length;
  const divergenciasOperadorCount = ativos.filter(
    (r) => r.statusConferenciaOperador === 'DIVERGENCIA'
  ).length;
  const trocasOperadorPeriodo = ativos.reduce((s, r) => s + r.trocasOperadorNoPeriodo, 0);
  const alertasFalhaOperacionalCount = ativos.filter((r) => r.alertaFalhaOperacional).length;

  const atualizacoesHoje = statusLogs.filter((l) => l.dataAtualizacao === todayIso).length;
  const comPrevisaoLiberacao = ativos.filter(
    (r) =>
      STATUS_OPERACIONAL_META[r.equipamento.statusAtual]?.isIndisponivel &&
      Boolean(r.equipamento.previsaoDisponibilidadeData)
  ).length;

  const allFalhas = allFalhasFlat.sort(
    (a, b) =>
      (b.data || '').localeCompare(a.data || '') ||
      (b.horaInicio || '').localeCompare(a.horaInicio || '')
  );

  return {
    rows,
    allFalhas,
    byTipo: aggregateBy((r) => r.equipamento.tipoFamiliaCCO || r.equipamento.descricao || 'Outro'),
    byTurno: aggregateBy((r) => r.equipamento.ultimoTurnoAtualizacao || r.equipamento.turnoHabitual || '12h'),
    bySetor: aggregateBy((r) => r.equipamento.setor || 'MFE'),
    byOperador,
    byContratoQqp,
    kpis: {
      totalAtivos: ativos.length,
      disponiveisAgora,
      emManutencaoAgora,
      disponibilidadeInstantaneaPct:
        ativos.length > 0 ? Number(((disponiveisAgora / ativos.length) * 100).toFixed(1)) : 100,
      dfMediaFrotaPct:
        dfMediaCcoPct !== null
          ? dfMediaCcoPct
          : dfMediaMedicaoPct !== null
          ? dfMediaMedicaoPct
          : 100,
      dfMediaCcoPct,
      totalTurnosCCO,
      mttrMedioHoras: totalFalhas > 0 ? Number((totalHc / totalFalhas).toFixed(2)) : 0,
      mtbfMedioHoras:
        totalFalhas > 0 ? Number((totalHd / totalFalhas).toFixed(1)) : Number(totalHd.toFixed(1)),
      totalFalhasPeriodo: totalFalhas,
      totalHorasCorretivaPeriodo: Number(totalHc.toFixed(1)),
      dfMediaMedicaoPct,
      totalLinhasMedicao,
      totalHorasDemandaMedicao: Number(totalHorasDemandaMedicao.toFixed(1)),
      totalHorasExecutadasMedicao: Number(totalHorasExecutadasMedicao.toFixed(1)),
      totalHorasPerdaMedicao: Number(totalHorasPerdaMedicao.toFixed(1)),
      valorEsperadoContratos: medicaoData?.valorEsperadoContratos || 0,
      valorFechamentoContratos: medicaoData?.valorFechamentoContratos || 0,
      aderenciaMediaContratosPct: medicaoData?.aderenciaMediaContratosPct || 100,
      equipamentosComOperador,
      divergenciasOperadorCount,
      trocasOperadorPeriodo,
      alertasFalhaOperacionalCount,
      atualizacoesHoje,
      comPrevisaoLiberacao,
    },
  };
}

// ============================================================================
// EXPORTAÇÕES EXCEL ESTILIZADAS (FROTA PORTO & RELATÓRIO DE STATUS / DF / MTTR / MTBF)
// ============================================================================

export function exportFrotaPortoToExcel(equipamentos: EquipamentoPorto[]): void {
  const wb = XLSX.utils.book_new();
  const data = equipamentos.map((e) => ({
    Placa: e.placa,
    TAG: e.tag,
    'TE + TAG': e.teTag,
    Frota: e.frota,
    Situação: e.situacao,
    'Status Operacional': STATUS_OPERACIONAL_META[e.statusAtual]?.label || e.statusAtual,
    'Tipo de Implemento': e.tipoImplemento,
    TE: e.te,
    Modelo: e.modelo,
    Descrição: e.descricao,
    'Família CCO': e.tipoFamiliaCCO,
    Setor: e.setor,
    'Turno Habitual': e.turnoHabitual,
    'Regime (h)': e.regimeHoras,
    Capacidade: e.capacidade,
    'Peso Operacional': e.pesoOperacional,
    Fabricante: e.fabricante,
    'Nota Fiscal': e.notaFiscal,
    'Chassi ou Série': e.chassi,
    Renavam: e.renavam,
    'Ano Fab.': e.anoFab,
    'Ano Mod.': e.anoMod,
    Combustível: e.combustivel,
    'Data de Compra': e.dataCompra,
    'Garantia de Fábrica': e.garantiaFabrica,
    'Comprador(a)': e.comprador,
    'Comprado de': e.compradoDe,
    Cor: e.cor,
    Estado: e.estado,
    Observação: e.observacao,
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [{ wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 12 }, { wch: 10 }, { wch: 24 }, { wch: 24 }, { wch: 8 }, { wch: 18 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, ws, 'FROTA PORTO');
  XLSX.writeFile(wb, `Frota_Porto_Equipamentos_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportStatusReliabilityExcel(
  dashboard: FleetReliabilityDashboard,
  logs: EquipamentoStatusLog[],
  periodLabel: string
): void {
  const wb = XLSX.utils.book_new();

  const sheetStatus = dashboard.rows.map((r) => ({
    'Placa / TAG': r.equipamento.placa,
    'TE + TAG': r.equipamento.teTag,
    Família: r.equipamento.tipoFamiliaCCO,
    Modelo: r.equipamento.modelo,
    Setor: r.equipamento.setor,
    Turno: r.equipamento.ultimoTurnoAtualizacao || r.equipamento.turnoHabitual,
    'Status Atual': STATUS_OPERACIONAL_META[r.equipamento.statusAtual]?.label || r.equipamento.statusAtual,
    'Última Atualização': r.equipamento.ultimaAtualizacaoData
      ? `${r.equipamento.ultimaAtualizacaoData} ${r.equipamento.ultimaAtualizacaoHora || ''}`
      : '-',
    Responsável: r.equipamento.ultimoResponsavel || '-',
    'Grupo Resp.': r.equipamento.ultimoResponsavelGrupo || '-',
    'Previsão Disponibilidade': r.equipamento.previsaoDisponibilidadeData
      ? `${r.equipamento.previsaoDisponibilidadeData} ${r.equipamento.previsaoDisponibilidadeHora || ''}`
      : '-',
    'Horas Prog.': r.horasProgramadas,
    'Horas Parada Corretiva': r.horasParadaCorretiva,
    'Horas Disponíveis': r.horasDisponiveis,
    'DF (%)': r.dfPct,
    'Nº Falhas': r.qtdFalhas,
    'MTTR (h)': r.mttrHoras,
    'MTBF (h)': r.mtbfHoras,
    'Motivo / OS': [r.equipamento.osManutencaoAtual, r.equipamento.ultimoMotivo].filter(Boolean).join(' - '),
  }));

  const ws1 = XLSX.utils.json_to_sheet(sheetStatus);
  XLSX.utils.book_append_sheet(wb, ws1, 'Status DF MTTR MTBF');

  const sheetTipos = dashboard.byTipo.map((g) => ({
    'Tipo de Equipamento': g.chave,
    'Qtd Ativos': g.qtdEquipamentos,
    'Disponíveis Agora': g.disponiveisAgora,
    'Indisponíveis Agora': g.indisponiveisAgora,
    'Horas Prog.': g.horasProgramadas,
    'Horas Corretiva': g.horasCorretiva,
    'DF (%)': g.dfPct,
    'Nº Falhas': g.qtdFalhas,
    'MTTR (h)': g.mttrHoras,
    'MTBF (h)': g.mtbfHoras,
  }));
  const ws2 = XLSX.utils.json_to_sheet(sheetTipos);
  XLSX.utils.book_append_sheet(wb, ws2, 'Por Tipo');

  const sheetLogs = logs.map((l) => ({
    Data: l.dataAtualizacao,
    Hora: l.horaAtualizacao,
    'Placa / TAG': l.placa,
    'TE + TAG': l.teTag,
    Família: l.tipoFamiliaCCO,
    Turno: l.turno,
    'Status Anterior': STATUS_OPERACIONAL_META[l.statusAnterior]?.shortLabel || l.statusAnterior,
    'Novo Status': STATUS_OPERACIONAL_META[l.statusNovo]?.shortLabel || l.statusNovo,
    Responsável: l.responsavelNome,
    Cargo: l.responsavelCargo || '',
    Grupo: l.responsavelGrupo,
    'Previsão Liberação': l.previsaoDisponibilidadeData
      ? `${l.previsaoDisponibilidadeData} ${l.previsaoDisponibilidadeHora || ''}`
      : '',
    'Horas Indisp.': l.horasIndisponivel ?? '',
    Local: l.localManutencao || '',
    OS: l.osManutencao || '',
    Motivo: l.motivo || '',
    'Plano de Ação': l.planoAcao || '',
  }));
  const ws3 = XLSX.utils.json_to_sheet(
    sheetLogs.length > 0 ? sheetLogs : [{ Aviso: `Sem atualizações registradas (${periodLabel})` }]
  );
  XLSX.utils.book_append_sheet(wb, ws3, 'Histórico Atualizações');

  XLSX.writeFile(
    wb,
    `Gestao_Equipamentos_Status_DF_MTTR_MTBF_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}
