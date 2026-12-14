"""Erzeugt realistische Gefährten & Kreaturen im BotW-Stil:
puppy.glb (Begleithund mit Gelenken), korok.glb (echter BotW-Waldgeist), slime.glb (Chuchu-Schleim)."""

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


# ------------------------------------------------------------------ 1. Realistisches Abenteuer-Hündchen (puppy.glb)

def build_puppy():
    clear_scene()
    mat_fur = make_mat("fur_pup_main", 0xC68944, roughness=0.82)
    mat_light = make_mat("fur_pup_light", 0xF0DFC2, roughness=0.84)
    mat_dark = make_mat("fur_pup_dark", 0x4E2E18, roughness=0.72)
    mat_nose = make_mat("fur_pup_nose", 0x221610, roughness=0.35)
    mat_bandana = make_mat("fabric_bandana", 0xC43D38, roughness=0.84)
    mat_gold = make_mat("metal_tag", 0xE6B948, roughness=0.32, metallic=0.6)
    mat_iris = make_mat("eye_iris", 0x5C3516, roughness=0.14, use_vcol=False)
    mat_white = make_mat("eye_sclera", 0xF5F2EB, roughness=0.22, use_vcol=False)
    mat_shine = make_mat("eye_shine", 0xFFFFFF, roughness=0.1, emissive_hex=0xFFFFFF, emissive_strength=0.45, use_vcol=False)

    root = make_empty("puppy_root", loc=(0, 0, 0))

    # Natürlicher Hundekörper (kräftige Brust vorne -Y, schlanke Taille, runde Hüfte +Y)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=20, radius=0.19)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        y *= 1.65
        x *= 0.88
        z *= 0.92
        # Brust tiefer & kräftiger vorne (-Y), Taille schlanker hinten
        if y < 0:
            z -= 0.03 * (-y / 0.30)
            x *= 1.08
        else:
            z += 0.02 * (y / 0.30)
        v.co = Vector((x, y, z + 0.34))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("pup_body", bm, mat_fur, parent=root, smooth=True, uv_scale=4.0)

    # Helles Brustfell
    make_sphere("pup_chest", radius=0.14, scale=(0.85, 0.82, 1.05), segs=18, rings=12, mat=mat_light, loc=(0, -0.22, 0.33), parent=root)

    # Rotes Abenteuer-Halstuch eng um den Hals + kleine goldene Hundemarke
    make_lathe("pup_collar", [(0, -0.025), (0.118, -0.025), (0.128, 0.0), (0.115, 0.028), (0, 0.028)], segs=20, mat=mat_bandana, loc=(0, -0.22, 0.42), rot=(-0.52, 0, 0), parent=root)
    make_sphere("pup_bandana_tip", radius=0.068, scale=(1.1, 0.38, 1.25), segs=12, rings=8, mat=mat_bandana, loc=(0, -0.32, 0.34), rot=(0.25, 0, 0), parent=root)
    make_sphere("pup_tag", radius=0.024, scale=(1, 0.4, 1), segs=10, rings=8, mat=mat_gold, loc=(0, -0.34, 0.38), parent=root)

    # 4 bewegliche Beine (weich in Schulter & Hüfte eingebettet!)
    leg_coords = [
        (-0.10, -0.17),  # vorne links
        (0.10, -0.17),   # vorne rechts
        (-0.10, 0.15),   # hinten links
        (0.10, 0.15),    # hinten rechts
    ]
    for idx, (lx, ly) in enumerate(leg_coords):
        leg = make_empty(f"leg_{idx}", loc=(lx, ly, 0.28), parent=root)
        make_lathe(f"pup_leg_{idx}", [(0, -0.25), (0.042, -0.24), (0.046, -0.11), (0.056, 0.0), (0.042, 0.05), (0, 0.07)], segs=14, mat=mat_fur, parent=leg)
        make_sphere(f"pup_paw_{idx}", radius=0.050, scale=(0.95, 1.32, 0.60), segs=14, rings=10, mat=mat_light, loc=(0, -0.025, -0.255), parent=leg)

    # Wedelnder buschiger Hundeschwanz
    tail = make_empty("tail", loc=(0, 0.28, 0.40), parent=root)
    t_pts = catmull_rom([(0, 0, 0), (0, 0.11, 0.06), (0, 0.18, 0.17), (0, 0.15, 0.27)], 3)
    make_tube("pup_tail_fur", t_pts, [0.048, 0.058, 0.064, 0.062, 0.055, 0.045, 0.036, 0.028, 0.020, 0.012], segs=12, mat=mat_fur, parent=tail)

    # Kopf (mit eigenem Pivot 'head' für neugieriges Neigen!)
    head = make_empty("head", loc=(0, -0.28, 0.48), parent=root)
    bm_h = bmesh.new()
    bmesh.ops.create_uvsphere(bm_h, u_segments=28, v_segments=20, radius=0.165)
    for v in bm_h.verts:
        x, y, z = v.co.x * 1.0, v.co.y * 1.08, v.co.z * 0.96
        if y < -0.06:
            front = max(0.0, (-y - 0.06) / 0.12)
            env = math.exp(-((z + 0.04) / 0.085) ** 2) * math.exp(-(x / 0.11) ** 2)
            y -= 0.145 * front * env
            x *= 1.0 - 0.28 * min(1.0, front) * env
        v.co = Vector((x, y, z))
    bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
    link_mesh("pup_skull", bm_h, mat_fur, parent=head, smooth=True, uv_scale=4.0)

    make_sphere("pup_muzzle", radius=0.085, scale=(1.05, 1.15, 0.72), segs=18, rings=12, mat=mat_light, loc=(0, -0.17, -0.055), parent=head)
    make_sphere("pup_nose", radius=0.036, scale=(1.2, 0.9, 0.8), segs=14, rings=10, mat=mat_nose, loc=(0, -0.272, -0.030), parent=head)

    # Weiche Schlappohren
    for s in (-1, 1):
        e_pts = catmull_rom([(s * 0.115, 0.01, 0.095), (s * 0.175, -0.01, 0.04), (s * 0.185, -0.03, -0.06), (s * 0.155, -0.04, -0.14)], 3)
        make_tube(f"pup_ear_{s}", e_pts, [(0.042, 0.024)] * 3 + [(0.052, 0.022)] * 4 + [(0.044, 0.018), (0.032, 0.014), (0.016, 0.008)], segs=10, mat=mat_dark, parent=head)
        # Augen
        make_sphere(f"pup_sclera_{s}", radius=0.038, scale=(1.05, 0.55, 0.98), segs=14, rings=10, mat=mat_white, loc=(s * 0.075, -0.155, 0.035), rot=(0, 0, -s * 0.35), parent=head)
        make_sphere(f"pup_iris_{s}", radius=0.030, scale=(0.95, 0.45, 1.02), segs=14, rings=10, mat=mat_iris, loc=(s * 0.080, -0.168, 0.035), rot=(0, 0, -s * 0.35), parent=head)
        make_sphere(f"pup_hl_{s}", radius=0.010, segs=8, rings=6, mat=mat_shine, loc=(s * 0.088, -0.184, 0.045), parent=head)

    join_by_parent_and_material(exclude_prefixes=())


