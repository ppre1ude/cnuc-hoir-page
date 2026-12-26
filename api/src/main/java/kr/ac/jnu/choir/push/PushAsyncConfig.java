package kr.ac.jnu.choir.push;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

// 알림 발송(@Async)을 게시 요청과 다른 스레드에서 돌리고, 참석 응답 요청(@Scheduled)을 정한 시각에 돌리기 위한 설정입니다.
@Configuration
@EnableAsync
@EnableScheduling
public class PushAsyncConfig {}
