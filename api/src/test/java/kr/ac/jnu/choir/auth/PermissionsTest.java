package kr.ac.jnu.choir.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.EnumSet;
import java.util.List;
import kr.ac.jnu.choir.member.Department;
import kr.ac.jnu.choir.member.MemberRole;
import kr.ac.jnu.choir.member.MemberType;
import kr.ac.jnu.choir.member.Part;
import kr.ac.jnu.choir.member.Role;
import kr.ac.jnu.choir.member.Unit;
import org.junit.jupiter.api.Test;

class PermissionsTest {
    @Test void siteAdminHasEveryPermission() {
        assertThat(Permissions.of(true, MemberType.ACTIVE, List.of())).isEqualTo(EnumSet.allOf(Permission.class));
    }

    @Test void ordinaryActiveMemberOnlyViewsMinutes() {
        assertThat(Permissions.of(false, MemberType.ACTIVE, List.of())).containsExactly(Permission.VIEW_MINUTES);
    }

    @Test void obAndUnknownTypeHaveNothing() {
        assertThat(Permissions.of(false, MemberType.OB, List.of())).isEmpty();
        assertThat(Permissions.of(false, null, List.of())).isEmpty();
    }

    @Test void obHoldingLeadershipRoleStillHasNothing() {
        assertThat(Permissions.of(false, MemberType.OB, List.of(Role.PRESIDENT))).isEmpty();
    }

    @Test void presidentManagesRolesButNotSiteAdmins() {
        var permissions = Permissions.of(false, MemberType.ACTIVE, List.of(Role.PRESIDENT));
        assertThat(permissions).isEqualTo(EnumSet.complementOf(EnumSet.of(Permission.MANAGE_SITE_ADMINS, Permission.DELETE_MINUTES)));
    }

    @Test void vicePresidentApprovesAndRunsRehearsalsButCannotAssignRoles() {
        var permissions = Permissions.of(false, MemberType.ACTIVE, List.of(Role.VICE_PRESIDENT));
        assertThat(permissions).isEqualTo(EnumSet.of(Permission.APPROVE_APPLICATIONS, Permission.MANAGE_RECRUITMENT, Permission.MANAGE_FULL_REHEARSALS,
                Permission.MANAGE_PART_REHEARSALS, Permission.MANAGE_PART_ATTENDANCE, Permission.MANAGE_SUPPLIES, Permission.MANAGE_EVENTS,
                Permission.WRITE_MINUTES, Permission.VIEW_MEMBERS, Permission.VIEW_MINUTES));
    }

    @Test void staffRolesShareTheSameSet() {
        var expected = EnumSet.of(Permission.MANAGE_EVENTS, Permission.WRITE_MINUTES, Permission.VIEW_MEMBERS, Permission.VIEW_MINUTES);
        for (Role role : List.of(Role.DEPARTMENT_HEAD, Role.DEPARTMENT_MEMBER, Role.SECTION_LEAD)) {
            assertThat(Permissions.of(false, MemberType.ACTIVE, List.of(role))).as(role.name()).isEqualTo(expected);
        }
    }

    @Test void treasurerAlsoManagesPartAttendanceButNotPartRehearsals() {
        assertThat(Permissions.of(false, MemberType.ACTIVE, List.of(Role.TREASURER))).isEqualTo(EnumSet.of(
                Permission.MANAGE_LEDGER, Permission.MANAGE_SUPPLIES,
                Permission.MANAGE_PART_ATTENDANCE, Permission.MANAGE_EVENTS, Permission.WRITE_MINUTES,
                Permission.VIEW_MEMBERS, Permission.VIEW_MINUTES));
    }

