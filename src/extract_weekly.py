"""Extract one Genpact centre's weekly total orders -> data/raw/genpact_weekly.csv.

Input:  data/raw/train.csv (Genpact Food Demand dataset, from Kaggle; not committed)
Output: data/raw/genpact_weekly.csv (columns: week, num_orders; committed)

Run from the repo root:  python -m src.extract_weekly
"""
import pandas as pd

from src.config import RAW_WEEKLY_PATH, ROOT

TRAIN_PATH = ROOT / "data" / "raw" / "train.csv"
CENTER_ID = 11   # all 145 weeks present; volatility (CV 0.19) near the median of all centres


def main() -> None:
    train = pd.read_csv(TRAIN_PATH)
    n_weeks = train["week"].nunique()

    weekly = (train[train["center_id"] == CENTER_ID]
              .groupby("week", as_index=False)["num_orders"].sum()
              .sort_values("week"))

    assert len(weekly) == n_weeks, f"centre {CENTER_ID} has {len(weekly)} of {n_weeks} weeks"
    assert (weekly["week"].diff().dropna() == 1).all(), "weeks must be consecutive"

    weekly.to_csv(RAW_WEEKLY_PATH, index=False)
    s = weekly["num_orders"]
    print(f"centre {CENTER_ID}: {len(weekly)} weeks, mean {s.mean():.2f}, std {s.std():.2f}, "
          f"cv {s.std() / s.mean():.2f}, min {s.min()}, max {s.max()}")
    print(f"written to {RAW_WEEKLY_PATH}")


if __name__ == "__main__":
    main()