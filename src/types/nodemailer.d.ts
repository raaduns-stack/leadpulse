declare module 'nodemailer' {
  interface Transporter {
    sendMail(message: Record<string, unknown>): Promise<{ messageId?: string }>;
    close(): void;
  }
  export function createTransport(options: Record<string, unknown>): Transporter;
}
