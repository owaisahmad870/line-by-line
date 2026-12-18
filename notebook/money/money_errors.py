"""Money errors that reach donors, per 100 bills, under four policies (see PREREG.md).
Run from D:\\Pet: python -X utf8 notebook/money/money_errors.py"""
import json, os, re
from collections import Counter
import numpy as np, pandas as pd
from lightgbm import LGBMClassifier
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..')
cells = re.split(r'^# %%.*$', open(os.path.join(here, '..', 'bill_reader.py'), encoding='utf-8').read(), flags=re.M)
exec(next(c for c in cells if 'def money(' in c))                        # the reader
exec(next(c for c in cells if 'def by_rules(' in c).split('RES = {}')[0])  # baselines, fit, gold (no training loop)
exec(next(c for c in cells if 'def walk(' in c).split('mine = export')[0]) # the browser's tree walker
H, O = (json.load(open(os.path.join(root, 'data', 'bill_outputs', f'cord_{k}_words.json'))) for k in ('human', 'ocr'))
served = json.load(open(os.path.join(root, 'app', 'vendor', 'bill', 'bill_model.json')))
m_photo = fit(pack(O['train']))
def by_served(n, f):
    if not len(n): return read(n, np.array([]), 0.)
    s = walk(served, f.values); return read(n, s.argmax(1), float(n.v.round(2).iloc[s[:, 2].argmax()]))

def errs(b, g):
    """(missing lines, extra lines, wrong money) for one bill."""
    miss, extra = Counter(g[0]) - Counter(b['items']), Counter(b['items']) - Counter(g[0])
    return sum(miss.values()), sum(extra.values()), sum(k * c for k, c in (miss + extra).items())

def policies(F, Gs, model):
    out = {}
    for name, fn in (('A every number', by_all), ('B rules', by_rules), ('C model', model)):
        B = [fn(n, f) for n, f in F]; E = np.array([errs(b, g) for b, g in zip(B, Gs)], float)
        out[name] = (E, np.zeros(len(F), bool))
        if name == 'C model': out['D model + sum check'] = (E, np.array([not sums_up(b) for b in B]))
    return out

def measures(E, held, true_total):
    k = 100 / len(E); wrong = (E[:, 0] + E[:, 1]) > 0; post = ~held
    return {'bills posted with a wrong amount': round(k * (wrong & post).sum(), 1), 'wrong item lines posted': round(k * (E[post, 0] + E[post, 1]).sum(), 1),
            'wrong money share': round(float(E[post, 2].sum() / true_total), 4), 'bills held': round(k * held.sum(), 1), 'line edits on held bills': round(k * (E[held, 0] + E[held, 1]).sum(), 1)}

def diff_ci(x, y):
    """Paired bootstrap of mean(x) - mean(y) per 100 bills."""
    I = np.random.default_rng(0).integers(0, len(x), (2000, len(x))); d = 100 * (x[I].mean(1) - y[I].mean(1))
    return [round(100 * float(x.mean() - y.mean()), 1), [round(float(np.percentile(d, 2.5)), 1), round(float(np.percentile(d, 97.5)), 1)]]

def ppocr(s):
    T = json.load(open(os.path.join(root, 'data', 'cord_photos', f'ppocr_{s}.json'))); assert len(T) == len(H[s]), 'ppocr receipts out of step with CORD'
    return [feat(rows(pd.DataFrame(o or [dict(t='-', x0=0., x1=1., y=0., h=1.)]))) for o in T]

RESULT, rows_print = {}, []
for reader, getF, model in (('RapidOCR + notebook model', lambda s: pack(O[s]), lambda n, f: by_model(m_photo, n, f)), ('browser PP-OCR + served model', ppocr, by_served)):
    for s in ('validation', 'test'):
        F, Gs = getF(s), [gold(o) for o in tab(H[s])]; tt = sum(sum(g[0]) for g in Gs); P = policies(F, Gs, model)
        # self-check: C's wrong bills (with gold items) match the notebook's "all prices right" column
        sc = np.array([score(model(n, f), g) for (n, f), g in zip(F, Gs)]); E = P['C model'][0]; has = ~np.isnan(sc[:, 3])
        assert ((E[has, 0] + E[has, 1] > 0) == (sc[has, 3] == 0)).all()
        r = {name: measures(E, h, tt) for name, (E, h) in P.items()}
        w = {name: ((E[:, 0] + E[:, 1] > 0) & ~h).astype(float) for name, (E, h) in P.items()}
        r['D minus C, bills posted wrong [95% CI]'] = diff_ci(w['D model + sum check'], w['C model'])
        r['D minus B, bills posted wrong [95% CI]'] = diff_ci(w['D model + sum check'], w['B rules'])
        r['n bills'] = len(F); r['bills with no gold items'] = int((~has).sum())
        if s == 'test':
            d = r['D model + sum check']['bills posted with a wrong amount']; ub = r['D minus B, bills posted wrong [95% CI]'][1][1]
            r['pass mark (D <= 10 per 100 AND D minus B upper bound < 0)'] = bool(d <= 10 and ub < 0)
        RESULT[f'{reader} | {s}'] = r
        for name in P: rows_print.append({'reader': reader, 'split': s, 'policy': name, **r[name]})
json.dump(RESULT, open(os.path.join(here, 'money_results.json'), 'w'), indent=1)
pd.set_option('display.width', 250); print(pd.DataFrame(rows_print).to_string(index=False))
for k, r in RESULT.items(): print(k, {x: y for x, y in r.items() if not isinstance(y, dict)})
