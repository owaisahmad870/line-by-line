"""Cut the example cats out of their openly licensed photos with the same SlimSAM model the browser uses.
Run from D:/Pet/app:  python -X utf8 tools/make_example_cutouts.py [--sheet]"""
import sys, numpy as np, onnxruntime as o
from PIL import Image, ImageEnhance, ImageFilter
enc = o.InferenceSession('vendor/sam/encoder.onnx'); dec = o.InferenceSession('vendor/sam/decoder.onnx')
# name: (photo, tap points on the animal, mask choice 0-2 picked by eye from the --sheet preview)
CATS = {'milo': ('examples/photos/milo-src.jpg', [(330, 330), (720, 340)], 1),
        'comel': ('examples/photos/comel-src.jpg', [(230, 640), (520, 520)], 0)}

def masks(path, pts):
    im = Image.open(path).convert('RGB'); W, H = im.size; k = 1024 / max(W, H); w, h = round(W * k), round(H * k)
    x = np.zeros((1024, 1024, 3), np.float32); x[:h, :w] = (np.asarray(im.resize((w, h), Image.BILINEAR), np.float32) / 255 - [.485, .456, .406]) / [.229, .224, .225]
    e, pe = enc.run(None, {'pixel_values': x.transpose(2, 0, 1)[None].astype(np.float32)})
    iou, m = dec.run(None, {'input_points': np.array([[[[a * k, b * k] for a, b in pts]]], np.float32), 'input_labels': np.ones((1, 1, len(pts)), np.int64), 'image_embeddings': e, 'image_positional_embeddings': pe})
    out = []
    for j in range(3):
        big = np.asarray(Image.fromarray(m[0, 0, j].astype(np.float32)).resize((1024, 1024), Image.BICUBIC))[:h, :w]
        A = Image.fromarray((np.clip(big * 1.5 + .5, 0, 1) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(.8))
        out.append((im, A))
    return out

def polish(im, A):
    """Gentle contrast and colour, cut to the animal, at most 700 px wide."""
    im = ImageEnhance.Color(ImageEnhance.Contrast(im).enhance(1.06)).enhance(1.08)
    r = im.copy(); r.putalpha(A); r = r.crop(A.point(lambda v: 255 if v > 128 else 0).getbbox()); r.thumbnail((700, 700), Image.LANCZOS)
    return r

if '--sheet' in sys.argv:
    sheet = Image.new('RGB', (1500, 900), (191, 224, 210))
    for r, (name, (p, pts, _)) in enumerate(CATS.items()):
        for j, (im, A) in enumerate(masks(p, pts)):
            t = polish(im, A); t.thumbnail((480, 400)); sheet.paste(t, (10 + j * 500, 20 + r * 450), t)
    sheet.save('tools/cutout_sheet.jpg', quality=85); print('tools/cutout_sheet.jpg')
else:
    for name, (p, pts, j) in CATS.items():
        im, A = masks(p, pts)[j]; t = polish(im, A); t.save(f'examples/photos/{name}.webp', quality=86); print(name, t.size)
