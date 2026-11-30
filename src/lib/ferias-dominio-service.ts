import { supabase } from '@/integrations/supabase/client';
import { FERIAS_PORTO_SEED, type DominioFeriasRecord } from './ferias-porto-seed';
import { normalizeCargo, parseLetraTurno } from './colaboradores-import';
import { logAudit } from './audit';

export interface DpVacationMeta {
  codigo: number;
  venctoFerias: string;
  feriasVencidas: number;
  feriasProporcionais: string;
  inicioAquisitivo: string;
  fimAquisitivo: string;
  diasDireito: number;
  diasGozados: number;
  diasRestantes: number;
  limiteGozo: string;
  diasAfastamento: number;
  diasFaltas: number;
  inicioAquisitivo2?: string | null;
  fimAquisitivo2?: string | null;
  diasDireito2?: number | null;
  limiteGozo2?: string | null;
  dataBaseRelatorio?: string;
}

const MESES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export function normalizePersonName(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9 ]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function namesReferToSamePerson(nameA: string, nameB: string): boolean {
  const a = normalizePersonName(nameA);
  const b = normalizePersonName(nameB);
  if (!a || !b) return false;
  if (a === b) return true;
  // Nomes longos truncados em 40 caracteres no relatório PDF do Domínio
  if (Math.min(a.length, b.length) >= 25 && (a.startsWith(b) || b.startsWith(a))) {
    return true;
  }
  const ta = a.split(' ');
  const tb = b.split(' ');
  if (ta.length >= 3 && tb.length >= 3) {
    const sameLastTwo =
      ta[ta.length - 1] === tb[tb.length - 1] &&
      ta[ta.length - 2] === tb[tb.length - 2];
    const similarFirst =
      ta[0] === tb[0] ||
      (Math.min(ta[0].length, tb[0].length) >= 4 &&
        (ta[0].startsWith(tb[0]) || tb[0].startsWith(ta[0])));
    if (sameLastTwo && similarFirst) return true;
  }
  return false;
}

export function findMatchingFuncionario<T extends { id: string; nome: string }>(
  rec: { nomePdf: string; nomeCompletoPlanilha?: string | null },
  list: T[],
  excludeIds?: Set<string>
): T | undefined {
  const normPdf = normalizePersonName(rec.nomePdf);
  const normFull = rec.nomeCompletoPlanilha ? normalizePersonName(rec.nomeCompletoPlanilha) : '';

  // 1. Exact match first
  const exact = list.find((f) => {
    if (excludeIds?.has(f.id)) return false;
    const fn = normalizePersonName(f.nome);
    return fn === normPdf || (normFull && fn === normFull);
  });
  if (exact) return exact;

  // 2. Fuzzy/abbreviated match
  return list.find((f) => {
    if (excludeIds?.has(f.id)) return false;
    return (
      namesReferToSamePerson(rec.nomePdf, f.nome) ||
      (rec.nomeCompletoPlanilha ? namesReferToSamePerson(rec.nomeCompletoPlanilha, f.nome) : false)
    );
  });
}

export function recordToDpMeta(rec: DominioFeriasRecord): DpVacationMeta {
  return {
    codigo: rec.codigo,
    venctoFerias: rec.venctoFerias,
    feriasVencidas: rec.feriasVencidas,
    feriasProporcionais: rec.feriasProporcionais,
    inicioAquisitivo: rec.inicioAquisitivo,
    fimAquisitivo: rec.fimAquisitivo,
    diasDireito: rec.diasDireito,
    diasGozados: rec.diasGozados,
    diasRestantes: rec.diasRestantes,
    limiteGozo: rec.limiteGozo,
    diasAfastamento: rec.diasAfastamento,
    diasFaltas: rec.diasFaltas,
    inicioAquisitivo2: rec.inicioAquisitivo2,
    fimAquisitivo2: rec.fimAquisitivo2,
    diasDireito2: rec.diasDireito2,
    limiteGozo2: rec.limiteGozo2,
    dataBaseRelatorio: rec.dataBaseRelatorio,
  };
}

export function encodeDpVacationMeta(meta: DpVacationMeta): string {
  return JSON.stringify(meta);
}

