# OMR engine tests

Used to make the engine read new OMR designs without learning them first.

- `gen.py`: makes random, realistic OMR sheets (A4, 300 dpi) and fills them with known answers. The sheets have name and roll-number grids, letters or digits inside bubbles, oval and dotted bubbles, header bars, stripes, two rows of blocks and different print colours. Each sheet is then made to look like a phone photo (tilt, perspective, shadow, blur, coloured table). `python3 gen.py 0 120` writes `imgs/g000.jpg …` and `truth2.json`.
- `fill.py`: the phone-photo effects (also fills sheets cut from screenshots).
- `score.py`: runs the engine (`run.html` + `engine.js`) in a headless browser on every sheet and counts: exact, flagged for checking, layout not found, and **silent** (a wrong answer given without any warning). Silent must stay 0.
- `reg2.py`: compares the old and new engine on real Vidya Kunj photos.

Results when the engine was changed (Dec 2026):

| Set | Old engine | New engine | Silent wrong |
|---|---|---|---|
| 120 generated sheets | 42 | 92 | 0 |
| 120 new generated sheets (never used while tuning) | 38 | 97 | 0 |
| 40 real Vidya Kunj photos | 40 | 40 | 0 |
