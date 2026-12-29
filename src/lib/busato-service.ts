import { supabase } from "@/integrations/supabase/client";
import { FROTA_PORTO_SEED } from "./frota-porto-seed";
import {
  buildAndDownloadStyledExecutiveExcel,
  buildAndDownloadStyledBoletimExcel,
  buildAndDownloadExecutivePdf,
} from "./cco-reports";
import {
  getCurrentPortoCycle,
  getCycleByKey,
  getCycleKeyForDate,
  loadCycleData,
  buildEffectiveCatalog,
  type MedicaoCycle,
} from "./medicao-porto-service";

export interface CorretivaItem {
  paradaId: number;
  tipoParada: string;
  inicio: string;
  fim: string;
  duracaoMin: number;
  motivo: string;
  servico?: string;
  tipoManutencao?: string;
  localTipo?: "BASE" | "AREA";
  localParada: string;
  localRetorno: string;
  solucao: string;
  emAberto: boolean;
}

export interface DesvioItem {
  destino: string;
  solicitante: string;
  horario: string;
  descricao: string;
}

export interface AlmocoItem {
  inicio: string;
  fim: string;
  duracaoMin: number;
  retornoRegistrado: boolean;
}

export interface RegistroOperacional {
  id: number;
  data: string;
  setor: string;
  tipoEquipamento: string;
  subcategoria?: string;
  equipamentoNome: string;
  equipamentoBruto?: string;
  regimeHoras: number;
  ordemServico: string;
  responsavel: string;
  frenteServico: string;
  atividade: string;
  operador: string;
  placaPrincipal: string;
  placaReserva: string | null;
  houveTrocaEquipamento: boolean;
  statusEmoji: string;
  statusCodigo: string;
  statusLabel: string;
  horarioProgramadoApresentacao: string;
  horarioApresentacao: string;
  statusApresentacao: "NO_HORARIO" | "AGUARDANDO" | "ATRASADO" | "NAO_APRESENTOU" | string;
  atrasoMinutos: number;
  motivoAtrasoApresentacao: string;
  justificativaApresentacao: string;
  observacoesBrutas: string;
  observacaoExtra?: string;
  corretivas: CorretivaItem[];
  qtdFalhas: number;
  temParadaAberta: boolean;
  almoco: AlmocoItem | null;
  desvios: DesvioItem[];
  horasProgramadas: number;
  horasCorretiva: number;
  horasDisponiveis: number;
  minutosCorretiva: number;
  disponibilidadeFisica: number;
  origem?: string;
  letra?: string;
  area?: string;
  confirmacaoCampo?: {
    confirmado?: boolean;
    confirmadoEm?: string;
    horarioCurto?: string;
    confirmadoPor?: string;
    linkTitulo?: string;
  };
  trocaDiariaRegistrada?: boolean;
}

export const TURNOS_LETRA_PORTO = [
  { key: "DIA_A", periodoTurno: "DIA" as const, letra: "A" as const, label: "Letra A — Dia" },
  { key: "DIA_B", periodoTurno: "DIA" as const, letra: "B" as const, label: "Letra B — Dia" },
  { key: "NOITE_A", periodoTurno: "NOITE" as const, letra: "A" as const, label: "Letra A — Noite" },
  { key: "NOITE_B", periodoTurno: "NOITE" as const, letra: "B" as const, label: "Letra B — Noite" },
] as const;

export interface FidelizacaoDemandaItem {
  id: number;
  linhaTag: string; // TAG contratual completa (ex: BUSATO_CAMINHÃO PIPA ASPERSÃO - MFE - TERCEIROS_01)
  linhaNome: string; // Nome curto (ex: CAMINHÃO PIPA ASPERSÃO - MFE_01)
  setor?: string;
  periodoTurno: "AMBOS" | "DIA" | "NOITE";
  letra: "TODAS" | "A" | "B";
  operador: string;
  placa: string;
  placaReserva?: string;
  priorizarNaImportacao?: boolean; // default true: preenche/substitui padrão do Excel na importação; trocas diárias continuam protegidas
  observacao?: string;
  status: "ATIVO" | "INATIVO";
}

export interface CadastrosData {
  operadores: any[];
  equipamentos: any[];
  locais: any[];
  servicos: any[];
  justificativas: any[];
  fidelizacao?: FidelizacaoDemandaItem[];
}

export interface MetaOptions {
  dataMin: string;
  dataMax: string;
  datas: string[];
  tipos: string[];
  placas: string[];
  frentes: string[];
  setores: string[];
  operadores: string[];
  servicos: string[];
  justificativas: string[];
}

export interface ProgramacaoItem {
  id: number;
  sheetName: string;
  data: string;
  diaSemana: string;
  letra: string;
  secao: "EVENTUAL" | "HABITUAL_MFE" | "HABITUAL_TPM" | "HABITUAL_NOITE" | string;
  periodoTurno: "DIA" | "NOITE" | string;
  setor: string;
  tipoEquipamentoBruto: string;
  tipoEquipamento: string;
  placa: string;
  placaReserva: string | null;
  placaBruta: string;
  regime: string;
  regimeHoras: number;
  horarioVale: string;
  horarioInicio: string;
  horarioFim?: string;
  centroCusto: string;
  local: string;
  sublocal?: string;
  local1?: string;
  local2?: string;
  tagProgramacao: string;
  descricaoAtividade?: string;
  responsavelVale?: string;
  telefoneVale?: string;
  dono?: string;
  operador: string;
  os: string;
  os1?: string;
  os2?: string;
}

function timeToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function recalculateRecordMetrics(rec: any): RegistroOperacional {
  // Base contratual padrão Vale = 10h30min (10.5h) líquidas por turno (07:00 às 17:30 / 19:00 às 05:30)
  const rawHorasProg = Number(rec.horasProgramadas);
  const horasProgramadas =
    !rawHorasProg || rawHorasProg === 12 ? 10.5 : rawHorasProg;
  const minutosProgramados = Math.round(horasProgramadas * 60);

  const horarioProgramadoApresentacao = String(rec.horarioProgramadoApresentacao || "07:00").padStart(5, "0");
  const horarioApresentacao = rec.horarioApresentacao ? String(rec.horarioApresentacao).padStart(5, "0") : "07:00";

  const minProgApres = timeToMinutes(horarioProgramadoApresentacao) ?? 7 * 60;
  const minRealApres = timeToMinutes(horarioApresentacao);

  let atrasoMinutos = 0;
  if (minRealApres !== null) {
    // Suporta turno noturno (19:00) com apresentação após a meia-noite (00:00..05:30)
    const isNightShift = minProgApres >= 18 * 60;
    const effectiveRealApres =
      isNightShift && minRealApres < 6 * 60 ? minRealApres + 24 * 60 : minRealApres;

    if (effectiveRealApres > minProgApres) {
      if (
        rec.origem === "PLANILHA_HISTORICA" &&
        horarioApresentacao === "08:00" &&
        !rec.motivoAtrasoApresentacao &&
        rec.statusCodigo !== "ATRASO_PORTARIA"
      ) {
        atrasoMinutos = 0;
      } else {
        atrasoMinutos = effectiveRealApres - minProgApres;
      }
    }
  }

  let statusApresentacao = rec.statusApresentacao || "";
  let motivoAtrasoApresentacao = rec.motivoAtrasoApresentacao || "";
  let justificativaApresentacao = rec.justificativaApresentacao || "";

  const uObs = (rec.observacoesBrutas || "").toUpperCase();
  if (!statusApresentacao) {
    if (
      rec.statusCodigo === "CANCELADA" ||
      uObs.includes("NÃO APRESENTOU") ||
      uObs.includes("NAO APRESENTOU") ||
      uObs.includes("FALTA DE OPERADOR") ||
      uObs.includes("SEM OPERADOR")
    ) {
      statusApresentacao = "NAO_APRESENTOU";
      if (!motivoAtrasoApresentacao) {
        motivoAtrasoApresentacao = uObs.includes("OPERADOR")
          ? "Falta / Ausência de Operador"
          : "Não Apresentação na Frente";
      }
    } else if (
      atrasoMinutos > 10 ||
      rec.statusCodigo === "ATRASO_PORTARIA" ||
      uObs.includes("PORTARIA") ||
      uObs.includes("ATRASO")
    ) {
      statusApresentacao = "ATRASADO";
      if (!motivoAtrasoApresentacao) {
        if (uObs.includes("PORTARIA") || rec.statusCodigo === "ATRASO_PORTARIA")
          motivoAtrasoApresentacao = "Retenção / Bloqueio na Portaria";
        else if (uObs.includes("CORRETIVA"))
          motivoAtrasoApresentacao = "Manutenção Corretiva no Início do Turno";
        else if (uObs.includes("ROF") || uObs.includes("TREINAMENTO"))
          motivoAtrasoApresentacao = "Treinamento / ROF";
        else motivoAtrasoApresentacao = "Atraso na Apresentação à Frente";
      }
    } else {
      statusApresentacao = "NO_HORARIO";
    }
  } else {
    if (statusApresentacao === "NO_HORARIO" && atrasoMinutos > 10) {
      statusApresentacao = "ATRASADO";
    } else if (statusApresentacao === "NO_HORARIO") {
      atrasoMinutos = 0;
    }
  }

  const corretivas: CorretivaItem[] = Array.isArray(rec.corretivas)
    ? rec.corretivas.map((c: any, idx: number) => {
        const ini = String(c.inicio || "07:00").padStart(5, "0");
        let emAberto = Boolean(c.emAberto);
        let fim = String(c.fim || "").trim().toUpperCase();

        if (!fim || fim === "XX:XX" || fim === "EM ABERTO") {
          emAberto = true;
          fim = "EM ABERTO";
        } else if (/^\d{1,2}:\d{2}$/.test(fim)) {
          fim = fim.padStart(5, "0");
        }

        let duracaoMin = Number(c.duracaoMin) || 0;
        const m1 = timeToMinutes(ini);
        if (!emAberto && /^\d{2}:\d{2}$/.test(fim)) {
          const m2 = timeToMinutes(fim);
          if (m1 !== null && m2 !== null) {
            duracaoMin = m2 >= m1 ? m2 - m1 : 24 * 60 - m1 + m2;
          }
        } else {
          // Parada EM ABERTO: calcula tempo real decorrido até AGORA (se for o turno de hoje)
          // ou até o fim do turno programado (se for data passada)
          const now = new Date();
          const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
            now.getDate()
          ).padStart(2, "0")}`;
          const nowMin = now.getHours() * 60 + now.getMinutes();

          if (m1 === null) {
            duracaoMin = 0;
          } else if (rec.data === todayIso) {
            duracaoMin = nowMin >= m1 ? Math.min(minutosProgramados, nowMin - m1) : 0;
          } else if (rec.data && rec.data > todayIso) {
            duracaoMin = 0;
          } else {
            // Turno encerrado de dia anterior (ou madrugada do turno noturno iniciado ontem à noite)
            const dtRec = new Date(`${rec.data}T00:00:00`);
            const dtToday = new Date(`${todayIso}T00:00:00`);
            const diffDays = Math.round((dtToday.getTime() - dtRec.getTime()) / 86400000);
            if (diffDays === 1 && m1 >= 19 * 60 && nowMin <= 6 * 60) {
              duracaoMin = Math.min(minutosProgramados, 24 * 60 - m1 + nowMin);
            } else {
              const isNoite = minProgApres >= 19 * 60 || m1 >= 19 * 60;
              const mFimTurno = isNoite ? 29 * 60 + 30 : 17 * 60 + 30;
              duracaoMin = mFimTurno > m1 ? Math.min(minutosProgramados, mFimTurno - m1) : 120;
            }
          }
        }

        return {
          ...c,
          paradaId: c.paradaId || idx + 1,
          tipoParada: c.tipoParada || "CORRETIVA",
          inicio: ini,
          fim,
          duracaoMin,
          motivo: c.motivo || "Manutenção Corretiva Geral",
          localParada: c.localParada || rec.frenteServico || "Frente Operacional",
          localRetorno: c.localRetorno || "",
          solucao: c.solucao || "",
          emAberto,
        };
      })
    : [];

  const temParadaAberta = corretivas.some((c) => c.emAberto);

  // Soma minutos das paradas registradas + eventual atraso de início de turno que ainda não esteja coberto por uma parada no mesmo intervalo
  const minutosParadasLista = corretivas.reduce((acc, c) => acc + (c.duracaoMin || 0), 0);
  let minutosAtrasoNaoCoberto = 0;

  if (statusApresentacao === "ATRASADO" && atrasoMinutos > 0) {
    // Verifica se já existe uma corretiva registrada cobrindo o intervalo [horarioProgramadoApresentacao -> horarioApresentacao]
    const jaTemParadaNoAtraso = corretivas.some((c) => {
      const cIni = timeToMinutes(c.inicio);
      const cFim = !c.emAberto && /^\d{2}:\d{2}$/.test(c.fim) ? timeToMinutes(c.fim) : null;
      if (cIni === null) return false;
      if (cFim !== null && minRealApres !== null) {
        return Math.abs(cIni - minProgApres) <= 5 && Math.abs(cFim - minRealApres) <= 5;
      }
      return Math.abs(cIni - minProgApres) <= 5;
    });
    if (!jaTemParadaNoAtraso) {
      minutosAtrasoNaoCoberto = atrasoMinutos;
    }
  }

  let minutosCorretiva = Math.min(
    minutosProgramados,
    minutosParadasLista + minutosAtrasoNaoCoberto
  );
  if (statusApresentacao === "NAO_APRESENTOU") {
    minutosCorretiva = minutosProgramados;
  }

  const horasCorretiva = Number((minutosCorretiva / 60).toFixed(2));
  const horasDisponiveis = Number(((minutosProgramados - minutosCorretiva) / 60).toFixed(2));
  const disponibilidadeFisica = Number(
    (((minutosProgramados - minutosCorretiva) / minutosProgramados) * 100).toFixed(2)
  );

  const obsParts: string[] = [];
  if (statusApresentacao === "ATRASADO") {
    obsParts.push(
      `APRESENTAÇÃO COM ATRASO ÀS ${horarioApresentacao} (+${atrasoMinutos} min) — MOTIVO: ${
        motivoAtrasoApresentacao || "A Justificar"
      }${justificativaApresentacao ? " (" + justificativaApresentacao + ")" : ""} ⏰`
    );
  } else if (statusApresentacao === "NAO_APRESENTOU") {
    obsParts.push(
      `NÃO SE APRESENTOU NA FRENTE — MOTIVO: ${motivoAtrasoApresentacao || "Não Informado"}${
        justificativaApresentacao ? " (" + justificativaApresentacao + ")" : ""
      } 🚫`
    );
  }
  for (const c of corretivas) {
    const locTxt = c.localParada ? ` [LOCAL: ${c.localParada}]` : "";
    const retTxt = c.localRetorno ? ` [RETORNO: ${c.localRetorno}]` : "";
    obsParts.push(
      `${c.tipoParada || "CORRETIVA"} DE ${c.inicio} ÀS ${c.emAberto ? "EM ABERTO" : c.fim} (${
        c.motivo
      })${locTxt}${retTxt} ❌`
    );
  }
  if (Array.isArray(rec.desvios)) {
    for (const d of rec.desvios) {
      obsParts.push(`DESVIO PARA ${d.destino}, SOLICITADO POR ${d.solicitante} ÀS ${d.horario} ⚠️`);
    }
  }
  if (rec.almoco && rec.almoco.inicio) {
    obsParts.push(`ALMOÇO ${rec.almoco.inicio} - ${rec.almoco.fim || "EM ANDAMENTO"} 🍽️`);
  }
  if (rec.observacaoExtra) {
    obsParts.push(rec.observacaoExtra);
  }

  let statusCodigo = rec.statusCodigo || "OPERANDO";
  let statusEmoji = "🟢";
  let statusLabel = "Operando Normal";

  if (statusApresentacao === "NAO_APRESENTOU") {
    statusCodigo = "NAO_APRESENTOU";
    statusEmoji = "🚫";
    statusLabel = "Não se Apresentou na Frente";
  } else if (temParadaAberta) {
    statusCodigo = "INDISPONIVEL";
    statusEmoji = "🔴";
    statusLabel = "EM PARADA AGORA (Aguardando Liberação)";
  } else if (corretivas.length > 0) {
    statusCodigo = "CORRETIVA_PARCIAL";
    statusEmoji = "🔴🟢";
    statusLabel = "Operando (Teve Parada Encerrada)";
  } else if (statusApresentacao === "ATRASADO") {
    statusCodigo = "ATRASO_PORTARIA";
    statusEmoji = "⚠️🟢";
    statusLabel = `Operando (Apresentou c/ Atraso +${atrasoMinutos}m)`;
  } else if (statusApresentacao === "AGUARDANDO") {
    statusCodigo = "AGUARDANDO_APRESENTACAO";
    statusEmoji = "⏳";
    statusLabel = "Aguardando Apresentação na Frente";
  } else if (statusCodigo === "TREINAMENTO") {
    statusEmoji = "🟡";
    statusLabel = "Treinamento / ROF";
  } else if (statusCodigo === "CANCELADA") {
    statusEmoji = "⚪";
    statusLabel = "Programação Cancelada";
  } else {
    statusCodigo = "OPERANDO";
    statusEmoji = "🟢";
    statusLabel = "Operando Normal";
  }

  return {
    ...rec,
    horarioProgramadoApresentacao,
    horarioApresentacao,
    statusApresentacao,
    atrasoMinutos,
    motivoAtrasoApresentacao,
    justificativaApresentacao,
    corretivas,
    temParadaAberta,
    qtdFalhas: corretivas.length + (minutosAtrasoNaoCoberto > 0 || statusApresentacao === "NAO_APRESENTOU" ? 1 : 0),
    horasProgramadas,
    horasCorretiva,
    horasDisponiveis,
    minutosCorretiva,
    disponibilidadeFisica,
    statusCodigo,
    statusEmoji,
    statusLabel,
    houveTrocaEquipamento: Boolean(rec.placaReserva && String(rec.placaReserva).trim() !== ""),
    observacoesBrutas: obsParts.length > 0 ? obsParts.join("\n") : rec.observacoesBrutas || "",
  };
}

// ── Client-side Fallback Store (for static deploy on Vercel/Cloudflare + Supabase sync) ──
let memoryRegistros: RegistroOperacional[] | null = null;
let memoryCadastros: CadastrosData | null = null;
let ccoBulkSyncInFlight = false;

export function isCcoBulkSyncInFlight(): boolean {
  return ccoBulkSyncInFlight;
}

const LS_REG_DIFF_KEY = "busato_registros_overrides_v1";
const LS_CAD_KEY = "busato_cadastros_v1";
const LS_CCO_CLEARED_KEY = "busato_cco_cleared_v1";

async function isCcoBaseCleared(): Promise<boolean> {
  try {
    if (localStorage.getItem(LS_CCO_CLEARED_KEY) === "true") return true;
  } catch {}
  try {
    const db = supabase as any;
    const { data } = await db
      .from("busato_cadastros")
      .select("payload")
      .eq("id", "default")
      .maybeSingle();
    if (data?.payload?._cleared === true) {
      try {
        localStorage.setItem(LS_CCO_CLEARED_KEY, "true");
      } catch {}
      return true;
    }
  } catch {}
  return false;
}

async function fetchAllCloudRows(tableName: string): Promise<{ id: number; payload: any }[]> {
  const db = supabase as any;
  const pageSize = 1000;
  const allRows: { id: number; payload: any }[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await db
      .from(tableName)
      .select("id, payload")
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return allRows;
}

export function invalidateCcoMemoryCache(): void {
  memoryRegistros = null;
  memoryProgramacoes = null;
}

export function applyCloudRegistroPatchInMemory(rawPayload: any): RegistroOperacional | null {
  if (!rawPayload || !rawPayload.id) return null;
  const calc = recalculateRecordMetrics(rawPayload);
  if (memoryRegistros) {
    const idx = memoryRegistros.findIndex((r) => Number(r.id) === Number(calc.id));
    if (idx !== -1) memoryRegistros[idx] = calc;
    else memoryRegistros.push(calc);
  }
  return calc;
}

async function ensureMemoryStore(): Promise<{
  registros: RegistroOperacional[];
  cadastros: CadastrosData;
}> {
  if (!memoryRegistros) {
    try {
      const map = new Map<number, RegistroOperacional>();
      let loadedFromCloud = false;

      // 1. Prioriza leitura paginada em nuvem (Supabase) para preservar todo o histórico (> 1.000 linhas)
      try {
        const sbRows = await fetchAllCloudRows("busato_registros");
        if (sbRows.length > 0) {
          for (const row of sbRows) {
            if (row?.payload) {
              const calc = recalculateRecordMetrics(row.payload);
              map.set(calc.id, calc);
            }
          }
          loadedFromCloud = true;
        }
      } catch {}

      // 2. Fallback estático + cache local quando ainda não houver dados no Supabase (exceto se base foi limpa)
      if (!loadedFromCloud) {
        const cleared = await isCcoBaseCleared();
        if (!cleared) {
          const res = await fetch("/data/registros.json");
          const raw: any[] = res.ok ? await res.json() : [];
          for (const r of raw) {
            const calc = recalculateRecordMetrics(r);
            map.set(calc.id, calc);
          }
        }
        try {
          const savedStr = localStorage.getItem(LS_REG_DIFF_KEY);
          if (savedStr) {
            const parsed = JSON.parse(savedStr);
            if (Array.isArray(parsed.upserted)) {
              for (const item of parsed.upserted) {
                const calc = recalculateRecordMetrics(item);
                map.set(calc.id, calc);
              }
            }
            if (Array.isArray(parsed.deletedIds)) {
              for (const delId of parsed.deletedIds) {
                map.delete(Number(delId));
              }
            }
          }
        } catch {}
      }

      memoryRegistros = Array.from(map.values());
    } catch {
      memoryRegistros = [];
    }
  } else {
    memoryRegistros = memoryRegistros.map((r) => recalculateRecordMetrics(r));
  }

  if (!memoryCadastros) {
    try {
      let loadedCadCloud = false;
      try {
        const db = supabase as any;
        const { data: sbCad, error } = await db
          .from("busato_cadastros")
          .select("payload")
          .eq("id", "default")
          .maybeSingle();
        if (!error && sbCad?.payload) {
          memoryCadastros = sbCad.payload;
          loadedCadCloud = true;
        }
      } catch {}

      if (!loadedCadCloud) {
        const cleared = await isCcoBaseCleared();
        const savedCad = localStorage.getItem(LS_CAD_KEY);
        if (savedCad) {
          memoryCadastros = JSON.parse(savedCad);
        } else if (cleared) {
          memoryCadastros = {
            operadores: [],
            equipamentos: [],
            locais: [],
            servicos: [],
            justificativas: [],
            fidelizacao: [],
          };
        } else {
          const res = await fetch("/data/cadastros.json");
          memoryCadastros = res.ok
            ? await res.json()
            : {
                operadores: [],
                equipamentos: [],
                locais: [],
                servicos: [],
                justificativas: [],
                fidelizacao: [],
              };
        }
      }
    } catch {
      memoryCadastros = {
        operadores: [],
        equipamentos: [],
        locais: [],
        servicos: [],
        justificativas: [],
        fidelizacao: [],
      };
    }
    if (memoryCadastros && !Array.isArray(memoryCadastros.fidelizacao)) {
      memoryCadastros.fidelizacao = [];
    }

    // Sincroniza automaticamente os colaboradores ativos de public.funcionarios na lista de operadores do CCO
    try {
      const { data: funcs } = await supabase
        .from("funcionarios")
        .select("nome, cargo, turno, letra, frente_atendimento, status_colaborador")
        .order("nome");

      if (funcs && funcs.length > 0 && memoryCadastros) {
        const existingNames = new Set(
          (memoryCadastros.operadores || []).map((o: any) =>
            String(o.nome || "").trim().toUpperCase()
          )
        );
        let maxOpId = (memoryCadastros.operadores || []).reduce(
          (m: number, o: any) => Math.max(m, Number(o.id) || 0),
          0
        );

        for (const f of funcs as any[]) {
          const st = String(f.status_colaborador || "ATIVO").toUpperCase();
          if (st === "DESLIGADO") continue;
          const cleanName = String(f.nome || "").trim().toUpperCase();
          if (!cleanName || existingNames.has(cleanName)) continue;

          const cargoLower = String(f.cargo || "").toLowerCase();
          const isOperacional =
            cargoLower.includes("motorista") ||
            cargoLower.includes("operador") ||
            cargoLower.includes("ajudante") ||
            cargoLower.includes("encarregado");
          if (!isOperacional) continue;

          existingNames.add(cleanName);
          memoryCadastros.operadores.push({
            id: ++maxOpId,
            nome: cleanName,
            funcao: f.cargo || "Operador",
            letra: f.letra || (String(f.turno || "").endsWith("_a") ? "A" : String(f.turno || "").endsWith("_b") ? "B" : "ADM"),
            turno: String(f.turno || "").includes("noite") ? "NOITE" : "DIA",
            equipamentoHabitual: f.frente_atendimento || "",
            status: st === "AFASTADO" ? "INATIVO" : "ATIVO",
          });
        }
      }
    } catch {}
  }

  return { registros: memoryRegistros!, cadastros: memoryCadastros! };
}

async function saveOverrideRegistro(
  updated: RegistroOperacional | RegistroOperacional[],
  deletedId?: number
): Promise<void> {
  try {
    const savedStr = localStorage.getItem(LS_REG_DIFF_KEY);
    const state = savedStr ? JSON.parse(savedStr) : { upserted: [], deletedIds: [] };
    const upMap = new Map<number, any>();
    for (const u of state.upserted || []) upMap.set(u.id, u);
    const delSet = new Set<number>(state.deletedIds || []);

    const items = Array.isArray(updated) ? updated : [updated];
    if (items.length > 0) {
      try {
        localStorage.removeItem(LS_CCO_CLEARED_KEY);
      } catch {}
    }
    for (const it of items) {
      if (it && it.id) {
        upMap.set(it.id, it);
        delSet.delete(it.id);
      }
    }
    if (deletedId !== undefined) {
      upMap.delete(deletedId);
      delSet.add(deletedId);
    }
    localStorage.setItem(
      LS_REG_DIFF_KEY,
      JSON.stringify({
        upserted: Array.from(upMap.values()),
        deletedIds: Array.from(delSet.values()),
      })
    );
  } catch {}

  // Sincronização em nuvem (Supabase) em lotes de 100 registros (aguardando conclusão)
  try {
    const db = supabase as any;
    if (deletedId !== undefined) {
      await db.from("busato_registros").delete().eq("id", deletedId);
    } else {
      const items = Array.isArray(updated) ? updated : [updated];
      for (let i = 0; i < items.length; i += 100) {
        const chunk = items.slice(i, i + 100).map((r) => ({
          id: r.id,
          data: r.data,
          payload: r,
          updated_at: new Date().toISOString(),
        }));
        await db.from("busato_registros").upsert(chunk);
      }
    }
  } catch {}
}

function saveOverrideCadastros(cad: CadastrosData) {
  const cleanCad: CadastrosData = {
    operadores: cad.operadores || [],
    equipamentos: cad.equipamentos || [],
    locais: cad.locais || [],
    servicos: cad.servicos || [],
    justificativas: cad.justificativas || [],
    fidelizacao: cad.fidelizacao || [],
  };
  try {
    localStorage.removeItem(LS_CCO_CLEARED_KEY);
    localStorage.setItem(LS_CAD_KEY, JSON.stringify(cleanCad));
  } catch {}
  try {
    const db = supabase as any;
    db.from("busato_cadastros")
      .upsert({ id: "default", payload: cleanCad, updated_at: new Date().toISOString() })
      .then(() => {});
  } catch {}
}

export function filterRegistrosList(
  registros: RegistroOperacional[],
  query: Record<string, string>
): RegistroOperacional[] {
  return registros.filter((r) => {
    if (query.dataExata && r.data !== query.dataExata) return false;
    if (query.dataInicio && r.data < query.dataInicio) return false;
    if (query.dataFim && r.data > query.dataFim) return false;
    if (query.setor && query.setor !== "TODOS" && r.setor !== query.setor) return false;
    if (
      query.tipoEquipamento &&
      query.tipoEquipamento !== "TODOS" &&
      r.tipoEquipamento !== query.tipoEquipamento
    )
      return false;
    if (
      query.placa &&
      query.placa !== "TODOS" &&
      r.placaPrincipal !== query.placa &&
      r.placaReserva !== query.placa
    )
      return false;
    if (
      query.frenteServico &&
      query.frenteServico !== "TODOS" &&
      r.frenteServico !== query.frenteServico
    )
      return false;
    if (
      query.responsavel &&
      query.responsavel !== "TODOS" &&
      !String(r.responsavel || "").includes(query.responsavel)
    )
      return false;
    if (query.statusCodigo && query.statusCodigo !== "TODOS" && r.statusCodigo !== query.statusCodigo)
      return false;
    if (query.apenasComCorretiva === "true" && r.qtdFalhas === 0) return false;
    if (query.apenasParadaAberta === "true" && !r.temParadaAberta) return false;
    if (query.busca) {
      const q = query.busca.toUpperCase();
      const linhaRef = resolveLinhaAtendimentoForRecord(r);
      const hay = `${r.equipamentoNome} ${linhaRef.linhaNome} ${linhaRef.tagContrato} ${r.placaPrincipal} ${r.placaReserva || ""} ${r.operador} ${
        r.atividade
      } ${r.observacoesBrutas} ${r.ordemServico} ${r.frenteServico} ${
        r.motivoAtrasoApresentacao || ""
      }`.toUpperCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export interface ContractualLineSpec {
  ordem: number;
  tagContrato: string;
  linhaNome: string;
  setor: "MFE" | "TPM";
  regimeHoras: 12 | 24;
  placaTitular: string;
  placaReserva?: string;
}

export const CONTRACTUAL_SERVICE_LINES: ContractualLineSpec[] = [
  { ordem: 1, tagContrato: "BUSATO_CAMINHÃO BASCULANTE 6M³ - MFE - TERCEIROS_01", linhaNome: "CAMINHÃO BASCULANTE 6M³ - MFE_01", setor: "MFE", regimeHoras: 12, placaTitular: "TOR0C66" },
  { ordem: 2, tagContrato: "BUSATO_CAMINHÃO BROOK - MFE - TERCEIROS_01", linhaNome: "CAMINHÃO BROOK - MFE_01", setor: "MFE", regimeHoras: 12, placaTitular: "PPG9G09" },
  { ordem: 3, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO - MFE - TERCEIROS_01", linhaNome: "CAMINHÃO PIPA ASPERSÃO - MFE_01", setor: "MFE", regimeHoras: 12, placaTitular: "TOM6D10" },
  { ordem: 4, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO - MFE - TERCEIROS_02", linhaNome: "CAMINHÃO PIPA ASPERSÃO - MFE_02", setor: "MFE", regimeHoras: 12, placaTitular: "TOO0B01" },
  { ordem: 5, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO - MFE - TERCEIROS_03", linhaNome: "CAMINHÃO PIPA ASPERSÃO - MFE_03", setor: "MFE", regimeHoras: 12, placaTitular: "TOO0A75" },
  { ordem: 6, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO - MFE - TERCEIROS_04", linhaNome: "CAMINHÃO PIPA ASPERSÃO - MFE_04", setor: "MFE", regimeHoras: 12, placaTitular: "SFS5D63" },
  { ordem: 7, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO - MFE - TERCEIROS_05", linhaNome: "CAMINHÃO PIPA ASPERSÃO - MFE_05", setor: "MFE", regimeHoras: 24, placaTitular: "TOO0A37" },
  { ordem: 8, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO VIAS - MFE - TERCEIROS_01", linhaNome: "CAMINHÃO PIPA ASPERSÃO VIAS - MFE_01", setor: "MFE", regimeHoras: 24, placaTitular: "SFX7E23", placaReserva: "QRJ4H20" },
  { ordem: 9, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO VIAS - MFE - TERCEIROS_02", linhaNome: "CAMINHÃO PIPA ASPERSÃO VIAS - MFE_02", setor: "MFE", regimeHoras: 12, placaTitular: "RBC9D49" },
  { ordem: 10, tagContrato: "BUSATO_CAMINHÃO PIPA LIMPEZA - TPM - TERCEIROS_01", linhaNome: "CAMINHÃO PIPA LIMPEZA - TPM_01", setor: "TPM", regimeHoras: 24, placaTitular: "TOL2A83", placaReserva: "PPV6E80" },
  { ordem: 11, tagContrato: "BUSATO_CAMINHÃO PIPA LIMPEZA - MFE - TERCEIROS_01", linhaNome: "CAMINHÃO PIPA LIMPEZA - MFE_01", setor: "MFE", regimeHoras: 24, placaTitular: "RQO6D90", placaReserva: "QRJ4H24" },
  { ordem: 12, tagContrato: "BUSATO_CAMINHÃO PIPA LIMPEZA - MFE - TERCEIROS_02", linhaNome: "CAMINHÃO PIPA LIMPEZA - MFE_02", setor: "MFE", regimeHoras: 12, placaTitular: "TOL2A34" },
  { ordem: 13, tagContrato: "BUSATO_MINI CARR. 226B REMOTA - MFE - TERCEIROS_01", linhaNome: "MINI CARR. 226B REMOTA - MFE_01", setor: "MFE", regimeHoras: 12, placaTitular: "MC750" },
  { ordem: 14, tagContrato: "BUSATO_MINI CARR. S70 REMOTA - MFE - TERCEIROS_01", linhaNome: "MINI CARR. S70 REMOTA - MFE_01", setor: "MFE", regimeHoras: 12, placaTitular: "MC693" },
  { ordem: 15, tagContrato: "BUSATO_MINI CARREGADEIRA 226B - MFE - TERCEIROS_01", linhaNome: "MINI CARREGADEIRA 226B - MFE_01", setor: "MFE", regimeHoras: 12, placaTitular: "MC708" },
  { ordem: 16, tagContrato: "BUSATO_MINI CARREGADEIRA 226B - MFE - TERCEIROS_02", linhaNome: "MINI CARREGADEIRA 226B - MFE_02", setor: "MFE", regimeHoras: 24, placaTitular: "MC722", placaReserva: "MC710" },
  { ordem: 17, tagContrato: "BUSATO_MINI CARREGADEIRA 226B - MFE - TERCEIROS_03", linhaNome: "MINI CARREGADEIRA 226B - MFE_03", setor: "MFE", regimeHoras: 12, placaTitular: "MC710" },
  { ordem: 18, tagContrato: "BUSATO_MINI CARREGADEIRA 226B - MFE - TERCEIROS_04", linhaNome: "MINI CARREGADEIRA 226B - MFE_04", setor: "MFE", regimeHoras: 12, placaTitular: "MC723" },
  { ordem: 19, tagContrato: "BUSATO_MINI ESCAVADEIRA 303.5 - MFE - TERCEIROS_01", linhaNome: "MINI ESCAVADEIRA 303.5 - MFE_01", setor: "MFE", regimeHoras: 12, placaTitular: "MEH659" },
  { ordem: 20, tagContrato: "BUSATO_MINI ESCAVADEIRA 303.5 - MFE - TERCEIROS_02", linhaNome: "MINI ESCAVADEIRA 303.5 - MFE_02", setor: "MFE", regimeHoras: 12, placaTitular: "MEH706" },
  { ordem: 21, tagContrato: "BUSATO_RETROESCAVADEIRA 416D - MFE - TERCEIROS_01", linhaNome: "RETROESCAVADEIRA 416D - MFE_01", setor: "MFE", regimeHoras: 12, placaTitular: "RE504" },
  { ordem: 22, tagContrato: "BUSATO_RETROESCAVADEIRA 416D - MFE - TERCEIROS_02", linhaNome: "RETROESCAVADEIRA 416D - MFE_02", setor: "MFE", regimeHoras: 12, placaTitular: "RE503" },
  { ordem: 23, tagContrato: "BUSATO_RETROESCAVADEIRA 416D - MFE - TERCEIROS_03", linhaNome: "RETROESCAVADEIRA 416D - MFE_03", setor: "MFE", regimeHoras: 12, placaTitular: "RE699" },
  { ordem: 24, tagContrato: "BUSATO_CAMINHÃO BASCULANTE 16TON - TPM - TERCEIROS_01", linhaNome: "CAMINHÃO BASCULANTE 16TON - TPM_01", setor: "TPM", regimeHoras: 12, placaTitular: "TOK8A96" },
  { ordem: 25, tagContrato: "BUSATO_CAMINHÃO BASCULANTE 16TON - TPM - TERCEIROS_02", linhaNome: "CAMINHÃO BASCULANTE 16TON - TPM_02", setor: "TPM", regimeHoras: 12, placaTitular: "TOK8B40" },
  { ordem: 26, tagContrato: "BUSATO_CAMINHÃO BROOK - TPM - TERCEIROS_01", linhaNome: "CAMINHÃO BROOK - TPM_01", setor: "TPM", regimeHoras: 12, placaTitular: "PPG9G01" },
  { ordem: 27, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO - TPM - TERCEIROS_01", linhaNome: "CAMINHÃO PIPA ASPERSÃO - TPM_01", setor: "TPM", regimeHoras: 12, placaTitular: "TOO0A88" },
  { ordem: 28, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO - TPM - TERCEIROS_02", linhaNome: "CAMINHÃO PIPA ASPERSÃO - TPM_02", setor: "TPM", regimeHoras: 24, placaTitular: "TOO0A45", placaReserva: "SFX7E36" },
  { ordem: 29, tagContrato: "BUSATO_CAMINHÃO PIPA ASPERSÃO - TPM - TERCEIROS_03", linhaNome: "CAMINHÃO PIPA ASPERSÃO - TPM_03", setor: "TPM", regimeHoras: 12, placaTitular: "SFX7E36" },
  { ordem: 30, tagContrato: "BUSATO_MINI CARR. S70 REMOTA - TPM - TERCEIROS_01", linhaNome: "MINI CARR. S70 REMOTA - TPM_01", setor: "TPM", regimeHoras: 12, placaTitular: "MC694", placaReserva: "MC560" },
  { ordem: 31, tagContrato: "BUSATO_MINI CARREGADEIRA 226B - TPM - TERCEIROS_01", linhaNome: "MINI CARREGADEIRA 226B - TPM_01", setor: "TPM", regimeHoras: 24, placaTitular: "MC709", placaReserva: "MC752" },
  { ordem: 32, tagContrato: "BUSATO_MINI CARREGADEIRA 226B - TPM - TERCEIROS_02", linhaNome: "MINI CARREGADEIRA 226B - TPM_02", setor: "TPM", regimeHoras: 24, placaTitular: "MC724" },
  { ordem: 33, tagContrato: "BUSATO_MINI CARREGADEIRA 226B - TPM - TERCEIROS_03", linhaNome: "MINI CARREGADEIRA 226B - TPM_03", setor: "TPM", regimeHoras: 12, placaTitular: "MC725" },
  { ordem: 34, tagContrato: "BUSATO_RETROESCAVADEIRA 416D - TPM - TERCEIROS_01", linhaNome: "RETROESCAVADEIRA 416D - TPM_01", setor: "TPM", regimeHoras: 12, placaTitular: "RE698" },
];

function cleanContractLineLabel(raw: string): string {
  return String(raw || "")
    .replace(/^BUSATO_/i, "")
    .replace(/\s*-\s*TERCEIROS/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function normalizePlateCode(raw?: string | null): string {
  return String(raw || "")
    .replace(/[\s-]/g, "")
    .trim()
    .toUpperCase();
}

export function resolveLinhaAtendimentoForRecord(r: RegistroOperacional): {
  linhaKey: string;
  linhaNome: string;
  tagContrato: string;
  ordemContrato: number;
  modalidade: "HABITUAL" | "EVENTUAL";
  setor: string;
  regimeHoras: number;
} {
  const candidates = [r.equipamentoNome, r.atividade, r.equipamentoBruto];
  for (const cand of candidates) {
    if (!cand) continue;
    const upper = String(cand).trim().toUpperCase();
    // Busca match direto na tabela contratual (por TAG completa ou nome limpo com sufixo _01.._09)
    if (upper.startsWith("BUSATO_") || /_\d{2}$/.test(upper)) {
      const cleaned = cleanContractLineLabel(upper);
      const found = CONTRACTUAL_SERVICE_LINES.find(
        (s) => s.tagContrato.toUpperCase() === upper || s.linhaNome.toUpperCase() === cleaned
      );
      if (found) {
        return {
          linhaKey: found.tagContrato,
          linhaNome: found.linhaNome,
          tagContrato: found.tagContrato,
          ordemContrato: found.ordem,
          modalidade: "HABITUAL",
          setor: r.setor && r.setor !== "TODOS" ? r.setor : found.setor,
          regimeHoras: found.regimeHoras,
        };
      }
      return {
        linhaKey: `HAB::${cleaned}`,
        linhaNome: cleaned,
        tagContrato: upper.startsWith("BUSATO_") ? upper : `BUSATO_${cleaned}`,
        ordemContrato: 90,
        modalidade: "HABITUAL",
        setor: r.setor || (cleaned.includes("TPM") ? "TPM" : "MFE"),
        regimeHoras: r.regimeHoras || 12,
      };
    }
  }

  // Demanda Eventual / Contingência / Extra
  const isEventual =
    r.subcategoria === "Contingência / Eventual" ||
    r.setor === "EXTRA" ||
    /202\dX/i.test(String(r.ordemServico || ""));

  if (isEventual) {
    const fam = String(r.tipoEquipamento || "EQUIPAMENTO").trim().toUpperCase();
    const frente = String(r.frenteServico || r.setor || "PORTO").trim().toUpperCase();
    const label = `EVENTUAL • ${fam} — ${frente}`;
    return {
      linhaKey: `EVT::${fam}::${frente}`,
      linhaNome: label,
      tagContrato: "",
      ordemContrato: 200,
      modalidade: "EVENTUAL",
      setor: r.setor || "EXTRA",
      regimeHoras: r.regimeHoras || 12,
    };
  }

  // Fallback p/ escalas manuais/históricas: vincula pela Placa ao catálogo contratual de 34 linhas
  const pNorm = normalizePlateCode(r.placaPrincipal);
  const isNoite = String(r.horarioProgramadoApresentacao || "07:00") >= "18:00";

  if (pNorm && pNorm !== "SPLACA" && pNorm !== "ADEFINIR") {
    if (pNorm === "MC710") {
      const target = CONTRACTUAL_SERVICE_LINES.find((s) =>
        isNoite ? s.ordem === 16 : s.ordem === 17
      )!;
      return {
        linhaKey: target.tagContrato,
        linhaNome: target.linhaNome,
        tagContrato: target.tagContrato,
        ordemContrato: target.ordem,
        modalidade: "HABITUAL",
        setor: target.setor,
        regimeHoras: target.regimeHoras,
      };
    }
    if (pNorm === "SFX7E36") {
      const target = CONTRACTUAL_SERVICE_LINES.find((s) =>
        isNoite ? s.ordem === 28 : s.ordem === 29
      )!;
      return {
        linhaKey: target.tagContrato,
        linhaNome: target.linhaNome,
        tagContrato: target.tagContrato,
        ordemContrato: target.ordem,
        modalidade: "HABITUAL",
        setor: target.setor,
        regimeHoras: target.regimeHoras,
      };
    }

    const byTitular = CONTRACTUAL_SERVICE_LINES.find(
      (s) => normalizePlateCode(s.placaTitular) === pNorm
    );
    if (byTitular) {
      return {
        linhaKey: byTitular.tagContrato,
        linhaNome: byTitular.linhaNome,
        tagContrato: byTitular.tagContrato,
        ordemContrato: byTitular.ordem,
        modalidade: "HABITUAL",
        setor: byTitular.setor,
        regimeHoras: byTitular.regimeHoras,
      };
    }

    const byReserva = CONTRACTUAL_SERVICE_LINES.find(
      (s) => s.placaReserva && normalizePlateCode(s.placaReserva) === pNorm
    );
    if (byReserva) {
      return {
        linhaKey: byReserva.tagContrato,
        linhaNome: byReserva.linhaNome,
        tagContrato: byReserva.tagContrato,
        ordemContrato: byReserva.ordem,
        modalidade: "HABITUAL",
        setor: byReserva.setor,
        regimeHoras: byReserva.regimeHoras,
      };
    }
  }

  // Fallback genérico por linha operacional + frente
  const baseEquip = cleanContractLineLabel(r.equipamentoNome || r.tipoEquipamento || "ATENDIMENTO");
  const baseFrente = String(r.frenteServico || r.setor || "PORTO").trim().toUpperCase();
  const fallbackNome = `${baseEquip} — ${baseFrente}`;
  return {
    linhaKey: `GEN::${baseEquip}::${baseFrente}`,
    linhaNome: fallbackNome,
    tagContrato: "",
    ordemContrato: 150,
    modalidade: "HABITUAL",
    setor: r.setor || "MFE",
    regimeHoras: r.regimeHoras || 12,
  };
}

const FROTA_FAMILIA_BY_KEY: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const item of FROTA_PORTO_SEED) {
    for (const raw of [item.placa, item.placaOriginal, item.teTag]) {
      const k = normalizePlateCode(raw);
      if (k && item.tipoFamiliaCCO) m.set(k, item.tipoFamiliaCCO);
    }
  }
  return m;
})();

export function inferFamiliaEsperadaDaLinha(
  linhaNomeOuEquip: string,
  tipoEquipFallback?: string
): string {
  const s = `${linhaNomeOuEquip || ""} ${tipoEquipFallback || ""}`.toUpperCase();
  if (s.includes("PIPA")) return "Caminhão Pipa";
  if (s.includes("BROOK")) return "Caminhão Brook";
  if (s.includes("BASCULANTE") || s.includes("CAÇAMBA") || s.includes("CACAMBA") || s.includes("16TON") || s.includes("6M")) {
    return "Caminhão Caçamba";
  }
  if (s.includes("MINI CARR")) return "Mini Carregadeira";
  if (s.includes("MINI ESCAV")) return "Mini Escavadeira";
  if (s.includes("RETRO")) return "Retroescavadeira";
  if (s.includes("PÁ CARREGADEIRA") || s.includes("PA CARREGADEIRA")) return "Pá Carregadeira";
  if (s.includes("ESCAVADEIRA")) return "Escavadeira Hidráulica";
  return "";
}

export function getFamiliaRealDaPlacaFrota(placa?: string | null): string {
  const k = normalizePlateCode(placa);
  if (!k || k === "ADEFINIR" || k === "SPLACA") return "";
  return FROTA_FAMILIA_BY_KEY.get(k) || "";
}

export interface VinculoLinhaEquipamentoInfo {
  linhaNome: string;
  tagContrato: string;
  modalidade: "HABITUAL" | "EVENTUAL";
  placaTitularContrato: string;
  placaReservaContrato: string;
  placaAtendendo: string;
  usaReservaNoTurno: boolean;
  divergenteDaTitularSemReserva: boolean;
  familiaEsperadaLinha: string;
  familiaRealPlaca: string;
  tipoIncompativel: boolean;
  duplicadaEmOutrasLinhas: string[];
  temConflito: boolean;
}

export function inspectLinhaEquipamentoAtendimento(
  r: RegistroOperacional,
  registrosMesmoDia?: RegistroOperacional[]
): VinculoLinhaEquipamentoInfo {
  const resolved = resolveLinhaAtendimentoForRecord(r);
  const spec = resolved.tagContrato
    ? CONTRACTUAL_SERVICE_LINES.find(
        (s) => s.tagContrato.toUpperCase() === resolved.tagContrato.toUpperCase()
      )
    : undefined;

  const reservaTrim = String(r.placaReserva || "").trim().toUpperCase();
  const usaReservaNoTurno =
    Boolean(reservaTrim) && !["NULL", "A DEFINIR", "S/PLACA"].includes(reservaTrim);
  const placaAtendendo = (usaReservaNoTurno ? reservaTrim : String(r.placaPrincipal || "").trim().toUpperCase()) || "A DEFINIR";
  const normAtendendo = normalizePlateCode(placaAtendendo);

  const placaTitularContrato = spec?.placaTitular || "";
  const placaReservaContrato = spec?.placaReserva || "";

  const divergenteDaTitularSemReserva =
    Boolean(placaTitularContrato) &&
    !usaReservaNoTurno &&
    Boolean(normAtendendo) &&
    !["ADEFINIR", "SPLACA"].includes(normAtendendo) &&
    normAtendendo !== normalizePlateCode(placaTitularContrato);

  const familiaEsperadaLinha = inferFamiliaEsperadaDaLinha(resolved.linhaNome, r.tipoEquipamento);
  const familiaRealPlaca = getFamiliaRealDaPlacaFrota(placaAtendendo);
  const tipoIncompativel =
    Boolean(familiaEsperadaLinha) &&
    Boolean(familiaRealPlaca) &&
    familiaEsperadaLinha.toUpperCase() !== familiaRealPlaca.toUpperCase();

  const isNoite = String(r.horarioProgramadoApresentacao || "07:00") >= "18:00";
  const duplicadaEmOutrasLinhas: string[] = [];

  if (
    registrosMesmoDia &&
    normAtendendo &&
    !["ADEFINIR", "SPLACA"].includes(normAtendendo) &&
    r.statusApresentacao !== "NAO_APRESENTOU" &&
    r.statusCodigo !== "CANCELADA"
  ) {
    for (const other of registrosMesmoDia) {
      if (other.id === r.id) continue;
      if (other.statusCodigo === "CANCELADA" || other.statusApresentacao === "NAO_APRESENTOU") {
        continue;
      }
      const otherNoite = String(other.horarioProgramadoApresentacao || "07:00") >= "18:00";
      if (otherNoite !== isNoite) continue;

      const otherRes = String(other.placaReserva || "").trim().toUpperCase();
      const otherUsaRes =
        Boolean(otherRes) && !["NULL", "A DEFINIR", "S/PLACA"].includes(otherRes);
      const otherPlate = otherUsaRes ? otherRes : String(other.placaPrincipal || "").trim().toUpperCase();
      if (normalizePlateCode(otherPlate) === normAtendendo) {
        const otherLinha = resolveLinhaAtendimentoForRecord(other).linhaNome;
        if (!duplicadaEmOutrasLinhas.includes(otherLinha)) {
          duplicadaEmOutrasLinhas.push(otherLinha);
        }
      }
    }
  }

  return {
    linhaNome: resolved.linhaNome,
    tagContrato: resolved.tagContrato,
    modalidade: resolved.modalidade,
    placaTitularContrato,
    placaReservaContrato,
    placaAtendendo,
    usaReservaNoTurno,
    divergenteDaTitularSemReserva,
    familiaEsperadaLinha,
    familiaRealPlaca,
    tipoIncompativel,
    duplicadaEmOutrasLinhas,
    temConflito: duplicadaEmOutrasLinhas.length > 0 || tipoIncompativel,
  };
}

export function computeAnalyticsData(filtered: RegistroOperacional[]) {
  const validRows = filtered.filter((r) => r.statusCodigo !== "CANCELADA");
  const totalTurnos = validRows.length;
  const horasProgramadas = Number(
    validRows.reduce((s, r) => s + r.horasProgramadas, 0).toFixed(2)
  );
  const horasCorretiva = Number(validRows.reduce((s, r) => s + r.horasCorretiva, 0).toFixed(2));
  const horasDisponiveis = Number((horasProgramadas - horasCorretiva).toFixed(2));
  const disponibilidadeFisica =
    horasProgramadas > 0
      ? Number(((horasDisponiveis / horasProgramadas) * 100).toFixed(2))
      : 100;

  const totalFalhas = validRows.reduce((s, r) => s + r.qtdFalhas, 0);
  const totalMinutosProgramados = Math.round(horasProgramadas * 60);
  const totalMinutosCorretiva = validRows.reduce((s, r) => s + (r.minutosCorretiva || 0), 0);
  const totalMinutosDisponiveis = Math.max(0, totalMinutosProgramados - totalMinutosCorretiva);
  const disponibilidadeFisicaExata =
    totalMinutosProgramados > 0
      ? Number(((totalMinutosDisponiveis / totalMinutosProgramados) * 100).toFixed(2))
      : 100;
  const mttrHoras = totalFalhas > 0 ? Number((horasCorretiva / totalFalhas).toFixed(2)) : 0;
  const mtbfHoras =
    totalFalhas > 0 ? Number((horasDisponiveis / totalFalhas).toFixed(2)) : horasDisponiveis;

  const turnosPontuais = validRows.filter((r) => r.statusApresentacao === "NO_HORARIO").length;
  const turnosAtrasados = validRows.filter((r) => r.statusApresentacao === "ATRASADO").length;
  const turnosNaoApresentou = validRows.filter(
    (r) => r.statusApresentacao === "NAO_APRESENTOU"
  ).length;
  const turnosAguardandoApres = validRows.filter(
    (r) => r.statusApresentacao === "AGUARDANDO"
  ).length;
  const taxaPontualidade =
    totalTurnos > 0 ? Number(((turnosPontuais / totalTurnos) * 100).toFixed(1)) : 100;

  const totalDesvios = validRows.reduce((s, r) => s + (r.desvios ? r.desvios.length : 0), 0);
  const totalTrocasReserva = validRows.filter((r) => r.houveTrocaEquipamento).length;
  const totalAlmocos = validRows.filter((r) => r.almoco).length;

  const paradasEmAberto: any[] = [];
  for (const r of validRows) {
    for (const c of r.corretivas || []) {
      if (c.emAberto) {
        paradasEmAberto.push({
          idRegistro: r.id,
          paradaId: c.paradaId,
          data: r.data,
          setor: r.setor,
          placa: r.placaPrincipal,
          placaReserva: r.placaReserva,
          equipamento: r.equipamentoNome,
          tipoEquipamento: r.tipoEquipamento,
          operador: r.operador,
          frenteServico: r.frenteServico,
          localParada: c.localParada || r.frenteServico,
          inicio: c.inicio,
          motivo: c.motivo,
          tipoParada: c.tipoParada || "CORRETIVA",
          duracaoHorasEstimada: Number(((c.duracaoMin || 0) / 60).toFixed(1)),
        });
      }
    }
  }

  const byDate: Record<string, any> = {};
  for (const r of validRows) {
    if (!byDate[r.data]) {
      byDate[r.data] = {
        data: r.data,
        turnos: 0,
        horasProgramadas: 0,
        horasCorretiva: 0,
        horasDisponiveis: 0,
        minProg: 0,
        minCorr: 0,
        falhas: 0,
        desvios: 0,
      };
    }
    const d = byDate[r.data];
    d.turnos++;
    d.horasProgramadas += r.horasProgramadas;
    d.horasCorretiva += r.horasCorretiva;
    d.horasDisponiveis += r.horasDisponiveis;
    d.minProg += Math.round((r.horasProgramadas || 10.5) * 60);
    d.minCorr += r.minutosCorretiva || 0;
    d.falhas += r.qtdFalhas;
    d.desvios += r.desvios ? r.desvios.length : 0;
  }
  const evolucaoDiaria = Object.values(byDate)
    .sort((a: any, b: any) => a.data.localeCompare(b.data))
    .map((d: any) => ({
      ...d,
      horasProgramadas: Number(d.horasProgramadas.toFixed(1)),
      horasCorretiva: Number((d.minCorr / 60).toFixed(2)),
      horasDisponiveis: Number((Math.max(0, d.minProg - d.minCorr) / 60).toFixed(2)),
      dfPct:
        d.minProg > 0
          ? Number(((Math.max(0, d.minProg - d.minCorr) / d.minProg) * 100).toFixed(2))
          : 100,
    }));

  const byPlate: Record<string, any> = {};
  for (const r of validRows) {
    const key = r.placaPrincipal || "S/PLACA";
    if (!byPlate[key]) {
      byPlate[key] = {
        placa: key,
        tipoEquipamento: r.tipoEquipamento,
        equipamentoNome: r.equipamentoNome,
        setorPredominante: r.setor,
        turnos: 0,
        horasProgramadas: 0,
        horasCorretiva: 0,
        horasDisponiveis: 0,
        falhas: 0,
        paradasAbertas: 0,
        ultimoIdRegistro: r.id,
        ultimoIdComParada: null,
        ultimoLocalParada: r.frenteServico,
        ultimoMotivoParada: "",
        desvios: 0,
        trocas: 0,
        almocos: 0,
        ultimoOperador: r.operador,
        ultimaData: r.data,
      };
    }
    const p = byPlate[key];
    p.turnos++;
    p.horasProgramadas += r.horasProgramadas;
    p.horasCorretiva += r.horasCorretiva;
    p.horasDisponiveis += r.horasDisponiveis;
    p.falhas += r.qtdFalhas;
    if (r.temParadaAberta) {
      p.paradasAbertas++;
      p.ultimoIdComParada = r.id;
      const openC = r.corretivas.find((c) => c.emAberto);
      if (openC) {
        p.ultimoLocalParada = openC.localParada || r.frenteServico;
        p.ultimoMotivoParada = openC.motivo;
      }
    } else if (r.qtdFalhas > 0 && !p.ultimoIdComParada) {
      p.ultimoIdComParada = r.id;
      const lastC = r.corretivas[r.corretivas.length - 1];
      if (lastC) {
        p.ultimoLocalParada = lastC.localParada || r.frenteServico;
        p.ultimoMotivoParada = lastC.motivo;
      }
    }
    p.desvios += r.desvios ? r.desvios.length : 0;
    if (r.houveTrocaEquipamento) p.trocas++;
    if (r.almoco) p.almocos++;
    if (r.data >= p.ultimaData) {
      p.ultimaData = r.data;
      p.ultimoOperador = r.operador;
      p.ultimoIdRegistro = r.id;
    }
  }
  const porPlaca = Object.values(byPlate)
    .map((p: any) => ({
      ...p,
      horasProgramadas: Number(p.horasProgramadas.toFixed(1)),
      horasCorretiva: Number(p.horasCorretiva.toFixed(2)),
      horasDisponiveis: Number(p.horasDisponiveis.toFixed(2)),
      dfPct:
        p.horasProgramadas > 0
          ? Number(((p.horasDisponiveis / p.horasProgramadas) * 100).toFixed(2))
          : 100,
      mttr: p.falhas > 0 ? Number((p.horasCorretiva / p.falhas).toFixed(2)) : 0,
      mtbf:
        p.falhas > 0
          ? Number((p.horasDisponiveis / p.falhas).toFixed(1))
          : Number(p.horasDisponiveis.toFixed(1)),
    }))
    .sort((a: any, b: any) => b.horasCorretiva - a.horasCorretiva);

  const byType: Record<string, any> = {};
  for (const r of validRows) {
    if (!byType[r.tipoEquipamento]) {
      byType[r.tipoEquipamento] = {
        tipo: r.tipoEquipamento,
        turnos: 0,
        horasProgramadas: 0,
        horasCorretiva: 0,
        horasDisponiveis: 0,
        falhas: 0,
        desvios: 0,
      };
    }
    const t = byType[r.tipoEquipamento];
    t.turnos++;
    t.horasProgramadas += r.horasProgramadas;
    t.horasCorretiva += r.horasCorretiva;
    t.horasDisponiveis += r.horasDisponiveis;
    t.falhas += r.qtdFalhas;
    t.desvios += r.desvios ? r.desvios.length : 0;
  }
  const porTipoEquipamento = Object.values(byType)
    .map((t: any) => ({
      ...t,
      horasProgramadas: Number(t.horasProgramadas.toFixed(1)),
      horasCorretiva: Number(t.horasCorretiva.toFixed(2)),
      horasDisponiveis: Number(t.horasDisponiveis.toFixed(2)),
      dfPct:
        t.horasProgramadas > 0
          ? Number(((t.horasDisponiveis / t.horasProgramadas) * 100).toFixed(2))
          : 100,
      mttr: t.falhas > 0 ? Number((t.horasCorretiva / t.falhas).toFixed(2)) : 0,
      mtbf:
        t.falhas > 0
          ? Number((t.horasDisponiveis / t.falhas).toFixed(1))
          : Number(t.horasDisponiveis.toFixed(1)),
    }))
    .sort((a: any, b: any) => b.turnos - a.turnos);

  const byFront: Record<string, any> = {};
  for (const r of validRows) {
    if (!byFront[r.frenteServico]) {
      byFront[r.frenteServico] = {
        frente: r.frenteServico,
        turnos: 0,
        horasProgramadas: 0,
        horasCorretiva: 0,
        horasDisponiveis: 0,
        falhas: 0,
        desvios: 0,
      };
    }
    const f = byFront[r.frenteServico];
    f.turnos++;
    f.horasProgramadas += r.horasProgramadas;
    f.horasCorretiva += r.horasCorretiva;
    f.horasDisponiveis += r.horasDisponiveis;
    f.falhas += r.qtdFalhas;
    f.desvios += r.desvios ? r.desvios.length : 0;
  }
  const porFrente = Object.values(byFront)
    .map((f: any) => ({
      ...f,
      horasProgramadas: Number(f.horasProgramadas.toFixed(1)),
      horasCorretiva: Number(f.horasCorretiva.toFixed(2)),
      horasDisponiveis: Number(f.horasDisponiveis.toFixed(2)),
      dfPct:
        f.horasProgramadas > 0
          ? Number(((f.horasDisponiveis / f.horasProgramadas) * 100).toFixed(2))
          : 100,
    }))
    .sort((a: any, b: any) => b.turnos - a.turnos);

  const byMotivo: Record<string, any> = {};
  const ultimasCorretivas: any[] = [];
  const listaAtrasos: any[] = [];
  const listaTrocasReserva: any[] = [];

  for (const r of validRows) {
    if (r.houveTrocaEquipamento && r.placaReserva) {
      listaTrocasReserva.push({
        idRegistro: r.id,
        data: r.data,
        setor: r.setor,
        letra: r.letra || "-",
        placaPrincipal: r.placaPrincipal,
        placaReserva: r.placaReserva,
        equipamento: r.equipamentoNome,
        operador: r.operador,
        frente: r.frenteServico,
        dfPct: r.disponibilidadeFisica,
      });
    }

    if (r.statusApresentacao === "ATRASADO" || r.statusApresentacao === "NAO_APRESENTOU") {
      const minPerdidosAtraso =
        r.statusApresentacao === "NAO_APRESENTOU"
          ? Math.round((r.horasProgramadas || 10.5) * 60)
          : Number(r.atrasoMinutos || 0);
      listaAtrasos.push({
        idRegistro: r.id,
        data: r.data,
        setor: r.setor,
        letra: r.letra || "-",
        placa: r.placaPrincipal,
        placaReserva: r.placaReserva || null,
        equipamento: r.equipamentoNome,
        tipoEquipamento: r.tipoEquipamento,
        operador: r.operador,
        frente: r.frenteServico,
        statusApresentacao: r.statusApresentacao,
        horaProg: r.horarioProgramadoApresentacao || "07:00",
        horaReal: r.statusApresentacao === "NAO_APRESENTOU" ? "NÃO APRESENTOU" : r.horarioApresentacao || "07:00",
        atrasoMinutos: minPerdidosAtraso,
        horasPerdidas: Number((minPerdidosAtraso / 60).toFixed(2)),
        motivo: r.motivoAtrasoApresentacao || (r.statusApresentacao === "NAO_APRESENTOU" ? "Não Apresentou" : "Atraso no Início"),
        justificativa: r.justificativaApresentacao || "",
        dfPct: r.disponibilidadeFisica,
      });
    }

    // 1. Paradas / Corretivas registradas na lista
    for (const c of r.corretivas || []) {
      const m = c.motivo || "Manutenção Corretiva Geral";
      if (!byMotivo[m]) byMotivo[m] = { motivo: m, ocorrencias: 0, minutos: 0, horas: 0 };
      byMotivo[m].ocorrencias++;
      byMotivo[m].minutos += c.duracaoMin || 0;
      byMotivo[m].horas = Number((byMotivo[m].minutos / 60).toFixed(2));
      const localTipo =
        c.localTipo ||
        (c.localParada &&
        (c.localParada.toUpperCase().includes("BASE") ||
          c.localParada.toUpperCase().includes("OFICINA") ||
          c.localParada.toUpperCase().includes("GARAGEM"))
          ? "BASE"
          : "AREA");
      ultimasCorretivas.push({
        idRegistro: r.id,
        paradaId: c.paradaId,
        data: r.data,
        letra: r.letra || "B",
        area: r.area || (r.setor === "TPM" ? "TPM" : "MINÉRIO"),
        placa: r.placaPrincipal,
        placaReserva: r.placaReserva || null,
        equipamento: r.equipamentoNome,
        tipoEquipamento: r.tipoEquipamento,
        operador: r.operador,
        frente: r.frenteServico,
        localTipo,
        localParada: c.localParada || r.frenteServico,
        localRetorno: c.localRetorno || "",
        inicio: c.inicio,
        fim: c.fim,
        duracaoMin: c.duracaoMin || 0,
        duracaoHoras: Number(((c.duracaoMin || 0) / 60).toFixed(2)),
        motivo: m,
        solucao: c.solucao || "",
        tipoEvento: "CORRETIVA",
        emAberto: c.emAberto,
      });
    }

    // 2. Atraso na apresentação de início de turno (quando não coberto por uma corretiva já lançada)
    if (r.statusApresentacao === "ATRASADO" && (r.atrasoMinutos || 0) > 0) {
      const mProg = timeToMinutes(r.horarioProgramadoApresentacao) ?? 7 * 60;
      const mReal = timeToMinutes(r.horarioApresentacao);
      const jaCoberto = (r.corretivas || []).some((c) => {
        const cIni = timeToMinutes(c.inicio);
        const cFim = !c.emAberto && /^\d{2}:\d{2}$/.test(c.fim) ? timeToMinutes(c.fim) : null;
        if (cIni === null) return false;
        if (cFim !== null && mReal !== null) {
          return Math.abs(cIni - mProg) <= 5 && Math.abs(cFim - mReal) <= 5;
        }
        return Math.abs(cIni - mProg) <= 5;
      });
      if (!jaCoberto) {
        const m = r.motivoAtrasoApresentacao
          ? `${r.motivoAtrasoApresentacao}${r.justificativaApresentacao ? " (" + r.justificativaApresentacao + ")" : ""}`
          : "Atraso na Apresentação (Início do Turno)";
        if (!byMotivo[m]) byMotivo[m] = { motivo: m, ocorrencias: 0, minutos: 0, horas: 0 };
        byMotivo[m].ocorrencias++;
        byMotivo[m].minutos += r.atrasoMinutos;
        byMotivo[m].horas = Number((byMotivo[m].minutos / 60).toFixed(2));
        const motivoUp = (r.motivoAtrasoApresentacao || "").toUpperCase();
        const isBase =
          motivoUp.includes("CORRETIVA") ||
          motivoUp.includes("MANUTENÇÃO") ||
          motivoUp.includes("RESERVA") ||
          motivoUp.includes("BASE");
        ultimasCorretivas.push({
          idRegistro: r.id,
          paradaId: 0,
          data: r.data,
          letra: r.letra || "B",
          area: r.area || (r.setor === "TPM" ? "TPM" : "MINÉRIO"),
          placa: r.placaPrincipal,
          placaReserva: r.placaReserva || null,
          equipamento: r.equipamentoNome,
          tipoEquipamento: r.tipoEquipamento,
          operador: r.operador,
          frente: r.frenteServico,
          localTipo: isBase ? "BASE" : "AREA",
          localParada: isBase ? "BASE / INÍCIO DO TURNO" : `INÍCIO / ${r.frenteServico}`,
          localRetorno: r.frenteServico,
          inicio: r.horarioProgramadoApresentacao || "07:00",
          fim: r.horarioApresentacao || "07:00",
          duracaoMin: r.atrasoMinutos || 0,
          duracaoHoras: Number(((r.atrasoMinutos || 0) / 60).toFixed(2)),
          motivo: m,
          solucao: `Apresentou às ${r.horarioApresentacao || "07:00"}`,
          tipoEvento: "ATRASO_INICIO",
          emAberto: false,
        });
      }
    } else if (r.statusApresentacao === "NAO_APRESENTOU") {
      const m = r.motivoAtrasoApresentacao
        ? `Não Apresentou: ${r.motivoAtrasoApresentacao}`
        : "Não Apresentou na Frente de Serviço";
      const minPerdidos = Math.round((r.horasProgramadas || 10.5) * 60);
      if (!byMotivo[m]) byMotivo[m] = { motivo: m, ocorrencias: 0, minutos: 0, horas: 0 };
      byMotivo[m].ocorrencias++;
      byMotivo[m].minutos += minPerdidos;
      byMotivo[m].horas = Number((byMotivo[m].minutos / 60).toFixed(2));
      ultimasCorretivas.push({
        idRegistro: r.id,
        paradaId: 0,
        data: r.data,
        letra: r.letra || "B",
        area: r.area || (r.setor === "TPM" ? "TPM" : "MINÉRIO"),
        placa: r.placaPrincipal,
        placaReserva: r.placaReserva || null,
        equipamento: r.equipamentoNome,
        tipoEquipamento: r.tipoEquipamento,
        operador: r.operador,
        frente: r.frenteServico,
        localTipo: "BASE",
        localParada: "BASE / NÃO APRESENTOU",
        localRetorno: "",
        inicio: r.horarioProgramadoApresentacao || "07:00",
        fim: "TURNO INTEGRAL",
        duracaoMin: minPerdidos,
        duracaoHoras: Number((minPerdidos / 60).toFixed(2)),
        motivo: m,
        solucao: r.justificativaApresentacao || "",
        tipoEvento: "NAO_APRESENTOU",
        emAberto: false,
      });
    }
  }
  const porMotivoCorretiva = Object.values(byMotivo).sort((a: any, b: any) => b.horas - a.horas);

  const bySolicitante: Record<string, number> = {};
  const listaDesvios: any[] = [];
  for (const r of validRows) {
    for (const d of r.desvios || []) {
      const sol = d.solicitante || "NÃO INFORMADO";
      bySolicitante[sol] = (bySolicitante[sol] || 0) + 1;
      listaDesvios.push({
        idRegistro: r.id,
        data: r.data,
        placa: r.placaPrincipal,
        placaReserva: r.placaReserva || null,
        equipamento: r.equipamentoNome,
        frenteOriginal: r.frenteServico,
        destino: d.destino,
        solicitante: sol,
        horario: d.horario,
        descricao: d.descricao,
      });
    }
  }
  const porSolicitanteDesvio = Object.entries(bySolicitante)
    .map(([solicitante, qtd]) => ({ solicitante, qtd }))
    .sort((a, b) => b.qtd - a.qtd);

  // ── Aderência por Linha de Atendimento (QQP / Demanda) & por Atendimento Individual ──
  const porAtendimento: any[] = [];
  const byLinhaMap: Record<string, any> = {};

  for (const r of validRows) {
    const resolved = resolveLinhaAtendimentoForRecord(r);
    const isNoite = String(r.horarioProgramadoApresentacao || "07:00") >= "18:00";
    const periodoTurno = isNoite ? "NOITE" : "DIA";
    const minProg = Math.round((r.horasProgramadas || 10.5) * 60);
    const minPerd = Math.min(minProg, Math.max(0, Number(r.minutosCorretiva) || 0));
    const minAtend = Math.max(0, minProg - minPerd);
    const aderenciaAtendPct =
      minProg > 0 ? Number(((minAtend / minProg) * 100).toFixed(2)) : 100;

    const naoAtendido = r.statusApresentacao === "NAO_APRESENTOU";
    const pleno100 = !naoAtendido && minPerd === 0 && r.statusApresentacao !== "ATRASADO";
    const classificacaoAtendimento: "PLENO_100" | "PARCIAL" | "NAO_ATENDIDO" = naoAtendido
      ? "NAO_ATENDIDO"
      : pleno100
      ? "PLENO_100"
      : "PARCIAL";

    const placaEfetiva =
      r.placaReserva && String(r.placaReserva).trim() !== ""
        ? String(r.placaReserva).trim().toUpperCase()
        : String(r.placaPrincipal || "S/PLACA").trim().toUpperCase();

    let resumoOcorrencia = "Atendimento 100% integral";
    if (naoAtendido) {
      resumoOcorrencia = r.motivoAtrasoApresentacao
        ? `Não atendido: ${r.motivoAtrasoApresentacao}`
        : "Não se apresentou na frente";
    } else if ((r.corretivas || []).length > 0) {
      const ultC = r.corretivas[r.corretivas.length - 1];
      resumoOcorrencia = `${r.corretivas.length} parada(s): ${ultC.motivo}${
        ultC.emAberto ? " [EM ABERTO]" : ""
      }`;
    } else if (r.statusApresentacao === "ATRASADO") {
      resumoOcorrencia = `Atraso início (+${r.atrasoMinutos || 0} min): ${
        r.motivoAtrasoApresentacao || "Apresentação"
      }`;
    }

    porAtendimento.push({
      id: r.id,
      data: r.data,
      periodoTurno,
      letra: r.letra || "-",
      setor: resolved.setor,
      modalidade: resolved.modalidade,
      linhaKey: resolved.linhaKey,
      linhaNome: resolved.linhaNome,
      tagContrato: resolved.tagContrato,
      ordemServico: r.ordemServico || "-",
      frenteServico: r.frenteServico || "Operação Geral",
      tipoEquipamento: r.tipoEquipamento,
      placaTitular: r.placaPrincipal || "S/PLACA",
      placaReserva: r.placaReserva || null,
      placaAtendimento: placaEfetiva,
      houveTrocaReserva: Boolean(r.houveTrocaEquipamento && r.placaReserva),
      operador: r.operador || "NÃO INFORMADO",
      horarioProgramado: r.horarioProgramadoApresentacao || (isNoite ? "19:00" : "07:00"),
      horarioApresentacao:
        naoAtendido ? "NÃO APRESENTOU" : r.horarioApresentacao || (isNoite ? "19:00" : "07:00"),
      statusApresentacao: r.statusApresentacao,
      atrasoMinutos: r.atrasoMinutos || 0,
      horasProgramadas: Number((minProg / 60).toFixed(2)),
      horasAtendidas: Number((minAtend / 60).toFixed(2)),
      horasPerdidas: Number((minPerd / 60).toFixed(2)),
      aderenciaPct: aderenciaAtendPct,
      qtdFalhas: r.qtdFalhas || 0,
      temParadaAberta: Boolean(r.temParadaAberta),
      classificacaoAtendimento,
      resumoOcorrencia,
    });

    if (!byLinhaMap[resolved.linhaKey]) {
      byLinhaMap[resolved.linhaKey] = {
        linhaKey: resolved.linhaKey,
        linhaNome: resolved.linhaNome,
        tagContrato: resolved.tagContrato,
        ordemContrato: resolved.ordemContrato,
        modalidade: resolved.modalidade,
        setor: resolved.setor,
        tipoEquipamento: r.tipoEquipamento,
        regimeHoras: resolved.regimeHoras || r.regimeHoras || 12,
        totalAtendimentos: 0,
        atendimentosRealizados: 0,
        atendimentosPlenos: 0,
        atendimentosParciais: 0,
        atendimentosNaoAtendidos: 0,
        atendimentosDia: 0,
        atendimentosNoite: 0,
        minProgTotal: 0,
        minAtendTotal: 0,
        minPerdTotal: 0,
        falhas: 0,
        paradasAbertas: 0,
        desvios: 0,
        trocasReserva: 0,
        placasCountMap: {} as Record<string, { placa: string; atendimentos: number; comoReserva: boolean }>,
        frentesSet: new Set<string>(),
        ultimoIdRegistro: r.id,
        ultimoIdComParada: null as number | null,
        ultimaData: r.data,
      };
    }

    const ln = byLinhaMap[resolved.linhaKey];
    ln.totalAtendimentos++;
    if (!naoAtendido) ln.atendimentosRealizados++;
    if (classificacaoAtendimento === "PLENO_100") ln.atendimentosPlenos++;
    else if (classificacaoAtendimento === "PARCIAL") ln.atendimentosParciais++;
    else ln.atendimentosNaoAtendidos++;

    if (isNoite) ln.atendimentosNoite++;
    else ln.atendimentosDia++;

    ln.minProgTotal += minProg;
    ln.minAtendTotal += minAtend;
    ln.minPerdTotal += minPerd;
    ln.falhas += r.qtdFalhas || 0;
    ln.desvios += r.desvios ? r.desvios.length : 0;
    if (r.houveTrocaEquipamento && r.placaReserva) ln.trocasReserva++;
    if (r.temParadaAberta) {
      ln.paradasAbertas++;
      ln.ultimoIdComParada = r.id;
    } else if ((r.qtdFalhas || 0) > 0 && !ln.ultimoIdComParada) {
      ln.ultimoIdComParada = r.id;
    }

    if (placaEfetiva && placaEfetiva !== "S/PLACA" && placaEfetiva !== "A DEFINIR") {
      if (!ln.placasCountMap[placaEfetiva]) {
        ln.placasCountMap[placaEfetiva] = {
          placa: placaEfetiva,
          atendimentos: 0,
          comoReserva: Boolean(r.houveTrocaEquipamento && r.placaReserva),
        };
      }
      ln.placasCountMap[placaEfetiva].atendimentos++;
      if (r.houveTrocaEquipamento && r.placaReserva) {
        ln.placasCountMap[placaEfetiva].comoReserva = true;
      }
    }

    if (r.frenteServico) ln.frentesSet.add(r.frenteServico);
    if (r.data >= ln.ultimaData) {
      ln.ultimaData = r.data;
      ln.ultimoIdRegistro = r.id;
    }
  }

  const porLinhaAtendimento = Object.values(byLinhaMap)
    .map((ln: any) => {
      const placasDistintas = Object.values(ln.placasCountMap).sort(
        (a: any, b: any) => b.atendimentos - a.atendimentos
      );
      const aderenciaHorasPct =
        ln.minProgTotal > 0
          ? Number(((ln.minAtendTotal / ln.minProgTotal) * 100).toFixed(2))
          : 100;
      const taxaCumprimentoPct =
        ln.totalAtendimentos > 0
          ? Number(((ln.atendimentosRealizados / ln.totalAtendimentos) * 100).toFixed(1))
          : 100;
      const taxaPlenosPct =
        ln.totalAtendimentos > 0
          ? Number(((ln.atendimentosPlenos / ln.totalAtendimentos) * 100).toFixed(1))
          : 100;

      return {
        linhaKey: ln.linhaKey,
        linhaNome: ln.linhaNome,
        tagContrato: ln.tagContrato,
        ordemContrato: ln.ordemContrato,
        modalidade: ln.modalidade,
        setor: ln.setor,
        tipoEquipamento: ln.tipoEquipamento,
        regimeHoras: ln.regimeHoras,
        totalAtendimentos: ln.totalAtendimentos,
        atendimentosRealizados: ln.atendimentosRealizados,
        atendimentosPlenos: ln.atendimentosPlenos,
        atendimentosParciais: ln.atendimentosParciais,
        atendimentosNaoAtendidos: ln.atendimentosNaoAtendidos,
        atendimentosDia: ln.atendimentosDia,
        atendimentosNoite: ln.atendimentosNoite,
        horasProgramadas: Number((ln.minProgTotal / 60).toFixed(1)),
        horasAtendidas: Number((ln.minAtendTotal / 60).toFixed(2)),
        horasPerdidas: Number((ln.minPerdTotal / 60).toFixed(2)),
        aderenciaHorasPct,
        taxaCumprimentoPct,
        taxaPlenosPct,
        falhas: ln.falhas,
        paradasAbertas: ln.paradasAbertas,
        desvios: ln.desvios,
        trocasReserva: ln.trocasReserva,
        placasDistintas,
        frentesAtendidas: Array.from(ln.frentesSet),
        ultimoIdRegistro: ln.ultimoIdRegistro,
        ultimoIdComParada: ln.ultimoIdComParada,
      };
    })
    .sort((a: any, b: any) => {
      if (a.aderenciaHorasPct !== b.aderenciaHorasPct) {
        return a.aderenciaHorasPct - b.aderenciaHorasPct;
      }
      return b.totalAtendimentos - a.totalAtendimentos;
    });

  porAtendimento.sort((a, b) => {
    if (a.temParadaAberta !== b.temParadaAberta) return a.temParadaAberta ? -1 : 1;
    if (a.data !== b.data) return b.data.localeCompare(a.data);
    return a.aderenciaPct - b.aderenciaPct;
  });

  const totalAtendRealizados = porAtendimento.filter(
    (a) => a.classificacaoAtendimento !== "NAO_ATENDIDO"
  ).length;
  const totalAtendPlenos = porAtendimento.filter(
    (a) => a.classificacaoAtendimento === "PLENO_100"
  ).length;
  const totalAtendParciais = porAtendimento.filter(
    (a) => a.classificacaoAtendimento === "PARCIAL"
  ).length;
  const totalAtendNaoAtendidos = porAtendimento.filter(
    (a) => a.classificacaoAtendimento === "NAO_ATENDIDO"
  ).length;

  const resumoAtendimento = {
    totalLinhasAtivas: porLinhaAtendimento.length,
    linhasDentroMeta: porLinhaAtendimento.filter((l: any) => l.aderenciaHorasPct >= 95).length,
    linhasAbaixoMeta: porLinhaAtendimento.filter((l: any) => l.aderenciaHorasPct < 95).length,
    linhasMultiplasPlacas: porLinhaAtendimento.filter(
      (l: any) => l.placasDistintas.length > 1 || l.trocasReserva > 0
    ).length,
    totalAtendimentos: porAtendimento.length,
    atendimentosRealizados: totalAtendRealizados,
    atendimentosPlenos: totalAtendPlenos,
    atendimentosParciais: totalAtendParciais,
    atendimentosNaoAtendidos: totalAtendNaoAtendidos,
    aderenciaHorasGlobalPct: disponibilidadeFisicaExata,
    taxaCumprimentoGlobalPct:
      porAtendimento.length > 0
        ? Number(((totalAtendRealizados / porAtendimento.length) * 100).toFixed(1))
        : 100,
    taxaPlenosGlobalPct:
      porAtendimento.length > 0
        ? Number(((totalAtendPlenos / porAtendimento.length) * 100).toFixed(1))
        : 100,
  };

  return {
    kpis: {
      totalTurnos,
      horasProgramadas,
      horasDisponiveis: Number((totalMinutosDisponiveis / 60).toFixed(2)),
      horasCorretiva: Number((totalMinutosCorretiva / 60).toFixed(2)),
      disponibilidadeFisica: disponibilidadeFisicaExata,
      totalFalhas,
      paradasEmAbertoCount: paradasEmAberto.length,
      mttrHoras,
      mtbfHoras,
      taxaPontualidade,
      turnosPontuais,
      turnosAtrasados,
      turnosNaoApresentou,
      turnosAguardandoApres,
      totalDesvios,
      totalTrocasReserva,
      totalAlmocos,
    },
    resumoAtendimento,
    porLinhaAtendimento,
    porAtendimento,
    paradasEmAberto: paradasEmAberto.sort((a, b) => b.data.localeCompare(a.data)),
    evolucaoDiaria,
    porPlaca,
    porTipoEquipamento,
    porFrente,
    porMotivoCorretiva,
    ultimasCorretivas: ultimasCorretivas.sort((a, b) => b.data.localeCompare(a.data)),
    listaAtrasos: listaAtrasos.sort((a, b) => b.data.localeCompare(a.data)),
    listaTrocasReserva: listaTrocasReserva.sort((a, b) => b.data.localeCompare(a.data)),
    porSolicitanteDesvio,
    listaDesvios: listaDesvios.sort((a, b) => b.data.localeCompare(a.data)),
  };
}

export function computeCorretivasDiaData(registros: RegistroOperacional[], dataSel: string) {
  const registrosDia = registros.filter((r) => r.data === dataSel);
  const totalEquipamentos = Math.max(registrosDia.length, 41);
  const minutosPorEquipamento = 10.5 * 60;
  const totalMinutosContratados = totalEquipamentos * minutosPorEquipamento;

  const listaCorretivas: any[] = [];
  let totalMinutosPerdidos = 0;
  let paradasBase = 0;
  let paradasArea = 0;
  let paradasAbertas = 0;

  const formatHms = (m: number) => {
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    return `${hh}:${mm}:00`;
  };

  for (const r of registrosDia) {
    const vinculoLinha = inspectLinhaEquipamentoAtendimento(r, registrosDia);
    // 1. Paradas / Corretivas registradas durante o turno
    for (const c of r.corretivas || []) {
      const dur = Number(c.duracaoMin) || 0;
      totalMinutosPerdidos += dur;
      const localTipo =
        c.localTipo ||
        (c.localParada &&
        (c.localParada.toUpperCase().includes("BASE") ||
          c.localParada.toUpperCase().includes("OFICINA") ||
          c.localParada.toUpperCase().includes("GARAGEM"))
          ? "BASE"
          : "AREA");
      if (localTipo === "BASE") paradasBase++;
      else paradasArea++;
      if (c.emAberto) paradasAbertas++;

      const hIni = String(c.inicio || "07:00").padStart(5, "0");
      const hFim = c.emAberto
        ? "EM ABERTO"
        : c.fim
        ? String(c.fim).padStart(5, "0")
        : "EM ABERTO";

      listaCorretivas.push({
        idRegistro: r.id,
        paradaId: c.paradaId,
        data: r.data,
        placa: r.placaPrincipal,
        placaReserva: r.placaReserva || null,
        placaTitularContrato: vinculoLinha.placaTitularContrato,
        linhaAtendimento: vinculoLinha.linhaNome,
        tipoEquipamento: r.tipoEquipamento,
        equipamentoNome: r.equipamentoNome,
        motorista: r.operador,
        letra: r.letra || "B",
        area: r.area || (r.setor === "TPM" ? "TPM" : "MINÉRIO"),
        servico: c.servico || c.motivo || "MANUTENÇÃO GERAL",
        tipoManutencao: c.tipoManutencao || c.motivo || "CORRETIVA",
        inicio: `${hIni}:00`,
        liberacao: c.emAberto ? "EM ABERTO" : `${hFim}:00`,
        duracaoMin: dur,
        horasPerdidas: formatHms(dur),
        localTipo,
        localParada: c.localParada || (localTipo === "BASE" ? "BASE / OFICINA" : "ÁREA OPERACIONAL"),
        solucao: c.solucao || "",
        emAberto: Boolean(c.emAberto),
      });
    }

    // 2. Atraso no início do atendimento (Apresentação na Frente com Atraso) ou Não Apresentação
    if (r.statusApresentacao === "ATRASADO" && (r.atrasoMinutos || 0) > 0) {
      const mProg = timeToMinutes(r.horarioProgramadoApresentacao) ?? 7 * 60;
      const mReal = timeToMinutes(r.horarioApresentacao);
      const jaCoberto = (r.corretivas || []).some((c) => {
        const cIni = timeToMinutes(c.inicio);
        const cFim = !c.emAberto && /^\d{2}:\d{2}$/.test(c.fim) ? timeToMinutes(c.fim) : null;
        if (cIni === null) return false;
        if (cFim !== null && mReal !== null) {
          return Math.abs(cIni - mProg) <= 5 && Math.abs(cFim - mReal) <= 5;
        }
        return Math.abs(cIni - mProg) <= 5;
      });

      if (!jaCoberto) {
        const dur = Number(r.atrasoMinutos) || 0;
        totalMinutosPerdidos += dur;
        const motivoUpper = (r.motivoAtrasoApresentacao || "").toUpperCase();
        const isBase =
          motivoUpper.includes("CORRETIVA") ||
          motivoUpper.includes("MANUTENÇÃO") ||
          motivoUpper.includes("RESERVA") ||
          motivoUpper.includes("BASE");
        const localTipo: "BASE" | "AREA" = isBase ? "BASE" : "AREA";
        if (localTipo === "BASE") paradasBase++;
        else paradasArea++;

        const hIni = String(r.horarioProgramadoApresentacao || "07:00").padStart(5, "0");
        const hFim = String(r.horarioApresentacao || "07:00").padStart(5, "0");
        const servicoLabel = r.justificativaApresentacao
          ? `${r.justificativaApresentacao.toUpperCase()} (${r.motivoAtrasoApresentacao || "ATRASO INÍCIO"})`
          : (r.motivoAtrasoApresentacao || "ATRASO NA APRESENTAÇÃO").toUpperCase();

        listaCorretivas.push({
          idRegistro: r.id,
          paradaId: 0,
          data: r.data,
          placa: r.placaPrincipal,
          placaReserva: r.placaReserva || null,
          placaTitularContrato: vinculoLinha.placaTitularContrato,
          linhaAtendimento: vinculoLinha.linhaNome,
          tipoEquipamento: r.tipoEquipamento,
          equipamentoNome: r.equipamentoNome,
          motorista: r.operador,
          letra: r.letra || "B",
          area: r.area || (r.setor === "TPM" ? "TPM" : "MINÉRIO"),
          servico: servicoLabel,
          tipoManutencao: (r.motivoAtrasoApresentacao || "ATRASO NO INÍCIO DO TURNO").toUpperCase(),
          inicio: `${hIni}:00`,
          liberacao: `${hFim}:00`,
          duracaoMin: dur,
          horasPerdidas: formatHms(dur),
          localTipo,
          localParada: isBase ? "BASE / INÍCIO DO TURNO" : `APRESENTAÇÃO / ${r.frenteServico}`,
          solucao: `Apresentou na frente às ${hFim}`,
          emAberto: false,
        });
      }
    } else if (r.statusApresentacao === "NAO_APRESENTOU") {
      const dur = Math.round(minutosPorEquipamento);
      totalMinutosPerdidos += dur;
      paradasBase++;
      const hIni = String(r.horarioProgramadoApresentacao || "07:00").padStart(5, "0");
      const servicoLabel = r.justificativaApresentacao
        ? `${r.justificativaApresentacao.toUpperCase()} (${r.motivoAtrasoApresentacao || "NÃO APRESENTOU"})`
        : (r.motivoAtrasoApresentacao || "NÃO SE APRESENTOU NA FRENTE").toUpperCase();

      listaCorretivas.push({
        idRegistro: r.id,
        paradaId: 0,
        data: r.data,
        placa: r.placaPrincipal,
        placaReserva: r.placaReserva || null,
        placaTitularContrato: vinculoLinha.placaTitularContrato,
        linhaAtendimento: vinculoLinha.linhaNome,
        tipoEquipamento: r.tipoEquipamento,
        equipamentoNome: r.equipamentoNome,
        motorista: r.operador,
        letra: r.letra || "B",
        area: r.area || (r.setor === "TPM" ? "TPM" : "MINÉRIO"),
        servico: servicoLabel,
        tipoManutencao: "NÃO APRESENTAÇÃO / INDISPONÍVEL",
        inicio: `${hIni}:00`,
        liberacao: "NÃO APRESENTOU",
        duracaoMin: dur,
        horasPerdidas: formatHms(dur),
        localTipo: "BASE",
        localParada: "BASE / NÃO APRESENTOU",
        solucao: r.justificativaApresentacao || "",
        emAberto: false,
      });
    }
  }

  const totalMinutosAtendimento = Math.max(0, totalMinutosContratados - totalMinutosPerdidos);
  const aderenciaPct =
    totalMinutosContratados > 0
      ? Number(((totalMinutosAtendimento / totalMinutosContratados) * 100).toFixed(2))
      : 100;

  return {
    resumo: {
      periodo: dataSel,
      totalEquipamentos,
      horaPorEquipamento: "10:30:00",
      totalHorasContratadas: formatHms(totalMinutosContratados),
      totalHorasPerdidas: formatHms(totalMinutosPerdidos),
      totalHorasAtendimento: formatHms(totalMinutosAtendimento),
      aderenciaPct,
      metaAderenciaPct: 95.0,
      dentroDaMeta: aderenciaPct >= 95.0,
      totalCorretivas: listaCorretivas.length,
      paradasBase,
      paradasArea,
      paradasAbertas,
      equipamentosOperandoNormal: totalEquipamentos - paradasAbertas,
    },
    corretivas: listaCorretivas,
  };
}

// ── Hybrid API Wrapper (calls /api/... first, falls back to client store + localStorage/Supabase) ──
export async function fetchMeta(): Promise<MetaOptions> {
  try {
    const res = await fetch("/api/meta");
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      return await res.json();
    }
  } catch {}

  const { registros, cadastros } = await ensureMemoryStore();
  const datas = [...new Set(registros.map((r) => r.data))].sort();
  const tipos = [
    ...new Set(
      [
        ...registros.map((r) => r.tipoEquipamento),
        ...(cadastros.equipamentos || []).map((e) => e.tipoEquipamento),
      ].filter(Boolean)
    ),
  ].sort();
  const placas = [
    ...new Set(
      [
        ...registros.map((r) => r.placaPrincipal),
        ...(cadastros.equipamentos || []).map((e) => e.placa),
      ].filter((p) => p && p !== "S/PLACA")
    ),
  ].sort();
  const frentes = [
    ...new Set(
      [
        ...registros.map((r) => r.frenteServico),
        ...(cadastros.locais || []).map((l) => l.nome),
      ].filter(Boolean)
    ),
  ].sort();
  const setores = [
    ...new Set(
      [
        ...registros.map((r) => r.setor),
        ...(cadastros.equipamentos || []).map((e) => e.setor),
        ...(cadastros.locais || []).map((l) => l.setor),
      ].filter(Boolean)
    ),
  ].sort();
  const operadores = [
    ...new Set(
      [
        ...registros.map((r) => r.operador),
        ...(cadastros.operadores || []).map((o) => o.nome),
      ].filter((o) => o && o !== "NÃO INFORMADO" && o !== "SEM OPERADOR")
    ),
  ].sort();
  const servicos = [...new Set((cadastros.servicos || []).map((s) => s.nome))].sort();
  const justificativas = [
    ...new Set((cadastros.justificativas || []).map((j) => j.motivo)),
  ].sort();

  return {
    dataMin: datas[0] || "2026-07-14",
    dataMax: datas[datas.length - 1] || "2026-11-16",
    datas,
    tipos,
    placas,
    frentes,
    setores,
    operadores,
    servicos,
    justificativas,
  };
}

export async function fetchAnalytics(query: Record<string, string>) {
  const qs = new URLSearchParams(query).toString();
  try {
    const res = await fetch(`/api/analytics?${qs}`);
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const json = await res.json();
      if (Array.isArray(json?.porLinhaAtendimento)) {
        return json;
      }
    }
  } catch {}

  const { registros } = await ensureMemoryStore();
  const filtered = filterRegistrosList(registros, query);
  return computeAnalyticsData(filtered);
}

// ============================================================================
// CÁLCULO MENSAL DE ADERÊNCIA CCO POR LINHA DE ATENDIMENTO (CICLO 21 A 20)
// Espelho 1:1 da aba DF / Memória de Cálculo da Medição Porto usando as perdas
// lançadas no CCO (Corretivas, Manutenção, Atrasos, Desvios e Faltas).
// Também preparado para conciliação direta futura dentro do módulo Medição Porto!
// ============================================================================

export interface CcoPerdaDetalheItem {
  idRegistro: number;
  paradaId?: number;
  data: string;
  tipoPerda: "CORRETIVA_MANUT" | "ATRASO_APRESENTACAO" | "NAO_APRESENTOU";
  placa: string;
  placaReserva?: string | null;
  operador: string;
  frenteServico: string;
  inicio: string;
  fim: string;
  duracaoMin: number;
  motivo: string;
  localParada: string;
  emAberto: boolean;
}

export interface CcoDfMensalLinhaRow {
  ordem: number;
  tipoQqp: string; // Ex: BUSATO_MINI CARREGADEIRA 226B - MFE - TERCEIROS_01
  linhaNome: string; // Ex: MINI CARREGADEIRA 226B - MFE_01
  grupo: string; // Ex: MINI CARREGADEIRA 226B
  frente: "MFE" | "TPM";
  turnoMemoria: "12h" | "24h";
  regimeDf: "12h" | "24h";
  placaTitularPadrao: string;
  placaReservaPadrao?: string;
  placasRodaramCco: { placa: string; turnos: number; comoReserva: boolean }[];
  horasDiaMin: number; // 630 (10:30)
  horaPrevistaMesMin: number; // AW: Hora Programada / Prevista no Mês
  possoPerder5PctMin: number; // AU: Hora que posso perder na aderência (5% p/ manter 95%)
  possoPerder10PctMin: number; // AV: Limite 10% (90%)
  jaPerdiCcoMin: number; // AJ: Quanto já perdi no CCO no ciclo
  minCorretivaManut: number;
  minAtrasoInicio: number;
  minNaoAtendido: number;
  saldoPossoPerder95Min: number; // AM: AU - AJ (positivo = folga; negativo = estourou 5%)
  horasRestantesMesMin: number; // AP: AW - AJ (Horas Efetivas Mês)
  saldoLimite95Ratio: number; // AQ: AM / AU
  aderenciaCcoRatio: number; // AS / G: AP / AW (Minha Aderência %)
  taxaAtendimentoRatio: number; // J da Memória: =IF(AS>=0.95, 1, AS)
  turnosApontadosCco: number;
  qtdEventosPerda: number;
  qtdDesviosRota: number;
  paradasAbertasCount: number;
  ultimoIdRegistro: number | null;
  ultimoIdComParada: number | null;
  perdasPorDiaMin: Record<string, number>;
  eventosPerda: CcoPerdaDetalheItem[];
}

export interface CcoDfMensalCycleResult {
  cycle: MedicaoCycle;
  diasMedicao: number;
  horasTurnoMin: number;
  preventivaMfeMin: number;
  preventivaTpmMin: number;
  rows: CcoDfMensalLinhaRow[];
  mediaAderenciaCcoRatio: number;
  mediaTaxaAtendimentoRatio: number;
  totalPrevistoMesMin: number;
  totalPossoPerder5PctMin: number;
  totalJaPerdiCcoMin: number;
  totalSaldoPossoPerder95Min: number;
  totalRestanteMesMin: number;
  linhasAcima95Count: number;
  linhasAbaixo95Count: number;
  linhasComParadaAbertaCount: number;
  totalTurnosCicloCco: number;
  ccoAderenciaByQqp: Record<string, number>;
}

export async function fetchCcoDfMensalCiclo(
  requestedCycleKey?: string
): Promise<CcoDfMensalCycleResult> {
  const { registros } = await ensureMemoryStore();
  const validAll = registros.filter((r) => r.statusCodigo !== "CANCELADA");

  let targetKey = requestedCycleKey || "";
  if (!targetKey || targetKey === "AUTO") {
    const currentKey = getCurrentPortoCycle().key;
    const currentCycle = getCycleByKey(currentKey);
    const hasInCurrent = validAll.some(
      (r) => r.data >= currentCycle.startIso && r.data <= currentCycle.endIso
    );
    if (hasInCurrent || validAll.length === 0) {
      targetKey = currentKey;
    } else {
      const latestDate = validAll.reduce((m, r) => (r.data > m ? r.data : m), "");
      targetKey = latestDate ? getCycleKeyForDate(latestDate) : currentKey;
    }
  }

  const cycle = getCycleByKey(targetKey);
  const medicaoPayload = await loadCycleData(cycle.key);
  const dfParams = medicaoPayload?.dfParams || {
    horasTurnoMin: 630,
    preventivaMfeMin: 240,
    preventivaTpmMin: 240,
    fonteAderenciaMemoria: "BUSATO" as const,
  };

  const diasMedicao =
    dfParams.diasMedicaoOverride && dfParams.diasMedicaoOverride > 0
      ? dfParams.diasMedicaoOverride
      : cycle.totalDays;
  const horasTurnoMin = dfParams.horasTurnoMin || 630;
  const preventivaMfeMin = dfParams.preventivaMfeMin ?? 240;
  const preventivaTpmMin = dfParams.preventivaTpmMin ?? 240;

  const cycleRecords = validAll.filter(
    (r) => r.data >= cycle.startIso && r.data <= cycle.endIso
  );

  // Agrupa os registros do CCO do ciclo pela TAG contratual (tipoQqp)
  const recordsByQqp = new Map<string, RegistroOperacional[]>();
  const extraHabitualTags: string[] = [];

  for (const r of cycleRecords) {
    const resolved = resolveLinhaAtendimentoForRecord(r);
    if (resolved.modalidade === "EVENTUAL" || !resolved.tagContrato) continue;
    const qqpKey = resolved.tagContrato.trim().toUpperCase();
    const list = recordsByQqp.get(qqpKey) || [];
    list.push(r);
    recordsByQqp.set(qqpKey, list);
    if (resolved.ordemContrato > 34) {
      extraHabitualTags.push(resolved.tagContrato);
    }
  }

  const catalog = buildEffectiveCatalog(medicaoPayload?.qqpOverrides || {}, extraHabitualTags);

  // Mapa auxiliar de placa titular padrão
  const plateSpecByTag = new Map<string, ContractualLineSpec>();
  for (const spec of CONTRACTUAL_SERVICE_LINES) {
    plateSpecByTag.set(spec.tagContrato.trim().toUpperCase(), spec);
  }

  const ccoAderenciaByQqp: Record<string, number> = {};

  const rows: CcoDfMensalLinhaRow[] = catalog.map((item) => {
    const qqpUpper = item.tipoQqp.trim().toUpperCase();
    const spec = plateSpecByTag.get(qqpUpper);
    const linhaNome = cleanContractLineLabel(item.tipoQqp);
    const preventivaMin = item.frente === "TPM" ? preventivaTpmMin : preventivaMfeMin;
    const mult = item.regimeDf === "24h" ? 2 : 1;

    // Mesma fórmula exata da aba DF / Memória de Cálculo da Medição Porto:
    // AW = (DiasCiclo * 10:30 * mult) - Preventiva (04:00)
    const horaPrevistaMesMin = Math.max(60, diasMedicao * horasTurnoMin * mult - preventivaMin);
    const possoPerder5PctMin = Math.round(0.05 * horaPrevistaMesMin);
    const possoPerder10PctMin = Math.round(0.10 * horaPrevistaMesMin);

    const recs = recordsByQqp.get(qqpUpper) || [];
    const perdasPorDiaMin: Record<string, number> = {};
    const placasMap: Record<string, { placa: string; turnos: number; comoReserva: boolean }> = {};
    const eventosPerda: CcoPerdaDetalheItem[] = [];

    let jaPerdiCcoMin = 0;
    let minCorretivaManut = 0;
    let minAtrasoInicio = 0;
    let minNaoAtendido = 0;
    let qtdDesviosRota = 0;
    let paradasAbertasCount = 0;
    let ultimoIdRegistro: number | null = null;
    let ultimoIdComParada: number | null = null;
    let ultimaData = "";

    for (const r of recs) {
      const minProgTurno = Math.round((r.horasProgramadas || 10.5) * 60);
      const perdaTurnoMin = Math.min(minProgTurno, Math.max(0, Number(r.minutosCorretiva) || 0));
      jaPerdiCcoMin += perdaTurnoMin;

      if (r.data && perdaTurnoMin > 0) {
        perdasPorDiaMin[r.data] = (perdasPorDiaMin[r.data] || 0) + perdaTurnoMin;
      }

      qtdDesviosRota += r.desvios ? r.desvios.length : 0;

      const placaEfetiva =
        r.placaReserva && String(r.placaReserva).trim() !== ""
          ? String(r.placaReserva).trim().toUpperCase()
          : String(r.placaPrincipal || "").trim().toUpperCase();

      if (placaEfetiva && placaEfetiva !== "S/PLACA" && placaEfetiva !== "A DEFINIR") {
        if (!placasMap[placaEfetiva]) {
          placasMap[placaEfetiva] = {
            placa: placaEfetiva,
            turnos: 0,
            comoReserva: Boolean(r.houveTrocaEquipamento && r.placaReserva),
          };
        }
        placasMap[placaEfetiva].turnos++;
        if (r.houveTrocaEquipamento && r.placaReserva) {
          placasMap[placaEfetiva].comoReserva = true;
        }
      }

      if (r.data >= ultimaData) {
        ultimaData = r.data;
        ultimoIdRegistro = r.id;
      }

      if (r.statusApresentacao === "NAO_APRESENTOU") {
        minNaoAtendido += perdaTurnoMin;
        eventosPerda.push({
          idRegistro: r.id,
          data: r.data,
          tipoPerda: "NAO_APRESENTOU",
          placa: r.placaPrincipal || spec?.placaTitular || "-",
          placaReserva: r.placaReserva,
          operador: r.operador || "-",
          frenteServico: r.frenteServico || "-",
          inicio: r.horarioProgramadoApresentacao || "07:00",
          fim: "TURNO INTEGRAL",
          duracaoMin: perdaTurnoMin,
          motivo: r.motivoAtrasoApresentacao || "Não se apresentou na frente",
          localParada: "BASE / NÃO APRESENTOU",
          emAberto: false,
        });
      } else {
        let somaParadasTurno = 0;
        for (const c of r.corretivas || []) {
          const dur = Math.max(0, Number(c.duracaoMin) || 0);
          somaParadasTurno += dur;
          if (c.emAberto) {
            paradasAbertasCount++;
            ultimoIdComParada = r.id;
          } else if (!ultimoIdComParada && dur > 0) {
            ultimoIdComParada = r.id;
          }
          eventosPerda.push({
            idRegistro: r.id,
            paradaId: c.paradaId,
            data: r.data,
            tipoPerda: "CORRETIVA_MANUT",
            placa: r.placaPrincipal || spec?.placaTitular || "-",
            placaReserva: r.placaReserva,
            operador: r.operador || "-",
            frenteServico: r.frenteServico || "-",
            inicio: c.inicio || "07:00",
            fim: c.emAberto ? "EM ABERTO" : c.fim || "-",
            duracaoMin: dur,
            motivo: c.motivo || c.servico || "Manutenção Corretiva",
            localParada: c.localParada || r.frenteServico || "-",
            emAberto: Boolean(c.emAberto),
          });
        }
        const efetivoParada = Math.min(perdaTurnoMin, somaParadasTurno);
        const efetivoAtraso = Math.max(0, perdaTurnoMin - efetivoParada);
        minCorretivaManut += efetivoParada;
        minAtrasoInicio += efetivoAtraso;

        if (efetivoAtraso > 0) {
          eventosPerda.push({
            idRegistro: r.id,
            data: r.data,
            tipoPerda: "ATRASO_APRESENTACAO",
            placa: r.placaPrincipal || spec?.placaTitular || "-",
            placaReserva: r.placaReserva,
            operador: r.operador || "-",
            frenteServico: r.frenteServico || "-",
            inicio: r.horarioProgramadoApresentacao || "07:00",
            fim: r.horarioApresentacao || "07:00",
            duracaoMin: efetivoAtraso,
            motivo: r.motivoAtrasoApresentacao || "Atraso na apresentação",
            localParada: `APRESENTAÇÃO / ${r.frenteServico || "FRENTE"}`,
            emAberto: false,
          });
        }
      }
    }

    eventosPerda.sort((a, b) => {
      if (a.emAberto !== b.emAberto) return a.emAberto ? -1 : 1;
      return b.data.localeCompare(a.data);
    });

    const saldoPossoPerder95Min = possoPerder5PctMin - jaPerdiCcoMin;
    const horasRestantesMesMin = Math.max(0, horaPrevistaMesMin - jaPerdiCcoMin);
    const saldoLimite95Ratio =
      possoPerder5PctMin > 0 ? saldoPossoPerder95Min / possoPerder5PctMin : 0;
    const aderenciaCcoRatio =
      horaPrevistaMesMin > 0 ? horasRestantesMesMin / horaPrevistaMesMin : 1;
    // Regra contratual da Memória de Cálculo (Coluna J): >= 95% paga 100% (1,000), abaixo de 95% glosa proporcional
    const taxaAtendimentoRatio = aderenciaCcoRatio >= 0.95 ? 1 : aderenciaCcoRatio;

    ccoAderenciaByQqp[item.tipoQqp] = aderenciaCcoRatio;

    return {
      ordem: item.ordem,
      tipoQqp: item.tipoQqp,
      linhaNome,
      grupo: item.grupo,
      frente: item.frente,
      turnoMemoria: item.turno,
      regimeDf: item.regimeDf,
      placaTitularPadrao: spec?.placaTitular || "",
      placaReservaPadrao: spec?.placaReserva,
      placasRodaramCco: Object.values(placasMap).sort((a, b) => b.turnos - a.turnos),
      horasDiaMin: horasTurnoMin,
      horaPrevistaMesMin,
      possoPerder5PctMin,
      possoPerder10PctMin,
      jaPerdiCcoMin,
      minCorretivaManut,
      minAtrasoInicio,
      minNaoAtendido,
      saldoPossoPerder95Min,
      horasRestantesMesMin,
      saldoLimite95Ratio,
      aderenciaCcoRatio,
      taxaAtendimentoRatio,
      turnosApontadosCco: recs.length,
      qtdEventosPerda: eventosPerda.length,
      qtdDesviosRota,
      paradasAbertasCount,
      ultimoIdRegistro,
      ultimoIdComParada,
      perdasPorDiaMin,
      eventosPerda,
    };
  });

  const mediaAderenciaCcoRatio =
    rows.length > 0
      ? rows.reduce((acc, r) => acc + r.aderenciaCcoRatio, 0) / rows.length
      : 1;
  const mediaTaxaAtendimentoRatio =
    rows.length > 0
      ? rows.reduce((acc, r) => acc + r.taxaAtendimentoRatio, 0) / rows.length
      : 1;
  const totalPrevistoMesMin = rows.reduce((acc, r) => acc + r.horaPrevistaMesMin, 0);
  const totalPossoPerder5PctMin = rows.reduce((acc, r) => acc + r.possoPerder5PctMin, 0);
  const totalJaPerdiCcoMin = rows.reduce((acc, r) => acc + r.jaPerdiCcoMin, 0);
  const totalSaldoPossoPerder95Min = totalPossoPerder5PctMin - totalJaPerdiCcoMin;
  const totalRestanteMesMin = rows.reduce((acc, r) => acc + r.horasRestantesMesMin, 0);
  const linhasAcima95Count = rows.filter((r) => r.aderenciaCcoRatio >= 0.95).length;
  const linhasAbaixo95Count = rows.length - linhasAcima95Count;
  const linhasComParadaAbertaCount = rows.filter((r) => r.paradasAbertasCount > 0).length;

  return {
    cycle,
    diasMedicao,
    horasTurnoMin,
    preventivaMfeMin,
    preventivaTpmMin,
    rows,
    mediaAderenciaCcoRatio,
    mediaTaxaAtendimentoRatio,
    totalPrevistoMesMin,
    totalPossoPerder5PctMin,
    totalJaPerdiCcoMin,
    totalSaldoPossoPerder95Min,
    totalRestanteMesMin,
    linhasAcima95Count,
    linhasAbaixo95Count,
    linhasComParadaAbertaCount,
    totalTurnosCicloCco: cycleRecords.length,
    ccoAderenciaByQqp,
  };
}

export async function fetchRegistros(query: Record<string, string>): Promise<{
  total: number;
  registros: RegistroOperacional[];
}> {
  const qs = new URLSearchParams(query).toString();
  try {
    const res = await fetch(`/api/registros?${qs}`);
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      return await res.json();
    }
  } catch {}

  const { registros } = await ensureMemoryStore();
  const filtered = filterRegistrosList(registros, query);
  const sorted = filtered.slice().sort((a, b) => {
    if (a.temParadaAberta !== b.temParadaAberta) return a.temParadaAberta ? -1 : 1;
    if (a.data !== b.data) return b.data.localeCompare(a.data);
    return a.id - b.id;
  });
  const limit = parseInt(query.limit, 10) || 500;
  return { total: sorted.length, registros: sorted.slice(0, limit) };
}

export async function fetchRegistroById(id: number): Promise<RegistroOperacional | null> {
  try {
    const res = await fetch(`/api/registros/${id}`);
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      return await res.json();
    }
  } catch {}

  const { registros } = await ensureMemoryStore();
  return registros.find((r) => r.id === Number(id)) || null;
}

export async function fetchCorretivasDia(dataSel: string) {
  try {
    const res = await fetch(`/api/corretivas-dia?data=${encodeURIComponent(dataSel)}`);
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      return await res.json();
    }
  } catch {}

  const { registros } = await ensureMemoryStore();
  return computeCorretivasDiaData(registros, dataSel);
}

export async function apiCreateRegistro(payload: any): Promise<RegistroOperacional> {
  try {
    const res = await fetch("/api/registros", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const created = await res.json();
      saveOverrideRegistro(created);
      return created;
    }
  } catch {}

  const { registros } = await ensureMemoryStore();
  const maxId = registros.reduce((m, r) => Math.max(m, r.id || 0), 0);
  const newRec = recalculateRecordMetrics({
    id: maxId + 1,
    data: payload.data || new Date().toISOString().slice(0, 10),
    setor: payload.setor || "MFE",
    tipoEquipamento: payload.tipoEquipamento || "Caminhão Pipa",
    subcategoria: payload.subcategoria || "Padrão",
    equipamentoNome: payload.equipamentoNome || `${payload.tipoEquipamento || "Equipamento"} Busato`,
    regimeHoras: Number(payload.regimeHoras) || 12,
    ordemServico: payload.ordemServico || "",
    responsavel: payload.responsavel || "Operação Geral",
    frenteServico: payload.frenteServico || "Operação Portuária Geral",
    atividade: payload.atividade || "",
    operador: String(payload.operador || "NÃO INFORMADO").toUpperCase(),
    placaPrincipal: String(payload.placaPrincipal || "S/PLACA").toUpperCase(),
    placaReserva: payload.placaReserva ? String(payload.placaReserva).toUpperCase() : null,
    statusCodigo: payload.statusCodigo || "OPERANDO",
    statusApresentacao: payload.statusApresentacao || "AGUARDANDO",
    horarioProgramadoApresentacao: payload.horarioProgramadoApresentacao || "07:00",
    horarioApresentacao: payload.horarioApresentacao || "07:00",
    corretivas: [],
    almoco: null,
    desvios: [],
    horasProgramadas: 10.5,
    origem: "APONTAMENTO_PADRONIZADO",
  });
  registros.push(newRec);
  saveOverrideRegistro(newRec);
  return newRec;
}

function normalizeDemandKey(raw?: string | null): string {
  return String(raw || "")
    .replace(/^BUSATO_/i, "")
    .replace(/\s*-\s*TERCEIROS/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

export function resolveFidelizacaoForProgramacao(
  item: Pick<
    ProgramacaoItem,
    "tagProgramacao" | "tipoEquipamentoBruto" | "periodoTurno" | "horarioInicio" | "letra"
  >,
  fidelizacaoList?: FidelizacaoDemandaItem[]
): FidelizacaoDemandaItem | null {
  if (!Array.isArray(fidelizacaoList) || fidelizacaoList.length === 0) return null;

  const cleanTag = normalizeDemandKey(item.tagProgramacao);
  const cleanBruto = normalizeDemandKey(item.tipoEquipamentoBruto);
  const rawTagUpper = String(item.tagProgramacao || "").trim().toUpperCase();
  const rawBrutoUpper = String(item.tipoEquipamentoBruto || "").trim().toUpperCase();

  const itemTurno: "DIA" | "NOITE" =
    String(item.periodoTurno || "").toUpperCase() === "NOITE" ||
    String(item.horarioInicio || "07:00").padStart(5, "0") >= "18:00"
      ? "NOITE"
      : "DIA";
  const itemLetra = String(item.letra || "").trim().toUpperCase();

  let bestRule: FidelizacaoDemandaItem | null = null;
  let bestScore = -1;

  for (const rule of fidelizacaoList) {
    if (String(rule.status || "ATIVO").toUpperCase() === "INATIVO") continue;

    const ruleTagUpper = String(rule.linhaTag || "").trim().toUpperCase();
    const ruleClean = normalizeDemandKey(rule.linhaTag || rule.linhaNome);
    const ruleNomeClean = normalizeDemandKey(rule.linhaNome);

    const demandMatched =
      (ruleTagUpper && (ruleTagUpper === rawTagUpper || ruleTagUpper === rawBrutoUpper)) ||
      (ruleClean && (ruleClean === cleanTag || ruleClean === cleanBruto)) ||
      (ruleNomeClean && (ruleNomeClean === cleanTag || ruleNomeClean === cleanBruto));

    if (!demandMatched) continue;

    const ruleTurno = String(rule.periodoTurno || "AMBOS").toUpperCase();
    if (ruleTurno !== "AMBOS" && ruleTurno !== itemTurno) continue;

    const ruleLetra = String(rule.letra || "TODAS").toUpperCase();
    if (ruleLetra !== "TODAS" && itemLetra && ruleLetra !== itemLetra) continue;

    let score = 1;
    if (ruleTurno === itemTurno) score += 2;
    if (ruleLetra === itemLetra && itemLetra) score += 4;
    if (rule.operador && rule.operador.trim() && rule.operador.trim().toUpperCase() !== "A DEFINIR") {
      score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestRule = rule;
    }
  }

  return bestRule;
}

export async function apiSeedFidelizacao34Linhas(): Promise<{
  criados: number;
  removidosGenericos: number;
  total: number;
}> {
  const { cadastros } = await ensureMemoryStore();
  const originalList: FidelizacaoDemandaItem[] = Array.isArray(cadastros.fidelizacao)
    ? [...cadastros.fidelizacao]
    : [];

  // Remove apenas linhas genéricas antigas (AMBOS + TODAS) que ainda estão sem colaborador definido,
  // convertendo-as nos 4 turnos oficiais: Letra A Dia, Letra B Dia, Letra A Noite e Letra B Noite.
  const list: FidelizacaoDemandaItem[] = [];
  let removidosGenericos = 0;
  for (const item of originalList) {
    const isGenericEmpty =
      (item.periodoTurno === "AMBOS" || !item.periodoTurno) &&
      (item.letra === "TODAS" || !item.letra) &&
      !String(item.operador || "").trim();
    if (isGenericEmpty) {
      removidosGenericos++;
      continue;
    }
    list.push(item);
  }

  const slotKey = (tagOrName: string, periodo: string, letra: string) =>
    `${normalizeDemandKey(tagOrName)}__${String(periodo || "DIA").toUpperCase()}__${String(
      letra || "A"
    ).toUpperCase()}`;

  const existingSlots = new Set(
    list.map((f) => slotKey(f.linhaTag || f.linhaNome, f.periodoTurno, f.letra))
  );
  let maxId = originalList.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
  let criados = 0;

  for (const spec of CONTRACTUAL_SERVICE_LINES) {
    const shiftsToCreate =
      spec.regimeHoras === 24
        ? TURNOS_LETRA_PORTO
        : TURNOS_LETRA_PORTO.filter((t) => t.periodoTurno === "DIA");

    for (const sh of shiftsToCreate) {
      const sk = slotKey(spec.tagContrato, sh.periodoTurno, sh.letra);
      if (existingSlots.has(sk)) continue;
      existingSlots.add(sk);
      list.push({
        id: ++maxId,
        linhaTag: spec.tagContrato,
        linhaNome: spec.linhaNome,
        setor: spec.setor,
        periodoTurno: sh.periodoTurno,
        letra: sh.letra,
        operador: "",
        placa: spec.placaTitular,
        placaReserva: spec.placaReserva || "",
        priorizarNaImportacao: true,
        observacao: "",
        status: "ATIVO",
      });
      criados++;
    }
  }

  cadastros.fidelizacao = list;
  saveOverrideCadastros(cadastros);
  return { criados, removidosGenericos, total: list.length };
}

export async function apiUpdateRegistro(id: number, payload: any): Promise<RegistroOperacional> {
  const { registros } = await ensureMemoryStore();
  const idx = registros.findIndex((r) => r.id === Number(id));
  const current = idx !== -1 ? registros[idx] : null;

  const changedSwap = Boolean(
    current &&
      ((payload.operador !== undefined &&
        String(payload.operador || "").trim().toUpperCase() !==
          String(current.operador || "").trim().toUpperCase()) ||
        (payload.placaPrincipal !== undefined &&
          String(payload.placaPrincipal || "").trim().toUpperCase() !==
            String(current.placaPrincipal || "").trim().toUpperCase()) ||
        (payload.placaReserva !== undefined &&
          String(payload.placaReserva || "").trim().toUpperCase() !==
            String(current.placaReserva || "").trim().toUpperCase()))
  );
  const patchedPayload = changedSwap
    ? { ...payload, trocaDiariaRegistrada: true }
    : payload;

  try {
    const res = await fetch(`/api/registros/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patchedPayload),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const updated = await res.json();
      saveOverrideRegistro(updated);
      return updated;
    }
  } catch {}

  if (idx === -1) throw new Error("Registro não encontrado");
  const merged = recalculateRecordMetrics({ ...registros[idx], ...patchedPayload, id: Number(id) });
  registros[idx] = merged;
  saveOverrideRegistro(merged);
  return merged;
}

