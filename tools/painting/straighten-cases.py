# Straighten the monitor cases in the desert computers plane. The painting's outlines wander a few px, which the cover zoom
# magnifies into a visible wobble — but it is a computer, so its sides and top must read as ruler-straight.
#
# The rule that keeps this safe (an earlier version rebuilt whole rectangular slabs and clipped the baked contact shadows
# into hard-edged blocks): a pixel may only change if ALL of these hold —
#   * it is within BAND px of the fitted outline (nothing far from the edge is ever touched),
#   * it is solid, empty, or within 4 px of solid (the silhouette's own anti-aliased rim) — a half-transparent pixel
#     further out is the baked contact shadow, and the shadow is never edited,
#   * it is above the foot, where the case flares out to meet its base (detected per case, not guessed),
#   * and if it is solid, it sits no more than TRIM px outside the line (a wobble, not a structural flare).
# New alpha = the anti-aliased coverage of the fitted line. Colour for pixels that
# gain alpha comes from the nearest original case pixel, so a filled hollow is case-coloured, never dune-coloured.
#
# usage: python tools/painting/straighten-cases.py <in.webp> <out.webp> [--check]
import sys, numpy as np
from PIL import Image
from scipy.ndimage import label, binary_dilation, distance_transform_edt

Image.MAX_IMAGE_PIXELS = None
src, out = sys.argv[1], sys.argv[2]
CHECK = '--check' in sys.argv
BAND, TRIM, EDGE_OK = 16.0, 14.0, 5.0

im = np.asarray(Image.open(src).convert('RGBA')).astype(np.float32)
rgb, a0 = im[..., :3].copy(), im[..., 3]
newa = a0.copy()
solid = a0 > 200
nearcase = binary_dilation(a0 >= 250, iterations=4)   # the silhouette's own anti-aliased rim; beyond it a half-transparent pixel is shadow
lab, _ = label(solid)
sizes = np.bincount(lab.ravel()); sizes[0] = 0
blobs = [(k, *np.where(lab == k)) for k in np.argsort(sizes)[::-1][:6] if sizes[k] > 40000]
cases = sorted([(k, ys.min(), ys.max(), xs.min(), xs.max()) for k, ys, xs in blobs], key=lambda c: c[1])[:3]
cases.sort(key=lambda c: c[3])

def fit(u, v):   # the line through the two ends of the run (medians of the outer eighths): it meets what it must meet
    n = max(8, len(u) // 8)
    u0, v0 = np.median(u[:n]), np.median(v[:n]); u1, v1 = np.median(u[-n:]), np.median(v[-n:])
    p = (v1 - v0) / (u1 - u0) if u1 != u0 else 0.0
    return p, v0 - p * u0

changed = [0]
for k, y0, ymax, bx0, bx1 in cases:
    m = lab == k
    # the case ends where the blob suddenly widens: that is the keyboard below it
    wid = np.array([(np.where(m[y])[0].max() - np.where(m[y])[0].min()) if m[y].any() else 0 for y in range(y0, ymax + 1)])
    ref = np.median(wid[40:160]); yb = y0 + 40
    while yb < ymax and wid[yb - y0] < ref * 1.10: yb += 1
    y1 = yb - 1

    rows = np.arange(y0 + 40, y1 - 40)
    xl = np.array([np.where(m[y])[0].min() for y in rows]); xr = np.array([np.where(m[y])[0].max() for y in rows])
    xc0, xc1 = int(np.median(xl)), int(np.median(xr))
    cols = np.arange(xc0 + 40, xc1 - 40)
    yt = np.array([np.where(m[y0:y1 + 1, x])[0].min() + y0 for x in cols])
    pl, ql = fit(rows, xl); pr, qr = fit(rows, xr); pt, qt = fit(cols, yt)

    # the straight run stops above the flaring foot: the lowest row whose edges still track their lines
    dev = np.maximum(np.abs(xl - (pl * rows + ql)), np.abs(xr - (pr * rows + qr)))
    ok = np.where(dev < EDGE_OK)[0]
    run_to = (rows[ok[-1]] if len(ok) else y0 + 40) - 8

    # Only the three STRAIGHT runs are rebuilt; the painted corners are left exactly as they are (a synthetic radius does
    # not match the painting's and shows as a bitten-out corner). Each run stops CORNER px short of its ends and fades into
    # the original edge over TAPER px, so the straight part meets the round part without a step.
    CORNER, TAPER = 70, 30
    def straighten(axis_lo, axis_hi, line_of, inside_sign, along_is_row):
        lo, hi = axis_lo + CORNER, axis_hi - CORNER
        if hi - lo < 2 * TAPER: return
        for t in range(int(lo), int(hi) + 1):
            edge = line_of(t)
            c0, c1 = int(np.floor(edge - BAND)), int(np.ceil(edge + BAND))
            if along_is_row:
                if t > run_to: continue
                oa = a0[t, c0:c1 + 1]; na = newa[t, c0:c1 + 1]; coord = np.arange(c0, c1 + 1)
            else:
                oa = a0[c0:c1 + 1, t]; na = newa[c0:c1 + 1, t]; coord = np.arange(c0, c1 + 1)
            d = (coord - edge) * inside_sign                      # +ve inside the case
            cov = np.clip(d + 0.5, 0, 1) * 255
            nc = nearcase[t, c0:c1 + 1] if along_is_row else nearcase[c0:c1 + 1, t]
            edit = ((oa >= 250) | (oa <= 10) | nc) & ((oa <= 10) | (d >= -TRIM))
            w = min(1.0, (t - lo) / TAPER, (hi - t) / TAPER)      # fade in and out at the ends of the run
            target = oa + (cov - oa) * w
            na[...] = np.where(edit, target, na)
            changed[0] += int((np.abs(na - oa) > 1).sum())
    straighten(y0, y1, lambda y: pl * y + ql, +1, True)           # left side: inside is +x
    straighten(y0, y1, lambda y: pr * y + qr, -1, True)           # right side: inside is -x
    straighten(xc0, xc1, lambda x: pt * x + qt, +1, False)        # top: inside is +y

# colour for pixels that gained alpha: the nearest pixel that was already case
gained = (newa > 40) & (a0 <= 40)
if gained.any():
    idx = distance_transform_edt(~(a0 >= 250), return_distances=False, return_indices=True)
    rgb = np.where(gained[..., None], rgb[idx[0], idx[1]], rgb)

# ---- the guarantees this script makes, checked rather than hoped for
shadow = (a0 > 20) & (a0 < 200) & (distance_transform_edt(~(a0 >= 250)) > 6)   # shadow away from any silhouette
hurt = int((np.abs(newa - a0) > 1)[shadow].sum())
assert hurt == 0, f'the contact shadow was modified in {hurt} px — refusing to write'
lost = int(((a0 >= 250) & (newa <= 10)).sum())
print(f'cases {len(cases)} · edge px rewritten {changed[0]} · solid px trimmed {lost} · shadow px touched {hurt}')
if CHECK: sys.exit(0)
Image.fromarray(np.dstack([rgb, newa]).clip(0, 255).astype(np.uint8), 'RGBA').save(out, quality=95, method=6, exact=True)
print('ok', out)
