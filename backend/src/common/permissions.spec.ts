import { checkRolePermissionKeys, PERMISSIONS, PERMISSION_INFO, SUPER_ONLY } from './permissions';

describe('role permission rules', () => {
  it('accepts ordinary permissions', () => expect(checkRolePermissionKeys(['student.read', 'course.manage'])).toBeNull());
  it('refuses super-only permissions in an ordinary role', () => {
    expect(checkRolePermissionKeys(['admin.manage'])).toMatch(/Super Admin/);
    expect(checkRolePermissionKeys(['student.read', 'approval.decide'])).toMatch(/Super Admin/);
  });
  it('refuses unknown permissions', () => expect(checkRolePermissionKeys(['nope'])).toMatch(/Unknown/));
  it('describes every permission exactly once', () => {
    expect(PERMISSION_INFO.map((p) => p.key).sort()).toEqual([...PERMISSIONS].sort());
    SUPER_ONLY.forEach((k) => expect(PERMISSIONS as readonly string[]).toContain(k));
  });
});
