"""Erzeugt alle 6 realistisch-stilisierten BotW-Abenteurer-Tierhelden (1:3 Proportionen):
hero_fox.glb, hero_bear.glb, hero_rabbit.glb, hero_frog.glb, hero_owl.glb, hero_penguin.glb."""

import math
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import bpy
import bmesh
from mathutils import Vector

from common import (
    clear_scene,
    make_mat,
    make_empty,
    link_mesh,
    make_box,
    make_sphere,
    make_lathe,
    make_tube,
    join_by_parent_and_material,
    export_glb,
    render_turntable,
)


def catmull_rom(pts, steps_per_seg=4):
    p = [Vector(pts[0])] + [Vector(x) for x in pts] + [Vector(pts[-1])]
    out = []
    for i in range(1, len(p) - 2):
        p0, p1, p2, p3 = p[i - 1], p[i], p[i + 1], p[i + 2]
        for s in range(steps_per_seg):
            t = s / steps_per_seg
            t2, t3 = t * t, t * t * t
            v = 0.5 * (
                (2 * p1)
                + (-p0 + p2) * t
                + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
            )
            out.append(v)
    out.append(Vector(pts[-1]))
    return out


def interp_list(vals, total_len):
    out = []
    n = len(vals) - 1
    for i in range(total_len):
        f = (i / max(1, total_len - 1)) * n
        idx = min(n - 1, int(f))
        t = f - idx
        a, b = vals[idx], vals[idx + 1]
        if isinstance(a, tuple):
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        else:
            out.append(a + (b - a) * t)
    return out


# ------------------------------------------------------------------ Realistische Tier-Paletten

HERO_SPECS = {
    "fox": {
        "fur": 0xC85A20,       # Natürliches Rotfuchs-Kupferorange
        "light": 0xF4E6CF,     # Warmes Cremeweiß (Wangen, Brust, Schwanzspitze)
        "dark": 0x241812,      # Tiefbraune Ohrspitzen & Nase
        "inner": 0xE6C6A4,     # Innenohr-Fell
        "iris": 0xC98220,      # Lebendiges Fuchs-Bernstein
        "tunic": 0x267F94,     # BotW Champion-Blaugrün
        "scarf": 0xB83C38,     # Gedämpftes Abenteuer-Karmesin
    },
    "bear": {
        "fur": 0x6E472B,       # Sattes Waldbären-Braun
        "light": 0xC8A379,     # Warme Bärenschnauze
        "dark": 0x231710,
        "inner": 0x9C7552,
        "iris": 0x7A4B22,
        "tunic": 0x3A7452,     # Waldgrün
        "scarf": 0xC67B2E,
    },
    "rabbit": {
        "fur": 0xCFC5B8,       # Natürliches Feldhasen-Sandgrau
        "light": 0xF7F1E8,
        "dark": 0x3D2B24,
        "inner": 0xDFABA5,
        "iris": 0x965838,
        "tunic": 0x2E8092,
        "scarf": 0xC24C4C,
    },
    "frog": {
        "fur": 0x4E9444,       # Natürliches Laubfrosch-Smaragd
        "light": 0xD2E2A8,
        "dark": 0x1E3D1C,
        "inner": 0x94C476,
        "iris": 0xDCA024,      # Goldene Froschaugen
        "tunic": 0x2F7A8C,
        "scarf": 0xD46838,
    },
    "owl": {
        "fur": 0x7E5C3E,       # Gefiedertes Waldkauz-Braun
        "light": 0xEFE2CC,     # Heller Gesichtsschleier
        "dark": 0x2C1E14,
        "inner": 0xC89B42,     # Schnabelfarbe
        "iris": 0xE2A426,      # Leuchtendes Eulen-Gold
        "tunic": 0x326D7E,
        "scarf": 0xA83E3A,
    },
    "penguin": {
        "fur": 0x253244,       # Tiefes Schiefer-Marineblau
        "light": 0xF2F3F5,
        "dark": 0x161D28,
        "inner": 0xE08424,     # Schnabelfarbe
        "iris": 0x446888,
        "tunic": 0x2B7E96,
        "scarf": 0xC9403C,
    },
}


# ------------------------------------------------------------------ Realistische Abenteurer-Rüstung / Körper (1:3.3)

def make_realistic_boot(name, mat_leather, mat_cuff, mat_sole, mat_gold, parent):
    """Schlanker, realistisch geformter Hylian-Lederstiefel mit Absatz, Schaft und Stulpe."""
    # Geformter Fußteil (Fußrücken + schlanke Spitze nach -Y)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=14, radius=0.095)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        x *= 0.90
        y *= 1.85
        z *= 0.85
        # Schmalere Spitze vorne (-Y)
        if y < -0.02:
            t = min(1.0, (-y - 0.02) / 0.16)
            x *= 1.0 - 0.24 * t
            z *= 1.0 - 0.30 * t
            z += 0.015 * (t ** 1.8)
        # Flache Unterseite
        if z < -0.055:
            z = -0.055 + (z + 0.055) * 0.2
        v.co = Vector((x, y - 0.055, z - 0.31))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh(f"{name}_foot", bm, mat_leather, parent=parent, smooth=True, uv_scale=3.2)

    # Profilierte Stiefelsohle mit leichtem Absatz
    bm_s = bmesh.new()
    bmesh.ops.create_uvsphere(bm_s, u_segments=20, v_segments=10, radius=0.098)
    for v in bm_s.verts:
        x, y, z = v.co.x * 0.94, v.co.y * 1.90, v.co.z * 0.22
        if y < -0.02:
            x *= 1.0 - 0.22 * min(1.0, (-y - 0.02) / 0.17)
        v.co = Vector((x, y - 0.055, z - 0.352))
    bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
    link_mesh(f"{name}_sole", bm_s, mat_sole, parent=parent, smooth=True, uv_scale=3.5)

    # Hoher geschwungener Stiefelschaft (bis knapp unter das Knie)
    make_lathe(
        f"{name}_shaft",
        [
            (0.0, -0.32),
            (0.072, -0.31),
            (0.068, -0.22),  # Knöchel verjüngt
            (0.080, -0.11),  # Wade
            (0.086, -0.05),
            (0.0, -0.04),
        ],
        segs=20,
        mat=mat_leather,
        parent=parent,
    )
    # Umgeschlagene Wildleder-Stulpe + geschlossener Übergang zur Hose (keine Lücke!)
    make_lathe(
        f"{name}_cuff",
        [(0.0, -0.095), (0.080, -0.095), (0.098, -0.082), (0.102, -0.022), (0.082, -0.012), (0.0, -0.012)],
        segs=20,
        mat=mat_cuff,
        parent=parent,
    )
    make_box(f"{name}_buckle", size=(0.042, 0.022, 0.036), mat=mat_gold, loc=(0, -0.098, -0.055), parent=parent, bevel=0.005)


