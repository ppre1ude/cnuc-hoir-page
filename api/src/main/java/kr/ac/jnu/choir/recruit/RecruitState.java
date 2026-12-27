package kr.ac.jnu.choir.recruit;

// 모집의 상태는 접수 시작과 마감 시각으로 정해집니다. 시작 전은 예정, 마감 전까지는 접수 중, 그 뒤는 마감입니다.
public enum RecruitState {
    UPCOMING, OPEN, CLOSED
}
