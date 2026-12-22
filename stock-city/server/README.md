# 台股大公園 Online — 多人伺服器

一個 Node 服務同時負責：

- 送出遊戲網頁 `../park-online.html`（Three.js 由本機 `node_modules` 提供，不靠 CDN）
- Socket.io 多人同步：位置、里民活動中心聊天、長椅佔位、競技場出拳
- 每 20 秒（盤中）／10 分鐘（盤後）抓證交所行情，推給所有人改大樓外觀

直接開 `park-online.html` 或放在 Claude artifact 裡會自動變成**單機模式**（artifact 不允許連外部 WebSocket）。

## 本機跑

```powershell
cd stock-city/server
npm install
npm start
```

開 <http://localhost:3020>。開第二個瀏覽器分頁就是第二個玩家。

沒有朋友一起測時，可以放一個模擬玩家進來（會走路、說話、到擂台出拳、搶長椅）：

```powershell
npm run fake -- http://localhost:3020 測試股民
```

## 目前線上版

<https://stock-park-online.onrender.com>（Render 免費方案、新加坡機房、部署 `claude/stock-city` 分支）

repo 是用「Public Git Repository」接的，**不會自動部署**：推新 commit 後要到 Render 後台按「Manual Deploy → Deploy latest commit」。

## 部署（建議 Render，免費方案可先測）

Firebase Hosting 不能放 WebSocket 長連線，所以伺服器要放在支援長連線的平台。網頁跟伺服器同一個網址，不用另外部署前端。

1. 把 repo 推到 GitHub（Private 也可以）
2. Render → New → Web Service → 選這個 repo
3. 設定：
   - Root Directory：`stock-city/server`
   - Build Command：`npm install`
   - Start Command：`npm start`
4. 部署完開 Render 給的網址即可

Railway、Fly.io 也一樣：工作目錄設 `stock-city/server`、啟動 `npm start`，平台會給 `PORT` 環境變數。

> Render 免費方案閒置 15 分鐘會休眠，第一個人進來要等約 30 秒喚醒。

## 行情來源

| 來源 | 用途 |
|---|---|
| `mis.twse.com.tw/stock/api/getStockInfo.jsp` | 即時成交價（z）與昨收（y）算漲跌幅 |
| `openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL` | MIS 失敗時改用每日收盤 |

要加股票：`server.js` 的 `CODES`／`NAMES`，以及 `park-online.html` 的 `STOCKS_DATA` 一起加（目前都是上市股，代號前綴 `tse_`；上櫃要改 `otc_`）。

## 事件一覽

| 方向 | 事件 | 內容 |
|---|---|---|
| 前端 → 伺服器 | `join` | 暱稱、上衣、頭飾（回傳目前玩家、長椅、行情、聊天紀錄） |
| | `move` | x、y、z、yaw（每 0.1 秒） |
| | `chat` | 文字（50 字內、0.6 秒 1 則） |
| | `start_sleep` | 睡公園 `{bench 長椅編號或 -1 睡地上, gear}`；伺服器記 `sleepStartTime`、鎖住位置、決定長椅誰先搶到 |
| | `wake_up` | 醒來，伺服器依時間戳記回傳 `{sec, coins, gear, tips}`；斷線會先結算，重連時放在 join 回覆的 `sleepPay` |
| | `tip` | 丟 $5 接濟附近睡著的人 `{to}` |
| | `punch` | 出拳 |
| | `fire_paintball` | 漆彈發射 `{n 序號, c 顏色 r/g, o 起點, v 速度}`；伺服器限流、檢查後轉給 70 公尺內的人 |
| | `hit_player` | 漆彈命中回報 `{n, to}`；伺服器核對彈道後才計分 |
| 伺服器 → 前端 | `state` | 全體位置（每 0.1 秒） |
| | `player`／`leave` | 有人進來／離開 |
| | `fire_paintball`／`hit_player` | 別人開槍／有人被打中＋最新比分 `score {r 多, g 空}` |
| | `sleep`／`tip` | 別人躺下或醒來（裝備、已睡秒數）、有人接濟 |
| | `chat`／`benches`／`punch`／`hit`／`stocks` | 聊天、長椅佔用、出拳動作、被打中、行情 |

## 目前還沒做

- 帳號與資料庫（金幣、戰績、捏臉存檔）：目前角色只存在各自瀏覽器
- 多個房間：所有人在同一個公園，上限 60 人
- 國定假日判斷：休市日仍會照常抓，拿到的是最近一個交易日的資料
