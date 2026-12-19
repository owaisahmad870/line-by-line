"""Policy E (rules fallback when the model reading does not add up) vs D (see PREREG.md).
Run from D:\\Pet: python -X utf8 notebook/fallback/fallback.py"""
import json, os, re
from collections import Counter
import numpy as np, pandas as pd
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..')
cells = re.split(r'^# %%.*$', open(os.path.join(here, '..', 'bill_reader.py'), encoding='utf-8').read(), flags=re.M)
exec(next(c for c in cells if 'def money(' in c))
exec(next(c for c in cells if 'def by_rules(' in c).split('RES = {}')[0])
exec(next(c for c in cells if 'def walk(' in c).split('mine = export')[0])
H = json.load(open(os.path.join(root, 'data', 'bill_outputs', 'cord_human_words.json'), encoding='utf-8'))
served = json.load(open(os.path.join(root, 'app', 'vendor', 'bill', 'bill_model.json'), encoding='utf-8'))
def by_served(n, f):
    if not len(n): return read(n, np.array([]), 0.)
    s = walk(served, f.values); return read(n, s.argmax(1), float(n.v.round(2).iloc[s[:, 2].argmax()]))
def wrong(b, g): return Counter(b['items']) != Counter(g[0])
def nlines(b, g): m, x = Counter(g[0]) - Counter(b['items']), Counter(b['items']) - Counter(g[0]); return sum(m.values()) + sum(x.values())

R = {}
for s in ('validation', 'test'):
    T = json.load(open(os.path.join(root, 'data', 'cord_photos', f'ppocr_{s}.json'), encoding='utf-8')); G = [gold(o) for o in tab(H[s])]; assert len(T) == len(G)
    rec = {'D': [], 'E': []}
    for o, g in zip(T, G):
        n, f = feat(rows(pd.DataFrame(o or [dict(t='-', x0=0., x1=1., y=0., h=1., conf=100.)])))
        m, r = by_served(n, f), by_rules(n, f)
        rec['D'].append((m, not sums_up(m)))
        rec['E'].append((m, False) if sums_up(m) else (r, False) if sums_up(r) else (m, True))
    out = {}
    for k, L in rec.items():
        held = np.array([h for _, h in L]); bad = np.array([wrong(b, g) for (b, _), g in zip(L, G)])
        out[k] = dict(held=held, posted_wrong=bad & ~held, lines=sum(nlines(b, g) for (b, h), g in zip(L, G) if not h),
                      f1=round(f1(np.array([score(b, g) for (b, _), g in zip(L, G)], float)), 3))
    k = 100 / len(G)
    r = {p: {'bills posted with a wrong amount': round(k * v['posted_wrong'].sum(), 1), 'bills held': round(k * v['held'].sum(), 1),
             'wrong item lines posted': round(k * v['lines'], 1), 'item-price F1 of reading shown': v['f1']} for p, v in out.items()}
    I = np.random.default_rng(0).integers(0, len(G), (2000, len(G)))
    for name, key in (('held', 'held'), ('posted wrong', 'posted_wrong')):
        d = out['E'][key].astype(float) - out['D'][key].astype(float); bs = 100 * d[I].mean(1)
        r[f'E minus D, bills {name} per 100 [95% CI]'] = [round(100 * d.mean(), 1), [round(float(np.percentile(bs, 2.5)), 1), round(float(np.percentile(bs, 97.5)), 1)]]
    r['n bills'] = len(G)
    if s == 'test':
        e, dd = r['E']['bills posted with a wrong amount'], r['D']['bills posted with a wrong amount']
        r['pass mark (held CI < 0 AND E wrong <= 10 AND E wrong <= D + 2)'] = bool(r['E minus D, bills held per 100 [95% CI]'][1][1] < 0 and e <= 10 and e <= dd + 2)
    R[s] = r
print(json.dumps(R, indent=1)); json.dump(R, open(os.path.join(here, 'fallback_results.json'), 'w'), indent=1)
