import { supabase } from '@/integrations/supabase/client';
import {
  loadGestaoEquipamentos,
  saveGestaoEquipamentos,
  normalizePlateKey,
  type EquipamentoPorto,
  type EquipamentoStatusLog,
  type GestaoEquipamentosPayload,
  type StatusOperacionalEquipamento,
} from '@/lib/equipamentos-service';
import {
  recalculateRecordMetrics,
  invalidateCcoMemoryCache,
  type RegistroOperacional,
} from '@/lib/busato-service';
import { writeExcelFile } from '@/lib/excel';

export type PrioridadeMecanico = 'URGENTE' | 'ALTA' | 'NORMAL' | 'BAIXA';

export type StatusOrdemMecanico =
  | 'NA_FILA'
  | 'EM_DESLOCAMENTO'
  | 'NO_EQUIPAMENTO'
  | 'CONCLUIDO'
  | 'CANCELADO';

export type DirecionamentoEquipamento =
  | 'LIBERADO_OPERACAO'
  | 'LIBERADO_RESERVA'
  | 'OPERACAO_COM_RESTRICAO'
  | 'AGUARDANDO_PECA'
  | 'RECOLHER_OFICINA'
  | 'MANUTENCAO_EXTERNA'
  | 'BLOQUEADO_SINISTRO';

export interface OrdemMecanicoCampo {
  id: string;
  codigo_os: string;
  data_referencia: string; // YYYY-MM-DD
  equipamento_id: number;
  placa: string;
  te_tag: string;
  tipo_equipamento: string;
  modelo: string;
  setor: string;
  prioridade: PrioridadeMecanico;
  sequencia: number;
  status: StatusOrdemMecanico;
  local_tipo: 'AREA' | 'BASE' | 'OFICINA_EXTERNA';
  local_detalhe: string;
  defeito_relatado: string;
  orientacao_gestor: string;
  mecanico_id: string;
  mecanico_nome: string;
  direcionado_por_nome: string;
  direcionado_em: string; // ISO
  deslocamento_inicio_em?: string | null;
  chegada_equipamento_em?: string | null;
  concluido_em?: string | null;
  diagnostico_mecanico: string;
  servico_executado: string;
  pecas_utilizadas: string;
  direcionamento_equipamento: DirecionamentoEquipamento | '';
  previsao_liberacao_data: string;
  os_manutencao: string;
  cco_registro_id?: number | null;
  cco_parada_id?: number | null;
  origem: 'CCO_PARADA_ABERTA' | 'FROTA_STATUS' | 'MANUAL' | string;
  created_at: string;
  updated_at: string;
}

export interface MecanicoCampoExternalLink {
  id: string;
  token: string;
  titulo: string;
  mecanico_nome: string;
  ativo: boolean;
  last_used_at?: string | null;
  created_at: string;
}

export const PRIORIDADE_MECANICO_META: Record<
  PrioridadeMecanico,
  {
    label: string;
    shortLabel: string;
    weight: number;
    badgeClass: string;
    dotClass: string;
  }
> = {
  URGENTE: {
    label: 'Urgente (Máquina Parada na Operação)',
    shortLabel: 'Urgente',
    weight: 0,
    badgeClass: 'bg-rose-500/15 text-rose-700 border-rose-500/35',
    dotClass: 'bg-rose-600',
  },
  ALTA: {
    label: 'Alta (Impacto no Atendimento)',
    shortLabel: 'Alta',
    weight: 1,
    badgeClass: 'bg-amber-500/15 text-amber-800 border-amber-500/35',
    dotClass: 'bg-amber-500',
  },
  NORMAL: {
    label: 'Normal (Programada / Pátio)',
    shortLabel: 'Normal',
    weight: 2,
    badgeClass: 'bg-blue-500/15 text-blue-700 border-blue-500/30',
    dotClass: 'bg-blue-500',
  },
  BAIXA: {
    label: 'Baixa (Inspeção / Apoio)',
    shortLabel: 'Baixa',
    weight: 3,
    badgeClass: 'bg-slate-500/15 text-slate-600 border-slate-500/30',
    dotClass: 'bg-slate-400',
  },
};

export const STATUS_ORDEM_MECANICO_META: Record<
  StatusOrdemMecanico,
  {
    label: string;
    shortLabel: string;
    isActive: boolean;
    badgeClass: string;
  }
