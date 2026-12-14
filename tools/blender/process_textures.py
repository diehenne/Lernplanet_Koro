"""Optimiert alle CC0-Photogrammetrie- & KI-Texturen auf 512x512 für public/textures/ (schnell für Tablets & GitHub Pages)
und erzeugt Normal-Maps + Alpha-Cutout für die botanischen Eichenblätter."""

import os
import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "public", "textures")
DL_DIR = "/Users/martinhennen/.gemini/antigravity/brain/95a9fde9-9902-4bf6-9411-66233383c6aa/scratch/pbr_dl"
ART_DIR = "/Users/martinhennen/.gemini/antigravity/brain/95a9fde9-9902-4bf6-9411-66233383c6aa"
os.makedirs(OUT_DIR, exist_ok=True)


def save_array_image(arr: np.ndarray, out_path: str, fmt="JPEG", quality=82):
    """Speichert ein (H, W, 4) float32 [0..1] Array als JPEG oder PNG."""
    h, w, _ = arr.shape
    img = bpy.data.images.new("_tmp_out", width=w, height=h, alpha=(fmt == "PNG"))
    img.pixels.foreach_set(arr.astype(np.float32).ravel())
    scene = bpy.context.scene
    scene.render.image_settings.file_format = fmt
    scene.render.image_settings.color_mode = "RGBA" if fmt == "PNG" else "RGB"
    scene.render.image_settings.quality = quality
    img.save_render(out_path, scene=scene)
    bpy.data.images.remove(img)
    kb = os.path.getsize(out_path) / 1024.0
    print(f"SAVED {os.path.basename(out_path)} ({w}x{h}, {kb:.1f} KB)")


def load_resized(path: str, size: int = 512) -> np.ndarray:
    img = bpy.data.images.load(path, check_existing=False)
    img.scale(size, size)
    arr = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    bpy.data.images.remove(img)
    return arr.reshape((size, size, 4))


def compute_normal_from_rgb(arr: np.ndarray, strength: float = 2.8) -> np.ndarray:
    """Berechnet eine nahtlose OpenGL Tangent-Space Normal-Map aus Luminanz (Sobel-Filter)."""
    h_map = arr[:, :, 0] * 0.30 + arr[:, :, 1] * 0.59 + arr[:, :, 2] * 0.11
    # Periodisches Sobel (nahtlos!)
    tl = np.roll(np.roll(h_map, 1, axis=0), 1, axis=1)
    t = np.roll(h_map, 1, axis=0)
    tr = np.roll(np.roll(h_map, 1, axis=0), -1, axis=1)
    l = np.roll(h_map, 1, axis=1)
    r = np.roll(h_map, -1, axis=1)
    bl = np.roll(np.roll(h_map, -1, axis=0), 1, axis=1)
    b = np.roll(h_map, -1, axis=0)
    br = np.roll(np.roll(h_map, -1, axis=0), -1, axis=1)

    dx = (tr + 2.0 * r + br - (tl + 2.0 * l + bl)) * strength
    dy = (bl + 2.0 * b + br - (tl + 2.0 * t + tr)) * strength
    dz = np.ones_like(dx)
    inv = 1.0 / np.sqrt(dx * dx + dy * dy + dz * dz)

    out = np.ones_like(arr)
    out[:, :, 0] = np.clip(-dx * inv * 0.5 + 0.5, 0.0, 1.0)
    out[:, :, 1] = np.clip(dy * inv * 0.5 + 0.5, 0.0, 1.0)
    out[:, :, 2] = np.clip(dz * inv * 0.5 + 0.5, 0.0, 1.0)
    return out


def make_neutral_tintable(arr: np.ndarray, target_mean: float = 0.78) -> np.ndarray:
    """Hebt eine Textur leicht auf eine helle neutrale Basis an, damit Biomfarben sauber multiplizieren."""
    out = arr.copy()
    lum = np.mean(out[:, :, :3])
    if lum > 0.05:
        gain = min(1.8, target_mean / lum)
        out[:, :, :3] = np.clip(out[:, :, :3] * gain, 0.0, 1.0)
    return out


