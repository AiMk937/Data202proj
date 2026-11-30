# Do More Bedrooms Mean a Higher Price? - DATA 202 Team Project

Interactive tools from our DATA 202 project (Saida, Drumil, Ellie, Aimaan, Nino) on King County, WA house sales, May 2014 - May 2015.

- **Price Explorer** (`/`): ZIP-code map of prices, model error, bias and 80% price ranges, plus a price estimator.
- **KC Home Price Check** (`/price-check/`): enter a home and an asking price to see if it's fair.

Both are static HTML/CSS/JS: no server, no build step. The model is OLS on log price with ZIP and sale-month effects (13.6% MAPE on held-out sales).

## Run locally
```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

## Host on GitHub Pages
1. Push this folder to a public GitHub repo.
2. Repo **Settings > Pages > Source: Deploy from a branch**, branch `main`, folder `/ (root)`, Save.
3. After a minute it's live at `https://<username>.github.io/<repo>/` (Price Check at `.../price-check/`).

## Rebuild the data
`tools/build_data.py` regenerates `assets/data.js` from `kc_house_data.csv` and the trained model.

Data: Kaggle, *House Sales in King County, USA*. Estimates reflect 2014-15 prices and are not appraisals.
