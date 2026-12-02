# ラミーキューブ ターンタイマー

`index.html` をブラウザで開くだけで使えます。サーバー・ビルドは不要です。オフラインでは端末のフォントを使います。

開発用の確認:

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm run check
pnpm run test
```

`check` は HTML 内の JavaScript を取り出して Biome と `new Function()` で検査します。`test` は Chromium で時刻と音声・効果音APIをスタブし、操作・絶対時刻・設定・数字の収まりを検証します。スクリーンショットは `/tmp/rummikub-shots/` に保存します。

仕様原文は [docs/spec.md](docs/spec.md) にあります。「のこり30秒」は60秒設定だけで読み上げます。プレイヤー数の変更は進行をリセットし、次のタップがプレイヤー1になります。横画面では数字も画面の高さに合わせて縮めます。

実機の iOS Safari の音声出力と Wake Lock、音量の聞こえ方は自動テストの対象外です。端末の音量設定と音声の対応状況によります。
