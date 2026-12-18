# %% [markdown]
# # Line by Line: reading a vet bill one line at a time
#
# **Line by Line** ([live demo](https://vet-bill.furgood.workers.dev)) lets donors pay off a rescued animal's vet bill one line at a time. A rescuer photographs the bill, the phone reads each line and its price, the rescuer checks every line, and donors pick a line to pay. Payments in the demo are pretend.
#
# This notebook tests the one model that does real work in the product: **the bill reader**. It turns the words on a bill photo into item prices and a total. The demo runs this exact reader in the browser, with no server and no API cost.
#
# **What this notebook shows, in order**
# 1. Two baselines: "every number is a price", and hand-written rules.
# 2. The model: a small LightGBM tagger, on typed text, on photos, and on bills with cents.
# 3. Overfitting checks: look-alike receipts kept together in cross-validation, and shuffled labels.
# 4. The sum check: when the lines add up to the printed total, are they right?
# 5. Error analysis: how many misses come from reading the photo, and how many from tagging.
# 6. Parity: the model file the live demo serves, scored here.
# 7. Limits.
#
# **Data.** CORD v2 ([naver-clova-ix/cord-v2](https://huggingface.co/datasets/naver-clova-ix/cord-v2), CC BY 4.0): 1,000 Indonesian shop receipts with photos and typed, labelled words. These are **shop receipts, not vet bills**; there is no open labelled set of vet bills. No competition data is used.
#
# **Pass marks, written before this run** (carried over from the project's pre-registered tests):
# - Photos: model item-price F1 at least 0.85 on test, and better than rules with a paired 95% interval above 0.
# - Bills with cents (ringgit-style): F1 at least 0.85.
# - Overfitting: train minus test F1 at most 3 points; look-alike grouping costs at most 3 points; shuffled labels fall to the "every number" floor.
# - Sum check: of the bills whose lines add up, at least 95% have every price right.

# %%
import os, sys, json, re, subprocess, urllib.request
from collections import Counter
import numpy as np, pandas as pd
ON_KAGGLE = os.path.exists('/kaggle')
OUT = '/kaggle/working' if ON_KAGGLE else os.path.dirname(os.path.abspath(__file__))
if ON_KAGGLE:
    subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'rapidocr-onnxruntime'], check=True)
import lightgbm
from lightgbm import LGBMClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.model_selection import GroupKFold, KFold
from scipy.sparse.csgraph import connected_components
print('lightgbm', lightgbm.__version__, '| pandas', pd.__version__, '| numpy', np.__version__)

# %% [markdown]
# ## The reader
# Words with positions become lines; every number that looks like a price gets features that describe its place on the bill, never its size in a currency. So a bill in ringgit looks like one in rupiah. This is the same code the browser runs (a JavaScript port, checked against this one by a parity test in the repo).

# %%
CUR = r'(?:rp\.?|idr|rm|myr|us\$|s\$|usd|sgd|eur|gbp|[$€£])'
MONEY = re.compile(rf'({CUR})?\s*[:(\-]*\s*(\d[\d.,]*?)[.,]?\s*\)?\s*({CUR})?-?')
def money(t):
    """Value of a price, or None. Two digits after the last separator are cents; three are thousands."""
    m = MONEY.fullmatch(str(t).lower().strip())
    if not m: return None
    n, cur = m[2], m[1] or m[3]
    cents = re.fullmatch(r'(\d{1,3}(?:[.,]\d{3})*|\d+)[.,](\d{2})', n)
    if cents: return int(re.sub(r'\D', '', cents[1])) + int(cents[2]) / 100
    d = re.sub(r'\D', '', n)
    return float(d) if len(d) <= 9 and (len(d) >= 3 or cur) else None  # bare one or two digit numbers are quantities
KEY = {'total': r'\btotal|jumlah|amount due|balance due', 'sub': r'sub', 'tax': r'tax|pajak|ppn|pb1|cukai|\bsst\b|\bgst\b|\bvat\b', 'cash': r'cash|tunai|bayar|card|kad\b|debit|visa|paid|master',
       'change': r'change|kembali|\bbaki\b', 'disc': r'disc|diskon|diskaun|potongan', 'serv': r'serv|perkhidmatan'}
