import nodemailer from 'nodemailer';

// Writes outgoing messages to the log instead of sending them (MESSAGE_DELIVERY=Log).
export function createLogProvider(logger, channel) {
  return {
    async send(message) {
      logger.info(`Outgoing ${channel} (not sent)`, {
        messageId: message.Id,
        recipient: message.Recipient,
        subject: message.Subject,
        body: message.Body,
      });
    },
  };
}

// Outlook SMTP with OAuth2 client credentials. Basic authentication is not used.
export function createOutlookProvider({ tenantId, clientId, clientSecret, sender }, fetchImpl = fetch) {
  let cached = { token: null, expiresAt: 0 };

  async function accessToken() {
    if (cached.token && Date.now() < cached.expiresAt - 60_000) return cached.token;
    const response = await fetchImpl(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'https://outlook.office365.com/.default',
        grant_type: 'client_credentials',
      }),
    });
    if (!response.ok) throw new Error(`Outlook token request failed with ${response.status}`);
    const data = await response.json();
    cached = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    return cached.token;
  }

  return {
    async send(message) {
      if (!tenantId || !clientId || !clientSecret || !sender) throw new Error('Outlook is not configured.');
      const transport = nodemailer.createTransport({
        host: 'smtp.office365.com',
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { type: 'OAuth2', user: sender, accessToken: await accessToken() },
      });
      await transport.sendMail({ from: sender, to: message.Recipient, subject: message.Subject || '', text: message.Body });
    },
  };
}

// Twilio SMS through its REST API.
export function createTwilioProvider({ accountSid, authToken, from }, fetchImpl = fetch) {
  return {
    async send(message) {
      if (!accountSid || !authToken || !from) throw new Error('Twilio is not configured.');
      const response = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: message.Recipient, From: from, Body: message.Body }),
      });
      if (!response.ok) throw new Error(`Twilio send failed with ${response.status}`);
    },
  };
}

export function createProviders(config, logger) {
  if (config.messageDelivery === 'Log') {
    return { email: createLogProvider(logger, 'email'), sms: createLogProvider(logger, 'SMS') };
  }
  return { email: createOutlookProvider(config.outlook), sms: createTwilioProvider(config.twilio) };
}
