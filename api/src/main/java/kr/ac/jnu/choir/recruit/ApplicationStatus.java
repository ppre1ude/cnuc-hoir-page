package kr.ac.jnu.choir.recruit;

// 접수 완료, 1차 합격, 최종 합격, 불합격입니다. 전형이 한 단계면 1차 합격을 쓰지 않습니다.
public enum ApplicationStatus {
    SUBMITTED, FIRST_PASSED, ACCEPTED, REJECTED
}
