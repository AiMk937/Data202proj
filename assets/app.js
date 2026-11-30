{
const D = window.DASHBOARD_DATA;
const $ = id => document.getElementById(id);
const fmt$ = v => "$" + Math.round(v / 1000).toLocaleString() + "k";
const fmtFull = v => "$" + (Math.round(v / 1000) * 1000).toLocaleString();
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const ramp = stops => t => { t = Math.max(0, Math.min(1, t)); const n = stops.length - 1, i = Math.min(n - 1, Math.floor(t * n)), f = t * n - i, a = hex(stops[i]), b = hex(stops[i + 1]); return "rgb(" + a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(",") + ")"; };
const VIR = ["#440154", "#482878", "#3e4989", "#31688e", "#26828e", "#1f9e89", "#35b779", "#6ece58", "#b5de2b", "#fde725"];
const MAG = ["#fcfdbf", "#feca8d", "#fd9668", "#f1605d", "#cd4071", "#9e2f7f", "#721f81", "#451077", "#1d1147", "#000004"];
const PUOR = ["#2d004b", "#542788", "#8073ac", "#b2abd2", "#d8daeb", "#f7f7f7", "#fee0b6", "#fdb863", "#e08214", "#b35806", "#7f3b08"];
const Z = D.zips, zipIds = Object.keys(Z).sort();
const lg = Math.log;
const METRICS = {
  same: { b: "Same home", t: "What the same home costs in each ZIP", get: z => z.same, lo: 230000, hi: 1950000, log: true, c: VIR, u: "for the standard home", rk: "most expensive", f: fmt$, note: "One identical home (3 bed, 2.5 bath, 1,920 sq ft, grade 7) priced in every ZIP. Same colour scale as Median sale." },
  median: { b: "Median sale", t: "Median sale price by ZIP", get: z => z.median, lo: 230000, hi: 1950000, log: true, c: VIR, u: "median sale", rk: "most expensive", f: fmt$, note: "Raw median: mixes location with the size and quality of homes sold there." },
  mape: { b: "Model error", t: "Where the model misses most", get: z => z.mape, lo: 7, hi: 24, c: MAG, u: "average miss", rk: "largest error", f: v => v.toFixed(1) + "%", note: "Average miss (MAPE) by ZIP. 23 of 70 ZIPs miss the 15% target; error tracks how varied prices are inside the ZIP." },
  bias: { b: "Bias", t: "Does the model lean high or low?", get: z => z.bias, lo: -7, hi: 7, c: PUOR, u: "median signed error", rk: "most over-priced", f: v => (v > 0 ? "+" : "") + v.toFixed(1) + "%", note: "Median signed error. Orange = over-priced, purple = under-priced. Most ZIPs sit within ±3%." },
  growth: { b: "Price growth", t: "Same-home price growth, May 2014 to May 2015", get: z => z.growth, lo: 0, hi: 16, c: VIR, u: "per year", rk: "fastest growth", f: v => v.toFixed(1) + "%", note: "Yearly growth with features held fixed, estimated per ZIP. About 300 sales per ZIP, so read single ZIPs with care." }
};
let metric = "same", sel = "98052";
const color = (m, v) => { const M = METRICS[m]; const t = M.log ? (lg(v) - lg(M.lo)) / (lg(M.hi) - lg(M.lo)) : (v - M.lo) / (M.hi - M.lo); return ramp(M.c)(t); };

// map
const svg = $("map");
svg.setAttribute("viewBox", "0 0 " + D.view[0] + " " + D.view[1]);
svg.innerHTML = D.shapes.map(s => '<path d="' + s.d + '" ' + (s.k ? 'class="z" data-z="' + s.z + '"' : 'style="fill:var(--land)"') + '></path>').join("")
  + D.towns.map(t => '<text class="town" x="' + t.x + '" y="' + t.y + '" text-anchor="middle">' + t.n + '</text>').join("")
  + '<text class="zl" id="selLabel" text-anchor="middle"></text>';
const paths = [...svg.querySelectorAll("path.z")];
svg.querySelectorAll("path.z").forEach(p => { p.setAttribute("tabindex", "0"); p.setAttribute("aria-label", "ZIP " + p.dataset.z); });
const pick = z => { sel = z; $("zip").value = z; paintSel(); estimate(); };
svg.addEventListener("mouseover", e => { const p = e.target.closest("path.z"); if (p) panel(p.dataset.z, true); });
svg.addEventListener("mouseleave", () => panel(sel, false));
svg.addEventListener("focusin", e => { const p = e.target.closest("path.z"); if (p) panel(p.dataset.z, true); });
svg.addEventListener("click", e => { const p = e.target.closest("path.z"); if (p) pick(p.dataset.z); });
svg.addEventListener("keydown", e => { const p = e.target.closest("path.z"); if (p && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(p.dataset.z); } });
const sgn = v => (v > 0 ? "+" : "") + v;
function panel(z, preview) {
  const d = Z[z], M = METRICS[metric], v = M.get(d);
  const order = zipIds.slice().sort((a, b) => M.get(Z[b]) - M.get(Z[a])), r = order.indexOf(z) + 1;
  $("zState").textContent = preview && z !== sel ? "Previewing · click to select" : "Selected ZIP · point at the map to compare, click to select";
  $("zId").textContent = "ZIP " + z;
  $("zVal").innerHTML = "<b>" + M.f(v) + "</b> <span>" + M.u + "</span>";
  $("zRank").textContent = "#" + r + " of 70 ZIPs (#1 = " + M.rk + ")";
  const lo = Math.min(...order.map(q => M.get(Z[q]))), hi = Math.max(...order.map(q => M.get(Z[q])));
  $("zStrip").innerHTML = order.map(q => '<i class="' + (q === z ? "on" : "") + '" style="height:' + (12 + 88 * (M.get(Z[q]) - lo) / (hi - lo || 1)).toFixed(0) + '%"></i>').join("");
  const lo10 = Math.round((Math.exp(d.q10) - 1) * 100), hi90 = Math.round((Math.exp(d.q90) - 1) * 100);
  const rows = [
    ["Same standard home", fmt$(d.same), "What one identical typical home (3 bed, 2.5 bath, 1,920 sq ft, grade 7) would sell for here. Shows the value of the location alone."],
    ["Median sale", fmt$(d.median), "The middle sale price of homes actually sold here: half sold for more, half for less. Mixes location with the size and quality of homes."],
    ["Sales in data", d.n.toLocaleString(), "Home sales in this ZIP from May 2014 to May 2015, after cleaning. More sales means steadier numbers."],
    ["Typical home", d.sqft.toLocaleString() + " sq ft · grade " + d.grade, "Median living area and build grade of homes sold here. Grade runs 1 to 13; 7 is average construction."],
    ["Model error (MAPE)", d.mape + "%", "On average, how far our estimate is from the real sale price, for homes the model had not seen. Our target is 15% or less."],
    ["Bias", sgn(d.bias) + "%", "Whether the model leans one way here: positive means it tends to price homes too high, negative too low. Near 0% is good."],
    ["80% range for an estimate", sgn(lo10) + "% to " + sgn(hi90) + "%", "For 8 out of 10 homes here, the real price lands within this distance of our estimate. Example: a $500k estimate means the price is likely between " + fmt$(500000 * Math.exp(d.q10)) + " and " + fmt$(500000 * Math.exp(d.q90)) + ". A wider range means less certainty."],
    ["Sales inside range: county / ZIP", d.covG + "% / " + d.covZ + "%", "How often the real price actually fell inside the range when we tested it: first with one range for the whole county, then with this ZIP's own range. 80% is the goal."],
    ["Same-home growth per year", sgn(d.growth) + "%", "How much the price of the same home rose over the year here, with features held fixed. Based on about " + d.n + " sales, so treat it as rough."]];
  $("zKv").innerHTML = rows.map(([k, x, h], i) => "<dt>" + k + '<span class="q"><button type="button" aria-label="What is this?" aria-describedby="h' + i + '">?</button><span class="pop" role="tooltip" id="h' + i + '">' + h + "</span></span></dt><dd>" + x + "</dd>").join("");
  const c = $("zChip"); c.className = "chip" + (d.mape > 15 ? " warn" : "");
  c.textContent = d.mape > 15 ? "Less reliable: above the 15% error target" : "Reliable: within the 15% error target";
}
function paintMap() {
  const M = METRICS[metric];
  paths.forEach(p => p.style.fill = color(metric, M.get(Z[p.dataset.z])));
  $("mapTitle").textContent = M.t; $("mapNote").textContent = M.note;
  $("lmin").textContent = M.f(M.lo).replace(".0", ""); $("lmax").textContent = M.f(M.hi).replace(".0", "");
  $("ramp").style.background = "linear-gradient(90deg," + M.c.join(",") + ")";
  [...$("seg").children].forEach(b => b.setAttribute("aria-pressed", b.dataset.m === metric));
  panel(sel, false);
}
function paintSel() {
  paths.forEach(p => p.classList.toggle("sel", p.dataset.z === sel));
  const p = paths.find(q => q.dataset.z === sel); if (p) p.parentNode.insertBefore(p, svg.querySelector("text"));
  const s = D.shapes.find(q => q.z === sel), L = $("selLabel");
  L.setAttribute("x", s.cx); L.setAttribute("y", s.cy); L.textContent = sel;
  svg.querySelectorAll("text.town").forEach(t => t.style.display = Math.hypot(t.getAttribute("x") - s.cx, t.getAttribute("y") - s.cy) < 70 ? "none" : "");
}
$("seg").innerHTML = Object.entries(METRICS).map(([k, M]) => '<button type="button" data-m="' + k + '">' + M.b + "</button>").join("");
$("seg").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { metric = b.dataset.m; paintMap(); } });

