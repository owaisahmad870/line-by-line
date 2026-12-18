"""Score the demo's photo path: Tesseract.js words -> shipped bill_model.json, against CORD's typed labels.
Run: python -X utf8 notebook/tesseract/score.py D:/Pet/data/cord_photos [--test] [--words tess|ppocr]"""
import json, os, re, sys
from collections import Counter
import numpy as np, pandas as pd
here = os.path.dirname(os.path.abspath(__file__)); root = sys.argv[1]
ENGINE = sys.argv[sys.argv.index('--words') + 1] if '--words' in sys.argv else 'tess'
src = open(os.path.join(here, '..', 'bill_reader.py'), encoding='utf-8').read()
cells = re.split(r'^# %%.*$', src, flags=re.M)
exec(next(c for c in cells if 'def money(' in c))  # the reader, exactly as in the notebook
exec(next(c for c in cells if 'def walk(' in c).split('mine = export')[0])  # the browser's tree walker
H = json.load(open(os.path.join(here, '..', '..', 'data', 'bill_outputs', 'cord_human_words.json')))
served = json.load(open(os.path.join(here, '..', '..', 'app', 'vendor', 'bill', 'bill_model.json')))
def gold(o):
    g = rows(pd.DataFrame(o)); g = g[g.num]; return sorted(g.v[g.c == 'menu.price'].round(2)), list(g.v[g.c == 'total.total_price'].round(2))
def by_model(n, f):
    if not len(n): return read(n, np.array([]), 0.)
    s = walk(served, f.values); return read(n, s.argmax(1), float(n.v.round(2).iloc[s[:, 2].argmax()]))
def by_rules(n, f):
    if not len(n): return read(n, np.array([]), 0.)
    v = n.v.round(2); last = n.assign(v=v).sort_values('x1').groupby('row').tail(1)
    tot = last[(last.k_total == 1) & (last.k_sub == 0) & (last.k_disc == 0)].sort_values('row'); stop = n[n[['k_total', 'k_sub', 'k_tax', 'k_serv']].max(axis=1) == 1].row.min()
    b = read(n, np.zeros(len(n)), float(tot.v.iloc[0]) if len(tot) else float(v.max()))
    return {**b, 'items': [float(x) for x in last[last.row < (1e9 if pd.isna(stop) else stop)].v]}
def by_all(n, f): return read(n, np.ones(len(n), int), float(n.v.max()) if len(n) else 0.)
def score(b, g):
    gi, gt = g; tp = sum((Counter(b['items']) & Counter(gi)).values())
    return [tp, len(b['items']), len(gi), float(Counter(b['items']) == Counter(gi)) if gi else np.nan, float(b['total'] in gt) if gt else np.nan, float(sums_up(b))]
def f1(a): return float(2 * a[:, 0].sum() / max(a[:, 1].sum() + a[:, 2].sum(), 1))
def ci(a, b=None):
    B = np.random.default_rng(0).integers(0, len(a), (2000, len(a))); v = [f1(a[i]) - (f1(b[i]) if b is not None else 0) for i in B]
    return round(f1(a) - (f1(b) if b is not None else 0), 3), [round(float(np.percentile(v, 2.5)), 3), round(float(np.percentile(v, 97.5)), 3)]
out = {}
for s in ('validation', 'test') if '--test' in sys.argv else ('validation',):
    T = json.load(open(os.path.join(root, f'{ENGINE}_{s}.json'))); F = []
    for o in T:
        o = pd.DataFrame(o or [dict(t='-', x0=0., x1=1., y=0., h=1.)])
        F.append(feat(rows(o)))
    G = [gold(o) for o in H[s]]
    A = {k: np.array([score(fn(n, f), g) for (n, f), g in zip(F, G)]) for k, fn in (('every number', by_all), ('rules', by_rules), ('model', by_model))}
    ok = A['model'][A['model'][:, 5] == 1]; ok = ok[~np.isnan(ok[:, 3])]
    gold_read = np.mean([sum((Counter(n.v.round(2)) & Counter(g[0])).values()) / max(len(g[0]), 1) for (n, f), g in zip(F, G) if g[0]])
    out[s] = {'n': len(T), 'every number F1': round(f1(A['every number']), 3), 'rules F1': round(f1(A['rules']), 3), 'model F1': ci(A['model']), 'model minus rules': ci(A['model'], A['rules']),
              'all prices right': round(float(np.nanmean(A['model'][:, 3])), 3), 'total right': round(float(np.nanmean(A['model'][:, 4])), 3),
              'adds up': int(A['model'][:, 5].sum()), 'adds up and every price right': f'{int(ok[:, 3].sum())}/{len(ok)}',
              'gold item prices Tesseract read at all': round(float(gold_read), 3)}
    print(s, json.dumps(out[s]))
json.dump(out, open(os.path.join(here, f'{ENGINE}_results.json'), 'w'), indent=1)