> = {
  NA_FILA: {
    label: 'Na Fila (Aguardando Mecânico)',
    shortLabel: 'Na Fila',
    isActive: true,
    badgeClass: 'bg-amber-500/15 text-amber-800 border-amber-500/30',
  },
  EM_DESLOCAMENTO: {
    label: 'Em Deslocamento p/ Equipamento',
    shortLabel: 'Em Rota',
    isActive: true,
    badgeClass: 'bg-sky-500/15 text-sky-700 border-sky-500/30',
  },
  NO_EQUIPAMENTO: {
    label: 'Mecânico no Equipamento (Em Reparo)',
    shortLabel: 'No Equipamento',
    isActive: true,
    badgeClass: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/35',
  },
  CONCLUIDO: {
    label: 'Atendimento Concluído',
    shortLabel: 'Concluído',
    isActive: false,
    badgeClass: 'bg-slate-500/15 text-slate-700 border-slate-500/30',
  },
  CANCELADO: {
    label: 'Cancelado',
    shortLabel: 'Cancelado',
    isActive: false,
    badgeClass: 'bg-rose-500/10 text-rose-600 border-rose-500/20',
  },
};

export const DIRECIONAMENTO_EQUIPAMENTO_META: Record<
  DirecionamentoEquipamento,
  {
    label: string;
    shortLabel: string;
    descricao: string;
    statusFrota: StatusOperacionalEquipamento;
    localFrota: 'AREA' | 'BASE' | 'OFICINA_EXTERNA';
    encerraParadaCco: boolean;
    badgeClass: string;
  }
> = {
  LIBERADO_OPERACAO: {
    label: 'Liberado p/ Operação Imediata',
    shortLabel: 'Liberado Operação',
    descricao: 'Equipamento pronto na frente • Atualiza Frota p/ Disponível e encerra parada no CCO',
    statusFrota: 'DISPONIVEL',
    localFrota: 'AREA',
    encerraParadaCco: true,
    badgeClass: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/35',
  },
  LIBERADO_RESERVA: {
    label: 'Liberado p/ Reserva / Stand-by',
    shortLabel: 'Liberado Reserva',
    descricao: 'Reparado e disponível em stand-by • Atualiza Frota p/ Reserva',
    statusFrota: 'RESERVA',
    localFrota: 'BASE',
    encerraParadaCco: false,
    badgeClass: 'bg-cyan-500/15 text-cyan-700 border-cyan-500/35',
  },
  OPERACAO_COM_RESTRICAO: {
    label: 'Liberado c/ Restrição (Agendar Oficina)',
    shortLabel: 'Liberado c/ Restrição',
    descricao: 'Volta a rodar agora e encerra parada CCO, mantendo observação p/ intervenção programada',
    statusFrota: 'DISPONIVEL',
    localFrota: 'AREA',
    encerraParadaCco: true,
    badgeClass: 'bg-teal-500/15 text-teal-700 border-teal-500/35',
  },
  RECOLHER_OFICINA: {
    label: 'Recolher p/ Oficina / Base',
    shortLabel: 'Recolher p/ Oficina',
    descricao: 'Não reparável em campo • Atualiza Frota p/ Corretiva na Base e sinaliza CCO',
    statusFrota: 'MANUTENCAO_CORRETIVA',
    localFrota: 'BASE',
    encerraParadaCco: false,
    badgeClass: 'bg-rose-500/15 text-rose-700 border-rose-500/35',
  },
  AGUARDANDO_PECA: {
    label: 'Parado — Aguardando Peça',
    shortLabel: 'Aguardando Peça',
    descricao: 'Diagnóstico concluído, pendente peça/componente • Atualiza Frota p/ Aguard. Peça',
    statusFrota: 'AGUARDANDO_PECA',
    localFrota: 'BASE',
    encerraParadaCco: false,
    badgeClass: 'bg-amber-500/15 text-amber-800 border-amber-500/35',
  },
  MANUTENCAO_EXTERNA: {
    label: 'Encaminhar p/ Oficina Externa',
    shortLabel: 'Oficina Externa',
    descricao: 'Reparo especializado externo • Atualiza Frota p/ Corretiva (Oficina Externa)',
    statusFrota: 'MANUTENCAO_CORRETIVA',
    localFrota: 'OFICINA_EXTERNA',
    encerraParadaCco: false,
    badgeClass: 'bg-purple-500/15 text-purple-700 border-purple-500/35',
  },
  BLOQUEADO_SINISTRO: {
    label: 'Manter Bloqueado / SSMA / Sinistro',
    shortLabel: 'Bloqueado / SSMA',
    descricao: 'Equipamento interditado p/ segurança ou perícia • Atualiza Frota p/ Bloqueado',
    statusFrota: 'SINISTRO_BLOQUEADO',
    localFrota: 'BASE',
    encerraParadaCco: false,
    badgeClass: 'bg-slate-700/15 text-slate-800 border-slate-600/35',
  },
};

