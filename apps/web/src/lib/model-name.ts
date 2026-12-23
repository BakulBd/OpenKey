/** What a wireless entry adds to the model name: "AK820 MAX BT5.0", "AK820 MAX 2.4G", "AULA-F99 5.0". */
const LINK_WORDS =
  /[\s_-]*(?:\b(?:bluetooth|wireless|receiver|dongle|BLE|BT[\s_-]?(?:\d(?:\.\d)?)?|2\.4\s?G(?:Hz)?)\b|(?<=[\s_-])[345]\.\d(?![\d.]))/gi;

/** The model name without its link, for looking the keyboard up: "AK820 MAX". */
export function modelName(productName: string): string {
  return productName.replace(LINK_WORDS, ' ').replace(/\s+/g, ' ').trim();
}
