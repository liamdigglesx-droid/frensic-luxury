import nodemailer from 'nodemailer';
import { ApiError } from './http.js';

// The inbox that staff actually read. Guest replies are routed here so a guest
// who hits "reply" reaches a human instead of a no-reply mailbox.
export const BUSINESS_EMAIL = 'frensicluxuryapartment@gmail.com';

const REQUIRED = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];
const SITE_LOGO_URL = 'https://media.base44.com/images/public/6a5537674461cdc7bdad66cf/602d336b8_Untitleddesign1.png';

let transport;
let transportFactory = buildTransport;

export function isEmailConfigured() {
  return REQUIRED.every(name => Boolean(process.env[name]));
}

export function senderAddress() {
  return process.env.EMAIL_FROM || process.env.SMTP_USER;
}

export function replyToAddress() {
  return process.env.EMAIL_REPLY_TO || BUSINESS_EMAIL;
}

function buildTransport() {
  const port = Number(process.env.SMTP_PORT) > 0 ? Number(process.env.SMTP_PORT) : 465;
  // Implicit TLS on 465, STARTTLS on 587. SMTP_SECURE overrides for providers
  // that offer an unusual combination.
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    requireTLS: !secure,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

// Replaces the transport used by sendMail. Unit tests inject a recorder here;
// production code never calls it.
export function setMailTransportFactory(factory) {
  transportFactory = typeof factory === 'function' ? factory : buildTransport;
  transport = undefined;
}

export function mailTransport() {
  if (!isEmailConfigured()) throw new ApiError(503, 'Email delivery is not configured.', 'email_unconfigured');
  transport ||= transportFactory();
  return transport;
}

export function brandHeader() {
  return `<div style="text-align:center;margin:0 0 24px"><img src="${SITE_LOGO_URL}" alt="Frensic Luxury Apartment" style="height:64px;width:auto;max-width:220px;border:0;outline:none;text-decoration:none" /></div>`;
}

export async function sendMail({ to, subject, html, replyTo }) {
  const recipient = String(to || '').trim();
  if (!recipient) throw new ApiError(400, 'A recipient address is required.', 'missing_recipient');
  const mailer = mailTransport();
  try {
    const info = await mailer.sendMail({
      from: `Frensic Luxury Apartments <${senderAddress()}>`,
      to: recipient,
      subject,
      html,
      replyTo: replyTo || replyToAddress(),
    });
    return { id: info?.messageId || null };
  } catch (error) {
    // Log the provider code only — never the credentials or the message body.
    console.error('[email]', error?.code || error?.message || 'send_failed');
    throw new ApiError(502, 'Email delivery failed.', 'email_failed');
  }
}
