# 공개 메인 컨셉과 배치 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 공개 메인의 꼬리표를 조율 컨셉에 맞추고, 01~04를 그림 칸과 글 칸의 한 묶음으로 바꾸며, 04에서 모래가 사진 밖으로 보이는 문제를 고친다.

**Architecture:** 배치는 CSS 한 곳(`SandLanding.module.css`)에서 정하고 엔진(`sand/stage.ts`)은 장면마다 `data-sand="figure"` 칸의 offset 상자를 읽어 그 안에 그린다. 05의 연도 점이 이미 쓰는 방식이다.

**Tech Stack:** Next.js 16, React 19, CSS Modules, Vitest와 jsdom.

**Spec:** `docs/superpowers/specs/2026-12-07-landing-concept-design.md`

## Global Constraints

- 작업 폴더는 `web/`. 파일은 작업 폴더에서 CRLF다. 여러 줄 치환은 한 줄씩 하거나 정규화 뒤에 한다.
- 화면 문구에 대시와 가운뎃점, 수치를 쓰지 않는다.
- 제목 넷과 01, 03, 04 본문은 바꾸지 않는다. 02 본문은 사용자가 사실을 확인하기 전까지 그대로 둔다.
- 새 색상값을 직접 쓰지 않는다. 간격은 `tokens.css`의 `--space-*`를 쓴다.
- 커밋 메시지는 `fix(web): ...`, `feat(web): ...`, `docs: ...` 꼴로 짧게. Claude 표기 없음. 푸시하지 않는다.
- CSS는 vitest, tsc, lint가 보지 않는다. `npm run build`와 화면 캡처로 확인한다.

## Review Focus

- 휴대폰에서 04 사진 가장자리를 누른 뒤: 모래가 사진 밖으로 보이지 않아야 한다. (Task 1, 화면 확인)
- 높이가 낮은 휴대폰(360×640): 그림 칸이 줄어들고 글이 머리글이나 화면 밖으로 나가지 않아야 한다. (Task 3, 화면 확인)
- 폭은 넓고 높이가 낮은 창(1920×620): 그림 칸이 묶음 높이를 넘지 않아야 한다. (Task 3, 화면 확인)
- 자바스크립트가 없거나 세로로 쌓이는 화면: 그림 칸은 숨고 글은 한 열로 읽혀야 한다. (Task 3, `SandLanding.test.tsx`의 CSS 규칙 검사)
- 모션 줄이기: 01~04 글이 제자리에서 바뀌어야 한다. (Task 3, 화면 확인)

---

### Task 1: 누른 자리에 모래가 밀려난 채 남는 문제

**Files:**
- Modify: `web/src/features/onboarding/sand/stage.ts` (마우스 추적과 `draw`)

- [ ] **Step 1:** `stage`의 `mousemove`, `mouseleave` 듣기를 `pointermove`, `pointerleave`로 바꾸고, `pointermove`에서는 `(event as PointerEvent).pointerType !== "mouse"`이면 돌아간다.
- [ ] **Step 2:** `draw`에서 `const covered = scene === 4 && photoShown();`를 구하고, `covered`이면 마우스 밀어내기와 충격파 힘을 더하지 않는다. 충격파 반지름은 계속 키워 사라지게 둔다.
- [ ] **Step 3:** `npx vitest run src/features/onboarding` 통과 확인.
- [ ] **Step 4:** 커밋 `fix(web): 누른 자리에 모래가 밀려 남는 문제 수정`

### Task 2: 꼬리표와 디자인 시스템 문서

**Files:**
- Modify: `web/src/features/onboarding/SandLanding.tsx` (`VALUES`의 `eyebrow`와 그 위 주석)
- Modify: `web/src/features/onboarding/SandLanding.test.tsx:47`
- Modify: `docs/design-system.md`

- [ ] **Step 1:** 테스트의 꼬리표 기대값을 `["01소리", "02음색", "03조율", "04울림", "05기록"]`로 바꾸고 실패를 확인한다.
- [ ] **Step 2:** `VALUES`의 `eyebrow`를 순서대로 `소리`, `음색`, `조율`, `울림`으로 바꾼다. 주석은 "꼬리표는 조율이 일어나는 순서를 소리에 관한 한 단어로, 제목은 사람이 변하는 순서, 본문은 들어오면 이렇게 된다는 어필"로 고친다.
- [ ] **Step 3:** `docs/design-system.md` 맨 위 "기준과 확인 범위" 앞에 `## 이 사이트는` 절을 넣는다. 내용은 설계 문서의 "컨셉" 세 줄과 "글자 층의 역할" 표, 본문 규칙 넷이다. "승인된 공개 메인 구성"의 꼬리표 이름과 "꼬리표는 음악이 쌓이는 순서" 줄, "기준과 확인 범위"의 "2026-10-23 사용자가 승인한 문구만" 줄을 2026-12-07 승인 내용으로 고친다.
- [ ] **Step 4:** 테스트 통과 확인 뒤 커밋 `feat(web): 공개 메인 꼬리표를 조율 컨셉으로 변경`

