# 牌譜復盤室 · Riichi Review Room

立直麻雀的**賽後復盤、逐局計分，以及四人連線完整牌譜記錄** Web App，與「立直麻雀計分機」使用同一套支付規則。

有兩種用法：

1. **離線復盤／賽後計分**（`index.html`）：純前端、離線優先、沒有後端、沒有帳戶；牌譜只存在瀏覽器 `localStorage`。除了四家手牌全公開的賽後復盤，也可以按「記錄新對局」或「記錄／改局」，像計分機「對局詳情 → 各局記錄」逐局輸入和了／流局／錯和、莊家、本場、供託、立直者及番符，即時重算支付及名次。
2. **四人連線完整牌譜記錄室**（`room.html` + 後端）：四位玩家用同一房號加入、各自選東南西北座位，逐巡由本人記錄摸牌、捨牌、立直、碰／上／槓、榮和／自摸；系統即時按計分機規則結算，對局完結後所有人可查看完整牌譜。**這部分需要共用後端**：免費的 Cloudflare Workers + Durable Objects 版（免長開電腦）或傳統 `server.js`（零第三方依賴；可本機／自架）。靜態畫面仍在 GitHub Pages。

- Live：https://starkenky.github.io/riichi-review/
- Live 四人連線：https://starkenky.github.io/riichi-review/room.html （已預設連接已部署的 Cloudflare Worker）
- Worker API：https://riichi-review-room.riichi-review-room-7gyz.workers.dev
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
- **每局記錄／改局**（像計分機「對局詳情 → 各局記錄」）：
  - 牌譜庫每張卡有「記錄／改局」；也可以按「記錄新對局」建立只有結果、沒有逐巡手牌的對局。
  - 每局可輸入和了（自摸／榮和、和牌者、放銃者、番數、符數、役滿倍數、役）、流局（聽牌者）或錯和（犯規者）。
  - 每局可設莊家、本場、供託（本局開始時桌上的立直棒）、本局立直者；儲存後由該局起即時重算支付、本局後點數、最終名次及桌上供託。
  - 支援新增、修改、刪除一局；修改對局的名稱、日期、玩家、起始點數、切上滿貫／數え役滿規則後亦會重算。
  - 有逐巡牌譜的局也可以加 `settlement` 同時復盤及計分；兩者互不影響。
- **計分機對局匯入**：
  - 同一個網址的「立直麻雀計分機」有本機對局時，可按「讀取計分機對局」一鍵轉入（唯讀，不改動計分機資料）。
  - 或者把計分機匯出的未加密備份 JSON 貼到匯入頁，會自動辨識及轉入。舊版多人榮和記錄暫不支援。
- **興建方法**：
  - 內建兩局範例牌譜（含立直壓力、效率和鳴牌例子）。
  - 可貼上自訂 JSON 或讀取 `.json`；會逐事件驗證摸牌／捨牌次序、手牌數量及鳴牌來源。
  - 匯入的牌譜自動保存。
- **安裝**：manifest + service worker，靜態 HTTPS 可加到主畫面並離線使用。
- **四人連線完整牌譜記錄室**（`room.html`；需要 Cloudflare Worker 或 `server.js` 後端）：
  - 大廳：房號邀請、四位玩家各自入座、房主設定東風／東南戰、起點、返點、馬、切上滿貫、數え役滿、負分即結束。
  - 配牌：每人只在自己的裝置輸入自己的 13 張手牌；房主或莊家設定本局寶牌指示牌。其他玩家看不到別家暗牌。
  - 逐巡記錄：莊家先摸牌、捨牌，之後東→南→西→北；未輪到的人不可摸打。合資格玩家可在別家捨牌後碰／上／槓／榮和；立直只可在自己摸打回合宣告；自摸只可在自己摸牌後。伺服器驗證每個動作的玩家及牌照。
  - 和了：只由和牌者本人記錄；輸入番數、符數、役滿倍數、役（選填）及出銃者（榮和自動取最後捨牌者）。立直和牌要輸入相應數量的裡寶牌指示牌。支付、切上滿貫、數え役滿、本場、供託、連莊／過莊、流局聽牌、錯和罰符、負分結束及馬／返點都沿用計分機規則。
  - 槓牌：明槓、暗槓、加槓都會要求記錄新翻出的寶牌指示牌，並保存於牌譜。
