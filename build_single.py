#!/usr/bin/env python3
"""1ファイル版（dist/wishlist.html）を作る。

ChatGPT Sites の「ikimono.com/wishlist」のように、HTMLを1枚だけ置ける場所でも
動かせるように、CSS/JS と GitHub の読み書き先を1枚に埋め込む。

使い方:
  python build_single.py --owner <github-user> --repo wishlist [--branch main]
"""
import argparse, json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--owner", default="monomiki")
    ap.add_argument("--repo", default="ikimono_wish")
    ap.add_argument("--branch", default="main")
    ap.add_argument("--out", default="dist/wishlist.html")
    a = ap.parse_args()

    html = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "assets" / "style.css").read_text(encoding="utf-8")
    js = (ROOT / "assets" / "app.js").read_text(encoding="utf-8")

    html = html.replace(
        '<link rel="stylesheet" href="assets/style.css">',
        "<style>\n" + css + "\n</style>",
    )

    remote = ""
    if a.owner and a.repo:
        remote = (
            "<script>window.WISHLIST_REMOTE="
            + json.dumps({"owner": a.owner, "repo": a.repo, "branch": a.branch})
            + ";</script>\n"
        )

    html = html.replace(
        '<script src="assets/app.js"></script>',
        remote + "<script>\n" + js + "\n</script>",
    )

    out = ROOT / a.out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(f"wrote {out} ({len(html)} chars)")


if __name__ == "__main__":
    main()