export async function apiDeleteRegistro(id: number): Promise<void> {
  try {
    const res = await fetch(`/api/registros/${id}`, { method: "DELETE" });
    if (res.ok) {
      saveOverrideRegistro([], Number(id));
      return;
    }
  } catch {}

  const { registros } = await ensureMemoryStore();
  const idx = registros.findIndex((r) => r.id === Number(id));
  if (idx !== -1) registros.splice(idx, 1);
  saveOverrideRegistro([], Number(id));
}

export async function apiConfirmarApresentacao(payload: {
  idRegistro: number;
  statusApresentacao: string;
  horarioProgramadoApresentacao?: string;
  horarioApresentacao?: string;
  motivoAtrasoApresentacao?: string;
  justificativaApresentacao?: string;
}): Promise<RegistroOperacional> {
  try {
    const res = await fetch("/api/apresentacao/confirmar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const updated = await res.json();
      saveOverrideRegistro(updated);
      return updated;
    }
  } catch {}

  return apiUpdateRegistro(payload.idRegistro, payload);
}

export async function apiConfirmarApresentacaoLote(data: string, horarioApresentacao = "07:00") {
  try {
    const res = await fetch("/api/apresentacao/confirmar-lote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data, horarioApresentacao }),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      return await res.json();
    }
  } catch {}

  const { registros } = await ensureMemoryStore();
  const updatedBatch: RegistroOperacional[] = [];
  for (let i = 0; i < registros.length; i++) {
    const r = registros[i];
    if (r.data === data && (r.statusApresentacao === "AGUARDANDO" || !r.statusApresentacao)) {
      const up = recalculateRecordMetrics({
        ...r,
        statusApresentacao: "NO_HORARIO",
        horarioApresentacao,
        motivoAtrasoApresentacao: "",
        justificativaApresentacao: "",
      });
      registros[i] = up;
      updatedBatch.push(up);
    }
  }
  if (updatedBatch.length > 0) saveOverrideRegistro(updatedBatch);
  return { ok: true, confirmados: updatedBatch.length };
}

