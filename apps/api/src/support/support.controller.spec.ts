import { ROLES_KEY } from '../common/guards/auth.guards';
import { UserRole } from '@atp/types';
import { AdminSupportController } from './support.controller';

describe('support desk access (Phase 5 Task 4, Review Focus 3)', () => {
  it('the admin desk is open only to support, admin and super admin, so a FREE user gets 403', () => {
    const roles: UserRole[] = Reflect.getMetadata(ROLES_KEY, AdminSupportController);
    expect(roles).toEqual([UserRole.SUPPORT, UserRole.ADMIN, UserRole.SUPER_ADMIN]);
    expect(roles).not.toContain(UserRole.FREE);
  });
});
