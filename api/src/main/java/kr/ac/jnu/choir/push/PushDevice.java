package kr.ac.jnu.choir.push;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.Clock;
import java.time.Instant;
import kr.ac.jnu.choir.member.Member;

@Entity
@Table(name = "push_subscription")
public class PushDevice {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "member_id", nullable = false)
    private Member member;
    @Column(nullable = false, length = 1024)
    private String endpoint;
    @Column(nullable = false)
    private String p256dh;
    @Column(nullable = false)
    private String auth;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected PushDevice() {}

    public PushDevice(Member member, String endpoint, String p256dh, String auth, Clock clock) {
        this.endpoint = endpoint;
        this.createdAt = clock.instant();
        assign(member, p256dh, auth);
    }

    // 같은 기기에서 다른 단원이 로그인해 알림을 켜면 주인과 키가 바뀝니다.
    public void assign(Member member, String p256dh, String auth) {
        this.member = member;
        this.p256dh = p256dh;
        this.auth = auth;
    }

    public Long getId() { return id; }
    public Member getMember() { return member; }
    public String getEndpoint() { return endpoint; }
    public String getP256dh() { return p256dh; }
    public String getAuth() { return auth; }
}