export async function apiIniciarParada(payload: {
  idRegistro: number;
  tipoParada: string;
  motivo: string;
  localParada: string;
  inicio: string;
  fim?: string;
  emAberto: boolean;
  placaReserva?: string;
}): Promise<RegistroOperacional> {
  try {
    const res = await fetch("/api/paradas/iniciar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const updated = await res.json();
      saveOverrideRegistro(updated);
      return updated;
    }
  } catch {}

  const rec = await fetchRegistroById(payload.idRegistro);
  if (!rec) throw new Error("Turno não encontrado");
  const novaParada = {
    paradaId: Date.now(),
    tipoParada: payload.tipoParada || "CORRETIVA",
    inicio: payload.inicio || "08:00",
    fim: payload.emAberto ? "EM ABERTO" : payload.fim || "09:00",
    emAberto: Boolean(payload.emAberto),
    motivo: payload.motivo || "Manutenção Corretiva Geral",
    localParada: String(payload.localParada || rec.frenteServico).toUpperCase(),
    localRetorno: "",
    solucao: "",
  };
  return apiUpdateRegistro(payload.idRegistro, {
    corretivas: [...(rec.corretivas || []), novaParada],
  });
}

export async function apiEncerrarParada(payload: {
  idRegistro: number;
  paradaId?: number;
  fim: string;
  localParada?: string;
  localRetorno?: string;
  motivo?: string;
  solucao?: string;
}): Promise<RegistroOperacional> {
  try {
    const res = await fetch("/api/paradas/encerrar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const updated = await res.json();
      saveOverrideRegistro(updated);
      return updated;
    }
  } catch {}

  const rec = await fetchRegistroById(payload.idRegistro);
  if (!rec) throw new Error("Registro não encontrado");
  const corretivas = (rec.corretivas || []).map((c) => {
    if (
      (payload.paradaId && Number(c.paradaId) === Number(payload.paradaId)) ||
      (!payload.paradaId && c.emAberto)
    ) {
      return {
        ...c,
        fim: String(payload.fim || "12:00").padStart(5, "0"),
        emAberto: false,
        localParada: payload.localParada ? payload.localParada.toUpperCase() : c.localParada,
        localRetorno: payload.localRetorno
          ? payload.localRetorno.toUpperCase()
          : c.localParada || rec.frenteServico,
        solucao: payload.solucao || c.solucao || "",
        motivo: payload.motivo || c.motivo,
      };
    }
    return c;
  });
  return apiUpdateRegistro(payload.idRegistro, {
    corretivas,
    frenteServico: payload.localRetorno ? payload.localRetorno.toUpperCase() : rec.frenteServico,
  });
}