TAGS = ['other', 'menu.price', 'total.total_price', 'sub_total.tax_price', 'sub_total.service_price', 'sub_total.discount_price', 'sub_total.subtotal_price', 'menu.discountprice', 'menu.sub.price']
def rows(o):
    """Words (t, x0, x1, y, h) to lines, using position only."""
    o = o.sort_values('y').reset_index(drop=True); o['row'] = (o.y.diff().fillna(0) > o.h.median() * .6).cumsum(); o = o.sort_values(['row', 'x0']).reset_index(drop=True)
    o['row_t'] = o.row.map(o.groupby('row').t.apply(lambda s: ' '.join(map(str, s)).lower())); o['v'] = o.t.map(money).astype(float); o['num'] = o.v.notna()
    for k, p in KEY.items(): o['k_' + k] = o.row_t.str.contains(p, regex=True).astype(int)
    return o
def feat(o):
    """Features hold no absolute amounts."""
    n = o[o.num].copy(); H, W, v = max(o.y.max() - o.y.min(), 1), max(o.x1.max() - o.x0.min(), 1), n.v; tr = o.loc[o.k_total == 1, 'y'].min(); tr = o.y.max() if pd.isna(tr) else tr
    f = pd.DataFrame({'y': (n.y - o.y.min()) / H, 'x1': (n.x1 - o.x0.min()) / W, 'x0': (n.x0 - o.x0.min()) / W, 'rel_max': v / max(v.max(), .01), 'rank': v.rank(ascending=False, method='min'), 'same_value': v.groupby(v).transform('size'),
        'last_in_row': (n.x1 >= n.groupby('row').x1.transform('max')).astype(int), 'nums_in_row': n.groupby('row').v.transform('size'), 'words_in_row': n.row.map(o.groupby('row').size()), 'letters_in_row': n.row_t.str.count('[a-z]'),
        'to_total': (n.y - tr) / H, 'h': n.h / o.h.median(), 'equals_rest': [float(abs(v[n.y < n.y[i]].sum() - v[i]) < .02 * (1 + (n.y < n.y[i]).sum())) for i in n.index]}, index=n.index)
    for d in (-1, 0, 1):
        g = {k: o.groupby('row')['k_' + k].max() for k in KEY}
        for k in KEY: f[f'{k}{d}'] = (n.row + d).map(g[k]).fillna(0)
    return n, f
def read(n, tag, total=None):
    """Tagged prices to a bill."""
    v = n.v.round(2); get = lambda k: [float(x) for x in v[tag == k]]
    return dict(items=get(1), total=total if total is not None else (get(2) or [0.])[0], tax=(get(3) or [0.])[0], service=(get(4) or [0.])[0], discount=(get(5) or [0.])[0], subtotal=(get(6) or [0.])[0], item_discounts=get(7), extras=get(8))
def sums_up(b):
    """Do the item lines explain the printed subtotal or total?"""
    if not b['items'] or not b['total']: return False
    tol = .01 * (len(b['items']) + 2); near = lambda x, y: abs(x - y) <= tol
    for s in {sum(b['items']) + e * sum(b['extras']) - d * sum(b['item_discounts']) for e in (0, 1) for d in (0, 1)}:
        if b['subtotal'] and near(s, b['subtotal']): return True
        if any(near(s + t * b['tax'] + v * b['service'] - c * b['discount'], b['total']) for t in (0, 1) for v in (0, 1) for c in (0, 1)): return True
    return False
# self-check: the parser bug found earlier ('50.00' dropped, '35.50' read as 3550) must stay fixed
assert money('50.00') == 50 and money('35.50') == 35.5 and money('RM50.00') == 50 and money('1.250,00') == 1250 and money('15.000') == 15000 and money('12') is None
assert sums_up(dict(items=[50, 35.5], total=85.5, tax=0, service=0, discount=0, subtotal=0, item_discounts=[], extras=[]))
print('reader self-check passed')

