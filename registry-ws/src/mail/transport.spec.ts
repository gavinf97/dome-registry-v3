import { createServer, Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { AppConfig } from '../config/configuration';
import { alertData, renderAlert } from './templates';
import { SmtpTransport } from './transport';

/** Enough of an SMTP server to see what goes over the wire. */
function smtpServer(lines: string[]): Promise<Server> {
  const server = createServer((socket) => {
    let body = false;
    socket.on('error', () => socket.destroy());
    socket.write('220 test\r\n');
    socket.on('data', (chunk) => {
      for (const line of chunk.toString().split('\r\n').slice(0, -1)) {
        lines.push(line);
        if (body) {
          if (line === '.') {
            body = false;
            socket.write('250 ok\r\n');
          }
        } else if (line === 'DATA') {
          body = true;
          socket.write('354 go\r\n');
        } else if (line === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

describe('SmtpTransport', () => {
  it('sends to one recipient with no added headers', async () => {
    const lines: string[] = [];
    const server = await smtpServer(lines);
    const transport = new SmtpTransport({
      mail: {
        mode: 'allowlist',
        host: '127.0.0.1',
        port: (server.address() as AddressInfo).port,
        from: 'DOME Registry <noreply@example.org>',
        allowlist: [],
      },
    } as unknown as AppConfig);
    expect(transport.ready).toBe(true);
    const data = alertData(
      { entry: 'abc', title: 'T\r\nBcc: other@example.org\r\n\r\n<b>x</b>' },
      'reviewer',
    );
    await transport.send({
      ...renderAlert('new-submission', data, 'http://localhost:8180'),
      to: 'curator@example.org',
      messageId: '<1@example.org>',
    });
    transport.close();
    await new Promise((resolve) => server.close(resolve));
    expect(lines.filter((line) => line.startsWith('RCPT'))).toEqual([
      'RCPT TO:<curator@example.org>',
    ]);
    expect(lines).toContain('MAIL FROM:<noreply@example.org>');
    const headers = lines.slice(lines.indexOf('DATA') + 1);
    const names = headers.slice(0, headers.indexOf('')).map((line) => line.split(':')[0]);
    expect(names).not.toContain('Bcc');
    expect(names).toEqual(expect.arrayContaining(['From', 'To', 'Subject', 'Auto-Submitted']));
    expect(lines.filter((line) => /^to:/i.test(line))).toEqual(['To: curator@example.org']);
  });

  it('is not ready when mail is off or has no host', () => {
    const at = (mail: object) => new SmtpTransport({ mail } as unknown as AppConfig).ready;
    expect(at({ mode: 'off', host: 'mailpit' })).toBe(false);
    expect(at({ mode: 'allowlist' })).toBe(false);
  });
});