export async function apiLancarCorretivaDia(payload: {
  data: string;
  idRegistro: number;
  localTipo: "BASE" | "AREA";
  servico: string;
  tipoManutencao: string;
  letra: string;
  area: string;
  inicio: string;
  fim?: string;
  emAberto: boolean;
}) {
  try {
    const res = await fetch("/api/corretivas-dia/lancar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const updated = await res.json();
      saveOverrideRegistro(updated);
      return updated;
    }
  } catch {}

  const rec = await fetchRegistroById(Number(payload.idRegistro));
  if (!rec) throw new Error("Equipamento não encontrado");
  const novaCorr = {
    paradaId: Date.now(),
    tipoParada: "CORRETIVA",
    inicio: String(payload.inicio || "07:00").slice(0, 5),
    fim: payload.emAberto ? "EM ABERTO" : String(payload.fim || "08:00").slice(0, 5),
    motivo: payload.tipoManutencao || payload.servico || "Manutenção Corretiva",
    servico: String(payload.servico || "MANUTENÇÃO GERAL").toUpperCase(),
    tipoManutencao: String(payload.tipoManutencao || payload.servico || "CORRETIVA").toUpperCase(),
    localTipo: payload.localTipo,
    localParada: (payload.localTipo === "AREA" ? payload.area || rec.frenteServico : "BASE / OFICINA").toUpperCase(),
    localRetorno: payload.area || rec.frenteServico,
    solucao: "",
    emAberto: Boolean(payload.emAberto),
  };
  return apiUpdateRegistro(Number(payload.idRegistro), {
    corretivas: [...(rec.corretivas || []), novaCorr],
    letra: payload.letra || "B",
    area: payload.area || "MINÉRIO",
  });
}

