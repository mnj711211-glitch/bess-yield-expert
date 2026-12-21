# 專案共用說明（AGENTS.md）

> 給所有 AI 助理（Claude Code、Antigravity、Muse）與人類協作者讀的共同規則。
> **開工前先讀完這份＋`TASKS.md`。** 規則有衝突時，以本檔為準。

## 1. 這個資料夾是什麼

綠源科技（光儲／太陽能／儲能）業務端自建工具集，由業務（非工程師）主導、AI 協作開發。
多數工具是**單檔 HTML**（直接開瀏覽器就能用），少數有 Python / Node 後端。

| 類別 | 代表檔案／資料夾 |
|---|---|
| 業務與報價 | `業務戰情表.html`、`儲能案場報價系統.html`、`報價單/`、`成本查詢/` |
| 專案與簽核 | `專案進度與文件管理.html`、`簽核系統.html`、`gs-project-hub/`、`gs-hub-sync/` |
| 維運監控 | `ess-operation-dashboard.html`、`ess-backend/` |
| 規劃設計 | `太陽能Lay out系統/`、`site-measure/`、`sketchup-solar-carport/`、`ess-3d-configurator.html` |
| 對外頁面 | `solar-generation-calculator.html`、`portfolio/`、`green-source-tech(公司官網模版)/` |
| 個人／實驗 | `kids-go.html`、`retro-amp/`、`pet-shorts-bot/` 等 |

## 2. 分工

| 角色 | 主要負責 | 不做 |
|---|---|---|
| **Claude Code** | 寫程式、改系統、程式檢查、排程、Gmail／日曆／Drive 串接、部署 | — |
| **Antigravity** | 寫程式（新功能、前端畫面） | 不直接動正在被 Claude 修改的檔案 |
| **Muse** | 發想、找資料、FB/IG 社群內容、文案初稿 | **不讀取**報價、成本、客戶資料；不直接改程式 |
| **使用者** | 決定優先順序、驗收、按下部署／送出 | — |

## 3. 協作規則（避免互相覆蓋）

1. **先認領再動手**：在 `TASKS.md` 把任務標成「進行中」並寫上負責者，才開始改。
2. **一個檔案同時只給一個 AI 改**。要改別人進行中的檔案，先在 `TASKS.md` 留言。
3. **用分支**：每個任務開分支，命名 `<負責者>/<任務簡稱>`，例：`claude/quote-discount`、`antigravity/hub-ui`。完成、驗收後才合回 `master`。
4. **commit 訊息用中文**，第一行說「改了什麼」，例：`報價系統：新增折扣欄`。
5. **做完更新 `TASKS.md`**：狀態改成「待驗收」，附上改了哪些檔、怎麼測。
6. 不確定就問使用者，不要自己猜需求。

## 4. 機密與資料安全（必守）

- **絕不 commit**：`.env`、`*key*.json`、`client_secret*.json`、`token.json`、`setup_secrets.sh`、瀏覽器設定檔（`chrome_profile/`）、任何帳號密碼。
- 報價成本、客戶名稱、案場資料**不要放進要給外部 AI（Muse）讀的地方**。
- 要給 Muse 的資料，另外匯出去識別化版本（去掉客戶名、成本、單價）。
- 新增含密碼或金鑰的檔案時，**先加進 `.gitignore` 再存檔**。
- 推上 GitHub 前先跑：`git status`，確認沒有上述檔案。repo 必須是 **Private**。

## 5. 技術慣例

- 回覆與註解：**繁體中文**。
- 單檔 HTML 工具：CSS／JS 盡量內嵌在同一檔，方便直接開啟與分享。
- 地圖一律用 **Leaflet + Esri 衛星圖**，不用 Google Maps API。
- 線上版多部署在 Firebase Hosting（`gst-sales-war-room.web.app`）；改了本機根檔要記得同步部署版。
- 部分根目錄檔案是 CRLF 換行，編輯時保持原本換行格式。
- 新系統不要綁個人帳號，日後要好交接。

## 6. 開工檢查清單

- [ ] 讀完 `AGENTS.md`、`TASKS.md`
- [ ] 在 `TASKS.md` 認領任務
- [ ] `git pull` 拿最新版，開自己的分支
- [ ] 做完：測試 → commit → 更新 `TASKS.md` 為「待驗收」
