import * as XLSX from 'xlsx-js-style';
import { parseExcelDate } from './excel';

export interface ParsedColaboradorRecord {
  nome: string;
  cpf: string | null;
  email: string;
  telefone: string;
  cargo: string;
  departamento: string;
  contrato_vinculado: string | null;
  turno: string;
  letra: string;
  frente_atendimento: string;
  polivalencia: string;
  status_colaborador: 'ATIVO' | 'RESERVA/CB' | 'AFASTADO' | 'DESLIGADO';
  data_admissao: string | null;
  ultima_ferias: string | null;
  escolaridade: string;
  graduacao: string;
  pos_graduacao: boolean;
  pos_graduacao_tipo: string;
}

export function normalizeCpf(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length <= 11 ? digits.padStart(11, '0') : digits.slice(0, 11);
}

export function formatCpf(cpf?: string | null): string {
  const d = String(cpf || '').replace(/\D/g, '');
  if (d.length !== 11) return cpf || '';
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9, 11)}`;
}

export function normalizeCargo(raw: unknown): string {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return 'Operador';
  const upper = s.toUpperCase();
  if (upper === 'MOTORISTA') return 'Motorista';
  if (upper === 'OPERADOR DE MINI CARREGADEIRA') return 'Operador de Mini Carregadeira';
  if (upper === 'OPERADOR DE EQUIPAMENTOS') return 'Operador de Equipamentos';
  if (upper === 'ENCARREGADO') return 'Encarregado';
  if (upper === 'SUPERVISOR') return 'Supervisor';
  if (upper === 'CCO') return 'CCO';
  if (upper === 'AUXILIAR ADMINISTRATIVO') return 'Auxiliar Administrativo';
  if (upper.includes('TECNICO DE SEGURANCA') || upper.includes('TECNICO DE SEGURANÇA')) {
    return upper.includes('II') ? 'Técnico de Segurança do Trabalho II' : 'Técnico de Segurança do Trabalho';
  }
  if (upper.includes('GERENTE')) return 'Gerente / Preposto';
  return s;
}

export function parseLetraTurno(raw: unknown): {
  turno: string;
  letra: string;
  statusHint?: 'RESERVA/CB' | 'AFASTADO';
} {
  const text = String(raw ?? '').trim().toUpperCase();
  if (!text) return { turno: '', letra: '' };
  if (text.includes('AFAST')) return { turno: '', letra: '', statusHint: 'AFASTADO' };
  if (text === 'ADM' || text.includes('ADMINISTRAT')) return { turno: 'adm', letra: '' };
  if (text.includes('CB')) {
    return {
      turno: '',
      letra: 'CB',
      statusHint: text.includes('RESERVA') ? 'RESERVA/CB' : undefined,
    };
  }
  const letra = text.includes('A') && !text.includes('DIA B') && !text.includes('NOITE B')
    ? (text.startsWith('B') ? 'B' : 'A')
    : text.startsWith('B')
      ? 'B'
      : text.startsWith('A')
        ? 'A'
        : '';

  const isNoite = text.includes('NOITE');
  const isDia = text.includes('DIA');
  if (isDia && letra === 'A') return { turno: 'dia_a', letra: 'A' };
  if (isDia && letra === 'B') return { turno: 'dia_b', letra: 'B' };
  if (isNoite && letra === 'A') return { turno: 'noite_a', letra: 'A' };
  if (isNoite && letra === 'B') return { turno: 'noite_b', letra: 'B' };
  return { turno: '', letra };
}

function inferDepartamentoPorto(cargo: string, atendimento: string): string {
  const c = cargo.toUpperCase();
  const a = atendimento.toUpperCase();
  if (c.includes('SEGURANÇA') || c.includes('SEGURANCA') || a === 'TST') return 'SSMA';
  if (c === 'CCO') return 'CCO';
  return 'Contrato Porto';
}

function getCol(row: Record<string, unknown>, ...candidates: string[]): unknown {
  const entries = Object.entries(row);
  for (const cand of candidates) {
    const target = cand.trim().toLowerCase();
    const hit = entries.find(([k]) => k.trim().toLowerCase() === target);
    if (hit !== undefined && String(hit[1] ?? '').trim() !== '') return hit[1];
  }
  return '';
}

function mergeRecord(
  map: Map<string, ParsedColaboradorRecord>,
  rec: ParsedColaboradorRecord
) {
  const key = rec.cpf ? `cpf:${rec.cpf}` : `nome:${rec.nome.toUpperCase()}`;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, rec);
    return;
  }
  // If collaborator already exists in main Porto sheet and also appears in USINA, link both contracts
  if (existing.departamento !== rec.departamento && rec.departamento === 'Contrato Usina') {
    existing.contrato_vinculado = 'Contrato Usina';
  }
  if (!existing.telefone && rec.telefone) existing.telefone = rec.telefone;
  if (!existing.data_admissao && rec.data_admissao) existing.data_admissao = rec.data_admissao;
  if (!existing.ultima_ferias && rec.ultima_ferias) existing.ultima_ferias = rec.ultima_ferias;
  if (!existing.frente_atendimento && rec.frente_atendimento) existing.frente_atendimento = rec.frente_atendimento;
  if (!existing.polivalencia && rec.polivalencia) existing.polivalencia = rec.polivalencia;
}

/**
 * Lê tanto a planilha multi-abas padrão COLABORADORES PORTO.xlsx (Colaboradores, USINA, DESLIGADOS)
 * quanto planilhas simples de 1 aba.
 */
export async function parseColaboradoresWorkbook(buffer: ArrayBuffer): Promise<ParsedColaboradorRecord[]> {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const map = new Map<string, ParsedColaboradorRecord>();

  const hasPortoLayout = wb.SheetNames.some((n) => {
    const u = n.trim().toUpperCase();
    return u === 'COLABORADORES' || u === 'USINA' || u === 'DESLIGADOS';
  });

  if (hasPortoLayout) {
    // 1. Aba principal: Colaboradores
    const colabSheetName = wb.SheetNames.find((n) => n.trim().toUpperCase() === 'COLABORADORES');
    if (colabSheetName) {
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[colabSheetName], { defval: '' });
      for (const row of rows) {
        const nome = String(getCol(row, 'NOME', 'Nome') || '').trim();
        const cpf = normalizeCpf(getCol(row, 'CPF'));
        if (!nome || (!cpf && nome.toUpperCase() === 'AFASTADO')) continue;

        const cargo = normalizeCargo(getCol(row, 'FUNÇÃO', 'FUNCAO', 'Cargo'));
        const atendimento = String(getCol(row, 'ATENDIMENTO', 'Atendimento') || '').trim();
        const rawStatus = String(getCol(row, 'STATUS', 'Status') || '').trim();
        const { turno, letra, statusHint } = parseLetraTurno(getCol(row, 'LETRA / TURNO', 'Turno'));

        let status_colaborador: ParsedColaboradorRecord['status_colaborador'] = statusHint || 'ATIVO';
        if (rawStatus.toUpperCase().includes('AFAST')) status_colaborador = 'AFASTADO';

        const isSharedUsina = rawStatus.toUpperCase().includes('USINA');
        const departamento = inferDepartamentoPorto(cargo, atendimento);

        mergeRecord(map, {
          nome,
          cpf: cpf || null,
          email: String(getCol(row, 'E-MAIL', 'EMAIL', 'Email') || '').trim(),
          telefone: String(getCol(row, 'CONTATO', 'TELEFONE', 'Telefone') || '').trim(),
          cargo,
          departamento,
          contrato_vinculado: isSharedUsina ? 'Contrato Usina' : 'Contrato Porto',
          turno,
          letra,
          frente_atendimento: atendimento,
          polivalencia: rawStatus,
          status_colaborador,
          data_admissao: parseExcelDate(getCol(row, 'DATA DE ADMISSÃO', 'DATA ADMISSÃO', 'Data Admissão', 'Admissão')),
          ultima_ferias: parseExcelDate(getCol(row, 'ÚLTIMA DATA DE FÉRIAS', 'ÚLTIMA FÉRIAS', 'ULTIMA FERIAS', 'Última Férias')),
          escolaridade: String(getCol(row, 'ESCOLARIDADE', 'Escolaridade') || '').trim(),
          graduacao: String(getCol(row, 'GRADUAÇÃO', 'Graduacao') || '').trim(),
          pos_graduacao: String(getCol(row, 'PÓS-GRADUAÇÃO', 'Pos-Graduacao') || '').toLowerCase() === 'sim',
          pos_graduacao_tipo: String(getCol(row, 'TIPO PÓS-GRADUAÇÃO', 'Tipo Pos-Graduacao') || '').trim(),
        });
      }
    }

    // 2. Aba USINA (linha 0 contém apenas "USINA", registros a partir da linha 1)
    const usinaSheetName = wb.SheetNames.find((n) => n.trim().toUpperCase() === 'USINA');
    if (usinaSheetName) {
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[usinaSheetName], { header: 1, defval: '' });
      for (let i = 1; i < matrix.length; i++) {
        const r = matrix[i] || [];
        const nome = String(r[1] ?? '').trim();
        if (!nome) continue;
        const cpf = normalizeCpf(r[0]);
        const cargo = normalizeCargo(r[2]);
        const { turno, letra, statusHint } = parseLetraTurno(r[3]);
        const col4 = String(r[4] ?? '').trim();
        const col5 = String(r[5] ?? '').trim();
        const col6 = String(r[6] ?? '').trim();

        // Linha 1 de USINA às vezes tem telefone em col5 ou observação em col6
        const looksLikePhone = (v: string) => /\d{4,}/.test(v.replace(/\D/g, ''));
        const atendimento = looksLikePhone(col4) ? '' : col4;
        const telefone = looksLikePhone(col5) ? col5 : looksLikePhone(col4) ? col4 : '';
        const obs = col6 && col6.toUpperCase() !== 'USINA' ? col6 : '';

        mergeRecord(map, {
          nome,
          cpf: cpf || null,
          email: '',
          telefone,
          cargo,
          departamento: 'Contrato Usina',
          contrato_vinculado: 'Contrato Usina',
          turno,
          letra,
          frente_atendimento: atendimento,
          polivalencia: obs,
          status_colaborador: statusHint || 'ATIVO',
          data_admissao: null,
          ultima_ferias: null,
          escolaridade: '',
          graduacao: '',
          pos_graduacao: false,
          pos_graduacao_tipo: '',
        });
      }
    }

    // 3. Aba DESLIGADOS
    const desligadosSheetName = wb.SheetNames.find((n) => n.trim().toUpperCase() === 'DESLIGADOS');
    if (desligadosSheetName) {
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[desligadosSheetName], { defval: '' });
      for (const row of rows) {
        const nome = String(getCol(row, 'NOME', 'Nome') || '').trim();
        if (!nome) continue;
        const cpf = normalizeCpf(getCol(row, 'CPF'));
        const cargo = normalizeCargo(getCol(row, 'FUNÇÃO', 'FUNCAO', 'Cargo'));
        const atendimento = String(getCol(row, 'ATENDIMENTO', 'Atendimento') || '').trim();
        const rawStatus = String(getCol(row, 'STATUS', 'Status') || '').trim();
        const { turno, letra } = parseLetraTurno(getCol(row, 'LETRA / TURNO', 'Turno'));

        mergeRecord(map, {
          nome,
          cpf: cpf || null,
          email: '',
          telefone: String(getCol(row, 'CONTATO', 'TELEFONE') || '').trim(),
          cargo,
          departamento: inferDepartamentoPorto(cargo, atendimento),
          contrato_vinculado: 'Contrato Porto',
          turno,
          letra,
          frente_atendimento: atendimento,
          polivalencia: rawStatus || 'DESLIGADO',
          status_colaborador: 'DESLIGADO',
          data_admissao: parseExcelDate(getCol(row, 'DATA DE ADMISSÃO', 'DATA ADMISSÃO', 'Data Admissão')),
          ultima_ferias: parseExcelDate(getCol(row, 'ÚLTIMA DATA DE FÉRIAS', 'ÚLTIMA FÉRIAS')),
          escolaridade: '',
          graduacao: '',
          pos_graduacao: false,
          pos_graduacao_tipo: '',
        });
      }
    }

    return Array.from(map.values());
  }

  // Fallback para planilhas genéricas de 1 aba
  const sheetName = wb.SheetNames[0];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' });
  for (const row of rawRows) {
    const nome = String(getCol(row, 'Nome', 'NOME', 'Colaborador') || '').trim();
    if (!nome) continue;
    const cpf = normalizeCpf(getCol(row, 'CPF', 'cpf'));
    const cargo = normalizeCargo(getCol(row, 'Cargo', 'Função', 'FUNÇÃO'));
    const atendimento = String(getCol(row, 'Atendimento', 'ATENDIMENTO', 'Frente') || '').trim();
    const departamento = String(getCol(row, 'Departamento', 'DEPARTAMENTO') || '').trim() || inferDepartamentoPorto(cargo, atendimento);
    const { turno, letra, statusHint } = parseLetraTurno(getCol(row, 'Turno', 'LETRA / TURNO', 'Escala'));
    const letraExplicita = String(getCol(row, 'Letra', 'LETRA') || '').trim().toUpperCase();

    mergeRecord(map, {
      nome,
      cpf: cpf || null,
      email: String(getCol(row, 'Email', 'E-mail', 'EMAIL') || '').trim(),
      telefone: String(getCol(row, 'Telefone', 'Contato', 'CONTATO') || '').trim(),
      cargo,
      departamento,
      contrato_vinculado: String(getCol(row, 'Contrato', 'Contrato Vinculado') || '').trim() || null,
      turno,
      letra: letraExplicita || letra,
      frente_atendimento: atendimento,
      polivalencia: String(getCol(row, 'Polivalência', 'Polivalencia', 'Status') || '').trim(),
      status_colaborador: statusHint || 'ATIVO',
      data_admissao: parseExcelDate(getCol(row, 'Data Admissão', 'Data de Admissão', 'Data Admissao', 'Admissão')),
      ultima_ferias: parseExcelDate(getCol(row, 'Última Férias', 'Última Data de Férias', 'Ultima Ferias', 'Últimas Férias')),
      escolaridade: String(getCol(row, 'Escolaridade') || '').trim(),
      graduacao: String(getCol(row, 'Graduação', 'Graduacao') || '').trim(),
      pos_graduacao: String(getCol(row, 'Pós-Graduação', 'Pos-Graduacao') || '').toLowerCase() === 'sim',
      pos_graduacao_tipo: String(getCol(row, 'Tipo Pós-Graduação', 'Tipo Pos-Graduacao') || '').trim(),
    });
  }

  return Array.from(map.values());
}

import type { DpVacationMeta } from './ferias-dominio-service';

export type FeriasSituacao = 'VENCIDA' | 'VENCENDO' | 'EM_DIA' | 'SEM_DATA';

export interface FeriasElegibilidade {
  dataBase: string | null; // início aquisitivo DP, última férias ou data de admissão
  origemBase: 'DP_RELATORIO' | 'ULTIMA_FERIAS' | 'ADMISSAO' | null;
  proximoVencimento: string | null; // Limite p/ Gozo (se concessivo aberto) ou Fim Aquisitivo
  limiteGozo: string | null; // Data limite máxima CLT antes de dobrar
  inicioAquisitivo: string | null;
  fimAquisitivo: string | null;
  feriasVencidasCount: number; // 0 ou 1+ períodos aquisitivos completos em aberto
  feriasProporcionais: string | null; // ex: "08/12"
  diasDireito: number | null; // ex: 30, 22.5, 20
  diasAfastamento: number;
  diasFaltas: number;
  codigoDp: number | null;
  diasParaVencer: number | null;
  diasParaLimiteGozo: number | null;
  programadaNoPrazo: boolean;
  programadaAtrasada: boolean;
  diasParaInicioGozo: number | null;
  situacao: FeriasSituacao;
}

function toIsoLocal(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function calcAvosProporcionais(inicioCiclo: Date, refDate: Date): number {
  if (refDate < inicioCiclo) return 0;
  let avos = 0;
  for (let m = 0; m < 12; m++) {
    const startM = new Date(inicioCiclo.getFullYear(), inicioCiclo.getMonth() + m, inicioCiclo.getDate());
    const endM = new Date(inicioCiclo.getFullYear(), inicioCiclo.getMonth() + m + 1, inicioCiclo.getDate());
    endM.setDate(endM.getDate() - 1);
    if (refDate >= endM) {
      avos++;
    } else if (refDate >= startM) {
      const diffDays = Math.round((refDate.getTime() - startM.getTime()) / 86400000) + 1;
      if (diffDays >= 15) avos++;
      break;
    } else {
      break;
    }
  }
  return Math.min(12, Math.max(0, avos));
}

function buildCycleFromDate(anchor: Date, yearOffset: number): { inicio: Date; fim: Date } {
  const inicio = new Date(anchor.getFullYear() + yearOffset, anchor.getMonth(), anchor.getDate());
  const fim = new Date(anchor.getFullYear() + yearOffset + 1, anchor.getMonth(), anchor.getDate());
  fim.setDate(fim.getDate() - 1);
  return { inicio, fim };
}

export function calcularSituacaoFerias(
  dataAdmissao?: string | null,
  ultimaFerias?: string | null,
  dpMeta?: DpVacationMeta | null,
  scheduled?: { startDate?: string | null; endDate?: string | null } | null
): FeriasElegibilidade {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayIso = toIsoLocal(today);

  const schedStart = scheduled?.startDate || null;
  const diasParaInicioGozo = schedStart
    ? Math.round((new Date(`${schedStart}T00:00:00`).getTime() - today.getTime()) / 86400000)
    : null;

  const evalScheduledFlags = (limIso: string | null) => {
    const programadaNoPrazo = Boolean(schedStart && limIso && schedStart <= limIso);
    const programadaAtrasada = Boolean(schedStart && limIso && schedStart > limIso);
    return { programadaNoPrazo, programadaAtrasada };
  };

  // 1. Caso possua dados oficiais do Relatório DP (Domínio Sistemas)
  if (dpMeta && dpMeta.inicioAquisitivo && dpMeta.fimAquisitivo && dpMeta.limiteGozo) {
    // Se o usuário registrou uma última férias concluída após o fim do 1º período aquisitivo do PDF,
    // avança automaticamente para o 2º período aquisitivo (se existir no relatório).
    const quitouPrimeiroPeriodo =
      Boolean(ultimaFerias && ultimaFerias > dpMeta.fimAquisitivo);

    if (!quitouPrimeiroPeriodo) {
      const limDate = new Date(`${dpMeta.limiteGozo}T00:00:00`);
      const fimAqDate = new Date(`${dpMeta.fimAquisitivo}T00:00:00`);
      const diasParaLimite = Math.round((limDate.getTime() - today.getTime()) / 86400000);
      const diasParaFimAq = Math.round((fimAqDate.getTime() - today.getTime()) / 86400000);

      const temPeriodoVencido = dpMeta.feriasVencidas >= 1 || dpMeta.fimAquisitivo <= todayIso;
      const { programadaNoPrazo, programadaAtrasada } = evalScheduledFlags(dpMeta.limiteGozo);

      // Recalcula avos dinâmicos quando a data atual já passou da data-base do PDF
      let feriasProporcionais = dpMeta.feriasProporcionais;
      let diasDireito = dpMeta.diasDireito;
      if (dpMeta.dataBaseRelatorio && todayIso > dpMeta.dataBaseRelatorio && dpMeta.diasAfastamento === 0 && dpMeta.diasFaltas === 0) {
        const propStart = temPeriodoVencido
          ? new Date(fimAqDate.getFullYear(), fimAqDate.getMonth(), fimAqDate.getDate() + 1)
          : new Date(`${dpMeta.inicioAquisitivo}T00:00:00`);
        const avosAtual = calcAvosProporcionais(propStart, today);
        feriasProporcionais = `${String(avosAtual).padStart(2, '0')}/12`;
        if (!temPeriodoVencido) {
          diasDireito = avosAtual * 2.5;
        }
      }

      let situacao: FeriasSituacao = 'EM_DIA';
      if (temPeriodoVencido) {
        if (programadaNoPrazo) {
          situacao = 'VENCENDO';
        } else {
          // <= 60 dias para o Limite p/ Gozo sem férias programadas no prazo = Crítico / Risco de Dobra CLT
          situacao = diasParaLimite <= 60 ? 'VENCIDA' : 'VENCENDO';
        }
      }

      return {
        dataBase: dpMeta.inicioAquisitivo,
        origemBase: 'DP_RELATORIO',
        proximoVencimento: temPeriodoVencido ? dpMeta.limiteGozo : dpMeta.fimAquisitivo,
        limiteGozo: dpMeta.limiteGozo,
        inicioAquisitivo: dpMeta.inicioAquisitivo,
        fimAquisitivo: dpMeta.fimAquisitivo,
        feriasVencidasCount: temPeriodoVencido ? Math.max(1, dpMeta.feriasVencidas) : 0,
        feriasProporcionais,
        diasDireito,
        diasAfastamento: dpMeta.diasAfastamento || 0,
        diasFaltas: dpMeta.diasFaltas || 0,
        codigoDp: dpMeta.codigo || null,
        diasParaVencer: temPeriodoVencido ? diasParaLimite : diasParaFimAq,
        diasParaLimiteGozo: diasParaLimite,
        programadaNoPrazo,
        programadaAtrasada,
        diasParaInicioGozo,
        situacao,
      };
    }

    if (dpMeta.inicioAquisitivo2 && dpMeta.fimAquisitivo2 && dpMeta.limiteGozo2) {
      const limDate2 = new Date(`${dpMeta.limiteGozo2}T00:00:00`);
      const fimAqDate2 = new Date(`${dpMeta.fimAquisitivo2}T00:00:00`);
      const diasParaLimite2 = Math.round((limDate2.getTime() - today.getTime()) / 86400000);
      const diasParaFimAq2 = Math.round((fimAqDate2.getTime() - today.getTime()) / 86400000);
      const temPeriodoVencido2 = dpMeta.fimAquisitivo2 <= todayIso;
      const { programadaNoPrazo, programadaAtrasada } = evalScheduledFlags(dpMeta.limiteGozo2);

      const propStart2 = temPeriodoVencido2
        ? new Date(fimAqDate2.getFullYear(), fimAqDate2.getMonth(), fimAqDate2.getDate() + 1)
        : new Date(`${dpMeta.inicioAquisitivo2}T00:00:00`);
      const avos2 = calcAvosProporcionais(propStart2, today);

      return {
        dataBase: dpMeta.inicioAquisitivo2,
        origemBase: 'DP_RELATORIO',
        proximoVencimento: temPeriodoVencido2 ? dpMeta.limiteGozo2 : dpMeta.fimAquisitivo2,
        limiteGozo: dpMeta.limiteGozo2,
        inicioAquisitivo: dpMeta.inicioAquisitivo2,
        fimAquisitivo: dpMeta.fimAquisitivo2,
        feriasVencidasCount: temPeriodoVencido2 ? 1 : 0,
        feriasProporcionais: `${String(avos2).padStart(2, '0')}/12`,
        diasDireito: temPeriodoVencido2 ? 30 : avos2 * 2.5,
        diasAfastamento: dpMeta.diasAfastamento || 0,
        diasFaltas: dpMeta.diasFaltas || 0,
        codigoDp: dpMeta.codigo || null,
        diasParaVencer: temPeriodoVencido2 ? diasParaLimite2 : diasParaFimAq2,
        diasParaLimiteGozo: diasParaLimite2,
        programadaNoPrazo,
        programadaAtrasada,
        diasParaInicioGozo,
        situacao: temPeriodoVencido2
          ? !programadaNoPrazo && diasParaLimite2 <= 60
            ? 'VENCIDA'
            : 'VENCENDO'
          : 'EM_DIA',
      };
    }
  }

  // 2. Fallback: Cálculo CLT padrão SEMPRE ancorado na Data de Admissão
  // (Última Férias quita os períodos aquisitivos já completados até aquela data, sem alterar o aniversário de admissão).
  const anchorStr = dataAdmissao || ultimaFerias || null;
  if (!anchorStr) {
    return {
      dataBase: null,
      origemBase: null,
      proximoVencimento: null,
      limiteGozo: null,
      inicioAquisitivo: null,
      fimAquisitivo: null,
      feriasVencidasCount: 0,
      feriasProporcionais: null,
      diasDireito: null,
      diasAfastamento: 0,
      diasFaltas: 0,
      codigoDp: null,
      diasParaVencer: null,
      diasParaLimiteGozo: null,
      programadaNoPrazo: false,
      programadaAtrasada: false,
      diasParaInicioGozo,
      situacao: 'SEM_DATA',
    };
  }

  const anchorDate = new Date(`${anchorStr}T00:00:00`);
  if (isNaN(anchorDate.getTime())) {
    return {
      dataBase: null,
      origemBase: null,
      proximoVencimento: null,
      limiteGozo: null,
      inicioAquisitivo: null,
      fimAquisitivo: null,
      feriasVencidasCount: 0,
      feriasProporcionais: null,
      diasDireito: null,
      diasAfastamento: 0,
      diasFaltas: 0,
      codigoDp: null,
      diasParaVencer: null,
      diasParaLimiteGozo: null,
      programadaNoPrazo: false,
      programadaAtrasada: false,
      diasParaInicioGozo,
      situacao: 'SEM_DATA',
    };
  }

  let yearOffset = 0;
  let cycle = buildCycleFromDate(anchorDate, yearOffset);

  if (dataAdmissao && ultimaFerias) {
    // Avança pelos ciclos anuais da admissão já completados antes/até a Última Férias
    while (yearOffset < 50 && toIsoLocal(cycle.fim) <= ultimaFerias) {
      yearOffset++;
      cycle = buildCycleFromDate(anchorDate, yearOffset);
    }
  } else if (!dataAdmissao && ultimaFerias) {
    // Caso só tenha sido informada a Última Férias sem admissão cadastrada
    cycle = buildCycleFromDate(anchorDate, 0);
  }

  const inicioAq = cycle.inicio;
  const fimAq = cycle.fim;
  const inicioAqIso = toIsoLocal(inicioAq);
  const fimAqIso = toIsoLocal(fimAq);

  // Limite máximo CLT p/ gozo dos 30 dias sem dobra: fim do período concessivo (fimAq + 1 ano) - 29 dias
  const fimConcessivo = new Date(fimAq.getFullYear() + 1, fimAq.getMonth(), fimAq.getDate());
  const limConcessivo = new Date(fimConcessivo);
  limConcessivo.setDate(limConcessivo.getDate() - 29);
  const limIso = toIsoLocal(limConcessivo);

  const diasParaFimAq = Math.round((fimAq.getTime() - today.getTime()) / 86400000);
  const diasParaLimite = Math.round((limConcessivo.getTime() - today.getTime()) / 86400000);
  const concluiuAquisitivo = fimAqIso <= todayIso;
  const { programadaNoPrazo, programadaAtrasada } = evalScheduledFlags(limIso);

  // Calcula quantos períodos aquisitivos já completaram até hoje e avos proporcionais do ciclo em curso
  let feriasVencidasCount = 0;
  if (concluiuAquisitivo) {
    let checkOffset = yearOffset;
    let checkCycle = cycle;
    while (checkOffset < yearOffset + 10 && toIsoLocal(checkCycle.fim) <= todayIso) {
      feriasVencidasCount++;
      checkOffset++;
      checkCycle = buildCycleFromDate(anchorDate, checkOffset);
    }
  }

  const propCycleStart = concluiuAquisitivo
    ? new Date(fimAq.getFullYear(), fimAq.getMonth(), fimAq.getDate() + 1)
    : inicioAq;
  const avos = calcAvosProporcionais(propCycleStart, today);
  const feriasProporcionais = `${String(avos).padStart(2, '0')}/12`;
  const diasDireito = concluiuAquisitivo ? 30 : avos * 2.5;

  let situacao: FeriasSituacao = 'EM_DIA';
  if (concluiuAquisitivo) {
    if (programadaNoPrazo) {
      situacao = 'VENCENDO';
    } else {
      situacao = diasParaLimite <= 60 ? 'VENCIDA' : 'VENCENDO';
    }
  }

  return {
    dataBase: inicioAqIso,
    origemBase: dataAdmissao ? 'ADMISSAO' : 'ULTIMA_FERIAS',
    proximoVencimento: concluiuAquisitivo ? limIso : fimAqIso,
    limiteGozo: limIso,
    inicioAquisitivo: inicioAqIso,
    fimAquisitivo: fimAqIso,
    feriasVencidasCount,
    feriasProporcionais,
    diasDireito,
    diasAfastamento: 0,
    diasFaltas: 0,
    codigoDp: null,
    diasParaVencer: concluiuAquisitivo ? diasParaLimite : diasParaFimAq,
    diasParaLimiteGozo: diasParaLimite,
    programadaNoPrazo,
    programadaAtrasada,
    diasParaInicioGozo,
    situacao,
  };
}
