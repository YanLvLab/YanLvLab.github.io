#!/usr/bin/env python3
"""Write data/focal.json: normalized face boxes for square preview tiles.

Display metadata only. Does not modify images/, posts.json, model_media.json,
or the nightly updater. Tiles whose key is absent are framed in the browser
when FaceDetector is available.

  python3 scripts/focal.py
"""
import json, os, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "posts.json")
OUT = os.path.join(ROOT, "data", "focal.json")
MODEL_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
MODEL = os.environ.get("FACE_MODEL") or os.path.join("/tmp", "face_detection_yunet_2023mar.onnx")


def stem(path):
    base = os.path.basename(path)
    return os.path.splitext(base)[0]


def ensure_model():
    if os.path.isfile(MODEL) and os.path.getsize(MODEL) > 100000:
        return
    os.makedirs(os.path.dirname(MODEL), exist_ok=True)
    print("download", MODEL_URL, file=sys.stderr)
    urllib.request.urlretrieve(MODEL_URL, MODEL + ".part")
    os.replace(MODEL + ".part", MODEL)


def collect():
    posts = json.load(open(DATA, encoding="utf-8")).get("posts") or []
    rels = []
    seen = set()
    for post in posts:
        images = post.get("images") or []
        thumbs = post.get("thumbs") or []
        for i, img in enumerate(images):
            thumb = thumbs[i] if i < len(thumbs) else ""
            rel = thumb if thumb and os.path.isfile(os.path.join(ROOT, thumb)) else img
            if not rel or rel in seen:
                continue
            if not os.path.isfile(os.path.join(ROOT, rel)):
                continue
            seen.add(rel)
            rels.append(rel)
    return rels


def detect_all(rels):
    import cv2
    det = cv2.FaceDetectorYN.create(MODEL, "", (320, 320), 0.35, 0.3, 5000)
    faces = {}

    def run(rel, score):
        img = cv2.imread(os.path.join(ROOT, rel))
        if img is None:
            return []
        h, w = img.shape[:2]
        det.setScoreThreshold(score)
        det.setInputSize((w, h))
        _, found = det.detect(img)
        out = []
        if found is None:
            return out
        for f in found:
            x, y, bw, bh, sc = float(f[0]), float(f[1]), float(f[2]), float(f[3]), float(f[-1])
            if sc < score or bw <= 1 or bh <= 1:
                continue
            out.append((bw * bh, sc, x / w, y / h, bw / w, bh / h))
        return out

    for rel in rels:
        found = run(rel, 0.55) or run(rel, 0.35)
        key = stem(rel)
        if not found:
            faces[key] = None
            continue
        found.sort(reverse=True)
        _, _, x, y, bw, bh = found[0]
        faces[key] = [round(x, 4), round(y, 4), round(bw, 4), round(bh, 4)]
    return faces


def main():
    try:
        import cv2  # noqa: F401
    except ImportError:
        raise SystemExit("opencv is required to rebuild focal.json (pip install opencv-python-headless)")
    ensure_model()
    rels = collect()
    faces = detect_all(rels)
    hit = sum(1 for v in faces.values() if v)
    doc = {
        "_note": "网格预览的人脸框，相对整张图的 [x, y, w, h]（0–1）。不改原图，也不写入 posts.json。null 表示已检测、画面中没有人脸。缺条目时页面在支持的浏览器里补测。",
        "faces": dict(sorted(faces.items())),
    }
    tmp = OUT + ".part"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, OUT)
    print(json.dumps({"images": len(rels), "faces": hit, "none": len(faces) - hit, "path": "data/focal.json"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
