// 공지와 일정 알림만 다룹니다. 화면을 저장해 두는 기능(fetch 처리)은 넣지 않았습니다.
// 묶지 않는 파일이라 import를 쓸 수 없고, 바꾸면 브라우저가 다음 방문 때 새 파일로 갈아 끼웁니다.
const FALLBACK = { title: "새 공지가 올라왔습니다", url: "/notices" };

// 아이폰은 알림을 받고도 띄우지 않으면 알림 권한을 거둬 갑니다. 내용을 못 읽어도 반드시 무언가를 띄웁니다.
function read(event) {
  try {
    const data = event.data.json();
    if (data && typeof data.title === "string" && data.title) return data;
  } catch {
    // 내용이 없거나 JSON이 아닙니다.
  }
  return FALLBACK;
}

// 알림에 담긴 주소가 우리 사이트 안의 경로가 아니면 공지 목록으로 보냅니다.
// "//host"와 "/\host"는 브라우저가 다른 사이트 주소로 읽습니다.
function safePath(url) {
  if (typeof url !== "string" || !url.startsWith("/") || url[1] === "/" || url[1] === "\\") return "/notices";
  return url;
}

self.addEventListener("push", (event) => {
  const data = read(event);
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    tag: data.tag,
    icon: "/app-icon/192",
    data: { url: safePath(data.url) },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = safePath(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      try {
        // 이 서비스 워커가 맡기 전에 열린 창은 옮길 수 없어 실패합니다. 그러면 다음 창이나 새 창으로 갑니다.
        // 옮기고 나면 옛 창 객체는 쓸 수 없어, 브라우저가 돌려준 새 객체를 앞으로 가져옵니다.
        const moved = await client.navigate(url);
        return await (moved || client).focus();
      } catch {
        // 다음 창을 봅니다.
      }
    }
    return self.clients.openWindow(url);
  })());
});
