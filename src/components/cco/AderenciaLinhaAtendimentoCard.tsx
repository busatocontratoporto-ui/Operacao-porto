import React, { useEffect, useMemo, useState } from "react";
import { ChevronRight, ChevronDown, FileText, Image as ImageIcon } from "lucide-react";
import { useBusato, formatBrDate } from "@/contexts/BusatoContext";
import {
  fetchCcoDfMensalCiclo,
  type CcoDfMensalCycleResult,
} from "@/lib/busato-service";
import {
  listCycleOptions,
  shiftCycleKey,
  formatPct,
} from "@/lib/medicao-porto-service";
import {
  fmtCleanHM,
  exportAderenciaLinhasPdf,
  exportAderenciaLinhasPng,
  type CleanAderenciaReportPayload,
} from "@/lib/aderencia-share-export";

function normalizeSearchText(str: string): string {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

function formatCleanLineName(raw: string): string {
  return String(raw || "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function AderenciaLinhaAtendimentoCard() {
  const { analytics, openFichaAtendimento, openCloseStopModal } = useBusato();

  const [cycleKey, setCycleKey] = useState<string>("AUTO");
  const [data, setData] = useState<CcoDfMensalCycleResult | null>(null);
  const [loadingCycle, setLoadingCycle] = useState<boolean>(true);

  const [statusFilter, setStatusFilter] = useState<
    "TODAS" | "ABAIXO_95" | "COM_PERDA" | "NA_META"
  >("TODAS");
  const [frenteFilter, setFrenteFilter] = useState<"ALL" | "MFE" | "TPM">("ALL");
  const [sortBy, setSortBy] = useState<"ORDEM_CONTRATO" | "ADERENCIA_ASC" | "PERDA_DESC">(
    "ORDEM_CONTRATO"
  );
  const [busca, setBusca] = useState<string>("");
  const [expandedQqp, setExpandedQqp] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingCycle(true);
    fetchCcoDfMensalCiclo(cycleKey)
      .then((res) => {
        if (!active) return;
        setData(res);
        if (cycleKey === "AUTO") {
          setCycleKey(res.cycle.key);
        }
      })
      .finally(() => {
        if (active) setLoadingCycle(false);
      });
    return () => {
      active = false;
    };
  }, [cycleKey, analytics]);

  const effectiveCycleKey = data?.cycle.key || (cycleKey !== "AUTO" ? cycleKey : undefined);
  const cycleOptions = useMemo(
    () => listCycleOptions(effectiveCycleKey),
    [effectiveCycleKey]
  );

  const rows = data?.rows || [];
  const comPerdaCount = useMemo(
    () => rows.filter((r) => r.jaPerdiCcoMin > 0).length,
    [rows]
  );

  const filteredRows = useMemo(() => {
    const tokens = normalizeSearchText(busca)
      .split(/\s+/)
      .filter(Boolean);

    const list = rows.filter((r) => {
      if (frenteFilter !== "ALL" && r.frente !== frenteFilter) return false;
      if (statusFilter === "ABAIXO_95" && r.aderenciaCcoRatio >= 0.95) return false;
      if (statusFilter === "COM_PERDA" && r.jaPerdiCcoMin <= 0) return false;
      if (statusFilter === "NA_META" && r.aderenciaCcoRatio < 0.95) return false;

      if (tokens.length > 0) {
        const placasTxt = r.placasRodaramCco.map((p) => p.placa).join(" ");
        const hay = normalizeSearchText(
          `${r.ordem} ${r.linhaNome} ${r.grupo} ${r.frente} ${r.placaTitularPadrao} ${placasTxt}`
        );
        if (!tokens.every((tk) => hay.includes(tk))) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "ADERENCIA_ASC") {
        return a.aderenciaCcoRatio - b.aderenciaCcoRatio || b.jaPerdiCcoMin - a.jaPerdiCcoMin;
      }
      if (sortBy === "PERDA_DESC") {
        return b.jaPerdiCcoMin - a.jaPerdiCcoMin || a.ordem - b.ordem;
      }
      return a.ordem - b.ordem;
    });
  }, [rows, frenteFilter, statusFilter, busca, sortBy]);

  const totalsFiltered = useMemo(() => {
    const count = filteredRows.length;
    const prevMin = filteredRows.reduce((s, r) => s + r.horaPrevistaMesMin, 0);
    const possoMin = filteredRows.reduce((s, r) => s + r.possoPerder5PctMin, 0);
    const perdiMin = filteredRows.reduce((s, r) => s + r.jaPerdiCcoMin, 0);
    const saldoMin = possoMin - perdiMin;
    const mediaAder =
      count > 0 ? filteredRows.reduce((s, r) => s + r.aderenciaCcoRatio, 0) / count : 1;
    const okCount = filteredRows.filter((r) => r.aderenciaCcoRatio >= 0.95).length;
    return {
      count,
      prevMin,
      possoMin,
      perdiMin,
      saldoMin,
      mediaAder,
      okCount,
      abaixoCount: count - okCount,
    };
  }, [filteredRows]);

  const buildSharePayload = (): CleanAderenciaReportPayload | null => {
    if (!data) return null;
    return {
      titulo: "Aderência por Linha de Atendimento — CCO Porto",
      subtitulo:
        frenteFilter !== "ALL"
          ? `Frente ${frenteFilter} • Meta Contratual ≥ 95%`
          : "Meta Contratual ≥ 95%",
      cicloLabel: `Ciclo ${data.cycle.fullLabel}`,
      mediaAderenciaRatio: totalsFiltered.mediaAder,
      totalPrevistaMin: totalsFiltered.prevMin,
      totalPossoPerderMin: totalsFiltered.possoMin,
      totalPerdidoMin: totalsFiltered.perdiMin,
      linhasOkCount: totalsFiltered.okCount,
      linhasAbaixoCount: totalsFiltered.abaixoCount,
      rows: filteredRows.map((r) => ({
        ordem: r.ordem,
        linhaNome: formatCleanLineName(r.linhaNome),
        frente: r.frente,
        regime: r.regimeDf,
        previstaMin: r.horaPrevistaMesMin,
        possoPerderMin: r.possoPerder5PctMin,
        perdidoMin: r.jaPerdiCcoMin,
        saldo95Min: r.saldoPossoPerder95Min,
        aderenciaRatio: r.aderenciaCcoRatio,
      })),
      fileBaseName: `Aderencia_Linhas_CCO_${data.cycle.key}`,
    };
  };

  const handleExportPdf = () => {
    const p = buildSharePayload();
    if (p) exportAderenciaLinhasPdf(p);
  };

  const handleExportPng = () => {
    const p = buildSharePayload();
    if (p) exportAderenciaLinhasPng(p);
  };

  const mediaGlobalOk = (data?.mediaAderenciaCcoRatio ?? 1) >= 0.95;

  return (
    <div className="panel-card" style={{ marginBottom: 14, padding: "16px 18px" }}>
      {/* Cabeçalho Clean */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
          paddingBottom: 12,
          marginBottom: 14,
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div>
          <h3
            style={{
              fontSize: 15,
              fontWeight: 700,
              color: "var(--text-primary)",
              margin: 0,
              letterSpacing: "-0.2px",
            }}
          >
            Aderência Mensal por Linha de Atendimento
          </h3>
          <p style={{ fontSize: 11.5, color: "var(--text-muted)", margin: "2px 0 0 0" }}>
            Ciclo 21 a 20 • Hora prevista do mês, franquia de 5% e horas perdidas no CCO
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {/* Seletor de Ciclo Clean */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 2,
              background: "var(--bg-surface)",
              border: "1px solid var(--border-color)",
              borderRadius: 8,
              padding: "2px 4px",
            }}
          >
            <button
              type="button"
              className="btn btn-outline btn-xs"
              style={{ border: "none", padding: "3px 7px" }}
              onClick={() =>
                effectiveCycleKey && setCycleKey(shiftCycleKey(effectiveCycleKey, -1))
              }
            >
              ‹
            </button>
            <select
              className="form-control"
              style={{
                border: "none",
                background: "transparent",
                fontWeight: 600,
                fontSize: 12,
                padding: "3px 6px",
                minWidth: 220,
              }}
              value={effectiveCycleKey || ""}
              onChange={(e) => setCycleKey(e.target.value)}
            >
              {cycleOptions.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.fullLabel}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-outline btn-xs"
              style={{ border: "none", padding: "3px 7px" }}
              onClick={() =>
                effectiveCycleKey && setCycleKey(shiftCycleKey(effectiveCycleKey, 1))
              }
            >
              ›
            </button>
          </div>

          {/* Botões de Compartilhamento Clean: PDF e PNG */}
          <button
            type="button"
            className="btn btn-outline"
            style={{ gap: 6, fontSize: 12, padding: "5px 11px" }}
            onClick={handleExportPdf}
            title="Baixar relatório limpo em PDF para compartilhar"
          >
            <FileText size={14} />
            PDF
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ gap: 6, fontSize: 12, padding: "5px 11px" }}
            onClick={handleExportPng}
            title="Baixar imagem executiva limpa em PNG para WhatsApp / E-mail"
          >
            <ImageIcon size={14} />
            PNG
          </button>
        </div>
      </div>

      {/* 4 Indicadores Minimalistas */}
      {data && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: 10,
            marginBottom: 14,
          }}
        >
          <div
            style={{
              background: "hsl(var(--muted) / 0.3)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: "10px 14px",
            }}
          >
            <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>
              Aderência Média
            </div>
            <div
              style={{
                fontSize: 20,
                fontWeight: 800,
                color: mediaGlobalOk ? "#15803d" : "#dc2626",
                marginTop: 2,
              }}
            >
              {formatPct(data.mediaAderenciaCcoRatio)}
            </div>
          </div>

          <div
            style={{
              background: "hsl(var(--muted) / 0.3)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: "10px 14px",
            }}
          >
            <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>
              Hora Prevista Mês
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, color: "var(--text-primary)", marginTop: 2 }}>
              {fmtCleanHM(data.totalPrevistoMesMin)}h
            </div>
          </div>

          <div
            style={{
              background: "hsl(var(--muted) / 0.3)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: "10px 14px",
            }}
          >
            <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>
              Posso Perder (5%)
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, color: "var(--text-primary)", marginTop: 2 }}>
              {fmtCleanHM(data.totalPossoPerder5PctMin)}h
            </div>
          </div>

          <div
            style={{
              background: "hsl(var(--muted) / 0.3)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: "10px 14px",
            }}
          >
            <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>
              Perdido no CCO • Meta 95%
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 2 }}>
              <span
                style={{
                  fontSize: 20,
                  fontWeight: 800,
                  color: data.totalJaPerdiCcoMin > 0 ? "#d97706" : "var(--text-primary)",
                }}
              >
                {fmtCleanHM(data.totalJaPerdiCcoMin)}h
              </span>
              <span style={{ fontSize: 11.5, color: "var(--text-muted)", fontWeight: 600 }}>
                ({data.linhasAcima95Count} OK / {data.linhasAbaixo95Count} &lt;95%)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Barra de Filtros Discreta */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
          marginBottom: 10,
        }}
      >
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {(
            [
              ["TODAS", `Todas (${rows.length})`],
              ["ABAIXO_95", `Abaixo de 95% (${data?.linhasAbaixo95Count || 0})`],
              ["COM_PERDA", `Com Perda (${comPerdaCount})`],
              ["NA_META", `Na Meta (${data?.linhasAcima95Count || 0})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              style={{
                padding: "4px 10px",
                borderRadius: 6,
                fontSize: 11.5,
                fontWeight: statusFilter === id ? 700 : 500,
                border: "1px solid",
                borderColor:
                  statusFilter === id ? "var(--accent-blue)" : "var(--border-subtle)",
                background:
                  statusFilter === id ? "hsl(var(--primary) / 0.1)" : "transparent",
                color:
                  statusFilter === id ? "var(--accent-blue)" : "var(--text-secondary)",
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <select
            className="form-control"
            style={{ width: 120, padding: "4px 8px", fontSize: 11.5 }}
            value={frenteFilter}
            onChange={(e) => setFrenteFilter(e.target.value as "ALL" | "MFE" | "TPM")}
          >
            <option value="ALL">Todas Frentes</option>
            <option value="MFE">MFE</option>
            <option value="TPM">TPM</option>
          </select>

          <select
            className="form-control"
            style={{ width: 165, padding: "4px 8px", fontSize: 11.5 }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
          >
            <option value="ORDEM_CONTRATO">Ordem 1 a 34</option>
            <option value="ADERENCIA_ASC">Menor Aderência</option>
            <option value="PERDA_DESC">Maior Perda</option>
          </select>

          <input
            type="text"
            className="form-control"
            style={{ width: 215, padding: "4px 10px", fontSize: 11.5 }}
            placeholder="Buscar linha..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
      </div>

      {/* Tabela Clean — 1 Linha por Equipamento, Sem Poluição Visual */}
      {loadingCycle && !data ? (
        <p style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", fontSize: 12 }}>
          Carregando aderência do ciclo...
        </p>
      ) : (
        <div className="table-responsive">
          <table className="data-table" style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ padding: "9px 12px" }}>Linha de Atendimento</th>
                <th style={{ textAlign: "center", width: 70 }}>Turno</th>
                <th style={{ textAlign: "right", width: 110 }}>Prevista</th>
                <th style={{ textAlign: "right", width: 115 }}>Posso Perder</th>
                <th style={{ textAlign: "right", width: 105 }}>Perdido</th>
                <th style={{ textAlign: "right", width: 110 }}>Saldo 95%</th>
                <th style={{ textAlign: "right", width: 155, paddingRight: 14 }}>Aderência</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}
                  >
                    Nenhuma linha encontrada.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => {
                  const below95 = r.aderenciaCcoRatio < 0.95;
                  const isExpanded = expandedQqp === r.tipoQqp;
                  const pctNum = r.aderenciaCcoRatio * 100;

                  return (
                    <React.Fragment key={r.tipoQqp}>
                      <tr
                        style={{
                          cursor: r.qtdEventosPerda > 0 ? "pointer" : "default",
                          ...(below95 ? { background: "rgba(244, 63, 94, 0.035)" } : {}),
                        }}
                        onClick={() => {
                          if (r.qtdEventosPerda > 0) {
                            setExpandedQqp((prev) => (prev === r.tipoQqp ? null : r.tipoQqp));
                          }
                        }}
                        title={
                          r.qtdEventosPerda > 0
                            ? "Clique para ver os apontamentos de perda desta linha"
                            : undefined
                        }
                      >
                        <td style={{ padding: "8px 12px", whiteSpace: "nowrap" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            {r.qtdEventosPerda > 0 ? (
                              isExpanded ? (
                                <ChevronDown size={14} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                              ) : (
                                <ChevronRight size={14} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                              )
                            ) : (
                              <span style={{ width: 14, display: "inline-block", flexShrink: 0 }} />
                            )}
                            <span style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                              {formatCleanLineName(r.linhaNome)}
                            </span>
                            {r.paradasAbertasCount > 0 && (
                              <span className="pulse-dot" title="Em parada aberta agora" />
                            )}
                          </div>
                        </td>

                        <td
                          style={{
                            textAlign: "center",
                            color: "var(--text-muted)",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            fontSize: 11.5,
                          }}
                        >
                          {r.regimeDf}
                        </td>

                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {fmtCleanHM(r.horaPrevistaMesMin)}
                        </td>

                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            color: "var(--text-muted)",
                          }}
                        >
                          {fmtCleanHM(r.possoPerder5PctMin)}
                        </td>

                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            fontWeight: r.jaPerdiCcoMin > 0 ? 700 : 400,
                            color:
                              r.jaPerdiCcoMin <= 0
                                ? "var(--text-muted)"
                                : r.saldoPossoPerder95Min < 0
                                ? "#dc2626"
                                : "#d97706",
                          }}
                        >
                          {r.jaPerdiCcoMin > 0 ? fmtCleanHM(r.jaPerdiCcoMin) : "—"}
                        </td>

                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            fontWeight: 600,
                            color: r.saldoPossoPerder95Min < 0 ? "#dc2626" : "#15803d",
                          }}
                        >
                          {fmtCleanHM(r.saldoPossoPerder95Min, true)}
                        </td>

                        <td style={{ paddingRight: 14 }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "flex-end",
                              gap: 8,
                            }}
                          >
                            <div style={{ width: 48 }}>
                              <div className="progress-bar" style={{ marginTop: 0, height: 5 }}>
                                <div
                                  className="progress-fill"
                                  style={{
                                    width: `${Math.min(100, Math.max(0, pctNum))}%`,
                                    background: below95 ? "#ef4444" : "#10b981",
                                  }}
                                />
                              </div>
                            </div>
                            <span
                              className={`badge ${below95 ? "badge-danger" : "badge-success"}`}
                              style={{
                                fontFamily: "'JetBrains Mono','Consolas',monospace",
                                fontSize: 11,
                                minWidth: 62,
                                justifyContent: "center",
                              }}
                            >
                              {formatPct(r.aderenciaCcoRatio)}
                            </span>
                          </div>
                        </td>
                      </tr>

                      {/* Detalhe sob demanda (só abre ao clicar na linha) */}
                      {isExpanded && r.eventosPerda.length > 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            style={{
                              background: "hsl(var(--muted) / 0.25)",
                              padding: "10px 18px",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: 6,
                              }}
                            >
                              {r.eventosPerda.map((ev, idx) => (
                                <div
                                  key={`${ev.idRegistro}-${ev.paradaId || idx}`}
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 10,
                                    flexWrap: "wrap",
                                    fontSize: 11.5,
                                    padding: "5px 10px",
                                    borderRadius: 6,
                                    background: "var(--bg-surface)",
                                    border: "1px solid var(--border-subtle)",
                                  }}
                                >
                                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                    <strong>{formatBrDate(ev.data)}</strong>
                                    <span style={{ color: "var(--text-muted)" }}>
                                      {ev.placaReserva || ev.placa}
                                    </span>
                                    <span style={{ fontFamily: "'JetBrains Mono','Consolas',monospace" }}>
                                      {ev.inicio}–{ev.emAberto ? "Aberto" : ev.fim}
                                    </span>
                                    <span style={{ color: "var(--text-secondary)" }}>
                                      {ev.motivo}
                                    </span>
                                  </div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    <strong
                                      style={{
                                        color: "#dc2626",
                                        fontFamily: "'JetBrains Mono','Consolas',monospace",
                                      }}
                                    >
                                      -{fmtCleanHM(ev.duracaoMin)}
                                    </strong>
                                    {ev.emAberto ? (
                                      <button
                                        type="button"
                                        className="btn btn-emerald btn-xs"
                                        onClick={() =>
                                          openCloseStopModal(ev.idRegistro, ev.paradaId)
                                        }
                                      >
                                        Liberar
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="btn btn-outline btn-xs"
                                        onClick={() => openFichaAtendimento(ev.idRegistro)}
                                      >
                                        Ver
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot>
                <tr
                  style={{
                    background: "hsl(var(--muted) / 0.45)",
                    fontWeight: 700,
                    borderTop: "2px solid var(--border-color)",
                  }}
                >
                  <td style={{ padding: "9px 12px" }}>
                    Consolidado ({totalsFiltered.count} linhas)
                  </td>
                  <td />
                  <td
                    style={{
                      textAlign: "right",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                    }}
                  >
                    {fmtCleanHM(totalsFiltered.prevMin)}
                  </td>
                  <td
                    style={{
                      textAlign: "right",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                      color: "var(--text-muted)",
                    }}
                  >
                    {fmtCleanHM(totalsFiltered.possoMin)}
                  </td>
                  <td
                    style={{
                      textAlign: "right",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                      color: totalsFiltered.perdiMin > 0 ? "#d97706" : "var(--text-muted)",
                    }}
                  >
                    {fmtCleanHM(totalsFiltered.perdiMin)}
                  </td>
                  <td
                    style={{
                      textAlign: "right",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                      color: totalsFiltered.saldoMin < 0 ? "#dc2626" : "#15803d",
                    }}
                  >
                    {fmtCleanHM(totalsFiltered.saldoMin, true)}
                  </td>
                  <td style={{ textAlign: "right", paddingRight: 14 }}>
                    <span
                      className={`badge ${
                        totalsFiltered.mediaAder < 0.95 ? "badge-danger" : "badge-success"
                      }`}
                      style={{
                        fontFamily: "'JetBrains Mono','Consolas',monospace",
                        fontSize: 11.5,
                      }}
                    >
                      {formatPct(totalsFiltered.mediaAder)}
                    </span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}
