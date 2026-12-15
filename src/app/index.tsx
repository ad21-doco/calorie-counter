import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  isNutritionOcrAvailable,
  recognizeTextFromImage,
} from '../../modules/nutrition-ocr';
import {
  computeWholePackageScale,
  parseNutritionFromBlocks,
  SAMPLE_GRANOLA_OCR_BLOCKS,
  type ParsedNutrition,
} from '../utils/nutrition-parser';

type DisplayMode = 'serving' | 'whole';

function formatNutrient(value: number | null, digits = 1): string {
  if (value === null) return '--';
  const rounded = Number(value.toFixed(digits));
  return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`;
}

function formatScale(scale: number): string {
  const rounded = Number(scale.toFixed(2));
  return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`;
}

export default function HomeScreen() {
  const ocrAvailable = isNutritionOcrAvailable();

  const [imageUri, setImageUri] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedNutrition | null>(null);
  const [blockCount, setBlockCount] = useState<number>(0);
  const [displayMode, setDisplayMode] = useState<DisplayMode>('serving');
  const [showRawText, setShowRawText] = useState(false);
  const [isSampleResult, setIsSampleResult] = useState(false);

  const wholeScale = useMemo(
    () => (parsed ? computeWholePackageScale(parsed) : null),
    [parsed]
  );

  const activeScale =
    displayMode === 'whole' && wholeScale !== null ? wholeScale : 1;

  const scaled = useMemo(() => {
    if (!parsed) return null;
    const mul = (v: number | null) => (v === null ? null : v * activeScale);
    return {
      calories: mul(parsed.calories),
      protein: mul(parsed.protein),
      fat: mul(parsed.fat),
      carbs: mul(parsed.carbs),
      sugar: mul(parsed.sugar),
      fiber: mul(parsed.fiber),
      salt: mul(parsed.salt),
    };
  }, [parsed, activeScale]);

  const pfcRatio = useMemo(() => {
    if (!scaled) return null;
    const pCal = (scaled.protein ?? 0) * 4;
    const fCal = (scaled.fat ?? 0) * 9;
    const cCal = (scaled.carbs ?? 0) * 4;
    const total = pCal + fCal + cCal;
    if (total <= 0) return null;
    return {
      proteinPct: Math.round((pCal / total) * 100),
      fatPct: Math.round((fCal / total) * 100),
      carbsPct: Math.round((cCal / total) * 100),
      pWeight: pCal / total,
      fWeight: fCal / total,
      cWeight: cCal / total,
    };
  }, [scaled]);

  const hasAnyNutrition = useMemo(() => {
    if (!parsed) return false;
    return (
      parsed.calories !== null ||
      parsed.protein !== null ||
      parsed.fat !== null ||
      parsed.carbs !== null
    );
  }, [parsed]);

  const runOcrOnImage = async (uri: string) => {
    setImageUri(uri);
    setErrorMsg(null);
    setIsSampleResult(false);
    setDisplayMode('serving');
    setShowRawText(false);

    if (!ocrAvailable) {
      setParsed(null);
      setBlockCount(0);
      setErrorMsg(
        'この実行環境では iOS ローカル OCR モジュールを利用できません。iOS 開発ビルドまたは実機ビルドでお試しください。'
      );
      return;
    }

    setIsAnalyzing(true);
    try {
      const blocks = await recognizeTextFromImage(uri);
      if (!blocks) {
        setErrorMsg('ローカル OCR モジュールを呼び出せませんでした。');
        setParsed(null);
        setBlockCount(0);
        return;
      }
      setBlockCount(blocks.length);
      setParsed(parseNutritionFromBlocks(blocks));
    } catch (e) {
      setParsed(null);
      setBlockCount(0);
      setErrorMsg(
        e instanceof Error
          ? `文字認識に失敗しました: ${e.message}`
          : '文字認識に失敗しました'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleTakePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'カメラの権限が必要です',
        '設定アプリからカメラへのアクセスを許可してください。'
      );
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 1,
      exif: true,
    });
    if (result.canceled || !result.assets[0]?.uri) return;
    await runOcrOnImage(result.assets[0].uri);
  };

  const handlePickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        '写真ライブラリの権限が必要です',
        '設定アプリから写真へのアクセスを許可してください。'
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
      exif: true,
    });
    if (result.canceled || !result.assets[0]?.uri) return;
    await runOcrOnImage(result.assets[0].uri);
  };

  const handleRunSample = () => {
    setImageUri(null);
    setErrorMsg(null);
    setIsSampleResult(true);
    setDisplayMode('serving');
    setShowRawText(false);
    setBlockCount(SAMPLE_GRANOLA_OCR_BLOCKS.length);
    setParsed(parseNutritionFromBlocks(SAMPLE_GRANOLA_OCR_BLOCKS));
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ヘッダー */}
        <View style={styles.header}>
          <Text style={styles.title}>カロリーカウンター</Text>
          <Text style={styles.subtitle}>
            栄養成分表示をローカル OCR で読み取り
          </Text>
        </View>

        {/* ネイティブ OCR 非対応時の案内バナー */}
        {!ocrAvailable && (
          <View style={styles.noticeBox}>
            <Text style={styles.noticeTitle}>
              ローカル OCR は iOS 開発ビルド / 実機ビルドで動作します
            </Text>
            <Text style={styles.noticeBody}>
              Expo Go や Web では Apple Vision ネイティブモジュールが動作しません。下のボタンからサンプルデータで読み取り結果を確認できます。
            </Text>
            <Pressable style={styles.sampleBtn} onPress={handleRunSample}>
              <Text style={styles.sampleBtnText}>
                サンプルデータで読み取りを試す
              </Text>
            </Pressable>
          </View>
        )}

        {/* 撮影・画像選択アクション */}
        <View style={styles.actionRow}>
          <Pressable
            style={[
              styles.primaryBtn,
              isAnalyzing && styles.btnDisabled,
            ]}
            disabled={isAnalyzing}
            onPress={handleTakePhoto}
          >
            <Text style={styles.primaryBtnText}>カメラで撮影</Text>
          </Pressable>
          <Pressable
            style={[
              styles.secondaryBtn,
              isAnalyzing && styles.btnDisabled,
            ]}
            disabled={isAnalyzing}
            onPress={handlePickImage}
          >
            <Text style={styles.secondaryBtnText}>写真から選択</Text>
          </Pressable>
        </View>

        {/* 選択・撮影した画像のプレビュー */}
        {imageUri && (
          <View style={styles.previewCard}>
            <Image
              source={{ uri: imageUri }}
              style={styles.previewImage}
              contentFit="contain"
            />
          </View>
        )}

        {/* 解析中表示 */}
        {isAnalyzing && (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color="#2563EB" />
            <Text style={styles.loadingText}>栄養成分を読み取り中...</Text>
          </View>
        )}

        {/* エラー表示 */}
        {errorMsg && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        )}

        {/* 読み取り結果カード */}
        {!isAnalyzing && parsed && scaled && (
          <View style={styles.resultCard}>
            <View style={styles.resultHeader}>
              <Text style={styles.sectionTitle}>
                読み取り結果{isSampleResult ? '（サンプル）' : ''}
              </Text>
              <View style={styles.badgeRow}>
                {parsed.servingBasis && (
                  <View style={styles.infoBadge}>
                    <Text style={styles.infoBadgeText}>
                      {parsed.servingBasis.rawLabel}
                    </Text>
                  </View>
                )}
                {parsed.netWeight && (
                  <View style={styles.infoBadgeSecondary}>
                    <Text style={styles.infoBadgeSecondaryText}>
                      内容量 {parsed.netWeight.rawLabel}
                    </Text>
                  </View>
                )}
              </View>
            </View>

            {/* 表示基準 / 内容量全体の切り替えトグル */}
            {wholeScale !== null && parsed.servingBasis && parsed.netWeight && (
              <View style={styles.segmentRow}>
                <Pressable
                  style={[
                    styles.segmentBtn,
                    displayMode === 'serving' && styles.segmentBtnActive,
                  ]}
                  onPress={() => setDisplayMode('serving')}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      displayMode === 'serving' && styles.segmentTextActive,
                    ]}
                  >
                    表示基準（{parsed.servingBasis.amount}
                    {parsed.servingBasis.unit}）
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.segmentBtn,
                    displayMode === 'whole' && styles.segmentBtnActive,
                  ]}
                  onPress={() => setDisplayMode('whole')}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      displayMode === 'whole' && styles.segmentTextActive,
                    ]}
                  >
                    内容量全体（{parsed.netWeight.rawLabel}・×
                    {formatScale(wholeScale)}）
                  </Text>
                </Pressable>
              </View>
            )}

            {hasAnyNutrition ? (
              <>
                {/* カロリー強調カード */}
                <View style={styles.calorieBox}>
                  <Text style={styles.calorieLabel}>エネルギー</Text>
                  <View style={styles.calorieValueRow}>
                    <Text style={styles.calorieValue}>
                      {formatNutrient(scaled.calories, 0)}
                    </Text>
                    <Text style={styles.calorieUnit}>kcal</Text>
                  </View>
                </View>

                {/* PFC 3カラム */}
                <View style={styles.pfcRow}>
                  <View style={[styles.pfcCard, styles.pfcProtein]}>
                    <Text style={styles.pfcTag}>P</Text>
                    <Text style={styles.pfcName}>たんぱく質</Text>
                    <Text style={styles.pfcValue}>
                      {formatNutrient(scaled.protein, 1)}
                      <Text style={styles.pfcUnit}> g</Text>
                    </Text>
                  </View>
                  <View style={[styles.pfcCard, styles.pfcFat]}>
                    <Text style={styles.pfcTag}>F</Text>
                    <Text style={styles.pfcName}>脂質</Text>
                    <Text style={styles.pfcValue}>
                      {formatNutrient(scaled.fat, 1)}
                      <Text style={styles.pfcUnit}> g</Text>
                    </Text>
                  </View>
                  <View style={[styles.pfcCard, styles.pfcCarbs]}>
                    <Text style={styles.pfcTag}>C</Text>
                    <Text style={styles.pfcName}>炭水化物</Text>
                    <Text style={styles.pfcValue}>
                      {formatNutrient(scaled.carbs, 1)}
                      <Text style={styles.pfcUnit}> g</Text>
                    </Text>
                  </View>
                </View>

                {/* PFC カロリー比率バー */}
                {pfcRatio && (
                  <View style={styles.ratioSection}>
                    <Text style={styles.ratioTitle}>PFC カロリー比率</Text>
                    <View style={styles.ratioBar}>
                      {pfcRatio.pWeight > 0 && (
                        <View
                          style={[
                            styles.ratioSegment,
                            {
                              flex: pfcRatio.pWeight,
                              backgroundColor: '#0284C7',
                            },
                          ]}
                        />
                      )}
                      {pfcRatio.fWeight > 0 && (
                        <View
                          style={[
                            styles.ratioSegment,
                            {
                              flex: pfcRatio.fWeight,
                              backgroundColor: '#D97706',
                            },
                          ]}
                        />
                      )}
                      {pfcRatio.cWeight > 0 && (
                        <View
                          style={[
                            styles.ratioSegment,
                            {
                              flex: pfcRatio.cWeight,
                              backgroundColor: '#059669',
                            },
                          ]}
                        />
                      )}
                    </View>
                    <View style={styles.ratioLegendRow}>
                      <Text style={styles.ratioLegendText}>
                        P {pfcRatio.proteinPct}%
                      </Text>
                      <Text style={styles.ratioLegendText}>
                        F {pfcRatio.fatPct}%
                      </Text>
                      <Text style={styles.ratioLegendText}>
                        C {pfcRatio.carbsPct}%
                      </Text>
                    </View>
                  </View>
                )}

                {/* 補足栄養素（糖質・食物繊維・食塩相当量） */}
                {(scaled.sugar !== null ||
                  scaled.fiber !== null ||
                  scaled.salt !== null) && (
                  <View style={styles.subGrid}>
                    {scaled.sugar !== null && (
                      <View style={styles.subItem}>
                        <Text style={styles.subLabel}>糖質</Text>
                        <Text style={styles.subValue}>
                          {formatNutrient(scaled.sugar, 1)} g
                        </Text>
                      </View>
                    )}
                    {scaled.fiber !== null && (
                      <View style={styles.subItem}>
                        <Text style={styles.subLabel}>食物繊維</Text>
                        <Text style={styles.subValue}>
                          {formatNutrient(scaled.fiber, 1)} g
                        </Text>
                      </View>
                    )}
                    {scaled.salt !== null && (
                      <View style={styles.subItem}>
                        <Text style={styles.subLabel}>食塩相当量</Text>
                        <Text style={styles.subValue}>
                          {formatNutrient(scaled.salt, 2)} g
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </>
            ) : (
              <View style={styles.emptyResultBox}>
                <Text style={styles.emptyResultTitle}>
                  栄養成分を検出できませんでした
                </Text>
                <Text style={styles.emptyResultBody}>
                  ・15cm ほど離してピントを合わせて撮影してください{'\n'}
                  ・栄養成分表示の表全体が正面から写るようにしてください{'\n'}
                  ・袋の反射やしわを避けると精度が上がります
                </Text>
              </View>
            )}
          </View>
        )}

        {/* 初期状態のガイド */}
        {!isAnalyzing && !parsed && !errorMsg && (
          <View style={styles.guideCard}>
            <Text style={styles.guideTitle}>使い方</Text>
            <Text style={styles.guideText}>
              1. 食品パッケージ裏面の「栄養成分表示」を撮影、または写真から選びます。{'\n'}
              2. 端末内（オフライン）で文字を認識し、カロリーと PFC を自動で取り出します。{'\n'}
              3. 「内容量」も一緒に写すと、1袋あたりの換算値も切り替えられます。
            </Text>
            {ocrAvailable && (
              <Pressable
                style={styles.inlineSampleLink}
                onPress={handleRunSample}
              >
                <Text style={styles.inlineSampleLinkText}>
                  サンプルデータで表示例を見る
                </Text>
              </Pressable>
            )}
          </View>
        )}

        {/* 認識テキスト確認（折りたたみ） */}
        {!isAnalyzing && parsed && (
          <View style={styles.rawCard}>
            <Pressable
              style={styles.rawHeader}
              onPress={() => setShowRawText((v) => !v)}
            >
              <Text style={styles.rawHeaderText}>
                認識テキストを確認（{blockCount} ブロック）
              </Text>
              <Text style={styles.rawChevron}>{showRawText ? '▲' : '▼'}</Text>
            </Pressable>
            {showRawText && (
              <Text style={styles.rawText} selectable>
                {parsed.rawText || '（テキストが検出されませんでした）'}
              </Text>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  header: {
    gap: 4,
    paddingTop: 4,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 14,
    color: '#475569',
  },
  noticeBox: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 8,
  },
  noticeTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#92400E',
  },
  noticeBody: {
    fontSize: 13,
    lineHeight: 19,
    color: '#78350F',
  },
  sampleBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#D97706',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  sampleBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: '#2563EB',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
    borderWidth: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: '#1E293B',
    fontSize: 15,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.5,
  },
  previewCard: {
    backgroundColor: '#0F172A',
    borderRadius: 12,
    overflow: 'hidden',
    height: 220,
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  loadingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  loadingText: {
    fontSize: 14,
    color: '#334155',
    fontWeight: '600',
  },
  errorBox: {
    backgroundColor: '#FEE2E2',
    borderColor: '#EF4444',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    color: '#991B1B',
    fontSize: 13,
    lineHeight: 19,
  },
  resultCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    gap: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  resultHeader: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  infoBadge: {
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  infoBadgeText: {
    color: '#1D4ED8',
    fontSize: 12,
    fontWeight: '700',
  },
  infoBadgeSecondary: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  infoBadgeSecondaryText: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '600',
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  segmentTextActive: {
    color: '#0F172A',
    fontWeight: '700',
  },
  calorieBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    paddingVertical: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 4,
  },
  calorieLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E40AF',
  },
  calorieValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  calorieValue: {
    fontSize: 40,
    fontWeight: '800',
    color: '#0F172A',
  },
  calorieUnit: {
    fontSize: 16,
    fontWeight: '700',
    color: '#334155',
  },
  pfcRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pfcCard: {
    flex: 1,
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
  },
  pfcProtein: {
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
  },
  pfcFat: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  pfcCarbs: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  pfcTag: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
  },
  pfcName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  pfcValue: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
  },
  pfcUnit: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  ratioSection: {
    gap: 6,
  },
  ratioTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  ratioBar: {
    flexDirection: 'row',
    height: 10,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: '#E2E8F0',
  },
  ratioSegment: {
    height: '100%',
  },
  ratioLegendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  ratioLegendText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  subGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 12,
  },
  subItem: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    minWidth: '30%',
    flexGrow: 1,
    gap: 2,
  },
  subLabel: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  subValue: {
    fontSize: 14,
    color: '#0F172A',
    fontWeight: '700',
  },
  emptyResultBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 14,
    gap: 6,
  },
  emptyResultTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
  },
  emptyResultBody: {
    fontSize: 13,
    lineHeight: 20,
    color: '#475569',
  },
  guideCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  guideTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  guideText: {
    fontSize: 13,
    lineHeight: 21,
    color: '#475569',
  },
  inlineSampleLink: {
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  inlineSampleLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2563EB',
  },
  rawCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  rawHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rawHeaderText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  rawChevron: {
    fontSize: 12,
    color: '#64748B',
  },
  rawText: {
    fontSize: 12,
    lineHeight: 18,
    color: '#334155',
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 8,
  },
});