# %% [markdown]
# ## Words from CORD
# *Typed* words are CORD's own transcription (perfect reading). *Photo* words come from RapidOCR (PP-OCR in ONNX) on the receipt photo; each photo word takes the label of the typed word under it, or "other". The live demo runs the same PP-OCRv4 models in the browser (`app/ppocr.js`, a port of RapidOCR's steps); its numbers are in the section on the demo's own photo path below.

# %%
SPLITS = ('train', 'validation', 'test')
cache = {k: os.path.join(OUT, f'cord_{k}_words.json') for k in ('human', 'ocr')}
local = {k: os.path.join(os.path.dirname(OUT), 'data', 'bill_outputs', f'cord_{k}_words.json') for k in ('human', 'ocr')}
if not ON_KAGGLE and all(os.path.exists(p) for p in local.values()):
    H, O = (json.load(open(local[k])) for k in ('human', 'ocr')); print('local run: words from the earlier Kaggle OCR pass')
else:
    from datasets import load_dataset
    from rapidocr_onnxruntime import RapidOCR
    from importlib.metadata import version; print('rapidocr_onnxruntime', version('rapidocr-onnxruntime'))
    ds = load_dataset('naver-clova-ix/cord-v2'); eng = RapidOCR()
    def human(g):
        o = []
        for ln in json.loads(g)['valid_line']:
            for w in ln['words']:
                q = w['quad']; xs, ys = [q[f'x{i}'] for i in range(1, 5)], [q[f'y{i}'] for i in range(1, 5)]
                o.append(dict(t=w['text'], x0=min(xs), x1=max(xs), y=float(np.mean(ys)), h=max(ys) - min(ys), c=ln['category']))
        return o
    def ocr(im, g):
        res, _ = eng(np.asarray(im.convert('RGB'))[:, :, ::-1]); o = []
        for box, text, _ in res or []:
            b = np.array(box, float); x0, x1, y, h = b[:, 0].min(), b[:, 0].max(), b[:, 1].mean(), b[:, 1].max() - b[:, 1].min(); pos = 0
            for w in text.split():
                i = text.index(w, pos); pos = i + len(w); o.append(dict(t=w, x0=x0 + (x1 - x0) * i / len(text), x1=x0 + (x1 - x0) * pos / len(text), y=y, h=h))
        o = o or [dict(t='-', x0=0., x1=1., y=0., h=1.)]
        for w in o:
            X = (w['x0'] + w['x1']) / 2
            w['c'] = next((q['c'] for q in g if q['x0'] - 4 <= X <= q['x1'] + 4 and abs(q['y'] - w['y']) < q['h'] * .6), 'none')
        return o
    H = {s: [human(g) for g in ds[s]['ground_truth']] for s in SPLITS}
    O = {s: [ocr(r['image'], g) for r, g in zip(ds[s], H[s])] for s in SPLITS}
    for k, v in (('human', H), ('ocr', O)): json.dump(v, open(cache[k], 'w'))
print({s: len(H[s]) for s in SPLITS})

# %% [markdown]
# ## Baselines and the model
# - **Every number**: call every price-like number an item price (the floor).
# - **Rules**: the last number on each line above the first total/subtotal/tax line is an item; the number on the "total" line is the total.
# - **Model**: LightGBM, 200 trees of 15 leaves, nine tags, trained on the train split only. Settings were chosen on validation in earlier runs and are fixed here.
#
# Item-price F1 counts each price once (a bill with two 15,000 items needs both). Intervals are 95% bootstraps over receipts; the model-minus-rules interval is paired.

# %%
tab = lambda s: [pd.DataFrame(o) for o in s]
def tags(n): return n.c.map({k: i for i, k in enumerate(TAGS)}).fillna(0).astype(int).values
def pack(W): return [feat(rows(o)) for o in tab(W)]
P = dict(n_estimators=200, learning_rate=.05, num_leaves=15, min_child_samples=20, verbose=-1, random_state=0)
def fit(F, Y=None, **k):
    ok = [i for i, (n, _) in enumerate(F) if len(n)]
    return LGBMClassifier(**{**P, **k}).fit(pd.concat([F[i][1] for i in ok]), np.concatenate([(Y[i] if Y else tags(F[i][0])) for i in ok]))
