"""Erzeugt realistische BotW-/Ghibli-Bäume:
1. tree_ghibli.glb (natürliche Eiche mit feinen gemalten Blattclustern & weichen Kugel-Normalen)
2. tree_pine.glb (alpine Schneetanne mit hängenden Nadelästen & Schneehauben für das Schneebiom)."""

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
    make_tube,
    srgb_to_linear,
    export_glb,
    render_turntable,
)


def create_oak_leaf_image(size=256):
    """Lädt unsere echte gemalte botanische Eichenlaub-Textur (public/textures/oak_leaves.png) und packt sie ins GLB."""
    root_dir = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    tex_path = os.path.join(root_dir, "public", "textures", "oak_leaves.png")
    if os.path.exists(tex_path):
        img = bpy.data.images.load(tex_path, check_existing=False)
        img.name = "ghibli_leaves"
        img.pack()
        return img
    # Fallback falls Datei fehlt
    img = bpy.data.images.new("ghibli_leaves", width=size, height=size, alpha=True)
    img.pack()
    return img


def make_foliage_mat(name: str, leaf_img):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "DITHERED"

    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.88
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.12

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = leaf_img
    tex.extension = "CLIP"

    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Color"

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    nt.links.new(tex.outputs["Color"], mix.inputs["A"])
    nt.links.new(vcol.outputs["Color"], mix.inputs["B"])

    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_tree_oak():
    clear_scene()
    rng = random.Random(2026)

    root = make_empty("tree_ghibli", loc=(0, 0, 0))
    mat_bark = make_mat("bark_tree_oak", 0x5E412A, roughness=0.92)
    mat_bark_root = make_mat("bark_tree_root", 0x4C3320, roughness=0.94)

    # Knorriger, leicht gebogener Eichenstamm
    trunk_pts = [
        (0.00, 0.00, -0.10),
        (0.03, -0.02, 0.40),
        (0.10, -0.05, 1.00),
        (0.12, -0.01, 1.65),
        (0.05, 0.04, 2.25),
        (0.00, 0.05, 2.75),
    ]
    make_tube("trunk_main", trunk_pts, [0.38, 0.26, 0.22, 0.18, 0.14, 0.09], segs=12, mat=mat_bark, parent=root)

    # 5 kräftige, geschwungene Wurzelanläufe
    for i in range(5):
        a = (i / 5) * math.tau + rng.uniform(-0.18, 0.18)
        ca, sa = math.cos(a), math.sin(a)
        r_pts = [
            (ca * 0.14, sa * 0.14, 0.50),
            (ca * 0.30, sa * 0.30, 0.20),
            (ca * 0.50, sa * 0.50, 0.03),
            (ca * 0.68, sa * 0.68, -0.08),
        ]
        make_tube(f"root_{i}", r_pts, [0.135, 0.105, 0.07, 0.025], segs=8, mat=mat_bark_root, parent=root)

    # 5 natürlich ausladende Äste + Nebenäste
    branches = [
        (1.75, 0.25, 1.15, 2.68),
        (1.88, 1.85, 1.05, 2.78),
        (1.82, 3.45, 1.18, 2.58),
        (2.05, 4.95, 0.95, 2.95),
        (2.20, 1.05, 0.85, 3.20),
    ]
    for idx, (z0, ang, reach, z1) in enumerate(branches):
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (0.06, 0.0, z0),
            (ca * reach * 0.45, sa * reach * 0.45, z0 + (z1 - z0) * 0.42),
            (ca * reach * 0.84, sa * reach * 0.84, z0 + (z1 - z0) * 0.80),
            (ca * reach, sa * reach, z1),
        ]
        make_tube(f"branch_{idx}", pts, [0.12, 0.09, 0.062, 0.028], segs=8, mat=mat_bark, parent=root)

    # Realistische, feine Eichen-Blattkrone (natürliches BotW-Waldgrün statt Neon!)
    leaf_img = create_oak_leaf_image(256)
    mat_foliage = make_foliage_mat("ghibli_leaves", leaf_img)

    puffs = [
        (0.02, 0.04, 3.45, 1.20, 1.14, 0.90, 34, 1.06),
        (1.05, 0.28, 2.74, 0.96, 0.92, 0.72, 26, 0.98),
        (-0.32, 0.96, 2.86, 0.94, 0.90, 0.72, 26, 0.96),
        (-1.02, -0.35, 2.64, 0.98, 0.92, 0.72, 26, 0.94),
        (0.28, -0.90, 3.04, 0.86, 0.82, 0.68, 22, 1.02),
        (-0.10, 0.10, 2.62, 0.90, 0.88, 0.62, 18, 0.82),
        (0.32, 0.45, 3.92, 0.76, 0.72, 0.56, 18, 1.10),
    ]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    custom_normals = []
    loop_colors = []

    # Sanfte Licht-Multiplikation (echte Blattfarben kommen bereits aus oak_leaves.png!)
    col_top = Vector((1.06, 1.08, 0.94))
    col_mid = Vector((0.88, 0.95, 0.86))
    col_bot = Vector((0.54, 0.68, 0.66))
    canopy_center = Vector((0.0, 0.0, 2.90))

    for cx, cy, cz, rx, ry, rz, count, bright in puffs:
        p_center = Vector((cx, cy, cz))
        golden = math.pi * (3.0 - math.sqrt(5.0))
        for i in range(count):
            t = (i + 0.5) / count
            z_u = 1.0 - 2.0 * t
            r_xy = math.sqrt(max(0.0, 1.0 - z_u * z_u))
            theta = golden * i + rng.uniform(-0.35, 0.35)
            dir_v = Vector((math.cos(theta) * r_xy, math.sin(theta) * r_xy, z_u))

            radial = rng.uniform(0.76, 1.05)
            pos = p_center + Vector((dir_v.x * rx * radial, dir_v.y * ry * radial, dir_v.z * rz * radial))
            card_size = rng.uniform(0.82, 1.15)

            up_ref = Vector((0, 0, 1)) if abs(dir_v.z) < 0.92 else Vector((1, 0, 0))
            tangent = dir_v.cross(up_ref).normalized()
            bitangent = dir_v.cross(tangent).normalized()
            spin = rng.uniform(0, math.tau)
            cs, sn = math.cos(spin), math.sin(spin)
            u_ax = tangent * cs + bitangent * sn
            v_ax = -tangent * sn + bitangent * cs

            hs = card_size * 0.52
            uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
            global_dir = (pos - canopy_center).normalized()
            soft_n = (dir_v * 0.65 + global_dir * 0.35 + Vector((0, 0, 0.24))).normalized()

            h_factor = max(0.0, min(1.0, (pos.z - 2.15) / 2.1))
            n_up = max(0.0, min(1.0, soft_n.z * 0.5 + 0.5))
            sun_t = max(0.0, min(1.0, h_factor * 0.6 + n_up * 0.4 + rng.uniform(-0.08, 0.08)))
            col_v = col_bot.lerp(col_mid, sun_t * 2.0) if sun_t < 0.5 else col_mid.lerp(col_top, (sun_t - 0.5) * 2.0)
            col_v = col_v * bright
            lin_col = (
                srgb_to_linear(min(1.0, max(0.0, col_v.x))),
                srgb_to_linear(min(1.0, max(0.0, col_v.y))),
                srgb_to_linear(min(1.0, max(0.0, col_v.z))),
                1.0,
            )

            for ax_u, ax_v in ((u_ax, v_ax), ((u_ax * 0.6 + dir_v * 0.8).normalized(), v_ax)):
                corners = [
                    pos - ax_u * hs - ax_v * hs,
                    pos + ax_u * hs - ax_v * hs,
                    pos + ax_u * hs + ax_v * hs,
                    pos - ax_u * hs + ax_v * hs,
                ]
                verts = [bm.verts.new(c) for c in corners]
                face = bm.faces.new(verts)
                for lp, uv in zip(face.loops, uvs):
                    lp[uv_layer].uv = uv
                    custom_normals.append(soft_n)
                    loop_colors.append(lin_col)

    mesh = bpy.data.meshes.new("ghibli_foliage")
    bm.to_mesh(mesh)
    bm.free()
    col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for i, c in enumerate(loop_colors):
        col_attr.data[i].color = c
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.normals_split_custom_set(custom_normals)
    mesh.update()

    foliage_obj = bpy.data.objects.new("ghibli_foliage", mesh)
    bpy.context.collection.objects.link(foliage_obj)
    foliage_obj.data.materials.append(mat_foliage)
    foliage_obj.parent = root

    # Rinde mergen (2 Draw-Calls pro Baum!)
    bpy.context.view_layer.update()
    bark_objs = [o for o in bpy.data.objects if o.type == "MESH" and o.name != "ghibli_foliage"]
    if len(bark_objs) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for o in bark_objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = bark_objs[0]
        bpy.ops.object.join()
        bark_objs[0].name = "tree_bark_merged"


