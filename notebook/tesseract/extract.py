"""CORD parquet -> photos scaled as the app scales them (longest side at most 1600 px). Run: python -I notebook/tesseract/extract.py D:/Pet/data/cord_photos"""
import io, json, sys, os
import pandas as pd
from PIL import Image
root = sys.argv[1]
for s in ('validation', 'test'):
    df = pd.read_parquet(os.path.join(root, f'{s}.parquet')); os.makedirs(os.path.join(root, s), exist_ok=True)
    for i, r in df.iterrows():
        im = Image.open(io.BytesIO(r['image']['bytes'])).convert('RGB'); k = min(1, 1600 / max(im.size))
        if k < 1: im = im.resize((round(im.width * k), round(im.height * k)), Image.BILINEAR)  # canvas drawImage, like toCanvas()
        im.save(os.path.join(root, s, f'{i:03d}.png'))
    gt = [json.loads(g) for g in df['ground_truth']]
    first = gt[0]['valid_line'][0]['words'][0]['text']
    print(s, len(df), 'photos; first word', first)
