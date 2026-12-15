import { requireOptionalNativeModule } from 'expo-modules-core';

/**
 * Apple Vision で認識されたテキスト1ブロックの座標・信頼度情報。
 * 座標系は画像左上を原点 (0, 0) とする 0.0〜1.0 の正規化座標です。
 */
export type OcrTextBlock = {
  text: string;
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

type NutritionOcrNativeModule = {
  recognizeText(uri: string): Promise<OcrTextBlock[]>;
};

const nativeModule =
  requireOptionalNativeModule<NutritionOcrNativeModule>('NutritionOcr');

/**
 * iOS の Apple Vision ローカル OCR ネイティブモジュールが利用可能かどうかを返します。
 */
export function isNutritionOcrAvailable(): boolean {
  return nativeModule != null;
}

/**
 * ローカル画像ファイルから日本語・英語のテキストと位置座標を抽出します。
 * ネイティブモジュールが存在しない環境（Web / Android / Expo Go 等）では null を返します。
 */
export async function recognizeTextFromImage(
  uri: string
): Promise<OcrTextBlock[] | null> {
  if (!nativeModule) return null;
  return await nativeModule.recognizeText(uri);
}
