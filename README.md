# Notebook Toolkit

強化 Gemini Notebook（原 NotebookLM，`notebook.google.com` / `notebooklm.google.com`）操作體驗的 Chrome 擴充功能。

## 功能

### 首頁批次選取／批次刪除
- 首頁下方會出現「☑ 批次選取」浮動按鈕，格狀檢視和清單檢視都支援。
- 進入選取模式後，點卡片（或清單的一列）即可勾選，不會打開筆記本。
  - **Shift + 點擊**：範圍選取
  - **全選／⌘(Ctrl) + A**：首頁是無限捲動（一次只載入 25 個），全選會先自動捲到底、載入全部筆記本，再全部勾選
  - **Delete / Backspace**：刪除所選
  - **Esc**：離開選取模式
- 選取是依「筆記本 ID」記錄，所以同名筆記本不會混淆，切換格狀／清單也不會遺失選取。
- 按「刪除 (N)」會先列出要刪除的筆記本（附日期和來源數），確認後逐一刪除並顯示進度，可隨時「停止」。
- 刪不掉的筆記本（例如別人共用給你的）會在結果中列出原因，不影響其他項目。
- 「精選筆記本」區塊（Google 的範例）不會被選到。

刪除的做法是模擬你自己操作：點卡片的「⋮」→「刪除」→ 確認。用的是官方介面，不呼叫未公開的 API。

### 依建立時間排序
- 浮動工具列右側的「⇅ 排序」可選：網站預設順序／建立時間：新 → 舊／建立時間：舊 → 新。
- 網站原生的排序只有「最近開啟」和「標題」，所以這個排序是擴充自己做的：
  - 日期取自畫面（清單的「建立時間」欄、格狀卡片的副標），**只精確到「日」**；同一天建立的筆記本維持網站原本的順序。
  - 首頁一次只載入 25 個，所以排序前會先自動捲動、載入全部筆記本（約數秒），排完後回到頂端。
  - 排序是直接調整卡片在頁面上的位置，所以批次選取的 Shift 範圍選取會照排序後的順序。
- 選擇會被記住（存在 `localStorage` 的 `nbx:sort`），下次打開首頁會自動載入全部並套用。
- 選回「網站預設順序」即可還原。

## 安裝（開發者模式）
1. 打開 `chrome://extensions`
2. 開啟右上角「開發人員模式」
3. 點「載入未封裝項目」，選擇這個資料夾（`notebooklm-tool`）
4. 重新整理 Gemini Notebook 首頁

修改程式碼後，到 `chrome://extensions` 按擴充功能的重新整理鈕，再重新整理頁面。

## 專案結構
```
manifest.json      Manifest V3 設定
src/dom.js         找卡片、標題、選單、確認對話框等 DOM 工具（選擇器集中在這裡，Google 改版時只需改這個檔）
src/content.js     浮動工具列、選取模式、刪除流程
src/content.css    樣式（全部用 nbx- 前綴）
test/mock.html     模擬首頁（結構仿照真實頁面），用來在本機測試流程
test/serve.py      本機測試伺服器
```

## 頁面結構備忘（2026/12 實測）
| | 格狀檢視 | 清單檢視 |
|---|---|---|
| 卡片 | `project-button > mat-card.project-button-card` | `project-table tr[role=row]` |
| 筆記本 ID | `a[href="/notebook/<id>"]` | `a.project-table-title[href]` |
| 標題 | `#project-<id>-title` | `a.project-table-title[title]` |
| ⋮ 按鈕 | `[data-testid="notebook-more-button"] button` | 同左 |

- ⋮ 選單：`[role=menuitem]`「編輯標題／新增至集合／固定至頂端／刪除」
- 原生排序選單（`aria-label="Sort notebooks"`）：只有 Most recent / Title
- 建立時間：清單 `td.created-time-column`、格狀 `#project-<id>-subtitle`（「2026年12月1日 · 39 個來源」），只到日
- 捲動容器：`.welcome-page-container`（無限捲動；已在底部時要先往上退再捲到底，網站才會載入下一批）
- 精選區塊：`.featured-projects-container`（排除）
- 頁面啟用 **Trusted Types**：程式不能用 `innerHTML`，UI 一律用 DOM API 建構。

如果 `data-testid` 在改版後消失，`dom.js` 會改用「⋮ 按鈕往上推導卡片」的通用方法。

## 本機測試
```bash
python3 test/serve.py 8765
```
打開 http://localhost:8765/test/mock.html （清單檢視加 `?view=list`），就能在不動到真實筆記本的情況下測試選取與刪除。

## 除錯
在 DevTools Console 上方的 context 下拉選單切到「Notebook Toolkit」，執行：

```js
__nbx.scan()
```

就能看到目前抓到的筆記本 ID、標題和副標。

## 免責聲明
本專案為非官方的第三方工具，與 Google 無關。它透過模擬使用者操作頁面來運作，Google 改版時可能失效；批次刪除無法復原，請自行斟酌使用。

## 授權
[MIT License](LICENSE)