- 賽後牌譜：左上角是本局及本場／供託；右上角是本局寶牌、槓寶牌、以及只在立直和牌時顯示的裡寶牌。四家由東→南→西→北由上至下：名字下方是牌河，旁邊是手牌、副露及逐次摸打紀錄；可用「第幾巡」選擇器跳到任何完整嘅一巡。全部牌面都是真正的向量麻將牌圖案，不是文字代替。
  - `server.js` 預設用記憶體保存房間；設定環境變數 `DATA_FILE=rooms.json` 可用 JSON 持久化。API 使用同源或 `?api=https://你的伺服器`／首頁的「連線伺服器」設定。

## 四人連線完整牌譜記錄室

### 啟動後端（本機／區網）

```powershell
node server.js
```

然後開：

```
http://localhost:8787/room.html
```

- 不需要 `npm install`：`server.js` 只用 Node 內建模組（Node 18+）。
- 可用環境變數 `PORT`（預設 8787）、`HOST`（預設 0.0.0.0）、`DATA_FILE`（可選 JSON 持久化）。
- 同一 Wi-Fi 的其他裝置用 `http://你的電腦區網IP:8787/room.html`；Windows 防火牆要放行該埠。
- 房主在大廳按「複製邀請連結」把 `?room=CODE` 傳給朋友；朋友開啟後輸入名稱加入，再各自選座位。四人入座後房主才可按「開始對局」。
- 也可以把 `server.js` 放到任何 Node hosting（Render、Railway、VPS 等）。若靜態頁在 GitHub Pages，到首頁「連線伺服器」輸入已部署的 `https://...` API URL，或用 `room.html?api=https://...`。HTTPS 靜態頁呼叫 HTTP API 會被瀏覽器阻止，正式部署要用 HTTPS。

### 免費雲端：Cloudflare Workers + Durable Objects（推薦；不用長開電腦）

Repo 已包含雲端版：`cloudflare/worker.js` + `wrangler.toml`。每個房號對應一個 Durable Object `RoomDO`，房狀態保存在 Durable Object storage；`/api/ws` WebSocket 會即時推送房間畫面（`room.js` 見到 `view.ws:true` 就自動改用 WebSocket，唔會再每 450ms 輪詢；舊 Node server 沒有 `ws` 這欄，會自動 fallback 輪詢）。

本 repo 的 GitHub Pages 版已預設使用已部署的 Worker `https://riichi-review-room.riichi-review-room-7gyz.workers.dev`（見 `room.js` 的 `DEFAULT_WORKER_API`），所以直接開 `room.html` 就可以開房；到首頁「連線伺服器」仍可填自己的 URL 覆寫。以下係由零重新部署的步驟。

需要一個免費 Cloudflare 帳戶。在 repo 根目錄執行：

```powershell
npx wrangler login
npx wrangler deploy
```

部署成功後 Wrangler 會顯示類似 `https://riichi-review-room.<你的子網域>.workers.dev`。到 GitHub Pages 的 `room.html` 首頁「連線伺服器」填這個 URL，按「套用」；或者直接開：

```
https://starkenky.github.io/riichi-review/room.html?api=https%3A%2F%2Friichi-review-room.<你的子網域>.workers.dev
```

- `wrangler.toml` 用 SQLite-backed Durable Object（`new_sqlite_classes`；Workers Free plan 需要），不需 `npm install` 也可以，`npx wrangler` 會下載 CLI。
- 免費 plan 有每日 request／Durable Object 配額；本版對局期間改用 WebSocket 推送，正常四人局用量很低。額度以 Cloudflare 最新條款為準。
- Worker 的房狀態保存在 Durable Object storage，**重啟／重新 deploy Worker 都唔會唔見房**（已用 `wrangler dev --persist-to` 重啟實測）；長開電腦、手機鎖屏都唔影響。
- 沒登入 Cloudflare 時 Wrangler 可能提供 `--temporary` 臨時帳戶，幾十分鐘內要用它印出的 claim URL 認領，否則過期；正式使用請執行 `wrangler login`。
- 仍然可用本機/自架 `server.js` 或 Render（免費 plan 會休眠）；Cloudflare 版最接近「隨時隨地四人連線」。

