"""bill_reader.py (# %% cells) -> bill_reader.ipynb for Kaggle. Run: python notebook/to_ipynb.py"""
import json, os, re
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, 'bill_reader.py'), encoding='utf-8').read()
cells = []
for part in re.split(r'^# %%', src, flags=re.M)[1:]:
    head, _, body = part.partition('\n')
    if '[markdown]' in head:
        text = '\n'.join(l[2:] if l.startswith('# ') else l.lstrip('#') for l in body.strip('\n').splitlines())
        cells.append({'cell_type': 'markdown', 'metadata': {}, 'source': text.splitlines(True)})
    else:
        cells.append({'cell_type': 'code', 'metadata': {}, 'execution_count': None, 'outputs': [], 'source': body.strip('\n').splitlines(True)})
nb = {'cells': cells, 'metadata': {'kernelspec': {'name': 'python3', 'display_name': 'Python 3', 'language': 'python'}, 'language_info': {'name': 'python'}}, 'nbformat': 4, 'nbformat_minor': 4}
json.dump(nb, open(os.path.join(here, 'bill_reader.ipynb'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
assert sum(c['cell_type'] == 'code' for c in cells) >= 8, 'cells lost in conversion'
print(len(cells), 'cells')
