package kr.ac.jnu.choir.push;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableAsync;

// 알림 발송(@Async)을 게시 요청과 다른 스레드에서 돌리기 위한 설정입니다.
@Configuration
@EnableAsync
public class PushAsyncConfig {}
