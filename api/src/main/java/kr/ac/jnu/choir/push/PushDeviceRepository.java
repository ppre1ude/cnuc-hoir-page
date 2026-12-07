package kr.ac.jnu.choir.push;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface PushDeviceRepository extends JpaRepository<PushDevice, Long> {
    Optional<PushDevice> findByEndpoint(String endpoint);

    long deleteByEndpoint(String endpoint);

    // 승인이 취소되거나 탈퇴 처리된 단원의 기기에는 보내지 않습니다.
    @Query("select d from PushDevice d where d.member.status = kr.ac.jnu.choir.member.AccountStatus.APPROVED")
    List<PushDevice> findAllOfApprovedMembers();
}
