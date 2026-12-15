# calorie-counter

食品パッケージの栄養成分表示をカメラ撮影または写真ライブラリから選び、iOS のオンデバイス OCR（Apple Vision）で読み取って **カロリー・PFC（たんぱく質・脂質・炭水化物）・基準量・内容量** を表示する Expo アプリです。

## 主な機能

- **完全ローカル OCR（iOS 16.4+ / iPhone SE3 対応）**: `modules/nutrition-ocr` で Apple Vision（`VNRecognizeTextRequest`）を直接呼び出し、外部 API を使わずオフラインで文字と座標を取得します。
- **栄養成分表示パーサー**: 2列テーブル・同一行表記・文章列挙型のいずれにも対応し、均等割り付け（例：`脂　質`）や OCR 誤認識を補正してカロリー・PFC・糖質・食物繊維・食塩相当量・基準量・内容量を抽出します。
- **内容量全体への換算切り替え**: 例として「35g 当たり」の表示と「内容量 70g」が両方検出された場合、表示基準と内容量全体（2倍）をワンタップで切り替えられます。
- **サンプルデータでの動作確認**: Expo Go や Web などネイティブ OCR モジュールが動作しない環境でも、サンプルデータを使ってパーサーと画面表示を確認できます。

## ディレクトリ構成

- `src/app/_layout.tsx` — ルートレイアウト
- `src/app/index.tsx` — 栄養成分スキャン・表示画面
- `src/utils/nutrition-parser.ts` — 座標ベース栄養成分パーサー
- `src/utils/__tests__/nutrition-parser.test.ts` — パーサーの単体テスト
- `modules/nutrition-ocr/` — iOS（Swift / Apple Vision）ローカル OCR ネイティブモジュール

## セットアップと起動

```bash
npm install
```

### 型チェック・テスト

```bash
npm run typecheck
npm test
```

### iOS 実機・開発ビルドでの実行（ローカル OCR を有効化する場合）

`modules/nutrition-ocr` はカスタムネイティブモジュール（Swift）を含むため、Expo Go ではなく **iOS 開発ビルドまたは実機ビルド** が必要です。

```bash
npx expo prebuild --platform ios
npx expo run:ios
```
