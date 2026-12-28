import React, { useState, useMemo, useRef } from 'react';
import {
  Plus,
  Search,
  Upload,
  Download,
  FileText,
  Pencil,
  Trash2,
  RefreshCw,
  Truck,
  CheckCircle2,
  Wrench,
  Eye,
  Link2,
  ClipboardList,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  type EquipamentoPorto,
  STATUS_OPERACIONAL_META,
  FAMILIAS_EQUIPAMENTO_CCO,
  mapFamiliaCCO,
} from '@/lib/equipamentos-service';
import type { RegistroOperacional } from '@/lib/busato-service';
import { PassagemTurnoModal } from '@/components/equipamentos/PassagemTurnoModal';

interface EquipamentosCadastroTabProps {
  equipamentos: EquipamentoPorto[];
  ccoRegistros?: RegistroOperacional[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  syncingCco: boolean;
  onSaveEquipamento: (item: EquipamentoPorto, isNew: boolean) => void;
  onDeleteEquipamento: (id: number, placa: string) => void;
  onImportRelequipFile: (file: File) => void;
  onSyncCcoNow: () => void;
  onExportExcel: () => void;
  onExportPdf: () => void;
  onOpenExternalLinks?: () => void;
  onGoToStatusWithPlate: (placa: string) => void;
}

const createEmptyEquipamento = (nextId: number): EquipamentoPorto => ({
  id: nextId,
  placa: '',
  placaOriginal: '',
  tag: '',
  teTag: '',
  frota: 'Próprio',
  situacao: 'Ativo',
  tipoImplemento: '',
  te: '',
  modelo: '',
  descricao: '',
  tipoFamiliaCCO: 'Caminhão Pipa',
  capacidade: '',
  pesoOperacional: '',
  fabricante: '',
  notaFiscal: '',
  chassi: '',
  renavam: '',
  anoFab: '',
  anoMod: '',
  combustivel: 'Diesel',
  dataCompra: '',
  garantiaFabrica: '',
  comprador: '',
  compradoDe: '',
  cor: '',
  estado: 'ES',
  setor: 'MFE',
  turnoHabitual: '12h',
  regimeHoras: 10.5,
  observacao: '',
  statusAtual: 'DISPONIVEL',
  disponivelDesdeData: new Date().toISOString().slice(0, 10),
  disponivelDesdeHora: '07:00',
});

export function EquipamentosCadastroTab({
  equipamentos,
  ccoRegistros = [],
  canCreate,
  canEdit,
  canDelete,
  syncingCco,
  onSaveEquipamento,
  onDeleteEquipamento,
  onImportRelequipFile,
  onSyncCcoNow,
  onExportExcel,
  onExportPdf,
  onOpenExternalLinks,
  onGoToStatusWithPlate,
}: EquipamentosCadastroTabProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState('');
  const [familiaFilter, setFamiliaFilter] = useState('ALL');
  const [frotaFilter, setFrotaFilter] = useState('ALL');
  const [situacaoFilter, setSituacaoFilter] = useState('ALL');
  const [setorFilter, setSetorFilter] = useState('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [passagemOpen, setPassagemOpen] = useState(false);
  const [isNew, setIsNew] = useState(true);
  const [form, setForm] = useState<EquipamentoPorto>(() => createEmptyEquipamento(1));
  const [detailItem, setDetailItem] = useState<EquipamentoPorto | null>(null);

  const familiasUnicas = useMemo(() => {
    const s = new Set<string>();
    equipamentos.forEach((e) => {
      if (e.tipoFamiliaCCO) s.add(e.tipoFamiliaCCO);
    });
    return Array.from(s).sort();
  }, [equipamentos]);

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    return equipamentos.filter((e) => {
      if (familiaFilter !== 'ALL' && e.tipoFamiliaCCO !== familiaFilter) return false;
      if (frotaFilter !== 'ALL' && e.frota.toUpperCase() !== frotaFilter) return false;
      if (situacaoFilter !== 'ALL' && e.situacao !== situacaoFilter) return false;
      if (setorFilter !== 'ALL' && (e.setor || 'MFE') !== setorFilter) return false;
      if (q) {
        const hay = `${e.placa} ${e.tag} ${e.teTag} ${e.modelo} ${e.descricao} ${e.tipoImplemento} ${e.tipoFamiliaCCO} ${e.fabricante} ${e.chassi} ${e.renavam} ${e.notaFiscal}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [equipamentos, search, familiaFilter, frotaFilter, situacaoFilter, setorFilter]);

  const stats = useMemo(() => {
    const ativos = equipamentos.filter((e) => e.situacao === 'Ativo').length;
    const proprios = equipamentos.filter((e) => e.frota.toUpperCase().includes('PRÓP') || e.frota.toUpperCase().includes('PROP')).length;
    const locados = equipamentos.length - proprios;
    const emManut = equipamentos.filter(
      (e) => STATUS_OPERACIONAL_META[e.statusAtual]?.isIndisponivel
    ).length;
    return { total: equipamentos.length, ativos, proprios, locados, emManut };
  }, [equipamentos]);

  const openNew = () => {
    const maxId = equipamentos.reduce((m, e) => Math.max(m, e.id || 0), 0);
    setForm(createEmptyEquipamento(maxId + 1));
    setIsNew(true);
    setModalOpen(true);
  };

  const openEdit = (eq: EquipamentoPorto) => {
    setForm({ ...eq });
    setIsNew(false);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const placaFinal = (form.placa || form.teTag).trim().toUpperCase();
    if (!placaFinal) return;
    const teTagFinal =
      form.teTag.trim().toUpperCase() ||
      (form.te && form.tag ? `${form.te.trim().toUpperCase()}-${form.tag.trim()}` : placaFinal);

    onSaveEquipamento(
      {
        ...form,
        placa: placaFinal,
        placaOriginal: form.placaOriginal || placaFinal,
        teTag: teTagFinal,
        tipoFamiliaCCO:
          form.tipoFamiliaCCO || mapFamiliaCCO(form.descricao, form.tipoImplemento, form.te),
      },
      isNew
    );
    setModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportRelequipFile(f);
          e.target.value = '';
        }}
      />

      {/* KPIs Frota Porto */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Card className="border-primary/25 bg-primary/5">
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-primary" />
              Frota Porto Cadastrada
            </p>
            <p className="text-2xl font-bold mt-1 text-foreground">{stats.total}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Base oficial aba FROTA PORTO
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Ativos no Contrato
            </p>
            <p className="text-2xl font-bold mt-1 text-emerald-600">{stats.ativos}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {stats.total - stats.ativos} inativo(s)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Próprios × Locados
            </p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-xl font-bold text-blue-600">{stats.proprios}</span>
              <span className="text-xs text-muted-foreground">próprios •</span>
              <span className="text-xl font-bold text-purple-600">{stats.locados}</span>
              <span className="text-xs text-muted-foreground">locados</span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">Composição patrimonial</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
              <Wrench className="w-3.5 h-3.5 text-amber-600" />
              Indisponíveis Agora
            </p>
            <p className="text-2xl font-bold mt-1 text-amber-600">{stats.emManut}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Acompanhe detalhes na subaba Status
            </p>
          </CardContent>
        </Card>

        <Card className="border-emerald-500/25 bg-emerald-500/5">
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
              <Link2 className="w-3.5 h-3.5 text-emerald-600" />
              Integração CCO / Sistema
            </p>
            <p className="text-sm font-bold mt-1.5 text-emerald-700">Sincronização Automática</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Placas disponíveis no CCO, Medição e SSMA
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filtros e Ações */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Placa, TAG, TE+TAG, modelo, chassi, NF..."
                  className="pl-8 h-9 text-xs"
                />
              </div>

              <Select value={familiaFilter} onValueChange={setFamiliaFilter}>
                <SelectTrigger className="h-9 w-48 text-xs">
                  <SelectValue placeholder="Tipo de Equipamento" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Todos os Tipos ({familiasUnicas.length})</SelectItem>
                  {familiasUnicas.map((f) => (
                    <SelectItem key={f} value={f} className="text-xs">
                      {f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={setorFilter} onValueChange={setSetorFilter}>
                <SelectTrigger className="h-9 w-36 text-xs">
                  <SelectValue placeholder="Setor" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Todos Setores</SelectItem>
                  <SelectItem value="MFE">MFE</SelectItem>
                  <SelectItem value="TPM">TPM</SelectItem>
                  <SelectItem value="APOIO">APOIO</SelectItem>
                  <SelectItem value="EXTRA">EXTRA</SelectItem>
                </SelectContent>
              </Select>

              <Select value={frotaFilter} onValueChange={setFrotaFilter}>
                <SelectTrigger className="h-9 w-36 text-xs">
                  <SelectValue placeholder="Frota" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Próprio + Locado</SelectItem>
                  <SelectItem value="PRÓPRIO">Próprio</SelectItem>
                  <SelectItem value="LOCADO">Locado</SelectItem>
                </SelectContent>
              </Select>

              <Select value={situacaoFilter} onValueChange={setSituacaoFilter}>
                <SelectTrigger className="h-9 w-32 text-xs">
                  <SelectValue placeholder="Situação" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Todas</SelectItem>
                  <SelectItem value="Ativo">Ativos</SelectItem>
                  <SelectItem value="Inativo">Inativos</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canCreate && (
                <>
                  <Button size="sm" className="h-9 text-xs gap-1.5" onClick={openNew}>
                    <Plus className="w-3.5 h-3.5" />
                    Novo Equipamento
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 text-xs gap-1.5"
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importar RELEQUIP (Frota Porto)
                  </Button>
                </>
              )}
              {canEdit && onOpenExternalLinks && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/5"
                  onClick={onOpenExternalLinks}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Link Status Frota
                </Button>
              )}
              {canEdit && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10"
                  disabled={syncingCco}
                  onClick={onSyncCcoNow}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingCco ? 'animate-spin' : ''}`} />
                  Sincronizar c/ CCO
                </Button>
              )}
              <Button
                size="sm"
                className="h-9 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                onClick={() => setPassagemOpen(true)}
                title="Gerar e compartilhar Passagem de Turno / Serviço via WhatsApp (texto ou imagem PNG)"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                Passagem de Turno
              </Button>
              <Button size="sm" variant="outline" className="h-9 text-xs gap-1.5" onClick={onExportExcel}>
                <Download className="w-3.5 h-3.5" />
                Excel Executivo
              </Button>
              <Button size="sm" variant="outline" className="h-9 text-xs gap-1.5" onClick={onExportPdf}>
                <FileText className="w-3.5 h-3.5" />
                PDF Inventário
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabela Frota Porto */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold flex items-center justify-between">
            <span>Cadastro Oficial — Frota Porto ({filtered.length} equipamentos)</span>
            <Badge variant="outline" className="text-[11px] font-mono">
              Referência: RELEQUIP / Aba FROTA PORTO
            </Badge>
          </CardTitle>
          <CardDescription className="text-xs">
            Todas as placas cadastradas aqui ficam disponíveis automaticamente para seleção no CCO, Lançamentos da Medição Porto e SSMA
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-muted/70 border-y border-border text-[11px] font-bold text-muted-foreground uppercase">
                <th className="text-left px-3 py-2.5">Placa / ID</th>
                <th className="text-center px-2 py-2.5">TE + TAG</th>
                <th className="text-left px-2.5 py-2.5">Família / Descrição</th>
                <th className="text-left px-2.5 py-2.5">Modelo &amp; Fabricante</th>
                <th className="text-center px-2 py-2.5">Ano</th>
                <th className="text-center px-2 py-2.5">Frota</th>
                <th className="text-center px-2 py-2.5">Setor / Turno</th>
                <th className="text-center px-2 py-2.5">Status Operacional</th>
                <th className="text-center px-3 py-2.5">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filtered.map((eq) => {
                const stMeta =
                  STATUS_OPERACIONAL_META[eq.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;
                return (
                  <tr key={eq.id} className="hover:bg-muted/35 transition-colors">
                    <td className="px-3 py-2">
                      <span className="font-mono font-bold text-foreground bg-muted px-2 py-0.5 rounded border border-border">
                        {eq.placa}
                      </span>
                      {eq.capacidade && (
                        <p className="text-[10px] text-muted-foreground mt-0.5">{eq.capacidade}</p>
                      )}
                    </td>
                    <td className="px-2 py-2 text-center font-mono font-semibold text-primary">
                      {eq.teTag || eq.tag || '—'}
                    </td>
                    <td className="px-2.5 py-2">
                      <p className="font-semibold text-foreground">{eq.tipoFamiliaCCO}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {eq.descricao || eq.tipoImplemento}
                      </p>
                    </td>
                    <td className="px-2.5 py-2">
                      <p className="font-medium text-foreground">{eq.modelo || '—'}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {eq.fabricante || '—'}
                        {eq.cor ? ` • ${eq.cor}` : ''}
                      </p>
                    </td>
                    <td className="px-2 py-2 text-center font-mono text-muted-foreground">
                      {eq.anoFab ? `${eq.anoFab}/${eq.anoMod || eq.anoFab}` : '—'}
                    </td>
                    <td className="px-2 py-2 text-center">
                      <Badge variant="outline" className="text-[10px]">
                        {eq.frota}
                      </Badge>
                    </td>
                    <td className="px-2 py-2 text-center">
                      <span className="text-[11px] font-semibold">
                        {eq.setor || 'MFE'} • {eq.turnoHabitual || '12h'}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => onGoToStatusWithPlate(eq.placa)}
                        title="Abrir painel de Status deste equipamento"
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-semibold transition-opacity hover:opacity-80 ${stMeta.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${stMeta.dotClass}`} />
                        {stMeta.shortLabel}
                      </button>
                      {eq.operadorAtualNome && (
                        <p className="text-[10px] text-blue-700 font-medium mt-0.5 truncate max-w-[140px] mx-auto" title={eq.operadorAtualNome}>
                          {eq.operadorAtualNome}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailItem(eq)}
                          className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                          title="Ver ficha técnica completa"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEdit(eq)}
                            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-primary"
                            title="Editar equipamento"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteEquipamento(eq.id, eq.placa)}
                            className="p-1.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                            title="Excluir equipamento"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Modal Ficha Técnica Completa */}
      <Dialog open={Boolean(detailItem)} onOpenChange={(o) => !o && setDetailItem(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2">
              <Truck className="w-4 h-4 text-primary" />
              Ficha Técnica — {detailItem?.placa} ({detailItem?.teTag})
            </DialogTitle>
            <DialogDescription className="text-xs">
              {detailItem?.descricao} • {detailItem?.modelo} • {detailItem?.fabricante}
            </DialogDescription>
          </DialogHeader>
          {detailItem && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              {[
                ['Placa', detailItem.placa],
                ['TAG', detailItem.tag || '—'],
                ['TE + TAG', detailItem.teTag || '—'],
                ['Frota', detailItem.frota],
                ['Situação', detailItem.situacao],
                ['Tipo Implemento', detailItem.tipoImplemento || '—'],
                ['Família CCO', detailItem.tipoFamiliaCCO],
                ['Modelo', detailItem.modelo || '—'],
                ['Fabricante', detailItem.fabricante || '—'],
                ['Capacidade', detailItem.capacidade || '—'],
                ['Peso Operacional', detailItem.pesoOperacional || '—'],
                ['Combustível', detailItem.combustivel || '—'],
                ['Ano Fab. / Mod.', `${detailItem.anoFab || '—'} / ${detailItem.anoMod || '—'}`],
                ['Cor / UF', `${detailItem.cor || '—'} / ${detailItem.estado || '—'}`],
                ['Setor / Turno', `${detailItem.setor} • ${detailItem.turnoHabitual} (${detailItem.regimeHoras}h)`],
                ['Chassi / Série', detailItem.chassi || '—'],
                ['Renavam', detailItem.renavam || '—'],
                ['Nota Fiscal', detailItem.notaFiscal || '—'],
                ['Data de Compra', detailItem.dataCompra || '—'],
                ['Garantia', detailItem.garantiaFabrica || '—'],
                ['Comprador(a)', detailItem.comprador || '—'],
              ].map(([lbl, val]) => (
                <div key={lbl} className="p-2.5 rounded-lg bg-muted/40 border border-border/60">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">{lbl}</p>
                  <p className="font-semibold text-foreground mt-0.5 break-words">{val}</p>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Cadastro / Edição Completa */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">
              {isNew ? 'Cadastrar Novo Equipamento (Frota Porto)' : `Editar Equipamento — ${form.placa}`}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Ao salvar, a placa/TAG será sincronizada automaticamente com o CCO, Medição Porto e SSMA
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="p-3 rounded-lg bg-muted/30 border border-border/70 space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
                1. Identificação &amp; Vínculo Operacional (CCO)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <Label className="text-xs">Placa / ID Principal *</Label>
                  <Input
                    value={form.placa}
                    onChange={(e) => setForm({ ...form, placa: e.target.value.toUpperCase() })}
                    placeholder="Ex: PPG9G01 ou MC-751"
                    className="h-9 text-xs mt-1 font-mono"
                    required
                  />
                </div>
                <div>
                  <Label className="text-xs">TE (Sigla)</Label>
                  <Input
                    value={form.te}
                    onChange={(e) => setForm({ ...form, te: e.target.value.toUpperCase() })}
                    placeholder="Ex: CP, MC, CBK, RET"
                    className="h-9 text-xs mt-1 font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">TAG</Label>
                  <Input
                    value={form.tag}
                    onChange={(e) => setForm({ ...form, tag: e.target.value })}
                    placeholder="Ex: 169, 751"
                    className="h-9 text-xs mt-1 font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">TE + TAG</Label>
                  <Input
                    value={form.teTag}
                    onChange={(e) => setForm({ ...form, teTag: e.target.value.toUpperCase() })}
                    placeholder="Ex: CBK-169"
                    className="h-9 text-xs mt-1 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <Label className="text-xs">Família de Equipamento (CCO) *</Label>
                  <Select
                    value={form.tipoFamiliaCCO}
                    onValueChange={(v) => setForm({ ...form, tipoFamiliaCCO: v })}
                  >
                    <SelectTrigger className="h-9 text-xs mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FAMILIAS_EQUIPAMENTO_CCO.map((f) => (
                        <SelectItem key={f} value={f} className="text-xs">
                          {f}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Setor / Frente</Label>
                  <Select
                    value={form.setor || 'MFE'}
                    onValueChange={(v) => setForm({ ...form, setor: v })}
                  >
                    <SelectTrigger className="h-9 text-xs mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="MFE">MFE / Minério</SelectItem>
                      <SelectItem value="TPM">TPM / Carvão</SelectItem>
                      <SelectItem value="APOIO">Apoio / ADM</SelectItem>
                      <SelectItem value="EXTRA">Extra / Contingência</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Turno Habitual</Label>
                  <Select
                    value={form.turnoHabitual || '12h'}
                    onValueChange={(v) =>
                      setForm({
                        ...form,
                        turnoHabitual: v,
                        regimeHoras: v === '24h' ? 21 : 10.5,
                      })
                    }
                  >
                    <SelectTrigger className="h-9 text-xs mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="12h">12h (10,5h/dia)</SelectItem>
                      <SelectItem value="24h">24h (21,0h/dia)</SelectItem>
                      <SelectItem value="ADM">ADM (8,8h/dia)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-xs">Frota</Label>
                  <Select value={form.frota} onValueChange={(v) => setForm({ ...form, frota: v })}>
                    <SelectTrigger className="h-9 text-xs mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Próprio">Próprio</SelectItem>
                      <SelectItem value="Locado">Locado</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Situação Contratual</Label>
                  <Select
                    value={form.situacao}
                    onValueChange={(v) =>
                      setForm({
                        ...form,
                        situacao: v as 'Ativo' | 'Inativo',
                        statusAtual: v === 'Inativo' ? 'INATIVO' : form.statusAtual === 'INATIVO' ? 'DISPONIVEL' : form.statusAtual,
                      })
                    }
                  >
                    <SelectTrigger className="h-9 text-xs mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Ativo">Ativo</SelectItem>
                      <SelectItem value="Inativo">Inativo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Tipo de Implemento</Label>
                  <Input
                    value={form.tipoImplemento}
                    onChange={(e) => setForm({ ...form, tipoImplemento: e.target.value })}
                    placeholder="Ex: Pipa, Brook, Basculante"
                    className="h-9 text-xs mt-1"
                  />
                </div>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-muted/30 border border-border/70 space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
                2. Especificações Técnicas &amp; Documentação
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <Label className="text-xs">Modelo</Label>
                  <Input
                    value={form.modelo}
                    onChange={(e) => setForm({ ...form, modelo: e.target.value })}
                    placeholder="Ex: Atego 1726, 226B3"
                    className="h-9 text-xs mt-1"
                  />
                </div>
                <div>
                  <Label className="text-xs">Descrição</Label>
                  <Input
                    value={form.descricao}
                    onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                    placeholder="Ex: Caminhão Pipa"
                    className="h-9 text-xs mt-1"
                  />
                </div>
                <div>
                  <Label className="text-xs">Fabricante</Label>
                  <Input
                    value={form.fabricante}
                    onChange={(e) => setForm({ ...form, fabricante: e.target.value })}
                    placeholder="Ex: Mercedes-Benz, CAT"
                    className="h-9 text-xs mt-1"
                  />
                </div>
                <div>
                  <Label className="text-xs">Capacidade</Label>
                  <Input
                    value={form.capacidade}
                    onChange={(e) => setForm({ ...form, capacidade: e.target.value })}
                    placeholder="Ex: 15.000 L / 16 Ton"
                    className="h-9 text-xs mt-1"
                  />
                </div>
                <div>
                  <Label className="text-xs">Chassi / Série</Label>
                  <Input
                    value={form.chassi}
                    onChange={(e) => setForm({ ...form, chassi: e.target.value })}
                    className="h-9 text-xs mt-1 font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Renavam</Label>
                  <Input
                    value={form.renavam}
                    onChange={(e) => setForm({ ...form, renavam: e.target.value })}
                    className="h-9 text-xs mt-1 font-mono"
                  />
                </div>
                <div>
                  <Label className="text-xs">Ano Fab. / Mod.</Label>
                  <div className="grid grid-cols-2 gap-1.5 mt-1">
                    <Input
                      value={form.anoFab}
                      onChange={(e) => setForm({ ...form, anoFab: e.target.value })}
                      placeholder="Fab"
                      className="h-9 text-xs font-mono"
                    />
                    <Input
                      value={form.anoMod}
                      onChange={(e) => setForm({ ...form, anoMod: e.target.value })}
                      placeholder="Mod"
                      className="h-9 text-xs font-mono"
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-xs">Nota Fiscal</Label>
                  <Input
                    value={form.notaFiscal}
                    onChange={(e) => setForm({ ...form, notaFiscal: e.target.value })}
                    className="h-9 text-xs mt-1 font-mono"
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs">Observação / Inventário</Label>
                <Input
                  value={form.observacao}
                  onChange={(e) => setForm({ ...form, observacao: e.target.value })}
                  placeholder="Observações contratuais, localização, acessórios..."
                  className="h-9 text-xs mt-1"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" size="sm">
                Salvar e Sincronizar com CCO
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <PassagemTurnoModal
        open={passagemOpen}
        onOpenChange={setPassagemOpen}
        equipamentos={equipamentos}
        ccoRegistros={ccoRegistros}
      />
    </div>
  );
}
