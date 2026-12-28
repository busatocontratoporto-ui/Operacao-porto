import React, { useState, useMemo, useEffect, useRef } from 'react';
import html2canvas from 'html2canvas';
import {
  Copy,
  Check,
  MessageCircle,
  Download,
  Image as ImageIcon,
  FileText,
  Calendar,
  Search,
  RefreshCw,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Save,
  ClipboardList,
  Loader2,
  CheckCircle2,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import type { RegistroOperacional } from '@/lib/busato-service';
import {
  type EquipamentoPorto,
  STATUS_OPERACIONAL_META,
  normalizePlateKey,
} from '@/lib/equipamentos-service';

export type PassagemGrupo = 'MFE' | 'TPM' | 'EXTERNO';
export type PassagemFilterPreset = 'MAQUINAS' | 'CAMINHOES' | 'TODOS_ATIVOS';

interface PassagemItemOverride {
  incluir?: boolean;
  grupo?: PassagemGrupo;
  local?: string;
  observacao?: string;
  forcarStatus?: 'OPERACIONAL' | 'INDISPONIVEL' | 'AUTO';
}

interface PassagemExtraItem {
  id: string;
  codigo: string;
  grupo: PassagemGrupo;
  local: string;
  status: 'OPERACIONAL' | 'INDISPONIVEL';
  observacao?: string;
}

interface PassagemTurnoDraft {
  titulo: string;
  turno: string;
  responsavel: string;
  incluirIndisponiveis: boolean;
  preset: PassagemFilterPreset;
  overrides: Record<string, PassagemItemOverride>;
  extras: PassagemExtraItem[];
  updatedAt: string;
}

interface PassagemTurnoItemView {
  key: string;
  isExtra: boolean;
  codigo: string;
  familia: string;
  grupo: PassagemGrupo;
  local: string;
  observacao: string;
  status: 'OPERACIONAL' | 'INDISPONIVEL';
  statusLabel: string;
  incluir: boolean;
  placaRaw?: string;
}

interface PassagemTurnoModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  equipamentos: EquipamentoPorto[];
  ccoRegistros: RegistroOperacional[];
}

const DOC_ID = 'passagem_turno_frota_v1';
const LS_KEY = 'busato_passagem_turno_frota_v1';

const GRUPOS_ORDEM: PassagemGrupo[] = ['MFE', 'TPM', 'EXTERNO'];

const DEFAULT_DRAFT: PassagemTurnoDraft = {
  titulo: 'PASSAGEM DE SERVIÇO',
  turno: '',
  responsavel: '',
  incluirIndisponiveis: true,
  preset: 'MAQUINAS',
  overrides: {},
  extras: [],
  updatedAt: '',
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateBr(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function getWeekdayPtBr(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const dt = new Date(`${iso}T12:00:00`);
  if (isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('pt-BR', { weekday: 'long' });
}

function formatDisplayCode(eq: EquipamentoPorto): string {
  const clean = String(eq.placa || eq.teTag || '').trim().toUpperCase();
  return clean.replace(/\s+/g, '');
}

function isMaquinaAmarela(eq: EquipamentoPorto): boolean {
  const f = `${eq.tipoFamiliaCCO || ''} ${eq.descricao || ''} ${eq.te || ''}`.toUpperCase();
  return (
    f.includes('MINI CARR') ||
    f.includes('MINI ESCAV') ||
    f.includes('RETRO') ||
    f.includes('PÁ CARR') ||
    f.includes('PA CARR') ||
    f.includes('ESCAVADEIRA') ||
    f.includes('TRATOR') ||
    eq.te?.toUpperCase() === 'MC' ||
    eq.te?.toUpperCase() === 'MEH' ||
    eq.te?.toUpperCase() === 'RE' ||
    eq.te?.toUpperCase() === 'PC'
  );
}

function isCaminhao(eq: EquipamentoPorto): boolean {
  const f = `${eq.tipoFamiliaCCO || ''} ${eq.descricao || ''}`.toUpperCase();
  return (
    f.includes('CAMINH') ||
    f.includes('PIPA') ||
    f.includes('BROOK') ||
    f.includes('BASCULANTE') ||
    f.includes('CAÇAMBA') ||
    f.includes('CACAMBA')
  );
}

function formatLocalLabel(raw?: string | null): string {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (v === 'OFICINA_EXTERNA') return 'Oficina Externa';
  if (v === 'BASE') return 'Base';
  if (v === 'AREA') return 'Área';
  return v;
}

function loadDraftLocal(): PassagemTurnoDraft {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return DEFAULT_DRAFT;
    const parsed = JSON.parse(raw) as Partial<PassagemTurnoDraft>;
    return {
      ...DEFAULT_DRAFT,
      ...parsed,
      overrides: parsed.overrides || {},
      extras: Array.isArray(parsed.extras) ? parsed.extras : [],
    };
  } catch {
    return DEFAULT_DRAFT;
  }
}

async function loadDraftCloud(): Promise<PassagemTurnoDraft | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('busato_cadastros')
      .select('payload')
      .eq('id', DOC_ID)
      .maybeSingle();
    if (!error && data?.payload) {
      const parsed = data.payload as Partial<PassagemTurnoDraft>;
      return {
        ...DEFAULT_DRAFT,
        ...parsed,
        overrides: parsed.overrides || {},
        extras: Array.isArray(parsed.extras) ? parsed.extras : [],
      };
    }
  } catch {
    // fallback local
  }
  return null;
}