### 對局中

- 每一局先在「配牌」輸入自己的 13 張牌；房主或該局莊家設定「寶牌指示牌」。四人配牌及寶牌齊全後自動開始，由莊家摸牌。
- 只有輪到的玩家有「摸牌」及再「捨牌」的按鈕；其他玩家只有合資格操作會出現：碰（同一牌 ≥2 張）、上／吃（只限下家，會列出可行的兩張組合）、明槓（≥3 張）、榮和（最後捨牌不是自己的）；自己的摸打回合可做立直、自摸、暗槓、加槓、宣告流局或記錄錯和。
- 每次捨牌後，所有玩家都可看到該捨牌及牌河；其他人手牌仍是牌背。摸牌只有本人看得到。立直扣 1,000、供託 +1，並即時顯示在分數及供託數。
- 和牌表單：番數、符數、役滿倍數、役（選填）；榮和的出銃者自動是最後捨牌者。和牌者本人按「確認和牌」才提交；伺服器會核對是否真的輪到／是本人。立直和牌下一步要輸入對應數量的裡寶牌指示牌。
- 明槓、暗槓、加槓要在按下時一併選新寶牌指示牌。對局中不能看到別人的暗牌；整場對局完結後，所有參與者都能查看四家手牌。
- 莊家連莊／過莊、本場、立直棒、流局聽牌罰符、錯和、飛び（可設定）、東風／東南戰長度、切上滿貫、數え役滿、返點及馬都跟計分機相同。流局／錯和由輪到摸打的玩家記錄；錯和選犯規者。

### 三位電腦玩家（測試局）

- 大廳的房主按「**加入三位電腦玩家（測試）**」：若房主未入座會自動坐東位，其他空位補上「電腦一／電腦二／電腦三」（若已有真人佔座，只會補滿剩餘空位、最多三位電腦）。
- 電腦配牌、自己的莊家寶牌指示牌、摸牌、捨牌、立直全部自動（由房主的頁面推動）；在有真正成和形時會自動榮和／自摸，亦有基本碰／上／明槓。連續 60 次捨牌仍未和會自動流局。
- 配牌階段的真人可按「**隨機配牌（測試）**」一鍵取得 13 張聽牌形手牌，方便單人快速測試局內操作。
- 所有電腦動作都經同一個 `TableEngine` 及伺服器驗證後寫入牌譜；電腦只是測試用簡單規則，不是強 AI。房主頁面要開著（它會按 `/api/action {type:'botStep'}` 推動電腦）。

### 賽後牌譜

- 左上是本局（例如 東1局）、本場、供託；右上是經指示牌換算後的本局寶牌、槓寶牌、裡寶牌（非立直和牌不顯示裡寶牌）。
- 四家由東→南→西→北由上至下。每個座位左邊是玩家名稱及牌河；右邊是當時手牌、副露與逐次「摸／打」紀錄，並顯示當時的分數。
- **巡數由莊家決定**：一巡由莊家嘅捨牌開始，要四家按次序各捨一次牌（中途有鳴牌都唔會將額外捨牌另計一巡）先算「完整一巡」。只有完整巡、配牌同終局先會出現喺「第幾巡」選擇器；兩側箭嘴可逐個完整巡前後。
- 整場對局結束後，賽後牌譜最上方有「**每位玩家 · AI 檢討**」：按「開始 AI 分析」後可用**玩家分頁**單獨睇每位玩家，亦可用全場；決策類型可篩選**捨牌／副露／可鳴冇鳴／立直**。每次捨牌會列出當時所有可打牌嘅向聽、有效牌、危險度同**模型機率百分比（合計 100%）**；亦會睇別家捨牌時自己「有得碰／上但冇鳴」嘅決定（唔計見逃榮和）。
- 所有麻將牌以 `tiles/*.svg` 實際向量牌面顯示（FluffyStuff/riichi-mahjong-tiles，CC0，牌面及 `LICENSE.md` 已內附）；按文字「1萬」不再作為牌圖。

