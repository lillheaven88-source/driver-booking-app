export interface SmsSender {
  send(phone: string, text: string): Promise<void>;
}

/** Used until a DLT-registered SMS provider is configured. */
export class ConsoleSmsSender implements SmsSender {
  async send(phone: string, text: string) {
    console.log(`[sms] to ${phone}: ${text}`);
  }
}
