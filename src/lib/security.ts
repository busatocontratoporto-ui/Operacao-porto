/**
 * Central Security & LGPD Utilities — Busato Operação Porto
 * Conformidade: LGPD (Lei 13.709/2018) • ISO/IEC 27001:2022 • OWASP Top 10
 */

export const SESSION_IDLE_TIMEOUT_MS = 45 * 60 * 1000; // 45 minutos
export const SESSION_IDLE_WARNING_MS = 43 * 60 * 1000; // Aviso 2 minutos antes

/**
 * Gera token criptograficamente seguro (CSPRNG) via Web Crypto API.
 * Default: 32 bytes = 256 bits de entropia em Base64URL.
 */
export function generateSecureToken(prefix = 'porto', byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error('Ambiente sem Web Crypto API disponível para geração segura de token.');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64url = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return prefix ? `${prefix}-${b64url}` : b64url;
}

/**
 * Mascara CPF para exibição segura em listagens (LGPD — Minimização / Privacidade).
 * Ex: "123.456.789-00" -> "***.456.789-**"
 */
export function maskCpf(cpf?: string | null): string {
  if (!cpf) return '—';
  const digits = String(cpf).replace(/\D/g, '');
  if (digits.length !== 11) return '***.***.***-**';
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

/**
 * Valida força de senha conforme ISO/IEC 27001 A.5.17.
 * Mínimo 10 caracteres com maiúscula, minúscula, número e caractere especial.
 */
export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (!password || password.length < 10) {
    return { valid: false, reason: 'A senha deve ter no mínimo 10 caracteres.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: 'A senha deve conter ao menos uma letra maiúscula.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: 'A senha deve conter ao menos uma letra minúscula.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, reason: 'A senha deve conter ao menos um número.' };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, reason: 'A senha deve conter ao menos um símbolo (ex: @, #, !, $).' };
  }
  return { valid: true };
}

/**
 * Proteção contra Excel / CSV Formula Injection (DDE / CWE-1236).
 * Evita que células textuais iniciadas por =, +, -, @, TAB ou CR executem comandos ao abrir no Excel.
 */
export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trimStart();
  if (!trimmed) return value;
  // Permite números negativos puros (ex: "-150.50") mas bloqueia fórmulas
  if (/^-[0-9]+([.,][0-9]+)?$/.test(trimmed)) return value;
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${value}`;
  }
  return value;
}

/**
 * Sanitiza todas as propriedades textuais de um array de objetos antes de exportar para Excel/CSV.
 */
export function sanitizeSpreadsheetRows<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.map((row) => {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      clean[k] = sanitizeSpreadsheetCell(v);
    }
    return clean as T;
  });
}

/**
 * Limpa caches locais com dados corporativos/pessoais no encerramento de sessão (LGPD Art. 46).
 * Preserva apenas preferências visuais não sensíveis (tema).
 */
export function clearSensitiveLocalStorage(): void {
  try {
    const sensitivePrefixes = [
      'corporate_cheerleader_',
      'medicao_porto_v1_',
      'gestao_equipamentos_',
      'busato_cco_',
      'busato_registros_',
      'busato_programacao_',
      'user_dept_',
      'disc_',
      'mbti_',
      'bigfive_',
      'gallup_',
      'lpi_',
    ];
    const sensitiveExact = new Set(['dev_master_auth']);
    const keys = Object.keys(localStorage);
    for (const key of keys) {
      if (
        sensitiveExact.has(key) ||
        sensitivePrefixes.some((p) => key.startsWith(p))
      ) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // silencioso em modo privado/restrito
  }
}
