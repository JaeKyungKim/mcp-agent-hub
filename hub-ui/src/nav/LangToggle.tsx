// 화면 언어 토글(다국어 1단계 · D3) — 위 막대 오른쪽(찾기 앞) · 폰에서도 보인다. 누르면 다음 언어로 바꾸고 이 브라우저에 기억한다.
// 단추 글 = 바꿀 언어의 이름을 그 언어로(English · 한국어 — 자기 언어를 찾을 수 있게) · 읽기 이름 = 지금 언어로("화면 언어 — English").
// 고를 언어가 하나뿐이면(영어 사전이 없는 판) 그리지 않는다. 꼴 = 위 막대의 윤곽 단추(26px · 11-14 기획 · frame/frameStyle.ts).
import { availableLangs, setLang, t } from '../i18n';
import { LANG_NAMES, LANG_SHORT } from '../i18n/langs';
import { useLang } from '../i18n/useLang';
import { OUTLINE_CONTROL } from '../frame/frameStyle';

export function LangToggle() {
  const cur = useLang();
  const langs = availableLangs();
  if (langs.length < 2) return null;
  const next = langs[(langs.indexOf(cur) + 1) % langs.length];
  const label = t().nav.langSwitch(LANG_NAMES[next]);
  return (
    <button
      type="button"
      onClick={() => void setLang(next)}
      title={label}
      aria-label={label}
      className={`${OUTLINE_CONTROL} px-2 md:px-3 rounded-sm`}
    >
      <span lang={next} className="hidden md:inline">
        {LANG_NAMES[next]}
      </span>
      <span lang={next} className="md:hidden">
        {LANG_SHORT[next]}
      </span>
    </button>
  );
}
