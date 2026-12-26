import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { choirChannels } from "./choirProfile";
import { SandLanding } from "./SandLanding";
import { STACKED_MEDIA } from "./sand/layout";

/** 세로 배치 기준에 맞는지를 정하고, change로 화면 높이가 바뀐 것처럼 알립니다. jsdom에는 matchMedia가 없습니다. */
function stubStackedMedia(matches: boolean) {
  const listeners = new Set<() => void>();
  const media = {
    matches,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal("matchMedia", (query: string) => (query === STACKED_MEDIA ? media : { matches: false }));
  return { change(next: boolean) { media.matches = next; for (const listener of [...listeners]) listener(); } };
}

// 포털에 게시된 모집이 있는지에 따라 지원 버튼이 갈 곳이 달라집니다. 기본은 모집이 없는 상태입니다.
const getCurrentRecruitment = vi.hoisted(() => vi.fn());
vi.mock("../recruit/recruit", () => ({ getCurrentRecruitment: () => getCurrentRecruitment() }));
vi.mock("../faq/faqs", () => ({ getPublicFaqs: async () => [] }));

// 마크업 검사는 엔진이 시작하기 전, 곧 자바스크립트가 없을 때와 같은 문서를 봅니다. 엔진 검사에서만 실제 엔진을 켭니다.
const engine = vi.hoisted(() => ({ real: false }));
vi.mock("./sand/stage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./sand/stage")>();
  return { startSandStage: (...args: Parameters<typeof actual.startSandStage>) => (engine.real ? actual.startSandStage(...args) : () => {}) };
});

