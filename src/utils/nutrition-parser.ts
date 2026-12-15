/**
 * Apple Vision 等から返却されるテキスト1ブロック（左上原点 0.0〜1.0 の正規化座標）。
 */
export type OcrTextBlock = {
  text: string;
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ServingBasis = {
  /** 表示用の基準量文字列（例: "35g 当たり", "1包装当たり"） */
  rawLabel: string;
  /** グラムまたはミリリットルの数値（取得できた場合） */
  amount: number | null;
  unit: 'g' | 'ml' | null;
};

export type NetWeight = {
  /** 表示用の内容量文字列（例: "70g"） */
  rawLabel: string;
  amount: number;
  unit: 'g' | 'ml';
};

export type ParsedNutrition = {
  calories: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  sugar: number | null;
  fiber: number | null;
  salt: number | null;
  servingBasis: ServingBasis | null;
  netWeight: NetWeight | null;
  rawText: string;
};

type PreparedBlock = {
  index: number;
  block: OcrTextBlock;
  normalized: string;
  compact: string;
  centerX: number;
  centerY: number;
  isNoise: boolean;
};

type NutrientSpec = {
  key: 'calories' | 'protein' | 'fat' | 'carbs' | 'sugar' | 'fiber' | 'salt';
  keywords: string[];
  unit: 'kcal' | 'g';
  maxValue: number;
};

const NUTRIENT_SPECS: NutrientSpec[] = [
  {
    key: 'calories',
    keywords: ['エネルギー', '熱量', 'カロリー', 'energy'],
    unit: 'kcal',
    maxValue: 10000,
  },
  {
    key: 'protein',
    keywords: ['たんぱく質', 'タンパク質', '蛋白質', 'たん白質', 'たんばく質', 'protein'],
    unit: 'g',
    maxValue: 1000,
  },
  {
    key: 'fat',
    keywords: ['脂質', 'fat'],
    unit: 'g',
    maxValue: 1000,
  },
  {
    key: 'carbs',
    keywords: ['炭水化物', 'carbohydrate'],
    unit: 'g',
    maxValue: 1000,
  },
  {
    key: 'sugar',
    keywords: ['糖質'],
    unit: 'g',
    maxValue: 1000,
  },
  {
    key: 'fiber',
    keywords: ['食物繊維'],
    unit: 'g',
    maxValue: 1000,
  },
  {
    key: 'salt',
    keywords: ['食塩相当量'],
    unit: 'g',
    maxValue: 200,
  },
];

const NOISE_PHRASES = [
  '基準熱量',
  '栄養素等表示基準値',
  '一日当たりの摂取目安',
  '1日当たりの摂取目安',
  '1日あたりの摂取目安',
  '2,200kcal',
  '2200kcal',
];

/**
 * 全角英数字・記号を半角化し、OCR で起こりやすい数値・単位の誤認識を補正します。
 */
export function normalizeOcrText(raw: string): string {
  // 全角 ASCII（！〜～）を半角へ変換、全角スペースを半角スペースへ
  let text = raw
    .replace(/[\uFF01-\uFF5E]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
    )
    .replace(/\u3000/g, ' ')
    .replace(/[，、]/g, (ch) => (ch === '，' ? ',' : ch))
    .replace(/[。．・]/g, (ch) => (ch === '．' ? '.' : ch));

  // kcal の誤認識（kca1 / kcaI / kca|）を補正
  text = text.replace(/kca[1lI|]/gi, 'kcal');

  // 小数点前後のスペースや小数部途中のスペースを詰める（例: "0.1 1g" -> "0.11g", "1 . 8g" -> "1.8g"）
  text = text.replace(/(\d)\s*\.\s*(\d)/g, '$1.$2');
  text = text.replace(/(\d+\.\d)\s+(\d)(?=\s*(?:kcal|g|ml|mg)\b)/gi, '$1$2');

  // 数値＋単位の直前にある桁区切りカンマ（例: "1,200kcal"）と小数点誤認（例: "1,8g"）を区別して補正
  text = text.replace(
    /(\d+),(\d{3})(?=\s*(?:kcal|g|ml)\b)/gi,
    '$1$2'
  );
  text = text.replace(
    /(\d+),(\d{1,2})(?=\s*(?:kcal|g|ml)\b)/gi,
    '$1.$2'
  );

  // 数値コンテキスト内の O/o -> 0（例: "O.11g" -> "0.11g"）
  text = text.replace(/(^|[^A-Za-z])[Oo](?=\.\d)/g, '$10');
  text = text.replace(/(\d)[Oo](?=\d|\s*(?:kcal|g|ml)\b)/gi, '$10');

  return text.trim();
}

function toCompact(text: string): string {
  return text.replace(/\s+/g, '').toLowerCase();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isNoiseBlock(compactText: string): boolean {
  return NOISE_PHRASES.some((phrase) =>
    compactText.includes(phrase.toLowerCase())
  );
}

function parseFiniteNumber(numStr: string, maxValue: number): number | null {
  const n = Number(numStr);
  if (!Number.isFinite(n) || n < 0 || n > maxValue) return null;
  return n;
}

/**
 * テキストブロックを解析用に前処理します。
 */
function prepareBlocks(blocks: OcrTextBlock[]): PreparedBlock[] {
  return blocks
    .filter((b) => typeof b.text === 'string' && b.text.trim().length > 0)
    .map((block, index) => {
      const normalized = normalizeOcrText(block.text);
      const compact = toCompact(normalized);
      return {
        index,
        block,
        normalized,
        compact,
        centerX: block.x + block.width / 2,
        centerY: block.y + block.height / 2,
        isNoise: isNoiseBlock(compact),
      };
    });
}

/**
 * 「栄養成分表示」見出しブロックを探し、優先エリア（アンカー）として返します。
 */
function findNutritionAnchor(blocks: PreparedBlock[]): PreparedBlock | null {
  const anchor = blocks.find(
    (b) => b.compact.includes('栄養成分表示') || b.compact.includes('栄養成分')
  );
  return anchor ?? null;
}

/**
 * ブロックが栄養成分表示アンカーのカラム帯・下側にあるかを判定します。
 */
function isInAnchorRegion(
  item: PreparedBlock,
  anchor: PreparedBlock | null
): boolean {
  if (!anchor) return true;
  const anchorLeft = Math.max(0, anchor.block.x - 0.12);
  const anchorRight = Math.min(1, anchor.block.x + anchor.block.width + 0.25);
  const withinX = item.centerX >= anchorLeft && item.centerX <= anchorRight;
  const belowOrSameY = item.block.y >= anchor.block.y - 0.03;
  return withinX && belowOrSameY;
}

/**
 * 基準量（例: "35g 当たり", "1包装当たり", "1袋(70g)当たり"）を抽出します。
 */
function extractServingBasisFromText(text: string): ServingBasis | null {
  // パターン1: "1袋(70g)当たり" / "1食(40g)あたり" / "1包装当たり"
  const unitWithOptionalWeight =
    /(\d+\s*(?:袋|食|個|本|枚|包装|パック|缶|杯|粒|切れ))\s*(?:\(\s*(?:約\s*)?(\d+(?:\.\d+)?)\s*(g|ml)\s*\))?\s*(?:当たり|あたり)/i.exec(
      text
    );
  if (unitWithOptionalWeight) {
    const amount = unitWithOptionalWeight[2]
      ? parseFiniteNumber(unitWithOptionalWeight[2], 10000)
      : null;
    const rawUnit = unitWithOptionalWeight[3]?.toLowerCase();
    const unit = rawUnit === 'g' || rawUnit === 'ml' ? rawUnit : null;
    return {
      rawLabel: unitWithOptionalWeight[0].replace(/\s+/g, ' ').trim(),
      amount,
      unit,
    };
  }

  // パターン2: "35g 当たり" / "100mlあたり" / "100g中"
  const weightPerMatch =
    /(?:約\s*)?(\d+(?:\.\d+)?)\s*(g|ml)\s*(?:当たり|あたり|中)/i.exec(text);
  if (weightPerMatch) {
    const amount = parseFiniteNumber(weightPerMatch[1], 10000);
    const rawUnit = weightPerMatch[2].toLowerCase();
    const unit = rawUnit === 'g' || rawUnit === 'ml' ? rawUnit : null;
    if (amount !== null && unit) {
      return {
        rawLabel: `${amount}${unit} 当たり`,
        amount,
        unit,
      };
    }
  }

  return null;
}

function extractServingBasis(
  blocks: PreparedBlock[],
  anchor: PreparedBlock | null
): ServingBasis | null {
  // 1. アンカーブロック自身を最優先で確認
  if (anchor) {
    const fromAnchor = extractServingBasisFromText(anchor.normalized);
    if (fromAnchor) return fromAnchor;

    // 2. アンカーの同じ行の右隣、またはすぐ下のブロックを確認
    const nearby = blocks
      .filter((b) => !b.isNoise && b.index !== anchor.index)
      .filter((b) => {
        const dy = b.centerY - anchor.centerY;
        const dx = Math.abs(b.centerX - anchor.centerX);
        return dy >= -0.03 && dy <= 0.08 && dx <= 0.35;
      })
      .sort(
        (a, b) =>
          Math.hypot(a.centerX - anchor.centerX, a.centerY - anchor.centerY) -
          Math.hypot(b.centerX - anchor.centerX, b.centerY - anchor.centerY)
      );

    for (const candidate of nearby) {
      const parsed = extractServingBasisFromText(candidate.normalized);
      if (parsed) return parsed;
    }
  }

  // 3. フォールバック：ノイズ以外の全ブロックから探索
  for (const b of blocks) {
    if (b.isNoise) continue;
    const parsed = extractServingBasisFromText(b.normalized);
    if (parsed) return parsed;
  }

  return null;
}

/**
 * 同一行の右側にある最も近いブロックを探します。
 */
function findRightNeighborBlocks(
  label: PreparedBlock,
  allBlocks: PreparedBlock[]
): PreparedBlock[] {
  return allBlocks
    .filter((cand) => {
      if (cand.index === label.index || cand.isNoise) return false;
      const maxH = Math.max(label.block.height, cand.block.height, 0.015);
      const yDiff = Math.abs(label.centerY - cand.centerY);
      if (yDiff > maxH * 0.9) return false;
      const minRightX = label.block.x + label.block.width * 0.4;
      return cand.block.x >= minRightX;
    })
    .sort((a, b) => {
      const distA = a.block.x - (label.block.x + label.block.width);
      const distB = b.block.x - (label.block.x + label.block.width);
      return distA - distB;
    });
}

/**
 * 内容量（例: "70g", "500ml"）を抽出します。
 */
function extractNetWeight(blocks: PreparedBlock[]): NetWeight | null {
  const labelBlocks = blocks.filter(
    (b) =>
      !b.isNoise &&
      (b.compact.includes('内容量') || b.compact.includes('正味量'))
  );

  for (const label of labelBlocks) {
    // 1. 同一ブロック内（例: "内容量 70g"）
    const inlineMatch =
      /(?:内容量|正味量)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(g|ml)/i.exec(
        label.normalized
      );
    if (inlineMatch) {
      const amount = parseFiniteNumber(inlineMatch[1], 100000);
      const unit = inlineMatch[2].toLowerCase() === 'ml' ? 'ml' : 'g';
      if (amount !== null) {
        return { rawLabel: `${amount}${unit}`, amount, unit };
      }
    }

    // 2. 右隣ブロック（2列テーブル型）
    const neighbors = findRightNeighborBlocks(label, blocks);
    for (const cand of neighbors) {
      const valueMatch = /(\d+(?:\.\d+)?)\s*(g|ml)(?![a-z])/i.exec(
        cand.normalized
      );
      if (valueMatch) {
        const amount = parseFiniteNumber(valueMatch[1], 100000);
        const unit = valueMatch[2].toLowerCase() === 'ml' ? 'ml' : 'g';
        if (amount !== null) {
          return { rawLabel: `${amount}${unit}`, amount, unit };
        }
      }
    }
  }

  return null;
}

/**
 * テキスト内から指定単位の数値（例: "155kcal", "1.8g"）を抽出します。
 */
function extractUnitValueFromText(
  text: string,
  unit: 'kcal' | 'g',
  maxValue: number
): number | null {
  const pattern =
    unit === 'kcal'
      ? /(\d+(?:\.\d+)?)\s*kcal/i
      : /(\d+(?:\.\d+)?)\s*g(?![a-z])/i;
  const match = pattern.exec(text);
  if (!match) return null;
  return parseFiniteNumber(match[1], maxValue);
}

/**
 * 同一ブロック内で「キーワード + 数値 + 単位」が並んでいる場合に値を抽出します。
 * 空白を除去した文字列に対して照合するため、均等割り付け（"脂  質 6.7g"）にも対応します。
 */
function extractInlineNutrientValue(
  compactText: string,
  spec: NutrientSpec
): number | null {
  for (const keyword of spec.keywords) {
    const kw = escapeRegExp(keyword.toLowerCase());
    const unitPattern = spec.unit === 'kcal' ? 'kcal' : 'g(?![a-z])';
    const regex = new RegExp(
      `${kw}[:：]?約?(\\d+(?:\\.\\d+)?)${unitPattern}`,
      'i'
    );
    const match = regex.exec(compactText);
    if (match) {
      const value = parseFiniteNumber(match[1], spec.maxValue);
      if (value !== null) return value;
    }
  }
  return null;
}

/**
 * ブロックが栄養素の単独ラベル（2列テーブルの左列）に該当するかを判定します。
 */
function isExactLabelBlock(compactText: string, spec: NutrientSpec): boolean {
  const stripped = compactText.replace(/[:：()（）・\-]/g, '');
  return spec.keywords.some((kw) => stripped === kw.toLowerCase());
}

function extractNutrientValue(
  blocks: PreparedBlock[],
  anchor: PreparedBlock | null,
  spec: NutrientSpec
): number | null {
  const nonNoise = blocks.filter((b) => !b.isNoise);

  // アンカー領域内のブロックを先に評価する
  const prioritized = [...nonNoise].sort((a, b) => {
    const inA = isInAnchorRegion(a, anchor) ? 0 : 1;
    const inB = isInAnchorRegion(b, anchor) ? 0 : 1;
    if (inA !== inB) return inA - inB;
    return a.block.y - b.block.y;
  });

  // 1. 同一ブロック内マッチ（結合型・文章列挙型）
  for (const item of prioritized) {
    const inlineVal = extractInlineNutrientValue(item.compact, spec);
    if (inlineVal !== null) return inlineVal;
  }

  // 2. 2列テーブル型：単独ラベルブロックの右側にある数値ブロックを座標マッチング
  for (const item of prioritized) {
    if (!isExactLabelBlock(item.compact, spec)) continue;
    const neighbors = findRightNeighborBlocks(item, nonNoise);
    for (const cand of neighbors) {
      const val = extractUnitValueFromText(
        cand.normalized,
        spec.unit,
        spec.maxValue
      );
      if (val !== null) return val;
    }
  }

  return null;
}

/**
 * OCR テキストブロック配列から栄養成分表示と内容量を抽出します。
 */
export function parseNutritionFromBlocks(
  blocks: OcrTextBlock[]
): ParsedNutrition {
  const prepared = prepareBlocks(blocks);
  const anchor = findNutritionAnchor(prepared);

  const values: Record<NutrientSpec['key'], number | null> = {
    calories: null,
    protein: null,
    fat: null,
    carbs: null,
    sugar: null,
    fiber: null,
    salt: null,
  };

  for (const spec of NUTRIENT_SPECS) {
    values[spec.key] = extractNutrientValue(prepared, anchor, spec);
  }

  const servingBasis = extractServingBasis(prepared, anchor);
  const netWeight = extractNetWeight(prepared);

  // 認識テキストを読み順（上→下、同じ行は左→右）で結合
  const sortedForRaw = [...prepared].sort((a, b) => {
    const yDiff = a.block.y - b.block.y;
    if (Math.abs(yDiff) > 0.015) return yDiff;
    return a.block.x - b.block.x;
  });
  const rawText = sortedForRaw.map((b) => b.block.text).join('\n');

  return {
    calories: values.calories,
    protein: values.protein,
    fat: values.fat,
    carbs: values.carbs,
    sugar: values.sugar,
    fiber: values.fiber,
    salt: values.salt,
    servingBasis,
    netWeight,
    rawText,
  };
}

/**
 * 基準量と内容量の単位が一致し、1袋（内容量全体）への換算倍率が算出できる場合にその倍率を返します。
 * 倍率がほぼ 1.0 倍（同じ量）のときは切り替え不要のため null を返します。
 */
export function computeWholePackageScale(
  parsed: ParsedNutrition
): number | null {
  const basis = parsed.servingBasis;
  const weight = parsed.netWeight;
  if (!basis || !weight) return null;
  if (basis.amount === null || basis.amount <= 0 || !basis.unit) return null;
  if (weight.amount <= 0 || basis.unit !== weight.unit) return null;

  const scale = weight.amount / basis.amount;
  if (!Number.isFinite(scale) || scale <= 0) return null;
  if (Math.abs(scale - 1) < 0.01) return null;
  return scale;
}

/**
 * デモ・動作確認用のサンプル OCR ブロック
 * （『穀物いろいろ フルーツグラノーラ』裏面の配置・値を再現）
 */
export const SAMPLE_GRANOLA_OCR_BLOCKS: OcrTextBlock[] = [
  { text: '名称', confidence: 0.99, x: 0.01, y: 0.25, width: 0.07, height: 0.022 },
  { text: '焼菓子(栄養機能食品)', confidence: 0.98, x: 0.09, y: 0.25, width: 0.25, height: 0.022 },
  { text: '内容量', confidence: 0.99, x: 0.02, y: 0.405, width: 0.065, height: 0.022 },
  { text: '70g', confidence: 0.99, x: 0.09, y: 0.405, width: 0.06, height: 0.022 },
  { text: '栄養成分表示 35g 当たり', confidence: 0.99, x: 0.63, y: 0.24, width: 0.28, height: 0.024 },
  { text: 'エネルギー', confidence: 0.99, x: 0.61, y: 0.265, width: 0.13, height: 0.02 },
  { text: '155kcal', confidence: 0.99, x: 0.82, y: 0.265, width: 0.1, height: 0.02 },
  { text: 'たんぱく質', confidence: 0.99, x: 0.61, y: 0.285, width: 0.13, height: 0.02 },
  { text: '1.8g', confidence: 0.99, x: 0.85, y: 0.285, width: 0.06, height: 0.02 },
  { text: '脂　　質', confidence: 0.97, x: 0.61, y: 0.305, width: 0.13, height: 0.02 },
  { text: '6.7g', confidence: 0.99, x: 0.85, y: 0.305, width: 0.06, height: 0.02 },
  { text: '炭水化物', confidence: 0.99, x: 0.61, y: 0.325, width: 0.13, height: 0.02 },
  { text: '23.2g', confidence: 0.99, x: 0.84, y: 0.325, width: 0.07, height: 0.02 },
  { text: '糖　　質', confidence: 0.98, x: 0.64, y: 0.345, width: 0.1, height: 0.02 },
  { text: '20.7g', confidence: 0.99, x: 0.84, y: 0.345, width: 0.07, height: 0.02 },
  { text: '食物繊維', confidence: 0.99, x: 0.64, y: 0.365, width: 0.1, height: 0.02 },
  { text: '2.5g', confidence: 0.99, x: 0.85, y: 0.365, width: 0.06, height: 0.02 },
  { text: '食塩相当量', confidence: 0.99, x: 0.61, y: 0.385, width: 0.13, height: 0.02 },
  { text: '0.11g', confidence: 0.98, x: 0.84, y: 0.385, width: 0.07, height: 0.02 },
  {
    text: '栄養素等表示基準値(2015)(18歳以上、基準熱量2,200kcal)に占める割合',
    confidence: 0.96,
    x: 0.59,
    y: 0.66,
    width: 0.36,
    height: 0.04,
  },
];
