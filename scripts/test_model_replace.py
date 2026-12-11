#!/usr/bin/env python3
"""Retention check for posts already on the site before this batch.

Posts on b873f7d keep their images, prompts, categories, and membership.
Gallery labels already on that commit stay as they were. Later manual labels
are not cleared, and an empty replace of model_media.json is not applied.
"""
import json, os, subprocess, sys
from collections import Counter

BASE = "c9777f148a8742e1d510cc539f63f614596245e5"
PRE = "b873f7de179db72b2afbcee288ba867922872870"
KEEP_SAME = ("images", "thumbs", "prompt", "caption", "text", "thread", "category", "series", "in_feed", "prompt_source")
LABELED = {
    "2123056954772005040": ["韩书允"],
    "2123443682967748917": ["林知夏"],
    "2123266263506178057": ["姜宥娜", "姜宥娜", "姜宥娜", "姜宥娜"],
    "2124692595398136229": ["韩书允", "韩书允", "韩书允", "韩书允"],
    "2124763163321393279": ["林知夏"],
    "2124701323652403611": ["姜宥娜", "姜宥娜", "姜宥娜", "姜宥娜"],
}


def git_json(path, rev=BASE):
    raw = subprocess.check_output(["git", "show", f"{rev}:{path}"])
    return json.loads(raw.decode())