def make_realistic_tunic(mat_tunic, mat_trim, mat_shirt, parent):
    """Athletische, natürlich geschnittene BotW-Champion-Tunika mit Taille, Schultern & Faltenrock."""
    bm = bmesh.new()
    segs = 40
    # (rx, ry, z) relativ zu torso-Pivot (Hüfte bei Z = 0.72)
    levels = [
        (0.285, 0.240, -0.17),  # Wehender Tunika-Saum (über Oberschenkel)
        (0.255, 0.215, -0.06),
        (0.210, 0.178, 0.06),   # Hüfte
        (0.175, 0.148, 0.18),   # Schlanke Taille (Gürtel)
        (0.195, 0.162, 0.32),   # Rippenbogen
        (0.232, 0.185, 0.48),   # Brustkorb / Schultern
        (0.215, 0.168, 0.56),   # Schulterdach
        (0.115, 0.110, 0.62),   # Halsansatz
    ]
    rings = []
    for idx, (rx, ry, z) in enumerate(levels):
        fold_amp = 0.038 if idx == 0 else (0.020 if idx == 1 else 0.0)
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            # Organischer Faltenwurf unten am Tunikarock
            fold = 1.0 + fold_amp * (math.cos(a * 6.0) * 0.65 + math.sin(a * 4.0 + 0.5) * 0.35)
            # Leichter V-Schlitz vorne (-Y) und hinten (+Y) wie bei Link's Tunika
            front_slit = math.exp(-((a + math.pi / 2) % math.tau - math.pi) ** 2 * 4.0)
            dz = 0.045 * front_slit if idx == 0 else (0.015 * front_slit if idx == 1 else 0.0)
            # Brust leicht gewölbt nach vorne (-Y)
            y_off = -0.018 if idx == 5 else 0.0
            ring.append(bm.verts.new((math.cos(a) * rx * fold, math.sin(a) * ry * fold + y_off, z + dz)))
        rings.append(ring)

    for r in range(len(rings) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]))
    c_bot = bm.verts.new((0, 0, -0.10))
    c_top = bm.verts.new((0, 0, 0.63))
    for i in range(segs):
        j = (i + 1) % segs
        bm.faces.new((c_bot, rings[0][j], rings[0][i]))
        bm.faces.new((rings[-1][i], rings[-1][j], c_top))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("slot_tunic_body", bm, mat_tunic, parent=parent, smooth=True, uv_scale=3.0)

    # Feine goldene BotW-Borte entlang des Saums
    bm_tr = bmesh.new()
    tr_rings = []
    for z_off, rx, ry in [(-0.168, 0.290, 0.245), (-0.132, 0.281, 0.237)]:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            fold = 1.0 + 0.036 * (math.cos(a * 6.0) * 0.65 + math.sin(a * 4.0 + 0.5) * 0.35)
            front_slit = math.exp(-((a + math.pi / 2) % math.tau - math.pi) ** 2 * 4.0)
            dz = 0.044 * front_slit
            ring.append(bm_tr.verts.new((math.cos(a) * rx * fold, math.sin(a) * ry * fold, z_off + dz)))
        tr_rings.append(ring)
    for i in range(segs):
        j = (i + 1) % segs
        bm_tr.faces.new((tr_rings[0][i], tr_rings[0][j], tr_rings[1][j], tr_rings[1][i]))
    bmesh.ops.recalc_face_normals(bm_tr, faces=bm_tr.faces)
    link_mesh("tunic_gold_trim", bm_tr, mat_trim, parent=parent, smooth=True)

    # Leinen-Unterhemd Kragen
    make_lathe(
        "undershirt_collar",
        [(0.0, 0.55), (0.145, 0.56), (0.132, 0.635), (0.095, 0.665), (0.0, 0.665)],
        segs=24,
        mat=mat_shirt,
        parent=parent,
    )


def make_expressive_eye(name, side, loc, rot, iris_mat, dark_mat, shine_mat, white_mat, parent, size=0.054):
    """Realistisch-stilisierte, mandelförmige Augen mit Sklera, farbiger Iris, tiefem Blick & Glanzlicht."""
    eye = make_empty(name, loc=loc, parent=parent)
    eye.rotation_euler = rot
    # Leichtgewichtige, glatt schattierte Augen-Geometrie (spart ~3000 Tris pro Figur!)
    make_sphere(f"{name}_sclera", radius=size, scale=(1.08, 0.56, 0.96), segs=12, rings=8, mat=white_mat, parent=eye)
    make_sphere(f"{name}_iris", radius=size * 0.80, scale=(0.96, 0.44, 1.02), segs=12, rings=8, mat=iris_mat, loc=(0, -size * 0.34, 0), parent=eye)
    make_sphere(f"{name}_pupil", radius=size * 0.58, scale=(0.90, 0.36, 1.02), segs=10, rings=7, mat=dark_mat, loc=(0, -size * 0.50, 0), parent=eye)
    make_sphere(f"{name}_hl1", radius=size * 0.21, scale=(1.0, 0.45, 1.0), segs=8, rings=6, mat=shine_mat, loc=(side * size * 0.22, -size * 0.64, size * 0.22), parent=eye)
    make_sphere(f"{name}_hl2", radius=size * 0.095, scale=(1.0, 0.45, 1.0), segs=6, rings=5, mat=shine_mat, loc=(-side * size * 0.20, -size * 0.62, -size * 0.20), parent=eye)
    lid_pts = catmull_rom([
        (-size * 0.95, -size * 0.12, size * 0.24),
        (0.0, -size * 0.38, size * 0.86),
        (size * 0.95, -size * 0.12, size * 0.30),
    ], 2)
    make_tube(f"{name}_lid", lid_pts, interp_list([size * 0.10, size * 0.16, size * 0.11], len(lid_pts)), segs=6, mat=dark_mat, parent=eye)
    return eye


