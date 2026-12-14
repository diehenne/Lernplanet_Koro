"""Erzeugt ein gemütliches Zelda-BotW-/Ghibli-Fachwerkhaus (house_botw.glb)."""

import math
import os
import random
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
    bake_shade_vcol,
    export_glb,
    render_turntable,
)


def make_flared_walls(name, w_bot, d_bot, w_top, d_top, z0, z1, mat, parent):
    """Leicht nach oben ausbauchende Fachwerkwände (typischer Ghibli-/Hateno-Charme)."""
    bm = bmesh.new()
    segs_z = 4
    rings = []
    for k in range(segs_z + 1):
        t = k / segs_z
        # Sanfte bauchige Kurve
        curve = math.sin(t * math.pi) * 0.04
        w = (w_bot + (w_top - w_bot) * t) * 0.5 + curve
        d = (d_bot + (d_top - d_bot) * t) * 0.5 + curve
        z = z0 + (z1 - z0) * t
        ring = [
            bm.verts.new((-w, -d, z)),
            bm.verts.new((w, -d, z)),
            bm.verts.new((w, d, z)),
            bm.verts.new((-w, d, z)),
        ]
        rings.append(ring)

    for k in range(segs_z):
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_mesh(name, bm, mat, parent=parent, smooth=False, bevel=0.04)


def make_gable_triangles(name, w_top, d_top, z_eave, rise, mat, parent):
    """Dreieckige Giebelwände vorne (-Y) und hinten (+Y)."""
    bm = bmesh.new()
    hw, hd = w_top * 0.5, d_top * 0.5
    thick = 0.08
    for sign in (-1, 1):
        y_out = sign * hd
        y_in = sign * (hd - thick)
        v0 = bm.verts.new((-hw, y_out, z_eave))
        v1 = bm.verts.new((hw, y_out, z_eave))
        v2 = bm.verts.new((0, y_out, z_eave + rise))
        v3 = bm.verts.new((-hw, y_in, z_eave))
        v4 = bm.verts.new((hw, y_in, z_eave))
        v5 = bm.verts.new((0, y_in, z_eave + rise))
        if sign < 0:
            bm.faces.new((v0, v1, v2))
            bm.faces.new((v4, v3, v5))
        else:
            bm.faces.new((v1, v0, v2))
            bm.faces.new((v3, v4, v5))
        bm.faces.new((v0, v3, v5, v2))
        bm.faces.new((v1, v2, v5, v4))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_mesh(name, bm, mat, parent=parent, smooth=False)


