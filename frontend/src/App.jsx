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

const MENU_IMAGES = {
  Biryani: "/images/menu-biryani.jpg",
  "Dal-Rice": "/images/menu-dal-rice.jpg",
  "Chapati-Curry": "/images/menu-chapati-curry.jpg",
  Special: "/images/menu-special.jpg",
};

const TABS = [
  { id: "Recommendation", label: "Forecast" },
  { id: "Staff sheet", label: "Staff Sheet" },
  { id: "Model vs baseline", label: "Model Performance" },
];

const MODEL_LABELS = {
  naive_last_week: "Naive last week",
  moving_avg_7: "7-day moving avg",
  lightgbm: "LightGBM",
};

const SCENARIOS = [
  {
    name: "Regular weekday",
    patch: { is_holiday: 0, is_exam_week: 0, is_event: 0, menu_type: "Biryani", temp_c: 26, rain_mm: 0 },
  },
  {
    name: "Campus event",
    patch: { is_holiday: 0, is_exam_week: 0, is_event: 1, menu_type: "Special", temp_c: 27, rain_mm: 0 },
  },
  {
    name: "Exam week",
    patch: { is_holiday: 0, is_exam_week: 1, is_event: 0, menu_type: "Dal-Rice", temp_c: 25, rain_mm: 0 },
  },
  {
    name: "Rainy day",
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

function RasoiLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 13.5C4 17.5 7.6 20 12 20C16.4 20 20 17.5 20 13.5H4Z"
        stroke="#ffffff"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M5 10.5L9.2 7.5L13.2 9.8L19 5"
        stroke="#ffffff"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="19" cy="5" r="1.5" fill="#ffffff" />
    </svg>
  );
}