# ------------------------------------------------------------------ 6 Individuelle, realistisch modellierte Tierköpfe

def build_fox_head(head, mats):
    """Realistischer Rotfuchs-Kopf: schlanker Schädel, elegante lange Schnauze, Backen-Fellkragen, hohe spitze Ohren."""
    # 1. Geformter Fuchsschädel + schlanke, nach vorne (-Y) gezogene Fuchsschnauze
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=26, v_segments=18, radius=0.235)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Schlankerer, eleganterer Schädel als Chibi
        x *= 1.04
        y *= 1.08
        z *= 0.96

        # Ausgeprägte, nach hinten-außen gekämmte Fuchs-Wangenbüschel (Zootopia/BotW-Fuchs)
        cheek_z = math.exp(-((z + 0.055) / 0.085) ** 2)
        cheek_y = math.exp(-((y - 0.02) / 0.15) ** 2)
        x += math.copysign(0.095 * cheek_z * cheek_y * (abs(x) / 0.22), x)
        y += 0.03 * cheek_z * cheek_y * (abs(x) / 0.22)

        # Elegante, klar abgesetzte, lange Fuchsschnauze nach vorne (-Y)
        if y < -0.08:
            front = max(0.0, (-y - 0.08) / 0.18)
            muzzle_env = math.exp(-((z + 0.065) / 0.095) ** 2) * math.exp(-(x / 0.145) ** 2)
            # Nase lang & schlank nach vorne ziehen
            y -= 0.22 * (front ** 1.05) * muzzle_env
            z -= 0.035 * front * muzzle_env
            x *= 1.0 - 0.42 * min(1.0, front) * muzzle_env
            # Nasenrücken sanft definiert
            bridge = math.exp(-(x / 0.065) ** 2) * math.exp(-((z + 0.01) / 0.055) ** 2)
            z += 0.018 * front * bridge

        # Sanfte Augenhöhlen (Orbital-Mulden) für realistische Gesichtstiefe!
        for sx_e in (-1.0, 1.0):
            eye_sock = math.exp(-((x - sx_e * 0.105) / 0.055) ** 2) * math.exp(-((z - 0.042) / 0.052) ** 2) * max(0.0, -y / 0.18)
            y += 0.032 * eye_sock

        # Sanfte Augenbrauen-Wölbung über den Augenhöhlen
        brow = math.exp(-((abs(x) - 0.095) / 0.065) ** 2) * math.exp(-((z - 0.102) / 0.042) ** 2) * max(0.0, -y / 0.2)
        y -= 0.028 * brow

        # Schlankes Kinn
        if z < -0.16:
            z = -0.16 + (z + 0.16) * 0.55

        v.co = Vector((x, y, z))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("fox_skull", bm, mats["fur"], parent=head, smooth=True, uv_scale=4.0)

    # 2. Cremeweiße Wangen- & Unterkiefer-Zeichnung (schlank & harmonisch am Unterkiefer)
    bm_c = bmesh.new()
    bmesh.ops.create_uvsphere(bm_c, u_segments=22, v_segments=14, radius=0.185)
    for v in bm_c.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        x *= 1.24
        y *= 0.94
        z *= 0.50
        if y < -0.04:
            front = max(0.0, (-y - 0.04) / 0.15)
            m_env = math.exp(-(x / 0.13) ** 2)
            y -= 0.22 * front * m_env
            x *= 1.0 - 0.48 * min(1.0, front) * m_env
        if abs(x) > 0.15:
            tuft = min(1.0, (abs(x) - 0.15) / 0.12)
            x += math.copysign(0.062 * tuft, x)
            y += 0.04 * tuft
            z -= 0.012 * tuft
        v.co = Vector((x, y - 0.025, z - 0.095))
    bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
    link_mesh("fox_cheeks", bm_c, mats["light"], parent=head, smooth=True, uv_scale=4.0)

    # 3. Geformte feuchte dunkle Fuchsnase an der Schnauzenspitze
    make_sphere("fox_nose", radius=0.036, scale=(1.18, 0.92, 0.78), segs=16, rings=12, mat=mats["dark"], loc=(0, -0.422, -0.072), parent=head)

    # 4. Feines ruhiges Lächeln
    for s in (-1, 1):
        make_tube(
            f"fox_mouth_{s}",
            [(0.0, -0.398, -0.102), (s * 0.028, -0.378, -0.116), (s * 0.062, -0.338, -0.104)],
            [0.006, 0.007, 0.005],
            segs=8,
            mat=mats["dark"],
            parent=head,
        )

    # 5. Ausdrucksstarke mandelförmige Bernstein-Augen (frei & gut sichtbar vor der Stirn!)
    for idx, s in enumerate((-1, 1)):
        make_expressive_eye(
            f"eye_{idx}",
            s,
            loc=(s * 0.108, -0.228, 0.045),
            rot=(math.radians(5), 0, math.radians(-s * 26)),
            iris_mat=mats["iris"],
            dark_mat=mats["dark"],
            shine_mat=mats["shine"],
            white_mat=mats["white"],
            parent=head,
            size=0.054,
        )
        # Sanfte Augenbraue über dem Auge
        make_tube(
            f"fox_brow_{idx}",
            [(s * 0.062, -0.238, 0.112), (s * 0.112, -0.228, 0.128), (s * 0.162, -0.198, 0.112)],
            [0.008, 0.011, 0.007],
            segs=8,
            mat=mats["dark"],
            parent=head,
        )

    # 6. Große, elegante, spitze Fuchsohren mit dunkler Spitze & hellem Innenfell
    for name_e, s in (("ear_L", -1), ("ear_R", 1)):
        ear_root = make_empty(name_e, loc=(s * 0.145, 0.02, 0.165), parent=head)
        ear_root.rotation_euler = (math.radians(-6), math.radians(s * 20), math.radians(s * -18))

        bm_e = bmesh.new()
        rings, segs_e, h = 14, 18, 0.34
        v_rings = []
        for r in range(rings + 1):
            t = r / rings
            z = t * h
            w = 0.115 * math.pow(1.0 - t, 0.75) * (0.82 + 0.36 * math.sin(t * math.pi)) + 0.006 * (1.0 - t)
            d = 0.062 * math.pow(1.0 - t, 0.85) + 0.008
            cy = 0.032 * (t ** 1.8)
            cx = s * 0.015 * (t ** 1.9)
            ring = []
            for i in range(segs_e):
                a = (i / segs_e) * math.tau
                px = math.cos(a) * w + cx
                py = math.sin(a) * d + cy
                if math.sin(a) < 0 and 0.12 < t < 0.85:
                    py += abs(math.sin(a)) * 0.024 * math.sin(t * math.pi)
                ring.append(bm_e.verts.new((px, py, z)))
            v_rings.append(ring)
        tip_v = bm_e.verts.new((s * 0.018, 0.038, h + 0.018))
        for r in range(rings):
            for i in range(segs_e):
                j = (i + 1) % segs_e
                bm_e.faces.new((v_rings[r][i], v_rings[r][j], v_rings[r + 1][j], v_rings[r + 1][i]))
        for i in range(segs_e):
            j = (i + 1) % segs_e
            bm_e.faces.new((v_rings[-1][i], v_rings[-1][j], tip_v))
        bm_e.faces.new(list(reversed(v_rings[0])))
        bmesh.ops.recalc_face_normals(bm_e, faces=bm_e.faces)
        link_mesh(f"{name_e}_outer", bm_e, mats["fur"], parent=ear_root, smooth=True, uv_scale=4.0)

        # Schwarze Ohrspitze
        bm_t = bmesh.new()
        t_rings = []
        for r in range(7):
            t = 0.58 + (r / 6) * 0.42
            z = t * h
            w = (0.115 * math.pow(1.0 - t, 0.75) * (0.82 + 0.36 * math.sin(t * math.pi)) + 0.007 * (1.0 - t)) * 1.04
            d = (0.062 * math.pow(1.0 - t, 0.85) + 0.009) * 1.06
            cy = 0.032 * (t ** 1.8)
            cx = s * 0.015 * (t ** 1.9)
            ring = [bm_t.verts.new((math.cos(i / segs_e * math.tau) * w + cx, math.sin(i / segs_e * math.tau) * d + cy, z)) for i in range(segs_e)]
            t_rings.append(ring)
        t_top = bm_t.verts.new((s * 0.018, 0.038, h + 0.022))
        for r in range(len(t_rings) - 1):
            for i in range(segs_e):
                j = (i + 1) % segs_e
                bm_t.faces.new((t_rings[r][i], t_rings[r][j], t_rings[r + 1][j], t_rings[r + 1][i]))
        for i in range(segs_e):
            j = (i + 1) % segs_e
            bm_t.faces.new((t_rings[-1][i], t_rings[-1][j], t_top))
        bmesh.ops.recalc_face_normals(bm_t, faces=bm_t.faces)
        link_mesh(f"{name_e}_tip", bm_t, mats["dark"], parent=ear_root, smooth=True, uv_scale=4.0)

        # Innenohr-Fellbüschel
        make_sphere(f"{name_e}_in", radius=0.055, scale=(0.82, 0.32, 1.95), segs=14, rings=10, mat=mats["inner"], loc=(0, -0.025, 0.135), parent=ear_root)

    # 7. Zarter, geschwungener Fellschopf am Scheitel
    make_tube("fox_crest1", catmull_rom([(0.0, -0.04, 0.21), (0.018, -0.11, 0.265), (0.035, -0.16, 0.275)], 3), interp_list([0.042, 0.028, 0.008], 7), segs=10, mat=mats["fur"], parent=head)
    make_tube("fox_crest2", catmull_rom([(-0.025, -0.03, 0.21), (-0.042, -0.10, 0.25), (-0.058, -0.14, 0.255)], 3), interp_list([0.032, 0.020, 0.006], 7), segs=10, mat=mats["fur"], parent=head)