### 連線 API／安全性

- API：`POST /api/create`、`POST /api/join`、`POST /api/action`、`GET /api/state`、`GET /api/health`；前端每約 450ms 輪詢一次，所以不需要 WebSocket 套件。
- 每個瀏覽器有本機 `clientId`；伺服器以房內座位綁定身份，只有本人可記錄自己的摸打、立直、鳴牌、和牌。**這不是有密碼／登入的公開服務**：知道房號及該瀏覽器身份的人可以加入，適合朋友私人局，不要用作公開聯賽系統。
- 對局中 API 只會回傳自己的暗牌；別家的手牌只提供張數／牌背。整場結束後才回傳完整 `match` 供所有人看牌譜。
- 預設單一 Node 程序、房間保存在記憶體；重啟會失掉未設 `DATA_FILE` 的房間。沒有帳戶、沒有跨裝置自動同步（請傳房號或 JSON）。

## 快速開始

直接以靜態 HTTP 伺服器 serve 這個資料夾，例如：

```powershell
python -m http.server 8080
```

打開 `http://127.0.0.1:8080/riichi-review/`（若從上層資料夾 serve）。也可以把整個資料夾部署到任何靜態 hosting（GitHub Pages、Cloudflare Pages 等）。

初次開啟會自動載入內建範例牌譜。到「復盤」即可看到結果。

## 分析是甚麼東東

這裡的「AI」（離線復盤及四人連線嘅賽後 AI 檢討）是**本地規則引擎**，不是大型語言模型或大數據訓練模型，沒有上傳／外部呼叫。現時亦**未接入網上公開牌譜大數據**；「打出每張牌機率」是本機模型按向聽、有效牌、危險度及寶牌計算再 softmax 歸一化嘅估算，唔係用公開牌譜訓練出嚟嘅統計。要使用公開牌譜訓練，需要合法可用的資料集／API、標註方式及訓練資源；亦要留意各網站條款、授權及私隱，唔可以任意抓取「所有」牌譜。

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

比較鳴牌前後（副露數量已計入）的向聽及有效牌；也有提醒副露會失去門清與立直可能。四人連線嘅賽後 AI 檢討會對每一次碰／上／明槓，用鳴牌前手牌同「鳴牌後最佳捨牌」比較，並提醒要確保役種。亦會檢查每一次「別家捨牌時自家有得碰／上（或明槓）但冇鳴」嘅機會：如果鳴牌改善向聽／有效牌就標「可考慮鳴牌」，否則標「唔鳴合理」。這不代表完整役種判斷：目前沒有完整役種／符／點數引擎。

### 立直

四人連線嘅賽後 AI 檢討會對每一次立直宣告，用立直後實際捨牌計手牌向聽、待牌種類／剩餘張數、寶牌數及場上其他立直。立直後只可以摸切嘅捨牌會另列為固定動作，唔計入捨牌決策評分。若立直時未聽牌，會明確標示（呢個係輸入／紀錄問題，唔係建議）。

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

### 每局結算（optional `settlement`）

有 `initialHands` 的局可以只有逐巡牌譜、沒有分數；也可以加上 `settlement` 同時做復盤及計分。沒有 `initialHands`／`events` 的局，只要有 `settlement` 就可以當成計分機式「只有結果」的記錄（例如由「記錄新對局」建立的局）。

- `riichiSticks`（局欄位）＝**本局開始時**桌上的供託（立直棒），不是本局新加的立直；舊局的供託不會被重複計算。
- `settlement.riichiPlayers`（索引陣列，optional）＝**本局宣告立直**的玩家；每人即時扣 1,000 點，立直棒加入供託。若省略，會由局內 `riichi` 事件推得；編輯器一律寫入此欄位。
- 和了：`{"type":"win","winner":0,"mode":"tsumo","discarder":null,"han":3,"fu":20,"yakuman":0,"yaku":["立直","自摸"]}`。`mode` 為 `ron` 時要提供不同的 `discarder`。
- 流局：`{"type":"draw","tenpai":[0,2],"riichiPlayers":[]}`。
- 錯和：`{"type":"chombo","offender":1,"riichiPlayers":[]}`。