export function decodeDpVacationMeta(raw?: string | null): DpVacationMeta | null {
  if (!raw || !raw.trim().startsWith('{')) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DpVacationMeta>;
    if (!parsed.limiteGozo || !parsed.inicioAquisitivo || !parsed.fimAquisitivo) return null;
    return {
      codigo: Number(parsed.codigo || 0),
      venctoFerias: String(parsed.venctoFerias || parsed.fimAquisitivo),
      feriasVencidas: Number(parsed.feriasVencidas || 0),
      feriasProporcionais: String(parsed.feriasProporcionais || '00/12'),
      inicioAquisitivo: String(parsed.inicioAquisitivo),
      fimAquisitivo: String(parsed.fimAquisitivo),
      diasDireito: Number(parsed.diasDireito ?? 30),
      diasGozados: Number(parsed.diasGozados || 0),
      diasRestantes: Number(parsed.diasRestantes ?? 30),
      limiteGozo: String(parsed.limiteGozo),
      diasAfastamento: Number(parsed.diasAfastamento || 0),
      diasFaltas: Number(parsed.diasFaltas || 0),
      inicioAquisitivo2: parsed.inicioAquisitivo2 || null,
      fimAquisitivo2: parsed.fimAquisitivo2 || null,
      diasDireito2: parsed.diasDireito2 ?? null,
      limiteGozo2: parsed.limiteGozo2 || null,
      dataBaseRelatorio: parsed.dataBaseRelatorio || '',
    };
  } catch {
    return null;
  }
}

export function findSeedForEmployeeName(nome?: string | null): DominioFeriasRecord | null {
  if (!nome) return null;
  for (const r of FERIAS_PORTO_SEED) {
    if (
      namesReferToSamePerson(r.nomePdf, nome) ||
      (r.nomeCompletoPlanilha && namesReferToSamePerson(r.nomeCompletoPlanilha, nome))
    ) {
      return r;
    }
  }
  return null;
}

// ============================================================================
// Leitor Nativo de PDF "PROGRAMAÇÃO DE FÉRIAS" (Domínio Sistemas) no Navegador
// ============================================================================

async function inflateBytesBrowser(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  for (const fmt of ['deflate', 'deflate-raw'] as const) {
    try {
      const ds = new DecompressionStream(fmt);
      const writer = ds.writable.getWriter();
      writer.write(data);
      writer.close();
      const resp = new Response(ds.readable);
      const ab = await resp.arrayBuffer();
      return new Uint8Array(ab);
    } catch {
      // tenta próximo formato
    }
  }
  return null;
}

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

function parseCMapText(cmapText: string): Map<number, string> {
  const map = new Map<number, string>();
  const bfcharBlocks = [...cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)];
  for (const b of bfcharBlocks) {
    const pairs = [...b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)];
    for (const p of pairs) {
      const gid = parseInt(p[1], 16);
      const hexU = p[2];
      let str = '';
      for (let i = 0; i < hexU.length; i += 4) {
        str += String.fromCharCode(parseInt(hexU.slice(i, i + 4), 16));
      }
      map.set(gid, str);
    }
  }
  const bfrangeBlocks = [...cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)];
  for (const b of bfrangeBlocks) {
    const ranges = [...b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)];
    for (const r of ranges) {
      const start = parseInt(r[1], 16);
      const end = parseInt(r[2], 16);
      let code = parseInt(r[3], 16);
      for (let g = start; g <= end; g++) {
        map.set(g, String.fromCharCode(code++));
      }
    }
  }
  return map;
}

function brToIso(s: string): string | null {
  const clean = s.trim();
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(clean)) return null;
  const [d, m, y] = clean.split('/');
  return `${y}-${m}-${d}`;
}

function parseBrNum(s: string): number {
  if (!s || s.includes('..')) return 0;
  const n = parseFloat(s.replace(',', '.'));
  return Number.isNaN(n) ? 0 : n;
}

