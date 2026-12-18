"""Draw made-up example vet bills as phone-style photos (no real clinic, no real data).
Run from D:/Pet/app:  python -X utf8 tools/make_example_bills.py"""
import random
from PIL import Image, ImageDraw, ImageFilter, ImageFont
F = 'C:/Windows/Fonts/'
font = lambda n, s: ImageFont.truetype(F + n, s)
BILLS = {
    'bobo': ('Bobo', 'INV-20417', [('Consultation', 60), ('Blood test', 95), ('X-ray (2 views)', 180), ('Drip fluids', 120), ('Antibiotics 7 days', 38.5)]),
    'milo': ('Milo', 'INV-20388', [('Check-up', 50), ('Cleaning the cut', 85), ('Stitches', 180), ('Bandage', 35), ('Medicine', 45), ('Last check before home', 60)]),
    'comel': ('Comel', 'INV-20391', [('Check-up', 50), ('Vaccines', 50), ('Spaying', 120), ('Flea treatment', 25)]),
}
for key, (name, no, lines) in BILLS.items():
    r = random.Random(key); W, H = 1100, 560 + 70 * len(lines)
    p = Image.new('RGB', (W, H), (252, 251, 247)); d = ImageDraw.Draw(p)
    d.text((70, 60), 'EXAMPLE ANIMAL CLINIC', font=font('arialbd.ttf', 46), fill=(30, 30, 40))
    d.text((70, 120), 'Made-up clinic for a demo. Not a real bill.', font=font('arial.ttf', 26), fill=(90, 90, 100))
    d.text((70, 190), f'Invoice {no}', font=font('arial.ttf', 32), fill=(30, 30, 40))
    d.text((70, 235), f'Patient: {name} (cat)', font=font('arial.ttf', 32), fill=(30, 30, 40))
    d.line((70, 300, W - 70, 300), fill=(40, 40, 40), width=3)
    d.text((70, 315), 'Item', font=font('arialbd.ttf', 30), fill=(30, 30, 40)); d.text((W - 230, 315), 'RM', font=font('arialbd.ttf', 30), fill=(30, 30, 40))
    y = 380
    for item, amt in lines:
        d.text((70, y), item, font=font('arial.ttf', 34), fill=(25, 25, 35))
        s = f'{amt:,.2f}'; tw = d.textlength(s, font=font('arial.ttf', 34)); d.text((W - 70 - tw, y), s, font=font('arial.ttf', 34), fill=(25, 25, 35)); y += 70
    d.line((70, y, W - 70, y), fill=(40, 40, 40), width=2); y += 20
    s = f'{sum(a for _, a in lines):,.2f}'; f2 = font('arialbd.ttf', 38); tw = d.textlength(s, font=f2)
    d.text((70, y), 'TOTAL', font=f2, fill=(20, 20, 30)); d.text((W - 70 - tw, y), s, font=f2, fill=(20, 20, 30))
    # photo look: on a table, slightly turned, uneven light, a little blur
    bg = Image.new('RGB', (W + 260, H + 300), (96, 84, 72)); bg.paste(p.rotate(r.uniform(-2.5, 2.5), expand=True, fillcolor=(96, 84, 72)), (120, 140))
    shade = Image.linear_gradient('L').resize(bg.size).rotate(r.choice([30, -40])).point(lambda v: 205 + v // 5)
    bg = Image.composite(bg, Image.new('RGB', bg.size, (0, 0, 0)), shade).filter(ImageFilter.GaussianBlur(0.8))
    bg.convert('RGB').save(f'examples/{key}-bill.jpg', quality=82)
    print(key, bg.size)