beforeEach(() => {
  engine.real = false;
  getCurrentRecruitment.mockReset();
  getCurrentRecruitment.mockResolvedValue(null);
  // jsdom에는 캔버스가 없습니다. 엔진은 입자 없이 장면 넘김만 합니다.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SandLanding", () => {
  it("일곱 장면의 글을 처음부터 문서 순서대로 읽을 수 있다", () => {
    render(<SandLanding />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/합창으로 전하는\s*울림과 감동의 이야기/);
    expect(screen.getByText("전남대학교 합창단은 교내 유일의 합창 동아리입니다.")).toBeInTheDocument();
    const titles = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(titles).toEqual(["내 목소리를알아가고,", "나를발견하고,", "함께노래하며", "우리가 됩니다.", "우리가 걸어온 길", "함께 노래해요."]);
    // 꼬리표는 음악이 쌓이는 순서를 말합니다.
    for (const eyebrow of ["01소리", "02발견", "03조율", "04울림", "05기록"]) expect(screen.getByText((_, el) => el?.textContent === eyebrow && el.tagName === "P")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "지휘자와 단원들이 무대에서 합창하는 모습" })).toBeInTheDocument();
  });

  it("걸어온 길은 연도별로 오래된 일부터 날짜와 함께 보인다", () => {
    render(<SandLanding />);
    const history = screen.getByRole("region", { name: "우리가 걸어온 길" });
    expect(within(history).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["2024", "2025", "2026"]);
    const fifth = within(history).getByText("5기 단원 입단").closest("li")!;
    expect(within(fifth).getByText("09. 03")).toHaveAttribute("datetime", "2026-09-03");
  });

  it("지원서와 공식 채널은 마지막 장면에, 단원 로그인은 머리글에 있다", () => {
    render(<SandLanding />);
    // 머리글 링크는 jsdom이 닫힌 popover로 숨기므로 숨은 요소까지 찾습니다(PublicNav.test.tsx 참고).
    expect(screen.getByRole("link", { name: "단원 로그인", hidden: true })).toHaveAttribute("href", "/login");
    const join = screen.getByRole("region", { name: "함께 노래해요." });
    expect(within(join).getByRole("link", { name: /지원서 작성하기/ })).toHaveAttribute("href", choirChannels.application);
    const channels = within(join).getByRole("navigation", { name: "공식 채널" });
    expect(within(channels).getByRole("link", { name: /인스타그램/ })).toHaveAttribute("href", choirChannels.instagram);
    expect(within(channels).getByRole("link", { name: /유튜브/ })).toHaveAttribute("href", choirChannels.youtube);
  });

  it("오른쪽 목차는 네 문장 장면을 번호로 보이고 장면 이름으로 읽어 준다", () => {
    render(<SandLanding />);
    const nav = screen.getByRole("navigation", { name: "장면" });
    expect(within(nav).getAllByRole("button").map((button) => button.textContent)).toEqual(["소개", "01", "02", "03", "04", "걸어온 길", "지원"]);
    expect(within(nav).getByRole("button", { name: "내 목소리 장면으로 이동" })).toHaveTextContent("01");
  });

  it("다가오는 연주회가 있을 때만 첫 장면에 연주회 안내로 가는 줄이 보인다", () => {
    const { rerender } = render(<SandLanding />);
    expect(screen.queryByRole("link", { name: /정기연주회/ })).toBeNull();
    rerender(<SandLanding showConcert />);
    expect(screen.getByRole("link", { name: /정기연주회/ })).toHaveAttribute("href", "/concert");
  });

  it("머리글에서 바로 지원서로 갈 수 있다", () => {
    const { container } = render(<SandLanding />);
    const apply = within(container.querySelector("header")!).getByRole("link", { name: /지원하기/, hidden: true });
    expect(apply).toHaveAttribute("href", choirChannels.application);
    expect(apply).toHaveAttribute("target", "_blank");
  });

  it("포털에 게시된 모집이 있으면 마지막 장면의 지원 버튼이 지원 페이지로 간다", async () => {
    getCurrentRecruitment.mockResolvedValue({ id: 3, title: "6기 단원 모집", opensAt: "2027-03-02T09:00:00Z", closesAt: "2027-03-12T14:59:00Z", state: "OPEN", intro: "" });
    render(<SandLanding />);
    const join = screen.getByRole("region", { name: "함께 노래해요." });
    await waitFor(() => expect(within(join).getByRole("link", { name: "지원서 작성하기" })).toHaveAttribute("href", "/apply"));
    expect(within(join).getByRole("link", { name: "지원서 작성하기" })).not.toHaveAttribute("target");
  });

  it("머리글에서 무대 페이지로 갈 수 있다", () => {
    const { container } = render(<SandLanding />);
    expect(within(container.querySelector("header")!).getByRole("link", { name: "무대", hidden: true })).toHaveAttribute("href", "/stage");
  });

  it("세로 배치 기준은 CSS와 엔진이 같다", () => {
    const css = readFileSync(resolve(process.cwd(), "src/features/onboarding/SandLanding.module.css"), "utf8");
    expect(css).toContain(`@media (scripting: none), ${STACKED_MEDIA} {`);
  });

  it("01~04는 그림 칸과 글이 한 묶음이고, 세로로 쌓일 때는 그림 칸을 숨긴다", () => {
    const { container } = render(<SandLanding />);
    expect(container.querySelectorAll('[data-scene] > [data-sand="figure"]:first-child')).toHaveLength(4);
    const css = readFileSync(resolve(process.cwd(), "src/features/onboarding/SandLanding.module.css"), "utf8");
    const stacked = css.slice(css.indexOf(`@media (scripting: none), ${STACKED_MEDIA} {`));
    expect(stacked).toMatch(/\.landing \.figure[,\s{][^}]*display: none/);
    expect(stacked).toContain(".landing .pair { display: block; }");
    expect(stacked).toContain(".landing .history { display: block; }");
  });

  it("마지막 장면에서 머리글 지원하기를 숨기는 규칙은 데스크톱에만 건다", () => {
    // 휴대폰에서는 지원하기가 메뉴 안에 있어, 자리를 남기는 visibility로 숨기면 메뉴에 빈칸이 생깁니다.
    const css = readFileSync(resolve(process.cwd(), "src/features/onboarding/SandLanding.module.css"), "utf8");
    expect(css).toMatch(/@media \(min-width: 761px\) \{\s*\.landing\[data-current="6"\] \[data-public-nav="apply"\]/);
  });

  it("낮은 화면에서는 엔진 없이 장면을 모두 펼치고, 화면이 높아지면 엔진을 시작한다", () => {
    engine.real = true;
    const low = stubStackedMedia(true);
    const { container, unmount } = render(<SandLanding />);
    expect(container.querySelectorAll("[inert], [data-scene][aria-hidden='true']")).toHaveLength(0);
    expect(document.documentElement.style.overscrollBehavior).toBe("");
    low.change(false);
    expect(container.querySelectorAll("[inert]").length).toBeGreaterThan(0);
    expect(document.documentElement.style.overscrollBehavior).toBe("none");
    unmount();
    low.change(false);
    expect(document.documentElement.style.overscrollBehavior).toBe("");
  });

  it("화면이 낮아지면 엔진이 바꾼 장면 설정을 처음대로 되돌린다", () => {
    engine.real = true;
    const low = stubStackedMedia(false);
    const { container } = render(<SandLanding />);
    low.change(true);
    expect(container.querySelectorAll("[inert], [data-scene][aria-hidden='true']")).toHaveLength(0);
    expect(container.firstElementChild).toHaveAttribute("data-current", "0");
    expect(Array.from(container.querySelectorAll<HTMLElement>("[data-active]")).map((el) => el.dataset.scene)).toEqual(["0", "0"]);
    const photo = container.querySelector("[data-sand='photo']")!;
    expect(photo).not.toHaveAttribute("style");
    expect(photo).not.toHaveAttribute("aria-hidden");
    expect(screen.getByRole("button", { name: "소개 장면으로 이동", hidden: true })).toHaveAttribute("aria-current", "step");
  });

  it("자바스크립트 전에는 어떤 장면도 가리지 않는다", () => {
    const { container } = render(<SandLanding />);
    expect(container.querySelectorAll("[inert], [data-scene][aria-hidden='true']")).toHaveLength(0);
  });

  it("엔진이 시작되면 지금 장면만 조작할 수 있고, 멈추면 바꾼 문서 설정을 되돌린다", () => {
    engine.real = true;
    const { container, unmount } = render(<SandLanding />);
    const scenes = Array.from(container.querySelectorAll<HTMLElement>("[data-scene]"));
    expect(scenes.filter((el) => el.hasAttribute("inert")).map((el) => el.dataset.scene)).toEqual(["1", "2", "3", "4", "5", "6", "6"]);
    expect(scenes.filter((el) => !el.hasAttribute("inert")).every((el) => el.dataset.scene === "0" && el.getAttribute("aria-hidden") === "false")).toBe(true);
    expect(container.querySelector("[data-sand='photo']")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("button", { name: "소개 장면으로 이동" })).toHaveAttribute("aria-current", "step");
    expect(document.documentElement.style.overscrollBehavior).toBe("none");
    unmount();
    expect(document.documentElement.style.overscrollBehavior).toBe("");
  });
});
