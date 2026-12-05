import { useEffect, useState } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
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
  fetchImpact,
  fetchMeta,
  fetchMetrics,
  fetchRecommend,
  fetchStaffSheet,
  fetchTestPredictions,
} from "./api.js";
import { THEME } from "./theme.js";

const CREAM = THEME.cream;
const CREAM_SECONDARY = THEME.creamLight;
const HUNTER = THEME.hunterGreen;
const BURNT = THEME.burntOrange;
const PUMPKIN = THEME.pumpkinOrange;
const YELLOW = THEME.earthYellow;

const DEFAULT_MENU_TYPES = ["Biryani", "Dal-Rice", "Chapati-Curry", "Special"];
const TABS = ["Recommendation", "Staff sheet", "Model vs baseline"];

const MODEL_LABELS = {
  naive_last_week: "Naive last week",
  moving_avg_7: "7-day moving avg",
  lightgbm: "LightGBM",
};

function addOneDay(isoDate) {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return "2026-12-05";
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1));
  return dt.toISOString().slice(0, 10);
}

export default function App() {
  const [activeTab, setActiveTab] = useState("Recommendation");
  const [mode, setMode] = useState("stub");
  const [menuTypes, setMenuTypes] = useState(DEFAULT_MENU_TYPES);

  const [context, setContext] = useState({
    date: "2026-12-05",
    is_holiday: 0,
    is_exam_week: 0,
    is_event: 0,
    menu_type: DEFAULT_MENU_TYPES[0],
    temp_c: 26,
    rain_mm: 0,
  });

  const [recommendation, setRecommendation] = useState(null);
  const [staffData, setStaffData] = useState(null);
  const [copied, setCopied] = useState(false);

  const [metricsData, setMetricsData] = useState(undefined);
  const [impactData, setImpactData] = useState(undefined);
  const [testPredictions, setTestPredictions] = useState(undefined);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      try {
        const [health, meta, metrics, impact, predictions] = await Promise.all([
          fetchHealth(),
          fetchMeta(),
          fetchMetrics(),
          fetchImpact(),
          fetchTestPredictions(),
        ]);
        if (cancelled) return;
        if (health && health.mode) {
          setMode(health.mode);
        }
        if (meta && Array.isArray(meta.menu_types) && meta.menu_types.length > 0) {
          setMenuTypes(meta.menu_types);
        }
        if (meta && meta.last_history_date) {
          setContext((prev) => ({
            ...prev,
            date: addOneDay(meta.last_history_date),
          }));
        }
        setMetricsData(metrics);
        setImpactData(impact);
        setTestPredictions(predictions);
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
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
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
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

  async function handleCopyWhatsApp() {
    if (!staffData || !staffData.plain_text) return;
    try {
      await navigator.clipboard.writeText(staffData.plain_text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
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

  return (
    <div
      className="app-layout"
      style={{
        "--cream": CREAM,
        "--cream-secondary": CREAM_SECONDARY,
        "--hunter": HUNTER,
        "--burnt": BURNT,
        "--pumpkin": PUMPKIN,
        "--yellow": YELLOW,
      }}
    >
      <aside className="sidebar">
        <h2 className="sidebar-title">Next-Day Context</h2>

        <label className="field">
          Date
          <input
            type="date"
            value={context.date}
            onChange={(e) => updateField("date", e.target.value)}
          />
        </label>

        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={context.is_holiday === 1}
            onChange={(e) => updateField("is_holiday", e.target.checked ? 1 : 0)}
          />
          Holiday
        </label>

        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={context.is_exam_week === 1}
            onChange={(e) => updateField("is_exam_week", e.target.checked ? 1 : 0)}
          />
          Exam week
        </label>

        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={context.is_event === 1}
            onChange={(e) => updateField("is_event", e.target.checked ? 1 : 0)}
          />
          Campus event
        </label>

        <label className="field">
          Menu type
          <select
            value={context.menu_type}
            onChange={(e) => updateField("menu_type", e.target.value)}
          >
            {menuTypes.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          Temperature (°C)
          <input
            type="number"
            step="0.5"
            value={context.temp_c}
            onChange={(e) => updateField("temp_c", e.target.value)}
          />
        </label>

        <label className="field">
          Rainfall (mm)
          <input
            type="number"
            min="0"
            step="0.5"
            value={context.rain_mm}
            onChange={(e) => updateField("rain_mm", Math.max(0, Number(e.target.value)))}
          />
        </label>

        <button
          type="button"
          className="btn-primary"
          onClick={() => setContext((prev) => ({ ...prev }))}
        >
          {loading ? "Updating..." : "Refresh Forecast"}
        </button>
      </aside>

      <main className="main-content">
        {mode === "stub" && (
          <div className="demo-banner" role="status">
            DEMO MODE: using placeholder numbers
          </div>
        )}

        <h1 className="header-title">Canteen Food Waste Forecasting</h1>
        <p className="header-subtitle">
          Next-day demand forecast and kitchen preparation recommendation for Neural Nexus (PS 05).
        </p>

        <div className="tabs" role="tablist">
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              className={`tab-btn ${activeTab === tab ? "active" : ""}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab}
            </button>
          ))}
        </div>

        {error && <div className="error-box">{error}</div>}

        {activeTab === "Recommendation" && recommendation && (
          <section>
            <div className="metrics-grid">
              <div className="metric-card">
                <span className="metric-label">Next-day demand forecast</span>
                <span className="metric-value">
                  {Math.round(recommendation.forecast)} meals
                </span>
                <span className="metric-sub">
                  80% range: {Math.round(recommendation.low)} – {Math.round(recommendation.high)} meals
                </span>
              </div>

              <div className="metric-card">
                <span className="metric-label">Recommended prep quantity</span>
                <span className="metric-value">
                  {recommendation.prep_quantity} meals
                </span>
                <span className="metric-sub">
                  Baseline (last week): {Math.round(recommendation.baseline_forecast)} meals
                </span>
              </div>

              <div className="metric-card">
                <span className="metric-label">Expected saving vs baseline</span>
                <span className="metric-value">
                  Rs {Math.round(recommendation.expected_saving)}
                </span>
                <span className="metric-sub">
                  Expected waste: {recommendation.expected_waste.toFixed(1)} meals
                </span>
              </div>
            </div>

            <p className="explanation-box">
              Preparing <strong>{recommendation.prep_quantity}</strong> meals for{" "}
              <strong>{context.menu_type}</strong> on {context.date} balances waste and shortage risk
              against a baseline forecast of{" "}
              <strong>{Math.round(recommendation.baseline_forecast)}</strong> meals.
            </p>

            {recommendation.warning && (
              <div className="warning-box">{recommendation.warning}</div>
            )}
          </section>
        )}

        {activeTab === "Staff sheet" && (
          <section>
            <div className="assumptions-note">
              {staffData?.assumptions_note ||
                "Assumptions: editable, replace with your canteen's recipes"}
            </div>

            {staffData ? (
              <>
                <h2 className="section-heading">
                  Kitchen Prep Table — {context.menu_type} ({recommendation?.prep_quantity ?? 0} meals)
                </h2>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Ingredient</th>
                      <th>Quantity (kg)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staffData.items.map((item) => (
                      <tr key={item.ingredient}>
                        <td>{item.ingredient}</td>
                        <td>
                          <strong>{item.kg.toFixed(2)} kg</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="whatsapp-header">
                  <h2 className="section-heading" style={{ margin: 0 }}>
                    Copy for WhatsApp
                  </h2>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleCopyWhatsApp}
                    style={{ marginTop: 0 }}
                  >
                    {copied ? "Copied!" : "Copy for WhatsApp"}
                  </button>
                </div>
                <pre className="whatsapp-code">{staffData.plain_text}</pre>
              </>
            ) : (
              <div className="info-box">Waiting for recommendation quantity...</div>
            )}
          </section>
        )}

        {activeTab === "Model vs baseline" && (
          <section>
            <h2 className="section-heading">Impact Summary</h2>
            {impactData === undefined ? (
              <div className="info-box">Loading impact results...</div>
            ) : impactData === null ? (
              <div className="info-box">Results not generated yet</div>
            ) : (
              <>
                <div className="metrics-grid">
                  <div className="metric-card">
                    <span className="metric-label">Waste reduction</span>
                    <span className="metric-value">
                      {Number(impactData.waste_reduction_pct).toFixed(1)}%
                    </span>
                    <span className="metric-sub">
                      Wasted meals: {impactData.current_rule.wasted_meals} →{" "}
                      {impactData.recommended.wasted_meals}
                    </span>
                  </div>

                  <div className="metric-card">
                    <span className="metric-label">Cost saving per day</span>
                    <span className="metric-value">
                      Rs {Math.round(impactData.cost_saving_per_day)}
                    </span>
                    <span className="metric-sub">
                      Short meals: {impactData.current_rule.short_meals} →{" "}
                      {impactData.recommended.short_meals}
                    </span>
                  </div>

                  <div className="metric-card">
                    <span className="metric-label">Total test-period saving</span>
                    <span className="metric-value">
                      Rs {Math.round(impactData.cost_saving_total)}
                    </span>
                    <span className="metric-sub">
                      Cost assumptions: Rs {impactData.assumptions.waste_cost_per_meal}/waste, Rs{" "}
                      {impactData.assumptions.shortage_cost_per_meal}/short
                    </span>
                  </div>
                </div>
              </>
            )}

            <h2 className="section-heading">Model vs Baseline Metrics</h2>
            {metricsData === undefined ? (
              <div className="info-box">Loading metrics...</div>
            ) : metricsData === null ? (
              <div className="info-box">Results not generated yet</div>
            ) : (
              <>
                <div className="assumptions-note">
                  Test period: {metricsData.test_period.start} to {metricsData.test_period.end} (
                  {metricsData.test_period.days} days) | 80% interval coverage:{" "}
                  {Number(metricsData.interval_coverage_80).toFixed(1)}%
                </div>

                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Method</th>
                      <th>MAE (meals)</th>
                      <th>MAPE (%)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metricsRows.map((row) => (
                      <tr key={row.key}>
                        <td>{row.name}</td>
                        <td>{row.mae.toFixed(2)}</td>
                        <td>{row.mape.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="chart-card">
                  <h3 style={{ marginTop: 0, color: HUNTER }}>MAE Comparison (lower is better)</h3>
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={metricsRows} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                      <CartesianGrid stroke={PUMPKIN} strokeDasharray="3 3" strokeOpacity={0.35} />
                      <XAxis dataKey="name" stroke={HUNTER} />
                      <YAxis stroke={HUNTER} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: CREAM_SECONDARY,
                          borderColor: HUNTER,
                          color: HUNTER,
                        }}
                      />
                      <Bar dataKey="mae" name="MAE (meals)" fill={BURNT} radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}

            <h2 className="section-heading">Forecast vs Actual (Test Period)</h2>
            {testPredictions === undefined ? (
              <div className="info-box">Loading test predictions...</div>
            ) : testPredictions === null ? (
              <div className="info-box">Results not generated yet</div>
            ) : (
              <div className="chart-card">
                <ResponsiveContainer width="100%" height={320}>
                  <ComposedChart
                    data={predictionSeries}
                    margin={{ top: 10, right: 20, left: 0, bottom: 5 }}
                  >
                    <CartesianGrid stroke={PUMPKIN} strokeDasharray="3 3" strokeOpacity={0.35} />
                    <XAxis dataKey="date" stroke={HUNTER} minTickGap={24} />
                    <YAxis stroke={HUNTER} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: CREAM_SECONDARY,
                        borderColor: HUNTER,
                        color: HUNTER,
                      }}
                    />
                    <Legend />
                    <Area
                      type="monotone"
                      dataKey="band"
                      name="80% range"
                      fill={PUMPKIN}
                      fillOpacity={0.22}
                      stroke="none"
                    />
                    <Line
                      type="monotone"
                      dataKey="actual"
                      name="Actual served"
                      stroke={HUNTER}
                      strokeWidth={2.5}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="lightgbm"
                      name="LightGBM forecast"
                      stroke={BURNT}
                      strokeWidth={2.5}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="naive_last_week"
                      name="Naive last week"
                      stroke={YELLOW}
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
