const nodemailer = require('nodemailer');

// Sends e-mail through SMTP when SMTP_HOST is configured in .env. Otherwise nothing is sent and the caller is told so,
// so the admin can pass the credentials on manually.
let transport;
const configured = () => !!process.env.SMTP_HOST;
function getTransport() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

// Resolves { sent: boolean, error?: string } — never throws.
async function sendTeamCredentials({ to, teamName, tournament, username, password, reset }) {
  if (!configured()) return { sent: false, error: 'Email is not configured on the server (set SMTP_HOST in backend/.env).' };
  const url = process.env.APP_URL || 'http://localhost:5173';
  const text = [
    `Hello ${teamName},`, '',
    reset ? `Your password for the "${tournament}" badminton tournament has been reset.` : `Your team "${teamName}" has been registered for the "${tournament}" badminton tournament.`,
    '', 'Sign in with:', `  Username: ${username}`, `  Password: ${password}`, '', `Login page: ${url}/login`, '',
    'After the auction you can allocate your team members to the game formats. Please keep this password private.',
  ].join('\n');
  try {
    await getTransport().sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER || 'no-reply@badminton.local',
      to, subject: `${reset ? 'New password' : 'Your team login'} – ${tournament}`, text,
    });
    return { sent: true };
  } catch (e) {
    console.error('Mail error:', e.message);
    return { sent: false, error: 'Could not send the email: ' + e.message };
  }
}
module.exports = { sendTeamCredentials, configured };