def make_curved_roof(name, half_w, half_d, z_eave, rise, mat_roof, mat_tile_alt, mat_wood, mat_ridge, parent):
    """Sanft geschwungenes Satteldach (Hateno-Stil) mit einzelnen Ziegelreihen & Ortgangbalken."""
    rng = random.Random(42)

    def roof_pt(u, v):
        """u in [0..1] vom First zur Traufe, v in [-1..1] von vorne nach hinten."""
        # Sanfter Durchhang (Ghibli/Zelda Dachschwung)
        sag = -0.14 * math.sin(u * math.pi)
        x = u * (half_w + 0.36)
        z = z_eave + rise * (1.0 - u) + sag - 0.16 * (u ** 2.2)
        y = v * (half_d + 0.34)
        return x, y, z

    # Haupt-Dachkörper (beide Seiten)
    bm = bmesh.new()
    nu, nv = 8, 6
    thick = 0.11
    for side in (-1, 1):
        top_grid = []
        bot_grid = []
        for iu in range(nu + 1):
            u = iu / nu
            t_row, b_row = [], []
            for iv in range(nv + 1):
                v = -1.0 + 2.0 * (iv / nv)
                x, y, z = roof_pt(u, v)
                t_row.append(bm.verts.new((side * x, y, z)))
                b_row.append(bm.verts.new((side * x, y, z - thick)))
            top_grid.append(t_row)
            bot_grid.append(b_row)

        for iu in range(nu):
            for iv in range(nv):
                if side > 0:
                    bm.faces.new((top_grid[iu][iv], top_grid[iu + 1][iv], top_grid[iu + 1][iv + 1], top_grid[iu][iv + 1]))
                    bm.faces.new((bot_grid[iu][iv], bot_grid[iu][iv + 1], bot_grid[iu + 1][iv + 1], bot_grid[iu + 1][iv]))
                else:
                    bm.faces.new((top_grid[iu][iv], top_grid[iu][iv + 1], top_grid[iu + 1][iv + 1], top_grid[iu + 1][iv]))
                    bm.faces.new((bot_grid[iu][iv], bot_grid[iu + 1][iv], bot_grid[iu + 1][iv + 1], bot_grid[iu][iv + 1]))

        # Kanten schließen (Traufe, Giebel vorne/hinten)
        for iv in range(nv):
            bm.faces.new((top_grid[nu][iv], bot_grid[nu][iv], bot_grid[nu][iv + 1], top_grid[nu][iv + 1]))
        for iu in range(nu):
            bm.faces.new((top_grid[iu][0], top_grid[iu + 1][0], bot_grid[iu + 1][0], bot_grid[iu][0]))
            bm.faces.new((top_grid[iu][nv], bot_grid[iu][nv], bot_grid[iu + 1][nv], top_grid[iu + 1][nv]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh(f"{name}_base", bm, mat_roof, parent=parent, smooth=False)

    # Überlappende stilisierte Dachschindeln / Ziegelreihen (gemischt in 2 warmen Terrakotta-Tönen)
    bm_a = bmesh.new()
    bm_b = bmesh.new()
    rows = 6
    cols = 8
    for side in (-1, 1):
        for r in range(rows):
            u0 = 0.08 + (r / rows) * 0.88
            u1 = min(1.02, u0 + 0.145)
            x0, _, z0 = roof_pt(u0, 0)
            x1, _, z1 = roof_pt(u1, 0)
            # Leicht gekippte Ziegel-Optik entlang der Dachschräge
            # Hinweis: Matrix.Rotation(a, 3, 'Y') dreht +X Richtung -Z -> Winkel = -atan2(dz, dx)
            slope_angle = -math.atan2(z1 - z0, (x1 - x0) * side)
            for c in range(cols):
                v0 = -0.96 + (c / cols) * 1.92
                v1 = v0 + 1.92 / cols - 0.02
                vc = (v0 + v1) * 0.5
                if r % 2 == 1:
                    vc += 0.04
                if abs(vc) > 0.96:
                    continue
                xc = side * (x0 + x1) * 0.5
                yc = vc * (half_d + 0.32)
                zc = (z0 + z1) * 0.5 + 0.022 + rng.uniform(-0.005, 0.008)
                tw = math.hypot(x1 - x0, z1 - z0) * 1.12
                td = (half_d + 0.32) * (1.84 / cols)
                target_bm = bm_a if rng.random() < 0.62 else bm_b
                ret = bmesh.ops.create_cube(target_bm, size=1.0)
                verts = ret["verts"]
                bmesh.ops.scale(target_bm, vec=(tw, td, 0.036), verts=verts)
                # Überlappende Schindeln: Unterkante minimal angehoben
                tilt = slope_angle - side * (0.07 + rng.uniform(-0.02, 0.02))
                bmesh.ops.rotate(target_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(tilt, 3, "Y"), verts=verts)
                bmesh.ops.translate(target_bm, vec=(xc, yc, zc), verts=verts)

    for bmx, nm, mt in ((bm_a, f"{name}_tiles_a", mat_roof), (bm_b, f"{name}_tiles_b", mat_tile_alt)):
        bmesh.ops.recalc_face_normals(bmx, faces=bmx.faces)
        link_mesh(nm, bmx, mt, parent=parent, smooth=False)

    # Firstbalken + geschwungene Firstziegel + verzierte Giebelspitzen
    make_box(f"{name}_ridge", size=(0.24, (half_d + 0.42) * 2, 0.20), mat=mat_ridge, loc=(0, 0, z_eave + rise + 0.06), parent=parent, bevel=0.04)
    for sign in (-1, 1):
        # Gekreuzte hölzerne Giebel-Enden (wie im Dorf Hateno)
        for s in (-1, 1):
            make_box(
                f"{name}_finial_{sign}_{s}",
                size=(0.11, 0.11, 0.48),
                mat=mat_wood,
                loc=(s * 0.06, sign * (half_d + 0.38), z_eave + rise + 0.14),
                rot=(0, s * 0.48, 0),
                parent=parent,
                bevel=0.015,
            )
        # Ortgangbretter vorne & hinten entlang der Dachschräge
        for s in (-1, 1):
            x0, _, z0 = roof_pt(0.0, 0)
            x1, _, z1 = roof_pt(1.0, 0)
            cx = s * (x0 + x1) * 0.5
            cz = (z0 + z1) * 0.5 - 0.05
            length = math.hypot(x1 - x0, z1 - z0) + 0.08
            ang = math.atan2(z1 - z0, s * (x1 - x0))
            make_box(
                f"{name}_barge_{sign}_{s}",
                size=(length, 0.10, 0.14),
                mat=mat_wood,
                loc=(cx, sign * (half_d + 0.34), cz),
                rot=(0, -ang, 0),
                parent=parent,
                bevel=0.018,
            )


from mathutils import Matrix


def make_window(name, loc, rot_z, mat_frame, mat_glass, mat_shutter, mat_wood, mat_leaf, flower_mats, parent):
    """Gemütliches Sprossenfenster mit grünen Holzläden, Blumenkasten und warmem Licht."""
    win = make_empty(name, loc=loc, parent=parent)
    win.rotation_euler = (0, 0, rot_z)

    # Äußerer Rahmen
    make_box(f"{name}_frame", size=(0.64, 0.10, 0.64), mat=mat_frame, loc=(0, 0, 0), parent=win, bevel=0.02)
    # Warm leuchtendes Fensterglas
    make_box(f"{name}_glass", size=(0.48, 0.06, 0.48), mat=mat_glass, loc=(0, -0.04, 0), parent=win, bevel=0.005)
    # Sprossenkreuz
    make_box(f"{name}_bar_v", size=(0.045, 0.05, 0.50), mat=mat_frame, loc=(0, -0.065, 0), parent=win, bevel=0.008)
    make_box(f"{name}_bar_h", size=(0.50, 0.05, 0.045), mat=mat_frame, loc=(0, -0.065, 0), parent=win, bevel=0.008)
    # Holzläden links & rechts (kompakt & sauber neben dem Rahmen)
    for s in (-1, 1):
        make_box(
            f"{name}_shutter_{s}",
            size=(0.18, 0.05, 0.60),
            mat=mat_shutter,
            loc=(s * 0.38, -0.03, 0),
            rot=(0, 0, s * -0.18),
            parent=win,
            bevel=0.012,
        )
    # Fensterbank & Blumenkasten
    make_box(f"{name}_sill", size=(0.74, 0.16, 0.07), mat=mat_wood, loc=(0, -0.06, -0.33), parent=win, bevel=0.015)
    make_box(f"{name}_box", size=(0.64, 0.18, 0.16), mat=mat_wood, loc=(0, -0.11, -0.43), parent=win, bevel=0.02)
    # Üppiges Grün & kleine bunte Blüten
    for i in range(5):
        fx = -0.22 + i * 0.11
        make_sphere(f"{name}_leaf_{i}", radius=0.075, scale=(1.1, 0.9, 0.8), segs=10, rings=8, mat=mat_leaf, loc=(fx, -0.12, -0.34), parent=win)
        if i % 2 == 0 or i == 3:
            make_sphere(f"{name}_fl_{i}", radius=0.055, segs=10, rings=8, mat=flower_mats[i % len(flower_mats)], loc=(fx, -0.16, -0.29), parent=win)


def build_house_botw():
    clear_scene()
    rng = random.Random(101)

    # Natürliche, verwitterte BotW-Hateno-Farbpalette (semantische Namen -> PBR Normal-Maps in Three.js!)
    mat_plaster = make_mat("plaster_house_wall", 0xE8D8B8, roughness=0.90)
    mat_stone_a = make_mat("rock_house_stone_a", 0x868884, roughness=0.92)
    mat_stone_b = make_mat("rock_house_stone_b", 0x6F726E, roughness=0.94)
    mat_wood = make_mat("wood_house_timber", 0x5B3A22, roughness=0.84)
    mat_wood_light = make_mat("wood_house_plank", 0x8A5A34, roughness=0.82)
    mat_roof = make_mat("roof_house_tile_a", 0xA84836, roughness=0.82)
    mat_roof_b = make_mat("roof_house_tile_b", 0x8E3B2E, roughness=0.86)
    mat_ridge = make_mat("roof_house_ridge", 0x732F25, roughness=0.80)
    mat_shutter = make_mat("wood_house_shutter", 0x396F5C, roughness=0.78)
    mat_frame = make_mat("wood_house_winframe", 0xEDE2CA, roughness=0.82)
    mat_glass = make_mat("house_glass", 0xFFE294, roughness=0.18, emissive_hex=0xFFAE38, emissive_strength=1.5, use_vcol=False)
    mat_iron = make_mat("metal_house_iron", 0x2F2E2D, roughness=0.45, metallic=0.6)
    mat_gold = make_mat("metal_house_brass", 0xDCAE48, roughness=0.35, metallic=0.65)
    mat_leaf = make_mat("foliage_house_ivy", 0x3D7A3E, roughness=0.86)
    mat_leaf2 = make_mat("foliage_house_ivy_hi", 0x569648, roughness=0.86)
    flower_mats = [
        make_mat("house_fl_pink", 0xDE6482, roughness=0.75),
        make_mat("house_fl_yellow", 0xF0C24A, roughness=0.75),
        make_mat("house_fl_cream", 0xF5ECDA, roughness=0.75),
        make_mat("house_fl_coral", 0xDE7A48, roughness=0.75),
    ]

    root = make_empty("house_botw", loc=(0, 0, 0))

    # 1. Gemauerter Naturstein-Sockel (einzelne abgerundete Steine!)
    make_box("foundation_core", size=(2.62, 2.22, 0.36), mat=mat_stone_b, loc=(0, 0, 0.18), parent=root, bevel=0.04)
    # Dekorative Einzelsteine rundherum
    bm_sa = bmesh.new()
    bm_sb = bmesh.new()
    for sx in range(8):
        for sy in (-1, 1):
            x = -1.16 + sx * 0.33 + rng.uniform(-0.03, 0.03)
            y = sy * 1.12
            target = bm_sa if (sx + sy) % 2 == 0 else bm_sb
            ret = bmesh.ops.create_cube(target, size=1.0)
            bmesh.ops.scale(target, vec=(0.30, 0.14, 0.24 + rng.uniform(-0.03, 0.05)), verts=ret["verts"])
            bmesh.ops.translate(target, vec=(x, y, 0.14 + rng.uniform(-0.02, 0.03)), verts=ret["verts"])
    for sy_i in range(6):
        for sx in (-1, 1):
            y = -0.92 + sy_i * 0.37 + rng.uniform(-0.03, 0.03)
            x = sx * 1.32
            target = bm_sa if (sy_i + sx) % 2 == 0 else bm_sb
            ret = bmesh.ops.create_cube(target, size=1.0)
            bmesh.ops.scale(target, vec=(0.14, 0.33, 0.24 + rng.uniform(-0.03, 0.05)), verts=ret["verts"])
            bmesh.ops.translate(target, vec=(x, y, 0.14 + rng.uniform(-0.02, 0.03)), verts=ret["verts"])
    for bmx, nm, mt in ((bm_sa, "stones_a", mat_stone_a), (bm_sb, "stones_b", mat_stone_b)):
        bmesh.ops.recalc_face_normals(bmx, faces=bmx.faces)
        link_mesh(nm, bmx, mt, parent=root, smooth=False, bevel=0.035)

    # 2. Leicht ausbauchende Putzwände + Giebeldreiecke
    z_base = 0.34
    z_eave = 1.92
    rise = 1.28
    make_flared_walls("walls", 2.42, 2.02, 2.58, 2.16, z_base, z_eave, mat_plaster, root)
    make_gable_triangles("gables", 2.58, 2.16, z_eave, rise, mat_plaster, root)

    # 3. Fachwerk-Balken (Ecken, Querbalken, schräge Streben)
    for sx in (-1, 1):
        for sy in (-1, 1):
            make_box(f"post_{sx}_{sy}", size=(0.16, 0.16, z_eave - z_base + 0.08), mat=mat_wood, loc=(sx * 1.25, sy * 1.04, (z_base + z_eave) * 0.5), rot=(sy * -0.04, sx * 0.04, 0), parent=root, bevel=0.022)
    # Oberer & unterer umlaufender Balken
    make_box("beam_top", size=(2.70, 2.28, 0.14), mat=mat_wood, loc=(0, 0, z_eave - 0.02), parent=root, bevel=0.02)
    make_box("beam_bot", size=(2.58, 2.18, 0.10), mat=mat_wood, loc=(0, 0, z_base + 0.04), parent=root, bevel=0.015)

    # Fachwerk-Streben vorne & hinten im Giebel
    for sy in (-1, 1):
        make_box(f"gable_kingpost_{sy}", size=(0.13, 0.10, rise - 0.1), mat=mat_wood, loc=(0, sy * 1.07, z_eave + rise * 0.45), parent=root, bevel=0.015)
        for sx in (-1, 1):
            make_box(f"gable_brace_{sy}_{sx}", size=(0.10, 0.10, 0.72), mat=mat_wood, loc=(sx * 0.48, sy * 1.07, z_eave + 0.34), rot=(0, sx * -0.62, 0), parent=root, bevel=0.015)
        # Schräge Eck-Streben an der Hauptwand
        for sx in (-1, 1):
            make_box(f"wall_brace_{sy}_{sx}", size=(0.10, 0.10, 0.56), mat=mat_wood, loc=(sx * 1.06, sy * 1.05, z_eave - 0.25), rot=(0, sx * -0.72, 0), parent=root, bevel=0.012)

    # Fachwerk-Mittelpfosten an den Seitenwänden
    for sx in (-1, 1):
        make_box(f"side_beam_mid_{sx}", size=(0.10, 2.18, 0.10), mat=mat_wood, loc=(sx * 1.25, 0, 1.08), parent=root, bevel=0.015)

    # 4. Geschwungenes Ziegeldach
    make_curved_roof("roof", 1.29, 1.08, z_eave, rise, mat_roof, mat_roof_b, mat_wood, mat_ridge, root)

    # 5. Gemauerter Schornstein (leicht verjüngt + Rauchhut)
    chim = make_empty("chimney", loc=(0.76, 0.46, 2.45), parent=root)
    make_lathe(
        "chimney_body",
        [(0.28, -0.35), (0.25, 0.45), (0.29, 0.50), (0.29, 0.62), (0.18, 0.64), (0.18, 0.55)],
        segs=4,
        mat=mat_stone_a,
        rot=(0, 0, math.pi / 4),
        parent=chim,
        smooth=False,
    )
    make_lathe("chimney_pot", [(0.09, 0.58), (0.11, 0.80), (0.13, 0.84), (0.08, 0.84)], segs=12, mat=mat_roof_b, parent=chim)

    # 6. Einladende gewölbte Holztür vorne (-Y) + kleines Vordach + Laterne
    door_grp = make_empty("front_door", loc=(0, -1.07, 0.34), parent=root)
    # Holzrahmen + Rundbogen-Sturz
    make_box("door_frame_L", size=(0.11, 0.16, 1.12), mat=mat_wood, loc=(-0.36, -0.02, 0.56), parent=door_grp, bevel=0.02)
    make_box("door_frame_R", size=(0.11, 0.16, 1.12), mat=mat_wood, loc=(0.36, -0.02, 0.56), parent=door_grp, bevel=0.02)
    make_box("door_lintel", size=(0.90, 0.18, 0.14), mat=mat_wood, loc=(0, -0.03, 1.14), parent=door_grp, bevel=0.025)
    # Türblatt aus 3 Holzplanken
    for i in (-1, 0, 1):
        make_box(f"door_plank_{i}", size=(0.195, 0.08, 1.06), mat=mat_wood_light, loc=(i * 0.205, -0.01, 0.53), parent=door_grp, bevel=0.015)
    # Eisenbänder & Messing-Türknauf
    for z_h in (0.28, 0.82):
        make_box(f"door_hinge_{z_h}", size=(0.48, 0.03, 0.055), mat=mat_iron, loc=(-0.06, -0.06, z_h), parent=door_grp, bevel=0.006)
    make_sphere("door_knob", radius=0.048, segs=14, rings=10, mat=mat_gold, loc=(0.20, -0.08, 0.52), parent=door_grp)
    # Abgerundete steinerne Eingangsstufe
    make_box("door_step", size=(0.94, 0.38, 0.16), mat=mat_stone_a, loc=(0, -0.20, -0.24), parent=door_grp, bevel=0.04)

    # Gemütliches kleines Eingangs-Vordach + hängende warme Laterne
    make_box("porch_roof", size=(1.12, 0.58, 0.09), mat=mat_roof, loc=(0, -0.28, 1.32), rot=(0.32, 0, 0), parent=door_grp, bevel=0.02)
    for sx in (-1, 1):
        make_box(f"porch_bracket_{sx}", size=(0.08, 0.42, 0.08), mat=mat_wood, loc=(sx * 0.44, -0.22, 1.18), rot=(-0.45, 0, 0), parent=door_grp, bevel=0.012)
    # Hängende Laterne an der vorderen rechten Ecke des Vordachs (frei vor der Wand)
    make_box("lantern_hook", size=(0.035, 0.035, 0.14), mat=mat_iron, loc=(0.44, -0.46, 1.15), parent=door_grp, bevel=0.005)
    make_lathe("lantern_cap", [(0.0, 1.09), (0.095, 1.03), (0.065, 1.01)], segs=6, mat=mat_iron, loc=(0.44, -0.46, 0), parent=door_grp, smooth=False)
    make_sphere("lantern_glow", radius=0.068, scale=(0.85, 0.85, 1.18), segs=10, rings=8, mat=mat_glass, loc=(0.44, -0.46, 0.94), parent=door_grp)
    make_lathe("lantern_bot", [(0.05, 0.87), (0.075, 0.89), (0.0, 0.84)], segs=6, mat=mat_iron, loc=(0.44, -0.46, 0), parent=door_grp, smooth=False)

    # 7. Fenster vorne links & rechts + Seitenfenster!
    make_window("win_front_L", (-0.86, -1.07, 1.22), 0.0, mat_frame, mat_glass, mat_shutter, mat_wood, mat_leaf, flower_mats, root)
    make_window("win_front_R", (0.86, -1.07, 1.22), 0.0, mat_frame, mat_glass, mat_shutter, mat_wood, mat_leaf, flower_mats, root)
    # Seitenfenster links & rechts
    make_window("win_side_L", (-1.27, 0.0, 1.24), -math.pi / 2, mat_frame, mat_glass, mat_shutter, mat_wood, mat_leaf, flower_mats, root)
    make_window("win_side_R", (1.27, 0.0, 1.24), math.pi / 2, mat_frame, mat_glass, mat_shutter, mat_wood, mat_leaf, flower_mats, root)
    # Kleines rundes Giebelfenster vorne oben
    make_lathe("gable_win_ring", [(0.16, -0.05), (0.22, -0.05), (0.22, 0.05), (0.16, 0.05)], segs=20, mat=mat_wood, loc=(0, -1.09, 2.48), rot=(math.pi / 2, 0, 0), parent=root)
    make_sphere("gable_win_glass", radius=0.16, scale=(1, 0.25, 1), segs=16, rings=10, mat=mat_glass, loc=(0, -1.09, 2.48), parent=root)

    # 8. Liebevolle Details: Holzfass rechts, Feuerholz-Stapel links, Efeu-Büsche am Sockel
    # Holzfass vorne-rechts an der Ecke
    barrel = make_empty("barrel", loc=(1.46, -0.78, 0.0), parent=root)
    make_lathe("barrel_wood", [(0.0, 0.0), (0.20, 0.0), (0.25, 0.26), (0.21, 0.52), (0.0, 0.52)], segs=16, mat=mat_wood_light, parent=barrel)
    for zh in (0.12, 0.40):
        make_lathe(f"barrel_band_{zh}", [(0.238, zh - 0.022), (0.246, zh - 0.022), (0.246, zh + 0.022), (0.238, zh + 0.022)], segs=16, mat=mat_iron, parent=barrel)

    # Feuerholz-Stapel an der linken Seitenwand
    for row in range(3):
        n_logs = 4 - row
        for k in range(n_logs):
            ly = -0.35 + k * 0.14 + row * 0.07
            lz = 0.08 + row * 0.115
            make_lathe(
                f"log_{row}_{k}",
                [(0.0, -0.22), (0.062, -0.21), (0.065, 0.21), (0.0, 0.22)],
                segs=10,
                mat=mat_wood if (row + k) % 2 == 0 else mat_wood_light,
                loc=(-1.44, ly, lz),
                rot=(0, math.pi / 2, 0),
                parent=root,
            )

    # Üppige, strukturierte Efeu-Büsche an den Ecken + kleine Blümchen
    bush_clusters = [
        (-1.35, -0.92, 0.22, 0.28),
        (-1.14, -1.16, 0.17, 0.20),
        (-1.42, -0.66, 0.18, 0.22),
        (1.36, 0.85, 0.22, 0.26),
        (-1.32, 0.90, 0.20, 0.24),
    ]
    for idx, (bx, by, bz, br) in enumerate(bush_clusters):
        # Mehrere kleine überlappende Laub-Puffs statt einer glatten Kugel
        for sub in range(4):
            a = sub * 1.57 + idx
            ox = math.cos(a) * br * 0.42
            oy = math.sin(a) * br * 0.42
            oz = (sub % 2) * br * 0.24
            make_sphere(
                f"bush_{idx}_{sub}",
                radius=br * (0.60 + (sub % 3) * 0.12),
                scale=(1.1, 1.0, 0.85),
                segs=8,
                rings=6,
                mat=mat_leaf if (idx + sub) % 2 == 0 else mat_leaf2,
                loc=(bx + ox, by + oy, bz + oz),
                parent=root,
            )
        if idx < 3:
            for f_i in range(2):
                make_sphere(
                    f"bush_fl_{idx}_{f_i}",
                    radius=0.048,
                    segs=8,
                    rings=6,
                    mat=flower_mats[(idx + f_i) % len(flower_mats)],
                    loc=(bx - 0.10 + f_i * 0.14, by - 0.12, bz + 0.14 + f_i * 0.05),
                    parent=root,
                )

    # Statische Meshes nach Material zusammenführen -> dramatisch weniger Draw-Calls & kleinere GLB-Datei!
    bpy.context.view_layer.update()
    by_mat = {}
    for obj in list(bpy.data.objects):
        if obj.type == "MESH" and obj.data.materials:
            mname = obj.data.materials[0].name
            by_mat.setdefault(mname, []).append(obj)
    for mname, objs in by_mat.items():
        if len(objs) <= 1:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        objs[0].name = f"merged_{mname}"


def main():
    root_dir = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    out_glb = os.path.join(root_dir, "public", "models", "house_botw.glb")
    preview_dir = os.environ.get("PREVIEW_DIR", "")

    build_house_botw()
    export_glb(out_glb)
    if preview_dir:
        render_turntable(preview_dir, "house_botw", target=(0, 0, 1.4), dist=6.2, height=2.2, angles_deg=(-35, 0, 40, 155))


if __name__ == "__main__":
    main()