def build_bear_head(head, mats):
    """Kräftiger, sympathischer Waldbären-Kopf mit breiter Schnauze & runden Ohren."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=36, v_segments=24, radius=0.255)
    for v in bm.verts:
        x, y, z = v.co.x * 1.12, v.co.y * 1.04, v.co.z * 0.96
        if y < -0.10:
            front = max(0.0, (-y - 0.10) / 0.16)
            env = math.exp(-((z + 0.06) / 0.11) ** 2) * math.exp(-(x / 0.16) ** 2)
            y -= 0.11 * front * env
        v.co = Vector((x, y, z))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("bear_skull", bm, mats["fur"], parent=head, smooth=True, uv_scale=4.0)

    make_sphere("bear_muzzle", radius=0.115, scale=(1.12, 1.15, 0.85), segs=24, rings=16, mat=mats["light"], loc=(0, -0.245, -0.068), parent=head)
    make_sphere("bear_nose", radius=0.046, scale=(1.25, 0.85, 0.78), segs=16, rings=12, mat=mats["dark"], loc=(0, -0.365, -0.045), parent=head)
    for s in (-1, 1):
        make_sphere(f"bear_ear_{s}", radius=0.095, scale=(1.0, 0.55, 1.0), segs=18, rings=12, mat=mats["fur"], loc=(s * 0.20, 0.02, 0.20), rot=(0, 0, -s * 0.2), parent=head)
        make_sphere(f"bear_ear_in_{s}", radius=0.056, scale=(1.0, 0.42, 1.0), segs=14, rings=10, mat=mats["inner"], loc=(s * 0.20, -0.015, 0.20), parent=head)
    for idx, s in enumerate((-1, 1)):
        make_expressive_eye(f"eye_{idx}", s, loc=(s * 0.112, -0.248, 0.048), rot=(math.radians(3), 0, math.radians(-s * 18)), iris_mat=mats["iris"], dark_mat=mats["dark"], shine_mat=mats["shine"], white_mat=mats["white"], parent=head, size=0.048)


def build_rabbit_head(head, mats):
    """Schlanker Feldhasen-Kopf mit zarter Schnauze und langen, anmutigen Löffeln."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=36, v_segments=24, radius=0.225)
    for v in bm.verts:
        x, y, z = v.co.x * 1.0, v.co.y * 1.06, v.co.z * 0.96
        if y < -0.08:
            front = max(0.0, (-y - 0.08) / 0.16)
            env = math.exp(-((z + 0.055) / 0.095) ** 2) * math.exp(-(x / 0.13) ** 2)
            y -= 0.11 * front * env
            x *= 1.0 - 0.22 * front * env
        v.co = Vector((x, y, z))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("rabbit_skull", bm, mats["fur"], parent=head, smooth=True, uv_scale=4.0)

    make_sphere("rabbit_cheeks", radius=0.14, scale=(1.25, 0.85, 0.65), segs=20, rings=14, mat=mats["light"], loc=(0, -0.15, -0.08), parent=head)
    make_sphere("rabbit_nose", radius=0.032, scale=(1.2, 0.8, 0.72), segs=14, rings=10, mat=mats["inner"], loc=(0, -0.335, -0.052), parent=head)

    # Lange, elegant nach hinten-oben geschwungene Hasenohren
    for s in (-1, 1):
        pts = catmull_rom([
            (s * 0.09, 0.02, 0.17),
            (s * 0.115, 0.04, 0.34),
            (s * 0.145, 0.09, 0.50),
            (s * 0.165, 0.15, 0.60),
        ], 3)
        rads = interp_list([(0.052, 0.032), (0.066, 0.028), (0.056, 0.022), (0.018, 0.010)], len(pts))
        make_tube(f"rabbit_ear_{s}", pts, rads, segs=14, mat=mats["fur"], parent=head)
        in_pts = [(p.x, p.y - 0.022, p.z) for p in pts[1:-1]]
        in_rads = interp_list([(0.034, 0.012), (0.038, 0.012), (0.022, 0.008)], len(in_pts))
        make_tube(f"rabbit_ear_in_{s}", in_pts, in_rads, segs=10, mat=mats["inner"], parent=head)

    for idx, s in enumerate((-1, 1)):
        make_expressive_eye(f"eye_{idx}", s, loc=(s * 0.108, -0.218, 0.042), rot=(math.radians(3), 0, math.radians(-s * 24)), iris_mat=mats["iris"], dark_mat=mats["dark"], shine_mat=mats["shine"], white_mat=mats["white"], parent=head, size=0.052)


