# 🎱 3D 多人撞球俱樂部（Billiards Club）

純粹、高精度的 3D 多人線上撞球遊戲，內建三種完整模式與權威物理伺服器：

- **美式九號球（Nine-Ball）**：1–9 號依序擊打、支援 2–6 人輪流對戰、黃金開球、犯規全場自由球。
- **中式黑八（Chinese 8-Ball）**：中式較窄袋口球桌、開球開放球局、全色／花色分組清台打黑八、**黑八正式報袋（Call Pocket）與 3D 金色袋口信標**；3 人以上自動採 **1v1 擂台輪換制**。
- **司諾克（Snooker 6 紅球／15 紅球）**：大型司諾克球桌（含 D 區開球與六色彩球回位）、紅彩交替計分、**犯規後 Miss 復位重打與 Free Ball 自由球選擇**、清彩階段、單桿得分統計與平分爭黑球。
- **四階 AI 電腦對戰**：**業餘 / 職業 / 大師 / 👑 世界之巔**（內建碰撞偏轉 CIT 微角校準、多桿法走位精算、斯諾克藏母球防守與一庫／跳球／扎桿解球）。
- **真實撞球技術與奢華俱樂部**：3D 跳球（Jump）與大弧線扎桿（Massé）、遠球自動切換黃銅機械架桿器（Rest）、4 種工藝球桿與 3 種復古紳士帽、酒館深紅／翡翠綠等自選檯呢、0.4× 慢動作精彩進球重播、戰術小地圖雷達、即興爵士背景樂。

---

## 💻 在 VS Code 打開與啟動

1. 用 VS Code 打開本專案資料夾：`billiards-club`
2. **一鍵啟動**：直接按鍵盤 **`F5`**（會自動啟動伺服器並用瀏覽器開啟 `http://localhost:3000`）。
3. **或使用終端機啟動**：
   ```powershell
   node server/index.js
   ```
   > 若改動後端程式想自動重啟，可執行：`node --watch server/index.js`
   > Windows PowerShell 若遇到 `npm` 腳本原則限制，安裝套件時改輸入 `npm.cmd install` 即可。

---

## 🌐 如何跟朋友線上連線遊玩？

伺服器預設跑在 `http://localhost:3000`，以下三種方式都支援，選最順手的一種即可：

### 方法一：免費免註冊公開網址（Cloudflare Quick Tunnel，最推薦馬上開玩！）
1. 先用 VS Code 按 `F5` 或 `node server/index.js` 啟動本機伺服器。
2. 安裝 [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)（或用 `winget install Cloudflare.cloudflared`）。
3. 開另一個終端機執行：
   ```powershell
   cloudflared tunnel --url http://localhost:3000
   ```
4. 終端機會吐出一個 `https://xxxx.trycloudflare.com` 網址，把這個網址丟給朋友！
5. 你建立房間後按「**📋 複製邀請連結**」，朋友點開瀏覽器就能直接進房開打。

### 方法二：區域網路 / Radmin VPN / ZeroTier（最低延遲）
1. 啟動伺服器時，終端機會自動印出你的「區網連線」網址（例如 `http://192.168.x.x:3000` 或 Radmin VPN 的 `http://26.x.x.x:3000`）。
2. 朋友連在同一個 Wi-Fi 或 Radmin VPN 網路下，打開該網址即可進房。
   *(若 Windows 防火牆跳出詢問，請勾選允許 Node.js 通訊)*

### 方法三：部署到免費雲端平台（Render / Railway）
本專案已自動讀取 `process.env.PORT`：
- Build Command：`npm install`
- Start Command：`npm start`
部署完成後就會有永久固定網址，你電腦關機朋友也能自己開房打球。

---

## 🎮 操作方式

| 操作 | 功能 |
|---|---|
| 滑鼠左鍵拖曳 / `A` `D` / `←` `→` | 調整瞄準方向 |
| 按住 `Shift` ＋ 拖曳或方向鍵 | 超精密微調瞄準 |
| 按住 `Space`（放開擊球） / 拖曳右側拉桿 | 控制出桿力道（按 `Esc` 可取消蓄力） |
| 右下角「母球打點」紅點 | 調整高桿推桿、低桿拉桿與左右塞 |
| `Q` / `Z` 鍵或右側「桿尾仰角」拉桿 | 抬高球桿仰角（高仰角中上擊點可打 **3D 跳球**；高仰角配強左右塞可打 **Massé 弧線扎桿**！） |
| `Tab` 鍵 | 切換左上角 2D 戰術小地圖雷達 |
| `E` 鍵或 `V` 鍵 | 切換「第一人稱瞄準 / 🚶 走動觀察 / 3D 自由視角 / 高空俯視角」 |
| 走動模式：`W A S D` ＋ 滑鼠拖曳 ＋ `C`/滾輪 | 繞著球桌自由走動、轉頭與彎腰看球（其他玩家會即時看到你的無縫西裝 3D 人像！） |
| 滑鼠右鍵拖曳 ＋ 滾輪 | 3D 自由視角旋轉與縮放 |
| `B` 鍵 | 開球或自由球階段移動母球位置 |
| `G` 鍵或右上「🎯 輔助線」 | 隨時自由切換輔助瞄準線（完整 / 短線 / 關閉） |
| 右上「🎬 重播 / 🎷 爵士 / 🥢 球桿」 | 重看上桿 0.4× 慢動作特寫、開關爵士背景樂、即時更換工藝球桿與檯呢 |
| `T` 鍵 | 丟一塊巧克粉趣味互動（不影響物理） |
| `M` 鍵 | 靜音切換 |

---

## 📁 專案結構

```text
billiards-club/
├── .vscode/          # VS Code F5 偵錯與任務設定
├── shared/
│   ├── constants.js  # 三種模式球桌尺寸、袋口與球組規格
│   ├── physics.js    # 確定性 240Hz 撞球物理引擎（含高低桿／左右塞）
│   └── rules.js      # 九號球、中式黑八、司諾克完整規則引擎
├── server/
│   ├── index.js      # Express + Socket.IO 伺服器
│   └── roomManager.js# 房間管理、擂台輪換、權威模擬與聊天室
├── public/
│   ├── index.html    # 首頁大廳、房間與遊戲內 HUD
│   ├── styles.css    # 俱樂部介面樣式
│   └── js/           # Three.js 3D 渲染、Web Audio 音效、控制與介面
└── test/
    └── verify.mjs    # 物理、三大規則與多人連線自動化測試
```
