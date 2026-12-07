package kr.ac.jnu.choir.notice;

// 공지가 초안에서 게시로 바뀔 때마다 한 번 납니다. 이미 게시된 공지를 고칠 때는 나지 않습니다.
public record NoticePublished(long noticeId, String title, String body) {}
