import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchMeta,
  fetchAnalytics,
  fetchRegistros,
  fetchRegistroById,
  fetchCorretivasDia,
  fetchCadastros,
  invalidateCcoMemoryCache,
  invalidateCcoProgramacaoCache,
  isCcoBulkSyncInFlight,
  applyCloudRegistroPatchInMemory,
  applyCloudCadastrosPatchInMemory,
  apiCreateRegistro,
  apiUpdateRegistro,
  apiDeleteRegistro,
  apiConfirmarApresentacao,
  apiConfirmarApresentacaoLote,
  apiIniciarParada,
  apiEncerrarParada,
  apiLancarCorretivaDia,
  apiLiberarCorretivaDia,
  apiClonarDia,
  apiSaveCadastroItem,
  apiDeleteCadastroItem,
  downloadRelatorioCsv,
  downloadCorretivasDiaCsv,
  downloadExcelExecutivo,
  downloadBoletimAderenciaExcel,
  downloadPdfExecutivo,
  buildResumoExecutivoTexto,
  CONTRACTUAL_SERVICE_LINES,
  type TipoRelatorioCsv,
  type MetaOptions,
  type RegistroOperacional,
  type CadastrosData,
} from "@/lib/busato-service";
import { loadGestaoEquipamentos } from "@/lib/equipamentos-service";

