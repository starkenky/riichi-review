# 牌譜復盤室 · Riichi Review Room

獨立於「立直麻雀計分機」的**賽後復盤 Web App**。純前端、離線優先、沒有後端、沒有帳戶；牌譜只存在瀏覽器 `localStorage`。

這是根據之前討論落地的 MVP：**賽後四家手牌全公開，逐巡分析捨牌、鳴牌、牌河與當時的資訊集。** 它不是即時四人記錄房間，也不是原本計分 App 的延伸模組。

- Live：https://starkenky.github.io/riichi-review/
- Repo：https://github.com/starkenky/riichi-review

## 功能

- **牌譜庫**：多份牌譜卡片、匯入 JSON、匯出整份牌譜庫、刪除牌譜。
- **復盤視圖**：
  - 每局莊家、本場、供託、寶牌指示牌及寶牌。
  - 四家手牌、副露、牌河全部公開（賽後答案）。
  - 逐局分頁；和牌結果或未和牌記錄。
- **決策檢討**：
  - 每次捨牌：實際捨牌 vs 效率首選／安全首選。
  - 向聽、有效牌枚數及種類、啟發式危險度。
  - 候選排名、逐項「為什麼」及取捨提示。
  - 鳴牌（吃／碰／槓）：鳴牌前後向聽及有效牌，以及失去門清的提醒。
  - 玩家篩選、最佳／可接受／可改善標籤。
- **興建方法**：
  - 內建兩局範例牌譜（含立直壓力、效率和鳴牌例子）。
  - 可貼上自訂 JSON 或讀取 `.json`；會逐事件驗證摸牌／捨牌次序、手牌數量及鳴牌來源。
  - 匯入的牌譜自動保存。
- **安裝**：manifest + service worker，靜態 HTTPS 可加到主畫面並離線使用。

## 快速開始

直接以靜態 HTTP 伺服器 serve 這個資料夾，例如：

```powershell
python -m http.server 8080
```

打開 `http://127.0.0.1:8080/riichi-review/`（若從上層資料夾 serve）。也可以把整個資料夾部署到任何靜態 hosting（GitHub Pages、Cloudflare Pages 等）。

初次開啟會自動載入內建範例牌譜。到「復盤」即可看到結果。

## 分析是甚麼東東

這裡的「AI」是**本地規則引擎**，不是大型語言模型或大數據訓練模型，沒有上傳／外部呼叫。

### 資訊集原則

賽後四家的暗牌全部顯示，這是答案。但評價某位玩家某一巡的選擇時，只使用**當時他可見的資訊**：

- 自己的手牌
- 公開牌河、副露
- 寶牌指示牌
- 立直狀況
- 自己的摸牌、鳴牌及副露狀況

**不會**把對手三家暗牌用來計算有效牌或危險度；也不會把未來的牌河計入。因此「效率首選」是資訊集下的建議，不是開圖。

### 捨牌指標

- **向聽數**：一般形、七對子、國士無雙取最低。
- **有效牌**：打出一張後，可令向聽下降的未見牌；枚數以自己手牌 + 公開資料（河、副露、寶牌指示牌）計算剩餘張數。
- **危險度**：若對手立直，依其現物、字牌、么九、中張、筋牌、寶牌及已見枚數作加權，分「安全（現物）／低／中／高」。這是啟發式，不是精確放銃概率。
- **效率首選**：先最低向聽，再最高有效牌。
- **安全首選**：先最低危險度，再向聽及有效牌。
- **判定**：
  - `最佳`：實際選擇與效率首選一致，或成為明確的防守首選。
  - `可接受`：同一向聽但有效牌略少，或屬有取舍的選擇。
  - `可改善`：向聽落後，或有效牌明顯少於首選。

### 「為什麼」

「為什麼」是根據可用資訊推測的**客觀取捨**，不是讀心。例如有效牌較少、向聽較慢、實際牌較安全、保留較多寶牌。真正的動機可能係讀牌、場況、習慣或隊友資訊，app 不會假裝知道。

### 鳴牌

比較鳴牌前後（副露數量已計入）的向聽及有效牌；也有提醒副露會失去門清與立直可能。這不代表完整役種判斷：目前沒有完整役種／符／點數引擎。

## 牌譜 JSON 格式

最簡單的方法：在 App 的「匯入」頁按「填入範例 JSON」。也可以 Import 這個資料夾的 `sample-game.json`（相同內容）。