# ------------------------------------------------------------------ 2. Alpine Schneetanne (tree_pine.glb)

def build_tree_pine():
    clear_scene()
    rng = random.Random(303)
    root = make_empty("tree_pine", loc=(0, 0, 0))

    mat_bark = make_mat("bark_pine", 0x523928, roughness=0.92)
    mat_needles = make_mat("foliage_pine_needles", 0x264F3B, roughness=0.88)
    mat_snow = make_mat("snow_pine_cap", 0xE8F0F6, roughness=0.78)

    # Gerader, leicht verjüngter Nadelbaumstamm
    make_tube("pine_trunk", [(0, 0, -0.08), (0.02, 0, 1.2), (0.01, 0.02, 2.8), (0, 0, 4.4)], [0.24, 0.17, 0.10, 0.03], segs=10, mat=mat_bark, parent=root)

    # 5 gestufte, leicht herabhängende Nadelast-Kräne + dicke Schneehauben oben drauf!
    bm_n = bmesh.new()
    bm_s = bmesh.new()

    tiers = [
        (1.35, 1.55, 8),
        (2.05, 1.28, 7),
        (2.70, 1.02, 6),
        (3.32, 0.74, 5),
        (3.92, 0.45, 5),
    ]
    for ti, (zt, rad, nb) in enumerate(tiers):
        for bi in range(nb):
            a = (bi / nb) * math.tau + ti * 0.55 + rng.uniform(-0.15, 0.15)
            ca, sa = math.cos(a), math.sin(a)
            px, py = -sa, ca
            r_len = rad * rng.uniform(0.90, 1.10)
            w_mid = rad * 0.42
            droop = -0.34 - ti * 0.02

            # Fächerförmiger 3D-Nadelzweig (pyramidal-organisch mit Dicke)
            p_base = Vector((ca * 0.06, sa * 0.06, zt + 0.18))
            p_mid_t = Vector((ca * r_len * 0.55, sa * r_len * 0.55, zt + droop * 0.40 + 0.12))
            p_mid_b = Vector((ca * r_len * 0.55, sa * r_len * 0.55, zt + droop * 0.40 - 0.12))
            p_mid_l = Vector((ca * r_len * 0.58 - px * w_mid, sa * r_len * 0.58 - py * w_mid, zt + droop * 0.55))
            p_mid_r = Vector((ca * r_len * 0.58 + px * w_mid, sa * r_len * 0.58 + py * w_mid, zt + droop * 0.55))
            p_tip = Vector((ca * r_len, sa * r_len, zt + droop))

            vb = bm_n.verts.new(p_base)
            vmt = bm_n.verts.new(p_mid_t)
            vmb = bm_n.verts.new(p_mid_b)
            vml = bm_n.verts.new(p_mid_l)
            vmr = bm_n.verts.new(p_mid_r)
            vt = bm_n.verts.new(p_tip)

            for f in (
                (vb, vml, vmt), (vb, vmt, vmr), (vmt, vml, vt), (vmt, vt, vmr),
                (vb, vmb, vml), (vb, vmr, vmb), (vmb, vt, vml), (vmb, vmr, vt),
            ):
                bm_n.faces.new(f)

            # Weiche Schneehaube auf der Oberseite jedes Astes!
            up = Vector((0, 0, 0.055))
            sb = bm_s.verts.new(p_base + up)
            smt = bm_s.verts.new(p_mid_t + up * 1.35)
            sml = bm_s.verts.new(p_mid_l * 0.90 + p_mid_t * 0.10 + up * 0.85)
            smr = bm_s.verts.new(p_mid_r * 0.90 + p_mid_t * 0.10 + up * 0.85)
            st = bm_s.verts.new(p_tip * 0.92 + p_mid_t * 0.08 + up * 0.65)
            sm_bot = bm_s.verts.new(p_mid_t - Vector((0, 0, 0.02)))
            for f in (
                (sb, sml, smt), (sb, smt, smr), (smt, sml, st), (smt, st, smr),
                (sb, sm_bot, sml), (sb, smr, sm_bot), (sm_bot, st, sml), (sm_bot, smr, st),
            ):
                bm_s.faces.new(f)

    # Tannenwipfel
    for bmx, z_lo, z_hi, r0 in ((bm_n, 4.15, 4.85, 0.30), (bm_s, 4.26, 4.92, 0.24)):
        ring = [bmx.verts.new((math.cos(i / 6 * math.tau) * r0, math.sin(i / 6 * math.tau) * r0, z_lo)) for i in range(6)]
        top = bmx.verts.new((0, 0, z_hi))
        bot = bmx.verts.new((0, 0, z_lo))
        for i in range(6):
            j = (i + 1) % 6
            bmx.faces.new((ring[i], ring[j], top))
            bmx.faces.new((bot, ring[j], ring[i]))

    bmesh.ops.recalc_face_normals(bm_n, faces=bm_n.faces)
    bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
    link_mesh("pine_needles", bm_n, mat_needles, parent=root, smooth=True, uv_scale=2.5)
    link_mesh("pine_snow", bm_s, mat_snow, parent=root, smooth=True, uv_scale=2.5)


def main():
    root_dir = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
    preview_dir = os.environ.get("PREVIEW_DIR", "")

    build_tree_oak()
    export_glb(os.path.join(root_dir, "public", "models", "tree_ghibli.glb"))
    if preview_dir:
        render_turntable(preview_dir, "tree_oak", target=(0, 0, 2.3), dist=7.8, height=2.6, angles_deg=(-25,))

    build_tree_pine()
    export_glb(os.path.join(root_dir, "public", "models", "tree_pine.glb"))
    if preview_dir:
        render_turntable(preview_dir, "tree_pine", target=(0, 0, 2.4), dist=8.0, height=2.6, angles_deg=(-25,))


if __name__ == "__main__":
    main()