def gold(o):
    g = rows(o); g = g[g.num]; return sorted(g.v[g.c == 'menu.price'].round(2)), list(g.v[g.c == 'total.total_price'].round(2))
def by_model(m, n, f):
    if not len(n): return read(n, np.array([]), 0.)
    p = m.predict_proba(f); return read(n, p.argmax(1), float(n.v.round(2).iloc[p[:, 2].argmax()]))
def by_rules(n, f):
    if not len(n): return read(n, np.array([]), 0.)
    v = n.v.round(2); last = n.assign(v=v).sort_values('x1').groupby('row').tail(1)
    tot = last[(last.k_total == 1) & (last.k_sub == 0) & (last.k_disc == 0)].sort_values('row'); stop = n[n[['k_total', 'k_sub', 'k_tax', 'k_serv']].max(axis=1) == 1].row.min()
    one = lambda k: float(last[last['k_' + k] == 1].v.iloc[0]) if (last['k_' + k] == 1).any() else 0.
    b = read(n, np.zeros(len(n)), float(tot.v.iloc[0]) if len(tot) else float(v.max()))
    return {**b, 'items': [float(x) for x in last[last.row < (1e9 if pd.isna(stop) else stop)].v], 'tax': one('tax'), 'service': one('serv'), 'discount': one('disc')}
def by_all(n, f): return read(n, np.ones(len(n), int), float(n.v.max()) if len(n) else 0.)
def score(b, g):
    gi, gt = g; tp = sum((Counter(b['items']) & Counter(gi)).values())
    return [tp, len(b['items']), len(gi), float(Counter(b['items']) == Counter(gi)) if gi else np.nan, float(b['total'] in gt) if gt else np.nan, float(sums_up(b))]
def f1(a): return float(2 * a[:, 0].sum() / max(a[:, 1].sum() + a[:, 2].sum(), 1))
BOOT = np.random.default_rng(0)
def ci(a, b=None, k=2000):
    B = BOOT.integers(0, len(a), (k, len(a))); v = [f1(a[i]) - (f1(b[i]) if b is not None else 0) for i in B]
    return round(float(f1(a) - (f1(b) if b is not None else 0)), 3), [round(float(np.percentile(v, 2.5)), 3), round(float(np.percentile(v, 97.5)), 3)]
def ringgit(W):
    """The same bills in a currency with cents: 35,500 becomes 35.50."""
    return [[{**w, 't': w['t'] if (v := money(w['t'])) is None or v < 100 else f'{v / 1000:,.2f}'} for w in o] for o in W]
RES = {}

FO, FH = {s: pack(O[s]) for s in SPLITS}, {s: pack(H[s]) for s in SPLITS}
G = {s: [gold(o) for o in tab(H[s])] for s in SPLITS}
m_photo, m_typed = fit(FO['train']), fit(FH['train'])
rows_out = []
for case, F, m, Gs in (('typed text', FH, m_typed, G), ('photos', FO, m_photo, G),
                      ('photos, prices with cents (model trained on rupiah only)', {s: pack(ringgit(O[s])) for s in ('validation', 'test')}, m_photo, {s: [gold(o) for o in tab(ringgit(H[s]))] for s in ('validation', 'test')})):
    for s in ('validation', 'test'):
        A = {name: np.array([score(fn(n, f), g) for (n, f), g in zip(F[s], Gs[s])]) for name, fn in (('every number', by_all), ('rules', by_rules), ('model', lambda n, f: by_model(m, n, f)))}
        r = {'case': case, 'split': s, 'n': len(F[s]), 'every number F1': round(f1(A['every number']), 3), 'rules F1': round(f1(A['rules']), 3),
             'model F1 [95% CI]': ci(A['model']), 'model minus rules': ci(A['model'], A['rules']),
             'all prices right': round(float(np.nanmean(A['model'][:, 3])), 3), 'total right': round(float(np.nanmean(A['model'][:, 4])), 3)}
        rows_out.append(r); RES[(case, s)] = A
RESULTS = pd.DataFrame(rows_out); RESULTS