    @Test void leadPartsComeFromSectionLeadRolesOfActiveMembersOnly() {
        var roles = List.of(new MemberRole(null, Role.SECTION_LEAD, null, null, Part.TENOR, null, Instant.EPOCH),
                new MemberRole(null, Role.SECTION_LEAD, null, null, Part.BASS, null, Instant.EPOCH),
                new MemberRole(null, Role.VICE_PRESIDENT, null, null, null, null, Instant.EPOCH));
        assertThat(Permissions.leadParts(MemberType.ACTIVE, roles)).containsExactlyInAnyOrder(Part.TENOR, Part.BASS);
        assertThat(Permissions.leadParts(MemberType.OB, roles)).isEmpty();
        assertThat(Permissions.leadParts(MemberType.ACTIVE, List.of())).isEmpty();
    }

    @Test void combinedRolesAreUnioned() {
        var permissions = Permissions.of(false, MemberType.ACTIVE, List.of(Role.VICE_PRESIDENT, Role.SECTION_LEAD));
        assertThat(permissions).contains(Permission.MANAGE_FULL_REHEARSALS, Permission.MANAGE_EVENTS);
    }

    // 회비 내역은 돈 기록이라 담당인 총무와 대표인 단장만 씁니다. 부단장은 쓰지 못합니다.
    @Test void onlyTreasurerAndPresidentWriteTheLedger() {
        assertThat(Permissions.of(false, MemberType.ACTIVE, List.of(Role.TREASURER))).contains(Permission.MANAGE_LEDGER);
        assertThat(Permissions.of(false, MemberType.ACTIVE, List.of(Role.PRESIDENT))).contains(Permission.MANAGE_LEDGER);
        assertThat(Permissions.of(false, MemberType.ACTIVE, List.of(Role.VICE_PRESIDENT))).doesNotContain(Permission.MANAGE_LEDGER);
        assertThat(Permissions.of(false, MemberType.ACTIVE, List.of(Role.SECTION_LEAD))).doesNotContain(Permission.MANAGE_LEDGER);
    }

    // 비품 관리는 직책만으로 정해지지 않습니다. 관리부 부장과 비품계 부원은 되고, 다른 부서와 계는 안 됩니다.
    @Test void suppliesAreManagedByThePresidencyTheManagementHeadAndTheSuppliesUnit() {
        assertThat(ofRoles(role(Role.DEPARTMENT_HEAD, Department.MANAGEMENT, null))).contains(Permission.MANAGE_SUPPLIES);
        assertThat(ofRoles(role(Role.DEPARTMENT_MEMBER, Department.MANAGEMENT, Unit.SUPPLIES))).contains(Permission.MANAGE_SUPPLIES);
        assertThat(ofRoles(role(Role.DEPARTMENT_HEAD, Department.PLANNING_PR, null))).doesNotContain(Permission.MANAGE_SUPPLIES);
        assertThat(ofRoles(role(Role.DEPARTMENT_MEMBER, Department.MANAGEMENT, Unit.SCORES))).doesNotContain(Permission.MANAGE_SUPPLIES);
        assertThat(ofRoles(role(Role.SECTION_LEAD, null, null))).doesNotContain(Permission.MANAGE_SUPPLIES);
        assertThat(ofRoles(role(Role.TREASURER, null, null))).contains(Permission.MANAGE_SUPPLIES, Permission.MANAGE_LEDGER);
        // 부서와 계를 읽어도 나머지 권한은 직책만 볼 때와 같습니다.
        assertThat(ofRoles(role(Role.DEPARTMENT_MEMBER, Department.MANAGEMENT, Unit.SCORES)))
                .isEqualTo(Permissions.of(false, MemberType.ACTIVE, List.of(Role.DEPARTMENT_MEMBER)));
        assertThat(Permissions.ofRoles(false, MemberType.OB, List.of(role(Role.DEPARTMENT_HEAD, Department.MANAGEMENT, null)))).isEmpty();
        assertThat(Permissions.ofRoles(true, MemberType.ACTIVE, List.of())).isEqualTo(EnumSet.allOf(Permission.class));
    }

    private static java.util.Set<Permission> ofRoles(MemberRole role) {
        return Permissions.ofRoles(false, MemberType.ACTIVE, List.of(role));
    }

    private static MemberRole role(Role role, Department department, Unit unit) {
        return new MemberRole(null, role, department, unit, null, null, Instant.EPOCH);
    }
}