# ------------------------------------------------------------------ 2. Authentischer BotW-Waldgeist / Korok (korok.glb)

def build_korok():
    clear_scene()
    mat_wood = make_mat("bark_korok_body", 0x7A5B36, roughness=0.88)
    mat_wood_dk = make_mat("bark_korok_root", 0x5A4125, roughness=0.90)
    mat_leaf = make_mat("korok_leaf_mask", 0x58A642, roughness=0.76)
    mat_leaf_stem = make_mat("korok_leaf_top", 0x74BD48, roughness=0.74)
    mat_dark = make_mat("korok_cutout", 0x1D140E, roughness=0.4)
    mat_pack = make_mat("leather_korok_pack", 0x9C6838, roughness=0.80)

    root = make_empty("korok_root", loc=(0, 0, 0))

    # Organischer kleiner Holzkörper (wie ein knorriger Ast / Wurzelgeist in BotW)
    make_lathe(
        "korok_body",
        [
            (0.0, 0.09),
            (0.14, 0.11),
            (0.21, 0.24),
            (0.22, 0.38),
            (0.18, 0.52),
            (0.12, 0.62),
            (0.05, 0.68),
            (0.0, 0.70),
        ],
        segs=20,
        mat=mat_wood,
        parent=root,
    )
    # Kleine Wurzelbeinchen & Astärmchen
    for s in (-1, 1):
        make_tube(f"korok_leg_{s}", [(s * 0.08, 0, 0.14), (s * 0.09, -0.02, 0.05), (s * 0.10, -0.05, 0.01)], [0.042, 0.036, 0.028], segs=10, mat=mat_wood_dk, parent=root)
        make_tube(f"korok_arm_{s}", [(s * 0.17, 0.0, 0.38), (s * 0.28, -0.04, 0.42), (s * 0.36, -0.08, 0.48)], [0.036, 0.028, 0.018], segs=10, mat=mat_wood_dk, parent=root)

    # Geschnitzte 3D-Blattmaske vorne (-Y) mit geschwungener Ahorn-/Eichenblatt-Silhouette!
    bm_m = bmesh.new()
    segs = 24
    # Blattrand mit 5 stilisierten Lappen (BotW-Korok-Maske!)
    outer_v = []
    inner_v = []
    for i in range(segs):
        a = (i / segs) * math.tau
        lobe = 1.0 + 0.18 * math.cos(a * 5.0 - math.pi / 2) + 0.10 * math.sin(a)
        rx = 0.24 * lobe
        rz = 0.26 * lobe
        x = math.cos(a) * rx
        z = math.sin(a) * rz + 0.44
        # Sanft um das Gesicht gebogen
        y = -0.215 + (x * x + (z - 0.44) ** 2) * 0.35
        outer_v.append(bm_m.verts.new((x, y, z)))
        inner_v.append(bm_m.verts.new((x, y + 0.036, z)))
    c_front = bm_m.verts.new((0, -0.235, 0.44))
    c_back = bm_m.verts.new((0, -0.195, 0.44))
    for i in range(segs):
        j = (i + 1) % segs
        bm_m.faces.new((c_front, outer_v[j], outer_v[i]))
        bm_m.faces.new((c_back, inner_v[i], inner_v[j]))
        bm_m.faces.new((outer_v[i], outer_v[j], inner_v[j], inner_v[i]))
    bmesh.ops.recalc_face_normals(bm_m, faces=bm_m.faces)
    link_mesh("korok_mask", bm_m, mat_leaf, parent=root, smooth=True, uv_scale=3.0)

    # Geschnitzte dunkle Augenlöcher & kleines 'o'-Mündchen
    for s in (-1, 1):
        make_sphere(f"korok_eye_{s}", radius=0.038, scale=(0.95, 0.45, 1.15), segs=12, rings=8, mat=mat_dark, loc=(s * 0.085, -0.228, 0.475), parent=root)
    make_sphere("korok_mouth", radius=0.022, scale=(1.1, 0.45, 0.9), segs=10, rings=8, mat=mat_dark, loc=(0, -0.230, 0.385), parent=root)

    # Kleiner Wander-Rucksack auf dem Rücken des Koroks (wie in TotK/BotW!)
    make_sphere("korok_pack", radius=0.14, scale=(1.05, 0.78, 1.15), segs=14, rings=10, mat=mat_pack, loc=(0, 0.22, 0.36), parent=root)

    # Zweig + fröhliches Zwillingsblatt-Propellerchen oben auf dem Kopf
    make_tube("korok_stem", [(0, 0, 0.65), (0.02, 0.01, 0.78), (0.04, 0.02, 0.88)], [0.024, 0.018, 0.012], segs=8, mat=mat_wood_dk, parent=root)
    for s in (-1, 1):
        make_sphere(f"korok_top_leaf_{s}", radius=0.12, scale=(1.4, 0.62, 0.16), segs=12, rings=8, mat=mat_leaf_stem, loc=(0.04 + s * 0.14, 0.02, 0.89), rot=(0.2, s * -0.25, s * 0.3), parent=root)

    join_by_parent_and_material(exclude_prefixes=("korok_stem", "korok_mask", "korok_top_leaf"))


