# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

CycleTimePlanner：自動機械の動作フローを描くと、タイムチャート・サイクルタイム（CT）・リードタイム（LT）・クリティカルパスを出す Web アプリ。React + TypeScript + Vite で、サーバーは使わずブラウザーだけで動く。画面の文字・コメント・README・コミットメッセージは日本語。AGPL-3.0-or-later（2026年12月10日より前の版は MIT）で、https://gdm-eng.github.io/CycleTimePlanner/ に公開している。

## コマンド

```powershell
npm install
npm run dev          # http://localhost:5173（.claude/launch.json の "dev"。"preview-build" は dist を 4173 で開く）
npm test             # vitest run（対象は src/**/*.test.ts だけ）
npx vitest run src/engine/engine.test.ts -t "テスト名"   # 1ファイル・1テストだけ
npm run typecheck    # tsc -b（見るのは src/ だけ。vite.config.ts は型チェックされない）
npm run build        # tsc -b && vite build → dist/index.html
```

リンターはない。

## ビルドしたファイルも git に入れる

- `vite-plugin-singlefile` で全部を 1 つの `dist/index.html` にまとめている。このファイルは git に入れてあり、オフラインで使う人向けにダウンロードできるようにしている。**アプリを変えたら `npm run build` して、`dist/index.html` も一緒にコミットする。**
- `vite.config.ts` に自作のプラグインがある。アプリに組み込まれた npm パッケージのライセンス文を集め、リポジトリ直下の `THIRD_PARTY_LICENSES.txt` に書き出す。同じ内容を `dist/index.html` の先頭にもコメントで入れる。どちらもビルドのたびに作り直されるので、変わったらコミットする。ライセンス文のファイルが入っていないパッケージは、同じファイルの `LICENSE_FROM` で補っている。
- `.github/workflows/pages.yml` は、`main` にプッシュするたびにテストとビルドをして、`dist/` を GitHub Pages に公開する。
- `xlsx` は npm からではなく、SheetJS のサイトの tgz（`https://cdn.sheetjs.com/xlsx-0.20.3/...`）から入れている。npm 版は脆弱性のある 0.18.5 で止まっているため。依存を更新するときもこのままにする。

## 全体の作り

データは一方向に流れる：**`Project`（モデル）→ `calculate()`（純粋な計算）→ 画面のコンポーネント**。

- `src/model/types.ts`：`Project` の形。`nodes`・`edges`（フロー）、`actuators`、`units`、`settings` を持つ。単位は秒・mm・mm/s・G。`emptyProject()` は「新規」のプロジェクトを作る。
- `src/model/normalize.ts`：欠けている項目を補い、古い保存形式を新しい形に直す。ファイル・自動保存・サンプルのどれを読むときも `normalizeProject` を通る。保存形式を変えるときは、ここに変換を足す。
- `src/engine/`：React を使わない純粋な関数。単体テストはここにある。
  - `expand.ts` の `buildGraph`：選ばれていない分岐を切り落とし、START から届かないノードを外し、ループを回数分に展開する。展開後のノードは `key` を持ち、元のノードを `origId` で指す。
  - `duration.ts`・`motion.ts`：ノードの時間＝エレキの動作前の遅れ＋本体（固定値、または台形・三角の移動プロファイル）＋エレキの動作後の遅れ＋動作後の待ち。動作ノードは、アクチュエーターの標準の動き（「軸の標準値」）を引き継ぐこともできる。
  - `schedule.ts`：DAG を前向き・後ろ向きに計算し（合流は AND）、開始・終了、全余裕、自由余裕、クリティカルパスを出す。
  - `calculate.ts`：上をまとめて `CalcResult` を返す。CT は CT開始・CT終了マーカーの間（なければ START〜END）。LT は投入・排出マーカーと `stayCycles` から出す。注意（issues）もここで集める。
  - `units.ts`：ユニットごとの稼働・意図的な待ち・待ちと、ユニットをまたぐつながり。
  - `connect.ts`：ノードを近づけたときの自動接続。
- `src/store/projectStore.ts`：zustand のストアを `zundo`（`temporal`）で包んで、元に戻す・やり直すを実現している。プロジェクトは localStorage に自動保存する。プロジェクトはストアのアクションを通して変える（`editNodes` は複数の変更を 1 回の「元に戻す」にまとめる）。
- `src/store/useCalc.ts`：`useCalc()` は、プロジェクトが変わったときだけ `calculate()` をやり直し、結果を全画面で共有する。
- `src/store/uiPrefs.ts`：このブラウザーだけの表示の好みで、localStorage に保存し、プロジェクトのファイルには入れない（ホイールズームの向き、下パネルをたたんでいるか、フロー図のクリティカルパス表示など）。表示だけを切り替えるスイッチを足すときはここに置く。
- `src/store/clipboard.ts`：ノードのコピー・貼り付けを localStorage 経由で行う。
- `src/components/`
  - `FlowCanvas`：React Flow（`@xyflow/react`）を使ったメインの編集画面。描くたびに、プロジェクトと計算結果から React Flow 用のノードと矢印を作り直す。正しいデータはいつもプロジェクトの側にある。
  - `FlowFinder`：フロー図の左上の並び（検索、ユニットの絞り込み、表示の切り替え）。
  - 下パネル：`UnitConfig`、`NodeTable`（動作一覧表）、`TimeChart`（SVG）。
  - `PropertyPanel`・`BulkPanel`：選んだノードを編集する。
- スナップ：ノードの**中心**が 90×35 の格子に乗るように位置をそろえる（`FlowCanvas.tsx` の `GRID_X`・`GRID_Y`・`snapPosition`）。`emptyProject()` のように位置を直接書くところも、これに合わせる。
- `src/io/`：JSON の保存・読み込みと、PNG・PDF・Excel・CSV への出力。
- `samples/pick-and-place.json`：「サンプル」のプロジェクト。`sample.test.ts` がこの計算結果を確かめているので、計算のルールを変えたら期待値も直す。

利用者向けの計算のルール（ノードの時間、AND 合流、CT・LT の決め方、余裕、ユニットの稼働率）は `README.md` の「計算のルール」に書いてある。計算を変えたら README も合わせる。

## 決まり

- とにかく使いやすさを追求する。例：選択肢は多くしすぎない、マウス系コントロールは移動距離が少ない場所に配置するなど。
- 日本語の画面の文字や文書では、カタカナ語の最後の長音を書く：シリンダー、アクチュエーター、モーター、センサー、ドライバー、ブラウザー。
- コミットメッセージは、何を変えたかを日本語の過去形 1 文で書く（例：「〜できるようにした」）。
