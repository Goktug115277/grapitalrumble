import os, json, requests, concurrent.futures

BASE = "/home/goktug/.gemini/antigravity/scratch/rumbleverse-royale"

def download(url, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) > 100:
        return f"CACHED {os.path.basename(dest)}"
    r = requests.get(url, timeout=30)
    r.raise_for_status()
    with open(dest, "wb") as f:
        f.write(r.content)
    return f"OK {os.path.basename(dest)} ({len(r.content)//1024}KB)"

tasks = []

# 1. Three.js r170 ES modules & addons (local vendor for zero external runtime dependency)
THREE_VER = "0.170.0"
THREE_BASE = f"https://cdn.jsdelivr.net/npm/three@{THREE_VER}"
three_files = [
    ("build/three.module.min.js", "vendor/three/three.module.min.js"),
    ("build/three.core.min.js", "vendor/three/three.core.min.js"),
    ("examples/jsm/loaders/GLTFLoader.js", "vendor/three/addons/GLTFLoader.js"),
    ("examples/jsm/loaders/DRACOLoader.js", "vendor/three/addons/DRACOLoader.js"),
    ("examples/jsm/loaders/RGBELoader.js", "vendor/three/addons/RGBELoader.js"),
    ("examples/jsm/utils/BufferGeometryUtils.js", "vendor/three/addons/BufferGeometryUtils.js"),
    ("examples/jsm/utils/SkeletonUtils.js", "vendor/three/addons/SkeletonUtils.js"),
    ("examples/jsm/postprocessing/EffectComposer.js", "vendor/three/addons/EffectComposer.js"),
    ("examples/jsm/postprocessing/Pass.js", "vendor/three/addons/Pass.js"),
    ("examples/jsm/postprocessing/RenderPass.js", "vendor/three/addons/RenderPass.js"),
    ("examples/jsm/postprocessing/UnrealBloomPass.js", "vendor/three/addons/UnrealBloomPass.js"),
    ("examples/jsm/postprocessing/OutputPass.js", "vendor/three/addons/OutputPass.js"),
    ("examples/jsm/postprocessing/ShaderPass.js", "vendor/three/addons/ShaderPass.js"),
    ("examples/jsm/postprocessing/MaskPass.js", "vendor/three/addons/MaskPass.js"),
    ("examples/jsm/shaders/LuminosityHighPassShader.js", "vendor/three/addons/LuminosityHighPassShader.js"),
    ("examples/jsm/shaders/CopyShader.js", "vendor/three/addons/CopyShader.js"),
    ("examples/jsm/shaders/OutputShader.js", "vendor/three/addons/OutputShader.js"),
    ("examples/jsm/libs/draco/gltf/draco_decoder.js", "vendor/three/draco/draco_decoder.js"),
    ("examples/jsm/libs/draco/gltf/draco_decoder.wasm", "vendor/three/draco/draco_decoder.wasm"),
    ("examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js", "vendor/three/draco/draco_wasm_wrapper.js"),
]
for src, dst in three_files:
    tasks.append((f"{THREE_BASE}/{src}", os.path.join(BASE, dst)))

# 2. Rigged 3D Humanoid Characters + Sports Car (MIT from Three.js repo)
gh_models = [
    ("https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Soldier.glb", "assets/models/Soldier.glb"),
    ("https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Xbot.glb", "assets/models/Xbot.glb"),
    ("https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Michelle.glb", "assets/models/Michelle.glb"),
    ("https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb", "assets/models/ferrari.glb"),
]
for url, dst in gh_models:
    tasks.append((url, os.path.join(BASE, dst)))

# 3. Poly Haven HDRI (1k sunny coastal sky)
r = requests.get("https://api.polyhaven.com/files/blue_lagoon_sunny", timeout=10).json()
hdri_url = r["hdri"]["1k"]["hdr"]["url"]
tasks.append((hdri_url, os.path.join(BASE, "assets/hdri/blue_lagoon_sunny_1k.hdr")))

# 4. Poly Haven PBR Textures (1k jpg: Diffuse, nor_gl, Rough)
pbr_sets = [
    "asphalt_02",
    "brick_pavement_02",
    "brick_wall_001",
    "concrete_floor_02",
    "aerial_grass_rock",
    "blue_plaster_weathered",
]
for tex in pbr_sets:
    try:
        info = requests.get(f"https://api.polyhaven.com/files/{tex}", timeout=10).json()
        for chan, fname in [("Diffuse", "diff.jpg"), ("nor_gl", "nor.jpg"), ("Rough", "rough.jpg")]:
            if chan in info and "1k" in info[chan]:
                fmt = "jpg" if "jpg" in info[chan]["1k"] else "png"
                url = info[chan]["1k"][fmt]["url"]
                tasks.append((url, os.path.join(BASE, f"assets/textures/pbr/{tex}/{fname}")))
    except Exception as e:
        print(f"WARN tex {tex}: {e}")

# 5. Poly Haven Photogrammetry 3D Models (1k gltf + included bin/textures)
ph_models = [
    "wooden_crate_01",
    "island_tree_01",
    "street_lamp_01",
    "fire_hydrant",
    "metal_trash_can",
    "WoodenChair_01",
    "concrete_road_barrier",
    "painted_wooden_bench",
    "Barrel_01",
    "cannon_01",
    "coast_rocks_01",
]
for m in ph_models:
    try:
        info = requests.get(f"https://api.polyhaven.com/files/{m}", timeout=10).json()
        g = info["gltf"]["1k"]["gltf"]
        mdir = os.path.join(BASE, f"assets/models/{m}")
        tasks.append((g["url"], os.path.join(mdir, f"{m}.gltf")))
        for inc_rel, inc_obj in g.get("include", {}).items():
            tasks.append((inc_obj["url"], os.path.join(mdir, inc_rel)))
    except Exception as e:
        print(f"WARN model {m}: {e}")

print(f"Downloading {len(tasks)} files in parallel...")
errors = []
with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
    futs = {ex.submit(download, u, d): (u, d) for u, d in tasks}
    for fut in concurrent.futures.as_completed(futs):
        try:
            print(fut.result())
        except Exception as e:
            u, d = futs[fut]
            errors.append((d, str(e)))
            print("ERR:", d, e)

print(f"Done! Errors: {len(errors)}")