# ------------------------------------------------------------------ 3. BotW Chuchu-Schleim (slime.glb)

def build_slime():
    clear_scene()
    mat_gel = make_mat("slime_gel", 0x52B86A, roughness=0.12)
    mat_core = make_mat("slime_core", 0xA8F090, roughness=0.2, emissive_hex=0x78E068, emissive_strength=0.6, use_vcol=False)
    mat_dark = make_mat("eye_pupil", 0x16120E, roughness=0.1, use_vcol=False)
    mat_white = make_mat("eye_sclera", 0xF7F5EE, roughness=0.15, use_vcol=False)

    root = make_empty("slime_root", loc=(0, 0, 0))
    # Organische Tropfenform (Chuchu)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=20, radius=0.42)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Unten breit & flach aufliegend, oben leicht spitz zulaufend
        t = (z + 0.42) / 0.84
        squeeze = 1.18 - 0.52 * (t ** 1.4)
        x *= squeeze
        y *= squeeze
        z = (z + 0.42) * 0.88
        if z < 0.03:
            z *= 0.35
        v.co = Vector((x, y, z))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    body = link_mesh("slime_body", bm, mat_gel, parent=root, smooth=True, uv_scale=2.0)

    # Leuchtender Kern & gelbe/weiße Chuchu-Augen
    make_sphere("slime_core", radius=0.18, segs=14, rings=10, mat=mat_core, loc=(0, 0, 0.24), parent=body)
    for s in (-1, 1):
        make_sphere(f"slime_eye_w_{s}", radius=0.072, scale=(1.0, 0.55, 1.0), segs=14, rings=10, mat=mat_white, loc=(s * 0.14, -0.35, 0.34), parent=body)
        make_sphere(f"slime_eye_p_{s}", radius=0.042, scale=(1.0, 0.5, 1.0), segs=12, rings=8, mat=mat_dark, loc=(s * 0.14, -0.382, 0.34), parent=body)


def main():
    root_dir = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    preview_dir = os.environ.get("PREVIEW_DIR", "")

    for name, fn, tgt, dist, h in (
        ("puppy", build_puppy, (0, 0, 0.38), 1.9, 0.58),
        ("korok", build_korok, (0, 0, 0.45), 2.1, 0.62),
        ("slime", build_slime, (0, 0, 0.36), 2.0, 0.55),
    ):
        fn()
        export_glb(os.path.join(root_dir, "public", "models", f"{name}.glb"))
        if preview_dir:
            render_turntable(preview_dir, name, target=tgt, dist=dist, height=h, angles_deg=(-28,))


if __name__ == "__main__":
    main()