def build_frog_head(head, mats):
    """Natürlicher Abenteuer-Laubfrosch mit geschwungenen Brauenbögen & goldenen Augen."""
    make_sphere("frog_skull", radius=0.23, scale=(1.18, 1.05, 0.78), segs=32, rings=20, mat=mats["fur"], loc=(0, -0.02, -0.02), parent=head)
    make_sphere("frog_throat", radius=0.19, scale=(1.12, 0.98, 0.56), segs=24, rings=14, mat=mats["light"], loc=(0, -0.04, -0.10), parent=head)
    for idx, s in enumerate((-1, 1)):
        make_sphere(f"frog_lid_{idx}", radius=0.088, scale=(1.05, 1.05, 0.95), segs=18, rings=12, mat=mats["fur"], loc=(s * 0.135, -0.10, 0.145), parent=head)
        make_expressive_eye(f"eye_{idx}", s, loc=(s * 0.138, -0.155, 0.152), rot=(math.radians(-6), 0, math.radians(-s * 20)), iris_mat=mats["iris"], dark_mat=mats["dark"], shine_mat=mats["shine"], white_mat=mats["white"], parent=head, size=0.055)
    # Breites freundliches Froschlächeln
    make_tube("frog_mouth", catmull_rom([(-0.16, -0.19, -0.045), (-0.08, -0.245, -0.068), (0.0, -0.258, -0.072), (0.08, -0.245, -0.068), (0.16, -0.19, -0.045)], 3), [0.008] * 13, segs=8, mat=mats["dark"], parent=head)


def build_owl_head(head, mats):
    """Waldkauz-Abenteurer mit gefiedertem Gesichtsschleier, gekrümmtem Schnabel & Federohren."""
    make_sphere("owl_skull", radius=0.235, scale=(1.08, 0.98, 1.02), segs=32, rings=22, mat=mats["fur"], parent=head)
    # Herztörmiger heller Gesichtsschleier
    for s in (-1, 1):
        make_sphere(f"owl_disc_{s}", radius=0.125, scale=(0.95, 0.42, 1.08), segs=20, rings=14, mat=mats["light"], loc=(s * 0.085, -0.19, 0.015), rot=(0, 0, -s * 0.16), parent=head)
        # Gefiederte Ohrbüschel
        make_tube(f"owl_tuft_{s}", catmull_rom([(s * 0.11, -0.04, 0.18), (s * 0.17, 0.0, 0.27), (s * 0.23, 0.05, 0.32)], 3), interp_list([0.055, 0.036, 0.008], 7), segs=10, mat=mats["dark"], parent=head)
    # Gekrümmter Schnabel
    make_tube("owl_beak", catmull_rom([(0, -0.21, 0.01), (0, -0.28, -0.025), (0, -0.305, -0.075)], 3), interp_list([0.045, 0.032, 0.006], 7), segs=10, mat=mats["inner"], parent=head)
    for idx, s in enumerate((-1, 1)):
        make_expressive_eye(f"eye_{idx}", s, loc=(s * 0.098, -0.228, 0.035), rot=(math.radians(2), 0, math.radians(-s * 14)), iris_mat=mats["iris"], dark_mat=mats["dark"], shine_mat=mats["shine"], white_mat=mats["white"], parent=head, size=0.052)