export async function apiLiberarCorretivaDia(payload: {
  idRegistro: number;
  paradaId: number;
  liberacaoHora: string;
  solucao?: string;
}) {
  try {
    const res = await fetch("/api/corretivas-dia/liberar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const updated = await res.json();
      saveOverrideRegistro(updated);
      return updated;
    }
  } catch {}

  return apiEncerrarParada({
    idRegistro: Number(payload.idRegistro),
    paradaId: Number(payload.paradaId),
    fim: payload.liberacaoHora,
    solucao: payload.solucao || "Liberado para operação",
  });
}

export async function apiClonarDia(dataOrigem: string, dataDestino: string) {
  try {
    const res = await fetch("/api/registros/clonar-dia", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataOrigem, dataDestino }),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      return await res.json();
    }
  } catch {}

  const { registros } = await ensureMemoryStore();
  const sourceRows = registros.filter((r) => r.data === dataOrigem);
  if (sourceRows.length === 0) {
    throw new Error(`Nenhum registro encontrado na data de origem (${dataOrigem}).`);
  }
  const existingDestKeys = new Set(
    registros
      .filter((r) => r.data === dataDestino)
      .map(
        (r) =>
          `${(r.equipamentoNome || r.placaPrincipal || "").trim().toUpperCase()}__${
            r.horarioProgramadoApresentacao || "07:00"
          }`
      )
  );
  let maxId = registros.reduce((m, r) => Math.max(m, r.id || 0), 0);
  const created: RegistroOperacional[] = [];
  for (const src of sourceRows) {
    const destKey = `${(src.equipamentoNome || src.placaPrincipal || "").trim().toUpperCase()}__${
      src.horarioProgramadoApresentacao || "07:00"
    }`;
    if (existingDestKeys.has(destKey)) continue;
    existingDestKeys.add(destKey);

    const cloned = recalculateRecordMetrics({
      ...src,
      id: ++maxId,
      data: dataDestino,
      statusCodigo: "AGUARDANDO_APRESENTACAO",
      statusApresentacao: "AGUARDANDO",
      horarioProgramadoApresentacao: src.horarioProgramadoApresentacao || "07:00",
      horarioApresentacao: src.horarioProgramadoApresentacao || "07:00",
      atrasoMinutos: 0,
      motivoAtrasoApresentacao: "",
      justificativaApresentacao: "",
      placaReserva: null,
      houveTrocaEquipamento: false,
      corretivas: [],
      almoco: null,
      desvios: [],
      observacaoExtra: "",
      observacoesBrutas: "",
      origem: "CLONADO_ESCALA_DIARIA",
    });
    registros.push(cloned);
    created.push(cloned);
  }
  if (created.length > 0) {
    ccoBulkSyncInFlight = true;
    try {
      await saveOverrideRegistro(created);
    } finally {
      ccoBulkSyncInFlight = false;
    }
  }
  return { ok: true, clonados: created.length, dataOrigem, dataDestino };
}

// ── Cadastros CRUD ──────────────────────────────────────────────────────────
export async function fetchCadastros(): Promise<CadastrosData> {
  try {
    const res = await fetch("/api/cadastros");
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      return await res.json();
    }
  } catch {}

  const { cadastros } = await ensureMemoryStore();
  return cadastros;
}

export async function apiSaveCadastroItem(
  entidade: keyof CadastrosData,
  payload: any,
  id?: number | null
) {
  const isEdit = Boolean(id);
  const url = isEdit ? `/api/cadastros/${entidade}/${id}` : `/api/cadastros/${entidade}`;
  const method = isEdit ? "PUT" : "POST";

  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      return await res.json();
    }
  } catch {}

  const { cadastros } = await ensureMemoryStore();
  const list = cadastros[entidade] || [];
  if (isEdit && id) {
    const idx = list.findIndex((x: any) => x.id === Number(id));
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...payload, id: Number(id) };
      saveOverrideCadastros(cadastros);
      return list[idx];
    }
  }
  const maxId = list.reduce((max: number, item: any) => Math.max(max, item.id || 0), 0);
  const novo = { ...payload, id: maxId + 1, status: payload.status || "ATIVO" };
  list.push(novo);
  cadastros[entidade] = list;
  saveOverrideCadastros(cadastros);
  return novo;
}

export async function apiDeleteCadastroItem(entidade: keyof CadastrosData, id: number) {
  try {
    const res = await fetch(`/api/cadastros/${entidade}/${id}`, { method: "DELETE" });
    if (res.ok) return;
  } catch {}

  const { cadastros } = await ensureMemoryStore();
  const list = cadastros[entidade] || [];
  const idx = list.findIndex((x: any) => x.id === Number(id));
  if (idx !== -1) list.splice(idx, 1);
  saveOverrideCadastros(cadastros);
}

