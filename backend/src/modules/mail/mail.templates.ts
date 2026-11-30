const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function resetEmailContent(code: string, institutionName: string, minutes: number) {
  const subject = `Your password reset code: ${code}`;
  const text = [
    `Someone asked to reset the password for your ${institutionName} account.`, '',
    `Your code is:  ${code}`, '',
    `Enter it in the app, with your new password. It works for ${minutes} minutes and only once.`, '',
    'If you did not ask for this, ignore this email. Your password has not changed, and nobody can use the code without access to this email.',
  ].join('\n');
  const html = `<div style="font-family:system-ui,Segoe UI,sans-serif;max-width:480px;margin:auto;color:#0f172a">`
    + `<p>Someone asked to reset the password for your <b>${esc(institutionName)}</b> account.</p>`
    + `<p style="font-size:28px;letter-spacing:3px;font-weight:700;background:#f1f5f9;padding:14px;text-align:center;border-radius:8px">${esc(code)}</p>`
    + `<p>Enter it in the app, with your new password. It works for ${minutes} minutes and only once.</p>`
    + `<p style="color:#64748b;font-size:13px">If you did not ask for this, ignore this email. Your password has not changed.</p></div>`;
  return { subject, text, html };
}
