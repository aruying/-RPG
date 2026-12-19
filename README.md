# 人狼RPG(4〜12人 / ブラウザ対戦)

上から見下ろし2Dの「人狼 × アクション」ゲームです。Node.js のゲームサーバー(WebSocket)と、ブラウザ用クライアントでできています。

## 1. まず自分のPCで遊ぶ
```
npm install
npm start
```
ブラウザで http://localhost:3000 を開き「ルームを作成」。同じネットワークの別PCは `http://<あなたのPCのIP>:3000` で参加できます。

## 2. ネットで公開して、どこからでも遊ぶ
ゲームサーバー(常時起動が必要)と、画面(静的ファイル)は別々にも、一緒にも置けます。

### A. いちばん簡単: Render 1か所だけ(画面もサーバーも同居)
1. このフォルダを GitHub にアップロード
2. https://render.com で New → Blueprint → そのリポジトリを選択(`render.yaml` を自動で読みます)
3. 発行された `https://xxxx.onrender.com` を全員で開くだけ

### B. Netlify + サーバー別置き
1. 上の手順でサーバーを Render に置く
2. `public/config.js` の `serverUrl` に `wss://xxxx.onrender.com` を書く
   (書かなくても、ホーム画面左下「接続先サーバー」から各自入力できます)
3. Netlify に `public/` フォルダをドラッグ&ドロップ(または GitHub 連携。`netlify.toml` 設定済み)

※ Netlify 単体ではサーバーを動かせないため、対戦には Render / Railway / Fly.io などが必要です。
※ Render 無料プランは放置すると停止し、初回アクセスに約1分かかります。

### C. アプリ(PC)として遊ぶ
`npm start` を起動したPCに、ブラウザの「アプリとしてインストール」やポート開放/ngrok 等でみんなが接続できます。

## 操作
WASD 移動 / Space ダッシュ / E 持ち物 / F 取引・拾う / Q 全体マップ / 左クリック・R 攻撃 /
右クリック・C 攻撃範囲 / TAB 名簿 / 1〜3 武器切り替え。持ち物は右クリックで詳細。

## テスト
```
node test/sim.js    # ルール(役職/武器/昼夜/勝敗など)
npm run test:bots   # 実サーバーに6人のボットを接続
```

## 構成
- `public/` クライアント(index.html, client.js=画面遷移, game.js=描画/操作, shared.js=マップ/定数, icons/)
- `server/` ゲームサーバー(index.js=部屋/通信, game.js=ゲームロジック)