// ── Client-side CSV Export Helpers ──────────────────────────────────────────
function toCsvValue(val: any): string {
  const s = String(val === null || val === undefined ? "" : val).replace(/\r?\n/g, " | ");
  if (s.includes(";") || s.includes('"') || s.includes(",")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerCsvDownload(filename: string, csvLines: string[]) {
  const bom = "\uFEFF";
  const blob = new Blob([bom + csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export type TipoRelatorioCsv =
  | "medicao_frota"
  | "turnos_detalhados"
  | "corretivas_atrasos"
  | "atrasos_pontualidade";

function formatBrDateService(iso?: string | null) {
  if (!iso || !iso.includes("-")) return iso || "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatHmsFromMin(totalMin: number) {
  const mInt = Math.max(0, Math.round(totalMin || 0));
  const hh = String(Math.floor(mInt / 60)).padStart(2, "0");
  const mm = String(mInt % 60).padStart(2, "0");
  return `${hh}:${mm}:00`;
}

async function getFilteredRowsForExport(query: Record<string, string>) {
  const { registros } = await ensureMemoryStore();
  let rows = filterRegistrosList(registros, query);
  try {
    const apiRes = await fetchRegistros({ ...query, limit: "10000" });
    if (apiRes.registros?.length) rows = apiRes.registros;
  } catch {}
  return rows;
}

export async function downloadRelatorioCsv(
  tipoRelatorio: TipoRelatorioCsv,
  query: Record<string, string>
) {
  const rows = await getFilteredRowsForExport(query);
  const csvLines: string[] = [];

  if (tipoRelatorio === "medicao_frota") {
    const analytics = computeAnalyticsData(rows);
    csvLines.push(
      [
        "PLACA_TAG",
        "TIPO_EQUIPAMENTO",
        "EQUIPAMENTO_NOME",
        "SETOR",
        "TURNOS_PROGRAMADOS",
        "HORAS_PROGRAMADAS_10H30",
        "HORAS_PERDIDAS_CORRETIVA_E_ATRASO",
        "HORAS_DISPONIVEIS_EFETIVAS",
        "DISPONIBILIDADE_FISICA_PCT",
        "QTD_OCORRENCIAS",
        "MTTR_HORAS",
        "MTBF_HORAS",
        "DESVIOS_ROTA",
        "TROCAS_RESERVA",
        "ALMOCOS_REGISTRADOS",
        "ULTIMO_OPERADOR",
      ].join(";")
    );
    for (const p of analytics.porPlaca) {
      csvLines.push(
        [
          p.placa,
          p.tipoEquipamento,
          p.equipamentoNome,
          p.setorPredominante,
          p.turnos,
          String(p.horasProgramadas).replace(".", ","),
          String(p.horasCorretiva).replace(".", ","),
          String(p.horasDisponiveis).replace(".", ","),
          String(p.dfPct).replace(".", ",") + "%",
          p.falhas,
          String(p.mttr).replace(".", ","),
          String(p.mtbf).replace(".", ","),
          p.desvios,
          p.trocas,
          p.almocos,
          p.ultimoOperador,
        ]
          .map(toCsvValue)
          .join(";")
      );
    }
  } else if (tipoRelatorio === "corretivas_atrasos") {
    const analytics = computeAnalyticsData(rows);
    csvLines.push(
      [
        "DATA",
        "TIPO_EVENTO",
        "PLACA",
        "TIPO_EQUIPAMENTO",
        "EQUIPAMENTO",
        "MOTORISTA_OPERADOR",
        "LETRA",
        "AREA",
        "INICIO",
        "LIBERACAO_FIM",
        "DURACAO_HH_MM_SS",
        "DURACAO_HORAS_DEC",
        "CLASSIFICACAO_LOCAL",
        "LOCAL_PARADA",
        "MOTIVO_SERVICO",
        "STATUS",
      ].join(";")
    );
    for (const c of analytics.ultimasCorretivas) {
      const tipoEv =
        c.tipoEvento === "ATRASO_INICIO"
          ? "ATRASO NO INICIO DO TURNO"
          : c.tipoEvento === "NAO_APRESENTOU"
          ? "NAO APRESENTOU"
          : "PARADA CORRETIVA";
      csvLines.push(
        [
          formatBrDateService(c.data),
          tipoEv,
          c.placa,
          c.tipoEquipamento || "",
          c.equipamento,
          c.operador,
          c.letra || "-",
          c.area || "-",
          c.inicio,
          c.emAberto ? "EM ABERTO" : c.fim,
          formatHmsFromMin(c.duracaoMin || Math.round((c.duracaoHoras || 0) * 60)),
          String(c.duracaoHoras).replace(".", ","),
          c.localTipo === "BASE" ? "BASE (OFICINA)" : "AREA (CAMPO)",
          c.localParada || c.frente,
          c.motivo,
          c.emAberto ? "EM ABERTO" : "ENCERRADA",
        ]
          .map(toCsvValue)
          .join(";")
      );
    }
  } else if (tipoRelatorio === "atrasos_pontualidade") {
    const analytics = computeAnalyticsData(rows);
    csvLines.push(
      [
        "DATA",
        "LETRA",
        "SETOR",
        "PLACA",
        "TIPO_EQUIPAMENTO",
        "OPERADOR",
        "FRENTE_SERVICO",
        "STATUS_APRESENTACAO",
        "HORA_PROGRAMADA",
        "HORA_REAL_NA_FRENTE",
        "ATRASO_MINUTOS",
        "HORAS_PERDIDAS",
        "DF_TURNO_PCT",
        "MOTIVO_ATRASO_OU_FALTA",
        "JUSTIFICATIVA",
      ].join(";")
    );
    for (const a of analytics.listaAtrasos) {
      csvLines.push(
        [
          formatBrDateService(a.data),
          a.letra,
          a.setor,
          a.placa,
          a.tipoEquipamento,
          a.operador,
          a.frente,
          a.statusApresentacao === "NAO_APRESENTOU" ? "NAO SE APRESENTOU" : "ATRASADO",
          a.horaProg,
          a.horaReal,
          a.atrasoMinutos,
          String(a.horasPerdidas).replace(".", ","),
          String(a.dfPct).replace(".", ",") + "%",
          a.motivo,
          a.justificativa,
        ]
          .map(toCsvValue)
          .join(";")
      );
    }
  } else {
    csvLines.push(
      [
        "ID",
        "DATA",
        "LETRA",
        "SETOR",
        "TIPO_EQUIPAMENTO",
        "EQUIPAMENTO",
        "REGIME_HS",
        "OS",
        "RESPONSAVEL",
        "FRENTE_SERVICO",
        "PLACA_PRINCIPAL",
        "PLACA_RESERVA",
        "OPERADOR",
        "STATUS_APRESENTACAO",
        "HORARIO_PROG_APRES",
        "HORARIO_REAL_APRES",
        "ATRASO_MIN",
        "MOTIVO_ATRASO_OU_FALTA",
        "JUSTIFICATIVA_APRESENTACAO",
        "STATUS_TURNO",
        "HORAS_PROGRAMADAS_10H30",
        "HORAS_PERDIDAS_TOTAL",
        "HORAS_DISPONIVEIS",
        "DF_PCT",
        "QTD_OCORRENCIAS",
        "DETALHE_CORRETIVAS",
        "ALMOCO",
        "DESVIOS",
        "OBSERVACOES",
      ].join(";")
    );
    for (const r of rows) {
      const detCorr = (r.corretivas || [])
        .map((c) => `${c.inicio}-${c.fim} [${c.localParada || ""}] (${c.motivo})`)
        .join(" / ");
      const detAlm = r.almoco ? `${r.almoco.inicio}-${r.almoco.fim}` : "";
      const detDesv = (r.desvios || [])
        .map((d) => `${d.destino} (${d.solicitante} ${d.horario})`)
        .join(" / ");
      csvLines.push(
        [
          r.id,
          r.data,
          r.letra || "-",
          r.setor,
          r.tipoEquipamento,
          r.equipamentoNome,
          r.regimeHoras,
          r.ordemServico,
          r.responsavel,
          r.frenteServico,
          r.placaPrincipal,
          r.placaReserva || "",
          r.operador,
          r.statusApresentacao,
          r.horarioProgramadoApresentacao,
          r.horarioApresentacao,
          r.atrasoMinutos,
          r.motivoAtrasoApresentacao || "",
          r.justificativaApresentacao || "",
          r.statusLabel,
          String(r.horasProgramadas).replace(".", ","),
          String(r.horasCorretiva).replace(".", ","),
          String(r.horasDisponiveis).replace(".", ","),
          String(r.disponibilidadeFisica).replace(".", ",") + "%",
          r.qtdFalhas,
          detCorr,
          detAlm,
          detDesv,
          r.observacoesBrutas,
        ]
          .map(toCsvValue)
          .join(";")
      );
    }
  }

  triggerCsvDownload(`relatorio_${tipoRelatorio}_busato.csv`, csvLines);
}

/**
 * Gera uma Pasta Excel Executiva Completa (.xlsx) com 6 abas estilizadas profissionalmente
 * para Medição, Auditoria e Envio à Gestão Vale / Busato.
 */
export async function downloadExcelExecutivo(
  query: Record<string, string>,
  periodoLabel?: { inicio: string; fim: string }
) {
  const rows = await getFilteredRowsForExport(query);
  const analytics = computeAnalyticsData(rows);
  buildAndDownloadStyledExecutiveExcel(rows, analytics, {
    inicio: periodoLabel?.inicio || query.dataInicio || "",
    fim: periodoLabel?.fim || query.dataFim || "",
  });
}

/**
 * Exporta o Boletim de Corretivas & Aderência (Padrão Vale/Busato 10:30h) em Excel (.xlsx) estilizado.
 */
export async function downloadBoletimAderenciaExcel(query: Record<string, string>) {
  const rows = await getFilteredRowsForExport(query);
  const analytics = computeAnalyticsData(rows);
  buildAndDownloadStyledBoletimExcel(analytics, {
    inicio: query.dataInicio || "",
    fim: query.dataFim || "",
  });
}

/**
 * Gera Relatório Executivo em PDF vetorial profissional (A4 Paisagem).
 */
export async function downloadPdfExecutivo(
  query: Record<string, string>,
  periodoLabel?: { inicio: string; fim: string }
) {
  const rows = await getFilteredRowsForExport(query);
  const analytics = computeAnalyticsData(rows);
  buildAndDownloadExecutivePdf(analytics, {
    inicio: periodoLabel?.inicio || query.dataInicio || "",
    fim: periodoLabel?.fim || query.dataFim || "",
  });
}

/**
 * Gera texto formatado de Resumo Gerencial para envio rápido via WhatsApp / E-mail CCO.
 */
export function buildResumoExecutivoTexto(analytics: any, dataInicio: string, dataFim: string): string {
  const k = analytics?.kpis;
  if (!k) return "";
  const minContratados = Math.round((k.horasProgramadas || 0) * 60);
  const minPerdidos = Math.round((k.horasCorretiva || 0) * 60);
  const minEfetivos = Math.max(0, minContratados - minPerdidos);
  const periodoTxt =
    dataInicio === dataFim
      ? formatBrDateService(dataInicio)
      : `${formatBrDateService(dataInicio)} a ${formatBrDateService(dataFim)}`;

  const topMotivos = (analytics.porMotivoCorretiva || [])
    .slice(0, 5)
    .map(
      (m: any, idx: number) =>
        `${idx + 1}. ${m.motivo}: ${String(m.horas).replace(".", ",")}h (${m.ocorrencias}x)`
    )
    .join("\n");

  const abertas = (analytics.paradasEmAberto || [])
    .slice(0, 8)
    .map((p: any) => `• ${p.placa} (${p.tipoEquipamento}) desde ${p.inicio} — ${p.motivo}`)
    .join("\n");

  return [
    `📊 *BOLETIM EXECUTIVO CCO PORTO — BUSATO*`,
    `📅 *Período:* ${periodoTxt} | *Turnos:* ${k.totalTurnos} (Base 10h30/eq.)`,
    ``,
    `🎯 *Aderência / DF%:* ${k.disponibilidadeFisica.toFixed(2).replace(".", ",")}% ${k.disponibilidadeFisica >= 95 ? "🟢 (Dentro da Meta >= 95%)" : "🔴 (Abaixo da Meta < 95%)"}`,
    `⏱️ *Contratado:* ${formatHmsFromMin(minContratados)} | *Efetivo:* ${formatHmsFromMin(minEfetivos)}`,
    `🚨 *Horas Perdidas (Corretivas + Atrasos):* ${formatHmsFromMin(minPerdidos)} (${k.totalFalhas} ocorrências)`,
    `📍 *Pontualidade na Frente:* ${k.taxaPontualidade.toFixed(1).replace(".", ",")}% (${k.turnosPontuais} pontuais | ${k.turnosAtrasados} atrasos | ${k.turnosNaoApresentou} faltas)`,
    `⚠️ *Desvios:* ${k.totalDesvios} | *Trocas p/ Reserva:* ${k.totalTrocasReserva}`,
    topMotivos ? `\n🔧 *Principais Causas de Perda:*\n${topMotivos}` : "",
    abertas ? `\n🔴 *Em Parada Aberta Agora (${analytics.paradasEmAberto.length}):*\n${abertas}` : `\n🟢 *Zero paradas em aberto no momento.*`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function downloadCorretivasDiaCsv(dataSel: string) {
  const data = await fetchCorretivasDia(dataSel);
  const { resumo, corretivas } = data;
  const csvLines: string[] = [];
  csvLines.push(
    [
      "DATA",
      "PLACA",
      "TIPO DE EQUIPAMENTO",
      "MOTORISTA",
      "LETRA",
      "ÁREA",
      "SERVIÇO",
      "TIPO DE MANUTENÇÃO",
      "INÍCIO",
      "LIBERAÇÃO",
      "HORAS PERDIDAS",
      "LOCAL",
    ].join(";")
  );

  for (const c of corretivas) {
    csvLines.push(
      [
        c.data,
        c.placa,
        c.tipoEquipamento,
        c.motorista,
        c.letra || "B",
        c.area || "MINÉRIO",
        c.servico,
        c.tipoManutencao,
        c.inicio,
        c.liberacao,
        c.horasPerdidas,
        c.localTipo === "BASE" ? "CORRETIVA NA BASE" : "CORRETIVA NA ÁREA",
      ]
        .map(toCsvValue)
        .join(";")
    );
  }

  csvLines.push("");
  csvLines.push("LEGENDA:");
  csvLines.push("CORRETIVA NA BASE (OFICINA)");
  csvLines.push("CORRETIVA NA ÁREA (CAMPO)");
  csvLines.push("");
  csvLines.push("RESUMO DO DIA:");
  csvLines.push(`PERÍODO:;${resumo.periodo}`);
  csvLines.push(`TOTAL DE EQUIPAMENTOS:;${resumo.totalEquipamentos}`);
  csvLines.push(`HORA POR EQUIPAMENTO:;${resumo.horaPorEquipamento}`);
  csvLines.push(`TOTAL DE HORAS:;${resumo.totalHorasContratadas}`);
  csvLines.push(`NÃO ATENDIMENTO (HORAS PERDIDAS):;${resumo.totalHorasPerdidas}`);
  csvLines.push(`ATENDIMENTO (HORAS EFETIVAS):;${resumo.totalHorasAtendimento}`);
  csvLines.push(`ADERÊNCIA / DISPONIBILIDADE (%):;${resumo.aderenciaPct}%`);

  triggerCsvDownload(`relatorio_corretivas_${dataSel}.csv`, csvLines);
}

// ── Programação PORTO11 Store & Sync with CCO Operation ──────────────────────
let memoryProgramacoes: ProgramacaoItem[] | null = null;
const LS_PROG_DIFF_KEY = "busato_programacao_porto11_v1";

export async function ensureProgramacaoStore(): Promise<ProgramacaoItem[]> {
  if (!memoryProgramacoes) {
    try {
      const map = new Map<number, ProgramacaoItem>();
      let loadedFromCloud = false;

      // 1. Prioriza leitura paginada em nuvem (Supabase)
      try {
        const sbRows = await fetchAllCloudRows("busato_programacao");
        if (sbRows.length > 0) {
          for (const row of sbRows) {
            if (row?.payload) map.set(row.payload.id, row.payload);
          }
          loadedFromCloud = true;
        }
      } catch {}

      // 2. Fallback JSON estático + cache local (exceto se base foi limpa pelo usuário)
      if (!loadedFromCloud) {
        const cleared = await isCcoBaseCleared();
        if (!cleared) {
          const res = await fetch("/data/programacao_porto11.json");
          const raw: ProgramacaoItem[] = res.ok ? await res.json() : [];
          for (const p of raw) {
            map.set(p.id, p);
          }
        }
        try {
          const savedStr = localStorage.getItem(LS_PROG_DIFF_KEY);
          if (savedStr) {
            const parsed = JSON.parse(savedStr);
            if (Array.isArray(parsed.upserted)) {
              for (const it of parsed.upserted) {
                map.set(it.id, it);
              }
            }
            if (Array.isArray(parsed.deletedIds)) {
              for (const delId of parsed.deletedIds) {
                map.delete(Number(delId));
              }
            }
          }
        } catch {}
      }

      memoryProgramacoes = Array.from(map.values());
    } catch {
      memoryProgramacoes = [];
    }
  }
  return memoryProgramacoes!;
}

async function saveOverrideProgramacao(
  updated: ProgramacaoItem | ProgramacaoItem[],
  deletedId?: number
): Promise<void> {
  try {
    const savedStr = localStorage.getItem(LS_PROG_DIFF_KEY);
    const state = savedStr ? JSON.parse(savedStr) : { upserted: [], deletedIds: [] };
    const upMap = new Map<number, ProgramacaoItem>();
    for (const u of state.upserted || []) upMap.set(u.id, u);
    const delSet = new Set<number>(state.deletedIds || []);

    const items = Array.isArray(updated) ? updated : [updated];
    if (items.length > 0) {
      try {
        localStorage.removeItem(LS_CCO_CLEARED_KEY);
      } catch {}
    }
    for (const it of items) {
      if (it && it.id) {
        upMap.set(it.id, it);
        delSet.delete(it.id);
      }
    }
    if (deletedId !== undefined) {
      upMap.delete(deletedId);
      delSet.add(deletedId);
    }
    localStorage.setItem(
      LS_PROG_DIFF_KEY,
      JSON.stringify({
        upserted: Array.from(upMap.values()),
        deletedIds: Array.from(delSet.values()),
      })
    );
  } catch {}

  // Sincronização em nuvem (Supabase) aguardando todos os lotes
  try {
    const db = supabase as any;
    if (deletedId !== undefined) {
      await db.from("busato_programacao").delete().eq("id", deletedId);
    } else {
      const items = Array.isArray(updated) ? updated : [updated];
      for (let i = 0; i < items.length; i += 100) {
        const chunk = items.slice(i, i + 100).map((p) => ({
          id: p.id,
          data: p.data,
          payload: p,
          updated_at: new Date().toISOString(),
        }));
        await db.from("busato_programacao").upsert(chunk);
      }
    }
  } catch {}
}

export async function fetchProgramacaoMeta() {
  const list = await ensureProgramacaoStore();
  const byDate = new Map<string, { data: string; diaSemana: string; letra: string; sheetName: string; count: number }>();
  for (const p of list) {
    const cur = byDate.get(p.data);
    if (!cur) {
      byDate.set(p.data, {
        data: p.data,
        diaSemana: p.diaSemana,
        letra: p.letra,
        sheetName: p.sheetName,
        count: 1,
      });
    } else {
      cur.count++;
    }
  }
  const dias = Array.from(byDate.values()).sort((a, b) => b.data.localeCompare(a.data));
  return {
    totalRegistros: list.length,
    totalDias: dias.length,
    dataMin: dias[dias.length - 1]?.data || "2026-02-21",
    dataMax: dias[0]?.data || "2026-11-18",
    dias,
  };
}

export async function fetchProgramacaoDia(dataIso: string): Promise<ProgramacaoItem[]> {
  const list = await ensureProgramacaoStore();
  return list.filter((p) => p.data === dataIso);
}

export async function apiSaveProgramacaoItem(
  payload: Partial<ProgramacaoItem>,
  id?: number | null
): Promise<ProgramacaoItem> {
  const list = await ensureProgramacaoStore();
  if (id) {
    const idx = list.findIndex((p) => p.id === Number(id));
    if (idx !== -1) {
      const merged: ProgramacaoItem = { ...list[idx], ...payload, id: Number(id) };
      list[idx] = merged;
      saveOverrideProgramacao(merged);
      return merged;
    }
  }
  const maxId = list.reduce((m, p) => Math.max(m, p.id || 0), 0);
  const dataIso = payload.data || "2026-11-18";
  const novo: ProgramacaoItem = {
    id: maxId + 1,
    sheetName: payload.sheetName || `PROGRAMAÇÃO ${dataIso}`,
    data: dataIso,
    diaSemana: payload.diaSemana || "DIA",
    letra: payload.letra || "A",
    secao: payload.secao || "HABITUAL_MFE",
    periodoTurno: payload.periodoTurno || "DIA",
    setor: payload.setor || "MFE",
    tipoEquipamentoBruto: payload.tipoEquipamentoBruto || "CAMINHÃO PIPA ASPERSÃO - MFE - TERCEIROS",
    tipoEquipamento: payload.tipoEquipamento || "Caminhão Pipa",
    placa: String(payload.placa || "A DEFINIR").toUpperCase(),
    placaReserva: payload.placaReserva ? String(payload.placaReserva).toUpperCase() : null,
    placaBruta: String(payload.placa || "").toUpperCase(),
    regime: payload.regime || "12 HORAS",
    regimeHoras: Number(payload.regimeHoras) || 12,
    horarioVale: payload.horarioVale || (payload.periodoTurno === "NOITE" ? "19 X 05:30" : "07 X 17:30"),
    horarioInicio: payload.periodoTurno === "NOITE" ? "19:00" : "07:00",
    centroCusto: payload.centroCusto || "0001540098",
    local: payload.local || "PORTO",
    tagProgramacao: payload.tagProgramacao || payload.tipoEquipamentoBruto || "",
    operador: String(payload.operador || "A DEFINIR").toUpperCase(),
    os: payload.os || "",
  };
  list.push(novo);
  saveOverrideProgramacao(novo);
  return novo;
}

export async function apiDeleteProgramacaoItem(id: number): Promise<void> {
  const list = await ensureProgramacaoStore();
  const idx = list.findIndex((p) => p.id === Number(id));
  if (idx !== -1) list.splice(idx, 1);
  saveOverrideProgramacao([], Number(id));
}

export async function apiBulkImportProgramacaoItems(items: Partial<ProgramacaoItem>[]): Promise<number> {
  ccoBulkSyncInFlight = true;
  try {
    const list = await ensureProgramacaoStore();
    const { registros, cadastros } = await ensureMemoryStore();

    let maxId = list.reduce((m, p) => Math.max(m, p.id || 0), 0);
    const created: ProgramacaoItem[] = [];

    // Substitui apenas busato_programacao nas datas importadas — NUNCA apaga busato_registros (preserva 100% de Corretivas e Operação ao Vivo!)
    const importedDates = new Set(items.map((i) => i.data).filter(Boolean));
    const importedDatesArr = Array.from(importedDates) as string[];
    for (let i = list.length - 1; i >= 0; i--) {
      if (importedDates.has(list[i].data)) {
        list.splice(i, 1);
      }
    }
    if (importedDatesArr.length > 0) {
      try {
        const db = supabase as any;
        await db.from("busato_programacao").delete().in("data", importedDatesArr);
      } catch {}
    }

    const isNightShift = (hhmm?: string | null) => Boolean(hhmm && String(hhmm).padStart(5, "0") >= "18:00");
    const hasLiveOperationalHistory = (r: RegistroOperacional) =>
      (Array.isArray(r.corretivas) && r.corretivas.length > 0) ||
      (Array.isArray(r.desvios) && r.desvios.length > 0) ||
      Boolean(r.almoco && r.almoco.inicio) ||
      Boolean(r.confirmacaoCampo?.confirmado) ||
      Boolean(r.trocaDiariaRegistrada) ||
      (r.atrasoMinutos || 0) > 0 ||
      r.statusApresentacao === "ATRASADO" ||
      r.statusApresentacao === "NAO_APRESENTOU" ||
      Boolean(r.houveTrocaEquipamento && r.placaReserva) ||
      Boolean(r.observacaoExtra && r.observacaoExtra.trim());

    const fidelizacaoRules = Array.isArray(cadastros.fidelizacao)
      ? cadastros.fidelizacao
      : [];

    // Ordena candidatos existentes priorizando os que já têm corretivas / apontamentos ao vivo
    const existingCandidates = registros
      .filter((r) => importedDates.has(r.data))
      .sort((a, b) => Number(hasLiveOperationalHistory(b)) - Number(hasLiveOperationalHistory(a)));
    const matchedRegIds = new Set<number>();

    for (const payload of items) {
      const fidRule = resolveFidelizacaoForProgramacao(
        {
          tagProgramacao: payload.tagProgramacao || "",
          tipoEquipamentoBruto: payload.tipoEquipamentoBruto || "EQUIPAMENTO",
          periodoTurno: payload.periodoTurno || "DIA",
          horarioInicio: payload.horarioInicio || "07:00",
          letra: payload.letra || "A",
        },
        fidelizacaoRules
      );

      const rawPlaca = String(payload.placa || "A DEFINIR").trim().toUpperCase();
      const rawOperador = String(payload.operador || "A DEFINIR").trim().toUpperCase();
      const rawReserva = payload.placaReserva ? String(payload.placaReserva).trim().toUpperCase() : null;

      const rulePlaca = String(fidRule?.placa || "").trim().toUpperCase();
      const ruleOperador = String(fidRule?.operador || "").trim().toUpperCase();
      const ruleReserva = String(fidRule?.placaReserva || "").trim().toUpperCase() || null;
      const shouldOverride = fidRule ? fidRule.priorizarNaImportacao !== false : false;

      const resolvedPlaca =
        rulePlaca && (rawPlaca === "A DEFINIR" || !rawPlaca || shouldOverride)
          ? rulePlaca
          : rawPlaca || "A DEFINIR";
      const resolvedOperador =
        ruleOperador && (rawOperador === "A DEFINIR" || !rawOperador || shouldOverride)
          ? ruleOperador
          : rawOperador || "A DEFINIR";
      const resolvedReserva = rawReserva || (shouldOverride ? ruleReserva : null);

      const novo: ProgramacaoItem = {
        id: ++maxId,
        sheetName: payload.sheetName || `PROGRAMAÇÃO ${payload.data}`,
        data: payload.data || "2026-11-18",
        diaSemana: payload.diaSemana || "DIA",
        letra: payload.letra || "A",
        secao: payload.secao || "HABITUAL_MFE",
        periodoTurno: payload.periodoTurno || "DIA",
        setor: payload.setor || "MFE",
        tipoEquipamentoBruto: payload.tipoEquipamentoBruto || "EQUIPAMENTO",
        tipoEquipamento: payload.tipoEquipamento || "Outro",
        placa: resolvedPlaca,
        placaReserva: resolvedReserva,
        placaBruta: String(payload.placaBruta || resolvedPlaca || ""),
        regime: payload.regime || "12 HORAS",
        regimeHoras: Number(payload.regimeHoras) || 12,
        horarioVale: payload.horarioVale || "07 X 17:30",
        horarioInicio: payload.horarioInicio || "07:00",
        horarioFim: payload.horarioFim || "17:30",
        centroCusto: payload.centroCusto || "",
        local: payload.local || "PORTO",
        sublocal: payload.sublocal || "",
        local1: payload.local1 || payload.local || "",
        local2: payload.local2 || "",
        tagProgramacao: payload.tagProgramacao || "",
        descricaoAtividade: payload.descricaoAtividade || "",
        responsavelVale: payload.responsavelVale || "",
        telefoneVale: payload.telefoneVale || "",
        dono: payload.dono || "BUSATO",
        operador: resolvedOperador,
        os: payload.os || "",
        os1: payload.os1 || payload.os || "",
        os2: payload.os2 || "",
      };
      list.push(novo);
      created.push(novo);
    }

    // Mescla inteligente com busato_registros: preserva Corretivas, Atrasos, Placas/Motoristas confirmados e Escalas manuais!
    let maxRegId = registros.reduce((m, r) => Math.max(m, r.id || 0), 0);
    const upsertedRegistros: RegistroOperacional[] = [];
    const matchedEquipShiftKeys = new Set<string>();

    const opSet = new Set<string>((cadastros.operadores || []).map((o: any) => o.nome));
    const eqSet = new Set<string>((cadastros.equipamentos || []).map((e: any) => e.placa));
    const locSet = new Set<string>((cadastros.locais || []).map((l: any) => l.nome));
    let maxOpId = (cadastros.operadores || []).reduce((m: number, x: any) => Math.max(m, x.id || 0), 0);
    let maxEqId = (cadastros.equipamentos || []).reduce((m: number, x: any) => Math.max(m, x.id || 0), 0);
    let maxLocId = (cadastros.locais || []).reduce((m: number, x: any) => Math.max(m, x.id || 0), 0);

    for (const p of created) {
      const cleanEquipName = (p.tagProgramacao || p.tipoEquipamentoBruto)
        .replace(/^BUSATO_/i, "")
        .replace(/\s*-\s*TERCEIROS/i, "")
        .trim();
      const pNight = p.periodoTurno === "NOITE" || isNightShift(p.horarioInicio);
      matchedEquipShiftKeys.add(`${p.data}__${cleanEquipName.toUpperCase()}__${pNight ? "N" : "D"}`);

      // Procura atendimento existente do mesmo dia (priorizando o que já tem corretiva/operação ao vivo)
      const existing = existingCandidates.find((r) => {
        if (r.data !== p.data || matchedRegIds.has(r.id)) return false;
        const rNight = isNightShift(r.horarioProgramadoApresentacao);
        if (p.os && r.ordemServico && r.ordemServico.trim().toUpperCase() === p.os.trim().toUpperCase()) {
          return true;
        }
        if (
          p.os1 &&
          r.ordemServico &&
          r.ordemServico.toUpperCase().includes(p.os1.trim().toUpperCase())
        ) {
          return true;
        }
        if (
          (r.equipamentoNome || "").trim().toUpperCase() === cleanEquipName.toUpperCase() &&
          rNight === pNight
        ) {
          return true;
        }
        if (
          p.placa !== "A DEFINIR" &&
          (r.placaPrincipal || "").trim().toUpperCase() === p.placa &&
          rNight === pNight
        ) {
          return true;
        }
        return false;
      });

      if (existing) {
        matchedRegIds.add(existing.id);
        const keepLivePlate =
          Boolean(existing.placaPrincipal && existing.placaPrincipal !== "A DEFINIR") &&
          (Boolean(existing.confirmacaoCampo?.confirmado) ||
            hasLiveOperationalHistory(existing) ||
            p.placa === "A DEFINIR");
        const finalPlaca = keepLivePlate ? existing.placaPrincipal : p.placa || existing.placaPrincipal;
        const finalReserva =
          existing.houveTrocaEquipamento || existing.confirmacaoCampo?.confirmado
            ? existing.placaReserva
            : existing.placaReserva ?? p.placaReserva;
        const finalOperador =
          existing.operador &&
          existing.operador !== "A DEFINIR" &&
          (Boolean(existing.confirmacaoCampo?.confirmado) ||
            hasLiveOperationalHistory(existing) ||
            p.operador === "A DEFINIR")
            ? existing.operador
            : p.operador || existing.operador;
        const finalFrente =
          existing.confirmacaoCampo?.confirmado && existing.frenteServico
            ? existing.frenteServico
            : p.sublocal
            ? `${p.local} - ${p.sublocal}`
            : p.local || existing.frenteServico || "Operação Portuária Geral";

        // Mantém a aba Programação coerente caso campo/CCO já tenha confirmado troca no dia
        p.placa = finalPlaca;
        p.placaReserva = finalReserva;
        p.operador = finalOperador;

        const mergedReg = recalculateRecordMetrics({
          ...existing,
          setor: p.setor || existing.setor,
          tipoEquipamento: p.tipoEquipamento || existing.tipoEquipamento,
          subcategoria:
            p.secao === "EVENTUAL"
              ? "Contingência / Eventual"
              : p.periodoTurno === "NOITE"
              ? "Turno Noite"
              : existing.subcategoria || "Habitual",
          equipamentoNome: cleanEquipName,
          equipamentoBruto: p.tipoEquipamentoBruto,
          regimeHoras: p.regimeHoras,
          ordemServico: p.os || existing.ordemServico,
          responsavel: p.responsavelVale
            ? `${p.responsavelVale} (Letra ${p.letra})`
            : existing.responsavel || `Letra ${p.letra} (${p.periodoTurno})`,
          frenteServico: finalFrente,
          atividade: p.descricaoAtividade || existing.atividade || p.tagProgramacao || p.tipoEquipamentoBruto,
          operador: finalOperador,
          placaPrincipal: finalPlaca,
          placaReserva: finalReserva,
          letra: p.letra,
          area: p.setor === "TPM" ? "TPM" : "MINÉRIO",
        });

        const regIdx = registros.findIndex((x) => x.id === existing.id);
        if (regIdx !== -1) registros[regIdx] = mergedReg;
        upsertedRegistros.push(mergedReg);
      } else {
        const novoReg = recalculateRecordMetrics({
          id: ++maxRegId,
          data: p.data,
          setor: p.setor,
          tipoEquipamento: p.tipoEquipamento,
          subcategoria:
            p.secao === "EVENTUAL"
              ? "Contingência / Eventual"
              : p.periodoTurno === "NOITE"
              ? "Turno Noite"
              : "Habitual",
          equipamentoNome: cleanEquipName,
          equipamentoBruto: p.tipoEquipamentoBruto,
          regimeHoras: p.regimeHoras,
          ordemServico: p.os,
          responsavel: p.responsavelVale
            ? `${p.responsavelVale} (Letra ${p.letra})`
            : `Letra ${p.letra} (${p.periodoTurno})`,
          frenteServico: p.sublocal ? `${p.local} - ${p.sublocal}` : p.local || "Operação Portuária Geral",
          atividade: p.descricaoAtividade || p.tagProgramacao || p.tipoEquipamentoBruto,
          operador: p.operador,
          placaPrincipal: p.placa,
          placaReserva: p.placaReserva,
          statusCodigo: "OPERANDO",
          statusApresentacao: "NO_HORARIO",
          horarioProgramadoApresentacao: p.horarioInicio,
          horarioApresentacao: p.horarioInicio,
          corretivas: [],
          almoco: null,
          desvios: [],
          horasProgramadas: 10.5,
          origem: "PORTO11_PROGRAMACAO",
          letra: p.letra,
          area: p.setor === "TPM" ? "TPM" : "MINÉRIO",
        });
        registros.push(novoReg);
        upsertedRegistros.push(novoReg);
      }

      // Auto-popular Cadastros (Operadores, Equipamentos e Locais) a partir da planilha
      if (p.operador && p.operador !== "A DEFINIR" && !p.operador.includes("EXTRA") && !opSet.has(p.operador)) {
        opSet.add(p.operador);
        cadastros.operadores.push({
          id: ++maxOpId,
          nome: p.operador,
          funcao: "Operador / Motorista",
          turnoHabitual: p.letra,
          matricula: "",
          status: "ATIVO",
        });
      }
      if (p.placa && p.placa !== "A DEFINIR" && !eqSet.has(p.placa)) {
        eqSet.add(p.placa);
        cadastros.equipamentos.push({
          id: ++maxEqId,
          placa: p.placa,
          tipoEquipamento: p.tipoEquipamento,
          equipamentoNome: cleanEquipName,
          setor: p.setor,
          regimeHoras: p.regimeHoras,
          status: "ATIVO",
        });
      }
      if (p.local && !locSet.has(p.local)) {
        locSet.add(p.local);
        cadastros.locais.push({
          id: ++maxLocId,
          nome: p.local,
          tipo: "AREA",
          setor: p.setor,
          descricao: "Importado da Programação PORTO11",
          status: "ATIVO",
        });
      }
    }

    // Remove APENAS duplicatas órfãs vazias geradas anteriormente pela planilha (NUNCA remove registros com corretivas, desvios, atrasos, confirmações ou escalas manuais!)
    const staleEmptyIds: number[] = [];
    for (let i = registros.length - 1; i >= 0; i--) {
      const r = registros[i];
      if (!importedDates.has(r.data)) continue;
      if (matchedRegIds.has(r.id)) continue;
      if (upsertedRegistros.some((u) => u.id === r.id)) continue;
      if (hasLiveOperationalHistory(r)) continue;
      if (r.origem && r.origem !== "PORTO11_PROGRAMACAO") continue;

      const rNight = isNightShift(r.horarioProgramadoApresentacao);
      const eqKey = `${r.data}__${(r.equipamentoNome || "").trim().toUpperCase()}__${rNight ? "N" : "D"}`;
      if (matchedEquipShiftKeys.has(eqKey)) {
        staleEmptyIds.push(r.id);
        registros.splice(i, 1);
      }
    }

    if (staleEmptyIds.length > 0) {
      try {
        const savedStr = localStorage.getItem(LS_REG_DIFF_KEY);
        if (savedStr) {
          const parsed = JSON.parse(savedStr);
          const staleSet = new Set<number>(staleEmptyIds);
          const nextUp = Array.isArray(parsed.upserted)
            ? parsed.upserted.filter((u: any) => !staleSet.has(Number(u?.id)))
            : [];
          const nextDel = Array.from(
            new Set<number>([...(parsed.deletedIds || []), ...staleEmptyIds])
          );
          localStorage.setItem(
            LS_REG_DIFF_KEY,
            JSON.stringify({ upserted: nextUp, deletedIds: nextDel })
          );
        }
      } catch {}
      try {
        const db = supabase as any;
        await db.from("busato_registros").delete().in("id", staleEmptyIds);
      } catch {}
    }

    await saveOverrideProgramacao(created);
    await saveOverrideRegistro(upsertedRegistros);
    saveOverrideCadastros(cadastros);

    return created.length;
  } finally {
    ccoBulkSyncInFlight = false;
  }
}

export async function apiLimparTodosDadosCCO(): Promise<void> {
  memoryProgramacoes = [];
  memoryRegistros = [];
  memoryCadastros = {
    operadores: [],
    equipamentos: [],
    locais: [],
    servicos: [],
    justificativas: [],
    fidelizacao: [],
  };
  try {
    localStorage.removeItem(LS_PROG_DIFF_KEY);
    localStorage.removeItem(LS_REG_DIFF_KEY);
    localStorage.removeItem(LS_CAD_KEY);
    localStorage.setItem(LS_CCO_CLEARED_KEY, "true");
  } catch {}
  try {
    const db = supabase as any;
    await Promise.all([
      db.from("busato_programacao").delete().gte("id", 0),
      db.from("busato_registros").delete().gte("id", 0),
      db.from("busato_cadastros").upsert({
        id: "default",
        payload: {
          operadores: [],
          equipamentos: [],
          locais: [],
          servicos: [],
          justificativas: [],
          _cleared: true,
        },
        updated_at: new Date().toISOString(),
      }),
    ]);
  } catch {}
}

/**
 * Sincroniza toda a Programação de um dia (da planilha PORTO11) diretamente para a Operação CCO!
 * Cria ou atualiza os atendimentos em `registros` para que apareçam na Operação Diária ao Vivo,
 * Painel Analítico, Corretivas do Dia e Boletim de Medição.
 */
export async function apiSincronizarProgramacaoParaOperacao(
  dataIso: string,
  modoStatus: "NO_HORARIO" | "AGUARDANDO" = "NO_HORARIO"
): Promise<{ sincronizados: number; criados: number; atualizados: number }> {
  const progDia = await fetchProgramacaoDia(dataIso);
  if (progDia.length === 0) {
    throw new Error(`Nenhuma programação encontrada para a data ${dataIso}.`);
  }

  const { registros, cadastros } = await ensureMemoryStore();
  const fidelizacaoRules = Array.isArray(cadastros.fidelizacao)
    ? cadastros.fidelizacao
    : [];
  let maxId = registros.reduce((m, r) => Math.max(m, r.id || 0), 0);

  const existentesDia = registros.filter((r) => r.data === dataIso);
  const usedIds = new Set<number>();
  const upserted: RegistroOperacional[] = [];
  let criados = 0;
  let atualizados = 0;

  for (const p of progDia) {
    const cleanEquipName = (p.tagProgramacao || p.tipoEquipamentoBruto)
      .replace(/^BUSATO_/i, "")
      .replace(/\s*-\s*TERCEIROS/i, "")
      .trim();

    const fidRule = resolveFidelizacaoForProgramacao(p, fidelizacaoRules);
    const rulePlaca = String(fidRule?.placa || "").trim().toUpperCase();
    const ruleOperador = String(fidRule?.operador || "").trim().toUpperCase();
    const effPlaca =
      rulePlaca && (!p.placa || p.placa === "A DEFINIR" || fidRule?.priorizarNaImportacao !== false)
        ? rulePlaca
        : p.placa;
    const effOperador =
      ruleOperador &&
      (!p.operador || p.operador === "A DEFINIR" || fidRule?.priorizarNaImportacao !== false)
        ? ruleOperador
        : p.operador;

    // Tenta achar registro existente do mesmo dia pela OS, TAG/Equipamento+Turno ou Placa+Turno (sem colidir duas linhas no mesmo registro)
    const foundIdx = registros.findIndex(
      (r) =>
        r.data === dataIso &&
        !usedIds.has(r.id) &&
        ((p.os && r.ordemServico === p.os) ||
          (r.equipamentoNome === cleanEquipName &&
            (r.horarioProgramadoApresentacao || "07:00") === p.horarioInicio) ||
          (effPlaca !== "A DEFINIR" &&
            r.placaPrincipal === effPlaca &&
            (r.horarioProgramadoApresentacao || "07:00") === p.horarioInicio))
    );

    if (foundIdx !== -1 && existentesDia.length > 0) {
      const cur = registros[foundIdx];
      usedIds.add(cur.id);
      const preserveConfirmed = Boolean(
        cur.confirmacaoCampo?.confirmado || cur.houveTrocaEquipamento || cur.trocaDiariaRegistrada
      );
      const merged = recalculateRecordMetrics({
        ...cur,
        setor: p.setor || cur.setor,
        tipoEquipamento: p.tipoEquipamento || cur.tipoEquipamento,
        equipamentoNome: cleanEquipName,
        equipamentoBruto: p.tipoEquipamentoBruto,
        regimeHoras: p.regimeHoras,
        ordemServico: p.os || cur.ordemServico,
        responsavel: p.responsavelVale
          ? `${p.responsavelVale} (Letra ${p.letra})`
          : cur.responsavel || `Letra ${p.letra} (${p.periodoTurno})`,
        frenteServico:
          cur.confirmacaoCampo?.confirmado && cur.frenteServico
            ? cur.frenteServico
            : p.sublocal
            ? `${p.local} - ${p.sublocal}`
            : p.local || cur.frenteServico,
        atividade: p.descricaoAtividade || cur.atividade || p.tagProgramacao || p.tipoEquipamentoBruto,
        operador:
          preserveConfirmed && cur.operador && cur.operador !== "A DEFINIR"
            ? cur.operador
            : effOperador || cur.operador,
        placaPrincipal:
          preserveConfirmed && cur.placaPrincipal && cur.placaPrincipal !== "A DEFINIR"
            ? cur.placaPrincipal
            : effPlaca || cur.placaPrincipal,
        placaReserva: preserveConfirmed ? cur.placaReserva : cur.placaReserva ?? p.placaReserva,
        letra: p.letra,
        area: p.setor === "TPM" ? "TPM" : "MINÉRIO",
      });
      registros[foundIdx] = merged;
      upserted.push(merged);
      atualizados++;
    } else {
      const novo = recalculateRecordMetrics({
        id: ++maxId,
        data: p.data,
        setor: p.setor,
        tipoEquipamento: p.tipoEquipamento,
        subcategoria:
          p.secao === "EVENTUAL"
            ? "Contingência / Eventual"
            : p.periodoTurno === "NOITE"
            ? "Turno Noite"
            : "Habitual",
        equipamentoNome: cleanEquipName,
        equipamentoBruto: p.tipoEquipamentoBruto,
        regimeHoras: p.regimeHoras,
        ordemServico: p.os,
        responsavel: p.responsavelVale
          ? `${p.responsavelVale} (Letra ${p.letra})`
          : `Letra ${p.letra} (${p.periodoTurno})`,
        frenteServico: p.sublocal
          ? `${p.local} - ${p.sublocal}`
          : p.local || "Operação Portuária Geral",
        atividade: p.descricaoAtividade || p.tagProgramacao || p.tipoEquipamentoBruto,
        operador: effOperador,
        placaPrincipal: effPlaca,
        placaReserva: p.placaReserva,
        statusCodigo: modoStatus === "AGUARDANDO" ? "AGUARDANDO_APRESENTACAO" : "OPERANDO",
        statusApresentacao: modoStatus,
        horarioProgramadoApresentacao: p.horarioInicio,
        horarioApresentacao: p.horarioInicio,
        corretivas: [],
        almoco: null,
        desvios: [],
        horasProgramadas: 10.5,
        origem: "PORTO11_PROGRAMACAO",
        letra: p.letra,
        area: p.setor === "TPM" ? "TPM" : "MINÉRIO",
      });
      registros.push(novo);
      upserted.push(novo);
      criados++;
    }
  }

  if (upserted.length > 0) {
    ccoBulkSyncInFlight = true;
    try {
      await saveOverrideRegistro(upserted);
    } finally {
      ccoBulkSyncInFlight = false;
    }
  }

  return {
    sincronizados: upserted.length,
    criados,
    atualizados,
  };
}