# %% [markdown]
# ## Overfitting
# Many CORD receipts come from the same shops, so a random split can put near-twins in train and test. Here receipts whose words look alike (TF-IDF cosine above 0.5, joined into groups) are kept in the same fold. If the model had memorised shops, grouped F1 would drop well below random-fold F1. Then the labels are shuffled: a model that learns structure should collapse to the "every number" floor.

# %%
ALL_W = O['train'] + O['validation'] + O['test']; ALL_H = H['train'] + H['validation'] + H['test']
FA = pack(ALL_W); GA = [gold(o) for o in tab(ALL_H)]; N = len(FA)
txt = [' '.join(re.sub(r'[^a-z ]', ' ', ' '.join(map(str, pd.DataFrame(o).t)).lower()).split()) for o in ALL_H]
V = TfidfVectorizer(token_pattern=r'[a-z]{3,}', sublinear_tf=True).fit_transform(txt); C = (V @ V.T).toarray(); np.fill_diagonal(C, 0)
_, groups = connected_components(C > .5)
def cv(split):
    out = np.zeros((N, 6))
    for a, b in split:
        m = fit([FA[i] for i in a]); out[b] = [score(by_model(m, *FA[i]), GA[i]) for i in b]
    return out
rand = cv(KFold(5, shuffle=True, random_state=0).split(range(N))); grp = cv(GroupKFold(5).split(range(N), groups=groups))
te = range(N - len(O['test']), N); tr_idx = range(len(O['train']))
train_f1 = f1(np.array([score(by_model(m_photo, *FA[i]), GA[i]) for i in tr_idx]))
shuf = []
for sd in range(3):
    r = np.random.default_rng(sd); ms = fit(FO['train'], [r.permutation(tags(n)) for n, _ in FO['train']])
    shuf.append(round(f1(np.array([score(by_model(ms, n, f), g) for (n, f), g in zip(FO['test'], G['test'])])), 3))
OVERFIT = {'look-alike groups': int(groups.max() + 1), 'largest group': int(np.bincount(groups).max()), 'photos: train F1': round(train_f1, 3), 'photos: test F1': RESULTS.query("case=='photos' and split=='test'")['model F1 [95% CI]'].iloc[0][0],
           'random 5-fold F1': ci(rand), 'look-alikes kept together, 5-fold F1': ci(grp), 'shuffled labels, test F1 (3 seeds)': shuf,
           'every number floor, test': RESULTS.query("case=='photos' and split=='test'")['every number F1'].iloc[0]}
OVERFIT

# %% [markdown]
# ## The sum check
# The demo tells a rescuer when the lines it read add up to the printed total (allowing tax, service, discounts). That signal is only useful if, when it says "adds up", the lines are right.

# %%
A = RES[('photos', 'test')]['model']; ok = A[A[:, 5] == 1]; ok = ok[~np.isnan(ok[:, 3])]
SUM = {'test photos': len(A), 'adds up': int(A[:, 5].sum()), 'of those, every price right': int(ok[:, 3].sum()), 'share right': round(float(ok[:, 3].mean()), 3) if len(ok) else None,
       'does not add up (rescuer must check every line)': int(len(A) - A[:, 5].sum())}
SUM

# %% [markdown]
# ## Money errors that reach donors
# Donors pay single lines, so the question that matters is: per 100 bills, how many wrong amounts get posted? Four policies on the same test photos:
# - **A. Every number** is an item. **B. Rules.** **C. Model**, posted as read.
# - **D. Model + sum check**: a bill whose lines add up is posted as read; one that does not is held for the rescuer to fix line by line (0 posted errors, but rescuer work).
#
# A bill is wrong if any item line is missing or extra. Wrong money = missing plus extra amounts, as a share of the bills' true item totals. Pass mark, pre-registered in `notebook/money/PREREG.md`: D posts a wrong amount on at most 10 of 100 test bills, and fewer than rules with the paired 95% interval of D minus B below 0.

# %%
def pol_err(b, g):
    gone, added = Counter(g[0]) - Counter(b['items']), Counter(b['items']) - Counter(g[0])
    return sum(gone.values()) + sum(added.values()), sum(k * c for k, c in (gone + added).items())