async function saveDraftCloud(draft: PassagemTurnoDraft): Promise<void> {
  const updated: PassagemTurnoDraft = {
    ...draft,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(updated));
  } catch {
    // ignore quota
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    await db.from('busato_cadastros').upsert({
      id: DOC_ID,
      payload: updated,
      updated_at: updated.updatedAt,
    });
  } catch {
    // silently keep localStorage
  }
}

export function PassagemTurnoModal({
  open,
  onOpenChange,
  equipamentos,
  ccoRegistros,
}: PassagemTurnoModalProps) {
  const previewCardRef = useRef<HTMLDivElement>(null);

  const [dataRef, setDataRef] = useState<string>(() => todayIso());
  const [draft, setDraft] = useState<PassagemTurnoDraft>(() => loadDraftLocal());
  const [search, setSearch] = useState('');
  const [grupoFilter, setGrupoFilter] = useState<'ALL' | PassagemGrupo>('ALL');
  const [previewMode, setPreviewMode] = useState<'CARD' | 'TEXTO'>('CARD');
  const [telefoneWhatsApp, setTelefoneWhatsApp] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [exportingImg, setExportingImg] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  // Novo item manual
  const [newCodigo, setNewCodigo] = useState('');
  const [newLocal, setNewLocal] = useState('');
  const [newGrupo, setNewGrupo] = useState<PassagemGrupo>('MFE');
  const [newStatus, setNewStatus] = useState<'OPERACIONAL' | 'INDISPONIVEL'>('OPERACIONAL');

  // Carrega último modelo salvo na nuvem ao abrir
  useEffect(() => {
    if (!open) return;
    let active = true;
    loadDraftCloud().then((remote) => {
      if (!active || !remote) return;
      const local = loadDraftLocal();
      if (!local.updatedAt || (remote.updatedAt && remote.updatedAt >= local.updatedAt)) {
        setDraft(remote);
        try {
          localStorage.setItem(LS_KEY, JSON.stringify(remote));
        } catch {
          // ignore
        }
      }
    });
    return () => {
      active = false;
    };
  }, [open]);

  // Mapa com a última frente de serviço registrada no CCO por placa
  const latestCcoFrenteByPlate = useMemo(() => {
    const map = new Map<string, { data: string; frente: string; setor: string }>();
    const sorted = [...ccoRegistros].sort((a, b) => (a.data || '').localeCompare(b.data || ''));
    for (const r of sorted) {
      if (r.statusCodigo === 'CANCELADA') continue;
      const frente = String(r.frenteServico || '').trim();
      const setor = String(r.setor || '').trim().toUpperCase();
      if (!frente && !setor) continue;

      const plates = [r.placaPrincipal, r.placaReserva].filter(Boolean);
      for (const p of plates) {
        const k = normalizePlateKey(p);
        if (k) map.set(k, { data: r.data, frente, setor });
      }
    }
    return map;
  }, [ccoRegistros]);

  const allItems = useMemo<PassagemTurnoItemView[]>(() => {
    const result: PassagemTurnoItemView[] = [];

    for (const eq of equipamentos) {
      if (eq.situacao === 'Inativo' || eq.statusAtual === 'INATIVO') continue;

      const matchesPreset =
        draft.preset === 'TODOS_ATIVOS' ||
        (draft.preset === 'MAQUINAS' && isMaquinaAmarela(eq)) ||
        (draft.preset === 'CAMINHOES' && isCaminhao(eq));

      const key = `eq_${eq.id}`;
      const ov = draft.overrides[key];
      const plateKey = normalizePlateKey(eq.placa || eq.teTag);
      const ccoRef = latestCcoFrenteByPlate.get(plateKey);

      const defaultGrupo: PassagemGrupo =
        eq.localAtual === 'OFICINA_EXTERNA' || (eq.setor || '').toUpperCase() === 'EXTERNO'
          ? 'EXTERNO'
          : (eq.setor || '').toUpperCase() === 'TPM'
          ? 'TPM'
          : 'MFE';

      const defaultLocal =
        formatLocalLabel(ccoRef?.frente) || formatLocalLabel(eq.localAtual) || '';

      const stMeta = STATUS_OPERACIONAL_META[eq.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;
      const autoStatus: 'OPERACIONAL' | 'INDISPONIVEL' = stMeta.isIndisponivel
        ? 'INDISPONIVEL'
        : 'OPERACIONAL';
      const resolvedStatus =
        ov?.forcarStatus && ov.forcarStatus !== 'AUTO' ? ov.forcarStatus : autoStatus;

      const incluir = ov?.incluir !== undefined ? ov.incluir : matchesPreset;

      // Só exibe na lista de edição se pertence ao preset atual OU já foi incluído manualmente
      if (!matchesPreset && !ov?.incluir) continue;

      result.push({
        key,
        isExtra: false,
        codigo: formatDisplayCode(eq),
        familia: eq.tipoFamiliaCCO || eq.descricao || 'Equipamento',
        grupo: ov?.grupo || defaultGrupo,
        local: ov?.local !== undefined ? ov.local : defaultLocal,
        observacao:
          ov?.observacao !== undefined
            ? ov.observacao
            : resolvedStatus === 'INDISPONIVEL'
            ? eq.ultimoMotivo || stMeta.shortLabel
            : '',
        status: resolvedStatus,
        statusLabel:
          resolvedStatus === 'INDISPONIVEL'
            ? stMeta.isIndisponivel
              ? stMeta.shortLabel
              : 'Indisponível'
            : stMeta.shortLabel,
        incluir,
        placaRaw: eq.placa,
      });
    }

    for (const ex of draft.extras) {
      result.push({
        key: `extra_${ex.id}`,
        isExtra: true,
        codigo: ex.codigo,
        familia: 'Item Manual',
        grupo: ex.grupo,
        local: ex.local,
        observacao: ex.observacao || '',
        status: ex.status,
        statusLabel: ex.status === 'OPERACIONAL' ? 'Operacional' : 'Indisponível',
        incluir: true,
      });
    }

    const orderGroup = (g: PassagemGrupo) => GRUPOS_ORDEM.indexOf(g);
    return result.sort(
      (a, b) =>
        orderGroup(a.grupo) - orderGroup(b.grupo) ||
        a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })
    );
  }, [equipamentos, draft, latestCcoFrenteByPlate]);

  const filteredEditItems = useMemo(() => {
    const q = search.trim().toUpperCase();
    return allItems.filter((it) => {
      if (grupoFilter !== 'ALL' && it.grupo !== grupoFilter) return false;
      if (
        q &&
        !it.codigo.toUpperCase().includes(q) &&
        !it.local.toUpperCase().includes(q) &&
        !it.familia.toUpperCase().includes(q) &&
        !it.grupo.toUpperCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allItems, search, grupoFilter]);

  // Agrupamentos finais para o relatório (Operacionais e Indisponíveis)
  const operacionaisByGrupo = useMemo(() => {
    const map: Record<PassagemGrupo, PassagemTurnoItemView[]> = {
      MFE: [],
      TPM: [],
      EXTERNO: [],
    };
    for (const it of allItems) {
      if (!it.incluir || it.status !== 'OPERACIONAL') continue;
      map[it.grupo].push(it);
    }
    return map;
  }, [allItems]);

  const indisponiveisByGrupo = useMemo(() => {
    const map: Record<PassagemGrupo, PassagemTurnoItemView[]> = {
      MFE: [],
      TPM: [],
      EXTERNO: [],
    };
    for (const it of allItems) {
      if (!it.incluir || it.status !== 'INDISPONIVEL') continue;
      map[it.grupo].push(it);
    }
    return map;
  }, [allItems]);

  const totalOperacionais =
    operacionaisByGrupo.MFE.length +
    operacionaisByGrupo.TPM.length +
    operacionaisByGrupo.EXTERNO.length;
  const totalIndisponiveis =
    indisponiveisByGrupo.MFE.length +
    indisponiveisByGrupo.TPM.length +
    indisponiveisByGrupo.EXTERNO.length;

  const weekdayLabel = useMemo(() => getWeekdayPtBr(dataRef), [dataRef]);
  const dataBr = useMemo(() => formatDateBr(dataRef), [dataRef]);

  // Texto exato formatado para WhatsApp (fiel ao modelo do anexo)
  const whatsappText = useMemo(() => {
    const lines: string[] = [];
    lines.push(`📋 *${draft.titulo.trim() || 'PASSAGEM DE SERVIÇO'}*`);
    lines.push(
      `📅 *Data:* ${dataBr}${weekdayLabel ? ` (${weekdayLabel})` : ''}`
    );
    if (draft.turno.trim()) {
      lines.push(`🕐 *Turno:* ${draft.turno.trim()}`);
    }
    if (draft.responsavel.trim()) {
      lines.push(`👤 *Responsável:* ${draft.responsavel.trim()}`);
    }

    lines.push(`🟢 *EQUIPAMENTOS OPERACIONAIS*`);
    lines.push('');

    let wroteAnyOp = false;
    for (const g of GRUPOS_ORDEM) {
      const list = operacionaisByGrupo[g];
      if (list.length === 0) continue;
      wroteAnyOp = true;
      lines.push(`*${g}*`);
      for (const it of list) {
        const localPart = it.local.trim() ? ` – ${it.local.trim()}` : '';
        const obsPart = it.observacao.trim() ? ` (${it.observacao.trim()})` : '';
        lines.push(`• ✅ *${it.codigo}*${localPart}${obsPart}`);
      }
      lines.push('');
    }
    if (!wroteAnyOp) {
      lines.push('_Nenhum equipamento operacional selecionado._');
      lines.push('');
    }

    if (draft.incluirIndisponiveis && totalIndisponiveis > 0) {
      lines.push(`🔴 *EQUIPAMENTOS INDISPONÍVEIS / MANUTENÇÃO*`);
      lines.push('');
      for (const g of GRUPOS_ORDEM) {
        const list = indisponiveisByGrupo[g];
        if (list.length === 0) continue;
        lines.push(`*${g}*`);
        for (const it of list) {
          const localPart = it.local.trim() ? ` – ${it.local.trim()}` : '';
          const obsPart = it.observacao.trim()
            ? ` (${it.observacao.trim()})`
            : ` (${it.statusLabel})`;
          lines.push(`• 🔧 *${it.codigo}*${localPart}${obsPart}`);
        }
        lines.push('');
      }
    }

    lines.push(
      `_Resumo: ${totalOperacionais} operacionais${
        draft.incluirIndisponiveis && totalIndisponiveis > 0
          ? ` | ${totalIndisponiveis} indisponíveis`
          : ''
      }_`
    );

    return lines.join('\n').trim();
  }, [
    draft,
    dataBr,
    weekdayLabel,
    operacionaisByGrupo,
    indisponiveisByGrupo,
    totalOperacionais,
    totalIndisponiveis,
  ]);

  const updateItemOverride = (item: PassagemTurnoItemView, patch: PassagemItemOverride) => {
    if (item.isExtra) {
      const id = item.key.replace(/^extra_/, '');
      setDraft((prev) => ({
        ...prev,
        extras: prev.extras.map((ex) => {
          if (ex.id !== id) return ex;
          return {
            ...ex,
            grupo: patch.grupo ?? ex.grupo,
            local: patch.local !== undefined ? patch.local : ex.local,
            observacao: patch.observacao !== undefined ? patch.observacao : ex.observacao,
            status:
              patch.forcarStatus === 'INDISPONIVEL'
                ? 'INDISPONIVEL'
                : patch.forcarStatus === 'OPERACIONAL'
                ? 'OPERACIONAL'
                : ex.status,
          };
        }),
      }));
      return;
    }

    setDraft((prev) => ({
      ...prev,
      overrides: {
        ...prev.overrides,
        [item.key]: {
          ...(prev.overrides[item.key] || {}),
          ...patch,
        },
      },
    }));
  };

  const handleDeleteExtra = (item: PassagemTurnoItemView) => {
    const id = item.key.replace(/^extra_/, '');
    setDraft((prev) => ({
      ...prev,
      extras: prev.extras.filter((ex) => ex.id !== id),
    }));
  };

  const handleAddExtra = () => {
    const cod = newCodigo.trim().toUpperCase();
    if (!cod) {
      toast.warning('Informe o código ou placa do equipamento.');
      return;
    }
    const extra: PassagemExtraItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      codigo: cod,
      grupo: newGrupo,
      local: newLocal.trim(),
      status: newStatus,
    };
    setDraft((prev) => ({ ...prev, extras: [...prev.extras, extra] }));
    setNewCodigo('');
    setNewLocal('');
    toast.success(`${cod} adicionado em ${newGrupo}.`);
  };

  const handleSyncLocationsFromCco = () => {
    let updated = 0;
    setDraft((prev) => {
      const nextOverrides = { ...prev.overrides };
      for (const eq of equipamentos) {
        const key = `eq_${eq.id}`;
        const plateKey = normalizePlateKey(eq.placa || eq.teTag);
        const ccoRef = latestCcoFrenteByPlate.get(plateKey);
        if (ccoRef?.frente) {
          nextOverrides[key] = {
            ...(nextOverrides[key] || {}),
            local: ccoRef.frente,
          };
          updated++;
        }
      }
      return { ...prev, overrides: nextOverrides };
    });
    if (updated > 0) {
      toast.success(`Locais atualizados a partir do CCO (${updated} equipamento(s)).`);
    } else {
      toast.info('Nenhum local recente encontrado no CCO para preencher automaticamente.');
    }
  };

  const handleSaveModel = async () => {
    setSavingDraft(true);
    await saveDraftCloud(draft);
    setSavingDraft(false);
    toast.success('Modelo de Passagem de Turno salvo para os próximos dias!');
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(whatsappText);
      setCopiedText(true);
      toast.success('Texto copiado! Cole diretamente no grupo do WhatsApp.');
      setTimeout(() => setCopiedText(false), 2500);
      saveDraftCloud(draft).catch(() => {});
    } catch {
      toast.error('Não foi possível copiar automaticamente. Selecione o texto na prévia.');
    }
  };

  const handleOpenWhatsApp = () => {
    const encoded = encodeURIComponent(whatsappText);
    const digits = telefoneWhatsApp.replace(/\D/g, '');
    const url = digits
      ? `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}?text=${encoded}`
      : `https://api.whatsapp.com/send?text=${encoded}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    saveDraftCloud(draft).catch(() => {});
  };

  const renderCardCanvas = async (): Promise<HTMLCanvasElement> => {
    if (previewMode !== 'CARD') {
      setPreviewMode('CARD');
      await new Promise((r) => setTimeout(r, 120));
    }
    const el = previewCardRef.current;
    if (!el) throw new Error('Prévia da imagem não encontrada.');
    return html2canvas(el, {
      scale: 2,
      backgroundColor: '#FFFFFF',
      useCORS: true,
      logging: false,
    });
  };

  const handleDownloadPng = async () => {
    setExportingImg(true);
    try {
      const canvas = await renderCardCanvas();
      const link = document.createElement('a');
      link.download = `Passagem_de_Turno_${dataRef}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      toast.success('Imagem PNG baixada! Pronto para enviar no WhatsApp.');
      saveDraftCloud(draft).catch(() => {});
    } catch {
      toast.error('Erro ao gerar imagem PNG da passagem de turno.');
    } finally {
      setExportingImg(false);
    }
  };

  const handleCopyPng = async () => {
    setExportingImg(true);
    try {
      const canvas = await renderCardCanvas();
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) throw new Error('Falha ao converter imagem.');

      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        toast.success('Imagem copiada! Pressione Ctrl+V no WhatsApp Web.');
      } else {
        const link = document.createElement('a');
        link.download = `Passagem_de_Turno_${dataRef}.png`;
        link.href = URL.createObjectURL(blob);
        link.click();
        toast.info('Seu navegador não permite copiar imagem; o PNG foi baixado.');
      }
      saveDraftCloud(draft).catch(() => {});
    } catch {
      toast.error('Não foi possível copiar a imagem. Tente "Baixar PNG".');
    } finally {
      setExportingImg(false);
    }
  };

  const handleToggleAllVisible = (checked: boolean) => {
    setDraft((prev) => {
      const nextOverrides = { ...prev.overrides };
      for (const it of filteredEditItems) {
        if (it.isExtra) continue;
        nextOverrides[it.key] = {
          ...(nextOverrides[it.key] || {}),
          incluir: checked,
        };
      }
      return { ...prev, overrides: nextOverrides };
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl w-[96vw] max-h-[92vh] overflow-hidden flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 py-4 border-b border-border bg-card shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-700 flex items-center justify-center">
                  <ClipboardList className="w-4 h-4" />
                </div>
                Passagem de Turno / Serviço (WhatsApp)
              </DialogTitle>
              <DialogDescription className="text-xs mt-0.5 ml-10">
                Ajuste equipamentos, setores (MFE / TPM / EXTERNO) e locais — compartilhe como texto ou imagem PNG no WhatsApp
              </DialogDescription>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5"
                disabled={savingDraft}
                onClick={handleSaveModel}
              >
                {savingDraft ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Salvar Modelo
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Corpo dividido: Edição à esquerda | Prévia & Envio WhatsApp à direita */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Lado Esquerdo: Configuração & Tabela Rápida */}
          <div className="lg:col-span-7 flex flex-col min-h-0 border-r border-border overflow-hidden">
            <div className="p-4 space-y-3 border-b border-border bg-muted/20 shrink-0">
              {/* Linha 1: Cabeçalho da Passagem */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div className="sm:col-span-2">
                  <Label className="text-[11px] text-muted-foreground">Título da Mensagem</Label>
                  <Input
                    value={draft.titulo}
                    onChange={(e) => setDraft({ ...draft, titulo: e.target.value })}
                    placeholder="PASSAGEM DE SERVIÇO"
                    className="h-8 text-xs font-semibold mt-1"
                  />
                </div>
                <div>
                  <Label className="text-[11px] text-muted-foreground flex items-center gap-1">
                    <Calendar className="w-3 h-3" /> Data
                  </Label>
                  <Input
                    type="date"
                    value={dataRef}
                    onChange={(e) => setDataRef(e.target.value)}
                    className="h-8 text-xs mt-1 font-mono"
                  />
                </div>
                <div>
                  <Label className="text-[11px] text-muted-foreground">Turno (opcional)</Label>
                  <Input
                    value={draft.turno}
                    onChange={(e) => setDraft({ ...draft, turno: e.target.value })}
                    placeholder="Ex: Dia A, Noite B"
                    className="h-8 text-xs mt-1"
                  />
                </div>
              </div>

              {/* Linha 2: Filtro de frota + Responsável + Toggle Indisponíveis */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase text-muted-foreground mr-0.5">
                    Exibir:
                  </span>
                  {(
                    [
                      ['MAQUINAS', 'Máquinas (MC/MEH/RE)'],
                      ['CAMINHOES', 'Caminhões'],
                      ['TODOS_ATIVOS', 'Toda Frota'],
                    ] as [PassagemFilterPreset, string][]
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, preset: id }))}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all ${
                        draft.preset === id
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        incluirIndisponiveis: !prev.incluirIndisponiveis,
                      }))
                    }
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all flex items-center gap-1 ${
                      draft.incluirIndisponiveis
                        ? 'bg-destructive/10 text-destructive border-destructive/30'
                        : 'bg-background text-muted-foreground border-border'
                    }`}
                  >
                    <Wrench className="w-3 h-3" />
                    {draft.incluirIndisponiveis
                      ? `Indisponíveis: ON (${totalIndisponiveis})`
                      : 'Indisponíveis: OFF'}
                  </button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px] gap-1"
                    onClick={handleSyncLocationsFromCco}
                    title="Puxar automaticamente a frente de serviço mais recente do CCO"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Puxar Locais CCO
                  </Button>
                </div>
              </div>

              {/* Linha 3: Busca e filtro por grupo */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filtrar placa, local ou família..."
                    className="pl-8 h-8 text-xs"
                  />
                </div>
                <Select
                  value={grupoFilter}
                  onValueChange={(v) => setGrupoFilter(v as 'ALL' | PassagemGrupo)}
                >
                  <SelectTrigger className="h-8 w-36 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos Grupos</SelectItem>
                    <SelectItem value="MFE">MFE</SelectItem>
                    <SelectItem value="TPM">TPM</SelectItem>
                    <SelectItem value="EXTERNO">EXTERNO</SelectItem>
                  </SelectContent>
                </Select>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2 text-[11px]"
                    onClick={() => handleToggleAllVisible(true)}
                  >
                    <Eye className="w-3 h-3 mr-1" /> Todos
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2 text-[11px] text-muted-foreground"
                    onClick={() => handleToggleAllVisible(false)}
                  >
                    <EyeOff className="w-3 h-3 mr-1" /> Nenhum
                  </Button>
                </div>
              </div>
            </div>

            {/* Lista editável de equipamentos */}
            <div className="flex-1 overflow-y-auto p-0">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-muted/60 sticky top-0 z-10 border-b border-border text-[10px] font-bold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-2 text-center w-9">On</th>
                    <th className="px-2 py-2 text-left min-w-[105px]">Equipamento</th>
                    <th className="px-2 py-2 text-center w-[108px]">Grupo</th>
                    <th className="px-2 py-2 text-left min-w-[170px]">Local / Frente</th>
                    <th className="px-2 py-2 text-center w-[98px]">Status</th>
                    <th className="px-2 py-2 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {filteredEditItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground text-xs">
                        Nenhum equipamento encontrado para os filtros atuais.
                      </td>
                    </tr>
                  ) : (
                    filteredEditItems.map((it) => (
                      <tr
                        key={it.key}
                        className={`transition-colors ${
                          it.incluir ? 'hover:bg-muted/30' : 'opacity-50 bg-muted/20'
                        }`}
                      >
                        <td className="px-2.5 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={it.incluir}
                            onChange={(e) => updateItemOverride(it, { incluir: e.target.checked })}
                            className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <span className="font-mono font-bold text-foreground">{it.codigo}</span>
                          <span className="block text-[10px] text-muted-foreground truncate max-w-[130px]">
                            {it.familia}
                          </span>
                        </td>
                        <td className="px-2 py-1.5">
                          <Select
                            value={it.grupo}
                            onValueChange={(v) =>
                              updateItemOverride(it, { grupo: v as PassagemGrupo })
                            }
                          >
                            <SelectTrigger className="h-7 text-[11px] font-semibold">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="MFE">MFE</SelectItem>
                              <SelectItem value="TPM">TPM</SelectItem>
                              <SelectItem value="EXTERNO">EXTERNO</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-2 py-1.5">
                          <Input
                            value={it.local}
                            onChange={(e) => updateItemOverride(it, { local: e.target.value })}
                            placeholder="Ex: Pátio P, H26, CAT02..."
                            className="h-7 text-xs"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              updateItemOverride(it, {
                                forcarStatus:
                                  it.status === 'OPERACIONAL' ? 'INDISPONIVEL' : 'OPERACIONAL',
                              })
                            }
                            className={`w-full px-2 py-1 rounded text-[10px] font-bold border transition-colors ${
                              it.status === 'OPERACIONAL'
                                ? 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/25'
                                : 'bg-destructive/15 text-destructive border-destructive/30 hover:bg-destructive/25'
                            }`}
                            title="Clique para alternar entre Operacional e Indisponível"
                          >
                            {it.status === 'OPERACIONAL' ? '✅ Oper.' : '🔧 Manut.'}
                          </button>
                        </td>
                        <td className="px-1.5 py-1.5 text-center">
                          {it.isExtra && (
                            <button
                              type="button"
                              onClick={() => handleDeleteExtra(it)}
                              className="p-1 text-muted-foreground hover:text-destructive rounded"
                              title="Remover item manual"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Rodapé p/ adicionar item manual rápido */}
            <div className="p-3 border-t border-border bg-muted/20 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={newCodigo}
                  onChange={(e) => setNewCodigo(e.target.value)}
                  placeholder="Add manual (ex: RE502)"
                  className="h-8 text-xs w-36 font-mono uppercase"
                />
                <Input
                  value={newLocal}
                  onChange={(e) => setNewLocal(e.target.value)}
                  placeholder="Local (ex: Lavador)"
                  className="h-8 text-xs flex-1 min-w-[130px]"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddExtra();
                    }
                  }}
                />
                <Select value={newGrupo} onValueChange={(v) => setNewGrupo(v as PassagemGrupo)}>
                  <SelectTrigger className="h-8 w-28 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MFE">MFE</SelectItem>
                    <SelectItem value="TPM">TPM</SelectItem>
                    <SelectItem value="EXTERNO">EXTERNO</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={newStatus}
                  onValueChange={(v) => setNewStatus(v as 'OPERACIONAL' | 'INDISPONIVEL')}
                >
                  <SelectTrigger className="h-8 w-28 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="OPERACIONAL">Operacional</SelectItem>
                    <SelectItem value="INDISPONIVEL">Manutenção</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs gap-1"
                  onClick={handleAddExtra}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar
                </Button>
              </div>
            </div>
          </div>

          {/* Lado Direito: Prévia Visual (Foto PNG) + Texto WhatsApp + Ações */}
          <div className="lg:col-span-5 flex flex-col min-h-0 bg-muted/30 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border bg-card flex items-center justify-between gap-2 shrink-0">
              <div className="inline-flex rounded-lg border border-border p-0.5 bg-muted/40">
                <button
                  type="button"
                  onClick={() => setPreviewMode('CARD')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    previewMode === 'CARD'
                      ? 'bg-background shadow-sm text-primary'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Modelo Foto (PNG)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('TEXTO')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    previewMode === 'TEXTO'
                      ? 'bg-background shadow-sm text-primary'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Texto WhatsApp
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <Badge className="bg-emerald-500/15 text-emerald-700 border-0 text-[10px]">
                  {totalOperacionais} OK
                </Badge>
                {draft.incluirIndisponiveis && totalIndisponiveis > 0 && (
                  <Badge className="bg-destructive/15 text-destructive border-0 text-[10px]">
                    {totalIndisponiveis} Manut.
                  </Badge>
                )}
              </div>
            </div>

            {/* Área rolável da prévia */}
            <div className="flex-1 overflow-y-auto p-4">
              {previewMode === 'CARD' ? (
                <div className="flex justify-center">
                  {/* Card renderizado fiel ao anexo para captura PNG limpa */}
                  <div
                    ref={previewCardRef}
                    style={{
                      backgroundColor: '#FFFFFF',
                      color: '#111827',
                      fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
                    }}
                    className="w-full max-w-[420px] rounded-xl border border-slate-200 shadow-sm p-5 space-y-3"
                  >
                    <div className="space-y-1 border-b border-slate-200 pb-3">
                      <div className="flex items-center gap-2 text-[15px] font-extrabold tracking-tight text-slate-900">
                        <span>📋</span>
                        <span>{draft.titulo.trim() || 'PASSAGEM DE SERVIÇO'}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-slate-800">
                        <span>
                          📅 Data: <span className="font-bold">{dataBr}</span>
                        </span>
                        {weekdayLabel && (
                          <span className="px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-600 capitalize">
                            {weekdayLabel}
                          </span>
                        )}
                      </div>
                      {(draft.turno.trim() || draft.responsavel.trim()) && (
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600 pt-0.5">
                          {draft.turno.trim() && <span>🕐 Turno: {draft.turno.trim()}</span>}
                          {draft.responsavel.trim() && <span>👤 {draft.responsavel.trim()}</span>}
                        </div>
                      )}
                      <div className="pt-1.5 flex items-center gap-1.5 text-[13px] font-bold text-emerald-700">
                        <span>🟢</span>
                        <span>EQUIPAMENTOS OPERACIONAIS</span>
                      </div>
                    </div>

                    <div className="space-y-3.5 text-[13px] leading-snug">
                      {GRUPOS_ORDEM.map((g) => {
                        const list = operacionaisByGrupo[g];
                        if (list.length === 0) return null;
                        return (
                          <div key={g} className="space-y-1">
                            <p className="text-[12px] font-extrabold tracking-wide text-slate-900 uppercase">
                              {g}
                            </p>
                            <ul className="space-y-1 pl-2">
                              {list.map((it) => (
                                <li
                                  key={it.key}
                                  className="flex items-start gap-1.5 text-slate-800"
                                >
                                  <span className="text-slate-400 font-bold">•</span>
                                  <span className="shrink-0">✅</span>
                                  <span>
                                    <strong className="font-bold text-slate-900">
                                      {it.codigo}
                                    </strong>
                                    {it.local.trim() ? (
                                      <span className="text-slate-700"> – {it.local.trim()}</span>
                                    ) : null}
                                    {it.observacao.trim() ? (
                                      <span className="text-slate-500 text-[11px]">
                                        {' '}
                                        ({it.observacao.trim()})
                                      </span>
                                    ) : null}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}

                      {totalOperacionais === 0 && (
                        <p className="text-xs italic text-slate-400">
                          Nenhum equipamento operacional marcado.
                        </p>
                      )}
                    </div>

                    {draft.incluirIndisponiveis && totalIndisponiveis > 0 && (
                      <div className="pt-2.5 border-t border-slate-200 space-y-2.5 text-[13px] leading-snug">
                        <div className="flex items-center gap-1.5 text-[13px] font-bold text-red-700">
                          <span>🔴</span>
                          <span>INDISPONÍVEIS / MANUTENÇÃO</span>
                        </div>
                        {GRUPOS_ORDEM.map((g) => {
                          const list = indisponiveisByGrupo[g];
                          if (list.length === 0) return null;
                          return (
                            <div key={`ind-${g}`} className="space-y-1">
                              <p className="text-[12px] font-extrabold tracking-wide text-slate-900 uppercase">
                                {g}
                              </p>
                              <ul className="space-y-1 pl-2">
                                {list.map((it) => (
                                  <li
                                    key={it.key}
                                    className="flex items-start gap-1.5 text-slate-800"
                                  >
                                    <span className="text-slate-400 font-bold">•</span>
                                    <span className="shrink-0">🔧</span>
                                    <span>
                                      <strong className="font-bold text-slate-900">
                                        {it.codigo}
                                      </strong>
                                      {it.local.trim() ? (
                                        <span className="text-slate-700"> – {it.local.trim()}</span>
                                      ) : null}
                                      <span className="text-red-700 text-[11px] font-medium">
                                        {' '}
                                        ({it.observacao.trim() || it.statusLabel})
                                      </span>
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-[10px] font-semibold text-slate-500">
                      <span>Busato Transportes • Gestão de Frota</span>
                      <span>
                        {totalOperacionais} operacionais
                        {draft.incluirIndisponiveis && totalIndisponiveis > 0
                          ? ` • ${totalIndisponiveis} manut.`
                          : ''}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed bg-[#EFEAE2] dark:bg-card text-slate-900 dark:text-foreground rounded-xl p-4 border border-border shadow-inner select-all">
                  {whatsappText}
                </pre>
              )}
            </div>

            {/* Painel de Compartilhamento WhatsApp */}
            <div className="p-3.5 border-t border-border bg-card space-y-2.5 shrink-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  value={draft.responsavel}
                  onChange={(e) => setDraft({ ...draft, responsavel: e.target.value })}
                  placeholder="Responsável (opcional)"
                  className="h-8 text-xs"
                />
                <Input
                  value={telefoneWhatsApp}
                  onChange={(e) => setTelefoneWhatsApp(e.target.value)}
                  placeholder="WhatsApp (opcional p/ envio direto)"
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="h-9 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={handleOpenWhatsApp}
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Enviar WhatsApp
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10"
                  onClick={handleCopyText}
                >
                  {copiedText ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Texto Copiado!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copiar Texto
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs gap-1.5"
                  disabled={exportingImg}
                  onClick={handleCopyPng}
                >
                  {exportingImg ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 text-primary" />
                  )}
                  Copiar Imagem (Ctrl+V)
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs gap-1.5"
                  disabled={exportingImg}
                  onClick={handleDownloadPng}
                >
                  {exportingImg ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-primary" />
                  )}
                  Baixar Foto (PNG)
                </Button>
              </div>
              <p className="text-[10px] text-center text-muted-foreground flex items-center justify-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                Os locais e setores editados ficam salvos automaticamente ao enviar ou baixar.
              </p>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
