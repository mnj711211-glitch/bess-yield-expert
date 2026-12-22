# 任務清單（TASKS.md）

> 三方共用。規則見 `AGENTS.md`。
> 狀態：`待辦` → `進行中` → `待驗收` → `完成`
> 負責者：`Claude` / `Antigravity` / `Muse` / `我`

## 進行中

| # | 任務 | 負責者 | 分支 | 動到的檔案 | 備註 |
|---|---|---|---|---|---|
| | | | | | |

## 待辦

| # | 任務 | 建議負責者 | 優先 | 備註 |
|---|---|---|---|---|
| 1 | GitHub repo 確認為 Private、改用公司帳號／組織 | 我 | 高 | 目前 remote 在個人帳號 |
| 2 | 檢查已上傳的 `price_db.json` 是否含成本／單價，必要時移出 repo | 我＋Claude | 高 | |

## 待驗收

| # | 任務 | 負責者 | 怎麼測 |
|---|---|---|---|
| 3 | 韭菜城 3D 原型（城市＋公園睡報紙＋頂樓＋競技場＋080 聊天室） | Claude | 開 stock-city/index.html 或 artifact 韭菜城；WASD 走、E 互動、空白鍵/Q 在擂台打架、Enter 聊天 |
| 4 | 台股大公園 Online 單機原型（依新規格：廣達漲停、韭菜頭飾、外資／主力沙包 -999、080 交易大廳、頂部狀態列） | Claude | 開 stock-city/park-online.html 或 artifact 台股大公園 Online；報紙攤 E 領報紙、長椅 E 躺平、擂台 Space 揍沙包 |
| 5 | 台股大公園 Online 第四階段：Socket.io 多人伺服器＋證交所即時行情 | Claude | `cd stock-city/server; npm install; npm start` 開 localhost:3020，開兩個分頁或 `npm run fake` 放模擬玩家；已部署 https://stock-park-online.onrender.com（Render 免費、手動部署） |
| 5b | 台股大公園 Online：多空對決漆彈射擊（漆彈槍、漆漬物件池、染色、多空計分、連線同步） | Claude | 改 stock-city/park-online.html、server/server.js；進公園或擂台按 G 拿槍，左鍵／Space 射、Q 換色；手機從「功能」拿槍、按「射擊」 |
| 5c | 台股大公園 Online：睡公園掛網賺津貼（伺服器計時、4 種睡眠裝備、斷線補發、路人接濟） | Claude | 改 stock-city/park-online.html、server/；進公園按「鋪紙箱睡覺」或點長椅／空地，醒來領津貼 |
| 5d | 台股大公園 Online：滑雪場＋釣蝦場畫面、特效、音效升級，戰利品圖鑑 | Claude | 改 stock-city/park-online.html、server/server.js；到公園東側玩兩個小遊戲，右上角可靜音 |
| 5e | 台股大公園 Online：保夾機＋香腸伯十八啦畫面、手感、音效升級 | Claude | 改 stock-city/park-online.html；到公園玩兩個小遊戲，右上角可靜音 |
| 5f | 台股大公園 Online：台味載具搶奪＋五星通緝（三輪車、小綿羊、外送車、巡邏車；管理員追捕、開單、車神獎勵） | Claude | 改 stock-city/park-online.html、server/server.js；靠近車子按 F 搶車，撞人升星，甩開 15 秒拿 $50 |
| 5g | 台股大公園 Online：划酒拳＋韭菜公廟擲筊畫面大升級（夜市酒攤、酒鬼阿伯、手繪大手、乾杯；金光神壇、立體筊杯翻滾、三種結果演出、音效） | Claude | 改 stock-city/park-online.html；規則、機率、獎懲不變，走近酒攤與廟口各玩一次即可驗收 |
| 5h | 台股大公園 Online：天空光線＋地面大升級（依現實時間變白天／黃昏／夜晚、雲、星空、山景與 101、路燈；柏油標線、紅磚人行道、石板廣場、卵石步道、草叢野花） | Claude | 改 stock-city/park-online.html；網址加 ?hour=18 可預覽指定時間（0~24） |
| 5i | 台股大公園 Online：名牌與對話氣泡重做（字級固定、不重疊、被牆擋住收起、真人玩家綠點）＋鏡頭避牆、樹葉變半透明 | Claude | 改 stock-city/park-online.html；走到牆邊、樹後、人多的地方看看 |
| 5j | 台股大公園 Online：里民活動中心重做（紅瓦屋頂＋太陽能板、會走的時鐘、跑馬燈、佈告欄、泡茶桌），改成面向廣場 | Claude | 改 stock-city/park-online.html；從出生點往左走就看得到，白天晚上各看一次 |
| 5k | 台股大公園 Online：韭菜公廟（燕尾脊、龍柱、門神、石獅、金爐、燈籠）與滑雪場（雪山、纜車、滑雪客、木屋、飄雪）外觀重做 | Claude | 改 stock-city/park-online.html；公園北邊看廟、東邊看滑雪場，白天晚上各看一次 |

## 完成

| # | 任務 | 負責者 | 完成日 |
|---|---|---|---|
| 0 | 建立 AGENTS.md／TASKS.md／.gitignore 共用範本 | Claude | 2026-12-21 |

---

### 任務寫法範例

```
| 3 | 報價系統加「折扣率」欄位 | Antigravity | antigravity/quote-discount | 儲能案場報價系統.html | 折扣上限依價格權限表 |
```
