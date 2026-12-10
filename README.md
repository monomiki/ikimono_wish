# ほしいもの — wishlist

ミキ専用の「ほしい物リスト」。商品ページのURLを貼ると、Pinterest風のサムネイルで並びます。
デザインは Gemini（Antigravity 経由）の設計案をもとにしています。

- 公開ページ … 誰でも閲覧可（友人が贈り先を確認できる）
- 編集 … 本人の端末だけ（GitHub のトークンを持つブラウザのみ）
- 保存先 … このリポジトリの `data.json`

## できること

- **URLを貼るだけ**で、商品名・画像・ショップ名を自動取得（Amazon / ヨドバシ / その他）
- **表示サイズ 小・中・大**（列数とカード幅が変わる。設定は端末に保存）
- 上部に**大きめのサブカテゴリーボタン**（横スクロール、件数バッジ付き）
- **ほしさ（★3段階）**、メモ、価格、カテゴリー
- **贈り先を聞く**ボタン（住所は公開ページに載せない）
- ライト／ダーク、スマホ最優先
- データの書き出し・読み込み

## 使い方（本人）

1. 公開URLを開く
2. 右上の ⚙（設定）→「保存先（GitHub）」に次を入れる
   - ユーザー名 / リポジトリ名 / ブランチ（`main`）
   - トークン … GitHub の **Fine-grained token**（このリポジトリの `Contents: Read and write` のみ）
3. 「保存」→ 以後、追加・編集・削除が GitHub の `data.json` に反映される

トークンは**この端末の localStorage にだけ**保存され、リポジトリには入りません。
共用のPCでは設定しないでください。設定していない端末では「閲覧のみ」になります。

## 構成

```
index.html          画面
assets/style.css    見た目（Gemini設計案のトークン）
assets/app.js       取得・保存・描画
data.json           リストの中身（ここが唯一の正）
build_single.py     1ファイル版を作る（ChatGPT Sites 用）
dist/wishlist.html  1ファイル版
```

## 1ファイル版（ikimono.com/wishlist 用）

```bash
python build_single.py --owner <user> --repo wishlist
```

`dist/wishlist.html` をそのまま置けば、データは GitHub の `data.json` を読みます。

### ikimono.com/wishlist に載せる手順

`ikimono.com` は ChatGPT Sites が持っているので、`/wishlist` はそのサイトの1ページとして追加します。

1. `python build_single.py --owner <user> --repo wishlist` で1ファイル版を作る
2. ChatGPT の Sites（ikimono.com のサイト）のチャットで
   「`/wishlist` に、このHTMLをそのまま置いてください」と伝え、`dist/wishlist.html` を添付
3. 公開後 `https://ikimono.com/wishlist` を開いて確認

サブドメインでよければ `wishlist.ikimono.com` を Sites の「ドメインを追加」で繋ぐ方法もあります。

## 画像・タイトルの取得について

- まず [microlink.io](https://microlink.io) で OGP を読みます（ヨドバシなどはこれで十分）
- Amazon は bot 遮断のため、`r.jina.ai` 経由でタイトルを取得し、画像は ASIN から
  `https://m.media-amazon.com/images/P/<ASIN>.01._SCLZZZZZZZ_.jpg` を組み立てます
- どちらも失敗したら、名前と画像URLを手で入れてください
