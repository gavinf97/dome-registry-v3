import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { SafeError } from './names';

export interface ServerAddress {
  uri: string;
  loopback: boolean;
}

const OPTIONS = new Set(['authsource', 'authmechanism', 'directconnection', 'tls', 'tlscafile']);
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * The address names one host and nothing else. A database in the path could disagree with the
 * name given on the command line, so it is refused. No message repeats any part of the address.
 */
export function parseServerUri(text: string): ServerAddress {
  const uri = text.trim();
  const match =
    /^mongodb:\/\/(?:[^\s@/?#]+@)?(\[[0-9a-fA-F:]+\]|[A-Za-z0-9._-]+)(?::\d{1,5})?(?:\/([^?]*))?(?:\?(.*))?$/.exec(
      uri,
    );
  if (!match) throw new SafeError('The address must start with mongodb:// and name a single host.');
  if (match[2]) throw new SafeError('The address must not contain a database name.');
  for (const pair of (match[3] ?? '').split('&').filter(Boolean))
    if (!OPTIONS.has(pair.split('=')[0]!.toLowerCase()))
      throw new SafeError(`The address may only use these options: ${[...OPTIONS].join(', ')}.`);
  return { uri, loopback: LOOPBACK.has(match[1]!.toLowerCase()) };
}

/** Reads a small file that only its owner can open, so its content is never on a command line. */
export function readPrivateFile(path: string | undefined, label: string): string {
  if (!path) throw new SafeError(`Give the ${label} as a file. See tools/README.md.`);
  if (/mongodb(\+srv)?:/i.test(path))
    throw new SafeError(`Give a file path for the ${label}, and never the value itself.`);
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    throw new SafeError(`The ${label} file could not be opened. A link is not accepted.`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 4096)
      throw new SafeError(`The ${label} file must be a small plain file.`);
    if ((stat.mode & 0o777) !== 0o600 || stat.uid !== process.getuid?.())
      throw new SafeError(`The ${label} file must belong to you and have mode 600.`);
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}

export const readUriFile = (path: string | undefined, label: string): ServerAddress =>
  parseServerUri(readPrivateFile(path, `${label} address`));

/**
 * Anything that is not this machine needs a flag that is only given after a spoken approval. So
 * does the live database under any address, because an SSH tunnel looks like this machine.
 */
export function assertApproved(
  addresses: ServerAddress[],
  remoteApproved: boolean,
  liveSource = false,
): void {
  if (!remoteApproved && (liveSource || addresses.some((a) => !a.loopback)))
    throw new SafeError(
      'This is the live database or an address on another machine. Add --remote-approved only after the maintainer has opened the VPN and said yes in the current conversation.',
    );
}