def main():
    old = git_json("data/posts.json")
    pre = git_json("data/posts.json", PRE)
    new = json.load(open("data/posts.json", encoding="utf-8"))
    old_posts = {p["id"]: p for p in old["posts"]}
    pre_posts = {p["id"]: p for p in pre["posts"]}
    new_posts = {p["id"]: p for p in new["posts"]}
    assert set(old_posts) <= set(pre_posts) <= set(new_posts)
    for pid, prev in pre_posts.items():
        cur = new_posts[pid]
        for key in KEEP_SAME:
            assert prev.get(key) == cur.get(key), (pid, key)
        if pid not in LABELED:
            assert cur.get("image_models") == [None] * len(cur.get("images") or [])
            assert cur.get("models") == []
        for rel in (cur.get("images") or []) + (cur.get("thumbs") or []):
            assert os.path.isfile(rel) and os.path.getsize(rel) > 800, rel
    counts = Counter()
    for pid, labels in LABELED.items():
        assert new_posts[pid]["image_models"] == labels
        assert new_posts[pid]["in_feed"] is False
        assert not new_posts[pid].get("prompt")
        for lab in labels:
            counts[lab] += 1
    you = "姜宥娜"
    assert [ord(c) for c in you] == [0x59DC, 0x5BA5, 0x5A1C]
    assert counts["韩书允"] == 5 and counts["林知夏"] == 2 and counts[you] == 8
    feed = [p for p in new["posts"] if p.get("in_feed") is not False and not p.get("suppressed")]
    assert len(old["posts"]) == 152
    assert len(pre["posts"]) == 192
    assert len(new["posts"]) == 445
    assert len(feed) == 326
    assert sum(len(p["images"]) for p in new["posts"]) == 617
    echoes = [p for p in new["posts"] if p.get("category") == "灵感回响"]
    assert len(echoes) == 65 and sum(len(p["images"]) for p in echoes) == 82
    wind = new_posts["2127426385065152896"]
    glance = new_posts["2127588509167005920"]
    step = new_posts["2128143764615299377"]
    for quiet in (wind, glance, step):
        assert quiet["category"] == "灵感回响" and quiet["in_feed"] is False and not quiet.get("prompt")
        assert quiet["models"] == [] and quiet["image_models"] == [None]
        assert os.path.isfile(quiet["images"][0]) and os.path.isfile(quiet["thumbs"][0])
    assert step["text"].startswith("One lifted step") and "#AIart" in step["text"]
    quiet_ids = {wind["id"], glance["id"], step["id"]}
    assert all(p.get("in_feed") is True and not p.get("prompt") for p in echoes if p["id"] not in quiet_ids)
    assert "2121985063353237859" not in new_posts
    violet = new_posts["2121647597672669387"]
    assert violet["media"][0]["src"].endswith("HXLOH6CaUAAhqJE.jpg")
    assert violet["prompt"] and violet["in_feed"] is True
    thread = new_posts["2124719959389691906"]
    assert thread["in_feed"] is True and thread["prompt_source"] == "thread" and "连体衣" in thread["prompt"]
    assert "2124718331466862876" not in new_posts
    assert "2125573275057344808" not in new_posts
    mirror = new_posts["2124868239339753937"]
    assert mirror["in_feed"] is True and mirror["category"] == "内衣私房" and mirror["category"] not in ("其他", "偏殿")
    gallery = Counter(lab for p in new["posts"] for lab in (p.get("image_models") or []) if lab)
    assert gallery["韩书允"] == 148 and gallery["林知夏"] == 60 and gallery["姜宥娜"] == 39
    han = new_posts["2127620386842149316"]
    assert han["image_models"] == ["韩书允"] and han["in_feed"] is False and not han.get("prompt")
    lin_morning = new_posts["2127600058791338303"]
    assert lin_morning["image_models"] == ["林知夏", "林知夏", "林知夏"] and lin_morning["in_feed"] is False and not lin_morning.get("prompt")
    lin_latte = new_posts["2127561314566353288"]
    assert lin_latte["image_models"] == ["林知夏"] and lin_latte["in_feed"] is False and not lin_latte.get("prompt")
    kang = new_posts["2127590549477863637"]
    assert kang["image_models"] == ["姜宥娜", "姜宥娜", "姜宥娜"] and kang["in_feed"] is False and not kang.get("prompt")
    assert "姜宵娜" not in json.dumps(new, ensure_ascii=False)
    for excluded in ("2127621405256937793", "2127769667574067311", "2127702528796262760", "2127690469710995898", "2127646640152690781"):
        assert excluded not in new_posts
    for pid, lab in (("2127238437162139808", "韩书允"), ("2127231617823605098", "林知夏")):
        assert new_posts[pid]["image_models"] == [lab, lab, lab, lab]
        assert new_posts[pid]["in_feed"] is False and not new_posts[pid].get("prompt")
        assert len(new_posts[pid]["images"]) == 4 and len(new_posts[pid]["thumbs"]) == 4
    assert new["profile"]["followers"] == 5702
    assert "2126340960649175393" not in new_posts
    lin_mirror = new_posts["2128133956000534834"]
    assert lin_mirror["image_models"] == ["林知夏"] and lin_mirror["in_feed"] is False and not lin_mirror.get("prompt")
    study = new_posts["2127973057956602245"]
    assert study["image_models"] == ["韩书允", "韩书允", "韩书允", "韩书允"] and study["in_feed"] is False and not study.get("prompt")
    kang_morning = new_posts["2127960605856497849"]
    assert kang_morning["image_models"] == ["姜宥娜", "姜宥娜", "姜宥娜"] and kang_morning["in_feed"] is False and not kang_morning.get("prompt")
    han_winter = new_posts["2127955106813583571"]
    assert han_winter["image_models"] == ["韩书允", "韩书允", "韩书允"] and han_winter["in_feed"] is False and not han_winter.get("prompt")
    aside = new_posts["2128509563481792801"]
    assert aside["image_models"] == ["韩书允", "韩书允", "韩书允"] and aside["in_feed"] is False and not aside.get("prompt")
    assert aside["category"] != "灵感回响" and len(aside["images"]) == 3
    glow = new_posts["2128494415580909982"]
    assert glow["image_models"] == ["林知夏", "林知夏", "林知夏"] and glow["in_feed"] is False and not glow.get("prompt")
    assert glow["category"] != "灵感回响" and len(glow["images"]) == 3
    commute = new_posts["2128385462947762609"]
    assert commute["image_models"] == ["林知夏"] and commute["in_feed"] is False and not commute.get("prompt")
    assert commute["category"] != "灵感回响" and len(commute["images"]) == 1
    swim = new_posts["2128747515197698300"]
    assert swim["in_feed"] is True and swim["category"] == "泳装" and swim["prompt_source"] == "thread"
    assert swim["models"] == [] and swim["image_models"] == [None] and len(swim["images"]) == 1
    assert swim["prompt"].startswith("画幅与摄影风格") and "负面提示词" in swim["prompt"] and "70–85mm" in swim["prompt"]
    assert swim["category"] != "灵感回响"
    beam = new_posts["2128701294999490670"]
    assert beam["image_models"] == ["林知夏", "林知夏", "林知夏", "林知夏"] and beam["in_feed"] is False and not beam.get("prompt")
    assert beam["category"] != "灵感回响" and len(beam["images"]) == 4
    pane = new_posts["2128677523806703973"]
    assert pane["image_models"] == ["姜宥娜", "姜宥娜", "姜宥娜", "姜宥娜"] and pane["in_feed"] is False and not pane.get("prompt")
    assert pane["category"] != "灵感回响" and len(pane["images"]) == 4
    booth = new_posts["2129878377062600788"]
    assert booth["in_feed"] is True and booth["category"] == "夜拍" and booth["series"] == ["夜拍", "丝袜"]
    assert booth["prompt_source"] == "thread" and booth["models"] == [] and booth["image_models"] == [None]
    assert booth["prompt"].startswith("写实风格") and "负面提示词" in booth["prompt"] and len(booth["images"]) == 1
    stage = new_posts["2129900082988535810"]
    assert stage["in_feed"] is True and stage["series"] == ["其他"] and stage["category"] == "城市日常"
    assert stage["prompt_source"] == "post" and stage["prompt"].startswith("舞台抓拍写真")
    assert stage["models"] == [] and stage["image_models"] == [None] and len(stage["images"]) == 1
    assert stage["category"] != "灵感回响"
    school = new_posts["2129943018421866818"]
    assert school["in_feed"] is True and school["series"] == ["林知夏"] and school["image_models"] == ["林知夏"]
    assert school["prompt_source"] == "post" and school["prompt"].startswith("9:16") and school["caption"].endswith("#林知夏")
    assert school["category"] != "灵感回响" and school["models"] == ["林知夏"] and len(school["images"]) == 1
    hold = new_posts["2129959240609771928"]
    assert hold["in_feed"] is False and hold["series"] == ["林知夏"] and hold["image_models"] == ["林知夏"]
    assert not hold.get("prompt") and hold["prompt_source"] is None and hold["category"] != "灵感回响"
    assert len(hold["images"]) == 1
    suit = new_posts["2130324023976591580"]
    assert suit["in_feed"] is True and suit["series"] == ["职业装", "内衣私房"] and suit["category"] == "职业装"
    assert suit["prompt_source"] == "post" and suit["prompt"].startswith("画幅与摄影风格") and "负面提示词" in suit["prompt"]
    assert suit["models"] == [] and suit["image_models"] == [None] and len(suit["images"]) == 1
    assert suit["category"] != "灵感回响" and suit["caption"].startswith("慵懒有自己的分寸")
    flowers = new_posts["2130306530465796191"]
    assert flowers["in_feed"] is True and flowers["series"] == ["其他"] and flowers["category"] == "城市日常"
    assert flowers["prompt_source"] == "post" and flowers["prompt"].startswith("画幅与摄影风格") and "负面提示词" in flowers["prompt"]
    assert flowers["models"] == [] and flowers["image_models"] == [None] and len(flowers["images"]) == 1
    assert flowers["category"] != "灵感回响"
    han_night = new_posts["2130312407029539159"]
    assert han_night["image_models"] == ["韩书允"] * 6 and han_night["in_feed"] is False and not han_night.get("prompt")
    assert han_night["prompt_source"] is None and han_night["series"] == ["韩书允"] and han_night["models"] == ["韩书允"]
    assert han_night["category"] != "灵感回响" and len(han_night["images"]) == 6 and "#HanSeoyun" in han_night["text"]
    assert han_night["quote"] is True
    resend = new_posts["2130144234707787873"]
    assert resend["image_models"] == ["林知夏"] * 4 and resend["in_feed"] is False and not resend.get("prompt")
    assert resend["prompt_source"] is None and resend["series"] == ["林知夏"] and resend["models"] == ["林知夏"]
    assert resend["category"] != "灵感回响" and len(resend["images"]) == 4 and "#林知夏" in resend["text"]
    for rel in (suit["images"] + suit["thumbs"] + flowers["images"] + flowers["thumbs"]
                + han_night["images"] + han_night["thumbs"] + resend["images"] + resend["thumbs"]):
        assert os.path.isfile(rel) and os.path.getsize(rel) > 800, rel
    assert "2130209377353420854" not in new_posts and "2130241217845981276" not in new_posts
    nightdress = new_posts["2130690704490037487"]
    assert nightdress["in_feed"] is True and nightdress["category"] == "内衣私房" and nightdress["series"] == ["内衣私房"]
    assert nightdress["prompt_source"] == "post" and nightdress["prompt"].startswith("画幅与摄影风格")
    assert nightdress["caption"].startswith("减少五官描述反而可以增强人味")
    assert nightdress["models"] == [] and nightdress["image_models"] == [None] and len(nightdress["images"]) == 1
    maid = new_posts["2130674632575549658"]
    assert maid["in_feed"] is True and maid["series"] == ["其他"] and maid["category"] == "城市日常"
    assert maid["prompt_source"] == "post" and maid["prompt"].startswith("4:5竖版")
    assert maid["models"] == [] and maid["image_models"] == [None] and len(maid["images"]) == 1
    assert maid["category"] != "其他"
    asuna = new_posts["2130664390999626014"]
    assert asuna["in_feed"] is True and asuna["category"] == "泳装" and asuna["series"] == ["泳装"]
    assert asuna["prompt_source"] == "post" and asuna["prompt"].startswith("画幅与摄影风格") and asuna["caption"] == "灵感来自亚丝娜"
    assert asuna["models"] == [] and asuna["image_models"] == [None] and len(asuna["images"]) == 1
    underwater = new_posts["2130514114535653381"]
    assert underwater["in_feed"] is True and underwater["category"] == "泳装" and underwater["series"] == ["泳装"]
    assert underwater["prompt_source"] == "post" and underwater["prompt"].startswith("竖版，水下摄影")
    assert underwater["models"] == [] and underwater["image_models"] == [None] and len(underwater["images"]) == 1
    assert underwater["media"][0]["src"].endswith("HZEbQAfbQAAifMd.jpg")
    qipao = new_posts["2130509310006587586"]
    assert qipao["in_feed"] is True and qipao["category"] == "新中式" and qipao["series"] == ["内衣私房", "新中式"]
    assert qipao["prompt_source"] == "post" and qipao["prompt"].startswith("横板或4:5竖版均可")
    assert qipao["models"] == [] and qipao["image_models"] == [None] and len(qipao["images"]) == 1
    stairs = new_posts["2130501503354053029"]
    assert stairs["in_feed"] is True and stairs["category"] == "丝袜" and stairs["series"] == ["丝袜"]
    assert stairs["prompt_source"] == "post" and stairs["prompt"].startswith("画幅与摄影风格")
    assert stairs["models"] == [] and stairs["image_models"] == [None] and len(stairs["images"]) == 1
    lin_bold = new_posts["2130469225865367905"]
    assert lin_bold["in_feed"] is True and lin_bold["category"] == "内衣私房"
    assert lin_bold["series"] == ["丝袜", "林知夏", "内衣私房"] and lin_bold["image_models"] == ["林知夏"]
    assert lin_bold["models"] == ["林知夏"] and lin_bold["prompt_source"] == "post"
    assert lin_bold["caption"].endswith("#林知夏") and len(lin_bold["images"]) == 1
    today = (nightdress, maid, asuna, underwater, qipao, stairs, lin_bold)
    for work in today:
        assert work["category"] != "灵感回响"
        for rel in work["images"] + work["thumbs"]:
            assert os.path.isfile(rel) and os.path.getsize(rel) > 800, rel
    assert "2130636880899395783" not in new_posts and "2130640076048900143" not in new_posts
    crystal = new_posts["2131286250791530560"]
    assert crystal["in_feed"] is True and crystal["category"] == "内衣私房" and crystal["series"] == ["其他"]
    assert crystal["prompt_source"] == "post" and crystal["prompt"].startswith("画幅与摄影风格") and crystal["prompt"].rstrip().endswith("异常弯折。")
    assert crystal["caption"].startswith("借一捧晶莹的光") and crystal["quote"] is False
    assert crystal["models"] == [] and crystal["image_models"] == [None] and len(crystal["images"]) == 1
    night = new_posts["2131319391094776202"]
    assert night["in_feed"] is True and night["category"] == "夜拍" and night["series"] == ["夜拍"]
    assert night["prompt_source"] == "post" and night["quote"] is True
    assert night["prompt"].startswith("画幅与摄影风格") and night["prompt"].rstrip().endswith("异常弯折。")
    assert night["caption"].startswith("比较难出的一版提示词") and "2131286250791530560" not in (night.get("text") or "")
    assert night["models"] == [] and night["image_models"] == [None] and len(night["images"]) == 1
    assert crystal["media"][0]["src"] != night["media"][0]["src"]
    feet = new_posts["2131275555500892668"]
    assert feet["in_feed"] is True and feet["category"] == "丝袜" and feet["series"] == ["丝袜"]
    assert feet["prompt_source"] == "post" and feet["prompt"].startswith("4:5竖版") and "黑丝" in feet["prompt"]
    assert feet["caption"].startswith("局部可以这么精细") and feet["quote"] is False
    assert feet["models"] == [] and feet["image_models"] == [None] and len(feet["images"]) == 1
    for work in (crystal, night, feet):
        assert work["category"] != "灵感回响"
        for rel in work["images"] + work["thumbs"]:
            assert os.path.isfile(rel) and os.path.getsize(rel) > 800, rel
    feed_ids = {p["id"] for p in feed}
    assert swim["id"] in feed_ids and beam["id"] not in feed_ids and pane["id"] not in feed_ids
    assert booth["id"] in feed_ids and stage["id"] in feed_ids and school["id"] in feed_ids and hold["id"] not in feed_ids
    assert suit["id"] in feed_ids and flowers["id"] in feed_ids and han_night["id"] not in feed_ids and resend["id"] not in feed_ids
    assert all(work["id"] in feed_ids for work in today)
    assert all(work["id"] in feed_ids for work in (crystal, night, feet))
    hidden = json.load(open("data/hidden.json", encoding="utf-8"))["ids"]
    for hid in ("2126340960649175393", "2128029788992606482", "2128022905049252063", "2128011036058144938", "2127972811985842640",
                "2127769667574067311", "2127702528796262760", "2127690469710995898", "2127646640152690781", "2127621405256937793",
                "2128314466953756860", "2128869523331907839", "2128752599864410574", "2128738298600501267", "2128672789360230706",
                "2129782811104325918", "2130312778389029235", "2130303327988855033", "2130636880899395783",
                "2131327884711350413", "2131217434812297660", "2130886097916113233"):
        assert hid in hidden and hid not in new_posts
    manifest = json.load(open("data/archive_manifest.json", encoding="utf-8"))
    focal_faces = json.load(open("data/focal.json", encoding="utf-8"))["faces"]
    for hid in ("2128314466953756860", "2128869523331907839", "2128752599864410574", "2128738298600501267", "2128672789360230706",
                "2129782811104325918", "2130312778389029235", "2130303327988855033", "2130636880899395783", "2130640076048900143",
                "2131327884711350413", "2131217434812297660", "2130886097916113233"):
        assert not any(hid in x for x in manifest)
        assert not any(hid in k for k in focal_faces)
    for rel in ("images/2126340960649175393_1.jpg", "images/2126340960649175393_2.jpg",
                "images/thumb/2126340960649175393_1.webp", "images/thumb/2126340960649175393_2.webp"):
        assert not os.path.exists(rel), rel
    manifest = json.load(open("data/archive_manifest.json", encoding="utf-8"))
    focal_faces = json.load(open("data/focal.json", encoding="utf-8"))["faces"]
    assert not any("2126340960649175393" in x for x in manifest)
    assert not any("2126340960649175393" in k for k in focal_faces)
    assert new["profile"]["bio"] == (
        "Law · History · Philosophy · Faith · AI · Catholic✝️\n"
        "AIart: https://t.co/YGd1b9oRUk\n"
        "ASMR: https://t.co/KcaNBKvhw0"
    )
    assert new["profile"]["name"] == pre["profile"]["name"]
    assert "灵感回响" in new["category_order"]
    media = json.load(open("data/model_media.json", encoding="utf-8"))
    assert media.get("replace") is False and media.get("media")
    assert not (media.get("replace") and media.get("media") == [])
    blob = open("data/posts.json", encoding="utf-8").read()
    for bad in ("/workspace", "/home/", "sand-data", "x-fashion", "dataset_raw_pages"):
        assert bad not in blob
    print(json.dumps({"archive": len(new["posts"]), "feed": len(feed), "images": sum(len(p["images"]) for p in new["posts"]), "echoes": len(echoes), "galleries": dict(gallery)}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e, file=sys.stderr)
        sys.exit(1)