function SwitchItem({ label, checked, onChange }) {
  return (
    <div
      role="switch"
      aria-checked={checked}
      tabIndex={0}
      className="switch-item"
      onClick={() => onChange(!checked)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onChange(!checked);
        }
      }}
    >
      <span className="switch-title">{label}</span>
      <div className={`switch-track ${checked ? "on" : ""}`}>
        <div className="switch-knob" />
      </div>
    </div>
  );
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      style={{
        backgroundColor: THEME.surface,
        border: `1px solid ${THEME.border}`,
        borderRadius: "8px",
        padding: "9px 12px",
        boxShadow: "0 4px 12px rgba(0, 0, 0, 0.08)",
        fontFamily: "var(--font-sans)",
        fontSize: "0.78rem",
        color: THEME.ink,
      }}
    >
      <div style={{ fontWeight: 600, marginBottom: 5, color: THEME.ink }}>{label}</div>
      {payload.map((entry) => {
        if (Array.isArray(entry.value)) {
          return (
            <div key={entry.name} style={{ color: THEME.inkSecondary, marginBottom: 2 }}>
              {entry.name}: {Math.round(entry.value[0])} – {Math.round(entry.value[1])}
            </div>
          );
        }
        return (
          <div key={entry.name} style={{ color: entry.color || THEME.ink, marginBottom: 2, fontWeight: 500 }}>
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

  const forecastPctInRange = recommendation
    ? Math.min(
        90,
        Math.max(
          10,
          ((recommendation.forecast - recommendation.low) /
            Math.max(recommendation.high - recommendation.low, 1)) *
            100
        )
      )
    : 50;

  return (
    <div className="page-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <RasoiLogo />
            </div>
            <div>
              <div className="brand-name">Rasoi Forecast</div>
              <div className="brand-sub">Canteen Food Waste Forecasting</div>
            </div>
          </div>

          <nav className="nav-tabs" role="tablist" aria-label="Primary sections">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`nav-tab ${activeTab === tab.id ? "active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div>
            <span className={`status-badge ${mode === "real" ? "live" : "demo"}`}>
              <span className="status-dot" />
              {mode === "real"
                ? `Live · LightGBM ${metaInfo?.lightgbm_version || "4.6.0"}`
                : "Demo mode (stub)"}
            </span>
          </div>
        </div>
      </header>

      <main className="workspace">
        {mode === "stub" && (
          <div className="demo-notice" role="status">
            <span>DEMO MODE: using placeholder numbers because LightGBM/pandas are not loaded in this Python environment.</span>
          </div>
        )}

        <section className="hero-banner">
          <div>
            <div className="hero-eyebrow">Daily Kitchen Planning · PS 05</div>
            <h1 className="hero-title">Next-Day Meal Demand &amp; Prep Planner</h1>
            <p className="hero-subtitle">
              Forecast tomorrow&apos;s canteen demand with an 80% range and get a prep target that
              balances leftover waste against meal shortages.
            </p>
            <div className="hero-meta-row">
              <div className="hero-meta-item">
                <span className="hero-meta-label">Service date</span>
                <span className="hero-meta-value">{context.date}</span>
              </div>
              <div className="hero-meta-item">
                <span className="hero-meta-label">Planned menu</span>
                <span className="hero-meta-value">{context.menu_type}</span>
              </div>
              <div className="hero-meta-item">
                <span className="hero-meta-label">History up to</span>
                <span className="hero-meta-value">{metaInfo?.last_history_date || "—"}</span>
              </div>
            </div>
          </div>

          <div className="hero-media">
            <img
              src="/images/hero-kitchen.jpg"
              alt="Campus canteen serving counter"
            />
          </div>
        </section>

        {error && <div className="error-callout">{error}</div>}

        {activeTab === "Recommendation" && (
          <div className="command-grid">
            <aside className="card controls-panel">
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h2 className="card-title">Tomorrow&apos;s Service</h2>
                <span className="card-caption">Inputs</span>
              </div>

              <div className="field-group">
                <div className="field-label">
                  <span>Presets</span>
                </div>
                <div className="preset-row">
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

              <label className="field-group">
                <span className="field-label">Date</span>
                <input
                  type="date"
                  className="text-input"
                  value={context.date}
                  onChange={(e) => updateField("date", e.target.value)}
                />
              </label>

              <div className="field-group">
                <span className="field-label">Menu type</span>
                <div className="menu-grid">
                  {menuTypes.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={`menu-option ${context.menu_type === item ? "active" : ""}`}
                      onClick={() => updateField("menu_type", item)}
                    >
                      <img
                        src={MENU_IMAGES[item] || "/images/menu-biryani.jpg"}
                        alt={item}
                      />
                      <span className="menu-option-name">{item}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="switch-list">
                <SwitchItem
                  label="Public holiday"
                  checked={context.is_holiday === 1}
                  onChange={(val) => updateField("is_holiday", val ? 1 : 0)}
                />
                <SwitchItem
                  label="Exam week"
                  checked={context.is_exam_week === 1}
                  onChange={(val) => updateField("is_exam_week", val ? 1 : 0)}
                />
                <SwitchItem
                  label="Campus event"
                  checked={context.is_event === 1}
                  onChange={(val) => updateField("is_event", val ? 1 : 0)}
                />
              </div>

              <label className="field-group">
                <div className="field-label">
                  <span>Temperature</span>
                  <span className="field-value">{Number(context.temp_c).toFixed(1)} °C</span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="44"
                  step="0.5"
                  className="range-input"
                  value={context.temp_c}
                  onChange={(e) => updateField("temp_c", Number(e.target.value))}
                />
              </label>

              <label className="field-group">
                <div className="field-label">
                  <span>Rainfall</span>
                  <span className="field-value">{Number(context.rain_mm).toFixed(1)} mm</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="60"
                  step="0.5"
                  className="range-input"
                  value={context.rain_mm}
                  onChange={(e) => updateField("rain_mm", Math.max(0, Number(e.target.value)))}
                />
              </label>

              <button
                type="button"
                className="primary-btn"
                onClick={() => setContext((prev) => ({ ...prev }))}
              >
                {loading ? "Updating..." : "Update forecast"}
              </button>
            </aside>

            <section className="stack">
              {recommendation ? (
                <>
                  <div className="kpi-grid">
                    <div className="kpi-card">
                      <div className="kpi-header">
                        <span className="kpi-label">Expected demand</span>
                        <span className="kpi-pill">80% range</span>
                      </div>
                      <div className="kpi-number">
                        {fmtInt(recommendation.forecast)}
                        <span className="unit">meals</span>
                      </div>
                      <div className="ci-track">
                        <div
                          className="ci-fill"
                          style={{
                            left: "10%",
                            width: `${Math.max(20, Math.min(80, forecastPctInRange))}%`,
                          }}
                        />
                      </div>
                      <div className="ci-labels">
                        <span>Low: {fmtInt(recommendation.low)}</span>
                        <span>High: {fmtInt(recommendation.high)}</span>
                      </div>
                    </div>

                    <div className="kpi-card">
                      <div className="kpi-header">
                        <span className="kpi-label">Recommended prep</span>
                        <span className="kpi-pill green">Kitchen target</span>
                      </div>
                      <div className="kpi-number" style={{ color: THEME.forest }}>
                        {fmtInt(recommendation.prep_quantity)}
                        <span className="unit">meals</span>
                      </div>
                      <div className="kpi-meta">
                        Baseline forecast: {fmtInt(recommendation.baseline_forecast)} meals
                      </div>
                    </div>

                    <div className="kpi-card">
                      <div className="kpi-header">
                        <span className="kpi-label">Expected saving</span>
                        <span className="kpi-pill">vs. baseline</span>
                      </div>
                      <div
                        className="kpi-number"
                        style={{
                          color: recommendation.expected_saving >= 0 ? THEME.forest : THEME.crimson,
                        }}
                      >
                        {fmtCurrency(recommendation.expected_saving, true)}
                      </div>
                      <div className="kpi-meta">
                        Expected waste: {Number(recommendation.expected_waste).toFixed(1)} meals
                      </div>
                    </div>
                  </div>

                  <div className="summary-callout">
                    Prepare <strong>{fmtInt(recommendation.prep_quantity)} meals</strong> for{" "}
                    <strong>{context.menu_type}</strong> on {context.date}. Demand is likely to fall
                    between{" "}
                    <strong>
                      {fmtInt(recommendation.low)} and {fmtInt(recommendation.high)} meals
                    </strong>
                    , compared with the naive last-week estimate of{" "}
                    <strong>{fmtInt(recommendation.baseline_forecast)} meals</strong>.
                  </div>

                  {recommendation.warning && (
                    <div className="warning-callout" role="alert">
                      {recommendation.warning}
                    </div>
                  )}
                </>
              ) : (
                <div className="empty-notice">Loading forecast...</div>
              )}

              <div className="card">
                <div className="card-header">
                  <div>
                    <h2 className="card-title">Last 30 days: meals served vs. prepared</h2>
                    <span className="card-caption">Daily canteen history from data/canteen_daily.csv</span>
                  </div>
                </div>

                {Array.isArray(historyData) && historyData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <AreaChart data={historyData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="fillServed" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={THEME.forest} stopOpacity={0.16} />
                          <stop offset="95%" stopColor={THEME.forest} stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={THEME.border} vertical={false} />
                      <XAxis dataKey="date" stroke={THEME.inkMuted} tick={{ fontSize: 11 }} minTickGap={24} />
                      <YAxis stroke={THEME.inkMuted} tick={{ fontSize: 11 }} />
                      <Tooltip content={<ChartTooltip />} />
                      <Legend />
                      <Area
                        type="monotone"
                        dataKey="meals_prepared"
                        name="Meals prepared"
                        stroke={THEME.terracotta}
                        strokeWidth={1.8}
                        fill="none"
                      />
                      <Area
                        type="monotone"
                        dataKey="meals_served"
                        name="Meals served"
                        stroke={THEME.forest}
                        strokeWidth={2.2}
                        fill="url(#fillServed)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="empty-notice">Historical canteen data not generated yet</div>
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === "Staff sheet" && (
          <section className="stack">
            <div className="kitchen-photo-card">
              <img
                src="/images/canteen-prep.jpg"
                alt="Canteen kitchen preparation trays"
              />
              <div className="kitchen-photo-body">
                <span className="hero-eyebrow" style={{ marginBottom: 2 }}>Kitchen Prep Sheet</span>
                <h2 className="card-title" style={{ fontSize: "1.2rem" }}>
                  {context.menu_type} — {fmtInt(recommendation?.prep_quantity ?? 0)} meals ({totalStaffKg.toFixed(1)} kg total)
                </h2>
                <p style={{ margin: 0, fontSize: "0.86rem", color: THEME.inkSecondary, lineHeight: 1.5 }}>
                  {staffData?.assumptions_note ||
                    "Assumptions: editable, replace with your canteen's recipes"}
                </p>
              </div>
            </div>

            {staffData ? (
              <div className="staff-layout">
                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Ingredient quantities</h2>
                    <span className="card-caption">{context.date}</span>
                  </div>
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>Ingredient</th>
                        <th>Quantity</th>
                        <th>Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {staffData.items.map((item) => {
                        const pct = Math.max(8, (Number(item.kg) / maxIngredientKg) * 100);
                        return (
                          <tr key={item.ingredient}>
                            <td style={{ fontWeight: 500 }}>{item.ingredient}</td>
                            <td style={{ fontFamily: "var(--font-mono)", fontWeight: 600 }}>
                              {Number(item.kg).toFixed(2)} kg
                            </td>
                            <td>
                              <div className="share-track">
                                <div className="share-fill" style={{ width: `${pct}%` }} />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">WhatsApp summary</h2>
                    <button
                      type="button"
                      className={`secondary-btn ${copied ? "copied" : ""}`}
                      onClick={handleCopyWhatsApp}
                    >
                      {copied ? "Copied" : "Copy for WhatsApp"}
                    </button>
                  </div>
                  <pre className="slip-box">{staffData.plain_text}</pre>
                </div>
              </div>
            ) : (
              <div className="empty-notice">Waiting for recommendation quantity...</div>
            )}
          </section>
        )}

        {activeTab === "Model vs baseline" && (
          <section className="stack">
            {impactData === undefined ? (
              <div className="empty-notice">Loading impact results...</div>
            ) : impactData === null ? (
              <div className="empty-notice">Results not generated yet</div>
            ) : (
              <>
                <div className="kpi-grid">
                  <div className="kpi-card">
                    <div className="kpi-header">
                      <span className="kpi-label">Waste reduction</span>
                      <span className="kpi-pill green">90-day test</span>
                    </div>
                    <div className="kpi-number" style={{ color: THEME.forest }}>
                      {Number(impactData.waste_reduction_pct).toFixed(1)}%
                    </div>
                    <div className="kpi-meta">
                      {fmtInt(impactData.current_rule.wasted_meals)} →{" "}
                      {fmtInt(impactData.recommended.wasted_meals)} wasted meals
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-header">
                      <span className="kpi-label">Daily cost saving</span>
                      <span className="kpi-pill">Average</span>
                    </div>
                    <div className="kpi-number">
                      {fmtCurrency(impactData.cost_saving_per_day)}
                    </div>
                    <div className="kpi-meta">
                      Short meals: {fmtInt(impactData.current_rule.short_meals)} →{" "}
                      {fmtInt(impactData.recommended.short_meals)}
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-header">
                      <span className="kpi-label">Total test saving</span>
                      <span className="kpi-pill">90 days</span>
                    </div>
                    <div className="kpi-number">
                      {fmtCurrency(impactData.cost_saving_total)}
                    </div>
                    <div className="kpi-meta">
                      Assumptions: Rs {impactData.assumptions.waste_cost_per_meal}/waste · Rs{" "}
                      {impactData.assumptions.shortage_cost_per_meal}/short
                    </div>
                  </div>
                </div>

                <div className="compare-grid">
                  <div className="compare-card">
                    <div className="kpi-label" style={{ marginBottom: 4 }}>Current canteen rule</div>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: "1.25rem", fontWeight: 700, color: THEME.terracotta }}>
                      {fmtCurrency(impactData.current_rule.total_cost)}
                    </div>
                    <div className="kpi-meta" style={{ marginTop: 4 }}>
                      {fmtInt(impactData.current_rule.wasted_meals)} wasted ·{" "}
                      {fmtInt(impactData.current_rule.short_meals)} short
                    </div>
                  </div>

                  <div className="compare-card recommended">
                    <div className="kpi-label" style={{ marginBottom: 4, color: THEME.forest }}>
                      Recommended policy
                    </div>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: "1.25rem", fontWeight: 700, color: THEME.forest }}>
                      {fmtCurrency(impactData.recommended.total_cost)}
                    </div>
                    <div className="kpi-meta" style={{ marginTop: 4 }}>
                      {fmtInt(impactData.recommended.wasted_meals)} wasted ·{" "}
                      {fmtInt(impactData.recommended.short_meals)} short
                    </div>
                  </div>
                </div>
              </>
            )}

            {metricsData === undefined ? (
              <div className="empty-notice">Loading model metrics...</div>
            ) : metricsData === null ? (
              <div className="empty-notice">Results not generated yet</div>
            ) : (
              <div className="two-col">
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h2 className="card-title">Model vs. baseline accuracy</h2>
                      <span className="card-caption">
                        {metricsData.test_period.start} to {metricsData.test_period.end} ({metricsData.test_period.days} days)
                      </span>
                    </div>
                    <span className="kpi-pill green">
                      80% cov: {Number(metricsData.interval_coverage_80).toFixed(1)}%
                    </span>
                  </div>

                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>Method</th>
                        <th>MAE (meals)</th>
                        <th>MAPE (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {metricsRows.map((row) => (
                        <tr key={row.key} className={row.key === "lightgbm" ? "best-row" : ""}>
                          <td>{row.name}</td>
                          <td style={{ fontFamily: "var(--font-mono)" }}>{row.mae.toFixed(2)}</td>
                          <td style={{ fontFamily: "var(--font-mono)" }}>{row.mape.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">MAE comparison</h2>
                    <span className="card-caption">Lower is better</span>
                  </div>
                  <ResponsiveContainer width="100%" height={225}>
                    <BarChart data={metricsRows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={THEME.border} vertical={false} />
                      <XAxis dataKey="name" stroke={THEME.inkMuted} tick={{ fontSize: 12 }} />
                      <YAxis stroke={THEME.inkMuted} tick={{ fontSize: 12 }} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="mae" name="MAE (meals)" radius={[6, 6, 0, 0]}>
                        {metricsRows.map((entry) => (
                          <Cell
                            key={entry.key}
                            fill={entry.key === "lightgbm" ? THEME.forest : THEME.stoneBar}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div className="card">
              <div className="card-header" style={{ flexWrap: "wrap" }}>
                <div>
                  <h2 className="card-title">Forecast vs. actual (test period)</h2>
                  <span className="card-caption">
                    Daily meals served compared against LightGBM and the naive baseline
                  </span>
                </div>
                <div className="series-pills">
                  {[
                    ["band", "80% band"],
                    ["actual", "Actual"],
                    ["lightgbm", "LightGBM"],
                    ["naive_last_week", "Naive"],
                    ["prep_recommended", "Prep qty"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`series-pill ${seriesVisible[key] ? "active" : ""}`}
                      onClick={() => toggleSeries(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {testPredictions === undefined ? (
                <div className="empty-notice">Loading test predictions...</div>
              ) : testPredictions === null ? (
                <div className="empty-notice">Results not generated yet</div>
              ) : (
                <ResponsiveContainer width="100%" height={340}>
                  <ComposedChart
                    data={predictionSeries}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid stroke={THEME.border} vertical={false} />
                    <XAxis dataKey="date" stroke={THEME.inkMuted} tick={{ fontSize: 11 }} minTickGap={26} />
                    <YAxis stroke={THEME.inkMuted} tick={{ fontSize: 11 }} />
                    <Tooltip content={<ChartTooltip />} />
                    <Legend />
                    {seriesVisible.band && (
                      <Area
                        type="monotone"
                        dataKey="band"
                        name="80% range"
                        fill={THEME.forest}
                        fillOpacity={0.1}
                        stroke="none"
                      />
                    )}
                    {seriesVisible.actual && (
                      <Line
                        type="monotone"
                        dataKey="actual"
                        name="Actual served"
                        stroke={THEME.ink}
                        strokeWidth={2}
                        dot={false}
                      />
                    )}
                    {seriesVisible.lightgbm && (
                      <Line
                        type="monotone"
                        dataKey="lightgbm"
                        name="LightGBM forecast"
                        stroke={THEME.forest}
                        strokeWidth={2.2}
                        dot={false}
                      />
                    )}
                    {seriesVisible.naive_last_week && (
                      <Line
                        type="monotone"
                        dataKey="naive_last_week"
                        name="Naive last week"
                        stroke={THEME.terracotta}
                        strokeWidth={1.6}
                        strokeDasharray="4 4"
                        dot={false}
                      />
                    )}
                    {seriesVisible.prep_recommended && (
                      <Line
                        type="monotone"
                        dataKey="prep_recommended"
                        name="Recommended prep"
                        stroke={THEME.inkMuted}
                        strokeWidth={1.8}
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
