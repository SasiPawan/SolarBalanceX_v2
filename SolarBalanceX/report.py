"""Print all headline results to the terminal (useful for your report / viva)."""
import pandas as pd

from src.data import generate_synthetic
from src import pipeline as P

pd.set_option("display.width", 200)
pd.set_option("display.max_columns", 20)

if __name__ == "__main__":
    res = P.run(generate_synthetic(), progress=lambda m, f: print(f"[{f:4.0%}] {m}"))
    ev = P.evaluation(res)
    for name in ["accuracy", "balance_uncertainty", "by_regime", "sign", "value"]:
        print(f"\n=== {name} ===")
        print(ev[name].round(3).to_string())
    print("\nDM test CRPS (coupled vs independent):", ev["dm_crps"])
    print("DM test planning cost (ours vs point):", ev["dm_cost"])
    print("\n=== copula correlations ===\n", res["dep"]["table"].to_string(index=False))
    print("\n=== explanation fidelity (PV) ===\n", res["fid_pv"].round(2).to_string(index=False))
    print("\n=== explanation stability ===\n", res["stability"].round(3).to_string(index=False))
    print("\n=== regimes ===\n", res["regimes"]["stats"].round(2).to_string())