export async function parseDominioFeriasPdf(buffer: ArrayBuffer): Promise<DominioFeriasRecord[]> {
  const bytes = new Uint8Array(buffer);
  const latin = bytesToLatin1(bytes);

  const objects = new Map<number, { dict: string; stream: Uint8Array | null }>();
  const objRegex = /(\d+)\s+0\s+obj\b/g;
  let m: RegExpExecArray | null;

  while ((m = objRegex.exec(latin)) !== null) {
    const id = parseInt(m[1], 10);
    const bodyStart = m.index + m[0].length;
    const endObjIdx = latin.indexOf('endobj', bodyStart);
    if (endObjIdx === -1) continue;
    const rawObj = latin.slice(bodyStart, endObjIdx);
    const streamKw = rawObj.indexOf('stream');
    if (streamKw !== -1 && (streamKw < 3 || rawObj.slice(streamKw - 3, streamKw) !== 'end')) {
      const dict = rawObj.slice(0, streamKw);
      let sStart = bodyStart + streamKw + 6;
      if (bytes[sStart] === 0x0d && bytes[sStart + 1] === 0x0a) sStart += 2;
      else if (bytes[sStart] === 0x0a || bytes[sStart] === 0x0d) sStart += 1;
      const endStreamIdx = latin.indexOf('endstream', sStart);
      if (endStreamIdx === -1) continue;
      let sEnd = endStreamIdx;
      while (sEnd > sStart && (bytes[sEnd - 1] === 0x0a || bytes[sEnd - 1] === 0x0d)) sEnd--;
      let streamBytes: Uint8Array | null = bytes.subarray(sStart, sEnd);
      if (/\/FlateDecode\b/.test(dict)) {
        streamBytes = await inflateBytesBrowser(streamBytes);
      }
      objects.set(id, { dict, stream: streamBytes });
    } else {
      objects.set(id, { dict: rawObj, stream: null });
    }
  }

  const fontCMaps = new Map<string, Map<number, string>>();
  for (const [, obj] of objects.entries()) {
    const nm = obj.dict.match(/\/Name\s*\/(F\d+)/);
    const tu = obj.dict.match(/\/ToUnicode\s+(\d+)\s+0\s+R/);
    if (nm && tu) {
      const cmapObj = objects.get(parseInt(tu[1], 10));
      if (cmapObj?.stream) {
        fontCMaps.set(nm[1], parseCMapText(bytesToLatin1(cmapObj.stream)));
      }
    }
  }

  let dataBaseRelatorio = new Date().toISOString().slice(0, 10);
  const visualRows: { x: number; y: number; text: string }[][] = [];

  for (const [, obj] of objects.entries()) {
    if (!/\/Type\s*\/Page\b/.test(obj.dict)) continue;
    const cm = obj.dict.match(/\/Contents\s*\[?\s*(\d+)\s+0\s+R/);
    if (!cm) continue;
    const contentObj = objects.get(parseInt(cm[1], 10));
    if (!contentObj?.stream) continue;
    const txt = bytesToLatin1(contentObj.stream);

    let curFont = 'F10';
    let curX = 0;
    let curY = 0;
    const items: { x: number; y: number; text: string }[] = [];

    for (const line of txt.split(/\r\n|\r|\n/)) {
      const fm = line.match(/\/(F\d+)\s+[\d.]+\s+Tf/);
      if (fm) curFont = fm[1];
      const tm = line.match(/[\d.-]+\s+[\d.-]+\s+[\d.-]+\s+[\d.-]+\s+([\d.-]+)\s+([\d.-]+)\s+Tm/);
      if (tm) {
        curX = parseFloat(tm[1]);
        curY = parseFloat(tm[2]);
      }
      const tj = line.match(/<([0-9A-Fa-f]+)>\s*Tj/);
      if (tj) {
        const hex = tj[1];
        const cmap = fontCMaps.get(curFont);
        let decoded = '';
        for (let i = 0; i < hex.length; i += 4) {
          decoded += cmap?.get(parseInt(hex.slice(i, i + 4), 16)) || '';
        }
        if (decoded.trim()) {
          items.push({ x: curX, y: curY, text: decoded.trim() });
        }
      }
    }

    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: { y: number; items: { x: number; y: number; text: string }[] }[] = [];
    for (const it of items) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.y - it.y) <= 2.5) last.items.push(it);
      else rows.push({ y: it.y, items: [it] });
    }
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      visualRows.push(r.items);
    }
  }

  const parsedRecords: DominioFeriasRecord[] = [];
  let current: DominioFeriasRecord | null = null;

  for (const row of visualRows) {
    const fullText = row.map((i) => i.text).join(' ');
    if (fullText.includes('Data base:')) {
      const dm = fullText.match(/(\d{2}\/\d{2}\/\d{4})/);
      if (dm) dataBaseRelatorio = brToIso(dm[1]) || dataBaseRelatorio;
    }

    const byCol = (minX: number, maxX: number) =>
      row
        .filter((i) => i.x >= minX && i.x <= maxX)
        .map((i) => i.text)
        .join(' ')
        .trim();

    const codStr = byCol(0, 32);
    const nomeStr = byCol(33, 198);
    const admStr = byCol(199, 248);
    const vencStr = byCol(249, 298);
    const ferVencStr = byCol(299, 314);
    const ferProStr = byCol(315, 348);
    const iniAqStr = byCol(349, 408);
    const fimAqStr = byCol(409, 468);
    const iniGozoStr = byCol(469, 520);
    const diasGozoProgStr = byCol(521, 548);
    const diasDirStr = byCol(595, 628);
    const diasGozStr = byCol(629, 649);
    const diasRestStr = byCol(650, 671);
    const limGozoStr = byCol(672, 720);
    const diasAfastStr = byCol(721, 748);
    const diasFaltasStr = byCol(749, 790);

    const admIso = brToIso(admStr);
    const vencIso = brToIso(vencStr);
    const iniAqIso = brToIso(iniAqStr);
    const fimAqIso = brToIso(fimAqStr);
    const limGozoIso = brToIso(limGozoStr);

    if (/^\d+$/.test(codStr) && nomeStr && admIso && iniAqIso && fimAqIso && limGozoIso) {
      const seedHint = findSeedForEmployeeName(nomeStr);
      current = {
        codigo: parseInt(codStr, 10),
        nomePdf: nomeStr,
        nomeCompletoPlanilha: seedHint?.nomeCompletoPlanilha || null,
        cargoSugerido: seedHint?.cargoSugerido || 'Operador',
        letraTurnoSugerido: seedHint?.letraTurnoSugerido || '',
        atendimentoSugerido: seedHint?.atendimentoSugerido || '',
        polivalenciaSugerida: seedHint?.polivalenciaSugerida || '',
        dataAdmissao: admIso,
        venctoFerias: vencIso || fimAqIso,
        feriasVencidas: parseInt(ferVencStr || '0', 10) || 0,
        feriasProporcionais: ferProStr || '00/12',
        inicioAquisitivo: iniAqIso,
        fimAquisitivo: fimAqIso,
        inicioGozo: brToIso(iniGozoStr),
        diasProgramados: parseBrNum(diasGozoProgStr) || null,
        diasDireito: parseBrNum(diasDirStr),
        diasGozados: parseInt(diasGozStr || '0', 10) || 0,
        diasRestantes: parseInt(diasRestStr || '30', 10) || 30,
        limiteGozo: limGozoIso,
        diasAfastamento: parseInt(diasAfastStr.replace(/\D/g, '') || '0', 10) || 0,
        diasFaltas: parseInt(diasFaltasStr.replace(/\D/g, '') || '0', 10) || 0,
        inicioAquisitivo2: null,
        fimAquisitivo2: null,
        diasDireito2: null,
        limiteGozo2: null,
        dataBaseRelatorio,
      };
      parsedRecords.push(current);
    } else if (!codStr && !nomeStr && iniAqIso && fimAqIso && current) {
      current.inicioAquisitivo2 = iniAqIso;
      current.fimAquisitivo2 = fimAqIso;
      current.diasDireito2 = parseBrNum(diasDirStr);
      current.limiteGozo2 = limGozoIso;
      const af2 = parseInt(diasAfastStr.replace(/\D/g, '') || '0', 10) || 0;
      const fa2 = parseInt(diasFaltasStr.replace(/\D/g, '') || '0', 10) || 0;
      current.diasAfastamento += af2;
      current.diasFaltas += fa2;
    }
  }

  return parsedRecords;
}

