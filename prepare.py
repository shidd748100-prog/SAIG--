"""Generate the offline illustration library from the site manifest."""
import json
from pathlib import Path
from art import render
ROOT=Path(__file__).resolve().parent
if __name__=='__main__':
    points=json.loads((ROOT/'public'/'points.json').read_text('utf-8-sig'))
    (ROOT/'samples').mkdir(exist_ok=True)
    for p in points:
        for variant in ('reference','match','wrong'):
            render(p,variant).convert('RGB').save(ROOT/'samples'/f"{p['id']}-{variant}.jpg", quality=91)
    print(f"Generated {len(points)} sets")