pol_bills = {k: [fn(n, f) for n, f in FO['test']] for k, fn in (('A every number', by_all), ('B rules', by_rules), ('C model', lambda n, f: by_model(m_photo, n, f)))}
pol_bills['D model + sum check'] = pol_bills['C model']
pol_true, pol_rows, pol_wrong = sum(sum(g[0]) for g in G['test']), {}, {}
for k, bills in pol_bills.items():
    e = np.array([pol_err(b, g) for b, g in zip(bills, G['test'])], float); held = np.array([k[0] == 'D' and not sums_up(b) for b in bills]); post = ~held
    pol_wrong[k] = ((e[:, 0] > 0) & post).astype(float); per = 100 / len(e)
    pol_rows[k] = {'bills posted with a wrong amount': per * pol_wrong[k].sum(), 'wrong lines posted': per * e[post, 0].sum(), 'wrong money share': round(e[post, 1].sum() / pol_true, 4),
                   'bills held': per * held.sum(), 'line edits on held bills': per * e[held, 0].sum()}
def pol_ci(x, y):
    I = np.random.default_rng(0).integers(0, len(x), (2000, len(x))); d = 100 * (x[I].mean(1) - y[I].mean(1))  # own rng: BOOT stays untouched for later cells
    return round(100 * float(x.mean() - y.mean()), 1), [round(float(np.percentile(d, 2.5)), 1), round(float(np.percentile(d, 97.5)), 1)]
MONEY_ERR = {'per 100 test photos': pol_rows, 'D minus C [95% CI]': pol_ci(pol_wrong['D model + sum check'], pol_wrong['C model']),
             'D minus B [95% CI]': pol_ci(pol_wrong['D model + sum check'], pol_wrong['B rules'])}
MONEY_ERR['pass mark met'] = bool(pol_rows['D model + sum check']['bills posted with a wrong amount'] <= 10 and MONEY_ERR['D minus B [95% CI]'][1][1] < 0)
print(json.dumps({k: v for k, v in MONEY_ERR.items() if k != 'per 100 test photos'}))
pd.DataFrame(pol_rows).T

# %% [markdown]
# The same measures on the app's own path (browser PP-OCR words, served model), computed by `notebook/money/money_errors.py`, test split, per 100 bills:
#
# | Policy | Bills posted with a wrong amount | Wrong lines posted | Wrong money share | Bills held | Line edits on held bills |
# |---|---|---|---|---|---|
# | A. Every number | 98 | 401 | 268.7% | 0 | 0 |
# | B. Rules | 45 | 101 | 87.7% | 0 | 0 |
# | C. Model | 22 | 30 | 37.9% | 0 | 0 |
# | D. Model + sum check | 5 | 7 | 2.3% | 24 | 23 |
#
# D minus C: -17 [-24, -10]; D minus B: -40 [-49, -31]. Pass mark met on both readers. The gate's cost is about one bill in four held for the rescuer, at roughly one line edit per held bill. Wrong money shares above 100% come from extra lines (totals, cash, change) read as items.

# %% [markdown]
# ## Error analysis (test photos)
# Every gold item price the model missed is either a **reading miss** (no word on the photo was read as that number) or a **tagging miss** (the number was read but tagged as something else). Extra prices are the model calling a number an item when it is not.

# %%
miss = Counter(); conf = Counter(); examples = []
for k, ((n, f), (gi, gt)) in enumerate(zip(FO['test'], G['test'])):
    b = by_model(m_photo, n, f); read_vals = Counter(n.v.round(2)) if len(n) else Counter(); got = Counter(b['items'])
    for v, c in (Counter(gi) - got).items():
        r = min(c, max(read_vals[v] - got[v], 0)); miss['tagging miss'] += r; miss['reading miss'] += c - r
    miss['extra (not an item)'] += sum((got - Counter(gi)).values())
    if len(n):
        for t, p in zip(tags(n), m_photo.predict(f)): conf[(TAGS[t], TAGS[p])] += 1
    if Counter(gi) != got and len(examples) < 5: examples.append({'receipt': k, 'gold items': gi, 'read as items': b['items']})