export const FALLBACK_MECANICO_DOC_ID = 'mecanico_campo_v1';
const LS_MECANICO_ORDENS_CACHE_KEY = 'busato_mecanico_campo_ordens_cache_v1';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
    16,
    20
  )}-${hex.slice(20)}`;
}

export function ensureValidUuid(id?: string | null): string {
  if (id && UUID_REGEX.test(id.trim())) return id.trim();
  return generateUuidV4();
}

export function toDbOrdemRow(o: OrdemMecanicoCampo): OrdemMecanicoCampo {
  const nowIso = new Date().toISOString();
  return {
    id: ensureValidUuid(o.id),
    codigo_os: String(o.codigo_os || 'MC-1001'),
    data_referencia: String(o.data_referencia || getTodayIsoSp()),
    equipamento_id: Number(o.equipamento_id) || 0,
    placa: String(o.placa || ''),
    te_tag: String(o.te_tag || ''),
    tipo_equipamento: String(o.tipo_equipamento || ''),
    modelo: String(o.modelo || ''),
    setor: String(o.setor || 'MFE'),
    prioridade: (o.prioridade || 'NORMAL') as PrioridadeMecanico,
    sequencia: Math.max(1, Number(o.sequencia) || 1),
    status: (o.status || 'NA_FILA') as StatusOrdemMecanico,
    local_tipo: (o.local_tipo || 'AREA') as 'AREA' | 'BASE' | 'OFICINA_EXTERNA',
    local_detalhe: String(o.local_detalhe || ''),
    defeito_relatado: String(o.defeito_relatado || ''),
    orientacao_gestor: String(o.orientacao_gestor || ''),
    mecanico_id: String(o.mecanico_id || ''),
    mecanico_nome: String(o.mecanico_nome || ''),
    direcionado_por_nome: String(o.direcionado_por_nome || ''),
    direcionado_em: o.direcionado_em || nowIso,
    deslocamento_inicio_em: o.deslocamento_inicio_em || null,
    chegada_equipamento_em: o.chegada_equipamento_em || null,
    concluido_em: o.concluido_em || null,
    diagnostico_mecanico: String(o.diagnostico_mecanico || ''),
    servico_executado: String(o.servico_executado || ''),
    pecas_utilizadas: String(o.pecas_utilizadas || ''),
    direcionamento_equipamento: (o.direcionamento_equipamento || '') as
      | DirecionamentoEquipamento
      | '',
    previsao_liberacao_data: String(o.previsao_liberacao_data || ''),
    os_manutencao: String(o.os_manutencao || ''),
    cco_registro_id: o.cco_registro_id != null ? Number(o.cco_registro_id) : null,
    cco_parada_id: o.cco_parada_id != null ? Number(o.cco_parada_id) : null,
    origem: String(o.origem || 'FROTA'),
    created_at: o.created_at || nowIso,
    updated_at: o.updated_at || nowIso,
  };
}

export function getTodayIsoSp(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback
  }
  return new Date().toISOString().slice(0, 10);
}

export function getNowHoraSp(): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
}

export function formatIsoDateTimeShortBr(iso?: string | null): string {
  if (!iso) return '—';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '—';
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return '—';
  }
}

export function formatMinutesHuman(min: number | null | undefined): string {
  if (min === null || min === undefined || Number.isNaN(min) || min < 0) return '—';
  const rounded = Math.round(min);
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h}h ${m}min` : `${h}h`;
}

export function diffMinutesIso(startIso?: string | null, endIso?: string | null): number | null {
  if (!startIso) return null;
  const t1 = new Date(startIso).getTime();
  const t2 = endIso ? new Date(endIso).getTime() : Date.now();
  if (Number.isNaN(t1) || Number.isNaN(t2)) return null;
  return Math.max(0, Math.round((t2 - t1) / 60000));
}

export function sortOrdensFilaAtiva(list: OrdemMecanicoCampo[]): OrdemMecanicoCampo[] {
  const statusWeight = (s: StatusOrdemMecanico) => {
    if (s === 'NO_EQUIPAMENTO') return 0;
    if (s === 'EM_DESLOCAMENTO') return 1;
    if (s === 'NA_FILA') return 2;
    if (s === 'CONCLUIDO') return 3;
    return 4;
  };

  return [...list].sort((a, b) => {
    const sw = statusWeight(a.status) - statusWeight(b.status);
    if (sw !== 0) return sw;
    if ((a.sequencia || 999) !== (b.sequencia || 999)) {
      return (a.sequencia || 999) - (b.sequencia || 999);
    }
    const pw =
      (PRIORIDADE_MECANICO_META[a.prioridade]?.weight ?? 2) -
      (PRIORIDADE_MECANICO_META[b.prioridade]?.weight ?? 2);
    if (pw !== 0) return pw;
    return String(a.direcionado_em || '').localeCompare(String(b.direcionado_em || ''));
  });
}

// ============================================================================
// Armazenamento Resiliente: Tabela `mecanico_campo_ordens` + Fallback Nuvem
// ============================================================================

interface FallbackMecanicoDoc {
  ordens: OrdemMecanicoCampo[];
  links: MecanicoCampoExternalLink[];
  updatedAt: string;
}

