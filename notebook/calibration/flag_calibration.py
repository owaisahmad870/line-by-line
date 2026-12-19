"""Does the "reader was not sure" flag point at the wrong lines? (see PREREG.md)
Run from D:\\Pet: python -X utf8 notebook/calibration/flag_calibration.py"""
import json, os, re
from collections import Counter
import numpy as np, pandas as pd
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..')
cells = re.split(r'^# %%.*$', open(os.path.join(here, '..', 'bill_reader.py'), encoding='utf-8').read(), flags=re.M)
exec(next(c for c in cells if 'def money(' in c))                        # the reader
exec(next(c for c in cells if 'def by_rules(' in c).split('RES = {}')[0])  # gold, tab
exec(next(c for c in cells if 'def walk(' in c).split('mine = export')[0]) # the browser's tree walker
H = json.load(open(os.path.join(root, 'data', 'bill_outputs', 'cord_human_words.json'), encoding='utf-8'))
served = json.load(open(os.path.join(root, 'app', 'vendor', 'bill', 'bill_model.json'), encoding='utf-8'))

def lines(split):
    """One row per read item line: receipt, value, sure, conf, wrong. Plus the count of missed gold lines."""
    T = json.load(open(os.path.join(root, 'data', 'cord_photos', f'ppocr_{split}.json'), encoding='utf-8'))
    G = [gold(o)[0] for o in tab(H[split])]; assert len(T) == len(G)
    out, missed = [], 0
    for r, (o, g) in enumerate(zip(T, G)):
        n, f = feat(rows(pd.DataFrame(o or [dict(t='-', x0=0., x1=1., y=0., h=1., conf=100.)])))
        if not len(n): missed += len(g); continue
        s = walk(served, f.values); s = np.exp(s - s.max(1, keepdims=True)); s = s / s.sum(1, keepdims=True)  # softmax, as app/billread.js predict()
        tag = s.argmax(1); left = Counter(g)
        assert s[:, 1].max() <= 1 + 1e-9
        for i in np.flatnonzero(tag == 1):
            v = round(float(n.v.iloc[i]), 2); ok = left[v] > 0; left[v] -= ok
            out.append(dict(r=r, v=v, sure=float(s[i, 1]), conf=float(n['conf'].iloc[i]) if 'conf' in n else 100., wrong=not ok))
        missed += sum(c for c in left.values() if c > 0)
    d = pd.DataFrame(out); d['S_model'] = d.sure; d['S_ocr'] = d.conf / 100; d['S_min'] = np.minimum(d.sure, d.conf / 100)
    return d, missed

def flagged(d, score, thr): return d[score] < thr
def rates(d, m): return float(m.mean()), float((m & d.wrong).sum() / max(d.wrong.sum(), 1))
def pick(d, score, cap=.30):
    """Largest threshold whose flag rate is at most cap (flag = score < threshold)."""
    best = 0.
    for thr in np.unique(np.r_[d[score].values, 1.0001]):
        if (d[score] < thr).mean() <= cap: best = max(best, float(thr))
    return best

V, mv = lines('validation'); T, mt = lines('test')
R = {'n lines (val, test)': [len(V), len(T)], 'wrong lines (val, test)': [int(V.wrong.sum()), int(T.wrong.sum())], 'missed gold lines, not flaggable (val, test)': [mv, mt]}
hand = lambda d: (d.sure < .8) | (d.conf < 70)
R['hand rule sure<0.8 or conf<70: flag rate, catch rate (val)'] = [round(x, 3) for x in rates(V, hand(V))]
R['hand rule sure<0.8 or conf<70: flag rate, catch rate (test)'] = [round(x, 3) for x in rates(T, hand(T))]
curve = {}
for sc in ('S_model', 'S_ocr', 'S_min'):
    curve[sc] = {}
    for fr in np.arange(.05, .51, .05):
        k = int(round(fr * len(T))); idx = T[sc].rank(method='first').values <= k
        curve[sc][f'{fr:.2f}'] = round(float((idx & T.wrong).sum() / max(T.wrong.sum(), 1)), 3)
R['test risk-coverage (catch rate at flag rate)'] = curve
thr = {sc: pick(V, sc) for sc in ('S_model', 'S_ocr', 'S_min')}
val_catch = {sc: rates(V, flagged(V, sc, thr[sc]))[1] for sc in thr}
best = max(('S_model', 'S_min'), key=lambda sc: val_catch[sc])  # chosen on validation
R['thresholds from validation'] = {sc: round(t, 4) for sc, t in thr.items()}
R['validation catch at those thresholds'] = {sc: round(c, 3) for sc, c in val_catch.items()}
R['best score (chosen on validation)'] = best
for sc in thr: R[f'test {sc} at val threshold: flag rate, catch rate'] = [round(x, 3) for x in rates(T, flagged(T, sc, thr[sc]))]
# paired bootstrap over receipts: catch(best) - catch(S_ocr) on test
rec = np.array(sorted(T.r.unique())); rng = np.random.default_rng(0); fb, fo = flagged(T, best, thr[best]).values, flagged(T, 'S_ocr', thr['S_ocr']).values
w = T.wrong.values; by = {r: np.flatnonzero(T.r.values == r) for r in rec}; diffs = []
for _ in range(2000):
    I = np.concatenate([by[r] for r in rng.choice(rec, len(rec))]); ww = w[I]
    if ww.sum(): diffs.append((fb[I] & ww).sum() / ww.sum() - (fo[I] & ww).sum() / ww.sum())
lo, hi = np.percentile(diffs, [2.5, 97.5])
fr, ca = rates(T, flagged(T, best, thr[best])); ca_o = rates(T, flagged(T, 'S_ocr', thr['S_ocr']))[1]
R['test catch(best) - catch(S_ocr) [95% CI]'] = [round(ca - ca_o, 3), [round(float(lo), 3), round(float(hi), 3)]]
R['pass mark (flag<=30% AND catch>=80% AND CI of diff vs OCR above 0)'] = bool(fr <= .30 and ca >= .80 and lo > 0)
print(json.dumps(R, indent=1)); json.dump(R, open(os.path.join(here, 'flag_results.json'), 'w'), indent=1)
