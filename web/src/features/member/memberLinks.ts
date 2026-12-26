import { choirChannels } from "../onboarding/choirProfile";

// internal은 포털 안의 화면입니다. 같은 탭에서 엽니다.
type MemberLink = { label: string; href: string; note?: string; internal?: boolean };

// 로그인한 단원에게만 보여 주는 외부 자료 링크입니다. 시트와 드라이브 주소는 저장소에 두지 않고 Vercel 환경 변수로 넣습니다.
// 값은 빌드 때 화면 코드에 실리므로 실제 공개 범위는 각 서비스의 공유 설정이 정합니다. 값이 비면 그 링크는 숨깁니다.
// 회비와 비품은 지금 활동하는 단원의 일이라 active일 때만 넣습니다. 서버도 같은 기준으로 막습니다.
export function memberLinkGroups(active: boolean): { title: string; links: MemberLink[] }[] {
  const practice: MemberLink[] = [
    { label: "연습 일정 시트", href: process.env.NEXT_PUBLIC_PRACTICE_SHEET_URL ?? "",
      note: "연습 일정은 이 시트가 기준입니다. 참석 여부는 홈 달력에서 일정을 눌러 알려 주세요." },
    { label: "악보와 자료 드라이브", href: process.env.NEXT_PUBLIC_MATERIALS_DRIVE_URL ?? "" },
  ].filter((link) => link.href);
  // 공개 갤러리에는 줄인 사진만 걸고, 원본은 단원만 이 링크로 받습니다.
  const records: MemberLink[] = [
    { label: "제2회 정기연주회 사진 원본", href: process.env.NEXT_PUBLIC_CONCERT_PHOTOS_DRIVE_URL ?? "",
      note: "공연 날 찍은 사진과 영상 원본을 내려받을 수 있습니다." },
  ].filter((link) => link.href);
  return [
    { title: "연습 자료", links: practice },
    { title: "연주회 기록", links: records },
    { title: "회비와 비품", links: active ? [
      { label: "회비 사용 내역", href: "/ledger", note: "총무가 적는 수입과 지출, 지금 잔액을 봅니다.", internal: true },
      { label: "비품 대여", href: "/supplies", note: "동아리방 비품을 빌리고 반납합니다.", internal: true },
    ] : [] },
    { title: "공식 채널", links: [
      { label: "인스타그램", href: choirChannels.instagram },
      { label: "유튜브", href: choirChannels.youtube },
    ] },
  ].filter((group) => group.links.length > 0);
}