async function readFallbackDoc(): Promise<FallbackMecanicoDoc> {
  try {
    const { data } = await db
      .from('busato_cadastros')
      .select('payload')
      .eq('id', FALLBACK_MECANICO_DOC_ID)
      .maybeSingle();
    const p = data?.payload as Partial<FallbackMecanicoDoc> | undefined;
    return {
      ordens: Array.isArray(p?.ordens) ? p.ordens : [],
      links: Array.isArray(p?.links) ? p.links : [],
      updatedAt: p?.updatedAt || new Date().toISOString(),
    };
  } catch {
    return { ordens: [], links: [], updatedAt: new Date().toISOString() };
  }
}

async function writeFallbackDoc(
  updater: (prev: FallbackMecanicoDoc) => FallbackMecanicoDoc
): Promise<FallbackMecanicoDoc> {
  const current = await readFallbackDoc();
  const next = {
    ...updater(current),
    updatedAt: new Date().toISOString(),
  };
  await db.from('busato_cadastros').upsert({
    id: FALLBACK_MECANICO_DOC_ID,
    payload: next,
    updated_at: next.updatedAt,
  });
  return next;
}

function readLocalOrdensCache(): OrdemMecanicoCampo[] {
  try {
    const raw = localStorage.getItem(LS_MECANICO_ORDENS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OrdemMecanicoCampo[]) : [];
  } catch {
    return [];
  }
}

function writeLocalOrdensCache(ordens: OrdemMecanicoCampo[]): void {
  try {
    localStorage.setItem(LS_MECANICO_ORDENS_CACHE_KEY, JSON.stringify(ordens.slice(0, 300)));
  } catch {
    // ignore
  }
}

function mergeOrdensLists(
  primary: OrdemMecanicoCampo[],
  secondary: OrdemMecanicoCampo[]
): OrdemMecanicoCampo[] {
  const byKey = new Map<string, OrdemMecanicoCampo>();
  for (const item of [...secondary, ...primary]) {
    if (!item) continue;
    const norm = toDbOrdemRow(item);
    const k = norm.codigo_os || norm.id;
    const prev = byKey.get(k);
    if (!prev || String(norm.updated_at) >= String(prev.updated_at)) {
      byKey.set(k, norm);
    }
  }
  return Array.from(byKey.values()).sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
}

export async function ensureFallbackOrdensSyncedToTable(): Promise<void> {
  try {
    const fb = await readFallbackDoc();
    const local = readLocalOrdensCache();
    const candidates = mergeOrdensLists(fb.ordens, local);
    if (candidates.length === 0) return;

    const { data: existingRows, error: selErr } = await db
      .from('mecanico_campo_ordens')
      .select('id, codigo_os');
    if (selErr || !Array.isArray(existingRows)) return;

    const existingIds = new Set(existingRows.map((r: { id: string }) => r.id));
    const existingCodes = new Set(
      existingRows.map((r: { codigo_os: string }) => String(r.codigo_os || '').toUpperCase())
    );

    const missing = candidates
      .filter(
        (o) =>
          !existingIds.has(o.id) &&
          !existingCodes.has(String(o.codigo_os || '').toUpperCase())
      )
      .map(toDbOrdemRow);

    if (missing.length > 0) {
      const { error: upErr } = await db.from('mecanico_campo_ordens').upsert(missing);
      if (!upErr && fb.ordens.length > 0) {
        await writeFallbackDoc((prev) => ({ ...prev, ordens: [] }));
      }
    }
  } catch {
    // ignore if unauthenticated or table not created yet
  }
}

export async function loadOrdensMecanicoCampo(): Promise<{
  ordens: OrdemMecanicoCampo[];
  usingFallback: boolean;
}> {
  const fb = await readFallbackDoc();
  const local = readLocalOrdensCache();
  const fallbackMerged = mergeOrdensLists(fb.ordens, local);

  const { data, error } = await db
    .from('mecanico_campo_ordens')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);

  if (!error && Array.isArray(data)) {
    let rows = (data as OrdemMecanicoCampo[]).map(toDbOrdemRow);

    if (fallbackMerged.length > 0) {
      const existingIds = new Set(rows.map((r) => r.id));
      const existingCodes = new Set(rows.map((r) => String(r.codigo_os || '').toUpperCase()));
      const toMigrate = fallbackMerged
        .filter(
          (o) =>
            !existingIds.has(o.id) &&
            !existingCodes.has(String(o.codigo_os || '').toUpperCase())
        )
        .map(toDbOrdemRow);

      if (toMigrate.length > 0) {
        const { error: migErr } = await db.from('mecanico_campo_ordens').upsert(toMigrate);
        rows = mergeOrdensLists([...toMigrate, ...rows], []);
        if (!migErr && fb.ordens.length > 0) {
          await writeFallbackDoc((prev) => ({ ...prev, ordens: [] })).catch(() => {});
        }
      }
    }

    writeLocalOrdensCache(rows);
    return { ordens: rows, usingFallback: false };
  }

  writeLocalOrdensCache(fallbackMerged);
  return { ordens: fallbackMerged, usingFallback: true };
}

