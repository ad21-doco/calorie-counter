import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeWholePackageScale,
  parseNutritionFromBlocks,
  SAMPLE_GRANOLA_OCR_BLOCKS,
  type OcrTextBlock,
} from '../nutrition-parser.ts';

test('2列テーブル分離・均等割り付け・基準熱量ノイズを含むサンプル画像データを正確に抽出できる', () => {
  const result = parseNutritionFromBlocks(SAMPLE_GRANOLA_OCR_BLOCKS);

  assert.equal(result.calories, 155);
  assert.equal(result.protein, 1.8);
  assert.equal(result.fat, 6.7);
  assert.equal(result.carbs, 23.2);
  assert.equal(result.sugar, 20.7);
  assert.equal(result.fiber, 2.5);
  assert.equal(result.salt, 0.11);

  assert.deepEqual(result.servingBasis, {
    rawLabel: '35g 当たり',
    amount: 35,
    unit: 'g',
  });
  assert.deepEqual(result.netWeight, {
    rawLabel: '70g',
    amount: 70,
    unit: 'g',
  });
  assert.equal(computeWholePackageScale(result), 2);
});

test('同一行結合型の栄養成分表示を抽出できる', () => {
  const blocks: OcrTextBlock[] = [
    { text: '栄養成分表示（100g当たり）', confidence: 0.99, x: 0.1, y: 0.1, width: 0.5, height: 0.03 },
    { text: 'エネルギー 320kcal', confidence: 0.99, x: 0.1, y: 0.15, width: 0.5, height: 0.03 },
    { text: 'たんぱく質: 12.5g', confidence: 0.99, x: 0.1, y: 0.2, width: 0.5, height: 0.03 },
    { text: '脂質 8.4g', confidence: 0.99, x: 0.1, y: 0.25, width: 0.5, height: 0.03 },
    { text: '炭水化物 48.0g', confidence: 0.99, x: 0.1, y: 0.3, width: 0.5, height: 0.03 },
    { text: '内容量 100g', confidence: 0.99, x: 0.1, y: 0.4, width: 0.4, height: 0.03 },
  ];

  const result = parseNutritionFromBlocks(blocks);
  assert.equal(result.calories, 320);
  assert.equal(result.protein, 12.5);
  assert.equal(result.fat, 8.4);
  assert.equal(result.carbs, 48.0);
  assert.equal(result.servingBasis?.amount, 100);
  assert.equal(result.netWeight?.amount, 100);
  // 基準量と内容量が同じ（1倍）なので換算トグルは不要
  assert.equal(computeWholePackageScale(result), null);
});

test('1行文章列挙型（おにぎり・パン等）の栄養成分表示を抽出できる', () => {
  const blocks: OcrTextBlock[] = [
    {
      text: '栄養成分表示(1包装当たり) 熱量215kcal、たんぱく質4.2g、脂質1.5g、炭水化物46.1g、食塩相当量1.2g',
      confidence: 0.97,
      x: 0.05,
      y: 0.2,
      width: 0.9,
      height: 0.06,
    },
  ];

  const result = parseNutritionFromBlocks(blocks);
  assert.equal(result.calories, 215);
  assert.equal(result.protein, 4.2);
  assert.equal(result.fat, 1.5);
  assert.equal(result.carbs, 46.1);
  assert.equal(result.salt, 1.2);
  assert.equal(result.servingBasis?.rawLabel, '1包装当たり');
  assert.equal(result.servingBasis?.amount, null);
});

test('表記ゆれや OCR 誤認識（全角・kca1・空白混入・カンマ小数点・桁区切り）を補正できる', () => {
  const blocks: OcrTextBlock[] = [
    { text: '栄養成分表示 1袋(500g)あたり', confidence: 0.95, x: 0.1, y: 0.1, width: 0.6, height: 0.03 },
    { text: '熱量', confidence: 0.98, x: 0.1, y: 0.16, width: 0.2, height: 0.03 },
    { text: '１，２００kca1', confidence: 0.92, x: 0.6, y: 0.16, width: 0.25, height: 0.03 },
    { text: 'たんばく質', confidence: 0.94, x: 0.1, y: 0.22, width: 0.2, height: 0.03 },
    { text: '1,8g', confidence: 0.93, x: 0.6, y: 0.22, width: 0.2, height: 0.03 },
    { text: '脂質', confidence: 0.98, x: 0.1, y: 0.28, width: 0.2, height: 0.03 },
    { text: 'O.5g', confidence: 0.91, x: 0.6, y: 0.28, width: 0.2, height: 0.03 },
    { text: '食塩相当量', confidence: 0.97, x: 0.1, y: 0.34, width: 0.2, height: 0.03 },
    { text: '0.1 1g', confidence: 0.9, x: 0.6, y: 0.34, width: 0.2, height: 0.03 },
  ];

  const result = parseNutritionFromBlocks(blocks);
  assert.equal(result.calories, 1200);
  assert.equal(result.protein, 1.8);
  assert.equal(result.fat, 0.5);
  assert.equal(result.salt, 0.11);
  assert.equal(result.servingBasis?.amount, 500);
  assert.equal(result.servingBasis?.unit, 'g');
});

test('空配列や栄養成分を含まないテキストでも例外を出さず null を返す', () => {
  const empty = parseNutritionFromBlocks([]);
  assert.equal(empty.calories, null);
  assert.equal(empty.protein, null);
  assert.equal(empty.fat, null);
  assert.equal(empty.carbs, null);
  assert.equal(empty.servingBasis, null);
  assert.equal(empty.netWeight, null);
  assert.equal(computeWholePackageScale(empty), null);

  const unrelated = parseNutritionFromBlocks([
    { text: '原材料名 脱脂粉乳、砂糖、小麦粉', confidence: 0.99, x: 0.1, y: 0.1, width: 0.7, height: 0.03 },
  ]);
  assert.equal(unrelated.calories, null);
  assert.equal(unrelated.fat, null);
  assert.equal(unrelated.sugar, null);
});