export function formatBrDate(iso?: string | null) {
  if (!iso || !iso.includes("-")) return iso || "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function formatNumber(n: number | undefined | null, dec = 1) {
  return Number(n || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

export function getNowTimeStr() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export function getTodayIsoStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const LS_ACTIVE_DATE_KEY = "busato_active_date_v2";

export function pickPreferredOperationalDate(datas: string[], dataMin?: string, dataMax?: string): string {
  const today = getTodayIsoStr();
  try {
    const saved = localStorage.getItem(LS_ACTIVE_DATE_KEY);
    if (saved && datas.includes(saved)) return saved;
  } catch {}
  if (datas.includes(today)) return today;
  if (dataMin && dataMax && today >= dataMin && today <= dataMax) return today;
  return dataMin || today;
}

interface FilterState {
  dataInicio: string;
  dataFim: string;
  setor: string;
  tipoEquipamento: string;
  placa: string;
  frenteServico: string;
  busca: string;
}

interface ToastMsg {
  id: number;
  msg: string;
  color: string;
}

interface BusatoContextType {
  metaOptions: MetaOptions | null;
  filters: FilterState;
  setFilters: React.Dispatch<React.SetStateAction<FilterState>>;
  analytics: any | null;
  apontamentoData: string;
  setApontamentoData: (d: string) => void;
  apontamentoRegistros: RegistroOperacional[];
  cdData: string;
  setCdData: (d: string) => void;
  corretivasDia: any | null;
  cadastros: CadastrosData;
  loading: boolean;
  theme: "light" | "dark";
  toggleTheme: () => void;
  showToast: (msg: string, color?: string) => void;
  refreshAll: () => Promise<void>;
  syncFromCloudNow: () => Promise<void>;
  loadApontamentoDia: (dateOverride?: string) => Promise<void>;
  loadCorretivasDia: (dateOverride?: string) => Promise<void>;
  loadCadastros: () => Promise<void>;
  filtrarUltimoDia: () => void;
  resetFilters: () => void;
  filterByPlate: (placa: string) => void;
  exportCsv: (tipo: TipoRelatorioCsv) => Promise<void>;
  exportCorretivasDiaCsv: () => Promise<void>;
  exportExcelExecutivo: () => Promise<void>;
  exportBoletimAderenciaXlsx: () => Promise<void>;
  exportPdfExecutivo: () => Promise<void>;
  copyResumoWhatsApp: () => Promise<string>;
  confirmarApresentacaoRapida: (idRegistro: number, status?: string) => Promise<void>;
  confirmarApresentacaoLote: () => Promise<void>;
  openFichaAtendimento: (idRegistro: number) => Promise<void>;
  openApresentacaoModal: (idRegistro: number) => Promise<void>;
  openGlobalStartStopModal: () => Promise<void>;
  openStartStopModal: (idRegistro: number) => Promise<void>;
  openCloseStopModal: (idRegistro: number, paradaId?: number, isEditMode?: boolean) => Promise<void>;
  openQuickAlmoco: (idRegistro: number) => Promise<void>;
  openQuickDesvio: (idRegistro: number) => Promise<void>;
  openNewEntryModal: () => void;
  openCloneDayModal: () => void;
  openNovaCorretivaDiaModal: () => Promise<void>;
  openLiberarCorretivaDiaModal: (
    idRegistro: number,
    paradaId: number,
    placa: string,
    equip: string,
    inicio: string,
    servico: string
  ) => void;
  openCadastroModal: (entidade: keyof CadastrosData, id?: number | null) => void;
  toggleStatusCadastro: (entidade: keyof CadastrosData, id: number) => Promise<void>;
  deleteCadastroItem: (entidade: keyof CadastrosData, id: number, identificador: string) => Promise<void>;
}

const BusatoContext = createContext<BusatoContextType | null>(null);

export function BusatoProvider({ children }: { children: React.ReactNode }) {
  const [metaOptions, setMetaOptions] = useState<MetaOptions | null>(null);
  const [filters, setFilters] = useState<FilterState>({
    dataInicio: "2026-07-14",
    dataFim: "2026-11-16",
    setor: "TODOS",
    tipoEquipamento: "TODOS",
    placa: "TODOS",
    frenteServico: "TODOS",
    busca: "",
  });
  const [analytics, setAnalytics] = useState<any | null>(null);
  const [apontamentoData, setApontamentoDataState] = useState<string>(() => {
    try { return localStorage.getItem(LS_ACTIVE_DATE_KEY) || getTodayIsoStr(); }
    catch { return getTodayIsoStr(); }
  });
  const [apontamentoRegistros, setApontamentoRegistros] = useState<RegistroOperacional[]>([]);
  const [cdData, setCdDataState] = useState<string>(() => {
    try { return localStorage.getItem(LS_ACTIVE_DATE_KEY) || getTodayIsoStr(); }
    catch { return getTodayIsoStr(); }
  });

  const setApontamentoData = useCallback((d: string) => {
    setApontamentoDataState(d); setCdDataState(d);
    try { if (d) localStorage.setItem(LS_ACTIVE_DATE_KEY, d); } catch {}
  }, []);
  const setCdData = useCallback((d: string) => {
    setCdDataState(d); setApontamentoDataState(d);
    try { if (d) localStorage.setItem(LS_ACTIVE_DATE_KEY, d); } catch {}
  }, []);
  const [corretivasDia, setCorretivasDia] = useState<any | null>(null);
  const [cadastros, setCadastros] = useState<CadastrosData>({ operadores: [], equipamentos: [], locais: [], servicos: [], justificativas: [], fidelizacao: [] });
  const [loading, setLoading] = useState<boolean>(true);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [activeModal, setActiveModal] = useState<any>({ type: null });

  const showToast = useCallback((msg: string, color = "#10b981") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, msg, color }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  }, []);

  useEffect(() => {
    const saved = (localStorage.getItem("busato_theme") as "light" | "dark") || "light";
    setTheme(saved); document.documentElement.setAttribute("data-theme", saved);
    document.documentElement.classList.toggle("dark", saved === "dark");
  }, []);
  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      localStorage.setItem("busato_theme", next);
      document.documentElement.setAttribute("data-theme", next);
      document.documentElement.classList.toggle("dark", next === "dark");
      return next;
    });
  }, []);

  const loadApontamentoDia = useCallback(async (dateOverride?: string) => {
    const d = dateOverride || apontamentoData;
    if (!d) return;
    const res = await fetchRegistros({ dataExata: d, limit: "250" });
    setApontamentoRegistros(res.registros || []);
  }, [apontamentoData]);
  const loadCorretivasDia = useCallback(async (dateOverride?: string) => {
    const d = dateOverride || cdData;
    if (!d) return;
    setCorretivasDia(await fetchCorretivasDia(d));
  }, [cdData]);
  const loadCadastros = useCallback(async () => {
    setCadastros(await fetchCadastros());
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ana, apReg, cdRes, cadRes, meta] = await Promise.all([
        fetchAnalytics(filters),
        fetchRegistros({ dataExata: apontamentoData, limit: "250" }),
        fetchCorretivasDia(cdData),
        fetchCadastros(),
        fetchMeta(),
      ]);
      setAnalytics(ana); setApontamentoRegistros(apReg.registros || []); setCorretivasDia(cdRes);
      setCadastros(cadRes); setMetaOptions(meta);
    } finally { setLoading(false); }
  }, [filters, apontamentoData, cdData]);

  const syncFromCloudNow = useCallback(async () => {
    invalidateCcoMemoryCache();
    await refreshAll();
  }, [refreshAll]);

  useEffect(() => { refreshAll(); }, []);
  useEffect(() => { loadApontamentoDia(); }, [apontamentoData]);
  useEffect(() => { loadCorretivasDia(); }, [cdData]);

  useEffect(() => {
    const channel = supabase
      .channel("cco-live-registros-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "busato_registros" }, (change: any) => {
        if (isCcoBulkSyncInFlight()) return;
        const payload = change?.new?.payload;
        if (payload) {
          applyCloudRegistroPatchInMemory(payload);
          if (payload.data === apontamentoData) loadApontamentoDia(payload.data);
          if (payload.data === cdData) loadCorretivasDia(payload.data);
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "busato_cadastros", filter: "id=eq.default" }, (change: any) => {
        if (isCcoBulkSyncInFlight()) return;
        const nextCad = change?.new?.payload;
        if (nextCad) {
          const applied = applyCloudCadastrosPatchInMemory(nextCad);
          if (applied) { setCadastros(applied); fetchMeta().then(setMetaOptions).catch(() => {}); }
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "busato_programacao" }, () => {
        if (!isCcoBulkSyncInFlight()) invalidateCcoProgramacaoCache();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [apontamentoData, cdData, loadApontamentoDia, loadCorretivasDia]);

  const filtrarUltimoDia = useCallback(() => {
    const last = metaOptions?.datas?.[metaOptions.datas.length - 1];
    if (last) setApontamentoData(last);
  }, [metaOptions, setApontamentoData]);
  const resetFilters = useCallback(() => setFilters({ dataInicio: "2026-07-14", dataFim: getTodayIsoStr(), setor: "TODOS", tipoEquipamento: "TODOS", placa: "TODOS", frenteServico: "TODOS", busca: "" }), []);
  const filterByPlate = useCallback((placa: string) => setFilters((p) => ({ ...p, placa, dataInicio: apontamentoData, dataFim: apontamentoData })), [apontamentoData]);
  const exportCsv = useCallback(async (tipo: TipoRelatorioCsv) => downloadRelatorioCsv(tipo, filters), [filters]);
  const exportCorretivasDiaCsv = useCallback(async () => downloadCorretivasDiaCsv(cdData), [cdData]);
  const exportExcelExecutivo = useCallback(async () => downloadExcelExecutivo(filters), [filters]);
  const exportBoletimAderenciaXlsx = useCallback(async () => downloadBoletimAderenciaExcel(filters), [filters]);
  const exportPdfExecutivo = useCallback(async () => downloadPdfExecutivo(filters), [filters]);
  const copyResumoWhatsApp = useCallback(async () => buildResumoExecutivoTexto(filters), [filters]);

  const confirmarApresentacaoRapida = useCallback(async (idRegistro: number, status?: string) => {
    await apiConfirmarApresentacao(idRegistro, status);
    await syncFromCloudNow();
  }, [syncFromCloudNow]);
  const confirmarApresentacaoLote = useCallback(async () => {
    await apiConfirmarApresentacaoLote(apontamentoData);
    await syncFromCloudNow();
  }, [apontamentoData, syncFromCloudNow]);

  const openFichaAtendimento = useCallback(async (idRegistro: number) => {
    const rec = await fetchRegistroById(idRegistro);
    if (rec) setActiveModal({ type: "ficha", record: rec });
  }, []);
  const openApresentacaoModal = useCallback(async (idRegistro: number) => {
    const rec = await fetchRegistroById(idRegistro); if (rec) setActiveModal({ type: "apresentacao", record: rec });
  }, []);
  const openGlobalStartStopModal = useCallback(async () => setActiveModal({ type: "startStop", globalStop: true }), []);
  const openStartStopModal = useCallback(async (idRegistro: number) => { const rec = await fetchRegistroById(idRegistro); if (rec) setActiveModal({ type: "startStop", record: rec }); }, []);
  const openCloseStopModal = useCallback(async (idRegistro: number, paradaId?: number, isEditMode?: boolean) => { const rec = await fetchRegistroById(idRegistro); if (rec) setActiveModal({ type: "closeStop", record: rec, paradaId, isEditMode }); }, []);
  const openQuickAlmoco = useCallback(async (idRegistro: number) => { const rec = await fetchRegistroById(idRegistro); if (rec) setActiveModal({ type: "almoco", record: rec }); }, []);
  const openQuickDesvio = useCallback(async (idRegistro: number) => { const rec = await fetchRegistroById(idRegistro); if (rec) setActiveModal({ type: "desvio", record: rec }); }, []);
  const openNewEntryModal = useCallback(() => setActiveModal({ type: "newEntry" }), []);
  const openCloneDayModal = useCallback(() => setActiveModal({ type: "cloneDay" }), []);
  const openNovaCorretivaDiaModal = useCallback(async () => setActiveModal({ type: "novaCorretivaDia" }), []);
  const openLiberarCorretivaDiaModal = useCallback((idRegistro: number, paradaId: number, placa: string, equip: string, inicio: string, servico: string) => setActiveModal({ type: "liberarCorretivaDia", liberarInfo: { idRegistro, paradaId, placa, equip, inicio, servico } }), []);
  const openCadastroModal = useCallback((entidade: keyof CadastrosData, id?: number | null) => setActiveModal({ type: "cadastro", cadastroInfo: { entidade, id: id ?? null } }), []);

  const toggleStatusCadastro = useCallback(async (entidade: keyof CadastrosData, id: number) => {
    await apiSaveCadastroItem(entidade, { id, status: "INATIVO" } as any, id); await loadCadastros();
  }, [loadCadastros]);
  const deleteCadastroItem = useCallback(async (entidade: keyof CadastrosData, id: number) => { await apiDeleteCadastroItem(entidade, id); await loadCadastros(); }, [loadCadastros]);

  const value: BusatoContextType = {
    metaOptions, filters, setFilters, analytics, apontamentoData, setApontamentoData, apontamentoRegistros,
    cdData, setCdData, corretivasDia, cadastros, loading, theme, toggleTheme, showToast, refreshAll,
    syncFromCloudNow, loadApontamentoDia, loadCorretivasDia, loadCadastros, filtrarUltimoDia, resetFilters,
    filterByPlate, exportCsv, exportCorretivasDiaCsv, exportExcelExecutivo, exportBoletimAderenciaXlsx,
    exportPdfExecutivo, copyResumoWhatsApp, confirmarApresentacaoRapida, confirmarApresentacaoLote,
    openFichaAtendimento, openApresentacaoModal, openGlobalStartStopModal, openStartStopModal,
    openCloseStopModal, openQuickAlmoco, openQuickDesvio, openNewEntryModal, openCloneDayModal,
    openNovaCorretivaDiaModal, openLiberarCorretivaDiaModal, openCadastroModal, toggleStatusCadastro,
    deleteCadastroItem,
  };

  return <BusatoContext.Provider value={value}><>{children}{toasts.map((t) => <div key={t.id} style={{ position: "fixed", right: 18, bottom: 18, zIndex: 9999, background: t.color, color: "white", padding: "10px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700 }}>{t.msg}</div>)}</></BusatoContext.Provider>;
}

export function useBusato() {
  const ctx = useContext(BusatoContext);
  if (!ctx) throw new Error("useBusato must be used within BusatoProvider");
  return ctx;
}

export function useBusatoSafe() {
  return useContext(BusatoContext);
}

const { createElement: h } = React;

function FichaAtendimentoModal({ rec, closeModal, refreshAll, showToast }: any) {
  const [equipNome, setEquipNome] = useState(rec.equipamentoNome || "");
  const [placa, setPlaca] = useState(rec.placaPrincipal || "");
  const [operador, setOperador] = useState(rec.operador || "");
  const [frente, setFrente] = useState(rec.frenteServico || "");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiUpdateRegistro(rec.id, { equipamentoNome: equipNome.trim(), placaPrincipal: placa.trim().toUpperCase(), operador: operador.trim().toUpperCase(), frenteServico: frente.trim() });
    closeModal(); showToast(`Ficha da placa ${placa} atualizada`); await refreshAll();
  };
  return h('div', { className: 'modal-backdrop', onClick: closeModal }, h('div', { className: 'modal-box', onClick: (e: any) => e.stopPropagation() }, h('form', { onSubmit: submit }, h('h3', null, `Ficha Completa do Atendimento — Placa ${rec.placaPrincipal}`),
    h('label', null, 'EQUIPAMENTO / IDENTIFICAÇÃO'), h('input', { value: equipNome, onChange: (e: any) => setEquipNome(e.target.value) }),
    h('label', null, 'PLACA PRINCIPAL'), h('input', { value: placa, onChange: (e: any) => setPlaca(e.target.value.toUpperCase()) }),
    h('label', null, 'OPERADOR'), h('input', { value: operador, onChange: (e: any) => setOperador(e.target.value.toUpperCase()) }),
    h('label', null, 'FRENTE DE SERVIÇO'), h('input', { value: frente, onChange: (e: any) => setFrente(e.target.value) }),
    h('button', { type: 'submit' }, 'Salvar'))));
}

export default function BusatoModalHost() { return null; }
