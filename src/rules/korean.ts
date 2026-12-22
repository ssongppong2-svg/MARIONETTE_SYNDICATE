/** 받침에 맞는 조사를 붙인다. */
function finalConsonant(word: string): number {
  const code = word.charCodeAt(word.length - 1);
  return code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 : 0;
}
const pick = (withFinal: string, without: string) => (word: string) => word + (finalConsonant(word) ? withFinal : without);

/** 이/가 */
export const subject = pick('이', '가');
/** 을/를 */
export const object = pick('을', '를');
/** 은/는 */
export const topic = pick('은', '는');
/** 과/와 */
export const and = pick('과', '와');
/** 으로/로: ㄹ 받침은 '로' */
export const toward = (word: string) => {
  const f = finalConsonant(word);
  return word + (f && f !== 8 ? '으로' : '로');
};