// estimator
$("zip").innerHTML = zipIds.map(z => '<option value="' + z + '">' + z + "</option>").join("");
const RULES = { bedrooms: [1, 11], bathrooms: [0.5, 8], sqft_living: [300, 14000], sqft_lot: [500, 1700000], floors: [1, 3.5], condition: [1, 5], grade: [1, 13], view: [0, 4], yr_built: [1900, 2015] };
const NAMES = { bedrooms: "Bedrooms", bathrooms: "Bathrooms", sqft_living: "Living area", sqft_lot: "Lot", floors: "Floors", condition: "Condition", grade: "Grade", view: "View", yr_built: "Year built" };
const DEF = { bedrooms: 3, bathrooms: 2.5, sqft_living: 2000, sqft_lot: 7500, grade: 7, condition: 3, floors: 1, yr_built: 1975, view: 0 };
const C = D.model.coef;
function logPrice(h, z) {
  const d = Z[z];
  const x = { bedrooms: h.bedrooms, bathrooms: h.bathrooms, log_sqft_living: lg(h.sqft_living), log_sqft_lot: lg(h.sqft_lot), floors: h.floors, waterfront: h.waterfront, view: h.view, condition: h.condition, grade: h.grade, age: 2015 - h.yr_built, renovated: h.renovated, has_basement: h.basement, lat: d.lat, long: d.long };
  return Object.keys(C).reduce((s, k) => s + C[k] * x[k], D.model.intercept + d.zc + D.model.month + D.model.momentum);
}
function read() { const h = {}; for (const k in DEF) h[k] = parseFloat($(k).value); h.bathrooms = Math.round(h.bathrooms * 2) / 2; h.waterfront = +$("waterfront").checked; h.basement = +$("basement").checked; h.renovated = +$("renovated").checked; return h; }
function estimate() {
  const h = read(), z = $("zip").value, d = Z[z];
  const bad = Object.keys(RULES).filter(k => !(h[k] >= RULES[k][0] && h[k] <= RULES[k][1]));
  $("err").textContent = bad.length ? bad.map(k => NAMES[k] + " must be " + RULES[k][0].toLocaleString() + "-" + RULES[k][1].toLocaleString() + " (the range the model was trained on)").join(". ") : "";
  if (bad.length) { $("estOut").textContent = "-"; return; }
  sel = z; paintSel(); panel(z, false);
  const lp = logPrice(h, z), p = Math.exp(lp), lo = Math.exp(lp + d.q10), hi = Math.exp(lp + d.q90);
  $("estOut").textContent = fmtFull(p);
  $("estZip").textContent = "ZIP " + z + " · median sale " + fmt$(d.median);
  const a = lo * 0.8, b = hi * 1.15, pos = v => ((v - a) / (b - a) * 100) + "%";
  $("rFill").style.left = pos(lo); $("rFill").style.width = ((hi - lo) / (b - a) * 100) + "%"; $("rDot").style.left = pos(p);
  $("rLo").textContent = fmt$(lo); $("rHi").textContent = fmt$(hi);
  const chip = $("chip"); chip.className = "chip" + (d.mape > 15 ? " warn" : "");
  chip.textContent = d.mape > 15 ? "Less reliable here: the model misses " + d.mape + "% on average in this ZIP" : "Reliable here: the model misses " + d.mape + "% on average in this ZIP";
  const rows = [1, 2, 3, 4, 5, 6].map(n => ({ n, v: Math.exp(logPrice({ ...h, bedrooms: n }, z)) })), mx = Math.max(...rows.map(r => r.v)) * 1.02;
  $("beds").innerHTML = rows.map(r => '<div class="row' + (r.n === h.bedrooms ? " on" : "") + '"><span>' + r.n + " bed" + (r.n > 1 ? "s" : "") + '</span><div class="b" style="width:' + (r.v / mx * 100).toFixed(1) + '%"></div><span class="v">' + fmt$(r.v) + "</span></div>").join("");
}
$("f").addEventListener("input", estimate);
$("f").addEventListener("submit", e => e.preventDefault());
$("reset").addEventListener("click", () => { for (const k in DEF) $(k).value = DEF[k]; ["waterfront", "basement", "renovated"].forEach(k => $(k).checked = false); $("zip").value = "98052"; estimate(); });

