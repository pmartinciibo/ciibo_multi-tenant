import { tenantUrl } from '../routing/hosts.js';

export const INVITE_CHANNELS = ['Email', 'Text', 'None'];

// Queues an invitation link by email or text. With None, nothing is sent and the user signs in later with a code.
export async function sendInvitation({ config, services, application, tenant, invite, token, emailAddress, phoneNumber, requestHost }) {
  if (invite === 'None' || !token) return null;
  const link = `${tenantUrl({ application, tenant, rootDomain: config.rootDomain, isDev: config.isDev, requestHost })}/invite/${token}`;
  const hours = config.limits.invitationTtlHours;
  if (invite === 'Email') {
    return services.messages.enqueue({
      channel: 'Email',
      recipient: emailAddress,
      subject: `You're invited to ${application.Name} for ${tenant.Name}`,
      body: `You have been invited to ${application.Name} for ${tenant.Name}.\n\nOpen this link to sign in: ${link}\n\nThe link works once and expires in ${hours} hours.`,
    });
  }
  return services.messages.enqueue({
    channel: 'Sms',
    recipient: phoneNumber,
    body: `${tenant.Name} invited you to ${application.Name}. Sign in within ${hours} hours: ${link}`,
  });
}