export function generateNextCodigoOs(existing: OrdemMecanicoCampo[]): string {
  let maxNum = 1000;
  for (const o of existing) {
    const m = /^MC-(\d+)$/i.exec(String(o.codigo_os || '').trim());
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `MC-${maxNum + 1}`;
}

export async function saveOrdemMecanicoCampo(
  ordem: OrdemMecanicoCampo,
  _usingFallback?: boolean
): Promise<OrdemMecanicoCampo> {
  const stamped = toDbOrdemRow({
    ...ordem,
    updated_at: new Date().toISOString(),
  });

  // Atualiza cache local imediatamente
  const localCurrent = readLocalOrdensCache();
  const nextLocal = localCurrent.some((o) => o.id === stamped.id || o.codigo_os === stamped.codigo_os)
    ? localCurrent.map((o) =>
        o.id === stamped.id || o.codigo_os === stamped.codigo_os ? stamped : o
      )
    : [stamped, ...localCurrent];
  writeLocalOrdensCache(nextLocal);

  // Sempre tenta gravar primeiro na tabela oficial `mecanico_campo_ordens` (mesmo que antes estivesse em fallback)
  const { data, error } = await db
    .from('mecanico_campo_ordens')
    .upsert(stamped)
    .select('*')
    .single();

  if (!error && data) {
    return toDbOrdemRow(data as OrdemMecanicoCampo);
  }

  // Espelha também no documento fallback em busato_cadastros para resiliência total
  await writeFallbackDoc((prev) => {
    const exists = prev.ordens.some(
      (o) => o.id === stamped.id || o.codigo_os === stamped.codigo_os
    );
    const nextOrdens = exists
      ? prev.ordens.map((o) =>
          o.id === stamped.id || o.codigo_os === stamped.codigo_os ? stamped : o
        )
      : [stamped, ...prev.ordens];
    return { ...prev, ordens: nextOrdens };
  });

  return stamped;
}

export async function saveBatchSequenciaOrdens(
  updates: Array<{ id: string; sequencia: number; prioridade?: PrioridadeMecanico }>,
  _usingFallback?: boolean
): Promise<void> {
  const nowIso = new Date().toISOString();
  const mapUpd = new Map(updates.map((u) => [u.id, u]));

  const localCurrent = readLocalOrdensCache();
  if (localCurrent.length > 0) {
    writeLocalOrdensCache(
      localCurrent.map((o) => {
        const u = mapUpd.get(o.id);
        if (!u) return o;
        return {
          ...o,
          sequencia: u.sequencia,
          ...(u.prioridade ? { prioridade: u.prioridade } : {}),
          updated_at: nowIso,
        };
      })
    );
  }

  const results = await Promise.all(
    updates.map((u) =>
      db
        .from('mecanico_campo_ordens')
        .update({
          sequencia: u.sequencia,
          ...(u.prioridade ? { prioridade: u.prioridade } : {}),
          updated_at: nowIso,
        })
        .eq('id', u.id)
    )
  );
  if (results.every((r) => !r.error)) return;

  await writeFallbackDoc((prev) => ({
    ...prev,
    ordens: prev.ordens.map((o) => {
      const u = mapUpd.get(o.id);
      if (!u) return o;
      return {
        ...o,
        sequencia: u.sequencia,
        ...(u.prioridade ? { prioridade: u.prioridade } : {}),
        updated_at: nowIso,
      };
    }),
  }));
}

export async function deleteOrdemMecanicoCampo(
  id: string,
  _usingFallback?: boolean
): Promise<void> {
  writeLocalOrdensCache(readLocalOrdensCache().filter((o) => o.id !== id));
  await db.from('mecanico_campo_ordens').delete().eq('id', id);
  await writeFallbackDoc((prev) => ({
    ...prev,
    ordens: prev.ordens.filter((o) => o.id !== id),
  })).catch(() => {});
}

// ============================================================================
// Integração Automática Bidirecional: Mecânico de Campo <-> Frota & Controles CCO
// ============================================================================

export async function syncDespachoComFrota(params: {
  ordem: OrdemMecanicoCampo;
  marcarEmCorretiva?: boolean;
  currentPayload?: GestaoEquipamentosPayload | null;
}): Promise<GestaoEquipamentosPayload> {
  const basePayload = params.currentPayload || (await loadGestaoEquipamentos());
  const nowIso = new Date().toISOString();
  const today = getTodayIsoSp();
  const hora = getNowHoraSp();
  let newLog: EquipamentoStatusLog | null = null;

  const nextEquips: EquipamentoPorto[] = basePayload.equipamentos.map((eq) => {
    if (eq.id !== params.ordem.equipamento_id) return eq;

    const shouldSetCorretiva =
      params.marcarEmCorretiva &&
      (eq.statusAtual === 'DISPONIVEL' || eq.statusAtual === 'RESERVA');
    const nextStatus: StatusOperacionalEquipamento = shouldSetCorretiva
      ? 'MANUTENCAO_CORRETIVA'
      : eq.statusAtual;

    const acaoMsg = `👨‍🔧 Direcionado p/ Mecânico ${params.ordem.mecanico_nome || 'de Campo'} (${
      params.ordem.sequencia
    }º da fila • ${PRIORIDADE_MECANICO_META[params.ordem.prioridade].shortLabel})`;

    if (shouldSetCorretiva) {
      newLog = {
        id: `st-desp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        equipamentoId: eq.id,
        placa: eq.placa,
        teTag: eq.teTag,
        tipoFamiliaCCO: eq.tipoFamiliaCCO,
        statusAnterior: eq.statusAtual,
        statusNovo: nextStatus,
        operadorAnteriorNome: eq.operadorAtualNome || undefined,
        operadorNovoId: eq.operadorAtualId || undefined,
        operadorNovoNome: eq.operadorAtualNome || undefined,
        operadorNovoCargo: eq.operadorAtualCargo || undefined,
        dataAtualizacao: today,
        horaAtualizacao: hora,
        turno: eq.turnoHabitual || '12h',
        setor: eq.setor || 'MFE',
        responsavelNome: params.ordem.direcionado_por_nome || 'Gestão de Frotas',
        responsavelCargo: `Despacho Mecânico (${params.ordem.codigo_os})`,
        responsavelGrupo: 'Liderança',
        localManutencao: params.ordem.local_tipo,
        osManutencao: params.ordem.os_manutencao || params.ordem.codigo_os,
        motivo: params.ordem.defeito_relatado,
        planoAcao: acaoMsg,
        createdAt: nowIso,
      };
    }

    return {
      ...eq,
      statusAtual: nextStatus,
      localAtual: params.ordem.local_tipo || eq.localAtual || 'AREA',
      osManutencaoAtual: params.ordem.os_manutencao || eq.osManutencaoAtual || params.ordem.codigo_os,
      ultimoMotivo: params.ordem.defeito_relatado || eq.ultimoMotivo || '',
      ultimoPlanoAcao: acaoMsg,
      ultimaAtualizacaoData: shouldSetCorretiva ? today : eq.ultimaAtualizacaoData,
      ultimaAtualizacaoHora: shouldSetCorretiva ? hora : eq.ultimaAtualizacaoHora,
      ultimoResponsavel: shouldSetCorretiva
        ? params.ordem.direcionado_por_nome || eq.ultimoResponsavel
        : eq.ultimoResponsavel,
      updatedAt: nowIso,
    };
  });

  const nextPayload: GestaoEquipamentosPayload = {
    ...basePayload,
    equipamentos: nextEquips,
    statusLogs: newLog ? [newLog, ...(basePayload.statusLogs || [])] : basePayload.statusLogs,
    updatedAt: nowIso,
  };

  await saveGestaoEquipamentos(nextPayload, Boolean(newLog));
  return nextPayload;
}

export async function syncChegadaMecanicoComFrota(params: {
  ordem: OrdemMecanicoCampo;
  currentPayload?: GestaoEquipamentosPayload | null;
}): Promise<GestaoEquipamentosPayload> {
  const basePayload = params.currentPayload || (await loadGestaoEquipamentos());
  const nowIso = new Date().toISOString();
  const hora = getNowHoraSp();

  const nextEquips = basePayload.equipamentos.map((eq) => {
    if (eq.id !== params.ordem.equipamento_id) return eq;
    return {
      ...eq,
      ultimoPlanoAcao: `🔧 Mecânico ${params.ordem.mecanico_nome || 'de Campo'} NO EQUIPAMENTO desde ${hora}${
        params.ordem.local_detalhe ? ` (${params.ordem.local_detalhe})` : ''
      }`,
      updatedAt: nowIso,
    };
  });

  const nextPayload: GestaoEquipamentosPayload = {
    ...basePayload,
    equipamentos: nextEquips,
    updatedAt: nowIso,
  };
  await saveGestaoEquipamentos(nextPayload, false);
  return nextPayload;
}

export async function syncConclusaoMecanicoComFrotaECco(params: {
  ordem: OrdemMecanicoCampo;
  currentPayload?: GestaoEquipamentosPayload | null;
}): Promise<{ nextPayload: GestaoEquipamentosPayload; ccoAtualizado: boolean }> {
  const { ordem } = params;
  const dirKey = (ordem.direcionamento_equipamento || 'LIBERADO_OPERACAO') as DirecionamentoEquipamento;
  const dirMeta =
    DIRECIONAMENTO_EQUIPAMENTO_META[dirKey] || DIRECIONAMENTO_EQUIPAMENTO_META.LIBERADO_OPERACAO;

  const basePayload = params.currentPayload || (await loadGestaoEquipamentos());
  const nowIso = new Date().toISOString();
  const today = getTodayIsoSp();
  const hora = getNowHoraSp();
  const isDisp = dirMeta.statusFrota === 'DISPONIVEL' || dirMeta.statusFrota === 'RESERVA';
  const durMin = diffMinutesIso(ordem.chegada_equipamento_em, ordem.concluido_em || nowIso) || 0;
  const durHoras = Number((durMin / 60).toFixed(2));
  const mecNome = ordem.mecanico_nome || 'Mecânico de Campo';

  let logCreated: EquipamentoStatusLog | null = null;

  const nextEquips = basePayload.equipamentos.map((eq) => {
    if (eq.id !== ordem.equipamento_id) return eq;

    const resumoConserto = `[${dirMeta.shortLabel}] ${ordem.servico_executado}${
      ordem.pecas_utilizadas ? ` | Peças: ${ordem.pecas_utilizadas}` : ''
    }`;

    logCreated = {
      id: `st-mec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      equipamentoId: eq.id,
      placa: eq.placa,
      teTag: eq.teTag,
      tipoFamiliaCCO: eq.tipoFamiliaCCO,
      statusAnterior: eq.statusAtual,
      statusNovo: dirMeta.statusFrota,
      operadorAnteriorNome: eq.operadorAtualNome || undefined,
      operadorNovoId: eq.operadorAtualId || undefined,
      operadorNovoNome: eq.operadorAtualNome || undefined,
      operadorNovoCargo: eq.operadorAtualCargo || undefined,
      dataAtualizacao: today,
      horaAtualizacao: hora,
      turno: eq.turnoHabitual || '12h',
      setor: eq.setor || 'MFE',
      responsavelNome: mecNome,
      responsavelCargo: `Mecânico de Campo (${ordem.codigo_os})`,
      responsavelGrupo: 'Encarregado',
      previsaoDisponibilidadeData: isDisp ? undefined : ordem.previsao_liberacao_data || undefined,
      liberacaoData: isDisp ? today : undefined,
      liberacaoHora: isDisp ? hora : undefined,
      horasIndisponivel: durHoras,
      localManutencao: dirMeta.localFrota,
      osManutencao: ordem.os_manutencao || ordem.codigo_os,
      motivo: ordem.diagnostico_mecanico || ordem.defeito_relatado || undefined,
      planoAcao: ordem.servico_executado,
      observacao: `${dirMeta.label}${
        ordem.pecas_utilizadas ? ` • Peças: ${ordem.pecas_utilizadas}` : ''
      }`,
      createdAt: nowIso,
    };

    return {
      ...eq,
      statusAtual: dirMeta.statusFrota,
      situacao: 'Ativo' as const,
      ultimaAtualizacaoData: today,
      ultimaAtualizacaoHora: hora,
      ultimoResponsavel: mecNome,
      ultimoResponsavelCargo: 'Mecânico de Campo',
      ultimoResponsavelGrupo: 'Encarregado' as const,
      previsaoDisponibilidadeData: isDisp ? '' : ordem.previsao_liberacao_data,
      disponivelDesdeData: isDisp ? today : eq.disponivelDesdeData,
      disponivelDesdeHora: isDisp ? hora : eq.disponivelDesdeHora,
      localAtual: dirMeta.localFrota,
      osManutencaoAtual: isDisp ? '' : ordem.os_manutencao || ordem.codigo_os,
      ultimoMotivo:
        dirKey === 'LIBERADO_OPERACAO' || dirKey === 'LIBERADO_RESERVA'
          ? ''
          : ordem.diagnostico_mecanico || ordem.defeito_relatado,
      ultimoPlanoAcao: resumoConserto,
      updatedAt: nowIso,
    };
  });

  const nextPayload: GestaoEquipamentosPayload = {
    ...basePayload,
    equipamentos: nextEquips,
    statusLogs: logCreated
      ? [logCreated, ...(basePayload.statusLogs || [])]
      : basePayload.statusLogs,
    updatedAt: nowIso,
  };

  await saveGestaoEquipamentos(nextPayload, true);

  // Sincroniza também com os Controles do CCO (busato_registros):
  // Se houver parada aberta para a placa no dia, encerra ou atualiza diagnóstico!
  let ccoAtualizado = false;
  try {
    const normTarget = normalizePlateKey(ordem.placa || ordem.te_tag);
    const { data: ccoRows } = await db
      .from('busato_registros')
      .select('id, data, payload')
      .eq('data', ordem.data_referencia);

    if (Array.isArray(ccoRows) && ccoRows.length > 0) {
      const targetRow = ccoRows.find(
        (row: { id: number; payload?: RegistroOperacional }) => {
          if (!row?.payload) return false;
          if (ordem.cco_registro_id && Number(row.id) === Number(ordem.cco_registro_id)) {
            return (row.payload.corretivas || []).some((c) => c.emAberto);
          }
          const activePlate =
            row.payload.houveTrocaEquipamento && row.payload.placaReserva
              ? row.payload.placaReserva
              : row.payload.placaPrincipal;
          return (
            normTarget !== '' &&
            normalizePlateKey(activePlate) === normTarget &&
            (row.payload.corretivas || []).some((c) => c.emAberto)
          );
        }
      );

      if (targetRow?.payload) {
        const rec = targetRow.payload as RegistroOperacional;
        const updatedCorretivas = (rec.corretivas || []).map((c) => {
          if (!c.emAberto) return c;
          if (ordem.cco_parada_id && Number(c.paradaId) !== Number(ordem.cco_parada_id)) {
            return c;
          }
          if (dirMeta.encerraParadaCco) {
            return {
              ...c,
              fim: hora,
              emAberto: false,
              solucao: `[Mecânico ${mecNome}] ${ordem.servico_executado}`,
            };
          }
          return {
            ...c,
            localTipo:
              dirKey === 'RECOLHER_OFICINA' ? ('BASE' as const) : c.localTipo || ('AREA' as const),
            localParada:
              dirKey === 'RECOLHER_OFICINA'
                ? 'BASE / OFICINA'
                : c.localParada || 'ÁREA OPERACIONAL',
            solucao: `[${dirMeta.shortLabel} — Mec. ${mecNome} às ${hora}] ${ordem.servico_executado}`,
          };
        });

        const recalc = recalculateRecordMetrics({
          ...rec,
          corretivas: updatedCorretivas,
          statusCodigo: dirMeta.encerraParadaCco
            ? rec.statusApresentacao === 'ATRASADO'
              ? 'ATRASO_PORTARIA'
              : 'OPERANDO'
            : rec.statusCodigo,
        });

        await db.from('busato_registros').upsert({
          id: recalc.id,
          data: recalc.data,
          payload: recalc,
          updated_at: nowIso,
        });
        invalidateCcoMemoryCache();
        ccoAtualizado = true;
      }
    }
  } catch (err) {
    console.warn('[MecanicoCampo] Não foi possível sincronizar parada do CCO:', err);
  }

  return { nextPayload, ccoAtualizado };
}

export async function exportMecanicoCampoExcel(ordens: OrdemMecanicoCampo[]): Promise<void> {
  const rows = ordens.map((o) => {
    const tEspera = diffMinutesIso(o.direcionado_em, o.chegada_equipamento_em);
    const tReparo = diffMinutesIso(o.chegada_equipamento_em, o.concluido_em);
    const dirLabel = o.direcionamento_equipamento
      ? DIRECIONAMENTO_EQUIPAMENTO_META[o.direcionamento_equipamento]?.label ||
        o.direcionamento_equipamento
      : '—';

    return {
      'Nº Chamado': o.codigo_os,
      Data: o.data_referencia,
      'Seq.': `${o.sequencia}º`,
      Prioridade: PRIORIDADE_MECANICO_META[o.prioridade]?.shortLabel || o.prioridade,
      Status: STATUS_ORDEM_MECANICO_META[o.status]?.shortLabel || o.status,
      Placa: o.placa,
      'TE+TAG': o.te_tag,
      'Tipo Equipamento': o.tipo_equipamento,
      Setor: o.setor,
      'Local / Frente': `${o.local_tipo}${o.local_detalhe ? ` - ${o.local_detalhe}` : ''}`,
      'Defeito Relatado': o.defeito_relatado,
      'Quem Direcionou': o.direcionado_por_nome || '—',
      'Mecânico de Campo': o.mecanico_nome || '—',
      'Direcionado em': formatIsoDateTimeShortBr(o.direcionado_em),
      'Chegada no Equipamento': formatIsoDateTimeShortBr(o.chegada_equipamento_em),
      'Tempo até Chegada': formatMinutesHuman(tEspera),
      'Concluído em': formatIsoDateTimeShortBr(o.concluido_em),
      'Tempo de Reparo': formatMinutesHuman(tReparo),
      'Diagnóstico Mecânico': o.diagnostico_mecanico || '—',
      'O que Consertou (Serviço)': o.servico_executado || '—',
      'Peças Utilizadas': o.pecas_utilizadas || '—',
      'Direcionamento Equipamento': dirLabel,
      'Previsão Liberação': o.previsao_liberacao_data || '—',
      'O.S. Oficina': o.os_manutencao || '—',
    };
  });

  await writeExcelFile(
    rows,
    'Mecanico_Campo',
    `Controle_Mecanico_Campo_Frota_${getTodayIsoSp()}.xlsx`
  );
}
