/**
 * 한국어 조사 자동 선택.
 * 템플릿에 "을(를)", "이(가)", "은(는)", "와(과)", "(으)로" 형태로 적어 두면
 * 앞 글자의 받침 유무에 따라 알맞은 조사로 바꾼다.
 */

/** 숫자를 읽었을 때 받침이 있는지: 0(영) 1(일) 3(삼) 6(육) 7(칠) 8(팔) */
const DIGIT_BATCHIM: Record<string, boolean> = {
  '0': true,
  '1': true,
  '2': false,
  '3': true,
  '4': false,
  '5': false,
  '6': true,
  '7': true,
  '8': true,
  '9': false,
};
const RIEUL = 8; // 종성 ㄹ 인덱스

/** 받침 인덱스 (0 = 받침 없음). 판별 불가하면 null */
function finalConsonant(ch: string): number | null {
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28;
  if (ch in DIGIT_BATCHIM) return DIGIT_BATCHIM[ch] ? 1 : 0;
  return null;
}

const PAIRS: Record<string, [withBatchim: string, without: string]> = {
  '을(를)': ['을', '를'],
  '이(가)': ['이', '가'],
  '은(는)': ['은', '는'],
  '과(와)': ['과', '와'],
  '와(과)': ['과', '와'],
  '아(야)': ['아', '야'],
  '이(여)': ['이여', '여'],
};

const PATTERN =
  /([^\s(])(을\(를\)|이\(가\)|은\(는\)|과\(와\)|와\(과\)|아\(야\)|이\(여\)|\(으\)로)/g;

export function applyJosa(text: string): string {
  return text.replace(PATTERN, (match, prev: string, josa: string) => {
    const fc = finalConsonant(prev);
    if (fc === null) return match;
    if (josa === '(으)로') return prev + (fc === 0 || fc === RIEUL ? '로' : '으로');
    const pair = PAIRS[josa];
    if (!pair) return match;
    return prev + (fc > 0 ? pair[0] : pair[1]);
  });
}
