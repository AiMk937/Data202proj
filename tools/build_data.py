"""Builds assets/data.js for the King County Price Explorer from the project data.

Run from the price-explorer folder:  python tools/build_data.py
Needs: pandas, numpy, scikit-learn, statsmodels, geopandas
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd
import geopandas as gpd
import statsmodels.formula.api as smf
from shapely.geometry import box
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import LinearRegression, RidgeCV
from sklearn.model_selection import KFold, train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

HERE = Path(__file__).resolve().parents[1]
PROJECT = HERE.parent
SEED = 42

# Load and clean the sales exactly as in bedroom_regression_project.ipynb
df = pd.read_csv(PROJECT / "kc_house_data.csv", dtype={"zipcode": str})
df["date"] = pd.to_datetime(df.date.str[:8], format="%Y%m%d")
df = df[df.bedrooms != 33]
df = df[(df.bedrooms > 0) & (df.bathrooms > 0)]
df = df.sort_values("date").drop_duplicates("id", keep="last")
df["log_price"] = np.log(df.price)
df["log_sqft_living"] = np.log(df.sqft_living)
df["log_sqft_lot"] = np.log(df.sqft_lot)
df["age"] = df.date.dt.year - df.yr_built
df["renovated"] = (df.yr_renovated > 0).astype(int)
df["has_basement"] = (df.sqft_basement > 0).astype(int)
df["month"] = df.date.dt.to_period("M").astype(str)
df["t"] = (df.date - pd.Timestamp("2014-05-01")).dt.days / 30.44
HOUSE = ["bedrooms", "bathrooms", "log_sqft_living", "log_sqft_lot", "floors", "waterfront", "view",
         "condition", "grade", "age", "renovated", "has_basement"]
FEATURES = HOUSE + ["lat", "long"]
X_all = pd.get_dummies(df[FEATURES + ["zipcode"]], columns=["zipcode"], drop_first=True, dtype=float)
y_all = df.log_price
months = sorted(df.month.unique())
pct = lambda b: (np.exp(b) - 1) * 100
kf = KFold(5, shuffle=True, random_state=SEED)

# Deployed model: OLS + zip + sale-month effect, latest month + momentum
M = pd.get_dummies(df.month, prefix="m", dtype=float).drop(columns="m_2014-05")
XM = pd.concat([X_all, M], axis=1)
final = LinearRegression().fit(XM, y_all)
coef = dict(zip(XM.columns, final.coef_))
eff = pd.Series({c[2:]: coef[c] for c in M.columns})
momentum = (eff.iloc[-1] - eff.iloc[-3]) / 2

# Out-of-fold residuals of the deployed model -> per-ZIP 80% ranges
oof = np.empty(len(df))
for tr, te in kf.split(XM):
    oof[te] = LinearRegression().fit(XM.iloc[tr], y_all.iloc[tr]).predict(XM.iloc[te])
resid = y_all.values - oof

# Out-of-fold OLS + zip errors -> ZIP error, bias and range coverage (as in Section 5.4)
za, ya = df.zipcode.values, y_all.values
oof2 = np.empty(len(df))
in_g, in_z = np.zeros(len(df), bool), np.zeros(len(df), bool)
for tr, te in kf.split(X_all):
    m = LinearRegression().fit(X_all.iloc[tr], ya[tr])
    oof2[te] = m.predict(X_all.iloc[te])
    r = ya[tr] - m.predict(X_all.iloc[tr])
    lo, hi = np.quantile(r, [0.1, 0.9])
    in_g[te] = (ya[te] >= oof2[te] + lo) & (ya[te] <= oof2[te] + hi)
    q = pd.DataFrame({"z": za[tr], "r": r}).groupby("z").r.quantile([0.1, 0.9]).unstack()
    in_z[te] = (ya[te] >= oof2[te] + q.loc[za[te], 0.1].values) & (ya[te] <= oof2[te] + q.loc[za[te], 0.9].values)
ape = np.abs(np.exp(oof2) - df.price.values) / df.price.values * 100
signed = (np.exp(oof2) - df.price.values) / df.price.values * 100

# Same standard home in every ZIP, and same-home growth per ZIP
loc = smf.ols("log_price ~ " + " + ".join(HOUSE) + " + C(zipcode)", df).fit()
standard = dict(bedrooms=3, bathrooms=2.5, log_sqft_living=np.log(df.sqft_living.median()),
                log_sqft_lot=np.log(df.sqft_lot.median()), floors=1, waterfront=0, view=0, condition=3,
                grade=7, age=df.age.median(), renovated=0, has_basement=0)
zl = sorted(df.zipcode.unique())
same = np.exp(loc.predict(pd.DataFrame([{**standard, "zipcode": z} for z in zl])))
gz = smf.ols("log_price ~ " + " + ".join(HOUSE) + " + C(zipcode) + C(zipcode):t", df).fit()

zips = {}
for i, z in enumerate(zl):
    m = za == z
    zips[z] = dict(n=int(m.sum()), median=float(df.price[m].median()), same=round(float(same[i])),
                   mape=round(float(ape[m].mean()), 1), bias=round(float(np.median(signed[m])), 1),
                   q10=round(float(np.quantile(resid[m], 0.1)), 4), q90=round(float(np.quantile(resid[m], 0.9)), 4),
                   lat=round(float(df.lat[m].mean()), 4), long=round(float(df.long[m].mean()), 4),
                   growth=round(float(pct(gz.params.get(f"C(zipcode)[{z}]:t", np.nan) * 12)), 1),
                   sqft=int(df.sqft_living[m].median()), grade=float(df.grade[m].median()),
                   zc=round(float(coef.get(f"zipcode_{z}", 0.0)), 5),
                   covG=round(float(in_g[m].mean() * 100)), covZ=round(float(in_z[m].mean() * 100)))
model = dict(intercept=float(final.intercept_), coef={k: round(float(coef[k]), 6) for k in FEATURES},
             month=round(float(coef[f"m_{months[-1]}"]), 5), momentum=round(float(momentum), 5))

# Test-set model comparison with bootstrap CIs (Section 5.1)
Xtr, Xte, ytr, yte = train_test_split(X_all, y_all, test_size=0.2, random_state=SEED)
cands = {"OLS, no ZIP": (FEATURES, LinearRegression()), "OLS + ZIP": (None, LinearRegression()),
         "Ridge + ZIP": (None, make_pipeline(StandardScaler(), RidgeCV(alphas=np.logspace(-3, 3, 25)))),
         "Gradient boosting + ZIP": (None, HistGradientBoostingRegressor(max_iter=500, learning_rate=0.05, random_state=SEED))}
act = np.exp(yte).values
rng = np.random.default_rng(SEED)
models = [dict(n="Median baseline", m=round(float(np.mean(np.abs(np.exp(np.median(ytr)) - act) / act * 100)), 2), lo=None, hi=None)]
for name, (cols, mdl) in cands.items():
    p = mdl.fit(Xtr[cols] if cols else Xtr, ytr).predict(Xte[cols] if cols else Xte)
    e = np.abs(np.exp(p) - act) / act * 100
    boot = e[rng.integers(0, len(e), size=(5000, len(e)))].mean(axis=1)
    models.append(dict(n=name, m=round(float(e.mean()), 2), lo=round(float(np.percentile(boot, 2.5)), 1),
                       hi=round(float(np.percentile(boot, 97.5)), 1)))

# Feature-adjusted monthly price index (Section 5.3)
idx = smf.ols("log_price ~ " + " + ".join(HOUSE) + " + C(zipcode) + C(month)", df).fit(cov_type="HC3")
ci = idx.conf_int()
med = df.groupby("month").price.median()
k = lambda m: f"C(month)[T.{m}]"
index = [dict(m=m, v=round(float(pct(idx.params.get(k(m), 0.0))), 2),
              lo=round(float(pct(ci.loc[k(m), 0])), 2) if m != months[0] else 0,
              hi=round(float(pct(ci.loc[k(m), 1])), 2) if m != months[0] else 0,
              raw=round(float((med[m] / med.iloc[0] - 1) * 100), 2)) for m in months]

# Drift fixes on the time split (Section 5.3): median signed error by test month
CUTOFF = pd.Timestamp("2015-02-01")
test_months = [m for m in months if pd.Timestamp(m) >= CUTOFF]
X_time = X_all.assign(t=df.t.values)
X_month = pd.concat([X_all, pd.get_dummies(df.month, prefix="m", dtype=float)], axis=1)

def run(X, retrain, mode=None):
    # Predict each test month with one of the five approaches
    out = np.full(len(df), np.nan)
    fixed = None if retrain else LinearRegression().fit(X[df.date < CUTOFF], y_all[df.date < CUTOFF])
    for m in test_months:
        start = pd.Timestamp(m)
        tr, te = (df.date < start).values, (df.month == m).values
        if mode is None:
            out[te] = (fixed or LinearRegression().fit(X[tr], y_all[tr])).predict(X[te])
            continue
        seen = [f"m_{x}" for x in months if pd.Timestamp(x) < start]
        cols = list(X_all.columns) + seen
        mdl = LinearRegression().fit(X_month.loc[tr, cols], y_all[tr])
        Xp = X_month.loc[te, cols].copy()
        Xp[seen] = 0.0
        Xp[seen[-1]] = 1.0
        out[te] = mdl.predict(Xp)
        if mode == "momentum":
            e = pd.Series(mdl.coef_[-len(seen):], index=seen)
            out[te] += (e.iloc[-1] - e.iloc[-3]) / 2
    return out

late = (df.date >= CUTOFF).values
drift = []
for name, p in [("A. Static", run(X_all, False)), ("B. Static + trend", run(X_time, False)),
                ("C. Monthly retrain", run(X_all, True)), ("D. Retrain + latest index", run(X_all, True, "latest")),
                ("E. Latest index + momentum", run(X_all, True, "momentum"))]:
    s = (np.exp(p[late]) - df.price.values[late]) / df.price.values[late] * 100
    drift.append(dict(n=name, v=[round(float(x), 1) for x in pd.Series(s).groupby(df.month.values[late]).median().loc[test_months]]))

# ZIP shapes projected to an SVG box, cropped to where the sales are
g = gpd.read_file(PROJECT / "king_county_zips.geojson")
B = box(-122.53, 47.15, -121.70, 47.79)
g = g[g.intersects(B)].copy()
g["geometry"] = g.geometry.intersection(B).simplify(0.0012)
c = np.cos(np.radians(47.47))
S = 1000 / ((-121.70 + 122.53) * c)
xy = lambda x, y: (round((x + 122.53) * c * S, 1), round((47.79 - y) * S, 1))

def path(geom):
    # Polygon or MultiPolygon -> SVG path string
    polys = [geom] if geom.geom_type == "Polygon" else [p for p in getattr(geom, "geoms", []) if p.geom_type == "Polygon"]
    out = []
    for p in polys:
        for ring in [p.exterior, *p.interiors]:
            pts = [xy(x, y) for x, y in ring.coords]
            if len(pts) >= 4:
                out.append("M" + "L".join(f"{a:g} {b:g}" for a, b in pts) + "Z")
    return "".join(out)

shapes = []
for r in g.itertuples():
    d = path(r.geometry) if not r.geometry.is_empty else ""
    if not d:
        continue
    s = dict(z=r.zipcode, d=d, k=bool(r.in_data))
    if s["k"]:
        s["cx"], s["cy"] = xy(r.geometry.representative_point().x, r.geometry.representative_point().y)
    shapes.append(s)
towns = {"Seattle": (47.665, -122.36), "Bellevue": (47.60, -122.17), "Redmond": (47.68, -122.10), "Kent": (47.38, -122.21),
         "Federal Way": (47.275, -122.30), "Renton": (47.48, -122.17), "Issaquah": (47.53, -122.03),
         "Enumclaw": (47.20, -122.00), "North Bend": (47.49, -121.78), "Woodinville": (47.76, -122.13)}
towns = [dict(n=n, x=xy(lo, la)[0], y=xy(lo, la)[1]) for n, (la, lo) in towns.items()]

data = dict(zips=zips, model=model, shapes=shapes, towns=towns, view=[1000, round((47.79 - 47.15) * S, 1)],
            models=models, months=months, index=index, drift=drift)
(HERE / "assets" / "data.js").write_text("window.DASHBOARD_DATA = " + json.dumps(data, separators=(",", ":")) + ";\n")
print(f"Wrote assets/data.js: {len(zips)} ZIPs, {len(shapes)} shapes")
