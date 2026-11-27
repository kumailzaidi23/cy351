import nodemailer from 'nodemailer';
import { config } from './config';

// Lab mail goes to Mailpit (http://localhost:8025); nothing leaves the Compose network.
const transport = nodemailer.createTransport({
  host: config.smtpHost,
  port: config.smtpPort,
  secure: false,
});

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  await transport.sendMail({ from: config.mailFrom, to, subject, text });
}
