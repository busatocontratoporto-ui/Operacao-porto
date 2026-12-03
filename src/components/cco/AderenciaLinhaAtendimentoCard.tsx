import React, { useEffect, useMemo, useState } from "react";
import { useBusato, formatBrDate } from "@/contexts/BusatoContext";
import {
  fetchCcoDfMensalCiclo,
  type CcoDfMensalCycleResult,
  type CcoDfMensalLinhaRow,
} from "@/lib/busato-service";
import {
  listCycleOptions,
  shiftCycleKey,
  formatMinutesToHHMM,
  formatMinutesToHHMMSS,
  formatPct,
  formatShortDayMonth,
} from "@/lib/medicao-porto-service";

function normalizeSearchText(str: string): string {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

export function AderenciaLinhaAtendimentoCard() {
  const { analytics, openFichaAtendimento, openCloseStopModal } = useBusato();

  const [cycleKey, setCycleKey] = useState<string>("AUTO");
  const [data, setData] = useState<CcoDfMensalCycleResult | null>(null);
  const [loadingCycle, setLoadingCycle] = useState<boolean>(true);

  const [viewMode, setViewMode] = useState<"LINHAS" | "MATRIZ_DIARIA">("LINHAS");
  const [statusFilter, setStatusFilter] = useState<
    "TODAS" | "ABAIXO_95" | "COM_PERDA" | "NA_META"
  >("TODAS");
  const [frenteFilter, setFrenteFilter] = useState<"ALL" | "MFE" | "TPM">("ALL");
  const [sortBy, setSortBy] = useState<
    "ORDEM_CONTRATO" | "ADERENCIA_ASC" | "PERDA_DESC" | "SALDO_ASC"
  >("ORDEM_CONTRATO");
  const [busca, setBusca] = useState<string>("");
  const [expandedQqp, setExpandedQqp] = useState<string | null>(null);

  // Recalcula automaticamente sempre que o ciclo mudar ou novos apontamentos/paradas forem salvos no CCO (`analytics`)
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
          `${r.ordem} ${r.linhaNome} ${r.tipoQqp} ${r.grupo} ${r.frente} ${r.placaTitularPadrao} ${
            r.placaReservaPadrao || ""
          } ${placasTxt}`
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
      if (sortBy === "SALDO_ASC") {
        return a.saldoPossoPerder95Min - b.saldoPossoPerder95Min || a.ordem - b.ordem;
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
    const restMin = filteredRows.reduce((s, r) => s + r.horasRestantesMesMin, 0);
    const mediaAder =
      count > 0 ? filteredRows.reduce((s, r) => s + r.aderenciaCcoRatio, 0) / count : 1;
    const mediaTaxa =
      count > 0 ? filteredRows.reduce((s, r) => s + r.taxaAtendimentoRatio, 0) / count : 1;
    return { count, prevMin, possoMin, perdiMin, saldoMin, restMin, mediaAder, mediaTaxa };
  }, [filteredRows]);

  const mediaGlobalOk = (data?.mediaAderenciaCcoRatio ?? 1) >= 0.95;

  const renderLossBreakdownBadges = (r: CcoDfMensalLinhaRow) => {
    if (r.jaPerdiCcoMin <= 0) return null;
    return (
      <div
        style={{
          display: "flex",
          gap: 5,
          flexWrap: "wrap",
          justifyContent: "flex-end",
          marginTop: 2,
          fontSize: 10,
        }}
      >
        {r.minCorretivaManut > 0 && (
          <span style={{ color: "#e11d48", fontWeight: 700 }} title="Corretiva / Manutenção">
            🔧 {formatMinutesToHHMM(r.minCorretivaManut)}
          </span>
        )}
        {r.minAtrasoInicio > 0 && (
          <span style={{ color: "#d97706", fontWeight: 700 }} title="Atraso / Desvio Início">
            ⏰ {formatMinutesToHHMM(r.minAtrasoInicio)}
          </span>
        )}
        {r.minNaoAtendido > 0 && (
          <span style={{ color: "#991b1b", fontWeight: 800 }} title="Não Apresentou / Falta">
            🚫 {formatMinutesToHHMM(r.minNaoAtendido)}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="panel-card" style={{ marginBottom: 14 }}>
      {/* Cabeçalho com Seletor de Ciclo Mensal 21 a 20 (igual Medição Porto) */}
      <div className="panel-header">
        <div>
          <div className="panel-title">
            🎯 Aderência Mensal por Linha de Atendimento — Ciclo 21 a 20 (Base CCO)
          </div>
          <div className="panel-subtitle">
            Mesma regra da <strong>DF / Memória de Cálculo da Medição Porto</strong>: Hora Prevista
            do Mês, Franquia de <strong>5% que posso perder (meta 95%)</strong>, Quanto já perdi nos
            apontamentos do <strong>CCO</strong> (corretiva, manutenção, atraso, desvio/falta) e
            Taxa de Atendimento
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {/* Seletor de Ciclo 21..20 */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              background: "hsl(var(--muted) / 0.55)",
              border: "1px solid var(--border-color)",
              borderRadius: 8,
              padding: "3px 5px",
            }}
          >
            <button
              type="button"
              className="btn btn-outline btn-xs"
              title="Ciclo anterior (21 a 20)"
              onClick={() =>
                effectiveCycleKey && setCycleKey(shiftCycleKey(effectiveCycleKey, -1))
              }
            >
              ◀
            </button>
            <select
              className="form-control"
              style={{
                border: "none",
                background: "transparent",
                fontWeight: 800,
                fontSize: 11.5,
                padding: "2px 6px",
                minWidth: 235,
              }}
              value={effectiveCycleKey || ""}
              onChange={(e) => setCycleKey(e.target.value)}
            >
              {cycleOptions.map((c) => (
                <option key={c.key} value={c.key}>
                  📅 {c.fullLabel}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-outline btn-xs"
              title="Próximo ciclo (21 a 20)"
              onClick={() =>
                effectiveCycleKey && setCycleKey(shiftCycleKey(effectiveCycleKey, 1))
              }
            >
              ▶
            </button>
          </div>

          {/* Alternador Tabela Mensal x Matriz Diária 21..20 */}
          <div style={{ display: "inline-flex", gap: 4 }}>
            <button
              type="button"
              className={`btn btn-xs ${viewMode === "LINHAS" ? "btn-primary" : "btn-outline"}`}
              onClick={() => setViewMode("LINHAS")}
            >
              📋 Linhas de Atendimento ({rows.length})
            </button>
            <button
              type="button"
              className={`btn btn-xs ${
                viewMode === "MATRIZ_DIARIA" ? "btn-primary" : "btn-outline"
              }`}
              onClick={() => setViewMode("MATRIZ_DIARIA")}
            >
              🗓️ Matriz Diária (21 a 20)
            </button>
          </div>
        </div>
      </div>

      {/* 5 Cards Executivos do Ciclo Mensal CCO */}
      {data && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))",
            gap: 10,
            marginBottom: 12,
          }}
        >
          <div
            style={{
              border: "1px solid var(--border-subtle)",
              borderLeft: `4px solid ${mediaGlobalOk ? "#16a34a" : "#e11d48"}`,
              borderRadius: 10,
              padding: "10px 12px",
              background: "var(--bg-surface)",
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                textTransform: "uppercase",
                color: "var(--text-muted)",
              }}
            >
              Minha Aderência Média (DF CCO)
            </div>
            <div
              style={{
                fontSize: 22,
                fontWeight: 900,
                color: mediaGlobalOk ? "#16a34a" : "#e11d48",
                fontFamily: "'JetBrains Mono','Consolas',monospace",
                marginTop: 2,
              }}
            >
              {formatPct(data.mediaAderenciaCcoRatio)}
            </div>
            <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
              Taxa Medição: <strong>{formatPct(data.mediaTaxaAtendimentoRatio)}</strong> •{" "}
              {data.diasMedicao} dias
            </div>
          </div>

          <div
            style={{
              border: "1px solid var(--border-subtle)",
              borderLeft: "4px solid #0284c7",
              borderRadius: 10,
              padding: "10px 12px",
              background: "var(--bg-surface)",
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                textTransform: "uppercase",
                color: "var(--text-muted)",
              }}
            >
              Hora Prevista do Mês (AW)
            </div>
            <div
              style={{
                fontSize: 20,
                fontWeight: 900,
                color: "var(--text-primary)",
                fontFamily: "'JetBrains Mono','Consolas',monospace",
                marginTop: 2,
              }}
            >
              {formatMinutesToHHMMSS(data.totalPrevistoMesMin)}
            </div>
            <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
              {data.rows.length} linhas • {formatMinutesToHHMM(data.horasTurnoMin)}/turno (− prev.)
            </div>
          </div>

          <div
            style={{
              border: "1px solid var(--border-subtle)",
              borderLeft: "4px solid #7c3aed",
              borderRadius: 10,
              padding: "10px 12px",
              background: "var(--bg-surface)",
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                textTransform: "uppercase",
                color: "var(--text-muted)",
              }}
            >
              Posso Perder no Mês (Limite 5%)
            </div>
            <div
              style={{
                fontSize: 20,
                fontWeight: 900,
                color: "#7c3aed",
                fontFamily: "'JetBrains Mono','Consolas',monospace",
                marginTop: 2,
              }}
            >
              {formatMinutesToHHMMSS(data.totalPossoPerder5PctMin)}
            </div>
            <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
              Tolerância s/ glosa p/ manter ≥ 95%
            </div>
          </div>

          <div
            style={{
              border: "1px solid var(--border-subtle)",
              borderLeft: "4px solid #d97706",
              borderRadius: 10,
              padding: "10px 12px",
              background: "var(--bg-surface)",
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                textTransform: "uppercase",
                color: "var(--text-muted)",
              }}
            >
              Quanto Já Perdi no CCO (AJ)
            </div>
            <div
              style={{
                fontSize: 20,
                fontWeight: 900,
                color: data.totalJaPerdiCcoMin > 0 ? "#d97706" : "#16a34a",
                fontFamily: "'JetBrains Mono','Consolas',monospace",
                marginTop: 2,
              }}
            >
              {formatMinutesToHHMMSS(data.totalJaPerdiCcoMin)}
            </div>
            <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
              Saldo 95%:{" "}
              <strong
                style={{
                  color: data.totalSaldoPossoPerder95Min < 0 ? "#e11d48" : "#16a34a",
                }}
              >
                {formatMinutesToHHMMSS(data.totalSaldoPossoPerder95Min)}
              </strong>
            </div>
          </div>

          <div
            style={{
              border: "1px solid var(--border-subtle)",
              borderLeft: `4px solid ${data.linhasAbaixo95Count > 0 ? "#e11d48" : "#16a34a"}`,
              borderRadius: 10,
              padding: "10px 12px",
              background: "var(--bg-surface)",
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                textTransform: "uppercase",
                color: "var(--text-muted)",
              }}
            >
              Status Regra Contratual 95%
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
              <span style={{ fontSize: 15, fontWeight: 900, color: "#16a34a" }}>
                🟢 {data.linhasAcima95Count} OK
              </span>
              <span style={{ fontSize: 15, fontWeight: 900, color: "#e11d48" }}>
                🔴 {data.linhasAbaixo95Count} &lt;95%
              </span>
            </div>
            <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 3 }}>
              {data.totalTurnosCicloCco} turnos CCO apontados no ciclo
            </div>
          </div>
        </div>
      )}

      {/* Barra de Filtros Rápidos, Busca e Ordenação */}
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
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className={`btn btn-xs ${statusFilter === "TODAS" ? "btn-primary" : "btn-outline"}`}
            onClick={() => setStatusFilter("TODAS")}
          >
            Todas ({rows.length})
          </button>
          <button
            type="button"
            className={`btn btn-xs ${statusFilter === "ABAIXO_95" ? "btn-rose" : "btn-outline"}`}
            onClick={() => setStatusFilter("ABAIXO_95")}
          >
            🔴 Estouraram 95% / Glosa ({data?.linhasAbaixo95Count || 0})
          </button>
          <button
            type="button"
            className={`btn btn-xs ${statusFilter === "COM_PERDA" ? "btn-amber" : "btn-outline"}`}
            onClick={() => setStatusFilter("COM_PERDA")}
          >
            ⚠️ Já Tiveram Perda CCO ({comPerdaCount})
          </button>
          <button
            type="button"
            className={`btn btn-xs ${statusFilter === "NA_META" ? "btn-emerald" : "btn-outline"}`}
            onClick={() => setStatusFilter("NA_META")}
          >
            🟢 Sem Glosa ≥ 95% ({data?.linhasAcima95Count || 0})
          </button>
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <select
            className="form-control"
            style={{ width: 135, padding: "4px 8px", fontSize: 11.5 }}
            value={frenteFilter}
            onChange={(e) => setFrenteFilter(e.target.value as "ALL" | "MFE" | "TPM")}
          >
            <option value="ALL">Todas Frentes</option>
            <option value="MFE">Frente MFE</option>
            <option value="TPM">Frente TPM</option>
          </select>

          <select
            className="form-control"
            style={{ width: 195, padding: "4px 8px", fontSize: 11.5 }}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
          >
            <option value="ORDEM_CONTRATO">Ordem Memória (1 a 34)</option>
            <option value="ADERENCIA_ASC">Menor Aderência (%)</option>
            <option value="PERDA_DESC">Maior Hora Já Perdida</option>
            <option value="SALDO_ASC">Menor Saldo p/ Perder (95%)</option>
          </select>

          <input
            type="text"
            className="form-control"
            style={{ width: 255, padding: "4px 10px", fontSize: 11.5 }}
            placeholder="🔍 Ex: caminhão pipa 01, mini 01, MC708..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
      </div>

      {loadingCycle && !data ? (
        <p style={{ padding: 24, textAlign: "center", color: "var(--text-secondary)" }}>
          Calculando aderência mensal das linhas de atendimento...
        </p>
      ) : viewMode === "LINHAS" ? (
        /* VISÃO 1: TABELA MENSAL POR LINHA DE ATENDIMENTO (IGUAL DF / MEMÓRIA DE CÁLCULO) */
        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 36 }}>#</th>
                <th>Linha de Atendimento (QQP)</th>
                <th style={{ textAlign: "center" }}>Frente / Turno</th>
                <th style={{ textAlign: "right" }}>Hora Prevista Mês</th>
                <th style={{ textAlign: "right" }}>Posso Perder (5%)</th>
                <th style={{ textAlign: "right" }}>Já Perdi no CCO</th>
                <th style={{ textAlign: "right" }}>Saldo p/ Perder (95%)</th>
                <th style={{ textAlign: "right" }}>Hora Efetiva Mês</th>
                <th style={{ minWidth: 155 }}>Minha Aderência</th>
                <th style={{ textAlign: "center" }}>Taxa Atendimento</th>
                <th style={{ textAlign: "center" }}>Extrato CCO</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={11}
                    style={{ textAlign: "center", padding: 24, color: "var(--text-secondary)" }}
                  >
                    Nenhuma linha de atendimento encontrada para o filtro informado.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => {
                  const below95 = r.aderenciaCcoRatio < 0.95;
                  const isExpanded = expandedQqp === r.tipoQqp;
                  const pctNum = r.aderenciaCcoRatio * 100;
                  const barColor = below95 ? "#e11d48" : pctNum < 97 ? "#d97706" : "#10b981";

                  return (
                    <React.Fragment key={r.tipoQqp}>
                      <tr
                        style={{
                          cursor: "pointer",
                          ...(r.paradasAbertasCount > 0
                            ? { background: "rgba(244, 63, 94, 0.08)" }
                            : below95
                            ? { background: "rgba(244, 63, 94, 0.04)" }
                            : {}),
                        }}
                        onClick={() =>
                          setExpandedQqp((prev) => (prev === r.tipoQqp ? null : r.tipoQqp))
                        }
                        title="Clique para expandir o extrato detalhado de perdas lançadas pelo CCO nesta linha"
                      >
                        <td
                          style={{
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            color: "var(--text-muted)",
                            fontWeight: 700,
                          }}
                        >
                          {r.ordem}
                        </td>

                        <td>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <strong style={{ fontSize: 12.5, color: "var(--text-primary)" }}>
                              {r.linhaNome}
                            </strong>
                            {r.paradasAbertasCount > 0 && (
                              <span className="badge badge-danger" style={{ fontSize: 10 }}>
                                <span className="pulse-dot" style={{ marginRight: 4 }} />
                                EM PARADA AGORA
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 5,
                              flexWrap: "wrap",
                              marginTop: 3,
                              fontSize: 10.5,
                              color: "var(--text-muted)",
                            }}
                          >
                            <span>{r.grupo}</span>
                            {r.placasRodaramCco.length > 0 ? (
                              r.placasRodaramCco.slice(0, 3).map((p) => (
                                <span
                                  key={p.placa}
                                  className={p.comoReserva ? "badge badge-warning" : "badge-plate"}
                                  style={{ fontSize: 10, padding: "1px 5px" }}
                                >
                                  {p.comoReserva ? "🔄 " : ""}
                                  {p.placa} ({p.turnos}d)
                                </span>
                              ))
                            ) : r.placaTitularPadrao ? (
                              <span
                                className="badge-plate"
                                style={{ fontSize: 10, padding: "1px 5px", opacity: 0.7 }}
                                title="Placa titular vinculada à linha"
                              >
                                {r.placaTitularPadrao}
                              </span>
                            ) : null}
                          </div>
                        </td>

                        <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                          <span
                            className={`badge ${
                              r.frente === "TPM" ? "badge-purple" : "badge-info"
                            }`}
                          >
                            {r.frente}
                          </span>{" "}
                          <span
                            className={`badge ${
                              r.regimeDf === "24h" ? "badge-warning" : "badge-info"
                            }`}
                            style={{ fontFamily: "'JetBrains Mono','Consolas',monospace" }}
                          >
                            {r.regimeDf}
                          </span>
                        </td>

                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            fontWeight: 700,
                          }}
                        >
                          {formatMinutesToHHMMSS(r.horaPrevistaMesMin)}
                        </td>

                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            color: "#7c3aed",
                            fontWeight: 700,
                          }}
                        >
                          {formatMinutesToHHMMSS(r.possoPerder5PctMin)}
                        </td>

                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                          }}
                        >
                          <div
                            style={{
                              fontWeight: 800,
                              color:
                                r.jaPerdiCcoMin > r.possoPerder5PctMin
                                  ? "#e11d48"
                                  : r.jaPerdiCcoMin > 0
                                  ? "#d97706"
                                  : "var(--text-muted)",
                            }}
                          >
                            {formatMinutesToHHMMSS(r.jaPerdiCcoMin)}
                          </div>
                          {renderLossBreakdownBadges(r)}
                        </td>

                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                          }}
                        >
                          <div
                            style={{
                              fontWeight: 800,
                              color: r.saldoPossoPerder95Min < 0 ? "#e11d48" : "#16a34a",
                            }}
                          >
                            {r.saldoPossoPerder95Min > 0 ? "+" : ""}
                            {formatMinutesToHHMMSS(r.saldoPossoPerder95Min)}
                          </div>
                          <div style={{ fontSize: 10, color: "var(--text-muted)" }}>
                            {formatPct(r.saldoLimite95Ratio, true, 0)} da franquia
                          </div>
                        </td>

                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            fontWeight: 700,
                          }}
                        >
                          {formatMinutesToHHMMSS(r.horasRestantesMesMin)}
                        </td>

                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                            <span
                              className={`badge ${below95 ? "badge-danger" : "badge-success"}`}
                              style={{
                                fontFamily: "'JetBrains Mono','Consolas',monospace",
                                fontSize: 11.5,
                                minWidth: 64,
                                justifyContent: "center",
                              }}
                            >
                              {formatPct(r.aderenciaCcoRatio)}
                            </span>
                            <div style={{ flex: 1, minWidth: 55 }}>
                              <div className="progress-bar" style={{ marginTop: 0, height: 6 }}>
                                <div
                                  className="progress-fill"
                                  style={{
                                    width: `${Math.min(100, Math.max(0, pctNum))}%`,
                                    background: barColor,
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        </td>

                        <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                          {below95 ? (
                            <div>
                              <span
                                className="badge badge-danger"
                                style={{ fontFamily: "'JetBrains Mono','Consolas',monospace" }}
                              >
                                {formatPct(r.taxaAtendimentoRatio)} ({r.taxaAtendimentoRatio.toFixed(3).replace(".", ",")})
                              </span>
                              <div style={{ fontSize: 9.5, color: "#e11d48", fontWeight: 700, marginTop: 1 }}>
                                COM GLOSA
                              </div>
                            </div>
                          ) : (
                            <div>
                              <span
                                className="badge badge-success"
                                style={{ fontFamily: "'JetBrains Mono','Consolas',monospace" }}
                              >
                                100,00% (1,000)
                              </span>
                              <div style={{ fontSize: 9.5, color: "#16a34a", fontWeight: 700, marginTop: 1 }}>
                                TAXA CHEIA
                              </div>
                            </div>
                          )}
                        </td>

                        <td
                          style={{ textAlign: "center", whiteSpace: "nowrap" }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div style={{ display: "inline-flex", gap: 4 }}>
                            <button
                              type="button"
                              className={`btn btn-xs ${
                                isExpanded
                                  ? "btn-primary"
                                  : r.qtdEventosPerda > 0
                                  ? "btn-amber"
                                  : "btn-outline"
                              }`}
                              onClick={() =>
                                setExpandedQqp((prev) => (prev === r.tipoQqp ? null : r.tipoQqp))
                              }
                            >
                              {isExpanded ? "▲ Ocultar" : `🔍 Perdas (${r.qtdEventosPerda})`}
                            </button>
                            {r.paradasAbertasCount > 0 && r.ultimoIdComParada && (
                              <button
                                type="button"
                                className="btn btn-emerald btn-xs"
                                onClick={() => openCloseStopModal(r.ultimoIdComParada!)}
                              >
                                ✅ Liberar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Linha Expandida: Extrato Detalhado das Perdas Lançadas pelo CCO naquela Linha */}
                      {isExpanded && (
                        <tr>
                          <td
                            colSpan={11}
                            style={{
                              background: "hsl(var(--muted) / 0.35)",
                              padding: "10px 14px",
                              borderBottom: "2px solid var(--border-color)",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: 8,
                                marginBottom: 8,
                              }}
                            >
                              <div style={{ fontSize: 12, fontWeight: 800 }}>
                                📋 Extrato de Perdas no CCO — {r.linhaNome} ({data?.cycle.shortRangeLabel})
                              </div>
                              <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                                Turnos apontados no CCO: <strong>{r.turnosApontadosCco}</strong> •
                                Desvios de rota: <strong>{r.qtdDesviosRota}</strong> • Total perdido:{" "}
                                <strong style={{ color: "#e11d48" }}>
                                  {formatMinutesToHHMMSS(r.jaPerdiCcoMin)}
                                </strong>
                              </div>
                            </div>

                            {r.eventosPerda.length === 0 ? (
                              <div
                                style={{
                                  padding: "10px 12px",
                                  borderRadius: 8,
                                  background: "var(--bg-surface)",
                                  border: "1px solid var(--border-subtle)",
                                  fontSize: 11.5,
                                  color: "#16a34a",
                                  fontWeight: 700,
                                }}
                              >
                                ✅ Nenhuma hora perdida registrada pelo CCO para esta linha neste
                                ciclo (Aderência 100,00% — Franquia de{" "}
                                {formatMinutesToHHMMSS(r.possoPerder5PctMin)} intacta).
                              </div>
                            ) : (
                              <div className="table-responsive">
                                <table className="data-table" style={{ fontSize: 11 }}>
                                  <thead>
                                    <tr>
                                      <th>Data</th>
                                      <th>Tipo de Perda</th>
                                      <th>Placa</th>
                                      <th>Operador</th>
                                      <th>Local / Frente</th>
                                      <th>Início → Fim</th>
                                      <th style={{ textAlign: "right" }}>Horas Perdidas</th>
                                      <th>Motivo / Serviço</th>
                                      <th>Ação</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {r.eventosPerda.map((ev, idx) => (
                                      <tr key={`${ev.idRegistro}-${ev.paradaId || idx}`}>
                                        <td style={{ fontWeight: 700 }}>
                                          {formatBrDate(ev.data)}
                                        </td>
                                        <td>
                                          {ev.tipoPerda === "CORRETIVA_MANUT" ? (
                                            <span className="badge badge-danger">
                                              🔧 Corretiva / Manut.
                                            </span>
                                          ) : ev.tipoPerda === "ATRASO_APRESENTACAO" ? (
                                            <span className="badge badge-warning">
                                              ⏰ Atraso / Desvio
                                            </span>
                                          ) : (
                                            <span className="badge badge-danger">
                                              🚫 Não Apresentou
                                            </span>
                                          )}
                                        </td>
                                        <td>
                                          <span className="badge-plate">
                                            {ev.placaReserva || ev.placa}
                                          </span>
                                        </td>
                                        <td>{ev.operador}</td>
                                        <td>{ev.localParada}</td>
                                        <td
                                          style={{
                                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                                          }}
                                        >
                                          {ev.inicio} →{" "}
                                          {ev.emAberto ? (
                                            <span style={{ color: "#e11d48", fontWeight: 800 }}>
                                              EM ABERTO
                                            </span>
                                          ) : (
                                            ev.fim
                                          )}
                                        </td>
                                        <td
                                          style={{
                                            textAlign: "right",
                                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                                            fontWeight: 800,
                                            color: "#e11d48",
                                          }}
                                        >
                                          {formatMinutesToHHMMSS(ev.duracaoMin)}
                                        </td>
                                        <td>{ev.motivo}</td>
                                        <td style={{ whiteSpace: "nowrap" }}>
                                          <div style={{ display: "flex", gap: 4 }}>
                                            {ev.emAberto && (
                                              <button
                                                type="button"
                                                className="btn btn-emerald btn-xs"
                                                onClick={() =>
                                                  openCloseStopModal(ev.idRegistro, ev.paradaId)
                                                }
                                              >
                                                ✅ Liberar
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              className="btn btn-outline btn-xs"
                                              onClick={() => openFichaAtendimento(ev.idRegistro)}
                                            >
                                              📝 Ficha
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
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
                    background: "hsl(var(--muted) / 0.75)",
                    fontWeight: 800,
                    borderTop: "2px solid var(--border-color)",
                  }}
                >
                  <td colSpan={3} style={{ textAlign: "right", padding: "8px 10px" }}>
                    CONSOLIDADO / MÉDIA ({totalsFiltered.count} LINHAS):
                  </td>
                  <td
                    style={{
                      textAlign: "right",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                    }}
                  >
                    {formatMinutesToHHMMSS(totalsFiltered.prevMin)}
                  </td>
                  <td
                    style={{
                      textAlign: "right",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                      color: "#7c3aed",
                    }}
                  >
                    {formatMinutesToHHMMSS(totalsFiltered.possoMin)}
                  </td>
                  <td
                    style={{
                      textAlign: "right",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                      color: totalsFiltered.perdiMin > 0 ? "#d97706" : "var(--text-secondary)",
                    }}
                  >
                    {formatMinutesToHHMMSS(totalsFiltered.perdiMin)}
                  </td>
                  <td
                    style={{
                      textAlign: "right",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                      color: totalsFiltered.saldoMin < 0 ? "#e11d48" : "#16a34a",
                    }}
                  >
                    {totalsFiltered.saldoMin > 0 ? "+" : ""}
                    {formatMinutesToHHMMSS(totalsFiltered.saldoMin)}
                  </td>
                  <td
                    style={{
                      textAlign: "right",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                    }}
                  >
                    {formatMinutesToHHMMSS(totalsFiltered.restMin)}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        totalsFiltered.mediaAder < 0.95 ? "badge-danger" : "badge-success"
                      }`}
                      style={{
                        fontFamily: "'JetBrains Mono','Consolas',monospace",
                        fontSize: 12,
                      }}
                    >
                      {formatPct(totalsFiltered.mediaAder)}
                    </span>
                  </td>
                  <td
                    style={{
                      textAlign: "center",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                    }}
                  >
                    {formatPct(totalsFiltered.mediaTaxa)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ) : (
        /* VISÃO 2: MATRIZ DIÁRIA 21 A 20 DAS PERDAS LANÇADAS PELO CCO */
        <div className="table-responsive">
          <table className="data-table" style={{ fontSize: 11 }}>
            <thead>
              <tr>
                <th
                  style={{
                    position: "sticky",
                    left: 0,
                    zIndex: 5,
                    background: "hsl(var(--muted))",
                    minWidth: 245,
                  }}
                >
                  Linha de Atendimento (QQP)
                </th>
                <th style={{ textAlign: "center" }}>Turno</th>
                {(data?.cycle.dates || []).map((dt) => (
                  <th
                    key={dt}
                    style={{
                      textAlign: "center",
                      fontFamily: "'JetBrains Mono','Consolas',monospace",
                      minWidth: 46,
                    }}
                  >
                    {formatShortDayMonth(dt)}
                  </th>
                ))}
                <th style={{ textAlign: "right" }}>Já Perdi</th>
                <th style={{ textAlign: "right" }}>Posso Perder</th>
                <th style={{ textAlign: "right" }}>DF CCO %</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r) => {
                const below95 = r.aderenciaCcoRatio < 0.95;
                return (
                  <tr key={r.tipoQqp}>
                    <td
                      style={{
                        position: "sticky",
                        left: 0,
                        zIndex: 4,
                        background: "var(--bg-card)",
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                        borderRight: "1px solid var(--border-color)",
                      }}
                    >
                      {r.ordem}. {r.linhaNome}
                    </td>
                    <td
                      style={{
                        textAlign: "center",
                        fontFamily: "'JetBrains Mono','Consolas',monospace",
                      }}
                    >
                      {r.regimeDf}
                    </td>
                    {(data?.cycle.dates || []).map((dt) => {
                      const loss = r.perdasPorDiaMin[dt] || 0;
                      return (
                        <td
                          key={dt}
                          style={{
                            textAlign: "center",
                            fontFamily: "'JetBrains Mono','Consolas',monospace",
                            ...(loss > 0
                              ? {
                                  background: "rgba(244, 63, 94, 0.14)",
                                  color: "#e11d48",
                                  fontWeight: 800,
                                }
                              : { color: "var(--text-muted)", opacity: 0.45 }),
                          }}
                        >
                          {loss > 0 ? formatMinutesToHHMM(loss, false) : "·"}
                        </td>
                      );
                    })}
                    <td
                      style={{
                        textAlign: "right",
                        fontFamily: "'JetBrains Mono','Consolas',monospace",
                        fontWeight: 700,
                        color: r.jaPerdiCcoMin > 0 ? "#d97706" : "var(--text-muted)",
                        borderLeft: "1px solid var(--border-color)",
                      }}
                    >
                      {formatMinutesToHHMM(r.jaPerdiCcoMin)}
                    </td>
                    <td
                      style={{
                        textAlign: "right",
                        fontFamily: "'JetBrains Mono','Consolas',monospace",
                        color: "#7c3aed",
                      }}
                    >
                      {formatMinutesToHHMM(r.possoPerder5PctMin)}
                    </td>
                    <td
                      style={{
                        textAlign: "right",
                        fontFamily: "'JetBrains Mono','Consolas',monospace",
                        fontWeight: 800,
                        color: below95 ? "#e11d48" : "#16a34a",
                      }}
                    >
                      {formatPct(r.aderenciaCcoRatio)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