ERR = pd.Series(miss, name='count'); print(ERR.to_string())
CONF = pd.Series(conf).unstack(fill_value=0).reindex(index=TAGS, columns=TAGS, fill_value=0); print('\nrows: true tag, columns: predicted tag'); print(CONF.to_string())
pd.DataFrame(examples)

# %% [markdown]
# ## Parity: the model the live demo serves
# The demo runs `vendor/bill/bill_model.json` in the browser. It is fetched here from the live site and evaluated with a 20-line tree walker. To prove the walker is right, it first scores this notebook's own model, flattened the same way, and must agree with LightGBM on every price. Then the served file is scored on the same test photos.

# %%
def flat(t):
    nodes, leaves = [], []
    def go(x):
        if 'leaf_value' in x: leaves.append(x['leaf_value']); return ~(len(leaves) - 1)
        i = len(nodes); nodes.append(None); l, r = go(x['left_child']), go(x['right_child'])
        nodes[i] = [x['split_feature'], x['threshold'], l, r, int(x['default_left']), {'None': 0, 'Zero': 1, 'NaN': 2}[x['missing_type']]]; return i
    root = go(t['tree_structure']); return {'nodes': nodes, 'leaves': leaves, 'root': root}
def export(m):
    d = m.booster_.dump_model(); return {'classes': d['num_class'], 'features': d['feature_names'], 'trees': [flat(t) for t in d['tree_info']], 'tags': TAGS}
def walk(J, X):
    """Raw class scores from the flattened trees, as the browser computes them."""
    K, out = J['classes'], np.zeros((len(X), J['classes']))
    for ti, t in enumerate(J['trees']):
        for r, x in enumerate(X):
            i = t['root']
            while i >= 0:
                f, th, l, rr, dl, mt = t['nodes'][i]; v = x[f]
                missing = (mt == 2 and np.isnan(v)) or (mt == 1 and (np.isnan(v) or v == 0))
                go_left = dl if missing else v <= th
                i = l if go_left else rr
            out[r, ti % K] += t['leaves'][~i]
    return out
