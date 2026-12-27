# ラミーキューブ ターンタイマー

画面の大きさに合わせて数字が伸びるタイマーです。数字の跳ね・30秒/10秒/5秒での拡大・残量バー・時間切れの揺れ・交代時のタイルの跳ね返りを残しています。`prefers-reduced-motion` では動かしません。

画面の文字は残り時間、人数ONのときの `P1`〜`P4`、画面下の控えめな「気になるところは ⚙ から報告できます」です。案内文はクリックを受け取らず、押した場所でも通常どおり交代します。名前の帯・「タイム！」・ミニガイド・見出し・その他の説明文・長いステータス表示は画面から外しました。設定ダイアログ内の文章と、読み上げ用の状態説明は残しています。人数OFFでも、最初のタップから数字とタイルの縁の色が変わり、動きとパス音で交代を知らせます。

`pnpm exec node tests/visual-preview.mjs` で375pxの実行中・5秒・時間切れ・交代の瞬間を `/tmp/rummikub-fun/final/` に撮影し、30/10/5秒での拡大、320/375/812/1280pxで数字の収まりと動きを減らす設定も検証します。`TIMER_URL` を指定すると公開URLでも実行できます。

`index.html` をブラウザで開くだけで使えます。サーバー・ビルドは不要です。オフラインでは端末のフォントを使います。

タイルとその周囲の画面をタップすると、次のプレイヤーへ交代します。一時停止は左上、設定は右上、リセットは右下です。設定は歯車で開き、閉じるボタンか Esc で閉じます。設定内や背景を押しても交代しません。設定を開いている間もタイマーは進むので、必要なら先に一時停止してください。

開発用の確認:

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium webkit
pnpm run check
pnpm run test
```

`check` は HTML 内の JavaScript を取り出して Biome と `new Function()` で検査します。`test` は Chromium で時刻と音声・効果音APIをスタブし、操作・絶対時刻・設定・数字の収まりを検証します。スクリーンショットは `/tmp/rummikub-shots/` に保存します。

`test:interaction` は Mac 相当の Chromium・WebKit（マウス）と iPhone SE 相当の WebKit（タッチ）で、本物の公開 kininaru script を読み込み、交代とパス音の回数を検証します。設定・報告画面を閉じた後、一時停止後、時間切れ後、横画面、途中の要素で click の伝播が止まる場合、互換 click が届かない場合も含みます。報告の送信はしません。`TIMER_BROWSER=Mac pnpm run test:interaction` で Mac WebKit だけ確認できます。

有効なマウスの `pointerup` とタッチの `touchend` で交代し、その後の click を1回だけ除外します。WebKitでは押下・解放イベントが届いても、動くタイルへの click が発生しないケースを入力ログで確認したため、clickだけには依存しません。clickしか発生しないキーボード・アクセシビリティ操作も従来どおり使えます。clickはcaptureフェーズで受け、途中の要素に伝播を止められても反応します。3環境でclickを意図的に落とす回帰テストと、通常操作で二重に交代しないテストを実行します。

交代と表示更新は、音・読み上げ・Wake Lock より先に完了します。音声の取得／発話／キャンセル、AudioContext の生成／resume の拒否、Wake Lock が例外になっても計時は止まりません。これらを意図的に失敗させる回帰テストを3環境で実行します。人数OFFでも色が毎回変わることを、動きを減らす設定でも確認します。

Mac 実機向けの追加診断は `pnpm exec node tests/mac-diagnose.mjs` です。ヘッドありのインストール済み Chrome と Playwright WebKit、実音声 API、キャッシュありの専用プロファイル、Service Worker 無効で、公開 URL・旧手元ファイル・現在の手元ファイルをクリックします。`elementFromPoint` の最前面要素・実クリック・パス音・状態を `/tmp/rummikub-mac/hit-map.md` と JSON に保存します（この診断だけは Mac 専用で、CI の必須チェックには含めません）。

push と pull request では GitHub Actions が `pnpm run check` と `pnpm run test` を実行します。Chromium・デスクトップ WebKit・iPhone WebKit の3環境で、実際のクリック／タップを使います。

仕様原文は [docs/spec.md](docs/spec.md) にあります。「のこり30秒」は60秒設定だけで読み上げます。プレイヤー数の変更は進行をリセットし、次のタップがプレイヤー1になります。横画面では数字も画面の高さに合わせて縮めます。

実機の iOS Safari の音声出力と Wake Lock、音量の聞こえ方は自動テストの対象外です。端末の音量設定と音声の対応状況によります。

バージョンは `1.2.0` です。1分以上は `1:00`、1分未満は秒だけ（`45`、`5`、`0`）を表示します。表示枠は固定して中央に揃え、数字自体は残り時間に合わせて大きくなります。外部依存は Google Fonts と kininaru の script です。設定ダイアログの説明の下に「不具合・気になる所を送る」の入口を置き、暗色テーマと `data-history="dialog"` を使っています。kininaru が読めないオフライン環境でも、タイマーは動作します。

公開URLのオリジンは kininaru の `ALLOWED_ORIGINS` に登録済みです。ローカルの確認では送信せず、入口と報告画面を開くところまで検証します。`pnpm run test` は外部 script を遮断したタイマーの確認に加え、公開中の kininaru script を取得して画面の組み合わせを検証するため、実行時にネット接続が必要です。

公開先: https://rummikub-timer.zou3tokirin3.workers.dev

GitHub: https://github.com/zou3tokirin3/rummikub-timer

`pnpm run deploy` で静的アセットだけの Worker を公開します。このコマンドは先に `pnpm run check` と `pnpm run test` を流し、1つでも失敗した時点で公開の段に進まずに止まります。Wrangler は `scripts/prepare-assets.mjs` で `index.html` だけを `.deploy/` にコピーして配信します。開発用ファイルや秘密の値は配信しません。認証はローカルの Wrangler ログインを使い、GitHub Actions による自動公開は設定していません。kininaru の許可オリジンは `https://rummikub-timer.zou3tokirin3.workers.dev` です。

手動公開は `pnpm run deploy` を実行してください。`check` → `test` → 公開 → `test:prod` の順に流れ、確認が1つでも落ちたら公開の段に進まずに止まります。`test:prod` は公開 URL を開き、本物の kininaru script の読み込み・交代・パス音（AudioContext スタブ）を3環境で確認します。失敗時は公開成功とみなさず、ログに出た環境と操作を調べてください。`TIMER_URL=<preview URL> pnpm run test:prod` ならプレビューにも同じ確認を実行できます。

数字はスマホ縦持ちではタイル幅の39%で、タイル幅は `min(92vw, 520px, (100dvh - 190px) * 1.12)`。縦横比13:10以上は横長のタイル（1.65:1）に切り替え、幅を `min(100vw - 64px, 1100px, (100dvh - 190px) * 1.65)`、数字を幅の30%にします。1546×868では通常330px。上下には操作ボタンと報告案内の余白を確保します。終盤の段階拡大・色・動きは従来どおりです。

`tests/responsive-layout.mjs` は375×667・320×568・1546×868・812×375で、ChromiumとWebKitの120〜0秒を検証します。数字・プレイヤー表示・操作の重なりとはみ出しを確認し、画面画像を `/tmp/rummikub-size/responsive/` に保存します。`pnpm run test` に含まれ、`TIMER_URL` で本番も検証できます。
