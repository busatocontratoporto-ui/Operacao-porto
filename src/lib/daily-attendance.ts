import { supabase } from '@/integrations/supabase/client';

export interface AttendanceMutationInput {
  id?: string | null;
  employee_id: string;
  date: string;
  status: string;
  observation?: string | null;
  dias_afastamento?: number | null;
  cid?: string | null;
  crm?: string | null;
  mode?: 'insert' | 'upsert' | 'update';
}

export interface AttendanceMutationResult {
  error: { message: string; code?: string } | null;
  usedSchemaFallback: boolean;
}

function isMissingMedicalColumnError(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err?.message) return false;
  const msg = err.message.toLowerCase();
  return (
    (msg.includes('dias_afastamento') || msg.includes('cid') || msg.includes('crm')) &&
    (msg.includes('schema cache') || msg.includes('column') || err.code === 'PGRST204')
  );
}

function buildFallbackObservation(input: AttendanceMutationInput): string {
  const baseObs = (input.observation || '').trim();
  if (input.status !== 'atestado' && input.status !== 'afastamento') {
    return baseObs;
  }
  const parts: string[] = [];
  const dias = Math.max(1, Number(input.dias_afastamento || 1));
  parts.push(`${dias}d`);
  const cid = (input.cid || '').trim().toUpperCase();
  const crm = (input.crm || '').trim().toUpperCase();
  if (cid) parts.push(`CID: ${cid}`);
  if (crm) parts.push(`CRM: ${crm}`);
  const metaTag = `[${parts.join(' | ')}]`;
  if (!baseObs) return metaTag;
  if (baseObs.includes(metaTag)) return baseObs;
  return `${metaTag} ${baseObs}`;
}

export function calcReturnDateIso(startIso: string, dias?: number | null): string {
  if (!startIso) return '';
  const n = Math.max(1, Number(dias || 1));
  const d = new Date(`${startIso}T00:00:00`);
  if (isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function saveAttendanceRecord(
  input: AttendanceMutationInput
): Promise<AttendanceMutationResult> {
  const isMedical = input.status === 'atestado' || input.status === 'afastamento';
  const cleanObs = (input.observation || '').trim();

  const fullPayload = {
    employee_id: input.employee_id,
    date: input.date,
    status: input.status,
    observation: cleanObs,
    dias_afastamento: isMedical ? Math.max(1, Number(input.dias_afastamento || 1)) : null,
    cid: isMedical ? (input.cid || '').trim().toUpperCase() || null : null,
    crm: isMedical ? (input.crm || '').trim().toUpperCase() || null : null,
  };

  const runMutation = async (payload: Record<string, unknown>) => {
    if (input.mode === 'update' && input.id) {
      return supabase.from('daily_attendance').update(payload as never).eq('id', input.id);
    }
    if (input.mode === 'insert') {
      return supabase.from('daily_attendance').insert(payload as never);
    }
    return supabase
      .from('daily_attendance')
      .upsert(payload as never, { onConflict: 'employee_id,date' });
  };

  const { error } = await runMutation(fullPayload);
  if (!error) {
    return { error: null, usedSchemaFallback: false };
  }

  if (!isMissingMedicalColumnError(error)) {
    return { error: { message: error.message, code: error.code }, usedSchemaFallback: false };
  }

  const corePayload = {
    employee_id: input.employee_id,
    date: input.date,
    status: input.status,
    observation: buildFallbackObservation(input),
  };

  const { error: fallbackError } = await runMutation(corePayload);
  if (fallbackError) {
    return {
      error: { message: fallbackError.message, code: fallbackError.code },
      usedSchemaFallback: true,
    };
  }

  return { error: null, usedSchemaFallback: true };
}
