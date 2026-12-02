# ラミーキューブ ターンタイマー

`index.html` をブラウザで開くだけで使えます。サーバー・ビルドは不要です。オフラインでは端末のフォントを使います。

タイルとその周囲の画面をタップすると、次のプレイヤーへ交代します。一時停止は左上、設定は右上、リセットは右下です。設定は歯車で開き、閉じるボタンか Esc で閉じます。設定内や背景を押しても交代しません。設定を開いている間もタイマーは進むので、必要なら先に一時停止してください。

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

バージョンは `1.0.0` です。外部依存は Google Fonts と kininaru の script です。設定ダイアログの説明の下に「不具合・気になる所を送る」の入口を置き、暗色テーマと `data-history="dialog"` を使っています。kininaru が読めないオフライン環境でも、タイマーは動作します。

報告の送信を有効にするには、公開先を決めてその URL のオリジンを kininaru の `ALLOWED_ORIGINS` に登録してください。ローカルの確認では送信せず、入口と報告画面を開くところまで検証します。`pnpm run test` は外部 script を遮断したタイマーの確認に加え、公開中の kininaru script を取得して画面の組み合わせを検証するため、実行時にネット接続が必要です。