### Task 3: 그림 칸과 글 칸 한 묶음

**Files:**
- Modify: `web/src/features/onboarding/SandLanding.tsx` (01~04 마크업, `.photoAnchor` 요소 제거)
- Modify: `web/src/features/onboarding/SandLanding.module.css`
- Modify: `web/src/features/onboarding/sand/stage.ts`, `sand/layout.ts`, `sand/layout.test.ts`
- Modify: `docs/design-system.md` ("승인된 공개 메인 구성"의 배치 설명)

**Interfaces:**
- 마크업: `<section class="scene pair" data-scene="N">` 안에 `<div class="figure" data-sand="figure" aria-hidden="true" />`와 `<div class="copy">`(꼬리표, 제목, 본문). 그림 칸이 문서에서 먼저 온다.
- 엔진: `figureBox(scene: number): Box`. `[data-scene="N"] [data-sand="figure"]`의 `offsetIn`과 `offsetWidth`, `offsetHeight`. 04의 사진 자리도 이것을 쓴다.
- `layout.ts`: `staffGap(columnWidth: number, mobile: boolean): number`(계수는 지금과 같이 모바일 .055, PC .048). `graphicColumn`은 지운다. `band`는 05의 길이 쓰므로 남긴다.

- [ ] **Step 1:** `layout.test.ts`에서 `graphicColumn` 기대를 지우고 `staffGap(540, false)`는 약 26, `staffGap(336, true)`는 약 18, 폭에 비례함을 확인하는 테스트로 바꾼다. 실패 확인.
- [ ] **Step 2:** `layout.ts`를 위 인터페이스대로 고친다.
- [ ] **Step 3:** `SandLanding.tsx` 마크업을 위 인터페이스대로 고친다.
- [ ] **Step 4:** CSS.
  - 모바일 `.pair`: `left: 6%; right: 6%; top: 64px; bottom: 64px;` 세로 flex, 가운데 정렬, `gap: var(--space-8)`. `.figure`: `flex: 0 1 auto; min-height: 0; width: 100%; aspect-ratio: 4 / 3`. `.copy`: `flex: none`, 세로 flex, `gap: var(--space-3)`. 네 장면의 그림 칸 자리가 같도록 `.pair .title { min-height: 2.5em }`, `.pair .body { min-height: 4.95em }`.
  - PC(`min-width: 761px`) `.pair`: `left: var(--band-left); right: auto; width: var(--band); top: 76px; bottom: 76px; flex-direction: row-reverse; align-items: center; justify-content: space-between`. `.copy`: `flex: 0 0 36%; gap: 18px`. `.figure`: `flex: 0 0 60%; width: auto; max-height: 100%`. 제목과 본문의 `min-height`는 푼다.
  - `.photoAnchor` 규칙과 PC `.copy`의 `top: 50%`, transform 규칙, 모션 줄이기의 `.copy` 규칙을 지운다.
  - 세로로 쌓이는 미디어 규칙: 숨김 목록의 `.landing .photoAnchor`를 `.landing .figure`로 바꾸고 `.landing .pair { display: block; }`을 더한다.
- [ ] **Step 5:** `stage.ts`. `findElements`에서 `anchorBox`를 빼고 01~04의 그림 칸 넷을 찾는다(하나라도 없으면 `null`). `waveTargets`, `noteTargets`, `chordTargets`, `photoBoxFor(4)`가 `figureBox`를 쓴다. 가운데는 상자의 가운데다. 파형 최대 높이는 `Math.min(지금 값, box.h * .45)`, 음표 높이는 `Math.min(box.h, box.w * .9, size.h * .42)`.
- [ ] **Step 6:** `SandLanding.test.tsx`에 "세로로 쌓일 때 그림 칸을 숨긴다"를 CSS 문자열 검사로 더한다(같은 파일의 기존 CSS 검사와 같은 방식). 전체 `npx vitest run`, `npm run lint`, `npx next typegen`, `npx tsc --noEmit`, `npm run build`.
- [ ] **Step 7:** 화면 확인. PC 1440×900, 1920×620, 휴대폰 390×844, 384×824, 360×640에서 01~04 캡처. 04에서 사진 오른쪽 아래를 누른 뒤 캡처. 모션 줄이기 한 번.
- [ ] **Step 8:** `docs/design-system.md`의 배치 설명(PC 띠, 모바일 그림 위 글 아래, 그림 칸)을 고치고 커밋 `feat(web): 공개 메인 장면을 그림과 글 한 묶음으로 배치`
