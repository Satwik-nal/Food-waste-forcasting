import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  fetchHealth,
  fetchHistory,
  fetchImpact,
  fetchMeta,
  fetchMetrics,
  fetchRecommend,
  fetchStaffSheet,
  fetchTestPredictions,
} from "./api.js";
import { THEME } from "./theme.js";

const DEFAULT_MENU_TYPES = ["Biryani", "Dal-Rice", "Chapati-Curry", "Special"];
const TABS = [
  { id: "Recommendation", label: "Command Deck" },
  { id: "Staff sheet", label: "Kitchen Logistics" },
  { id: "Model vs baseline", label: "Telemetry & Impact" },
];

const MODEL_LABELS = {
  naive_last_week: "Naive Last Week",
  moving_avg_7: "7-Day Moving Avg",
  lightgbm: "LightGBM",
};

const SCENARIOS = [
  {
    name: "Standard Weekday",
    patch: { is_holiday: 0, is_exam_week: 0, is_event: 0, menu_type: "Biryani", temp_c: 26, rain_mm: 0 },
  },
  {
    name: "Campus Event",
    patch: { is_holiday: 0, is_exam_week: 0, is_event: 1, menu_type: "Special", temp_c: 27, rain_mm: 0 },
  },
  {
    name: "Exam Week",
    patch: { is_holiday: 0, is_exam_week: 1, is_event: 0, menu_type: "Dal-Rice", temp_c: 25, rain_mm: 0 },
  },
  {
    name: "Heavy Monsoon",
    patch: { is_holiday: 0, is_exam_week: 0, is_event: 0, menu_type: "Chapati-Curry", temp_c: 21, rain_mm: 28 },
  },
];

function addOneDay(isoDate) {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return "2026-10-12";
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1));
  return dt.toISOString().slice(0, 10);
}

function fmtInt(value) {
  return Math.round(Number(value || 0)).toLocaleString("en-IN");
}

function fmtCurrency(value, signed = false) {
  const rounded = Math.round(Number(value || 0));
  const absFormatted = Math.abs(rounded).toLocaleString("en-IN");
  if (signed && rounded > 0) return `+Rs ${absFormatted}`;
  if (rounded < 0) return `-Rs ${absFormatted}`;
  return `Rs ${absFormatted}`;
}

function OrbitalLogo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke={THEME.cyan} strokeWidth="1.5" strokeDasharray="3 3" />
      <ellipse
        cx="12"
        cy="12"
        rx="10"
        ry="4.2"
        transform="rotate(-28 12 12)"
        stroke={THEME.indigo}
        strokeWidth="1.5"
      />
      <circle cx="12" cy="12" r="2.6" fill={THEME.cyan} />
      <circle cx="18.2" cy="8.5" r="1.4" fill={THEME.gold} />
    </svg>
  );
}

function SwitchRow({ label, hint, checked, onChange }) {
  return (
    <div
      role="switch"
      aria-checked={checked}
      tabIndex={0}
      className="toggle-row"
      onClick={() => onChange(!checked)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onChange(!checked);
        }
      }}
    >
      <div className="toggle-text">
        <span className="toggle-name">{label}</span>
        <span className="toggle-hint">{hint}</span>
      </div>
      <div className={`switch-track ${checked ? "on" : ""}`}>
        <div className="switch-thumb" />
      </div>
    </div>
  );
}

function GlassTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      style={{
        backgroundColor: "rgba(4, 6, 13, 0.94)",
        border: "1px solid rgba(34, 211, 238, 0.35)",
        borderRadius: "12px",
        padding: "10px 14px",
        boxShadow: "0 12px 30px rgba(0, 0, 0, 0.6)",
        fontFamily: "var(--font-mono)",
        fontSize: "0.78rem",
        color: THEME.textPrimary,
      }}
    >
      <div style={{ color: THEME.cyan, marginBottom: 6, fontWeight: 700 }}>{label}</div>
      {payload.map((entry) => {
        if (Array.isArray(entry.value)) {
          return (
            <div key={entry.name} style={{ color: THEME.textSecondary, marginBottom: 2 }}>
              {entry.name}: {Math.round(entry.value[0])} – {Math.round(entry.value[1])}
            </div>
          );
        }
        return (
          <div key={entry.name} style={{ color: entry.color || THEME.textPrimary, marginBottom: 2 }}>
            {entry.name}: {typeof entry.value === "number" ? entry.value.toLocaleString("en-IN") : entry.value}
          </div>
        );
      })}
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState("Recommendation");
  const [mode, setMode] = useState("stub");
  const [metaInfo, setMetaInfo] = useState(null);
  const [menuTypes, setMenuTypes] = useState(DEFAULT_MENU_TYPES);

  const [context, setContext] = useState({
    date: "2026-10-12",
    is_holiday: 0,
    is_exam_week: 0,
    is_event: 0,
    menu_type: DEFAULT_MENU_TYPES[0],
    temp_c: 24,
    rain_mm: 0,
  });

  const [recommendation, setRecommendation] = useState(null);
  const [staffData, setStaffData] = useState(null);
  const [copied, setCopied] = useState(false);

  const [metricsData, setMetricsData] = useState(undefined);
  const [impactData, setImpactData] = useState(undefined);
  const [testPredictions, setTestPredictions] = useState(undefined);
  const [historyData, setHistoryData] = useState(undefined);

  const [seriesVisible, setSeriesVisible] = useState({
    band: true,
    actual: true,
    lightgbm: true,
    naive_last_week: true,
    prep_recommended: false,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      try {
        const [health, meta, metrics, impact, predictions, history] = await Promise.all([
          fetchHealth(),
          fetchMeta(),
          fetchMetrics(),
          fetchImpact(),
          fetchTestPredictions(),
          fetchHistory(30),
        ]);
        if (cancelled) return;
        if (health?.mode) setMode(health.mode);
        if (meta) {
          setMetaInfo(meta);
          if (Array.isArray(meta.menu_types) && meta.menu_types.length > 0) {
            setMenuTypes(meta.menu_types);
          }
          if (meta.last_history_date) {
            setContext((prev) => ({
              ...prev,
              date: addOneDay(meta.last_history_date),
            }));
          }
        }
        setMetricsData(metrics);
        setImpactData(impact);
        setTestPredictions(predictions);
        setHistoryData(history);
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    }
    loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadRecommendation() {
      setLoading(true);
      setError(null);
      try {
        const result = await fetchRecommend({
          ...context,
          temp_c: Number(context.temp_c),
          rain_mm: Math.max(0, Number(context.rain_mm)),
        });
        if (cancelled) return;
        setRecommendation(result);

        const sheet = await fetchStaffSheet(result.prep_quantity, context.menu_type);
        if (!cancelled) {
          setStaffData(sheet);
          setCopied(false);
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadRecommendation();
    return () => {
      cancelled = true;
    };
  }, [context]);

  function updateField(field, value) {
    setContext((prev) => ({ ...prev, [field]: value }));
  }

  function applyScenario(patch) {
    setContext((prev) => ({ ...prev, ...patch }));
  }

  async function handleCopyWhatsApp() {
    if (!staffData?.plain_text) return;
    try {
      await navigator.clipboard.writeText(staffData.plain_text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function toggleSeries(key) {
    setSeriesVisible((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const metricsRows = metricsData?.models
    ? Object.entries(metricsData.models).map(([key, vals]) => ({
        key,
        name: MODEL_LABELS[key] || key,
        mae: Number(vals.mae),
        mape: Number(vals.mape),
      }))
    : [];

  const predictionSeries = Array.isArray(testPredictions)
    ? testPredictions.map((row) => ({
        ...row,
        band: [row.low, row.high],
      }))
    : [];

  const totalStaffKg = staffData?.items
    ? staffData.items.reduce((acc, item) => acc + Number(item.kg || 0), 0)
    : 0;
  const maxIngredientKg = staffData?.items
    ? Math.max(...staffData.items.map((item) => Number(item.kg || 0)), 1)
    : 1;

  // Position of forecast inside [low, high] for the range gauge
  const forecastPctInRange = recommendation
    ? Math.min(
        92,
        Math.max(
          8,
          ((recommendation.forecast - recommendation.low) /
            Math.max(recommendation.high - recommendation.low, 1)) *
            100
        )
      )
    : 50;

  return (
    <div className="cosmos-shell">
      <div className="cosmos-grid" aria-hidden="true" />
      <div className="cosmos-orbit" aria-hidden="true" />

      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <OrbitalLogo />
            </div>
            <div>
              <div className="brand-kicker">NEURAL NEXUS · PS 05</div>
              <div className="brand-title">Orbital Provisioning Engine</div>
            </div>
          </div>

          <nav className="nav-pills" role="tablist" aria-label="Workspace sections">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`nav-pill ${activeTab === tab.id ? "active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="status-cluster">
            <div className={`telemetry-pill ${mode === "real" ? "live" : "demo"}`}>
              <span className="pulse-dot" />
              {mode === "real"
                ? `LIVE ENGINE · LGBM ${metaInfo?.lightgbm_version || "4.6.0"}`
                : "STUB DEMO ENGINE"}
            </div>
          </div>
        </div>
      </header>

      <main className="workspace">
        {mode === "stub" && (
          <div className="demo-alert" role="status">
            <span>DEMO MODE: using placeholder numbers (ML runtime artifacts unavailable in this environment)</span>
            <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.78rem" }}>MODE: STUB</span>
          </div>
        )}

        <section className="hero-header">
          <div>
            <div className="hero-eyebrow">
              <span>INTERCONTINENTAL DEMAND TELEMETRY</span>
              <span>//</span>
              <span>NEWSVENDOR OPTIMIZATION</span>
            </div>
            <h1 className="hero-title">Precision Kitchen Provisioning</h1>
            <p className="hero-subtitle">
              Real-time LightGBM demand forecasting paired with asymmetric cost optimization to minimize
              overproduction waste while protecting student meal availability.
            </p>
          </div>

          <div className="hero-meta-badges">
            <div className="meta-chip">
              <span className="meta-chip-label">History Horizon</span>
              <span className="meta-chip-value">
                {metaInfo?.last_history_date || "—"}
              </span>
            </div>
            <div className="meta-chip">
              <span className="meta-chip-label">Target Date</span>
              <span className="meta-chip-value">{context.date}</span>
            </div>
            <div className="meta-chip">
              <span className="meta-chip-label">Active Menu</span>
              <span className="meta-chip-value">{context.menu_type}</span>
            </div>
          </div>
        </section>

        {error && <div className="error-banner">{error}</div>}

        {activeTab === "Recommendation" && (
          <div className="command-grid">
            <aside className="glass-card control-dock">
              <div className="panel-header" style={{ marginBottom: 4 }}>
                <h2 className="panel-title">Simulation Parameters</h2>
                <span className="panel-tag">Context Input</span>
              </div>

              <div className="input-group">
                <div className="input-label-row">
                  <span>Quick Scenarios</span>
                  <span className="mono-readout">1-Click</span>
                </div>
                <div className="preset-strip">
                  {SCENARIOS.map((sc) => (
                    <button
                      key={sc.name}
                      type="button"
                      className="preset-btn"
                      onClick={() => applyScenario(sc.patch)}
                    >
                      {sc.name}
                    </button>
                  ))}
                </div>
              </div>

              <label className="input-group">
                <div className="input-label-row">
                  <span>Target Service Date</span>
                  <span className="mono-readout">YYYY-MM-DD</span>
                </div>
                <input
                  type="date"
                  className="cyber-input"
                  value={context.date}
                  onChange={(e) => updateField("date", e.target.value)}
                />
              </label>

              <div className="input-group">
                <div className="input-label-row">
                  <span>Menu Configuration</span>
                  <span className="mono-readout">{context.menu_type}</span>
                </div>
                <div className="menu-grid">
                  {menuTypes.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={`menu-chip ${context.menu_type === item ? "active" : ""}`}
                      onClick={() => updateField("menu_type", item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              <div className="toggles-stack">
                <SwitchRow
                  label="Public Holiday"
                  hint="Campus closed / reduced footfall"
                  checked={context.is_holiday === 1}
                  onChange={(val) => updateField("is_holiday", val ? 1 : 0)}
                />
                <SwitchRow
                  label="Exam Week"
                  hint="Modified study schedule & dining shifts"
                  checked={context.is_exam_week === 1}
                  onChange={(val) => updateField("is_exam_week", val ? 1 : 0)}
                />
                <SwitchRow
                  label="Campus Event"
                  hint="Festivals, conferences, or symposium spike"
                  checked={context.is_event === 1}
                  onChange={(val) => updateField("is_event", val ? 1 : 0)}
                />
              </div>

              <label className="input-group">
                <div className="input-label-row">
                  <span>Ambient Temperature</span>
                  <span className="mono-readout">{Number(context.temp_c).toFixed(1)} °C</span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="44"
                  step="0.5"
                  className="cyber-slider"
                  value={context.temp_c}
                  onChange={(e) => updateField("temp_c", Number(e.target.value))}
                />
              </label>

              <label className="input-group">
                <div className="input-label-row">
                  <span>Expected Rainfall</span>
                  <span className="mono-readout">{Number(context.rain_mm).toFixed(1)} mm</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="60"
                  step="0.5"
                  className="cyber-slider"
                  value={context.rain_mm}
                  onChange={(e) => updateField("rain_mm", Math.max(0, Number(e.target.value)))}
                />
              </label>

              <button
                type="button"
                className="cta-btn"
                onClick={() => setContext((prev) => ({ ...prev }))}
              >
                {loading ? "Synthesizing Trajectory..." : "Recalculate Provisioning"}
              </button>
            </aside>

            <section className="deck-stack">
              {recommendation ? (
                <>
                  <div className="kpi-grid">
                    <div className="kpi-card accent-cyan">
                      <div className="kpi-top">
                        <span className="kpi-label">Demand Forecast</span>
                        <span className="kpi-badge">80% CI</span>
                      </div>
                      <div className="kpi-value">
                        {fmtInt(recommendation.forecast)}
                        <span className="unit">meals</span>
                      </div>
                      <div className="range-gauge">
                        <div className="range-track">
                          <div
                            className="range-fill"
                            style={{
                              left: "8%",
                              width: `${Math.max(18, Math.min(84, forecastPctInRange))}%`,
                            }}
                          />
                        </div>
                        <div className="range-labels">
                          <span>P10: {fmtInt(recommendation.low)}</span>
                          <span>P90: {fmtInt(recommendation.high)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="kpi-card accent-amber">
                      <div className="kpi-top">
                        <span className="kpi-label">Recommended Prep</span>
                        <span className="kpi-badge">ACTIONABLE</span>
                      </div>
                      <div className="kpi-value" style={{ color: THEME.gold }}>
                        {fmtInt(recommendation.prep_quantity)}
                        <span className="unit">meals</span>
                      </div>
                      <div className="kpi-sub">
                        Naive baseline: <strong style={{ color: THEME.textPrimary }}>{fmtInt(recommendation.baseline_forecast)}</strong> meals
                      </div>
                    </div>

                    <div className="kpi-card accent-emerald">
                      <div className="kpi-top">
                        <span className="kpi-label">Expected Saving</span>
                        <span className="kpi-badge">VS BASELINE</span>
                      </div>
                      <div
                        className="kpi-value"
                        style={{
                          color: recommendation.expected_saving >= 0 ? THEME.emerald : THEME.coral,
                        }}
                      >
                        {fmtCurrency(recommendation.expected_saving, true)}
                      </div>
                      <div className="kpi-sub">
                        Expected waste:{" "}
                        <strong style={{ color: THEME.textPrimary }}>
                          {Number(recommendation.expected_waste).toFixed(1)}
                        </strong>{" "}
                        meals
                      </div>
                    </div>
                  </div>

                  <div className="synthesis-card">
                    <div>
                      <strong style={{ color: THEME.cyan }}>Kitchen Brief:</strong> Prepare{" "}
                      <strong>{fmtInt(recommendation.prep_quantity)} meals</strong> for{" "}
                      <strong>{context.menu_type}</strong> on{" "}
                      <span style={{ fontFamily: "var(--font-mono)" }}>{context.date}</span>. The
                      80% demand window spans{" "}
                      <strong>
                        {fmtInt(recommendation.low)}–{fmtInt(recommendation.high)}
                      </strong>{" "}
                      meals against a naive last-week baseline of{" "}
                      <strong>{fmtInt(recommendation.baseline_forecast)}</strong> meals.
                    </div>
                  </div>

                  {recommendation.warning && (
                    <div className="warning-banner" role="alert">
                      <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>ALERT //</span>
                      <span>{recommendation.warning}</span>
                    </div>
                  )}
                </>
              ) : (
                <div className="empty-state">Initializing forecasting telemetry...</div>
              )}

              <div className="glass-card">
                <div className="panel-header">
                  <div>
                    <h2 className="panel-title">Recent 30-Day Canteen Pulse</h2>
                    <span style={{ fontSize: "0.82rem", color: THEME.textSecondary }}>
                      Actual meals served vs. legacy kitchen preparation counts
                    </span>
                  </div>
                  <span className="panel-tag">History Stream</span>
                </div>

                {Array.isArray(historyData) && historyData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={270}>
                    <AreaChart data={historyData} margin={{ top: 10, right: 14, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gradServed" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={THEME.cyan} stopOpacity={0.38} />
                          <stop offset="95%" stopColor={THEME.cyan} stopOpacity={0.0} />
                        </linearGradient>
                        <linearGradient id="gradPrepared" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={THEME.amber} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={THEME.amber} stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(148,163,184,0.1)" strokeDasharray="3 3" />
                      <XAxis dataKey="date" stroke={THEME.textMuted} tick={{ fontSize: 11 }} minTickGap={22} />
                      <YAxis stroke={THEME.textMuted} tick={{ fontSize: 11 }} />
                      <Tooltip content={<GlassTooltip />} />
                      <Legend />
                      <Area
                        type="monotone"
                        dataKey="meals_prepared"
                        name="Meals Prepared (Legacy)"
                        stroke={THEME.amber}
                        strokeWidth={2}
                        fill="url(#gradPrepared)"
                      />
                      <Area
                        type="monotone"
                        dataKey="meals_served"
                        name="Meals Served (Actual)"
                        stroke={THEME.cyan}
                        strokeWidth={2.5}
                        fill="url(#gradServed)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="empty-state">Historical canteen data not generated yet</div>
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === "Staff sheet" && (
          <section className="deck-stack">
            <div className="kpi-grid">
              <div className="kpi-card accent-amber">
                <div className="kpi-top">
                  <span className="kpi-label">Target Meals</span>
                  <span className="kpi-badge">{context.menu_type}</span>
                </div>
                <div className="kpi-value" style={{ color: THEME.gold }}>
                  {fmtInt(recommendation?.prep_quantity ?? 0)}
                  <span className="unit">plates</span>
                </div>
                <div className="kpi-sub">Scheduled service date: {context.date}</div>
              </div>

              <div className="kpi-card accent-cyan">
                <div className="kpi-top">
                  <span className="kpi-label">Total Raw Mass</span>
                  <span className="kpi-badge">SCALED</span>
                </div>
                <div className="kpi-value">
                  {totalStaffKg.toFixed(1)}
                  <span className="unit">kg</span>
                </div>
                <div className="kpi-sub">Across {staffData?.items?.length || 0} base ingredients</div>
              </div>

              <div className="kpi-card accent-emerald">
                <div className="kpi-top">
                  <span className="kpi-label">Recipe Calibration</span>
                  <span className="kpi-badge">EDITABLE</span>
                </div>
                <div className="kpi-value" style={{ fontSize: "1.15rem", lineHeight: 1.35, color: THEME.textPrimary }}>
                  {staffData?.assumptions_note ||
                    "Assumptions: editable, replace with your canteen's recipes"}
                </div>
              </div>
            </div>

            {staffData ? (
              <div className="logistics-grid">
                <div className="glass-card">
                  <div className="panel-header">
                    <h2 className="panel-title">Kitchen Raw Ingredient Allocation</h2>
                    <span className="panel-tag">Cook View</span>
                  </div>
                  <table className="nexus-table">
                    <thead>
                      <tr>
                        <th>Ingredient</th>
                        <th>Weight (kg)</th>
                        <th>Relative Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {staffData.items.map((item) => {
                        const pct = Math.max(8, (Number(item.kg) / maxIngredientKg) * 100);
                        return (
                          <tr key={item.ingredient}>
                            <td style={{ fontWeight: 600 }}>{item.ingredient}</td>
                            <td style={{ fontFamily: "var(--font-mono)", color: THEME.gold, fontWeight: 700 }}>
                              {Number(item.kg).toFixed(2)} kg
                            </td>
                            <td>
                              <div className="mass-bar-wrap">
                                <div className="mass-bar-fill" style={{ width: `${pct}%` }} />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="glass-card">
                  <div className="panel-header">
                    <h2 className="panel-title">WhatsApp Dispatch</h2>
                    <button
                      type="button"
                      className={`copy-btn ${copied ? "copied" : ""}`}
                      onClick={handleCopyWhatsApp}
                    >
                      {copied ? "COPIED TO CLIPBOARD" : "COPY FOR WHATSAPP"}
                    </button>
                  </div>
                  <div className="terminal-box">
                    <div className="terminal-bar">
                      <div className="terminal-dots">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: THEME.textMuted }}>
                        kitchen_brief.txt
                      </span>
                    </div>
                    <pre className="terminal-pre">{staffData.plain_text}</pre>
                  </div>
                </div>
              </div>
            ) : (
              <div className="empty-state">Waiting for recommendation quantity...</div>
            )}
          </section>
        )}

        {activeTab === "Model vs baseline" && (
          <section className="deck-stack">
            {impactData === undefined ? (
              <div className="empty-state">Loading impact telemetry...</div>
            ) : impactData === null ? (
              <div className="empty-state">Results not generated yet</div>
            ) : (
              <>
                <div className="kpi-grid">
                  <div className="kpi-card accent-emerald">
                    <div className="kpi-top">
                      <span className="kpi-label">Waste Reduction</span>
                      <span className="kpi-badge">90-DAY TEST</span>
                    </div>
                    <div className="kpi-value" style={{ color: THEME.emerald }}>
                      {Number(impactData.waste_reduction_pct).toFixed(1)}%
                    </div>
                    <div className="kpi-sub">
                      {fmtInt(impactData.current_rule.wasted_meals)} →{" "}
                      <strong style={{ color: THEME.textPrimary }}>
                        {fmtInt(impactData.recommended.wasted_meals)}
                      </strong>{" "}
                      wasted meals
                    </div>
                  </div>

                  <div className="kpi-card accent-cyan">
                    <div className="kpi-top">
                      <span className="kpi-label">Daily Cost Saving</span>
                      <span className="kpi-badge">PER DAY</span>
                    </div>
                    <div className="kpi-value" style={{ color: THEME.cyan }}>
                      {fmtCurrency(impactData.cost_saving_per_day)}
                    </div>
                    <div className="kpi-sub">
                      Short meals: {fmtInt(impactData.current_rule.short_meals)} →{" "}
                      <strong style={{ color: THEME.textPrimary }}>
                        {fmtInt(impactData.recommended.short_meals)}
                      </strong>
                    </div>
                  </div>

                  <div className="kpi-card accent-amber">
                    <div className="kpi-top">
                      <span className="kpi-label">Total Test Saving</span>
                      <span className="kpi-badge">CUMULATIVE</span>
                    </div>
                    <div className="kpi-value" style={{ color: THEME.gold }}>
                      {fmtCurrency(impactData.cost_saving_total)}
                    </div>
                    <div className="kpi-sub">
                      Assumptions: Rs {impactData.assumptions.waste_cost_per_meal}/waste · Rs{" "}
                      {impactData.assumptions.shortage_cost_per_meal}/short
                    </div>
                  </div>
                </div>

                <div className="compare-strip">
                  <div className="compare-box">
                    <div className="kpi-label" style={{ marginBottom: 6 }}>
                      Legacy Canteen Rule
                    </div>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: "1.25rem", fontWeight: 700, color: THEME.coral }}>
                      {fmtCurrency(impactData.current_rule.total_cost)}
                    </div>
                    <div className="kpi-sub" style={{ marginTop: 4 }}>
                      {fmtInt(impactData.current_rule.wasted_meals)} wasted ·{" "}
                      {fmtInt(impactData.current_rule.short_meals)} short
                    </div>
                  </div>

                  <div className="compare-box highlight">
                    <div className="kpi-label" style={{ marginBottom: 6 }}>
                      Neural Nexus Newsvendor Policy
                    </div>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: "1.25rem", fontWeight: 700, color: THEME.emerald }}>
                      {fmtCurrency(impactData.recommended.total_cost)}
                    </div>
                    <div className="kpi-sub" style={{ marginTop: 4 }}>
                      {fmtInt(impactData.recommended.wasted_meals)} wasted ·{" "}
                      {fmtInt(impactData.recommended.short_meals)} short
                    </div>
                  </div>
                </div>
              </>
            )}

            {metricsData === undefined ? (
              <div className="empty-state">Loading benchmark metrics...</div>
            ) : metricsData === null ? (
              <div className="empty-state">Results not generated yet</div>
            ) : (
              <div className="telemetry-two-col">
                <div className="glass-card">
                  <div className="panel-header">
                    <div>
                      <h2 className="panel-title">Benchmark Matrix</h2>
                      <span style={{ fontSize: "0.8rem", color: THEME.textSecondary }}>
                        {metricsData.test_period.start} → {metricsData.test_period.end} ({metricsData.test_period.days} days)
                      </span>
                    </div>
                    <span className="panel-tag">
                      80% Cov: {Number(metricsData.interval_coverage_80).toFixed(1)}%
                    </span>
                  </div>

                  <table className="nexus-table">
                    <thead>
                      <tr>
                        <th>Model</th>
                        <th>MAE (meals)</th>
                        <th>MAPE (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {metricsRows.map((row) => (
                        <tr key={row.key} className={row.key === "lightgbm" ? "highlight-row" : ""}>
                          <td>{row.name}</td>
                          <td style={{ fontFamily: "var(--font-mono)" }}>{row.mae.toFixed(2)}</td>
                          <td style={{ fontFamily: "var(--font-mono)" }}>{row.mape.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="glass-card">
                  <div className="panel-header">
                    <h2 className="panel-title">Error Reduction (MAE)</h2>
                    <span className="panel-tag">Lower is better</span>
                  </div>
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={metricsRows} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(148,163,184,0.1)" strokeDasharray="3 3" />
                      <XAxis dataKey="name" stroke={THEME.textMuted} tick={{ fontSize: 12 }} />
                      <YAxis stroke={THEME.textMuted} tick={{ fontSize: 12 }} />
                      <Tooltip content={<GlassTooltip />} />
                      <Bar dataKey="mae" name="MAE (meals)" radius={[10, 10, 0, 0]}>
                        {metricsRows.map((entry) => (
                          <Cell
                            key={entry.key}
                            fill={entry.key === "lightgbm" ? THEME.cyan : "rgba(148, 163, 184, 0.35)"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div className="glass-card">
              <div className="panel-header" style={{ flexWrap: "wrap" }}>
                <div>
                  <h2 className="panel-title">90-Day Backtest Trajectory</h2>
                  <span style={{ fontSize: "0.82rem", color: THEME.textSecondary }}>
                    Actual meals served vs. LightGBM prediction, 80% interval, and naive baseline
                  </span>
                </div>
                <div className="chart-controls">
                  {[
                    ["band", "80% Band"],
                    ["actual", "Actual"],
                    ["lightgbm", "LightGBM"],
                    ["naive_last_week", "Naive"],
                    ["prep_recommended", "Prep Qty"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`series-toggle ${seriesVisible[key] ? "active" : ""}`}
                      onClick={() => toggleSeries(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {testPredictions === undefined ? (
                <div className="empty-state">Loading backtest trajectory...</div>
              ) : testPredictions === null ? (
                <div className="empty-state">Results not generated yet</div>
              ) : (
                <ResponsiveContainer width="100%" height={360}>
                  <ComposedChart
                    data={predictionSeries}
                    margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid stroke="rgba(148,163,184,0.1)" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke={THEME.textMuted} tick={{ fontSize: 11 }} minTickGap={26} />
                    <YAxis stroke={THEME.textMuted} tick={{ fontSize: 11 }} />
                    <Tooltip content={<GlassTooltip />} />
                    <Legend />
                    {seriesVisible.band && (
                      <Area
                        type="monotone"
                        dataKey="band"
                        name="80% Confidence Band"
                        fill={THEME.indigo}
                        fillOpacity={0.18}
                        stroke="none"
                      />
                    )}
                    {seriesVisible.actual && (
                      <Line
                        type="monotone"
                        dataKey="actual"
                        name="Actual Served"
                        stroke={THEME.textPrimary}
                        strokeWidth={2.2}
                        dot={false}
                      />
                    )}
                    {seriesVisible.lightgbm && (
                      <Line
                        type="monotone"
                        dataKey="lightgbm"
                        name="LightGBM Forecast"
                        stroke={THEME.cyan}
                        strokeWidth={2.5}
                        dot={false}
                      />
                    )}
                    {seriesVisible.naive_last_week && (
                      <Line
                        type="monotone"
                        dataKey="naive_last_week"
                        name="Naive Last Week"
                        stroke={THEME.amber}
                        strokeWidth={1.6}
                        strokeDasharray="4 4"
                        dot={false}
                      />
                    )}
                    {seriesVisible.prep_recommended && (
                      <Line
                        type="monotone"
                        dataKey="prep_recommended"
                        name="Recommended Prep"
                        stroke={THEME.emerald}
                        strokeWidth={2}
                        dot={false}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