// model comparison
const MX = 45;
$("models").innerHTML = D.models.map(m => '<div class="mrow' + (m.n === "OLS + ZIP" ? " us" : "") + '"><span>' + m.n + '</span><div class="mtrack"><div class="mbar" style="width:' + (m.m / MX * 100) + '%"></div>' + (m.lo ? '<div class="ci" style="left:' + (m.lo / MX * 100) + "%;width:" + ((m.hi - m.lo) / MX * 100) + '%"></div>' : "") + '<div class="target" style="left:' + (15 / MX * 100) + '%"></div></div><span class="v">' + m.m.toFixed(1) + "%</span></div>").join("");

// line charts
function lineChart(el, series, yLo, yHi, labels, band, tick = 2) {
  const s = el.querySelector("svg");
  const draw = () => {
    const W = s.clientWidth, H = s.clientHeight, L = 48, R = 26, T = 12, B = 30, n = labels.length;
    const x = i => L + i * (W - L - R) / (n - 1), y = v => T + (yHi - v) / (yHi - yLo) * (H - T - B);
    let g = "";
    for (let v = Math.ceil(yLo / tick) * tick; v <= yHi; v += tick) g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--rule)" ' + (v === 0 ? 'stroke-width="1.5" stroke="var(--mute)"' : "") + '/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + (v > 0 ? "+" : "") + v + "%</text>";
    const step = W < 520 ? Math.ceil(n / 5) : 1;
    labels.forEach((l, i) => { if (i % step === 0 || i === n - 1) g += '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle">' + l + "</text>"; });
    if (band) g += '<path d="M' + band.map((b, i) => x(i) + " " + y(b[1])).join("L") + "L" + band.map((b, i) => x(i) + " " + y(b[0])).reverse().join("L") + 'Z" fill="var(--blue)" opacity=".16"/>';
    series.forEach(sr => {
      g += '<polyline fill="none" stroke="' + sr.c + '" stroke-width="' + (sr.w || 2.5) + '" ' + (sr.dash ? 'stroke-dasharray="' + sr.dash + '"' : "") + ' points="' + sr.v.map((v, i) => x(i) + "," + y(v)).join(" ") + '"/>';
      g += sr.v.map((v, i) => mark(sr.m, x(i), y(v), sr.c)).join("");
    });
    s.innerHTML = g;
  };
  const ro = new ResizeObserver(draw); ro.observe(s);
}
function mark(m, x, y, c) {
  if (m === "sq") return '<rect x="' + (x - 4.5) + '" y="' + (y - 4.5) + '" width="9" height="9" fill="' + c + '"/>';
  if (m === "tri") return '<path d="M' + x + " " + (y - 6) + "L" + (x + 5.5) + " " + (y + 4) + "L" + (x - 5.5) + " " + (y + 4) + 'Z" fill="' + c + '"/>';
  if (m === "dia") return '<path d="M' + x + " " + (y - 6) + "L" + (x + 6) + " " + y + "L" + x + " " + (y + 6) + "L" + (x - 6) + " " + y + 'Z" fill="' + c + '"/>';
  if (m === "plus") return '<path d="M' + (x - 6) + " " + y + "H" + (x + 6) + "M" + x + " " + (y - 6) + "V" + (y + 6) + '" stroke="' + c + '" stroke-width="3.5"/>';
  return '<circle cx="' + x + '" cy="' + y + '" r="4.5" fill="' + c + '"/>';
}
const ix = D.index;
lineChart($("idx"), [{ v: ix.map(r => r.raw), c: "var(--orange)", dash: "6 4", m: "tri", w: 2 }, { v: ix.map(r => r.v), c: "var(--blue)", m: "dot", w: 3 }], -10, 14, ix.map(r => r.m.slice(2).replace("-", "/")), ix.map(r => [r.lo, r.hi]), 4);
const ST = [{ c: "var(--grey)", dash: "6 4", m: "sq" }, { c: "var(--orange)", dash: "2 4", m: "tri" },
  { c: "var(--pink)", dash: "8 3 2 3", m: "dia" }, { c: "var(--blue)", m: "dot" }, { c: "var(--green)", m: "plus" }];
const DR = D.drift.map((d, i) => ({ ...d, ...ST[i] }));
lineChart($("drift"), DR, -10, 2, ["Feb", "Mar", "Apr", "May"]);
$("driftKey").innerHTML = DR.map(d => '<span><i style="border-color:' + d.c + (d.dash ? ";border-top-style:dashed" : "") + '"></i>' + d.n + "</span>").join("");

paintMap(); $("zip").value = sel; estimate();
}
