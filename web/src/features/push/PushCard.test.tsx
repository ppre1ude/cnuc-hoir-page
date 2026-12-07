import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PushCard } from "./PushCard";

const getPushConfig = vi.fn();
const currentPushState = vi.fn();
const enablePush = vi.fn();
const disablePush = vi.fn();
const syncPush = vi.fn();
vi.mock("./push", () => ({
  getPushConfig: () => getPushConfig(), currentPushState: () => currentPushState(),
  enablePush: (key: string) => enablePush(key), disablePush: () => disablePush(), syncPush: () => syncPush(),
}));
const openExternally = vi.fn();
vi.mock("../auth/inAppBrowser", async (original) => ({
  ...(await original<typeof import("../auth/inAppBrowser")>()), openExternally: (url: string) => openExternally(url),
}));

const OFF = "새 공지가 올라오면 이 기기로 알려 드립니다.";
const ON = "이 기기에서 공지 알림을 받고 있습니다.";
const ERROR = "알림을 켜지 못했습니다. 잠시 뒤 다시 시도해 주세요.";

function show(state: string) {
  currentPushState.mockResolvedValue(state);
  render(<PushCard />);
}

describe("공지 알림 카드", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  beforeEach(() => {
    getPushConfig.mockReset().mockResolvedValue({ enabled: true, publicKey: "키" });
    currentPushState.mockReset();
    enablePush.mockReset();
    disablePush.mockReset().mockResolvedValue("off");
    syncPush.mockReset().mockResolvedValue(undefined);
    openExternally.mockReset();
  });

  it("renders nothing when push is off on the server", async () => {
    getPushConfig.mockResolvedValue({ enabled: false, publicKey: null });
    currentPushState.mockResolvedValue("off");
    const { container } = render(<PushCard />);
    await waitFor(() => expect(currentPushState).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when the setting cannot be read", async () => {
    getPushConfig.mockRejectedValue(new Error("연결 실패"));
    currentPushState.mockResolvedValue("off");
    const { container } = render(<PushCard />);
    await waitFor(() => expect(getPushConfig).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  // 설정에서 알림을 허용하고 돌아온 사람에게 계속 꺼져 있다고 보여 주면, 다음에 무엇을 할지 알 수 없습니다.
  it("re-reads the state when the person comes back to the page", async () => {
    show("blocked");
    await screen.findByText(/알림이 꺼져 있습니다/);
    currentPushState.mockResolvedValue("off");
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByRole("button", { name: "공지 알림 받기" })).toBeEnabled();
  });

  it("offers to turn on", async () => {
    show("off");
    expect(await screen.findByText(OFF)).toBeInTheDocument();
    expect(screen.getByText("공지 알림")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "공지 알림 받기" })).toBeEnabled();
    expect(syncPush).not.toHaveBeenCalled();
  });

  it("shows that this device is on", async () => {
    show("on");
    expect(await screen.findByText(ON)).toBeInTheDocument();
    expect(screen.getByText("공지 알림")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "알림 끄기" })).toBeInTheDocument();
  });

  it("explains how to install on an iPhone", async () => {
    show("needs-install");
    expect(await screen.findByText("아이폰은 홈 화면에 추가해야 알림을 받을 수 있습니다.")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "아래 공유 버튼을 누릅니다.", "\"홈 화면에 추가\"를 고릅니다.", "홈 화면의 합창단 아이콘으로 다시 엽니다."]);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("explains that the browser blocks notifications", async () => {
    show("blocked");
    expect(await screen.findByText("이 브라우저에서 알림이 꺼져 있습니다. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요."))
      .toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("says when this browser cannot receive notifications", async () => {
    show("unsupported");
    expect(await screen.findByText("이 화면에서는 알림을 받을 수 없습니다. Safari나 Chrome에서 열어 주세요.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers to reopen from an in-app browser", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0");
    show("unsupported");
    fireEvent.click(await screen.findByRole("button", { name: "다른 브라우저에서 열기" }));
    expect(openExternally).toHaveBeenCalledWith(`kakaotalk://web/openExternal?url=${encodeURIComponent(window.location.href)}`);
  });

  it("turns on", async () => {
    let finish: (state: string) => void = () => {};
    enablePush.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    show("off");
    fireEvent.click(await screen.findByRole("button", { name: "공지 알림 받기" }));
    expect(enablePush).toHaveBeenCalledWith("키");
    expect(screen.getByRole("button", { name: "공지 알림 받기" })).toBeDisabled();
    finish("on");
    expect(await screen.findByText(ON)).toBeInTheDocument();
    expect(screen.queryByText(OFF)).not.toBeInTheDocument();
  });

  it("stays off when the prompt is dismissed", async () => {
    enablePush.mockResolvedValue("off");
    show("off");
    fireEvent.click(await screen.findByRole("button", { name: "공지 알림 받기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "공지 알림 받기" })).toBeEnabled());
    expect(screen.getByText(OFF)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("explains the block when the prompt is refused", async () => {
    enablePush.mockResolvedValue("blocked");
    show("off");
    fireEvent.click(await screen.findByRole("button", { name: "공지 알림 받기" }));
    expect(await screen.findByText(/브라우저 설정에서 이 사이트의 알림을 허용해 주세요/)).toBeInTheDocument();
  });

  it("shows an error when turning on fails", async () => {
    enablePush.mockRejectedValue(new Error("저장 실패"));
    show("off");
    fireEvent.click(await screen.findByRole("button", { name: "공지 알림 받기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(ERROR);
    expect(screen.getByText(OFF)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "공지 알림 받기" })).toBeEnabled();
  });

  it("turns off", async () => {
    show("on");
    fireEvent.click(await screen.findByRole("button", { name: "알림 끄기" }));
    expect(await screen.findByText(OFF)).toBeInTheDocument();
    expect(disablePush).toHaveBeenCalledTimes(1);
  });

  it("resends the device when already on", async () => {
    show("on");
    await screen.findByText(ON);
    expect(syncPush).toHaveBeenCalledTimes(1);
  });
});