def build_penguin_head(head, mats):
    """Eleganter Entdecker-Pinguin mit weißer Gesichtsmaske & schlankem Schnabel."""
    make_sphere("peng_skull", radius=0.225, scale=(1.02, 1.04, 1.02), segs=32, rings=22, mat=mats["fur"], parent=head)
    for s in (-1, 1):
        make_sphere(f"peng_mask_{s}", radius=0.125, scale=(0.90, 0.48, 1.12), segs=20, rings=14, mat=mats["light"], loc=(s * 0.078, -0.178, -0.015), rot=(0, 0, -s * 0.18), parent=head)
    # Schlanker orange-goldener Pinguinschnabel
    make_tube("peng_beak", catmull_rom([(0, -0.20, -0.035), (0, -0.295, -0.048), (0, -0.355, -0.068)], 3), interp_list([(0.055, 0.036), (0.042, 0.026), (0.010, 0.008)], 7), segs=12, mat=mats["inner"], parent=head)
    # Kleiner Kopfschopf
    make_tube("peng_crest", catmull_rom([(0, -0.02, 0.21), (0, 0.04, 0.27), (0, 0.11, 0.29)], 3), interp_list([0.034, 0.022, 0.007], 7), segs=8, mat=mats["fur"], parent=head)
    for idx, s in enumerate((-1, 1)):
        make_expressive_eye(f"eye_{idx}", s, loc=(s * 0.096, -0.215, 0.040), rot=(math.radians(3), 0, math.radians(-s * 20)), iris_mat=mats["iris"], dark_mat=mats["dark"], shine_mat=mats["shine"], white_mat=mats["white"], parent=head, size=0.044)


# ------------------------------------------------------------------ Tierschwänze

def build_tail(kind, torso, mats):
    tail = make_empty("tail", loc=(0, 0.19, -0.02), parent=torso)
    if kind == "fox":
        ctrl = [
            (0.0, 0.00, 0.00),
            (0.0, 0.16, -0.08),
            (0.0, 0.36, -0.10),
            (0.0, 0.54, -0.01),
            (0.0, 0.66, 0.14),
            (0.0, 0.72, 0.30),
            (0.0, 0.70, 0.42),
        ]
        full = catmull_rom(ctrl, steps_per_seg=4)
        s_a = int(len(full) * 0.70)
        s_b = int(len(full) * 0.56)
        make_tube("tail_fur", full[:s_a], interp_list([0.042, 0.088, 0.125, 0.132, 0.105], len(full[:s_a])), segs=20, mat=mats["fur"], parent=tail)
        make_tube("tail_tip", full[s_b:], interp_list([0.128, 0.125, 0.098, 0.052, 0.012], len(full[s_b:])), segs=20, mat=mats["light"], parent=tail)
    elif kind == "bear":
        make_sphere("bear_tail", radius=0.075, scale=(1.0, 1.1, 0.95), segs=14, rings=10, mat=mats["fur"], loc=(0, 0.06, 0.01), parent=tail)
    elif kind == "rabbit":
        make_sphere("rabbit_tail", radius=0.095, scale=(1.0, 1.15, 1.05), segs=16, rings=12, mat=mats["light"], loc=(0, 0.07, 0.02), parent=tail)
    elif kind == "owl":
        for i in (-1, 0, 1):
            make_box(f"owl_tail_{i}", size=(0.065, 0.24, 0.022), mat=mats["dark"] if i == 0 else mats["fur"], loc=(i * 0.045, 0.14, -0.05), rot=(0.35, 0, i * -0.18), parent=tail, bevel=0.006)
    elif kind == "penguin":
        make_tube("peng_tail", [(0, 0, 0), (0, 0.12, -0.04), (0, 0.22, -0.09)], [0.055, 0.040, 0.012], segs=10, mat=mats["fur"], parent=tail)
    return tail


# ------------------------------------------------------------------ Hauptbauplan für alle 6 Helden