支付規則與計分機一致：自摸／榮和、本場、立直棒、親家／子家、切上滿貫（預設開）、數え役滿（預設關）、役滿倍數；沒有 `initialHands` 也可以計分。對局層可設 `startScore`（預設 25000）、`kiriage`（預設 `true`）、`kazoeYakuman`（預設 `false`）。`riichiSticks` 像計分機的各局記錄一樣是每局明確輸入的值；新增局時 UI 會自動帶入上一局的桌面供託，修改舊局後之後各局的供託不會強制覆寫，可在該局自行修正。

## 檔案

- `index.html`、`styles.css`、`app.js` — 離線復盤／賽後計分 App 外殼、版面及 UI
- `engine.js` — 牌理引擎（向聽、有效牌、危險度、重播、支付）
- `sample.js`、`sample-game.json` — 內建示範牌譜
- `tiles.js`、`tiles/*.svg`、`tiles/LICENSE.md` — 實際麻將牌向量圖標（CC0，FluffyStuff/riichi-mahjong-tiles）
- `room.html`、`room.css`、`room.js` — 四人連線大廳、即時摸打、賽後完整牌譜
- `table-engine.js` — 四人對局狀態機（輪次驗證、鳴牌、立直、槓、和了結算、莊家／本場／供託、事件重播）
- `bot-engine.js` — 三位電腦玩家（測試）：聽牌配牌、摸切、立直、成和、基本鳴牌
- `analysis-engine.js` — 賽後 AI 檢討：莊家完整巡分組、每位玩家決策、可鳴冇鳴機會、捨牌機率及立直評估
- `server.js` — 零第三方依賴 Node HTTP API + 靜態檔案伺服器（`node server.js`）
- `cloudflare/worker.js`、`wrangler.toml` — Cloudflare Workers + Durable Objects 版（WebSocket 推送、DO storage 持久化）
- `tests/table-engine.test.js`、`tests/bot-engine.test.js`、`tests/analysis-engine.test.js` — 狀態機、電腦玩家及 AI 檢討 Node 測試（`npm test`）
- `package.json` — 啟動／測試／Cloudflare 部署指令（`npm run cf:deploy`）
- `.gitignore` — 忽略 `.wrangler/`、`node_modules/` 等本機狀態
- `sw.js`、`manifest.webmanifest`、`icon.svg` — 離線／安裝（快取 v10；`/api/*` 不會被離線快取）
- `README.md`

## 界線與下一步

`index.html` 的離線牌譜復盤、逐局計分／改局仍然完全在瀏覽器完成，**不需要後端**。`room.html` 的完整四人連線對局則一定要共用後端（本 repo 已附 `server.js`），因為四位玩家的座位、回合權限、暗牌保密及共用牌譜都必須由同一個權威狀態處理。

**真的需要後端嗎？** 離線查看／改分不需要；四人即時共用同一個房間就一定需要。現時已提供本機／自架 Node 後端，靜態 GitHub Pages 只負責前端。

未包括：

- 公開帳戶、密碼、付費／公開聯賽系統（目前房間適合朋友私人局；以 `clientId` 綁定座位，沒有登入）
- 已代為登入及部署 Cloudflare 帳戶（程式及 `wrangler.toml` 已備；`npx wrangler deploy` 需要你在自己電腦／瀏覽器授權 Cloudflare）
- 跨裝置自動同步（請用「匯出全部」JSON 備份手動傳送）
- 自動從 Tenhou／雀魂牌譜網址下載
- 完整役種與符數的自動判定（番、符由使用者輸入；本 App 只按輸入結算）
- 真正的全球放銃率模型

本 App 已發佈在獨立的 `riichi-review` GitHub repository；它與原本的計分 App 仍是獨立 repo；線下自己的資料用 localStorage key `riichi-review-room-v1`。計分機匯入只是唯讀同網域的 `riichi-score-app-v1`（或讀取匯出的 JSON），不會改動計分機資料。Service Worker cache 版本為 `riichi-review-v10`。