```json
{
  "id": "my-game-1",
  "title": "朋友場 12/23",
  "date": "2026-12-23T10:00:00.000Z",
  "players": ["玩家A", "玩家B", "玩家C", "玩家D"],
  "hands": [
    {
      "label": "東1局",
      "dealer": 0,
      "honba": 0,
      "riichiSticks": 0,
      "doraIndicators": ["3p"],
      "initialHands": [
        "1m 1m 2m 3m 4m 5p 6p 7p 2s 3s 4s 7s 8s",
        "2m 3m 4m 5m 6m 7m 3p 4p 5p 6p 7p 8p 9m",
        "1p 1p 4p 4p 8p 8p 1s 1s 9s 9s E E S",
        "2p 2p 3s 3s 5s 5s 6s 6s 8s 8s 9p 9p W"
      ],
      "events": [
        {"type":"draw","player":0,"tile":"9m"},
        {"type":"discard","player":0,"tile":"9m","tsumogiri":true},
        {"type":"riichi","player":0},
        {"type":"draw","player":1,"tile":"1m"},
        {"type":"discard","player":1,"tile":"1m","tsumogiri":true},
        {"type":"draw","player":2,"tile":"3p"},
        {"type":"discard","player":2,"tile":"3p","tsumogiri":true},
        {"type":"draw","player":3,"tile":"4s"},
        {"type":"discard","player":3,"tile":"4s","tsumogiri":true},
        {"type":"draw","player":0,"tile":"6s"},
        {"type":"win","player":0,"from":null,"tile":"6s"}
      ]
    }
  ]
}
```

### 牌（tile）

- 萬子 `1m`–`9m`、筒子 `1p`–`9p`、索子 `1s`–`9s`
- 字牌：`E` 東、`S` 南、`W` 西、`N` 北、`P` 白、`F` 發、`C` 中
- 亦可寫 `1z`–`7z`；`0m/0p/0s` 會當作赤五並正規化為五。
- 手牌可以用空格分隔的牌，或用 compact 寫法例如 `123m456p789s12345z`。
- `initialHands` 每家 13 張；莊家第一張用 `draw` 事件（範例所示）。

### 事件（events）

| type | 欄位 | 說明 |
|---|---|---|
| `draw` | `player`, `tile` | 摸牌。只在預期摸牌者執行。 |
| `discard` | `player`, `tile`, optional `tsumogiri` | 打牌。 |
| `call` | `player`, `call`:`pon`/`chi`/`kan`, `from`, `tiles` | 鳴牌。`tiles` 是自己付出的牌，不含被鳴牌。 |
| `riichi` | `player` | 宣告立直；之後用於危險度。 |
| `win` | `player`, `from` (`null` = 自摸), optional `tile` | 和了；`from` 為放銃者索引。 |

- 事件按實際時間排列。
- 若上一張捨牌被鳴，`discard` 後直接放 `call`；被鳴的牌會從對方牌河移到副露。
- 鳴牌後，如果係吃／碰，下一個事件是該玩家的 `discard`；如果是槓，下一個是同一玩家的 `draw`（補牌）。
- 未完成的紀錄可以沒有 `win`。
- 匯入時會驗證摸牌／捨牌者與預期次序、手牌是否足夠、鳴牌來源及用牌數；有錯會指岀第幾個事件。

## 檔案

- `index.html` — App 外殼
- `styles.css` — 版面
- `engine.js` — 牌理引擎（向聽、有效牌、危險度、重播）
- `app.js` — UI、localStorage、匯入／匯出
- `sample.js` — 內建示範牌譜（由 `sample-game.json` 產生）
- `sample-game.json` — 可直接匯入的範例牌譜
- `sw.js`, `manifest.webmanifest`, `icon.svg` — 離線／安裝
- `README.md`

## 界線與下一步

目前這個 repo 是**獨立靜態 App**。已包括本地牌譜復盤與可解釋指標；未包括：

- 即時四人共享房間、帳戶、密碼、WebSocket 後端
- 自動從 Tenhou／雀魂牌譜網址下載
- 完整役種、符、點數、結算及 AI 模型
- 真正的全球放銃率模型

本 App 已發佈在獨立的 `riichi-review` GitHub repository；它與原本的計分 App 完全分開，不共享 CSS、JS、資料或 localStorage key（本 App 用 `riichi-review-room-v1`）。