def build_hero(kind: str):
    clear_scene()
    spec = HERO_SPECS[kind]

    # Semantische Materialnamen -> src/game/models.ts legt automatisch passende PBR-Normal-Maps auf!
    mats = {
        "fur": make_mat(f"fur_{kind}_main", spec["fur"], roughness=0.82),
        "light": make_mat(f"fur_{kind}_light", spec["light"], roughness=0.84),
        "dark": make_mat(f"fur_{kind}_dark", spec["dark"], roughness=0.48),
        "inner": make_mat(f"fur_{kind}_inner", spec["inner"], roughness=0.80),
        "iris": make_mat("eye_iris", spec["iris"], roughness=0.14, use_vcol=False),
        "white": make_mat("eye_sclera", 0xF5F2EB, roughness=0.22, use_vcol=False),
        "shine": make_mat("eye_shine", 0xFFFFFF, roughness=0.08, emissive_hex=0xFFFFFF, emissive_strength=0.5, use_vcol=False),
        "tunic": make_mat("slot_tunic", spec["tunic"], roughness=0.82),
        "trim": make_mat("metal_gold_trim", 0xD8AE48, roughness=0.38, metallic=0.45),
        "shirt": make_mat("fabric_shirt", 0xEFE5D2, roughness=0.86),
        "scarf": make_mat("fabric_scarf", spec["scarf"], roughness=0.85),
        "pants": make_mat("fabric_pants", 0x3A455C, roughness=0.85),
        "leather": make_mat("leather_dark", 0x5B361F, roughness=0.62),
        "cuff": make_mat("leather_suede", 0x8F5E38, roughness=0.78),
        "sole": make_mat("leather_sole", 0x261B14, roughness=0.85),
        "pack": make_mat("leather_pack", 0x9C6734, roughness=0.76),
        "blanket": make_mat("fabric_blanket", 0x4E7A5B, roughness=0.88),
        "gold": make_mat("metal_gold", 0xE2B548, roughness=0.30, metallic=0.65),
    }

    body = make_empty("body", loc=(0, 0, 0))

    # --- Lange, natürliche Abenteurer-Beine (Hüfte bei Z = 0.72, Knie bei Z = 0.36, Sohle bei Z = 0.0) ---
    for idx, s in enumerate((-1, 1)):
        leg = make_empty(f"leg_{idx}", loc=(s * 0.115, 0, 0.72), parent=body)
        make_lathe(
            f"thigh_{idx}",
            [(0.0, -0.37), (0.072, -0.36), (0.084, -0.20), (0.095, -0.05), (0.088, 0.04), (0.0, 0.06)],
            segs=18,
            mat=mats["pants"],
            parent=leg,
        )
        knee = make_empty(f"knee_{idx}", loc=(0, 0, -0.36), parent=leg)
        make_realistic_boot(f"boot_{idx}", mats["leather"], mats["cuff"], mats["sole"], mats["gold"], knee)

    # --- Athletischer Torso (Hüfte bei Z = 0.72) ---
    torso = make_empty("torso", loc=(0, 0, 0.72), parent=body)
    make_realistic_tunic(mats["tunic"], mats["trim"], mats["shirt"], torso)

    # Leder-Gürtel + abgeschrägte Messing-Schnalle + Hüfttaschen
    make_lathe(
        "belt",
        [(0.0, 0.145), (0.190, 0.145), (0.195, 0.180), (0.190, 0.215), (0.0, 0.215)],
        segs=28,
        mat=mats["leather"],
        scale_xy=(1.0, 0.86),
        parent=torso,
    )
    make_box("belt_buckle", size=(0.078, 0.036, 0.068), mat=mats["gold"], loc=(0, -0.172, 0.180), parent=torso, bevel=0.008)
    make_box("belt_pouch_L", size=(0.085, 0.095, 0.115), mat=mats["cuff"], loc=(-0.205, -0.03, 0.125), rot=(0, 0.15, 0.12), parent=torso, bevel=0.02)
    make_box("belt_pouch_clasp", size=(0.024, 0.024, 0.024), mat=mats["gold"], loc=(-0.245, -0.04, 0.115), parent=torso, bevel=0.004)
    # Kleine Feldflasche rechts am Gürtel
    make_sphere("belt_canteen", radius=0.058, scale=(0.65, 1.0, 1.15), segs=14, rings=10, mat=mats["cuff"], loc=(0.205, 0.03, 0.115), parent=torso)
    make_lathe("belt_canteen_cap", [(0, 0.05), (0.022, 0.05), (0.020, 0.085), (0, 0.085)], segs=10, mat=mats["gold"], loc=(0.205, 0.03, 0.12), parent=torso)

    # Diagonaler Leder-Brustriemen + geformter linker Leder-Schulterschutz (Abenteurer-Pauldron!)
    strap_pts = catmull_rom([
        (-0.14, -0.12, 0.56),
        (-0.12, -0.175, 0.45),
        (-0.02, -0.182, 0.32),
        (0.10, -0.172, 0.22),
        (0.18, -0.11, 0.175),
    ], 4)
    make_tube("leather_chest_strap", strap_pts, [(0.022, 0.010)] * len(strap_pts), segs=10, mat=mats["leather"], parent=torso)
    # Geformte Leder-Schulterkappe links mit Messingniete
    make_sphere("leather_pauldron", radius=0.11, scale=(1.05, 0.92, 0.72), segs=14, rings=10, mat=mats["leather"], loc=(-0.225, 0.0, 0.545), rot=(0, -0.35, 0), parent=torso)
    make_sphere("pauldron_rivet", radius=0.018, segs=8, rings=6, mat=mats["gold"], loc=(-0.275, -0.055, 0.565), parent=torso)

    # Weicher, eng anliegender Abenteuer-Schal + elegant fallendes Schalende
    bm_sc = bmesh.new()
    su, sv = 32, 12
    Rx, Ry, rm = 0.155, 0.142, 0.048
    sc_rings = []
    for i in range(su):
        a = (i / su) * math.tau
        cx, cy = math.cos(a) * Rx, math.sin(a) * Ry
        cz = 0.585 + 0.018 * math.sin(a * 2.0)
        rdir = Vector((math.cos(a), math.sin(a), 0))
        ring = [
            bm_sc.verts.new(Vector((cx, cy, cz)) + rdir * (math.cos(j / sv * math.tau) * rm) + Vector((0, 0, math.sin(j / sv * math.tau) * rm * 0.9)))
            for j in range(sv)
        ]
        sc_rings.append(ring)
    for i in range(su):
        i2 = (i + 1) % su
        for j in range(sv):
            j2 = (j + 1) % sv
            bm_sc.faces.new((sc_rings[i][j], sc_rings[i2][j], sc_rings[i2][j2], sc_rings[i][j2]))
    bmesh.ops.recalc_face_normals(bm_sc, faces=bm_sc.faces)
    link_mesh("fabric_scarf_ring", bm_sc, mats["scarf"], parent=torso, smooth=True, uv_scale=4.0)

    scarf_pts = catmull_rom([(0.09, -0.145, 0.56), (0.125, -0.195, 0.44), (0.142, -0.205, 0.30), (0.125, -0.20, 0.18)], 3)
    scarf_rads = [(0.042 + 0.012 * math.sin(i / len(scarf_pts) * math.pi), 0.014) for i in range(len(scarf_pts))]
    scarf_rads[-1] = (0.028, 0.009)
    make_tube("fabric_scarf_tail", scarf_pts, scarf_rads, segs=12, mat=mats["scarf"], parent=torso)

    # --- Realistischer Entdecker-Rucksack (+Y hinten) ---
    pack = make_empty("backpack", loc=(0, 0.21, 0.36), parent=torso)
    make_box("leather_pack_body", size=(0.30, 0.17, 0.34), mat=mats["pack"], loc=(0, 0.04, 0), parent=pack, bevel=0.055, subsurf=1)
    make_box("leather_pack_flap", size=(0.315, 0.16, 0.11), mat=mats["leather"], loc=(0, 0.055, 0.115), rot=(0.18, 0, 0), parent=pack, bevel=0.035, subsurf=1)
    make_box("leather_pack_pocket", size=(0.18, 0.075, 0.12), mat=mats["cuff"], loc=(0, 0.13, -0.065), parent=pack, bevel=0.025)
    for s in (-1, 1):
        make_box(f"pack_clasp_{s}", size=(0.032, 0.032, 0.040), mat=mats["gold"], loc=(s * 0.09, 0.138, 0.055), parent=pack, bevel=0.006)
    make_lathe(
        "fabric_bedroll",
        [(0.0, -0.19), (0.064, -0.18), (0.072, 0.0), (0.064, 0.18), (0.0, 0.19)],
        segs=18,
        mat=mats["blanket"],
        loc=(0, 0.04, 0.205),
        rot=(0, math.pi / 2, 0),
        parent=pack,
    )
    for s in (-1, 1):
        make_lathe(
            f"leather_bedroll_strap_{s}",
            [(0.068, -0.016), (0.078, -0.016), (0.078, 0.016), (0.068, 0.016)],
            segs=16,
            mat=mats["leather"],
            loc=(s * 0.105, 0.04, 0.205),
            rot=(0, math.pi / 2, 0),
            parent=pack,
        )

    # --- Tierschwanz ---
    build_tail(kind, torso, mats)

    # --- Schlanke, bewegliche Arme + Leder-Armschienen + Pfoten ---
    for idx, s in enumerate((-1, 1)):
        arm = make_empty(f"arm_{idx}", loc=(s * 0.245, 0, 0.51), parent=torso)
        # Weiche Schulterkugel + Oberarm-Ärmel
        make_lathe(
            f"slot_tunic_upperarm_{idx}",
            [
                (0.0, -0.24),
                (0.058, -0.23),
                (0.064, -0.12),
                (0.074, -0.02),
                (0.072, 0.028),
                (0.054, 0.058),
                (0.026, 0.074),
                (0.0, 0.080),
            ],
            segs=18,
            mat=mats["tunic"],
            parent=arm,
        )
        elbow = make_empty(f"elbow_{idx}", loc=(0, 0, -0.22), parent=arm)
        make_lathe(
            f"slot_tunic_forearm_{idx}",
            [(0.0, -0.10), (0.054, -0.09), (0.060, 0.0), (0.052, 0.028), (0.0, 0.038)],
            segs=16,
            mat=mats["tunic"],
            parent=elbow,
        )
        # Geschnürte Leder-Armschiene (Hylian Archer Bracer!)
        make_lathe(
            f"leather_bracer_{idx}",
            [(0.0, -0.18), (0.054, -0.175), (0.062, -0.08), (0.0, -0.07)],
            segs=16,
            mat=mats["leather"],
            parent=elbow,
        )
        make_box(f"bracer_trim_{idx}", size=(0.02, 0.02, 0.09), mat=mats["gold"], loc=(s * 0.055, 0, -0.125), parent=elbow, bevel=0.004)
        # Schlanke Pfote + Daumen
        make_sphere(f"paw_{idx}", radius=0.058, scale=(0.88, 1.15, 1.12), segs=16, rings=12, mat=mats["fur"], loc=(0, -0.005, -0.23), parent=elbow)
        make_sphere(f"thumb_{idx}", radius=0.026, scale=(0.85, 1.2, 0.95), segs=10, rings=8, mat=mats["fur"], loc=(-s * 0.042, -0.036, -0.215), parent=elbow)
        if idx == 1:
            make_empty("hand_R", loc=(0, -0.02, -0.23), parent=elbow)

    # --- Natürlicher Hals + Kopf (klar sichtbar über dem roten Schal!) ---
    make_lathe(
        "neck",
        [(0.0, 0.56), (0.095, 0.57), (0.080, 0.70), (0.086, 0.80), (0.0, 0.82)],
        segs=18,
        mat=mats["light"] if kind in ("fox", "penguin", "frog") else mats["fur"],
        parent=torso,
    )
    head = make_empty("head", loc=(0, 0, 0.80), parent=torso)

    builders = {
        "fox": build_fox_head,
        "bear": build_bear_head,
        "rabbit": build_rabbit_head,
        "frog": build_frog_head,
        "owl": build_owl_head,
        "penguin": build_penguin_head,
    }
    builders[kind](head, mats)

    # Ohren & Rucksack-Kind-Meshes sauber unter ihren Gelenken pro Material zusammenführen (drastisch weniger Draw-Calls!)
    # Erst backpack-Teile direkt an torso umhängen, damit sie zusammen gemergt werden können
    bpy.context.view_layer.update()
    for grp_name in ("backpack", "ear_L", "ear_R"):
        grp = bpy.data.objects.get(grp_name)
        if not grp or not grp.parent:
            continue
        new_parent = grp.parent
        for ch in list(grp.children):
            mw = ch.matrix_world.copy()
            ch.parent = new_parent
            ch.matrix_world = mw
        bpy.data.objects.remove(grp, do_unlink=True)
    join_by_parent_and_material(exclude_prefixes=())


def main():
    root_dir = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    preview_dir = os.environ.get("PREVIEW_DIR", "")
    only = os.environ.get("HERO_ONLY", "").strip()
    kinds = [only] if only in HERO_SPECS else list(HERO_SPECS.keys())

    for kind in kinds:
        build_hero(kind)
        out_glb = os.path.join(root_dir, "public", "models", f"hero_{kind}.glb")
        export_glb(out_glb)
        if preview_dir:
            angles = (-32, 0, 35, 145) if kind == "fox" else (-30,)
            render_turntable(preview_dir, f"hero_{kind}", target=(0, 0, 1.0), dist=3.8, height=1.25, angles_deg=angles)


if __name__ == "__main__":
    main()