// ============================================================================
// Sincronização em Lote com Supabase (funcionarios + vacation_control)
// ============================================================================

let inFlightSync: Promise<{
  total: number;
  updatedEmployees: number;
  createdEmployees: number;
  syncedVacations: number;
}> | null = null;

export async function syncDominioFeriasToSupabase(
  records: DominioFeriasRecord[] = FERIAS_PORTO_SEED,
  options: { createMissing?: boolean } = { createMissing: true }
): Promise<{
  total: number;
  updatedEmployees: number;
  createdEmployees: number;
  syncedVacations: number;
}> {
  if (inFlightSync) return inFlightSync;

  inFlightSync = (async () => {
    try {
      const [fRes, vRes] = await Promise.all([
        supabase.from('funcionarios').select('id, nome, data_admissao, status_colaborador'),
        supabase.from('vacation_control').select('*'),
      ]);

      if (fRes.error) throw fRes.error;

      const existingFuncs = [...(fRes.data || [])];
      const existingVacByEmp = new Map(
        (vRes.data || []).map((v) => [v.employee_id, v])
      );

      const claimedIds = new Set<string>();
      const updatesToRun: { id: string; data_admissao: string }[] = [];
      const missingToInsert: {
        rec: DominioFeriasRecord;
        payload: Record<string, unknown>;
      }[] = [];
      const matchedPairs: { empId: string; rec: DominioFeriasRecord }[] = [];

      for (const rec of records) {
        const match = findMatchingFuncionario(rec, existingFuncs, claimedIds);
        if (match) {
          claimedIds.add(match.id);
          matchedPairs.push({ empId: match.id, rec });
          if (match.data_admissao !== rec.dataAdmissao) {
            updatesToRun.push({ id: match.id, data_admissao: rec.dataAdmissao });
          }
        } else if (options.createMissing !== false) {
          const cargo = normalizeCargo(rec.cargoSugerido || 'Operador');
          const { turno, letra, statusHint } = parseLetraTurno(rec.letraTurnoSugerido);
          const dept =
            cargo.toUpperCase().includes('SEGURAN') || rec.atendimentoSugerido.toUpperCase() === 'TST'
              ? 'SSMA'
              : cargo.toUpperCase() === 'CCO'
                ? 'CCO'
                : 'Contrato Porto';

          missingToInsert.push({
            rec,
            payload: {
              nome: rec.nomeCompletoPlanilha || rec.nomePdf,
              cargo,
              departamento: dept,
              contrato_vinculado: 'Contrato Porto',
              turno,
              letra,
              frente_atendimento: rec.atendimentoSugerido || null,
              polivalencia: rec.polivalenciaSugerida || null,
              status_colaborador: statusHint || 'ATIVO',
              data_admissao: rec.dataAdmissao,
              escolaridade: '',
              graduacao: '',
              pos_graduacao: false,
              pos_graduacao_tipo: '',
            },
          });
        }
      }

      // 1. Update data_admissao in fast parallel chunks of 15
      let updatedEmployees = 0;
      for (let i = 0; i < updatesToRun.length; i += 15) {
        const batch = updatesToRun.slice(i, i + 15);
        const results = await Promise.all(
          batch.map((u) =>
            supabase
              .from('funcionarios')
              .update({ data_admissao: u.data_admissao })
              .eq('id', u.id)
          )
        );
        updatedEmployees += results.filter((r) => !r.error).length;
      }

      // 2. Insert missing active Porto employees if any
      let createdEmployees = 0;
      if (missingToInsert.length > 0) {
        const { data: insertedRows, error: insErr } = await supabase
          .from('funcionarios')
          .insert(missingToInsert.map((m) => m.payload))
          .select('id, nome');
        if (!insErr && insertedRows) {
          createdEmployees = insertedRows.length;
          insertedRows.forEach((ins, idx) => {
            if (missingToInsert[idx]) {
              matchedPairs.push({ empId: ins.id, rec: missingToInsert[idx].rec });
            }
          });
        }
      }

      // 3. Batch upsert into vacation_control (preserving scheduled vacations)
      const nowIso = new Date().toISOString();
      const vacPayloads = matchedPairs.map(({ empId, rec }) => {
        const prev = existingVacByEmp.get(empId);
        const meta = recordToDpMeta(rec);

        let startDate = prev?.start_date || null;
        let endDate = prev?.end_date || null;
        let daysCount = prev?.days_count || Math.max(1, Math.round(rec.diasRestantes || 30));
        let scheduledMonth = prev?.scheduled_month || '';

        if (rec.inicioGozo) {
          startDate = rec.inicioGozo;
          daysCount = rec.diasProgramados || 30;
          const dt = new Date(rec.inicioGozo + 'T00:00:00');
          scheduledMonth = MESES_PT[dt.getMonth()] || scheduledMonth;
          const endDt = new Date(dt);
          endDt.setDate(endDt.getDate() + daysCount - 1);
          endDate = endDt.toISOString().slice(0, 10);
        }

        return {
          employee_id: empId,
          days_count: daysCount,
          scheduled_month: scheduledMonth,
          start_date: startDate,
          end_date: endDate,
          remaining_days: startDate ? Math.max(0, 30 - daysCount) : (rec.diasRestantes ?? 30),
          observation: prev?.observation || '',
          last_vacation_year1: `${rec.inicioAquisitivo}..${rec.fimAquisitivo}`,
          last_vacation_year2: encodeDpVacationMeta(meta),
          updated_at: nowIso,
        };
      });

      let syncedVacations = 0;
      for (let i = 0; i < vacPayloads.length; i += 100) {
        const chunk = vacPayloads.slice(i, i + 100);
        const { error: vacErr } = await supabase
          .from('vacation_control')
          .upsert(chunk, { onConflict: 'employee_id' });
        if (!vacErr) syncedVacations += chunk.length;
      }

      await logAudit({
        action: 'ferias_dp_synced',
        table_name: 'vacation_control',
        new_data: {
          total_records: records.length,
          updated_employees: updatedEmployees,
          created_employees: createdEmployees,
          synced_vacations: syncedVacations,
          data_base_relatorio: records[0]?.dataBaseRelatorio || null,
        },
      });

      return {
        total: records.length,
        updatedEmployees,
        createdEmployees,
        syncedVacations,
      };
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}
