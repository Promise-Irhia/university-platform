import { passwordProblem } from './password-policy';

describe('passwordProblem', () => {
  it('accepts a long, ordinary passphrase', () => expect(passwordProblem('blue-River-lamp-93', 'ada@example.com', 'oldpassword!1')).toBeNull());
  it('refuses short passwords', () => expect(passwordProblem('short1', 'a@b.com')).toMatch(/10/));
  it('refuses reusing the current password', () => expect(passwordProblem('samePassword-1x', 'a@b.com', 'samePassword-1x')).toMatch(/different/));
  it('refuses one repeated character', () => expect(passwordProblem('aaaaaaaaaaaa')).toMatch(/repeated/));
  it('refuses very common passwords, including the sample one', () => {
    expect(passwordProblem('Password123456')).toMatch(/common/);
    expect(passwordProblem('ChangeThisPassword123')).toMatch(/common/);
  });
  it('refuses passwords containing any word of the email name', () => { expect(passwordProblem('okafor-2026-Zeta', 'ngozi.okafor@x.edu.ng')).toMatch(/name or email/); expect(passwordProblem('xx-ngozi-9921-yy', 'ngozi.okafor@x.edu.ng')).toMatch(/name or email/); });
  it('does not mind a short email name', () => expect(passwordProblem('blue-River-lamp-93', 'ab@x.com')).toBeNull());
});
