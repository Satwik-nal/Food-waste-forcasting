from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]        # repo root; never use cwd-relative paths
DATA_PATH = ROOT / "data" / "canteen_daily.csv"
RAW_WEEKLY_PATH = ROOT / "data" / "raw" / "genpact_weekly.csv"   # real Genpact weekly totals (centre 11)
MODEL_PATH = ROOT / "models" / "lgbm_model.txt"
RESIDUALS_PATH = ROOT / "models" / "val_residuals.json"
META_PATH = ROOT / "models" / "model_meta.json"
RESULTS_DIR = ROOT / "results"
MENU_TYPES = ["Biryani", "Dal-Rice", "Chapati-Curry", "Special"]  # integer code = list index; order never changes
WASTE_COST_PER_MEAL = 40      # ASSUMPTION, rupees
SHORTAGE_COST_PER_MEAL = 60   # ASSUMPTION, rupees