mine = export(m_photo); Xs = [f.values for n, f in FO['test'] if len(n)]
agree = all((walk(mine, X).argmax(1) == m_photo.predict(pd.DataFrame(X, columns=mine['features']))).all() for X in Xs[:25])
assert agree, 'tree walker disagrees with LightGBM'
URL = 'https://vet-bill.furgood.workers.dev/vendor/bill/bill_model.json'
try: served = json.load(urllib.request.urlopen(urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0 (Kaggle notebook; line-by-line parity check)'}), timeout=30)); src = URL
except Exception as e:
    p = os.path.join(os.path.dirname(OUT), 'app', 'vendor', 'bill', 'bill_model.json'); served = json.load(open(p)); src = p + f' (live site unreachable: {e})'
assert served['features'] == mine['features'] and served['tags'] == TAGS
def by_served(n, f):
    if not len(n): return read(n, np.array([]), 0.)
    s = walk(served, f.values); return read(n, s.argmax(1), float(n.v.round(2).iloc[s[:, 2].argmax()]))
S = np.array([score(by_served(n, f), g) for (n, f), g in zip(FO['test'], G['test'])])
same = np.mean([np.array_equal(walk(served, f.values).argmax(1), m_photo.predict(f)) for n, f in FO['test'] if len(n)])
PARITY = {'served model from': src, 'trees': len(served['trees']), 'walker matches LightGBM (25 receipts)': bool(agree),
          'served model, test photos F1': ci(S), 'this notebook model, test photos F1': RESULTS.query("case=='photos' and split=='test'")['model F1 [95% CI]'].iloc[0],
          'receipts where both models tag every price the same': round(float(same), 3)}
json.dump(mine, open(os.path.join(OUT, 'bill_model_notebook.json'), 'w')); m_photo.booster_.save_model(os.path.join(OUT, 'bill_model_notebook.txt'))
PARITY

# %% [markdown]
# ## Pass marks, checked

# %%
ph, rg = RESULTS.query("case=='photos' and split=='test'").iloc[0], RESULTS.query("case.str.startswith('photos, prices') and split=='test'", engine='python').iloc[0]
CHECKS = pd.DataFrame([
    ('photos F1 >= 0.85', ph['model F1 [95% CI]'][0], ph['model F1 [95% CI]'][0] >= .85),
    ('photos beat rules, paired CI above 0', ph['model minus rules'], ph['model minus rules'][1][0] > 0),
    ('cents bills F1 >= 0.85', rg['model F1 [95% CI]'][0], rg['model F1 [95% CI]'][0] >= .85),
    ('train minus test F1 <= 3 points', round(OVERFIT['photos: train F1'] - OVERFIT['photos: test F1'], 3), OVERFIT['photos: train F1'] - OVERFIT['photos: test F1'] <= .03),
    ('grouping costs <= 3 points', round(OVERFIT['random 5-fold F1'][0] - OVERFIT['look-alikes kept together, 5-fold F1'][0], 3), OVERFIT['random 5-fold F1'][0] - OVERFIT['look-alikes kept together, 5-fold F1'][0] <= .03),
    ('shuffled labels near the every-number floor', OVERFIT['shuffled labels, test F1 (3 seeds)'], max(OVERFIT['shuffled labels, test F1 (3 seeds)']) <= OVERFIT['every number floor, test'] + .05),
    ('adds up -> every price right >= 95%', SUM['share right'], (SUM['share right'] or 0) >= .95),
], columns=['pass mark', 'observed', 'passed'])
json.dump({'results': RESULTS.astype(str).to_dict('records'), 'overfit': OVERFIT, 'sum_check': SUM, 'errors': {k: int(v) for k, v in miss.items()}, 'parity': PARITY, 'checks': CHECKS.astype(str).to_dict('records')}, open(os.path.join(OUT, 'results.json'), 'w'), indent=1, default=str)
CHECKS

# %% [markdown]
# ## The demo's own photo path
# The browser code itself (`app/ppocr.js`: the same PP-OCRv4 models, photos scaled to 1,600 px as the app does, a simpler box step, then the served model) was run in Node on the same 200 photos; scripts and the pre-registration are in `notebook/tesseract/`. Test was looked at once.
#
# | Reader in the app | Validation F1 | Test F1 [95% CI] | Test, model minus rules |
# |---|---|---|---|
# | Tesseract.js (the first version) | 0.555 | 0.438 [0.355, 0.527] | -0.002 [-0.044, +0.039] |
# | PP-OCRv4 in the browser (now) | 0.952 | 0.935 [0.903, 0.962] | +0.145 [+0.095, +0.198] |
#
# Tesseract read only about half the item prices off the photo, so the tagger had nothing to tag; the app was switched to PP-OCR before submission.
#
# ## Reading the checks
# - The **shuffled-labels** mark was set before the run at "within 5 points of the every-number floor" and it is missed: shuffled models score 0.58 to 0.60 against a floor of 0.51. They still fall 30 points below the real model, so the model's skill comes from what it learned, but the mark is reported as failed, not moved. A likely reason: shuffling within each receipt keeps how common each tag is, and "item" is the most common tag, so a shuffled model does a little better than calling everything an item.
# - Look-alike grouping costs under one point, so the model is not memorising shops.
# - The sum check is the strongest product signal: when the lines add up, they are almost always right; when they do not, the demo asks the rescuer to fix them.
#
# ## Limits
# - **Not vet bills.** Every number here is on Indonesian shop receipts. Vet bills have different words (consultation, vaccine, X-ray) and layouts. The demo therefore never trusts the reader: the rescuer checks every line before an appeal goes up, and the clinic can confirm the bill through a link.
# - **The test split is not fresh.** CORD's 100 test receipts were scored in at least five earlier private runs while the reader was built. Settings were chosen on validation, but the test numbers are still slightly optimistic.
# - **Phones are slower.** The browser reader takes about 6 s per receipt on one desktop thread; phone timing is not measured.
# - **What the model does not do:** it does not judge whether a bill is genuine or an appeal deserves money. Trust in the product comes from the rescuer's check, the clinic's confirmation, the receipt at the end and human review of reports.