def build_oak_leaves_rgba(src_path: str, out_path: str, size: int = 512):
    """Wandelt den gemalten Eichenlaub-Cluster auf schwarzem Hintergrund in ein gestochen scharfes RGBA-PNG
    mit grünem Edge-Padding (keine schwarzen Mipmap-Ränder!)."""
    arr = load_resized(src_path, size)
    rgb = arr[:, :, :3]
    # Helligkeit & Grün-Dominanz trennt das Laub gestochen scharf vom reinen Schwarz
    mx = np.max(rgb, axis=2)
    alpha = np.clip((mx - 0.045) / 0.085, 0.0, 1.0)

    # Edge-Padding: Farbe 6 Pixel weit in den transparenten Bereich dilatieren (Anti-Black-Halo!)
    padded = rgb.copy()
    mask = alpha > 0.35
    for _ in range(8):
        if np.all(mask):
            break
        acc = np.zeros_like(padded)
        cnt = np.zeros((size, size), dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            m_s = np.roll(np.roll(mask, dy, axis=0), dx, axis=1)
            c_s = np.roll(np.roll(padded, dy, axis=0), dx, axis=1)
            acc += c_s * m_s[:, :, None]
            cnt += m_s.astype(np.float32)
        fill = (~mask) & (cnt > 0)
        padded[fill] = acc[fill] / cnt[fill, None]
        mask = mask | fill

    # Verbleibende äußere Pixel auf mittleres Waldgrün setzen
    padded[~mask] = np.array([0.28, 0.48, 0.18], dtype=np.float32)

    out = np.empty((size, size, 4), dtype=np.float32)
    out[:, :, :3] = np.clip(padded, 0.0, 1.0)
    out[:, :, 3] = alpha
    save_array_image(out, out_path, fmt="PNG", quality=95)


def main():
    # Blender sRGB-Export korrekt (Standard, keine AgX-Verfälschung auf Texturen!)
    bpy.context.scene.view_settings.view_transform = "Standard"
    bpy.context.scene.view_settings.look = "None"

    # 1. Alle 7 Poly Haven CC0 Photogrammetrie-Sets -> 512x512 JPEG
    for slot in ("cobble", "rock", "bark", "wood", "roof", "leather", "fabric"):
        for kind in ("diff", "norm"):
            src = os.path.join(DL_DIR, f"{slot}_{kind}.jpg")
            if not os.path.exists(src):
                continue
            arr = load_resized(src, 512)
            # Für einfärbbare Materialien (fabric, cobble) leicht aufhellen, damit Vertex-/Biomfarben gut wirken
            if slot == "fabric" and kind == "diff":
                arr = make_neutral_tintable(arr, 0.85)
            elif slot == "cobble" and kind == "diff":
                arr = make_neutral_tintable(arr, 0.72)
            save_array_image(arr, os.path.join(OUT_DIR, f"{slot}_{kind}.jpg"), fmt="JPEG", quality=82)

    # 2. Meadow Grass (Nano Banana) -> 512x512 Albedo + berechnete Normal-Map
    meadow_src = os.path.join(ART_DIR, "meadow_grass_1797199038692.jpg")
    if os.path.exists(meadow_src):
        m_arr = load_resized(meadow_src, 512)
        # Leicht neutralisieren, damit Biom-Vertexfarben (Grün, Schnee, Wüste, Sumpf) perfekt harmonieren!
        m_norm = compute_normal_from_rgb(m_arr, strength=2.6)
        m_tint = make_neutral_tintable(m_arr, 0.76)
        save_array_image(m_tint, os.path.join(OUT_DIR, "meadow_diff.jpg"), fmt="JPEG", quality=82)
        save_array_image(m_norm, os.path.join(OUT_DIR, "meadow_norm.jpg"), fmt="JPEG", quality=80)

    # 3. Cottage Plaster (Nano Banana) -> 512x512 Albedo + Normal-Map
    plaster_src = os.path.join(ART_DIR, "cottage_plaster_1797199057186.jpg")
    if os.path.exists(plaster_src):
        p_arr = load_resized(plaster_src, 512)
        p_norm = compute_normal_from_rgb(p_arr, strength=2.2)
        save_array_image(p_arr, os.path.join(OUT_DIR, "plaster_diff.jpg"), fmt="JPEG", quality=82)
        save_array_image(p_norm, os.path.join(OUT_DIR, "plaster_norm.jpg"), fmt="JPEG", quality=80)

    # 4. Botanischer Eichenlaub-Cluster (Nano Banana) -> 512x512 RGBA PNG mit Edge-Padding!
    leaves_src = os.path.join(ART_DIR, "oak_leaves_1797199038260.jpg")
    if os.path.exists(leaves_src):
        build_oak_leaves_rgba(leaves_src, os.path.join(OUT_DIR, "oak_leaves.png"), size=512)


if __name__ == "__main__":
    main()
