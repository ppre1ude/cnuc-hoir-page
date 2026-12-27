import { useEffect, useState } from "react";
import { choirChannels } from "../onboarding/choirProfile";
import { getCurrentRecruitment } from "./recruit";

export type ApplyLink = { href: string; external: boolean };

// 공개 화면의 지원 버튼이 갈 곳입니다. 포털에 게시된 모집이 있으면 지원 페이지, 없으면 지금까지 쓰던 구글 폼입니다.
// 확인하기 전과 확인하지 못했을 때는 구글 폼으로 둡니다. 포털에 모집을 만들기 전에는 아무것도 달라지지 않습니다.
export function useApplyLink(): ApplyLink {
  const [internal, setInternal] = useState(false);
  useEffect(() => {
    let alive = true;
    getCurrentRecruitment().then((recruitment) => { if (alive) setInternal(recruitment !== null); }).catch(() => {
      // 확인하지 못하면 구글 폼 그대로 둡니다.
    });
    return () => { alive = false; };
  }, []);
  return internal ? { href: "/apply", external: false } : { href: choirChannels.application, external: true };
}
