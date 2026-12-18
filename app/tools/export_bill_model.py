"""Train the 9-tag bill model exactly as research/sumcheck_local.py does (CORD photo words, train split),
export it for the browser, and write parity fixtures from research/billread.py.
Run from D:/Pet:  python -X utf8 app/tools/export_bill_model.py"""
import json, sys
import numpy as np, pandas as pd
from lightgbm import LGBMClassifier
sys.path.insert(0, 'research')
from billread import TAGS, feat, read, rows, sums_up  # research code, imported read-only

O = json.load(open('data/bill_outputs/cord_ocr_words.json'))
tags = lambda n: n.c.map({k: i for i, k in enumerate(TAGS)}).fillna(0).astype(int).values
F = [feat(rows(pd.DataFrame(o))) for o in O['train']]; ok = [(n, f) for n, f in F if len(n)]
m = LGBMClassifier(n_estimators=200, learning_rate=.05, num_leaves=15, min_child_samples=20, verbose=-1, random_state=0)
m.fit(pd.concat([f for _, f in ok]), np.concatenate([tags(n) for n, _ in ok]))
b = m.booster_; b.save_model('app/tools/bill_model.txt'); d = b.dump_model()

def flat(t):
    """One tree as arrays: nodes [feature, threshold, left, right, default_left, missing], leaves; a child < 0 is leaf ~child."""
    nodes, leaves = [], []
    def go(x):
        if 'leaf_value' in x: leaves.append(x['leaf_value']); return ~(len(leaves) - 1)
        i = len(nodes); nodes.append(None)
        l, r = go(x['left_child']), go(x['right_child'])
        nodes[i] = [x['split_feature'], x['threshold'], l, r, int(x['default_left']), {'None': 0, 'Zero': 1, 'NaN': 2}[x['missing_type']]]
        assert x['decision_type'] == '<='
        return i
    root = go(t['tree_structure'])
    return {'nodes': nodes, 'leaves': leaves, 'root': root}
out = {'classes': d['num_class'], 'features': d['feature_names'], 'trees': [flat(t) for t in d['tree_info']], 'tags': TAGS,
       'source': 'LightGBM, 200 trees, 15 leaves, CORD v2 (CC BY 4.0) photo words, train split; see research/sumcheck_local.py'}
json.dump(out, open('app/vendor/bill/bill_model.json', 'w'), separators=(',', ':'))

# Parity fixtures: the first 60 receipts of the validation split, as the browser would see them.
fx = []
for o in O['validation'][:60]:
    w = pd.DataFrame(o)[['t', 'x0', 'x1', 'y', 'h']]
    n, f = feat(rows(w.copy()))
    if len(n):
        p = m.predict_proba(f); tag = p.argmax(1); bill = read(n, tag, float(n.v.round(2).iloc[p[:, 2].argmax()]))
    else: p, tag, bill = np.zeros((0, 9)), np.zeros(0, int), dict(items=[], total=0.)
    fx.append({'words': w.to_dict('records'), 'feat': f.round(10).values.tolist(), 'prob': p.round(10).tolist(), 'tag': tag.tolist(), 'bill': bill, 'sums_up': bool(len(n) and sums_up(bill))})
json.dump(fx, open('app/tools/parity_fixtures.json', 'w'))
print('trees', len(out['trees']), 'features', len(out['features']), 'fixtures', len(fx))
