export const log = {
  info(event: string, data: Record<string, unknown> = {}): void {
    process.stdout.write(`${JSON.stringify({ level: 'info', event, ...data })}\n`);
  },
};
