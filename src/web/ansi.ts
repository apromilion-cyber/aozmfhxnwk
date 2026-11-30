/** 색 모드 출력(`display.ts`의 ANSI) → HTML. 여는 코드는 span, 닫는 코드(22·39)는 닫기 */
export function ansiToHtml(text: string): string {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // eslint-disable-next-line no-control-regex
  return escaped.replace(/\x1b\[(\d+)m/g, (_m, code: string) =>
    code === '22' || code === '39' ? '</span>' : `<span class="a${code}">`,
  );
}
