import { useEffect, useState } from "react";
import { fetchHealth, fetchMeta, fetchRecommend } from "./api.js";
import { THEME } from "./theme.js";

const CREAM = THEME.cream;
const HUNTER = THEME.hunterGreen;
const BURNT = THEME.burntOrange;
const PUMPKIN = THEME.pumpkinOrange;
const YELLOW = THEME.earthYellow;

const DEFAULT_MENU_TYPES = ["Biryani", "Dal-Rice", "Chapati-Curry", "Special"];
const TABS = ["Recommendation", "Staff sheet", "Model vs baseline"];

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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      try {
        const [health, meta] = await Promise.all([fetchHealth(), fetchMeta()]);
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
        if (!cancelled) {
          setRecommendation(result);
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

  return (
    <div
      className="app-layout"
      style={{
        "--cream": CREAM,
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
          <div className="placeholder-box">
            Staff sheet will appear here once ingredient calculations are connected.
          </div>
        )}

        {activeTab === "Model vs baseline" && (
          <div className="placeholder-box">
            Model vs baseline charts will appear here once evaluation results are generated.
          </div>
        )}
      </main>
    </div>
  );
}
